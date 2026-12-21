"""Supply search for the probe: study material found by real, free searches (no API key),
so every link shown is one a search returned, never one a model made up.

Kinds and where they come from:
  paper  - arXiv, Semantic Scholar
  video  - DuckDuckGo web search on YouTube
  blog   - DuckDuckGo web search (tutorials, write-ups)
  docs   - Wikipedia, DuckDuckGo web search for official documentation
  github - GitHub repository search
A source that fails (offline, rate-limited, changed) is skipped; the others still answer.
"""
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, quote, unquote, urlparse

import requests

logger = logging.getLogger("uvicorn.error")

KINDS = ("paper", "video", "blog", "docs", "github")
TIMEOUT = 12
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PKPS/1.0 (personal study app)"}
PER_SOURCE = 6
RETRY_AFTER = 2.0
ATOM = "{http://www.w3.org/2005/Atom}"


def _item(kind: str, title: str, url: str, source: str, summary: str = "", meta: str = "") -> dict | None:
    title = re.sub(r"\s+", " ", html.unescape(title or "")).strip()
    summary = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", summary or ""))).strip()
    if not title or not re.match(r"^https?://", url or ""):
        return None
    return {"kind": kind, "title": title[:200], "url": url[:1000], "source": source,
            "summary": summary[:400], "meta": meta[:60]}


def _get(url: str, **kwargs) -> requests.Response:
    response = requests.get(url, headers=HEADERS, timeout=TIMEOUT, **kwargs)
    response.raise_for_status()
    return response


# ---------- parsers (kept apart from the requests so they can be tested) ----------
def parse_arxiv(xml_text: str) -> list[dict]:
    root = ET.fromstring(xml_text)
    found = []
    for entry in root.findall(f"{ATOM}entry"):
        url = (entry.findtext(f"{ATOM}id") or "").replace("http://", "https://", 1)
        year = (entry.findtext(f"{ATOM}published") or "")[:4]
        item = _item("paper", entry.findtext(f"{ATOM}title") or "", url, "arXiv",
                     entry.findtext(f"{ATOM}summary") or "", year)
        if item:
            found.append(item)
    return found


def parse_semantic_scholar(data: dict) -> list[dict]:
    found = []
    for paper in data.get("data") or []:
        url = paper.get("url") or ""
        meta = " · ".join(x for x in (str(paper.get("year") or ""), f"인용 {paper['citationCount']}" if paper.get("citationCount") else "") if x)
        item = _item("paper", paper.get("title") or "", url, "Semantic Scholar", paper.get("abstract") or "", meta)
        if item:
            found.append(item)
    return found


def parse_github(data: dict) -> list[dict]:
    found = []
    for repo in data.get("items") or []:
        meta = f"★ {repo.get('stargazers_count', 0):,}"
        if repo.get("language"):
            meta += f" · {repo['language']}"
        item = _item("github", repo.get("full_name") or "", repo.get("html_url") or "", "GitHub", repo.get("description") or "", meta)
        if item:
            found.append(item)
    return found


def parse_wikipedia(data: dict, lang: str) -> list[dict]:
    found = []
    for page in (data.get("query") or {}).get("search") or []:
        title = page.get("title") or ""
        url = f"https://{lang}.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}"
        item = _item("docs", title, url, f"위키백과({lang})", page.get("snippet") or "")
        if item:
            found.append(item)
    return found


_DDG_LINK = re.compile(r'<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)</a>', re.DOTALL)
_DDG_SNIPPET = re.compile(r'class="result__snippet"[^>]*>(.*?)</a>', re.DOTALL)


def _ddg_target(href: str) -> str:
    href = html.unescape(href)
    if href.startswith("//"):
        href = "https:" + href
    parsed = urlparse(href)
    if parsed.netloc.endswith("duckduckgo.com"):
        if parsed.path.startswith("/y.js"):  # an ad
            return ""
        target = parse_qs(parsed.query).get("uddg", [""])[0]
        return unquote(target)
    return href


def parse_duckduckgo(page: str, kind: str, source: str = "웹 검색") -> list[dict]:
    found = []
    blocks = page.split('class="result ')[1:] or [page]
    for block in blocks:
        if "result--ad" in block[:200]:
            continue
        link = _DDG_LINK.search(block)
        if not link:
            continue
        url = _ddg_target(link.group(1))
        snippet = _DDG_SNIPPET.search(block)
        host = urlparse(url).netloc.removeprefix("www.")
        item = _item(kind, re.sub(r"<[^>]+>", "", link.group(2)), url, host or source,
                     snippet.group(1) if snippet else "")
        if item:
            found.append(item)
    return found


# ---------- sources ----------
def _arxiv(query: str) -> list[dict]:
    words = " AND ".join(f"all:{w}" for w in re.findall(r"[\w-]+", query)[:6])
    text = _get("https://export.arxiv.org/api/query",
                params={"search_query": words or f"all:{query}", "max_results": PER_SOURCE, "sortBy": "relevance"}).text
    return parse_arxiv(text)


def _semantic_scholar(query: str) -> list[dict]:
    params = {"query": query, "limit": PER_SOURCE, "fields": "title,url,year,abstract,citationCount"}
    url = "https://api.semanticscholar.org/graph/v1/paper/search"
    try:
        data = _get(url, params=params).json()
    except requests.HTTPError as exc:
        # Without a key everyone shares one pool, so "too many requests" is common; one more try a moment later.
        if exc.response is None or exc.response.status_code != 429:
            raise
        time.sleep(RETRY_AFTER)
        data = _get(url, params=params).json()
    return parse_semantic_scholar(data)


def _github(query: str) -> list[dict]:
    data = _get("https://api.github.com/search/repositories",
                params={"q": query, "sort": "stars", "order": "desc", "per_page": PER_SOURCE},
                ).json()
    return parse_github(data)


def _wikipedia(query: str, lang: str) -> list[dict]:
    data = _get(f"https://{lang}.wikipedia.org/w/api.php",
                params={"action": "query", "list": "search", "srsearch": query, "format": "json", "srlimit": 3}).json()
    return parse_wikipedia(data, lang)


def _duckduckgo(query: str, kind: str) -> list[dict]:
    page = _get("https://html.duckduckgo.com/html/", params={"q": query}).text
    return parse_duckduckgo(page, kind)[:PER_SOURCE]


def searches_for(kind: str, en: str, ko: str) -> list:
    """The searches one kind runs, as (name, function) pairs."""
    if kind == "paper":
        return [("arXiv", lambda: _arxiv(en)), ("Semantic Scholar", lambda: _semantic_scholar(en))]
    if kind == "github":
        return [("GitHub", lambda: _github(en))]
    if kind == "docs":
        return [("위키백과", lambda: _wikipedia(ko, "ko") + _wikipedia(en, "en")),
                ("웹 검색", lambda: _duckduckgo(f"{en} official documentation", "docs"))]
    if kind == "video":
        return [("YouTube", lambda: [i for i in _duckduckgo(f"{en} lecture site:youtube.com", "video")
                                     + _duckduckgo(f"{ko} 강의 site:youtube.com", "video")
                                     if "youtube.com" in i["url"] or "youtu.be" in i["url"]])]
    if kind == "blog":
        return [("웹 검색", lambda: _duckduckgo(f"{ko} 정리", "blog") + _duckduckgo(f"{en} tutorial explained", "blog"))]
    return []


def search(kinds: list[str], en: str, ko: str) -> tuple[list[dict], list[str]]:
    """Everything the chosen kinds found (each address once) and the sources that failed."""
    jobs = [(name, run) for kind in kinds if kind in KINDS for name, run in searches_for(kind, en, ko)]
    found, failed = [], []
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [(name, pool.submit(run)) for name, run in jobs]
        for name, future in futures:
            try:
                found.extend(future.result())
            except Exception as exc:  # one source down must not sink the whole trip
                logger.warning("Supply search %s failed: %s", name, exc)
                failed.append(name)
    seen, unique = set(), []
    for item in found:
        key = item["url"].rstrip("/").lower()
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique, failed

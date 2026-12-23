"""Turning outside material into study cards: PDFs, text files, web pages and pasted text.

Text is read from the source, split into sections of about SECTION_CHARS on paragraph
boundaries (at most MAX_SECTIONS), and each section becomes 1-3 cards. Cards are only a
preview here; the learner picks which to keep, and saving happens separately.
"""
import html
import io
import ipaddress
import json
import re
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import pypdf
import requests

from app.core.config import settings
from app.services.ai_service import AIServiceError, cards_from_section

SECTION_CHARS = 6000
MAX_SECTIONS = 4
MAX_PAGE_BYTES = 3 * 1024 * 1024
FETCH_TIMEOUT = 15
MAX_REDIRECTS = 5
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PKPS/1.0"

KIND_LABELS = {"pdf": "PDF 문서", "file": "텍스트 파일", "url": "웹 글", "text": "붙여 넣은 글"}


class SourceError(Exception):
    """A source that can't be read; the message is shown to the learner."""


# ---------- reading sources ----------
def pdf_text(content: bytes) -> str:
    if b"%PDF-" not in content[:1024]:
        raise SourceError("올바른 PDF 파일이 아닙니다.")
    try:
        reader = pypdf.PdfReader(io.BytesIO(content))
        parts, total = [], 0
        for page in reader.pages:  # until the text budget is used, however many pages
            text = page.extract_text() or ""
            parts.append(text)
            total += len(text)
            if total >= settings.MAX_AI_INPUT_CHARS:
                break
    except Exception as exc:  # pypdf raises many kinds for encrypted or damaged files
        raise SourceError("PDF 파일을 읽을 수 없습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다.") from exc
    return "\n\n".join(parts)


def decode_text(content: bytes) -> str:
    """UTF-8 (with or without BOM), else the Korean Windows encoding, else replace bad bytes."""
    for encoding in ("utf-8-sig", "cp949"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    return content.decode("utf-8", errors="replace")


def decode_body(body: bytes, content_type: str) -> str:
    """The charset the server or the page's <meta> names; otherwise UTF-8, then the Korean Windows one."""
    named = re.search(r"charset=[\"']?([\w-]+)", content_type, re.IGNORECASE)
    named = named.group(1) if named else None
    if not named:
        meta = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", body[:4096], re.IGNORECASE)
        named = meta.group(1).decode("ascii", "ignore") if meta else None
    if named:
        try:
            return body.decode(named)
        except (LookupError, UnicodeDecodeError):
            pass
    return decode_text(body)


class _PageText(HTMLParser):
    """Readable text of a page: skips scripts, menus and footers; prefers <article> or <main>."""
    SKIP = {"script", "style", "noscript", "nav", "header", "footer", "aside", "form", "svg", "iframe", "button", "template"}
    BLOCK = {"p", "div", "section", "article", "main", "li", "ul", "ol", "br", "tr", "table", "blockquote", "pre",
             "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "figcaption"}
    MAIN = {"article", "main"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip_depth = 0
        self.main_depth = 0
        self.in_title = False
        self.title = ""
        self.all: list[str] = []
        self.main: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip_depth += 1
        elif tag in self.MAIN:
            self.main_depth += 1
        if tag == "title":
            self.in_title = True
        if tag in self.BLOCK:
            self._add("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip_depth:
            self.skip_depth -= 1
        elif tag in self.MAIN and self.main_depth:
            self.main_depth -= 1
        if tag == "title":
            self.in_title = False
        if tag in self.BLOCK:
            self._add("\n")

    def handle_data(self, data):
        if self.in_title:
            self.title += data
            return
        if not self.skip_depth:
            self._add(data)

    def _add(self, text):
        self.all.append(text)
        if self.main_depth:
            self.main.append(text)


def tidy(text: str) -> str:
    lines = [re.sub(r"[ \t ]+", " ", line).strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def html_text(page: str) -> tuple[str, str]:
    """(title, text) of an HTML page."""
    parser = _PageText()
    parser.feed(page)
    parser.close()
    main = tidy("".join(parser.main))
    text = main if len(main) >= 200 else tidy("".join(parser.all))
    return tidy(html.unescape(parser.title)), text


def _check_public(url: str):
    """Only http(s) to public addresses: the backend must not be steered at this computer or the LAN."""
    try:
        parsed = urlparse(url)
        port = parsed.port  # raises on "host:abc" or "host:99999"
    except ValueError as exc:
        raise SourceError("웹 주소가 올바르지 않습니다.") from exc
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise SourceError("http:// 또는 https:// 로 시작하는 웹 주소를 넣어 주세요.")
    try:
        infos = socket.getaddrinfo(parsed.hostname, port or (443 if parsed.scheme == "https" else 80))
    except (socket.gaierror, UnicodeError, OverflowError) as exc:
        raise SourceError("웹 주소를 찾을 수 없습니다. 주소와 인터넷 연결을 확인해 주세요.") from exc
    for info in infos:
        try:
            address = ipaddress.ip_address(info[4][0].split("%")[0])  # a link-local address carries "%scope"
        except ValueError as exc:
            raise SourceError("이 컴퓨터나 내부망 주소는 가져올 수 없습니다.") from exc
        if not address.is_global:
            raise SourceError("이 컴퓨터나 내부망 주소는 가져올 수 없습니다.")


def fetch_url(url: str) -> tuple[str, str]:
    """(title, text) of a web page or an online PDF."""
    current = url.strip()
    for _ in range(MAX_REDIRECTS + 1):
        _check_public(current)
        try:
            response = requests.get(current, headers={"User-Agent": USER_AGENT}, timeout=FETCH_TIMEOUT,
                                    stream=True, allow_redirects=False)
        except requests.RequestException as exc:
            raise SourceError("웹 페이지를 불러오지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.") from exc
        if response.is_redirect and response.headers.get("Location"):
            current = urljoin(current, response.headers["Location"])
            response.close()
            continue
        break
    else:
        raise SourceError("다른 주소로 너무 여러 번 넘어갑니다.")
    with response:
        if response.status_code >= 400:
            raise SourceError(f"웹 페이지가 열리지 않습니다 (HTTP {response.status_code}).")
        body = b""
        try:
            for chunk in response.iter_content(64 * 1024):
                body += chunk
                if len(body) > MAX_PAGE_BYTES:
                    raise SourceError("웹 페이지가 너무 큽니다 (3MB 넘음).")
        except requests.RequestException as exc:  # the connection dropped part-way
            raise SourceError("웹 페이지를 끝까지 받지 못했습니다. 다시 시도해 주세요.") from exc
        kind = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if kind == "application/pdf" or body[:5] == b"%PDF-":
            return urlparse(current).path.rsplit("/", 1)[-1] or current, pdf_text(body)
        if kind not in ("", "text/html", "application/xhtml+xml", "text/plain", "text/markdown"):
            raise SourceError("글이 아닌 파일이라 가져올 수 없습니다.")
        text = decode_body(body, response.headers.get("Content-Type") or "")
        if kind == "text/plain" or kind == "text/markdown":
            return urlparse(current).path.rsplit("/", 1)[-1] or current, tidy(text)
        title, page_text = html_text(text)
        return title or current, page_text


# ---------- sections and cards ----------
def split_sections(text: str, size: int = SECTION_CHARS, limit: int = MAX_SECTIONS) -> tuple[list[str], bool]:
    """Paragraph-aligned sections; True when text was left out because there was too much."""
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    sections: list[str] = []
    current = ""
    for paragraph in paragraphs:
        while len(paragraph) > size:  # one huge paragraph: cut it
            if current:
                sections.append(current)
                current = ""
            sections.append(paragraph[:size])
            paragraph = paragraph[size:]
        if current and len(current) + len(paragraph) + 2 > size:
            sections.append(current)
            current = ""
        current = f"{current}\n\n{paragraph}" if current else paragraph
    if current:
        sections.append(current)
    return sections[:limit], len(sections) > limit


def preview(kind: str, name: str, text: str) -> dict:
    """Cards for each section of the material. Sections the AI fails on are skipped and counted."""
    text = tidy(text)[:settings.MAX_AI_INPUT_CHARS]
    if len(text) < 30:
        raise SourceError("가져올 글이 거의 없습니다. 스캔한 PDF라면 글자를 읽을 수 없어요.")
    sections, truncated = split_sections(text)
    label = KIND_LABELS.get(kind, "자료")
    if name:
        label = f"{label} '{name}'"
    cards, skipped, last_error = [], 0, None
    for index, section in enumerate(sections, start=1):
        try:
            cards += cards_from_section(section, label, index, len(sections))
        except AIServiceError as exc:
            skipped += 1
            last_error = exc
    if not cards:
        raise last_error or SourceError("카드를 만들지 못했습니다.")
    return {"kind": kind, "name": name, "cards": cards, "sections": len(sections), "skipped": skipped, "truncated": truncated}


def card_html(content: str) -> str:
    """Plain card text as note HTML: blank lines separate paragraphs, single newlines become <br>."""
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", content.strip()) if p.strip()]
    return "".join(f"<p>{html.escape(p).replace(chr(10), '<br>')}</p>" for p in paragraphs)


def source_metadata(kind: str, name: str) -> str:
    return json.dumps({"importedFrom": kind, "name": name[:500]}, ensure_ascii=False)

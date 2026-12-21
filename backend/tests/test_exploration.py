import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import exploration as api
from app.services import exploration_service as ex
from app.services import supply_search as ss
from app.services.ai_service import AIServiceError

ARXIV = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry><id>http://arxiv.org/abs/1106.0257v1</id><published>2011-06-01T00:00:00Z</published>
    <title>Ensemble Methods
      in Machine Learning</title><summary>  We review bagging and boosting. </summary></entry>
  <entry><id>not a link</id><title>Broken</title></entry>
</feed>"""

DDG = """<div class="result results_links results_links_deep result--ad">
  <a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad=1">Buy a course</a></div>
<div class="result results_links results_links_deep web-result ">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc&amp;rut=x">Ensemble <b>Learning</b> lecture</a></h2>
  <a class="result__snippet" href="x">Random forests &amp; boosting explained.</a></div>
<div class="result results_links web-result ">
  <a rel="nofollow" class="result__a" href="https://blog.example.com/ensemble">Direct link</a></div>"""


class ParserTests(unittest.TestCase):
    def test_arxiv(self):
        self.assertEqual(ss.parse_arxiv(ARXIV), [{
            "kind": "paper", "title": "Ensemble Methods in Machine Learning", "url": "https://arxiv.org/abs/1106.0257v1",
            "source": "arXiv", "summary": "We review bagging and boosting.", "meta": "2011"}])

    def test_duckduckgo_skips_ads_and_unwraps_links(self):
        found = ss.parse_duckduckgo(DDG, "video")
        self.assertEqual([(i["title"], i["url"], i["source"]) for i in found], [
            ("Ensemble Learning lecture", "https://www.youtube.com/watch?v=abc", "youtube.com"),
            ("Direct link", "https://blog.example.com/ensemble", "blog.example.com"),
        ])
        self.assertEqual(found[0]["summary"], "Random forests & boosting explained.")

    def test_github_semantic_scholar_wikipedia(self):
        gh = ss.parse_github({"items": [{"full_name": "a/b", "html_url": "https://github.com/a/b", "description": "demo",
                                         "stargazers_count": 1234, "language": "Python"}]})
        self.assertEqual((gh[0]["meta"], gh[0]["kind"]), ("★ 1,234 · Python", "github"))
        s2 = ss.parse_semantic_scholar({"data": [{"title": "T", "url": "https://s2.org/p", "year": 2020, "citationCount": 9},
                                                 {"title": "No link", "url": None}]})
        self.assertEqual([(p["title"], p["meta"]) for p in s2], [("T", "2020 · 인용 9")])
        wiki = ss.parse_wikipedia({"query": {"search": [{"title": "앙상블 학습", "snippet": "<span>여러</span> 모델"}]}}, "ko")
        self.assertEqual(wiki[0]["url"], "https://ko.wikipedia.org/wiki/%EC%95%99%EC%83%81%EB%B8%94_%ED%95%99%EC%8A%B5")
        self.assertEqual(wiki[0]["summary"], "여러 모델")

    def test_one_failing_source_does_not_sink_the_rest(self):
        item = ss._item("github", "a/b", "https://github.com/a/b", "GitHub")
        def boom():
            raise RuntimeError("rate limited")
        with patch.object(ss, "searches_for", side_effect=lambda kind, en, ko: [("GitHub", lambda: [item, item])] if kind == "github" else [("arXiv", boom)]):
            found, failed = ss.search(["paper", "github", "nonsense"], "en", "ko")
        self.assertEqual(found, [item])
        self.assertEqual(failed, ["arXiv"])


class RetryTests(unittest.TestCase):
    def test_semantic_scholar_tries_once_more_after_too_many_requests(self):
        import requests
        busy = MagicMock(status_code=429)
        busy.raise_for_status.side_effect = requests.HTTPError(response=busy)
        ok = MagicMock(status_code=200)
        ok.json.return_value = {"data": [{"title": "T", "url": "https://s2.org/p"}]}
        with patch.object(ss.requests, "get", side_effect=[busy, ok]) as get, patch.object(ss, "RETRY_AFTER", 0):
            self.assertEqual([p["title"] for p in ss._semantic_scholar("q")], ["T"])
        self.assertEqual(get.call_count, 2)


class MoonTests(unittest.TestCase):
    def test_candidates_skip_existing_and_repeats(self):
        raw = [{"name": "회귀", "why": "x"}, {"name": "정규화 (Regularization)", "why": "과적합을 막음", "difficulty": 9},
               {"name": "정규화(Regularization)", "why": "중복"}, {"name": "앙상블", "difficulty": "?"}, "junk", {"name": ""}]
        self.assertEqual(ex.pick_new_moons(raw, ["회귀", "분류"]), [
            {"name": "정규화 (Regularization)", "why": "과적합을 막음", "difficulty": 5},
            {"name": "앙상블", "why": "", "difficulty": 3},
        ])

    def test_unknown_planet(self):
        with patch.object(ex, "planet_context", return_value=None):
            with self.assertRaises(HTTPException) as raised:
                api.scout_moons(api.MoonScout(planetId="x"), "me")
        self.assertEqual(raised.exception.status_code, 404)

    def test_scout_moons_asks_with_what_is_covered(self):
        ctx = {"planet": "머신러닝", "language": "ko", "moons": [{"name": "회귀", "titles": ["선형 회귀"]}]}
        with patch.object(ex, "planet_context", return_value=ctx), \
             patch.object(ex, "_json_reply", return_value={"moons": [{"name": "앙상블", "why": "w", "difficulty": 3}]}) as reply:
            result = ex.scout_moons("me", "p")
        self.assertEqual(result["candidates"][0]["name"], "앙상블")
        self.assertIn("회귀 (기록: 선형 회귀)", reply.call_args.args[0][1]["content"])


def found(kind, n):
    return [ss._item(kind, f"{kind}{i}", f"https://x.org/{kind}/{i}", "src", "s") for i in range(n)]


class SupplyTests(unittest.TestCase):
    def test_model_picks_by_number_and_links_stay_the_searches(self):
        items = found("paper", 4) + found("github", 2)
        reply = {"picks": [{"number": 2, "reason": "핵심 논문"}, {"number": 99, "reason": "없는 번호"}, {"number": 5, "reason": "예제"}]}
        with patch.object(ex, "_json_reply", return_value=reply):
            chosen = ex.choose_supplies(items, ["paper", "github"], "앙상블", "머신러닝")
        self.assertEqual([(c["title"], c["url"], c["reason"]) for c in chosen],
                         [("paper1", "https://x.org/paper/1", "핵심 논문"), ("github0", "https://x.org/github/0", "예제")])

    def test_without_the_model_the_search_order_is_kept(self):
        with patch.object(ex, "_json_reply", side_effect=AIServiceError("down")):
            chosen = ex.choose_supplies(found("blog", 5), ["blog"], "m", "p")
        self.assertEqual([c["title"] for c in chosen], ["blog0", "blog1", "blog2"])

    def test_scout_skips_what_the_box_already_has(self):
        ctx = {"moon": "앙상블", "planet": "머신러닝", "urls": ["https://x.org/docs/0/"]}
        with patch.object(ex, "moon_context", return_value=ctx), \
             patch.object(ex, "search_queries", return_value=("ensemble learning", "앙상블 학습")), \
             patch.object(ss, "search", return_value=(found("docs", 2), ["위키백과"])) as search, \
             patch.object(ex, "_json_reply", side_effect=AIServiceError("down")):
            result = ex.scout_supplies("me", "m", ["docs", "video"])
        self.assertEqual(search.call_args.args, (["video", "docs"], "ensemble learning", "앙상블 학습"))
        self.assertEqual([i["title"] for i in result["items"]], ["docs1"])
        self.assertEqual((result["failedSources"], result["emptyKinds"]), (["위키백과"], ["video"]))

    def test_queries_fall_back_to_names(self):
        with patch.object(ex, "_json_reply", side_effect=AIServiceError("down")):
            self.assertEqual(ex.search_queries("앙상블", "ML"), ("앙상블 ML", "앙상블 ML"))
        with patch.object(ex, "_json_reply", return_value={"en": '"ensemble methods"', "ko": ""}):
            self.assertEqual(ex.search_queries("앙상블", "ML"), ("ensemble methods", "앙상블 ML"))

    def test_box_needs_the_moon(self):
        session = MagicMock()
        session.run.return_value.single.return_value = None
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(ex, "neo4j_client", client):
            self.assertIsNone(ex.add_supplies("me", "m", [{"kind": "blog", "title": "t", "url": "https://a"}]))
        with self.assertRaises(Exception):
            api.SupplyIn(kind="blog", title="t", url="javascript:alert(1)")


class WeakTests(unittest.TestCase):
    SPOT = {"kind": "record", "id": "r1", "reasons": ["이해도 30%"], "title": "정규화", "text": "L2는 가중치 제곱에 벌점", "moonId": "m1", "moon": "규제"}

    def test_note_is_cleaned_and_capped(self):
        reply = {"gap": "L1과 L2를 섞음", "points": ["L2는 제곱", "", 3, "L1은 절댓값", "넷째", "다섯째"], "hook": "고무줄",
                 "question": "L2 벌점은?", "answer": "가중치 제곱의 합"}
        with patch.object(ex, "_json_reply", return_value=reply) as call:
            note = ex.reinforce(self.SPOT, "머신러닝", "ko")
        self.assertEqual(note["points"], ["L2는 제곱", "L1은 절댓값", "넷째"])
        self.assertEqual(note["question"], "L2 벌점은?")
        prompt = call.call_args.args[0][1]["content"]
        self.assertIn("이해도 30%", prompt)
        self.assertIn("L2는 가중치 제곱에 벌점", prompt)

    def test_foreign_planet_asks_the_check_in_its_language(self):
        with patch.object(ex, "_json_reply", return_value={"gap": "g", "points": ["p"]}) as call:
            ex.reinforce({**self.SPOT, "kind": "term"}, "영어", "en")
        self.assertIn("영어로", call.call_args.args[0][1]["content"].replace("English", "영어"))

    def test_bad_reply_is_none(self):
        with patch.object(ex, "_json_reply", side_effect=AIServiceError("x")):
            self.assertIsNone(ex.reinforce(self.SPOT, "p", "ko"))
        with patch.object(ex, "_json_reply", return_value={"points": [], "gap": ""}):
            self.assertIsNone(ex.reinforce(self.SPOT, "p", "ko"))

    def test_scout_weak_searches_only_for_the_weakest(self):
        spots = [{**self.SPOT, "id": f"r{i}", "title": f"t{i}"} for i in range(4)]
        found = [ss._item("blog", "b", "https://b.org/1", "b"), ss._item("blog", "b2", "https://b.org/2", "b"),
                 ss._item("video", "v", "https://youtube.com/watch?v=1", "youtube.com")]
        with patch.object(ex, "weak_material", return_value=("머신러닝", "ko", spots)), \
             patch.object(ex, "reinforce", return_value={"gap": "g", "points": ["p"], "hook": "", "question": "", "answer": ""}), \
             patch.object(ex, "search_queries", return_value=("en", "ko")), \
             patch.object(ss, "search", return_value=(found, [])) as search:
            result = ex.scout_weak("me", "p", spots)
        self.assertEqual(search.call_count, 2)
        self.assertEqual([len(s["supplies"]) for s in result["spots"]], [2, 2, 0, 0])
        self.assertEqual([i["kind"] for i in result["spots"][0]["supplies"]], ["blog", "video"])

    def test_all_notes_failing_is_an_error(self):
        with patch.object(ex, "weak_material", return_value=("p", "ko", [self.SPOT])), \
             patch.object(ex, "reinforce", return_value=None), \
             patch.object(ex, "weak_supplies", return_value=[]):
            with self.assertRaises(AIServiceError):
                ex.scout_weak("me", "p", [self.SPOT])

    def test_unknown_planet_is_404(self):
        with patch.object(ex, "weak_material", return_value=("", "ko", [])):
            with self.assertRaises(HTTPException) as raised:
                api.scout_weak(api.WeakScout(planetId="x", spots=[{"kind": "term", "id": "t"}]), "me")
        self.assertEqual(raised.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()

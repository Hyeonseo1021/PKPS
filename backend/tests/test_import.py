import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import imports
from app.services import import_service as imp
from app.services.ai_service import AIFormatError, cards_from_section



def tiny_pdf(text: str) -> bytes:
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out)); out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


CARD = {"title": "과적합", "summary": "훈련 데이터에만 맞음", "content": "첫 문단\n\n둘째 문단"}


class ReadingTests(unittest.TestCase):
    def test_page_text_prefers_the_article_and_skips_menus(self):
        page = ("<html><head><title>과적합 정리 &amp; 예시</title><script>var x=1</script></head><body>"
                "<nav>홈 메뉴</nav><article><h1>과적합</h1><p>" + "모델이 훈련 데이터를 외우는 현상. " * 10 + "</p>"
                "<p>둘째 문단</p></article><footer>저작권</footer></body></html>")
        title, text = imp.html_text(page)
        self.assertEqual(title, "과적합 정리 & 예시")
        self.assertIn("둘째 문단", text)
        self.assertNotIn("홈 메뉴", text)
        self.assertNotIn("저작권", text)
        self.assertNotIn("var x", text)

    def test_short_article_falls_back_to_the_whole_page(self):
        _, text = imp.html_text("<body><article>짧음</article><div>본문이 여기에 있어요</div></body>")
        self.assertIn("본문이 여기에", text)

    def test_korean_encodings(self):
        self.assertEqual(imp.decode_text("가나다".encode("cp949")), "가나다")
        self.assertEqual(imp.decode_text("\ufeff가나다".encode("utf-8")), "가나다")
        self.assertEqual(imp.decode_body('<meta charset="euc-kr">가'.encode("euc-kr"), "text/html"), '<meta charset="euc-kr">가')
        self.assertEqual(imp.decode_body("가".encode("utf-8"), "text/html; charset=utf-8"), "가")

    def test_sections_follow_paragraphs_and_report_leftovers(self):
        text = "\n\n".join(f"문단{i} " + "가" * 900 for i in range(30))
        sections, truncated = imp.split_sections(text, size=2000, limit=4)
        self.assertEqual(len(sections), 4)
        self.assertTrue(truncated)
        self.assertTrue(all(len(s) <= 2000 for s in sections))
        self.assertTrue(sections[0].startswith("문단0"))
        one, cut = imp.split_sections("짧은 글", size=2000)
        self.assertEqual((one, cut), (["짧은 글"], False))
        huge, _ = imp.split_sections("가" * 4500, size=2000, limit=10)
        self.assertEqual([len(s) for s in huge], [2000, 2000, 500])

    def test_card_text_becomes_escaped_paragraphs(self):
        self.assertEqual(imp.card_html("a <b>\n줄\n\n둘째"), "<p>a &lt;b&gt;<br>줄</p><p>둘째</p>")

    def test_text_is_read_from_a_real_pdf(self):
        # Guards pypdf upgrades: a one-page PDF made here, read back by the real library.
        self.assertEqual(imp.pdf_text(tiny_pdf("Gradient descent lowers the loss")), "Gradient descent lowers the loss")

    def test_scanned_or_empty_material_is_refused(self):
        with self.assertRaises(imp.SourceError):
            imp.preview("pdf", "x.pdf", "  \n ")
        with self.assertRaises(imp.SourceError):
            imp.pdf_text(b"not a pdf")


class UrlTests(unittest.TestCase):
    def test_malformed_addresses_are_refused_with_a_message(self):
        for url in ("http://a..b/", "http://host:99999/", "http://host:abc/", "ftp://example.com/x", "http://127.0.0.1:8001/health"):
            with self.subTest(url=url), self.assertRaises(imp.SourceError):
                imp._check_public(url)

    def test_a_pdf_that_cannot_be_parsed_is_a_readable_error(self):
        with patch.object(imp.pypdf, "PdfReader", side_effect=KeyError("/Root")):
            with self.assertRaises(imp.SourceError):
                imp.pdf_text(b"%PDF-1.7 damaged")

    def test_only_public_web_addresses(self):
        for url in ("ftp://example.com", "file:///C:/x", "http://127.0.0.1:8001/api", "http://localhost/", "http://192.168.0.1/"):
            with self.subTest(url=url), self.assertRaises(imp.SourceError):
                imp._check_public(url)

    def test_redirect_to_this_computer_is_refused(self):
        redirect = MagicMock(is_redirect=True, headers={"Location": "http://127.0.0.1/secret"})
        with patch.object(imp.socket, "getaddrinfo", side_effect=[[(None, None, None, None, ("93.184.216.34", 80))],
                                                                  [(None, None, None, None, ("127.0.0.1", 80))]]), \
             patch.object(imp.requests, "get", return_value=redirect):
            with self.assertRaises(imp.SourceError):
                imp.fetch_url("http://example.com/a")

    def test_fetches_a_page(self):
        page = MagicMock(is_redirect=False, status_code=200, headers={"Content-Type": "text/html; charset=utf-8"})
        page.iter_content.return_value = ["<title>제목</title><p>본문 내용</p>".encode("utf-8")]
        page.__enter__ = lambda self: self
        page.__exit__ = lambda self, *a: None
        with patch.object(imp.socket, "getaddrinfo", return_value=[(None, None, None, None, ("93.184.216.34", 80))]), \
             patch.object(imp.requests, "get", return_value=page):
            self.assertEqual(imp.fetch_url("https://example.com/"), ("제목", "본문 내용"))


class CardTests(unittest.TestCase):
    def test_each_section_gets_cards_and_failures_are_skipped(self):
        text = "\n\n".join("가" * 5000 for _ in range(3))
        with patch.object(imp, "cards_from_section", side_effect=[[CARD], AIFormatError("bad"), [CARD, CARD]]) as make:
            result = imp.preview("pdf", "강의.pdf", text)
        self.assertEqual(len(result["cards"]), 3)
        self.assertEqual(result["skipped"], 1)
        self.assertEqual(result["sections"], 3)
        self.assertIn("PDF 문서 '강의.pdf'", make.call_args_list[0].args[1])

    def test_all_sections_failing_is_an_error(self):
        with patch.object(imp, "cards_from_section", side_effect=AIFormatError("bad")):
            with self.assertRaises(AIFormatError):
                imp.preview("text", "", "가" * 100)

    def test_ai_cards_are_capped_and_checked(self):
        reply = json.dumps({"cards": [CARD] * 5})
        with patch("app.services.ai_service._call_lm_studio", return_value=reply):
            self.assertEqual(len(cards_from_section("글", "웹 글")), 3)
        with patch("app.services.ai_service._call_lm_studio", return_value=json.dumps({"cards": [{"title": "", "summary": "", "content": ""}]})):
            with self.assertRaises(AIFormatError):
                cards_from_section("글", "웹 글")


class ApiTests(unittest.TestCase):
    def test_save_writes_html_and_source(self):
        payload = imports.SaveRequest(cards=[CARD], kind="url", name="https://example.com")
        with patch.object(imports.neo4j_service, "moon_exists", return_value=True), \
             patch.object(imports.neo4j_service, "create_record", side_effect=lambda pid, rec: rec.model_dump()) as create:
            saved = imports.save("m1", payload, x_profile_id="p1")
        record = create.call_args.args[1]
        self.assertEqual(record.content, "<p>첫 문단</p><p>둘째 문단</p>")
        self.assertEqual(record.tags, ["가져옴", "웹"])
        self.assertEqual(json.loads(record.sourceMetadata), {"importedFrom": "url", "name": "https://example.com"})
        self.assertEqual(len(saved), 1)

    def test_save_to_a_missing_moon_is_404(self):
        with patch.object(imports.neo4j_service, "moon_exists", return_value=False):
            with self.assertRaises(HTTPException) as caught:
                imports.save("m1", imports.SaveRequest(cards=[CARD], kind="text"), x_profile_id="p1")
        self.assertEqual(caught.exception.status_code, 404)

    def test_bad_url_is_400(self):
        with self.assertRaises(HTTPException) as caught:
            imports.preview(imports.PreviewRequest(kind="url", url="http://localhost:8001"))
        self.assertEqual(caught.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()

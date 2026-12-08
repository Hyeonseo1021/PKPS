import unittest
from unittest.mock import MagicMock, patch

from app.services import search_service as module
from app.services.search_service import SearchService, cosine, lucene_query, snippet


def row(id, title, content='', vector=None, key=None, score=1.0):
    return {"id": id, "title": title, "summary": "", "content": content, "sourceType": "Blank",
            "moonId": "m", "moonName": "달", "planetId": "p", "planetName": "행성",
            "vector": vector, "embeddingKey": key, "score": score}


class FakeEmbedder:
    def __init__(self, model="embed-model", vectors=None):
        self._model = model
        self.vectors = vectors or {}
        self.calls = []

    def model(self):
        return self._model

    def embed(self, texts, kind="document"):
        self.calls.append((kind, list(texts)))
        return [self.vectors.get(text.split(" \n")[0], [0.0, 1.0]) for text in texts]


class HelperTests(unittest.TestCase):
    def test_query_is_escaped_and_latin_words_match_prefixes(self):
        self.assertEqual(lucene_query('L2 (정규화)'), 'l2 l2* \\(정규화\\)')
        self.assertEqual(lucene_query('   '), '')

    def test_snippet_centres_on_match_and_strips_html(self):
        text = '<p>' + '가' * 100 + ' 드롭아웃은 뉴런을 끈다 ' + '나' * 100 + '</p>'
        piece = snippet(text, '드롭아웃', width=40)
        self.assertIn('드롭아웃', piece)
        self.assertTrue(piece.startswith('…') and piece.endswith('…'))
        self.assertNotIn('<p>', piece)

    def test_korean_word_with_particle_still_finds_snippet(self):
        self.assertIn('과적합', snippet('모델의 과적합 현상', '과적이란', width=20))

    def test_only_multilingual_models_are_picked(self):
        embedder = module.Embedder()
        response = MagicMock()
        response.json.return_value = {"data": [{"id": "google/gemma-4-e2b"}, {"id": "text-embedding-nomic-embed-text-v1.5"},
                                               {"id": "text-embedding-multilingual-e5-small"}]}
        with patch.object(module.requests, 'get', return_value=response), patch.object(module.settings, 'LM_EMBEDDING_MODEL', ''):
            self.assertEqual(embedder.status(), {"model": "text-embedding-multilingual-e5-small",
                                                 "skipped": ["text-embedding-nomic-embed-text-v1.5"]})

    def test_english_only_model_means_keyword_search(self):
        embedder = module.Embedder()
        response = MagicMock()
        response.json.return_value = {"data": [{"id": "text-embedding-nomic-embed-text-v1.5"}]}
        with patch.object(module.requests, 'get', return_value=response), patch.object(module.settings, 'LM_EMBEDDING_MODEL', ''):
            self.assertIsNone(embedder.model())

    def test_cosine(self):
        self.assertAlmostEqual(cosine([1, 0], [1, 0]), 1.0)
        self.assertAlmostEqual(cosine([1, 0], [0, 1]), 0.0)
        self.assertEqual(cosine([0, 0], [1, 0]), 0.0)


class SearchTests(unittest.TestCase):
    def test_keyword_hits_first_then_meaning_matches_above_threshold(self):
        embedder = FakeEmbedder(vectors={'과적합': [1.0, 0.0], '정규화': [0.9, 0.3], '요리': [0.0, 1.0]})
        service = SearchService(embedder)
        rows = [row('a', '과적합'), row('b', '정규화'), row('c', '요리')]
        with patch.object(service, 'keyword_records', return_value=[row('a', '과적합', score=2.0)]), \
             patch.object(service, 'keyword_terms', return_value=[{'id': 't', 'term': 'x', 'score': 1}]), \
             patch.object(service, '_profile_records', return_value=rows), \
             patch.object(module, 'neo4j_client'):
            embedder.vectors['과적합'] = [1.0, 0.0]
            result = service.search('p', '과적합')
        self.assertTrue(result['semantic'])
        self.assertEqual([(r['id'], r['match']) for r in result['records']], [('a', 'keyword'), ('b', 'meaning')])
        self.assertEqual(result['terms'], [{'id': 't', 'term': 'x'}])

    def test_without_embedding_model_search_is_keyword_only(self):
        service = SearchService(FakeEmbedder(model=None))
        with patch.object(service, 'keyword_records', return_value=[]), patch.object(service, 'keyword_terms', return_value=[]):
            self.assertEqual(service.search('p', '과적합'), {'query': '과적합', 'records': [], 'terms': [], 'semantic': False})

    def test_only_changed_records_are_embedded_again(self):
        embedder = FakeEmbedder()
        service = SearchService(embedder)
        fresh = row('a', '같음')
        rows_first = [fresh, row('b', '새 기록')]
        with patch.object(module, 'neo4j_client'):
            with patch.object(service, '_profile_records', return_value=rows_first):
                service.embedded_records('p')
            key = rows_first[0]['key']
            with patch.object(service, '_profile_records', return_value=[row('a', '같음', vector=[1, 0], key=key), row('b', '바뀐 제목', vector=[1, 0], key='old')]):
                service.embedded_records('p')
        self.assertEqual([texts for _, texts in embedder.calls], [['같음', '새 기록'], ['바뀐 제목']])

    def test_related_by_meaning_excludes_itself_and_weak_matches(self):
        embedder = FakeEmbedder(vectors={'과적합': [1.0, 0.0], '정규화': [0.9, 0.3], '요리': [0.0, 1.0]})
        service = SearchService(embedder)
        rows = [row('a', '과적합'), row('b', '정규화'), row('c', '요리')]
        with patch.object(service, '_profile_records', return_value=rows), patch.object(module, 'neo4j_client'):
            result = service.related('p', 'a')
        self.assertEqual(result['mode'], 'meaning')
        self.assertEqual([item['id'] for item in result['items']], ['b'])

    def test_related_falls_back_to_shared_words(self):
        service = SearchService(FakeEmbedder(model=None))
        session = MagicMock()
        session.run.return_value.single.return_value = row('a', '과적합 정리')
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(module, 'neo4j_client', client), \
             patch.object(service, 'keyword_records', return_value=[row('b', '정규화', score=0.8)]) as keyword:
            result = service.related('p', 'a')
        self.assertEqual(result['mode'], 'keyword')
        self.assertEqual(result['items'][0]['id'], 'b')
        self.assertEqual(keyword.call_args.kwargs['exclude'], 'a')


if __name__ == '__main__':
    unittest.main()

import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../src/utils/apiError.ts';

test('server detail is shown for AI failures', async () => {
  const response = new Response(JSON.stringify({ detail: 'AI 서버에 연결할 수 없습니다.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(readApiResponse(response, '기본 오류'), error =>
    error instanceof ApiRequestError && error.message === 'AI 서버에 연결할 수 없습니다.');
});

test('invalid server responses use a clear fallback', async () => {
  const response = new Response('not JSON', { status: 502 });
  await assert.rejects(readApiResponse(response, '다시 시도해 주세요.'), error =>
    error instanceof ApiRequestError && error.message === '다시 시도해 주세요.');
  assert.equal(requestErrorMessage(new TypeError('Failed to fetch'), '연결을 확인해 주세요.'), '연결을 확인해 주세요.');
});

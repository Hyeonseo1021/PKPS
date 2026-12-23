import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiRequestError, readApiResponse, requestErrorMessage, requireApiSuccess } from '../src/utils/apiError.ts';

test('server detail is shown for AI failures', async () => {
  const response = new Response(JSON.stringify({ detail: 'AI 서버에 연결할 수 없습니다.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(readApiResponse(response, '기본 오류'), error =>
    error instanceof ApiRequestError && error.message === 'AI 서버에 연결할 수 없습니다.');
});

test('a rejected field says what is wrong instead of the generic message', async () => {
  const body = { detail: [{ type: 'string_too_long', loc: ['body', 'content'], msg: 'String should have at most 50000 characters', ctx: { max_length: 50000 } }] };
  const make = () => new Response(JSON.stringify(body), { status: 422, headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(readApiResponse(make(), '기본 오류'), error =>
    error instanceof ApiRequestError && error.message.includes('50,000자') && error.message.includes('content'));
  await assert.rejects(requireApiSuccess(make(), '기본 오류'), error => error instanceof ApiRequestError && error.message.includes('50,000자'));
  const empty = new Response(JSON.stringify({ detail: [] }), { status: 422 });
  await assert.rejects(readApiResponse(empty, '기본 오류'), error => error.message === '기본 오류');
});

test('invalid server responses use a clear fallback', async () => {
  const response = new Response('not JSON', { status: 502 });
  await assert.rejects(readApiResponse(response, '다시 시도해 주세요.'), error =>
    error instanceof ApiRequestError && error.message === '다시 시도해 주세요.');
  assert.equal(requestErrorMessage(new TypeError('Failed to fetch'), '연결을 확인해 주세요.'), '연결을 확인해 주세요.');
});

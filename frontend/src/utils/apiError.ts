export class ApiRequestError extends Error {}

/** The server's own words when it sent some. A rejected field (HTTP 422) arrives as a list, so say which field and why. */
function detailMessage(detail: unknown, fallback: string): string {
  if (typeof detail === 'string' && detail.trim()) return detail;
  const first: unknown = Array.isArray(detail) ? detail[0] : null;
  if (!first || typeof first !== 'object') return fallback;
  const { type, loc, ctx } = first as { type?: unknown; loc?: unknown; ctx?: Record<string, unknown> };
  const field = Array.isArray(loc) ? loc.filter(part => part !== 'body' && part !== 'query').join('.') : '';
  const where = field ? ` (${field})` : '';
  if (type === 'string_too_long' && typeof ctx?.max_length === 'number') return `내용이 너무 깁니다. ${ctx.max_length.toLocaleString()}자까지 넣을 수 있어요${where}.`;
  if (type === 'too_long' && typeof ctx?.max_length === 'number') return `항목이 너무 많습니다. ${ctx.max_length}개까지 넣을 수 있어요${where}.`;
  if (type === 'string_too_short' || type === 'missing') return `비어 있는 칸이 있습니다${where}.`;
  return `보낸 내용 중 받아들일 수 없는 값이 있습니다${where}.`;
}

export async function requireApiSuccess(response: Response, fallback: string): Promise<void> {
  if (response.ok) return;
  let detail: unknown;
  try {
    const data: unknown = await response.json();
    detail = data && typeof data === 'object' && 'detail' in data ? data.detail : null;
  } catch {
    // Some failures have no JSON body.
  }
  throw new ApiRequestError(detailMessage(detail, fallback));
}

export async function readApiResponse<T>(response: Response, fallback: string): Promise<T> {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ApiRequestError(fallback);
  }

  if (data === null || typeof data !== 'object') throw new ApiRequestError(fallback);

  if (!response.ok) {
    const detail = typeof data === 'object' && data !== null && 'detail' in data ? data.detail : null;
    throw new ApiRequestError(detailMessage(detail, fallback));
  }
  return data as T;
}

export function requestErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError ? error.message : fallback;
}

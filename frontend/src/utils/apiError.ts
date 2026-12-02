export class ApiRequestError extends Error {}

export async function requireApiSuccess(response: Response, fallback: string): Promise<void> {
  if (response.ok) return;
  let detail: unknown;
  try {
    const data: unknown = await response.json();
    detail = data && typeof data === 'object' && 'detail' in data ? data.detail : null;
  } catch {
    // Some failures have no JSON body.
  }
  throw new ApiRequestError(typeof detail === 'string' && detail.trim() ? detail : fallback);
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
    throw new ApiRequestError(typeof detail === 'string' && detail.trim() ? detail : fallback);
  }
  return data as T;
}

export function requestErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError ? error.message : fallback;
}

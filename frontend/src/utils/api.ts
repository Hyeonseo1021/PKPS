// The one place that knows where the PKPS backend runs.
export const API_ORIGIN = 'http://localhost:8001';
export const API_BASE = `${API_ORIGIN}/api`;

/** Headers for a request made on behalf of the current profile. */
export const profileHeaders = (profileId: string | null | undefined, json = false): Record<string, string> => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  'X-Profile-Id': profileId ?? '',
});

// Note images are stored as "/assets/<file>" so the backend's address can change.
// Older notes hold the full address ("http://localhost:8001/assets/..."), which also reads fine.
const STORED_ASSET = /(\bsrc=["'])\/assets\//g;
const FULL_ASSET = /(\bsrc=["'])https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/assets\//g;

/** Note HTML as shown in the app: image paths point at the backend. */
export const assetsForDisplay = (html: string) =>
  html.replace(FULL_ASSET, `$1${API_ORIGIN}/assets/`).replace(STORED_ASSET, `$1${API_ORIGIN}/assets/`);

/** Note HTML as saved: image paths without the backend's address. */
export const assetsForStorage = (html: string) => html.replace(FULL_ASSET, '$1/assets/');

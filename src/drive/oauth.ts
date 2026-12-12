import { DRIVE_SCOPE_STRING, expiryFromExpiresIn, type StoredToken } from './token';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface TokenClient {
  requestAccessToken: (override?: { prompt?: '' | 'consent' }) => void;
}

interface GoogleIdentity {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }) => TokenClient;
      revoke: (token: string, done?: () => void) => void;
    };
  };
}

function gis(): GoogleIdentity | null {
  return (window as unknown as { google?: GoogleIdentity }).google ?? null;
}

export function loadGisScript(): Promise<void> {
  if (gis()?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-gis="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Google sign-in failed to load')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.dataset.gis = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google sign-in failed to load'));
    document.head.appendChild(script);
  });
}

export async function requestAccessToken(clientId: string, prompt: '' | 'consent'): Promise<StoredToken> {
  await loadGisScript();
  const google = gis();
  if (!google) throw new Error('Google sign-in is unavailable');
  const now = Date.now();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE_STRING,
      callback: (response) => {
        if (!response.access_token || response.error) {
          reject(new Error(response.error || 'Sign-in was cancelled'));
          return;
        }
        resolve({
          accessToken: response.access_token,
          expiresAt: expiryFromExpiresIn(now, response.expires_in ?? 3600),
        });
      },
      error_callback: (error) => reject(new Error(error.message || error.type || 'Sign-in failed')),
    });
    client.requestAccessToken({ prompt });
  });
}

export async function revokeToken(token: string): Promise<void> {
  const google = gis();
  if (!google) return;
  await new Promise<void>((resolve) => {
    google.accounts.oauth2.revoke(token, () => resolve());
  });
}

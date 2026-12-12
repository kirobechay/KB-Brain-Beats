export interface StoredToken {
  accessToken: string;
  /** Epoch milliseconds when the access token expires. */
  expiresAt: number;
}

/** Refresh this long before the one-hour access token expires. */
export const REFRESH_LEAD_MS = 5 * 60 * 1000;

export const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
] as const;

export const DRIVE_SCOPE_STRING = DRIVE_SCOPES.join(' ');

export function expiryFromExpiresIn(now: number, expiresInSec: number): number {
  const seconds = Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3600;
  return now + seconds * 1000;
}

export function tokenExpired(expiresAt: number, now: number): boolean {
  return now >= expiresAt;
}

export function tokenNeedsRefresh(expiresAt: number, now: number): boolean {
  return now >= expiresAt - REFRESH_LEAD_MS;
}

/** Milliseconds until a silent refresh should run. 0 means immediately. */
export function refreshDelayMs(expiresAt: number, now: number): number {
  if (tokenNeedsRefresh(expiresAt, now)) return 0;
  return expiresAt - REFRESH_LEAD_MS - now;
}

export type TokenPhase = 'valid' | 'refresh' | 'expired';

export function tokenPhase(expiresAt: number, now: number): TokenPhase {
  if (tokenExpired(expiresAt, now)) return 'expired';
  if (tokenNeedsRefresh(expiresAt, now)) return 'refresh';
  return 'valid';
}

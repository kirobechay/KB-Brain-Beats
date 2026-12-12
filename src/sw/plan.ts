import { tokenExpired, type StoredToken } from '../drive/token';

export type StreamPlan =
  | { kind: 'offline' }
  | { kind: 'online'; accessToken: string; range: string | null }
  | { kind: 'unauthorized' }
  | { kind: 'bad-id' };

export function planStream(args: {
  fileId: string | null;
  hasOffline: boolean;
  token: StoredToken | null;
  now: number;
  range: string | null;
}): StreamPlan {
  if (!args.fileId) return { kind: 'bad-id' };
  if (args.hasOffline) return { kind: 'offline' };
  if (!args.token || tokenExpired(args.token.expiresAt, args.now)) return { kind: 'unauthorized' };
  return { kind: 'online', accessToken: args.token.accessToken, range: args.range };
}

export function driveMediaUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
}

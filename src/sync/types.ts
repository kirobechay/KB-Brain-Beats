export const SCHEMA_VERSION = 1;
export const TOMBSTONE_MS = 90 * 24 * 60 * 60 * 1000;
export const FOLD_AGE_MS = 400 * 24 * 60 * 60 * 1000;
export const STREAK_THRESHOLD_MIN = 10;
export const SYNC_FILENAME = 'kb-beats-sync.json';

export interface FavoriteEntry {
  addedAt: number;
  removedAt: number | null;
}

export interface AmbientLevels {
  brown: number;
  pink: number;
  drone: number;
}

export interface CustomPresetRecord {
  id: string;
  name: string;
  updatedAt: number;
  deleted: boolean;
  channel: string;
  beatHz: number;
  carrierHz: number;
  intensity: 'low' | 'medium' | 'high';
  ambient: AmbientLevels;
  timer: {
    kind: string;
    work?: number;
    short?: number;
    long?: number;
    every?: number;
    sleepMin?: number;
  };
}

export interface SessionRecord {
  id: string;
  start: number;
  focusSec: number;
  kind: string;
  presetId: string | null;
  channel: string | null;
  trackKeys: string[];
  /** Civil date where the session happened, YYYY-MM-DD. */
  localDate: string;
}

export interface FoldedSession {
  localDate: string;
  focusSec: number;
}

export interface PrefEntry {
  v: unknown;
  t: number;
}

export interface SyncDoc {
  schema: number;
  updatedAt: number;
  deviceId: string;
  favorites: Record<string, FavoriteEntry>;
  customPresets: CustomPresetRecord[];
  sessions: SessionRecord[];
  /** Sessions folded out of `sessions` so daily totals stay idempotent across devices. */
  foldedSessions: Record<string, FoldedSession>;
  /** Minutes per civil date, derived from foldedSessions. */
  dailyTotals: Record<string, number>;
  prefs: Record<string, PrefEntry>;
}

export function emptySync(deviceId: string, now: number): SyncDoc {
  return {
    schema: SCHEMA_VERSION,
    updatedAt: now,
    deviceId,
    favorites: {},
    customPresets: [],
    sessions: [],
    foldedSessions: {},
    dailyTotals: {},
    prefs: {},
  };
}

export function favoriteActive(entry: FavoriteEntry): boolean {
  if (entry.removedAt == null) return true;
  return entry.addedAt > entry.removedAt;
}

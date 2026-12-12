import {
  FOLD_AGE_MS,
  SCHEMA_VERSION,
  TOMBSTONE_MS,
  emptySync,
  favoriteActive,
  type CustomPresetRecord,
  type FavoriteEntry,
  type FoldedSession,
  type PrefEntry,
  type SessionRecord,
  type SyncDoc,
} from './types';

export interface MergeResult {
  doc: SyncDoc;
  readOnly: boolean;
  migrated: boolean;
}

function eventTime(entry: FavoriteEntry): number {
  return Math.max(entry.addedAt, entry.removedAt ?? Number.NEGATIVE_INFINITY);
}

function mergeFavorite(a?: FavoriteEntry, b?: FavoriteEntry): FavoriteEntry | undefined {
  if (!a) return b ? { ...b } : undefined;
  if (!b) return { ...a };
  const ta = eventTime(a);
  const tb = eventTime(b);
  if (ta !== tb) return ta > tb ? { ...a } : { ...b };
  const ra = a.removedAt ?? Number.NEGATIVE_INFINITY;
  const rb = b.removedAt ?? Number.NEGATIVE_INFINITY;
  if (ra !== rb) return ra > rb ? { ...a } : { ...b };
  return a.addedAt >= b.addedAt ? { ...a } : { ...b };
}

function mergePresets(a: readonly CustomPresetRecord[], b: readonly CustomPresetRecord[]): CustomPresetRecord[] {
  const map = new Map<string, CustomPresetRecord>();
  for (const preset of [...a, ...b]) {
    const prev = map.get(preset.id);
    const clone = { ...preset, ambient: { ...preset.ambient }, timer: { ...preset.timer } };
    if (!prev || preset.updatedAt > prev.updatedAt) {
      map.set(preset.id, clone);
      continue;
    }
    if (preset.updatedAt < prev.updatedAt) continue;
    if (preset.deleted !== prev.deleted) {
      if (preset.deleted) map.set(preset.id, clone);
      continue;
    }
    if (stableStringify(clone) > stableStringify(prev)) map.set(preset.id, clone);
  }
  return [...map.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

function cloneSession(session: SessionRecord): SessionRecord {
  return { ...session, trackKeys: session.trackKeys.slice() };
}

function preferSession(prev: SessionRecord, next: SessionRecord): SessionRecord {
  if (next.focusSec !== prev.focusSec) return next.focusSec > prev.focusSec ? next : prev;
  if (next.start !== prev.start) return next.start > prev.start ? next : prev;
  return stableStringify(next) > stableStringify(prev) ? next : prev;
}

function mergeSessions(a: readonly SessionRecord[], b: readonly SessionRecord[]): SessionRecord[] {
  const map = new Map<string, SessionRecord>();
  for (const session of [...a, ...b]) {
    const prev = map.get(session.id);
    const chosen = prev ? preferSession(prev, session) : session;
    map.set(session.id, cloneSession(chosen));
  }
  return [...map.values()].sort((x, y) => x.start - y.start || (x.id < y.id ? -1 : 1));
}

function mergeFolded(
  a: Record<string, FoldedSession>,
  b: Record<string, FoldedSession>,
): Record<string, FoldedSession> {
  const out: Record<string, FoldedSession> = { ...a };
  for (const [id, entry] of Object.entries(b)) {
    const prev = out[id];
    if (!prev || entry.focusSec > prev.focusSec || (entry.focusSec === prev.focusSec && entry.localDate > prev.localDate)) {
      out[id] = { ...entry };
    }
  }
  return out;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

function mergePrefs(a: Record<string, PrefEntry>, b: Record<string, PrefEntry>): Record<string, PrefEntry> {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: Record<string, PrefEntry> = {};
  for (const key of keys) {
    const pa = a[key];
    const pb = b[key];
    if (!pa && pb) out[key] = { v: pb.v, t: pb.t };
    else if (pa && !pb) out[key] = { v: pa.v, t: pa.t };
    else if (pa && pb) {
      if (pb.t > pa.t) out[key] = { v: pb.v, t: pb.t };
      else if (pa.t > pb.t) out[key] = { v: pa.v, t: pa.t };
      else out[key] = stableStringify(pa.v) >= stableStringify(pb.v) ? { v: pa.v, t: pa.t } : { v: pb.v, t: pb.t };
    }
  }
  return out;
}

function recomputeDaily(folded: Record<string, FoldedSession>): Record<string, number> {
  const minutes: Record<string, number> = {};
  const ids = Object.keys(folded).sort();
  for (const id of ids) {
    const entry = folded[id];
    if (!entry) continue;
    const add = entry.focusSec / 60;
    const prev = minutes[entry.localDate] ?? 0;
    minutes[entry.localDate] = Math.round((prev + add) * 1000) / 1000;
  }
  return minutes;
}

function foldOld(doc: SyncDoc, now: number): SyncDoc {
  const folded: Record<string, FoldedSession> = { ...doc.foldedSessions };
  const keep: SessionRecord[] = [];
  for (const session of doc.sessions) {
    if (now - session.start >= FOLD_AGE_MS) {
      if (!folded[session.id]) folded[session.id] = { localDate: session.localDate, focusSec: session.focusSec };
    } else {
      keep.push(session);
    }
  }
  return { ...doc, sessions: keep, foldedSessions: folded, dailyTotals: recomputeDaily(folded) };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Accept older or partial documents and normalize them to schema 1. */
export function migrateSync(input: unknown, fallbackDeviceId: string, now: number): { doc: SyncDoc; migrated: boolean } {
  const raw = asRecord(input);
  if (!raw) return { doc: emptySync(fallbackDeviceId, now), migrated: true };
  const schema = typeof raw.schema === 'number' ? raw.schema : 0;
  const base = emptySync(typeof raw.deviceId === 'string' ? raw.deviceId : fallbackDeviceId, now);
  const favorites: Record<string, FavoriteEntry> = {};
  const favRaw = asRecord(raw.favorites);
  if (favRaw) {
    for (const [key, value] of Object.entries(favRaw)) {
      const entry = asRecord(value);
      if (!entry || typeof entry.addedAt !== 'number') continue;
      favorites[key] = {
        addedAt: entry.addedAt,
        removedAt: typeof entry.removedAt === 'number' ? entry.removedAt : null,
      };
    }
  }
  const folded: Record<string, FoldedSession> = {};
  const foldedRaw = asRecord(raw.foldedSessions);
  if (foldedRaw) {
    for (const [key, value] of Object.entries(foldedRaw)) {
      const entry = asRecord(value);
      if (!entry || typeof entry.localDate !== 'string' || typeof entry.focusSec !== 'number') continue;
      folded[key] = { localDate: entry.localDate, focusSec: entry.focusSec };
    }
  }
  const dailyRaw = asRecord(raw.dailyTotals);
  if (Object.keys(folded).length === 0 && dailyRaw) {
    for (const [date, minutes] of Object.entries(dailyRaw)) {
      if (typeof minutes !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      folded[`legacy:${date}`] = { localDate: date, focusSec: Math.round(minutes * 60) };
    }
  }
  const sessions: SessionRecord[] = [];
  if (Array.isArray(raw.sessions)) {
    for (const value of raw.sessions) {
      const entry = asRecord(value);
      if (!entry || typeof entry.id !== 'string' || typeof entry.start !== 'number') continue;
      sessions.push({
        id: entry.id,
        start: entry.start,
        focusSec: typeof entry.focusSec === 'number' ? entry.focusSec : 0,
        kind: typeof entry.kind === 'string' ? entry.kind : 'focus',
        presetId: typeof entry.presetId === 'string' ? entry.presetId : null,
        channel: typeof entry.channel === 'string' ? entry.channel : null,
        trackKeys: Array.isArray(entry.trackKeys) ? entry.trackKeys.filter((key): key is string => typeof key === 'string') : [],
        localDate: typeof entry.localDate === 'string' ? entry.localDate : '1970-01-01',
      });
    }
  }
  const customPresets: CustomPresetRecord[] = [];
  if (Array.isArray(raw.customPresets)) {
    for (const value of raw.customPresets) {
      const entry = asRecord(value);
      if (!entry || typeof entry.id !== 'string' || typeof entry.name !== 'string') continue;
      const ambient = asRecord(entry.ambient);
      const timer = asRecord(entry.timer);
      customPresets.push({
        id: entry.id,
        name: entry.name,
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : 0,
        deleted: entry.deleted === true,
        channel: typeof entry.channel === 'string' ? entry.channel : 'lofi',
        beatHz: typeof entry.beatHz === 'number' ? entry.beatHz : 10,
        carrierHz: typeof entry.carrierHz === 'number' ? entry.carrierHz : 200,
        intensity: entry.intensity === 'low' || entry.intensity === 'high' ? entry.intensity : 'medium',
        ambient: {
          brown: typeof ambient?.brown === 'number' ? ambient.brown : 0,
          pink: typeof ambient?.pink === 'number' ? ambient.pink : 0,
          drone: typeof ambient?.drone === 'number' ? ambient.drone : 0,
        },
        timer: {
          kind: typeof timer?.kind === 'string' ? timer.kind : 'pomodoro',
          ...(typeof timer?.work === 'number' ? { work: timer.work } : {}),
          ...(typeof timer?.short === 'number' ? { short: timer.short } : {}),
          ...(typeof timer?.long === 'number' ? { long: timer.long } : {}),
          ...(typeof timer?.every === 'number' ? { every: timer.every } : {}),
          ...(typeof timer?.sleepMin === 'number' ? { sleepMin: timer.sleepMin } : {}),
        },
      });
    }
  }
  const prefs: Record<string, PrefEntry> = {};
  const prefRaw = asRecord(raw.prefs);
  if (prefRaw) {
    for (const [key, value] of Object.entries(prefRaw)) {
      const entry = asRecord(value);
      if (!entry || typeof entry.t !== 'number' || !('v' in entry)) continue;
      prefs[key] = { v: entry.v, t: entry.t };
    }
  }
  const doc: SyncDoc = {
    ...base,
    schema: schema > 0 ? schema : SCHEMA_VERSION,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    favorites,
    customPresets,
    sessions,
    foldedSessions: folded,
    dailyTotals: recomputeDaily(folded),
    prefs,
  };
  return { doc, migrated: schema !== SCHEMA_VERSION || Object.keys(folded).some((id) => id.startsWith('legacy:')) };
}

function pickDevice(a: SyncDoc, b: SyncDoc): string {
  if (a.updatedAt > b.updatedAt) return a.deviceId;
  if (b.updatedAt > a.updatedAt) return b.deviceId;
  return a.deviceId >= b.deviceId ? a.deviceId : b.deviceId;
}

/**
 * Conflict-safe merge. Favorites are tombstoned, presets and prefs are
 * last-write-wins, sessions are unioned by UUID. Commutative and idempotent.
 * Associative aside from tombstone compaction, which runs after last-write-wins.
 */
export function mergeSync(localInput: SyncDoc | unknown, remoteInput: SyncDoc | unknown, now: number): MergeResult {
  const localRaw = asRecord(localInput);
  const remoteRaw = asRecord(remoteInput);
  const localSchema = typeof localRaw?.schema === 'number' ? localRaw.schema : 0;
  const remoteSchema = typeof remoteRaw?.schema === 'number' ? remoteRaw.schema : 0;
  if (localSchema > SCHEMA_VERSION || remoteSchema > SCHEMA_VERSION) {
    const newer = localSchema >= remoteSchema ? localInput : remoteInput;
    const migrated = migrateSync(newer, 'unknown', now);
    return { doc: { ...migrated.doc, schema: Math.max(localSchema, remoteSchema) }, readOnly: true, migrated: false };
  }
  const local = migrateSync(localInput, 'local', now);
  const remote = migrateSync(remoteInput, 'remote', now);
  const a = local.doc;
  const b = remote.doc;
  const favorites: Record<string, FavoriteEntry> = {};
  for (const key of new Set([...Object.keys(a.favorites), ...Object.keys(b.favorites)])) {
    const merged = mergeFavorite(a.favorites[key], b.favorites[key]);
    if (!merged) continue;
    if (!favoriteActive(merged) && merged.removedAt != null && now - merged.removedAt > TOMBSTONE_MS) continue;
    favorites[key] = merged;
  }
  const customPresets = mergePresets(a.customPresets, b.customPresets).filter((preset) => {
    if (preset.deleted && now - preset.updatedAt > TOMBSTONE_MS) return false;
    return true;
  });
  const foldedSessions = mergeFolded(a.foldedSessions, b.foldedSessions);
  let doc: SyncDoc = {
    schema: SCHEMA_VERSION,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    deviceId: pickDevice(a, b),
    favorites,
    customPresets,
    sessions: mergeSessions(a.sessions, b.sessions),
    foldedSessions,
    dailyTotals: {},
    prefs: mergePrefs(a.prefs, b.prefs),
  };
  doc = foldOld(doc, now);
  return {
    doc,
    readOnly: false,
    migrated: local.migrated || remote.migrated,
  };
}

export function docsEqual(a: SyncDoc, b: SyncDoc): boolean {
  return stableStringify(a) === stableStringify(b);
}

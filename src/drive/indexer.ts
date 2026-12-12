export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  md5Checksum?: string;
  modifiedTime?: string;
  parents?: string[];
}

export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface ChannelStyle {
  id: string;
  name: string;
  accent: string;
  blurb: string;
  test: RegExp;
}

export const CHANNEL_STYLES: readonly ChannelStyle[] = [
  {
    id: 'cinematic',
    name: 'Cinematic',
    accent: '#d4a24c',
    blurb: 'Wide scores and slow-burn tension for deep work.',
    test: /cinematic/i,
  },
  {
    id: 'classic',
    name: 'Classic',
    accent: '#d7c4a3',
    blurb: 'Orchestral focus sessions with a steady pulse.',
    test: /classic/i,
  },
  {
    id: 'electronic',
    name: 'Electronic',
    accent: '#7eb8c9',
    blurb: 'Propulsive electronic beds for high-output blocks.',
    test: /electronic/i,
  },
  {
    id: 'lofi',
    name: 'Lo-Fi',
    accent: '#c9856a',
    blurb: 'Dusty, low-tempo loops for calm study.',
    test: /lo[\s-]?fi/i,
  },
];

export function matchChannel(folderName: string): ChannelStyle | null {
  return CHANNEL_STYLES.find((style) => style.test.test(folderName)) ?? null;
}

export interface ParsedTrackName {
  session: string;
  alt: boolean;
  title: string;
}

export function parseTrackName(filename: string): ParsedTrackName {
  const base = filename.replace(/\.[^.]+$/u, '').trim();
  const alt = /\(\s*alt\s*\)/i.test(base) || /(^|[\s_\-[(])alt([\s_\-)\]]|$)/i.test(base);
  let cleaned = base.replace(/\(\s*alt\s*\)/gi, ' ').replace(/(^|[\s_\-[(])alt(?=[\s_\-)\]]|$)/gi, ' ');
  cleaned = cleaned.replace(/[_]+/g, ' ');
  const sessionMatch = cleaned.match(/(\d{1,3})\s*[-.]\s*(\d{1,3})/);
  let session: string;
  if (sessionMatch?.[1] && sessionMatch[2]) {
    session = `${Number(sessionMatch[1])}-${String(Number(sessionMatch[2])).padStart(2, '0')}`;
    cleaned = cleaned.replace(sessionMatch[0], ' ');
  } else {
    const single = cleaned.match(/\b(\d{1,3})\b/);
    if (single?.[1]) {
      session = String(Number(single[1]));
      cleaned = cleaned.replace(single[0], ' ');
    } else {
      session = slug(base).slice(0, 32) || 'track';
    }
  }
  cleaned = cleaned
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')
    .trim();
  const core = cleaned || `Session ${session}`;
  const title = alt ? `${core} (Alt)` : core;
  return { session, alt, title };
}

export function trackKey(channelId: string, session: string, alt: boolean): string {
  return alt ? `${channelId}:${session}:alt` : `${channelId}:${session}`;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export interface TrackRecord {
  key: string;
  fileId: string;
  channelId: string;
  name: string;
  title: string;
  session: string;
  alt: boolean;
  size: number;
  md5: string;
  modifiedTime: string;
  durationSec: number | null;
}

export interface ChannelRecord {
  id: string;
  name: string;
  folderId: string;
  folderName: string;
  accent: string;
  blurb: string;
  known: boolean;
  trackKeys: string[];
}

export interface LibraryIndex {
  rootId: string;
  channels: ChannelRecord[];
  tracks: Record<string, TrackRecord>;
  indexedAt: number;
}

function isAudio(file: DriveFile): boolean {
  if (file.mimeType.startsWith('audio/')) return true;
  return /\.mp3$/i.test(file.name);
}

export function buildLibrary(rootId: string, entries: readonly DriveFile[], now: number): LibraryIndex {
  const folders = entries.filter((file) => file.mimeType === FOLDER_MIME && file.parents?.includes(rootId));
  const channels: ChannelRecord[] = folders
    .map((folder) => {
      const style = matchChannel(folder.name);
      const id = style?.id ?? `custom:${slug(folder.name) || folder.id}`;
      return {
        id,
        name: style?.name ?? folder.name,
        folderId: folder.id,
        folderName: folder.name,
        accent: style?.accent ?? '#b7b1a6',
        blurb: style?.blurb ?? 'A channel folder from your library.',
        known: Boolean(style),
        trackKeys: [],
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const byFolder = new Map(channels.map((channel) => [channel.folderId, channel]));
  const tracks: Record<string, TrackRecord> = {};
  const usedKeys = new Set<string>();

  for (const file of entries) {
    if (!isAudio(file)) continue;
    const parent = file.parents?.find((id) => byFolder.has(id));
    if (!parent) continue;
    const channel = byFolder.get(parent);
    if (!channel) continue;
    const parsed = parseTrackName(file.name);
    let key = trackKey(channel.id, parsed.session, parsed.alt);
    if (usedKeys.has(key)) key = `${key}:${file.id.slice(0, 6)}`;
    usedKeys.add(key);
    const record: TrackRecord = {
      key,
      fileId: file.id,
      channelId: channel.id,
      name: file.name,
      title: parsed.title,
      session: parsed.session,
      alt: parsed.alt,
      size: Number(file.size ?? 0) || 0,
      md5: file.md5Checksum ?? '',
      modifiedTime: file.modifiedTime ?? '',
      durationSec: null,
    };
    tracks[key] = record;
    channel.trackKeys.push(key);
  }

  for (const channel of channels) {
    channel.trackKeys.sort((a, b) => {
      const ta = tracks[a];
      const tb = tracks[b];
      if (!ta || !tb) return a.localeCompare(b);
      if (ta.session !== tb.session) return ta.session.localeCompare(tb.session, undefined, { numeric: true });
      if (ta.alt !== tb.alt) return ta.alt ? 1 : -1;
      return ta.title.localeCompare(tb.title);
    });
  }

  return { rootId, channels, tracks, indexedAt: now };
}

export function rememberDuration(library: LibraryIndex, key: string, durationSec: number): LibraryIndex {
  const track = library.tracks[key];
  if (!track || !Number.isFinite(durationSec) || durationSec <= 0) return library;
  return {
    ...library,
    tracks: {
      ...library.tracks,
      [key]: { ...track, durationSec },
    },
  };
}

export function visibleTrackKeys(library: LibraryIndex, channelId: string, showAlts: boolean): string[] {
  const channel = library.channels.find((item) => item.id === channelId);
  if (!channel) return [];
  return channel.trackKeys.filter((key) => {
    const track = library.tracks[key];
    if (!track) return false;
    return showAlts || !track.alt;
  });
}

export interface LibraryDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

export function diffLibraries(prev: LibraryIndex | null, next: LibraryIndex): LibraryDiff {
  if (!prev) return { added: Object.keys(next.tracks), removed: [], changed: [] };
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  const prevKeys = new Set(Object.keys(prev.tracks));
  for (const key of Object.keys(next.tracks)) {
    const before = prev.tracks[key];
    const after = next.tracks[key];
    if (!before || !after) {
      added.push(key);
      continue;
    }
    prevKeys.delete(key);
    if (before.md5 !== after.md5 || before.fileId !== after.fileId || before.size !== after.size) {
      changed.push(key);
    }
  }
  for (const key of prevKeys) removed.push(key);
  return { added, removed, changed };
}

import { describe, expect, it } from 'vitest';
import { downloadDecision, formatBytes, resumeRange } from '../src/drive/downloads';
import { childrenQuery, parseFolderId, rootFolderQuery } from '../src/drive/folder';
import { buildLibrary, diffLibraries, parseTrackName, trackKey, visibleTrackKeys, type DriveFile } from '../src/drive/indexer';
import { expiryFromExpiresIn, refreshDelayMs, tokenPhase } from '../src/drive/token';
import { buildAudioResponse, parseRangeHeader, parseStreamFileId } from '../src/sw/range';
import { planStream } from '../src/sw/plan';

const FOLDER = 'application/vnd.google-apps.folder';

function file(partial: DriveFile): DriveFile {
  return partial;
}

describe('folder discovery', () => {
  it('reads a folder id from a link or a raw id', () => {
    expect(parseFolderId('https://drive.google.com/drive/folders/1AbC-def_GHIjklmnop')).toBe('1AbC-def_GHIjklmnop');
    expect(parseFolderId('https://drive.google.com/open?id=1AbC-def_GHIjklmnop')).toBe('1AbC-def_GHIjklmnop');
    expect(parseFolderId('1AbC-def_GHIjklmnop')).toBe('1AbC-def_GHIjklmnop');
    expect(parseFolderId('not a folder')).toBeNull();
    expect(rootFolderQuery()).toContain("name = 'KB Brain Beats'");
    expect(childrenQuery("bad'id")).toBeNull();
    expect(childrenQuery('1AbC-def_GHIjklmnop')).toContain("'1AbC-def_GHIjklmnop' in parents");
  });
});

describe('library index', () => {
  const entries: DriveFile[] = [
    file({ id: 'root', name: 'KB Brain Beats', mimeType: FOLDER, parents: ['drive-root'] }),
    file({ id: 'cin', name: 'Cinematic', mimeType: FOLDER, parents: ['root'] }),
    file({ id: 'cls', name: 'Classic', mimeType: FOLDER, parents: ['root'] }),
    file({ id: 'ele', name: 'Electronic', mimeType: FOLDER, parents: ['root'] }),
    file({ id: 'lo', name: 'Lofi Deep Focus', mimeType: FOLDER, parents: ['root'] }),
    file({
      id: 'file-a',
      name: 'LoFi Deep Focus 2-15 (Alt).mp3',
      mimeType: 'audio/mpeg',
      size: '28000000',
      md5Checksum: 'aaa',
      parents: ['lo'],
    }),
    file({
      id: 'file-b',
      name: 'LoFi Deep Focus 2-15.mp3',
      mimeType: 'audio/mpeg',
      size: '27000000',
      md5Checksum: 'bbb',
      parents: ['lo'],
    }),
    file({
      id: 'file-c',
      name: 'Electronic_12.mp3',
      mimeType: 'audio/mpeg',
      size: '1000',
      md5Checksum: 'ccc',
      parents: ['ele'],
    }),
    file({
      id: 'file-d',
      name: 'classic-4-08-alt.mp3',
      mimeType: 'audio/mpeg',
      size: '1000',
      md5Checksum: 'ddd',
      parents: ['cls'],
    }),
  ];

  it('tags alternates and builds stable track keys from the session number', () => {
    expect(parseTrackName('LoFi Deep Focus 2-15 (Alt).mp3')).toMatchObject({
      session: '2-15',
      alt: true,
      title: 'LoFi Deep Focus (Alt)',
    });
    expect(parseTrackName('Electronic_12.mp3')).toMatchObject({ session: '12', alt: false });
    expect(parseTrackName('classic-4-08-alt.mp3')).toMatchObject({ session: '4-08', alt: true });
    expect(trackKey('lofi', '2-15', true)).toBe('lofi:2-15:alt');
    const library = buildLibrary('root', entries, 10);
    expect(library.channels.map((channel) => channel.id).sort()).toEqual(['cinematic', 'classic', 'electronic', 'lofi']);
    expect(library.tracks['lofi:2-15']?.alt).toBe(false);
    expect(library.tracks['lofi:2-15:alt']?.title).toContain('(Alt)');
    expect(library.tracks['classic:4-08:alt']?.alt).toBe(true);
    expect(visibleTrackKeys(library, 'lofi', false)).toEqual(['lofi:2-15']);
    expect(visibleTrackKeys(library, 'lofi', true)).toEqual(['lofi:2-15', 'lofi:2-15:alt']);
  });

  it('diffs a refreshed manifest by checksum', () => {
    const first = buildLibrary('root', entries, 10);
    const changed = entries.map((entry) =>
      entry.id === 'file-b' ? { ...entry, md5Checksum: 'zzz', size: '9' } : entry,
    );
    const next = buildLibrary('root', changed, 20);
    const diff = diffLibraries(first, next);
    expect(diff.changed).toContain('lofi:2-15');
    expect(diff.added).toEqual([]);
    expect(diffLibraries(null, next).added.length).toBeGreaterThan(0);
  });
});

describe('tokens', () => {
  const now = 1_000_000;

  it('refreshes five minutes before the hour and reports expiry', () => {
    const expiresAt = expiryFromExpiresIn(now, 3600);
    expect(expiresAt - now).toBe(3_600_000);
    expect(tokenPhase(expiresAt, now)).toBe('valid');
    expect(refreshDelayMs(expiresAt, now)).toBe(55 * 60_000);
    expect(tokenPhase(expiresAt, expiresAt - 4 * 60_000)).toBe('refresh');
    expect(refreshDelayMs(expiresAt, expiresAt - 4 * 60_000)).toBe(0);
    expect(tokenPhase(expiresAt, expiresAt)).toBe('expired');
  });
});

describe('byte ranges', () => {
  const bytes = new Uint8Array(100);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i;

  it('answers 206 Partial Content with Content-Range for a slice', () => {
    const parsed = parseRangeHeader('bytes=10-19', 100);
    expect(parsed).toEqual({ kind: 'partial', start: 10, end: 19 });
    const response = buildAudioResponse(bytes, 'bytes=10-19');
    expect(response.status).toBe(206);
    expect(response.headers['Content-Range']).toBe('bytes 10-19/100');
    expect(response.headers['Content-Length']).toBe('10');
    expect(response.headers['Accept-Ranges']).toBe('bytes');
    expect(Array.from(response.body ?? [])).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  });

  it('supports open-ended and suffix ranges and rejects garbage', () => {
    expect(buildAudioResponse(bytes, 'bytes=90-').status).toBe(206);
    expect(buildAudioResponse(bytes, 'bytes=90-').headers['Content-Range']).toBe('bytes 90-99/100');
    expect(buildAudioResponse(bytes, 'bytes=-5').headers['Content-Range']).toBe('bytes 95-99/100');
    expect(buildAudioResponse(bytes, null).status).toBe(200);
    expect(buildAudioResponse(bytes, 'bytes=100-120').status).toBe(416);
    expect(parseStreamFileId('/repo/gdrive-stream/1AbCdefgHIJK')).toBe('1AbCdefgHIJK');
    expect(parseStreamFileId('/favicon.ico')).toBeNull();
  });
});

describe('stream plan', () => {
  it('prefers the offline copy, then a live range request, then 401', () => {
    expect(planStream({ fileId: null, hasOffline: false, token: null, now: 0, range: null }).kind).toBe('bad-id');
    expect(
      planStream({
        fileId: 'abc12345',
        hasOffline: true,
        token: null,
        now: 0,
        range: 'bytes=0-1',
      }).kind,
    ).toBe('offline');
    const online = planStream({
      fileId: 'abc12345',
      hasOffline: false,
      token: { accessToken: 'tok', expiresAt: 10_000 },
      now: 1_000,
      range: 'bytes=0-99',
    });
    expect(online).toEqual({ kind: 'online', accessToken: 'tok', range: 'bytes=0-99' });
    expect(
      planStream({
        fileId: 'abc12345',
        hasOffline: false,
        token: { accessToken: 'tok', expiresAt: 500 },
        now: 500,
        range: null,
      }).kind,
    ).toBe('unauthorized');
  });
});

describe('downloads', () => {
  it('blocks a download that would pass the cap or the free quota', () => {
    expect(downloadDecision({ trackBytes: 10, alreadyOfflineBytes: 0 }).ok).toBe(true);
    expect(downloadDecision({ trackBytes: 0, alreadyOfflineBytes: 0 })).toEqual({ ok: false, reason: 'empty' });
    expect(downloadDecision({ trackBytes: 20, alreadyOfflineBytes: 90, capBytes: 100 })).toEqual({ ok: false, reason: 'cap' });
    expect(
      downloadDecision({ trackBytes: 50, alreadyOfflineBytes: 0, estimateQuota: 100, estimateUsage: 80 }),
    ).toEqual({ ok: false, reason: 'quota' });
    expect(resumeRange(0, 100)).toBeNull();
    expect(resumeRange(40, 100)).toBe('bytes=40-');
    expect(resumeRange(100, 100)).toBe('complete');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });
});

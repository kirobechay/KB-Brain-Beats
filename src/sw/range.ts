export interface BuiltResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | null;
}

export function parseRangeHeader(
  header: string | null,
  total: number,
): { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' } {
  if (!header) return { kind: 'full' };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || total < 0) return { kind: 'unsatisfiable' };
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (startRaw === '' && endRaw === '') return { kind: 'unsatisfiable' };
  if (total === 0) return { kind: 'unsatisfiable' };
  if (startRaw === '') {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: 'unsatisfiable' };
    const start = Math.max(0, total - suffix);
    return { kind: 'partial', start, end: total - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0 || start >= total) return { kind: 'unsatisfiable' };
  let end = endRaw === '' ? total - 1 : Number(endRaw);
  if (!Number.isFinite(end) || end < start) return { kind: 'unsatisfiable' };
  end = Math.min(end, total - 1);
  return { kind: 'partial', start, end };
}

export function contentRangeHeader(start: number, end: number, total: number): string {
  return `bytes ${start}-${end}/${total}`;
}

export function buildAudioResponse(bytes: Uint8Array, rangeHeader: string | null, contentType = 'audio/mpeg'): BuiltResponse {
  const total = bytes.byteLength;
  const parsed = parseRangeHeader(rangeHeader, total);
  if (parsed.kind === 'unsatisfiable') {
    return {
      status: 416,
      headers: {
        'Content-Range': `bytes */${total}`,
        'Accept-Ranges': 'bytes',
      },
      body: null,
    };
  }
  if (parsed.kind === 'full') {
    return {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=0',
      },
      body: bytes,
    };
  }
  const body = bytes.subarray(parsed.start, parsed.end + 1);
  return {
    status: 206,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(body.byteLength),
      'Content-Range': contentRangeHeader(parsed.start, parsed.end, total),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0',
    },
    body,
  };
}

export function parseStreamFileId(pathname: string): string | null {
  const marker = '/gdrive-stream/';
  const index = pathname.indexOf(marker);
  if (index === -1) return null;
  const rest = pathname.slice(index + marker.length).split('/')[0] ?? '';
  let id = rest;
  try {
    id = decodeURIComponent(rest);
  } catch {
    return null;
  }
  if (!/^[a-zA-Z0-9_-]{8,}$/.test(id)) return null;
  return id;
}

export function offlineCacheUrl(scope: string, fileId: string): string {
  const base = scope.endsWith('/') ? scope : `${scope}/`;
  return `${base}offline/${fileId}`;
}

import { idbDel, idbGet, idbSet } from '../storage/idb';
import { DriveAuthError } from './api';
import { driveMediaUrl } from '../sw/plan';

export const AUDIO_CACHE = 'kb-beats-offline-v1';

export function offlineUrl(fileId: string): string {
  const scope = new URL(import.meta.env.BASE_URL, location.origin);
  return new URL(`offline/${encodeURIComponent(fileId)}`, scope).toString();
}

export async function isOffline(fileId: string): Promise<boolean> {
  if (!('caches' in window)) return false;
  const cache = await caches.open(AUDIO_CACHE);
  return Boolean(await cache.match(offlineUrl(fileId)));
}

export async function deleteOffline(fileId: string): Promise<void> {
  if (!('caches' in window)) return;
  const cache = await caches.open(AUDIO_CACHE);
  await cache.delete(offlineUrl(fileId));
  await idbDel(partialKey(fileId));
}

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  const estimate = (await navigator.storage?.estimate?.()) ?? {};
  const persisted = (await navigator.storage?.persisted?.()) ?? false;
  return {
    usage: estimate.usage ?? 0,
    quota: estimate.quota ?? 0,
    persisted,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

export async function verifyOfflineSizes(entries: readonly { fileId: string; size: number }[]): Promise<string[]> {
  if (!('caches' in window)) return [];
  const cache = await caches.open(AUDIO_CACHE);
  const missing: string[] = [];
  for (const entry of entries) {
    const cached = await cache.match(offlineUrl(entry.fileId));
    if (!cached) {
      missing.push(entry.fileId);
      continue;
    }
    const declared = Number(cached.headers.get('Content-Length'));
    if (entry.size > 0 && declared > 0 && Math.abs(declared - entry.size) > 4096) missing.push(entry.fileId);
  }
  return missing;
}

function partialKey(fileId: string): string {
  return `partial:${fileId}`;
}

export async function downloadToCache(options: {
  fileId: string;
  token: string;
  size: number;
  signal: AbortSignal;
  onProgress: (loaded: number, total: number) => void;
}): Promise<void> {
  const cache = await caches.open(AUDIO_CACHE);
  const url = offlineUrl(options.fileId);
  if (await cache.match(url)) {
    options.onProgress(options.size || 1, options.size || 1);
    return;
  }
  let partial = (await idbGet<Blob>(partialKey(options.fileId))) ?? new Blob();
  const headers: Record<string, string> = { Authorization: `Bearer ${options.token}` };
  if (partial.size > 0) headers.Range = `bytes=${partial.size}-`;
  const response = await fetch(driveMediaUrl(options.fileId), { headers, signal: options.signal });
  if (response.status === 401) throw new DriveAuthError();
  if (partial.size > 0 && response.status === 200) partial = new Blob();
  if (!response.ok && response.status !== 206) throw new Error(`Download failed (${response.status})`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Download had no body');
  const chunks: BlobPart[] = [];
  if (partial.size > 0) chunks.push(partial);
  let loaded = partial.size;
  const headerLength = Number(response.headers.get('Content-Length')) || 0;
  const total = Math.max(options.size, loaded + headerLength, 1);
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      if (!step.value) continue;
      chunks.push(step.value);
      loaded += step.value.byteLength;
      options.onProgress(loaded, Math.max(total, loaded));
    }
    const blob = new Blob(chunks, { type: 'audio/mpeg' });
    await cache.put(
      url,
      new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Content-Length': String(blob.size),
          'Accept-Ranges': 'bytes',
        },
      }),
    );
    await idbDel(partialKey(options.fileId));
  } catch (error) {
    if (chunks.length > 0 && !(error instanceof DOMException && error.name === 'AbortError')) {
      await idbSet(partialKey(options.fileId), new Blob(chunks, { type: 'audio/mpeg' }));
    }
    if (error instanceof DOMException && error.name === 'AbortError' && chunks.length > 0) {
      await idbSet(partialKey(options.fileId), new Blob(chunks, { type: 'audio/mpeg' }));
    }
    throw error;
  }
}

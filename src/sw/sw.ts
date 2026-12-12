/// <reference lib="webworker" />

import { idbGet } from '../storage/idb';
import type { StoredToken } from '../drive/token';
import { buildAudioResponse, offlineCacheUrl, parseStreamFileId } from './range';
import { driveMediaUrl, planStream } from './plan';

declare const self: ServiceWorkerGlobalScope;

const APP_CACHE = 'kb-beats-shell-v1';
const AUDIO_CACHE = 'kb-beats-offline-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (url.pathname.includes('/gdrive-stream/')) {
    event.respondWith(handleStream(event.request));
    return;
  }
  if (url.pathname.includes('/offline/')) return;
  event.respondWith(networkFirst(event.request));
});

async function notify(message: unknown): Promise<void> {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const client of clients) client.postMessage(message);
}

async function handleStream(request: Request): Promise<Response> {
  const fileId = parseStreamFileId(new URL(request.url).pathname);
  const range = request.headers.get('Range');
  const cache = await caches.open(AUDIO_CACHE);
  const cached = fileId ? await cache.match(offlineCacheUrl(self.registration.scope, fileId)) : undefined;
  const token = (await idbGet<StoredToken>('token')) ?? null;
  const plan = planStream({
    fileId,
    hasOffline: Boolean(cached),
    token,
    now: Date.now(),
    range,
  });
  if (plan.kind === 'bad-id') return new Response('Bad stream id', { status: 400 });
  if (plan.kind === 'unauthorized') {
    await notify({ type: 'auth-required' });
    return new Response('Unauthorized', { status: 401 });
  }
  if (plan.kind === 'offline' && cached) {
    const bytes = new Uint8Array(await cached.arrayBuffer());
    const built = buildAudioResponse(bytes, range);
    const body = built.body ? built.body.slice() : null;
    return new Response(body, { status: built.status, headers: built.headers });
  }
  if (plan.kind !== 'online' || !fileId) return new Response('Unauthorized', { status: 401 });
  const headers = new Headers({ Authorization: `Bearer ${plan.accessToken}` });
  if (plan.range) headers.set('Range', plan.range);
  let upstream: Response;
  try {
    upstream = await fetch(driveMediaUrl(fileId), { headers });
  } catch {
    return new Response('Drive unreachable', { status: 502 });
  }
  if (upstream.status === 401) {
    await notify({ type: 'auth-required' });
    return new Response('Unauthorized', { status: 401 });
  }
  const outHeaders = new Headers(upstream.headers);
  outHeaders.set('Accept-Ranges', 'bytes');
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: outHeaders });
}

async function networkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(APP_CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const index = await cache.match(new URL('./', self.registration.scope));
      if (index) return index;
    }
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
}

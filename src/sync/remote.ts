import type { SyncDoc } from './types';
import { SYNC_FILENAME } from './types';
import { DriveAuthError } from '../drive/api';

interface Listed {
  files?: { id: string; name: string }[];
}

async function authorized(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) throw new DriveAuthError();
  return response;
}

export async function findSyncFileId(token: string): Promise<string | null> {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name = '${SYNC_FILENAME}' and trashed = false`,
    fields: 'files(id,name)',
    pageSize: '10',
  });
  const response = await authorized(token, `https://www.googleapis.com/drive/v3/files?${params}`);
  if (!response.ok) throw new Error(`Sync lookup failed (${response.status})`);
  const data = (await response.json()) as Listed;
  return data.files?.[0]?.id ?? null;
}

export async function readSyncFile(token: string, fileId: string): Promise<unknown> {
  const response = await authorized(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Sync read failed (${response.status})`);
  return response.json();
}

export async function createSyncFile(token: string, doc: SyncDoc): Promise<string> {
  const boundary = 'kb-beats-sync';
  const metadata = { name: SYNC_FILENAME, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(doc),
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const response = await authorized(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!response.ok) throw new Error(`Sync create failed (${response.status})`);
  const created = (await response.json()) as { id?: string };
  if (!created.id) throw new Error('Sync create returned no id');
  return created.id;
}

export async function updateSyncFile(token: string, fileId: string, doc: SyncDoc): Promise<void> {
  const response = await authorized(
    token,
    `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    },
  );
  if (!response.ok) throw new Error(`Sync write failed (${response.status})`);
}

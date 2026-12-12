import type { DriveFile } from './indexer';

export class DriveAuthError extends Error {
  constructor() {
    super('Drive authorization expired');
    this.name = 'DriveAuthError';
  }
}

interface ListResponse {
  files?: DriveFile[];
  nextPageToken?: string;
}

export async function listFiles(token: string, query: string, spaces?: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: query,
      fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum,modifiedTime,parents)',
      pageSize: '1000',
    });
    if (pageToken) params.set('pageToken', pageToken);
    if (spaces) params.set('spaces', spaces);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) throw new DriveAuthError();
    if (!response.ok) throw new Error(`Drive list failed (${response.status})`);
    const data = (await response.json()) as ListResponse;
    files.push(...(data.files ?? []));
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

const FOLDER_ID = /^[a-zA-Z0-9_-]{10,}$/;

export function parseFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const fromPath = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (fromPath?.[1]) return fromPath[1];
    const fromQuery = url.searchParams.get('id');
    if (fromQuery && FOLDER_ID.test(fromQuery)) return fromQuery;
  } catch {
    /* not a URL */
  }
  const embedded = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (embedded?.[1]) return embedded[1];
  if (FOLDER_ID.test(trimmed)) return trimmed;
  return null;
}

export function sanitizeFolderId(id: string): string | null {
  const trimmed = id.trim();
  return FOLDER_ID.test(trimmed) ? trimmed : null;
}

export const LIBRARY_FOLDER_NAME = 'KB Brain Beats';

export function rootFolderQuery(): string {
  return `name = '${LIBRARY_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false`;
}

export function childrenQuery(folderId: string): string | null {
  const safe = sanitizeFolderId(folderId);
  if (!safe) return null;
  return `'${safe}' in parents and trashed = false`;
}

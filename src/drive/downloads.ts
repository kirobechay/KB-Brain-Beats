export const DEFAULT_CAP_BYTES = 2 * 1024 * 1024 * 1024;

export type DownloadBlock = 'empty' | 'cap' | 'quota';

export function downloadDecision(args: {
  trackBytes: number;
  alreadyOfflineBytes: number;
  estimateQuota?: number;
  estimateUsage?: number;
  capBytes?: number;
}): { ok: true } | { ok: false; reason: DownloadBlock } {
  if (!Number.isFinite(args.trackBytes) || args.trackBytes <= 0) return { ok: false, reason: 'empty' };
  const cap = args.capBytes ?? DEFAULT_CAP_BYTES;
  if (args.alreadyOfflineBytes + args.trackBytes > cap) return { ok: false, reason: 'cap' };
  if (args.estimateQuota != null && args.estimateUsage != null) {
    const free = args.estimateQuota - args.estimateUsage;
    if (args.trackBytes > free) return { ok: false, reason: 'quota' };
  }
  return { ok: true };
}

/** Range header for a resumable download. `complete` means nothing remains. */
export function resumeRange(haveBytes: number, total: number): string | 'complete' | null {
  if (!Number.isFinite(haveBytes) || haveBytes <= 0) return null;
  if (Number.isFinite(total) && haveBytes >= total) return 'complete';
  return `bytes=${Math.floor(haveBytes)}-`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

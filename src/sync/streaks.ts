import { STREAK_THRESHOLD_MIN, type SyncDoc } from './types';

export function localDateFromEpoch(epochMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  const day = parts.find((part) => part.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function minutesByDate(doc: SyncDoc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [date, minutes] of Object.entries(doc.dailyTotals)) out[date] = minutes;
  for (const session of doc.sessions) {
    const prev = out[session.localDate] ?? 0;
    out[session.localDate] = Math.round((prev + session.focusSec / 60) * 1000) / 1000;
  }
  return out;
}

/**
 * A day counts toward the streak at or above `threshold` minutes.
 * Today is allowed to still be in progress: if it is under the threshold,
 * the streak is counted from yesterday.
 */
export function currentStreak(doc: SyncDoc, today: string, threshold = STREAK_THRESHOLD_MIN): number {
  const minutes = minutesByDate(doc);
  let cursor = (minutes[today] ?? 0) >= threshold ? today : addDays(today, -1);
  let streak = 0;
  while ((minutes[cursor] ?? 0) >= threshold) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function totalFocusMinutes(doc: SyncDoc): number {
  const minutes = minutesByDate(doc);
  return Object.values(minutes).reduce((sum, value) => sum + value, 0);
}

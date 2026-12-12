import { describe, expect, it } from 'vitest';
import { docsEqual, mergeSync } from '../src/sync/merge';
import { currentStreak, localDateFromEpoch, minutesByDate } from '../src/sync/streaks';
import { FOLD_AGE_MS, TOMBSTONE_MS, emptySync, favoriteActive, type SessionRecord, type SyncDoc } from '../src/sync/types';

const DAY = 24 * 60 * 60 * 1000;

function session(partial: Partial<SessionRecord> & Pick<SessionRecord, 'id' | 'start' | 'localDate'>): SessionRecord {
  return {
    focusSec: 25 * 60,
    kind: 'pomodoro',
    presetId: 'deep-focus',
    channel: 'electronic',
    trackKeys: ['electronic:1-01'],
    ...partial,
  };
}

describe('sync merge', () => {
  const now = Date.UTC(2026, 5, 1);

  it('is commutative, idempotent, and associative for live records', () => {
    const a = emptySync('phone', now - 1000);
    a.favorites['lofi:2-15'] = { addedAt: now - 5000, removedAt: null };
    a.sessions.push(session({ id: 's1', start: now - DAY, localDate: '2026-05-31' }));
    a.prefs.crossfade = { v: 8, t: now - 2000 };
    a.customPresets.push({
      id: 'night',
      name: 'Night',
      updatedAt: now - 3000,
      deleted: false,
      channel: 'lofi',
      beatHz: 4,
      carrierHz: 136,
      intensity: 'low',
      ambient: { brown: 0.2, pink: 0, drone: 0 },
      timer: { kind: 'sleep', sleepMin: 30 },
    });

    const b = emptySync('laptop', now - 10);
    b.updatedAt = now - 10;
    b.favorites['lofi:2-15'] = { addedAt: now - 5000, removedAt: now - 100 };
    b.favorites['classic:1-01'] = { addedAt: now - 50, removedAt: null };
    b.sessions.push(session({ id: 's1', start: now - DAY, localDate: '2026-05-31', focusSec: 4000 }));
    b.sessions.push(session({ id: 's2', start: now - 2 * DAY, localDate: '2026-05-30', focusSec: 50 * 60 }));
    b.prefs.crossfade = { v: 12, t: now - 20 };
    b.customPresets.push({
      id: 'night',
      name: 'Night deleted',
      updatedAt: now - 10,
      deleted: true,
      channel: 'lofi',
      beatHz: 4,
      carrierHz: 136,
      intensity: 'low',
      ambient: { brown: 0.2, pink: 0, drone: 0 },
      timer: { kind: 'sleep', sleepMin: 30 },
    });

    const c = emptySync('tablet', now - 5);
    c.updatedAt = now - 5;
    c.sessions.push(session({ id: 's3', start: now - 3 * DAY, localDate: '2026-05-29', focusSec: 10 * 60 }));
    c.prefs.showAlts = { v: false, t: now - 5 };

    const ab = mergeSync(a, b, now).doc;
    const ba = mergeSync(b, a, now).doc;
    expect(docsEqual(ab, ba)).toBe(true);
    expect(docsEqual(mergeSync(ab, b, now).doc, ab)).toBe(true);
    expect(docsEqual(mergeSync(ab, a, now).doc, ab)).toBe(true);
    const abc = mergeSync(mergeSync(a, b, now).doc, c, now).doc;
    const acb = mergeSync(a, mergeSync(b, c, now).doc, now).doc;
    expect(docsEqual(abc, acb)).toBe(true);

    expect(favoriteActive(ab.favorites['lofi:2-15']!)).toBe(false);
    expect(favoriteActive(ab.favorites['classic:1-01']!)).toBe(true);
    expect(ab.sessions.map((item) => item.id)).toEqual(['s2', 's1']);
    expect(ab.sessions.filter((item) => item.id === 's1')).toHaveLength(1);
    expect(ab.sessions.find((item) => item.id === 's1')?.focusSec).toBe(4000);
    expect(ab.prefs.crossfade).toEqual({ v: 12, t: now - 20 });
    expect(ab.customPresets.find((preset) => preset.id === 'night')?.deleted).toBe(true);
    expect(abc.sessions.map((item) => item.id)).toEqual(['s3', 's2', 's1']);
    expect(abc.prefs.showAlts).toEqual({ v: false, t: now - 5 });
  });

  it('drops favorite tombstones older than 90 days', () => {
    const a = emptySync('phone', now);
    a.favorites.old = { addedAt: now - 100 * DAY, removedAt: now - TOMBSTONE_MS - DAY };
    a.favorites.fresh = { addedAt: now - 10 * DAY, removedAt: now - DAY };
    const merged = mergeSync(a, emptySync('other', now - 1), now).doc;
    expect(merged.favorites.old).toBeUndefined();
    expect(merged.favorites.fresh?.removedAt).toBe(now - DAY);
  });

  it('dedupes sessions and folds old ones into daily totals once', () => {
    const oldStart = now - FOLD_AGE_MS - DAY;
    const a = emptySync('phone', now);
    a.sessions.push(session({ id: 'old-1', start: oldStart, localDate: '2025-01-01', focusSec: 30 * 60 }));
    a.sessions.push(session({ id: 'old-2', start: oldStart, localDate: '2025-01-01', focusSec: 20 * 60 }));
    const once = mergeSync(a, emptySync('laptop', now - 1), now).doc;
    expect(once.sessions.map((item) => item.id)).toEqual([]);
    expect(once.dailyTotals['2025-01-01']).toBe(50);
    expect(once.foldedSessions['old-1']?.focusSec).toBe(30 * 60);
    const twice = mergeSync(once, once, now).doc;
    expect(twice.dailyTotals['2025-01-01']).toBe(50);

    const otherDevice = emptySync('laptop', now);
    otherDevice.foldedSessions['old-1'] = { localDate: '2025-01-01', focusSec: 30 * 60 };
    otherDevice.dailyTotals['2025-01-01'] = 30;
    const stillOnPhone = emptySync('phone', now);
    stillOnPhone.sessions.push(session({ id: 'old-1', start: oldStart, localDate: '2025-01-01', focusSec: 30 * 60 }));
    const raced = mergeSync(stillOnPhone, otherDevice, now).doc;
    expect(raced.dailyTotals['2025-01-01']).toBe(30);
    expect(raced.sessions).toEqual([]);
  });

  it('keeps independent folded sessions from two devices on the same day', () => {
    const a = emptySync('phone', now);
    const b = emptySync('laptop', now);
    a.foldedSessions.a = { localDate: '2025-04-01', focusSec: 30 * 60 };
    b.foldedSessions.b = { localDate: '2025-04-01', focusSec: 20 * 60 };
    const merged = mergeSync(a, b, now).doc;
    expect(merged.dailyTotals['2025-04-01']).toBe(50);
  });

  it('goes read-only when a newer schema arrives', () => {
    const newer = { ...emptySync('phone', now), schema: 2 } as SyncDoc;
    const result = mergeSync(emptySync('laptop', now - 1), newer, now);
    expect(result.readOnly).toBe(true);
    expect(result.doc.schema).toBe(2);
  });

  it('migrates a legacy dailyTotals map into folded sessions', () => {
    const legacy = {
      schema: 1,
      updatedAt: now,
      deviceId: 'old',
      favorites: {},
      customPresets: [],
      sessions: [],
      dailyTotals: { '2025-02-02': 40 },
      prefs: {},
    };
    const merged = mergeSync(legacy, emptySync('phone', now - 1), now);
    expect(merged.migrated).toBe(true);
    expect(merged.doc.dailyTotals['2025-02-02']).toBe(40);
    expect(merged.doc.foldedSessions['legacy:2025-02-02']?.focusSec).toBe(40 * 60);
  });
});

describe('streaks', () => {
  it('counts a civil date in the listener’s time zone, including across a DST change', () => {
    expect(localDateFromEpoch(Date.parse('2026-03-08T07:30:00Z'), 'America/Los_Angeles')).toBe('2026-03-07');
    expect(localDateFromEpoch(Date.parse('2026-03-08T09:30:00Z'), 'America/Los_Angeles')).toBe('2026-03-08');
    expect(localDateFromEpoch(Date.parse('2026-03-08T10:30:00Z'), 'America/Los_Angeles')).toBe('2026-03-08');
    expect(localDateFromEpoch(Date.parse('2026-11-01T08:30:00Z'), 'America/Los_Angeles')).toBe('2026-11-01');
  });

  it('derives a streak from sessions and folded days, ignoring days under 10 minutes', () => {
    const doc = emptySync('phone', Date.UTC(2026, 5, 4));
    doc.sessions.push(
      session({ id: 'today', start: Date.UTC(2026, 5, 4, 15), localDate: '2026-06-04', focusSec: 5 * 60 }),
      session({ id: 'y1', start: Date.UTC(2026, 5, 3, 15), localDate: '2026-06-03', focusSec: 25 * 60 }),
      session({ id: 'y2', start: Date.UTC(2026, 5, 2, 15), localDate: '2026-06-02', focusSec: 12 * 60 }),
    );
    doc.dailyTotals['2026-06-01'] = 10;
    doc.foldedSessions.old = { localDate: '2026-06-01', focusSec: 10 * 60 };
    doc.dailyTotals['2026-05-31'] = 9;
    expect(minutesByDate(doc)['2026-06-03']).toBe(25);
    expect(currentStreak(doc, '2026-06-04')).toBe(3);
    doc.sessions.push(session({ id: 'today-more', start: Date.UTC(2026, 5, 4, 18), localDate: '2026-06-04', focusSec: 20 * 60 }));
    expect(currentStreak(doc, '2026-06-04')).toBe(4);
  });
});

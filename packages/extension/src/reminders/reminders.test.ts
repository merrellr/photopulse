import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../storage/settings';
import type { TrashLogBatch } from '../storage/trashLog';
import { REMINDER_ALARM_PREFIX, buildIcs, buildMailto, desiredReminders, reminderAt, reminderNotification, trashExpiresAt } from './reminders';

const DAY = 86_400_000;
const DASH = /[-‐-―−]/;
const batch = (id: string, createdAt: number, restored: string[] = []): TrashLogBatch => ({
  batchId: id, createdAt, accountKey: 'k', trashMode: 'CONFIRM',
  items: [
    { id: `${id}a`, category: 'PHOTO', reason: 'similar', groupId: 'g', thumbUrl: null },
    { id: `${id}b`, category: 'PHOTO', reason: 'similar', groupId: 'g', thumbUrl: null },
  ],
  failedIds: [], restoredIds: restored, restoredAt: null,
});
const T0 = Date.UTC(2026, 11, 8, 12);

describe('60 day reminders', () => {
  it('fire lead days before Google empties Trash at 60 days', () => {
    const b = batch('b1', T0);
    expect(trashExpiresAt(b) - T0).toBe(60 * DAY);
    expect(reminderAt(b, 7) - T0).toBe(53 * DAY);
  });

  it('schedules only enabled, future, still restorable batches', () => {
    const log = [batch('new', T0), batch('restored', T0, ['restoreda', 'restoredb']), batch('old', T0 - 58 * DAY)];
    expect(desiredReminders(log, DEFAULT_SETTINGS, T0).size).toBe(0); // reminders are off by default
    const on = { ...DEFAULT_SETTINGS, remindersEnabled: true };
    expect([...desiredReminders(log, on, T0).keys()]).toEqual([`${REMINDER_ALARM_PREFIX}new`]);
  });

  it('builds a valid .ics file with dash free event text', () => {
    const { filename, text } = buildIcs(batch('b1', T0), 7, T0);
    expect(filename).toMatch(/^photopulse_trash_reminder_\d{8}\.ics$/);
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text).toContain('UID:photopulse.b1@productadvisory.co');
    expect(text).toMatch(/DTSTART:\d{8}T090000\r\n/);
    // Every content line is folded to 75 octets.
    for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const unfolded = text.replace(/\r\n /g, '');
    const summary = unfolded.match(/\r\nSUMMARY:(.*)\r\n/)![1];
    const description = unfolded.match(/\r\nDESCRIPTION:(.*)\r\n/)![1];
    expect(summary).toBe('Review PhotoPulse items in Google Photos Trash');
    expect(description).toContain('photos.productadvisory.co');
    expect(DASH.test(summary) || DASH.test(description)).toBe(false);
  });

  it('builds a mailto draft that mentions productadvisory.co and has no dashes', () => {
    const url = buildMailto(batch('b1', T0), 7, T0);
    expect(url.startsWith('mailto:?subject=')).toBe(true);
    const params = new URLSearchParams(url.slice('mailto:?'.length));
    expect(params.get('body')).toContain('https://photos.productadvisory.co');
    expect(params.get('body')).toContain('https://photos.google.com/trash');
    expect(DASH.test(params.get('subject')!) || DASH.test(params.get('body')!)).toBe(false);
  });

  it('writes a dash free notification', () => {
    const n = reminderNotification(batch('b1', T0), T0 + 53 * DAY);
    expect(n.message).toContain('2 items');
    expect(n.message).toContain('7 days');
    expect(DASH.test(n.title + n.message)).toBe(false);
  });
});

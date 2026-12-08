// 60 day Trash reminders: Chrome alarms and notifications, a local .ics calendar file,
// and a mailto email draft. Everything runs on this device at zero server cost.
import type { Settings } from '../storage/settings';
import { GOOGLE_TRASH_RETENTION_DAYS, undoableIds, type TrashLogBatch } from '../storage/trashLog';
import { COPY } from '../ui/copy';
import { formatDay, safeText } from '../ui/format';

export const REMINDER_ALARM_PREFIX = 'photopulse.reminder.';
export const RETENTION_ALARM = 'photopulse.retention';
export const REMINDER_LEAD_CHOICES = [1, 3, 7, 14];
export const GOOGLE_TRASH_URL = 'https://photos.google.com/trash';
export const PRODUCT_URL = 'https://photos.productadvisory.co';
const DAY_MS = 24 * 60 * 60 * 1000;

/** When Google Photos removes this batch from Trash for good. */
export const trashExpiresAt = (batch: TrashLogBatch) => batch.createdAt + GOOGLE_TRASH_RETENTION_DAYS * DAY_MS;

/** When the reminder for this batch fires: leadDays before the 60 day mark. */
export const reminderAt = (batch: TrashLogBatch, leadDays: number) => trashExpiresAt(batch) - leadDays * DAY_MS;

/** Batches that still have restorable items and whose reminder time has not passed. */
export function desiredReminders(log: TrashLogBatch[], settings: Pick<Settings, 'remindersEnabled' | 'reminderLeadDays'>, now = Date.now()) {
  if (!settings.remindersEnabled) return new Map<string, number>();
  const out = new Map<string, number>();
  for (const b of log) {
    const when = reminderAt(b, settings.reminderLeadDays);
    if (when > now && undoableIds(b, now).length > 0) out.set(REMINDER_ALARM_PREFIX + b.batchId, when);
  }
  return out;
}

export const batchIdFromAlarm = (name: string) =>
  name.startsWith(REMINDER_ALARM_PREFIX) ? name.slice(REMINDER_ALARM_PREFIX.length) : null;

export interface ReminderScheduler {
  sync(log: TrashLogBatch[], settings: Settings, now?: number): Promise<void>;
}

export const noopReminderScheduler: ReminderScheduler = { sync: async () => undefined };

/** Keeps chrome.alarms in step with the Trash Log: one alarm per batch that needs a reminder. */
export function chromeReminderScheduler(): ReminderScheduler {
  return {
    async sync(log, settings, now = Date.now()) {
      const desired = desiredReminders(log, settings, now);
      const existing = (await chrome.alarms.getAll()).filter((a) => a.name.startsWith(REMINDER_ALARM_PREFIX));
      for (const alarm of existing) {
        if (desired.get(alarm.name) !== alarm.scheduledTime) await chrome.alarms.clear(alarm.name);
      }
      const kept = new Set(existing.filter((a) => desired.get(a.name) === a.scheduledTime).map((a) => a.name));
      for (const [name, when] of desired) if (!kept.has(name)) await chrome.alarms.create(name, { when });
    },
  };
}

export function reminderNotification(batch: TrashLogBatch, now = Date.now()) {
  const remaining = undoableIds(batch, now).length;
  const daysLeft = Math.max(0, Math.ceil((trashExpiresAt(batch) - now) / DAY_MS));
  return {
    title: COPY.reminders.notificationTitle,
    message: safeText(COPY.reminders.notificationBody(remaining, formatDay(batch.createdAt), daysLeft)),
  };
}

// ----- .ics calendar file ----------------------------------------------------------------

const icsEscape = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds content lines at 75 octets as RFC 5545 requires. */
function icsFold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (size + len > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += len;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Floating local time, so the event shows at that clock time wherever the user is. */
const icsLocal = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const icsUtc = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** A one event calendar file at 9 AM on the reminder day, with a popup alarm at the start. */
export function buildIcs(batch: TrashLogBatch, leadDays: number, now = Date.now()): { filename: string; text: string } {
  const day = new Date(reminderAt(batch, leadDays));
  day.setHours(9, 0, 0, 0);
  const end = new Date(day.getTime() + 30 * 60 * 1000);
  const count = undoableIds(batch, now).length || batch.items.length;
  const summary = COPY.reminders.eventTitle;
  const description = COPY.reminders.eventBody(count, formatDay(batch.createdAt), formatDay(trashExpiresAt(batch)), GOOGLE_TRASH_URL, PRODUCT_URL);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Product Advisory//PhotoPulse//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:photopulse.${batch.batchId}@productadvisory.co`,
    `DTSTAMP:${icsUtc(new Date(now))}`,
    `DTSTART:${icsLocal(day)}`,
    `DTEND:${icsLocal(end)}`,
    `SUMMARY:${icsEscape(safeText(summary))}`,
    `DESCRIPTION:${icsEscape(safeText(description))}`,
    `URL:${GOOGLE_TRASH_URL}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(safeText(summary))}`,
    'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const stamp = `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`;
  return { filename: `photopulse_trash_reminder_${stamp}.ics`, text: lines.map(icsFold).join('\r\n') + '\r\n' };
}

/** A mailto link that opens a draft in the user's own email app. Nothing is sent by PhotoPulse. */
export function buildMailto(batch: TrashLogBatch, leadDays: number, now = Date.now()): string {
  const count = undoableIds(batch, now).length || batch.items.length;
  const subject = safeText(COPY.reminders.emailSubject(formatDay(reminderAt(batch, leadDays))));
  const body = safeText(
    COPY.reminders.emailBody(count, formatDay(batch.createdAt), formatDay(trashExpiresAt(batch)), GOOGLE_TRASH_URL, PRODUCT_URL),
  );
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Service worker. PhotoPulse has no server: this wires the toolbar button to the side
// panel and runs local timers for Trash Log retention and 60 day Trash reminders.
import {
  GOOGLE_TRASH_URL,
  RETENTION_ALARM,
  batchIdFromAlarm,
  chromeReminderScheduler,
  reminderNotification,
} from '../reminders/reminders';
import { chromeLocalStore } from '../storage/kv';
import { applyRetention } from '../storage/retention';
import { loadSettings } from '../storage/settings';
import { loadTrashLog, undoableIds } from '../storage/trashLog';

const NOTIFICATION_PREFIX = 'photopulse.notify.';
const DAY_MINUTES = 24 * 60;
const store = chromeLocalStore();
const scheduler = chromeReminderScheduler();

async function setUp() {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  await chrome.alarms.create(RETENTION_ALARM, { delayInMinutes: 1, periodInMinutes: DAY_MINUTES });
  const settings = await loadSettings(store);
  await scheduler.sync(await applyRetention(store, settings), settings);
}

chrome.runtime.onInstalled.addListener(() => void setUp());
chrome.runtime.onStartup.addListener(() => void setUp());

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const settings = await loadSettings(store);
  if (alarm.name === RETENTION_ALARM) {
    await scheduler.sync(await applyRetention(store, settings), settings);
    return;
  }
  const batchId = batchIdFromAlarm(alarm.name);
  if (!batchId || !settings.remindersEnabled) return;
  const batch = (await loadTrashLog(store)).find((b) => b.batchId === batchId);
  if (!batch || undoableIds(batch).length === 0) return;
  const { title, message } = reminderNotification(batch);
  await chrome.notifications.create(NOTIFICATION_PREFIX + batchId, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
    priority: 1,
  });
});

chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith(NOTIFICATION_PREFIX)) return;
  void chrome.tabs.create({ url: GOOGLE_TRASH_URL });
  void chrome.notifications.clear(id);
});

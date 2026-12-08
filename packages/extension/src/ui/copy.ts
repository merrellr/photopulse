// Every user facing string in the extension UI lives here.
// RULE: no hyphen, en dash or em dash characters in any string in this file.
// scripts/check-copy.mjs enforces this. Reword instead of using a dash.
import type { CollageLayout } from '../collage/types';
import type { HaltCode } from '../core/engine';
import type { DiagnosticCheckKey, DiagnosticStatus, DiagnosticVerdict } from '../shared/messages';
import type { StartupReason } from '../core/startup';
import type { QualityFlag } from '../core/types';

export const COPY = {
  appName: 'PhotoPulse',
  tagline: 'Private cleanup for Google Photos',

  connection: {
    connected: 'Connected to Google Photos',
    notConnected: 'Open Google Photos in a tab to begin',
    accountVerified: 'Account verified',
    accountUnverified: 'Account not verified',
    retry: 'Check again',
    unsupportedLocale: 'Trash actions need Google Photos in English for now',
    trashView: 'Google Photos Trash is open',
  },

  startup: {
    title: 'Welcome back',
    body: 'You have saved progress from an earlier session. Nothing runs until you choose.',
    continue: 'Continue Where You Left Off',
    startFresh: 'Start Fresh at Current View',
    reason: {
      SAME_ACCOUNT: 'This is the same Google account you used last time.',
      DIFFERENT_ACCOUNT: 'A different Google account is signed in, so earlier progress cannot be continued.',
      ACCOUNT_UNVERIFIED: 'We could not verify which Google account is signed in, so earlier progress cannot be continued.',
      NO_PHOTOS_TAB: 'Open Google Photos in this window so we can check your account.',
    } satisfies Record<StartupReason, string>,
    savedSummary: (scanned: number, groups: number, ready: number) =>
      `${scanned} items scanned, ${groups} groups found, ${ready} items waiting for Trash`,
    lastActive: (when: string) => `Last active ${when}`,
  },

  tabs: {
    all: 'Review All',
    photos: 'Review Photos',
    screenshots: 'Review Screenshots',
    videos: 'Review Videos',
  },

  controls: {
    reviewMode: 'Mode',
    autoSelect: 'Auto Select',
    manualReview: 'Manual Review',
    sensitivity: 'Sensitivity',
    throttle: 'Performance',
    trashMode: 'Trash',
    confirm: 'CONFIRM',
    auto: 'AUTO',
    autoHint: 'AUTO applies only to groups you confirm from now on. Screenshots always ask first.',
    confirmHint: 'Items wait in the Trash queue until you click Move to Trash.',
    start: 'Start Scan',
    pause: 'Pause',
    resume: 'Resume',
    startFresh: 'Start Fresh at Current View',
    tuning: 'Tuning',
    trashLog: 'Trash Log',
    checkPage: 'Check Page Connection',
    collage: 'Collage Studio',
  },

  safeTest: {
    banner: 'Safe test mode is on. Trash and restore actions are turned off.',
    blocked: 'Safe test mode is on, so nothing was moved.',
  },

  throttleHint: {
    ECO: 'Gentle pacing so your computer stays responsive',
    BALANCED: 'Faster scanning with moderate pacing',
    TURBO: 'Fastest scanning, uses more of your computer',
  },

  sensitivityHint: {
    STRICT: 'Only near identical shots and clearly bad photos',
    BALANCED: 'A sensible middle ground',
    RELAXED: 'Looser matches and more marginal photos',
  },

  status: {
    LOADING: 'Loading',
    AWAITING_STARTUP: 'Waiting for your choice',
    IDLE: 'Ready',
    SCANNING: 'Scanning',
    PAUSED: 'Paused',
    DONE: 'Scan complete',
    stats: (scanned: number, groups: number, trashed: number) => `${scanned} scanned · ${groups} groups · ${trashed} moved to Trash`,
    faceModelOff: 'Face checks are off because the face model could not load. Blur and duplicate checks still work.',
  },

  halt: {
    title: 'Paused for safety',
    resumeHint: 'Fix the issue, then press Resume.',
    reason: {
      NO_PHOTOS_TAB: 'Google Photos is not open.',
      NOT_ON_GOOGLE_PHOTOS: 'The Google Photos tab moved to another site.',
      WRONG_VIEW: 'Google Photos is showing a different page than expected.',
      UNSUPPORTED_LOCALE: 'Trash actions need Google Photos set to English for now.',
      ACCOUNT_UNVERIFIED: 'We could not verify the signed in Google account.',
      ACCOUNT_MISMATCH: 'A different Google account is now signed in.',
      SELECTION_NOT_EMPTY: 'Other photos are selected in Google Photos. Clear the selection and resume.',
      ELEMENT_NOT_FOUND: 'Some photos could not be found on the page.',
      UNSAFE_CONTROL: 'A control did not look safe to press, so nothing was clicked.',
      CURSOR_NOT_FOUND: 'We could not find where you left off. Try Start Fresh at Current View.',
      VERIFY_FAILED: 'Google Photos did not confirm every item. Check the Trash Log.',
      FETCH_FAILED: 'Thumbnails could not be loaded.',
      TIMEOUT: 'Google Photos took too long to respond.',
      CANCELLED: 'Stopped.',
      BUSY: 'Another action was still running.',
      SCORING_FAILED: 'Photo scoring stopped unexpectedly.',
      UNKNOWN: 'Something unexpected happened.',
    } satisfies Record<HaltCode, string>,
  },

  groups: {
    empty: 'No groups yet. Press Start Scan to look through the photos in view.',
    emptyDone: 'Nothing left to review here.',
    similar: (n: number) => `${n} similar photos`,
    lowQuality: 'Possible cleanup',
    keep: 'Keep',
    trash: 'Trash',
    suggested: 'Suggested',
    confirm: 'Confirm Group',
    confirmed: 'Confirmed',
    trashed: 'Moved to Trash',
    toggleHint: 'Click a photo to switch between Keep and Trash',
    flag: { BLURRY: 'Blurry', EYES_CLOSED: 'Eyes closed' } satisfies Record<QualityFlag, string>,
  },

  videos: {
    title: 'Video cleanup is coming soon',
    body: 'Large and duplicate video cleanup will live here. Videos are counted during scans but never changed.',
    counted: (n: number) => `${n} videos seen so far`,
  },

  trashBar: {
    ready: (n: number) => `${n} items ready for Trash`,
    autoPending: (n: number) => `${n} items moving to Trash automatically`,
    move: 'Move to Trash',
    working: 'Moving to Trash',
    safety: 'Items go to Google Photos Trash, where you can restore them for 60 days.',
  },

  applyPrompt: {
    text: 'Use your choice to improve suggestions for the remaining groups?',
    apply: 'Apply to remaining groups',
    notNow: 'Not now',
    dontAsk: "Don't ask again",
  },

  tuning: {
    title: 'Tuning',
    body: 'PhotoPulse quietly learns from the keepers you pick. These weights decide which photo is suggested.',
    weight: { sharpness: 'Sharpness', eyesOpen: 'Eyes open', faces: 'Faces found', resolution: 'Resolution' },
    apply: 'Apply to remaining groups',
    reset: 'Reset tuning',
    promptOff: 'The apply prompt is turned off. Use the button above any time.',
    promptOn: 'Turn the apply prompt back on',
    screenshots: 'Allow AUTO to trash screenshots',
    close: 'Close',
  },

  trashLog: {
    title: 'Trash Log',
    body: 'Every move to Trash is recorded on this device only.',
    empty: 'Nothing has been moved to Trash yet.',
    batch: (n: number, mode: string) => `${n} items · ${mode}`,
    restored: (n: number) => `${n} restored`,
    failed: (n: number) => `${n} not confirmed`,
    undo: 'Undo',
    undoing: 'Restoring',
    expired: 'Past the 60 day Trash window',
    exportJson: 'Export JSON',
    exportCsv: 'Export CSV',
    clearAll: 'Clear all entries',
    clearAllConfirm: 'Clear the whole Trash Log? Items stay in Google Photos Trash.',
    close: 'Close',
  },

  diagnostic: {
    title: 'Check Page Connection',
    body: 'This check only reads the Google Photos page. Nothing is clicked, scrolled or changed.',
    run: 'Run Check',
    running: 'Checking the page',
    copyReport: 'Copy Report',
    copied: 'Report copied',
    copyFailed: 'Copy did not work in this browser',
    lastRun: (when: string) => `Checked ${when}`,
    safeMode: 'Safe test mode',
    safeModeHint: 'Keeps scanning and checks available while every trash and restore action is turned off.',
    noTab: 'Open photos.google.com in a tab, then run the check.',
    tip: 'Open a photo selection in Google Photos and run the check again to test the Move to Trash button. Open Trash to test Restore.',
    selectionActive: 'Some photos are selected in Google Photos.',
    count: (n: number) => `${n} found`,
    verdict: {
      READY: 'Ready for scanning and Trash actions',
      SCAN_ONLY: 'Ready for scanning. Trash actions need attention.',
      NEEDS_TUNING: 'Selectors need tuning before scanning',
      NOT_ON_GOOGLE_PHOTOS: 'The tab is not showing Google Photos',
    } satisfies Record<DiagnosticVerdict, string>,
    status: {
      FOUND: 'Found',
      FALLBACK: 'Found with backup selector',
      MISSING: 'Not found',
      EXPECTED_HIDDEN: 'Appears after you select photos',
      NOT_IN_VIEW: 'Checked on another page',
      INFO: 'Info',
    } satisfies Record<DiagnosticStatus, string>,
    check: {
      GRID_TILES: 'Photo grid tiles',
      ITEM_IDS: 'Photo IDs',
      THUMBNAILS: 'Thumbnails',
      ITEM_DATES: 'Item dates',
      CHECKBOXES: 'Selection checkboxes',
      ACCOUNT_BADGE: 'Account badge',
      TRASH_BUTTON: 'Move to Trash button',
      RESTORE_BUTTON: 'Restore button',
      TRASH_LINK: 'Trash link',
      SCROLL_AREA: 'Scroll area',
      PAGE_LANGUAGE: 'Page language',
      UNSAFE_CONTROLS: 'Permanent delete controls (never pressed)',
    } satisfies Record<DiagnosticCheckKey, string>,
    close: 'Close',
  },

  retention: {
    title: 'Retention and reminders',
    manualToggle: 'Use manual retention',
    defaultHint: 'Entries are kept for 60 days, the same time Google Photos keeps items in Trash.',
    keepFor: 'Keep entries for',
    days: (n: number) => `${n} days`,
    forever: 'Until I clear them',
  },

  reminders: {
    toggle: '60 day Trash reminders',
    hint: 'Chrome shows a notification before items in a batch reach 60 days in Google Photos Trash.',
    leadLabel: 'Remind me',
    lead: (n: number) => (n === 1 ? '1 day before' : `${n} days before`),
    downloadIcs: 'Download Calendar Reminder',
    emailDraft: 'Send Reminder Email Draft',
    remindOn: (when: string) => `Reminder on ${when}`,
    notificationTitle: 'PhotoPulse Trash reminder',
    notificationBody: (count: number, trashedOn: string, daysLeft: number) =>
      `${count} items you moved to Trash on ${trashedOn} will be removed by Google in ${daysLeft} days. Click to review them.`,
    eventTitle: 'Review PhotoPulse items in Google Photos Trash',
    eventBody: (count: number, trashedOn: string, expiresOn: string, trashUrl: string, productUrl: string) =>
      `You moved ${count} items to Google Photos Trash on ${trashedOn}. Google removes them for good on ${expiresOn}.\nReview or restore them at ${trashUrl}\n\nReminder made with PhotoPulse by Product Advisory: ${productUrl}`,
    emailSubject: (when: string) => `Reminder: review Google Photos Trash by ${when}`,
    emailBody: (count: number, trashedOn: string, expiresOn: string, trashUrl: string, productUrl: string) =>
      `Hi,\n\nI moved ${count} items to Google Photos Trash on ${trashedOn}. Google removes them for good on ${expiresOn}.\n\nReview or restore them here: ${trashUrl}\n\nSent from PhotoPulse by Product Advisory: ${productUrl}`,
  },

  collage: {
    title: 'Collage Studio',
    body: 'Collages are built on this computer from groups of 3 or more similar photos. Nothing is uploaded.',
    empty: 'Collages appear here once a scan finds 3 or more similar photos in a group.',
    group: 'Photo group',
    groupOption: (n: number, date: string) => (date ? `${n} photos, ${date}` : `${n} photos`),
    layout: 'Layout',
    layouts: {
      BURST_GRID: 'Burst Grid',
      HERO_SPOTLIGHT: 'Hero Spotlight',
      MOMENT_STRIP: 'Moment Strip',
      STORY_MOSAIC: 'Story Mosaic',
    } satisfies Record<CollageLayout, string>,
    border: 'Show border',
    date: 'Show date',
    format: 'Format',
    download: 'Download',
    copy: 'Copy to Clipboard',
    copied: 'Copied to clipboard',
    copiedPng: 'Copied to clipboard as PNG',
    copyFailed: 'Copy did not work. Try Download instead.',
    building: 'Building preview',
    failed: 'The collage could not be built. Try another group.',
    open: 'Open Collage Studio',
    ready: 'Collage ready',
    previewAlt: 'Collage preview',
    faceNote: 'Crops are centered on detected faces so nobody gets cut off.',
    close: 'Close',
  },
} as const;

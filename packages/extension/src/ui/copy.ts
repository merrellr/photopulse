// Every user facing string in the extension UI lives here.
// RULE: no hyphen, en dash or em dash characters in any string in this file.
// scripts/check-copy.mjs enforces this. Reword instead of using a dash.
import type { HaltCode } from '../core/engine';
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
    clearOld: 'Clear entries older than 30 days',
    clearAll: 'Clear all entries',
    clearAllConfirm: 'Clear the whole Trash Log? Items stay in Google Photos Trash.',
    close: 'Close',
  },
} as const;

// googlePhotosAdapter.ts
//
// The ONLY file in PhotoPulse that touches the photos.google.com page: DOM queries,
// scrolling, account identity, selection, trash triggers, trash restore and the read
// only selector diagnostic. Everything it returns is plain data (see shared/).
//
// Safety rules enforced here:
//  * Removal only ever uses Google Photos' own "Move to trash" action.
//  * No selector for "Delete forever" or "Empty trash" exists, and every click target
//    is checked against SELECTORS.unsafeLabel before it is clicked.
//  * Destructive controls are found through fallback candidates, but a control is only
//    used when its own label exactly matches the action (SELECTORS.actionLabels). A
//    backup selector can widen the search; it can never change what gets clicked.
//  * Every action verifies its own result and returns a typed failure instead of guessing.
//  * Destructive actions refuse to run when the signed in account cannot be verified
//    or does not match the session account, when the locale is unsupported, or when
//    something other than our items is already selected.
//  * runSelectorDiagnostic() only reads: no clicks, no scrolling, no attribute changes.
//
// NOTE: These selectors were written against the public structure of Google Photos and
// have NOT yet been verified against the live UI. Use the dashboard's Check Page
// Connection panel (RUN_SELECTOR_DIAGNOSTIC) on photos.google.com to see which candidates
// match, then reorder or add candidates below.

import { ADAPTER_TIMING, randomInRange } from '../config/throttle';
import type {
  AdapterStatusEvent,
  DiagnosticCheck,
  DiagnosticCheckKey,
  DiagnosticStatus,
  FetchItemMediaRequest,
  FetchItemMediaResult,
  FetchedMedia,
  RestoreTrashItemsRequest,
  RestoreTrashItemsResult,
  ScanNextBucketsRequest,
  ScanNextBucketsResult,
  SelectorDiagnosticReport,
  StageOrTrashItemsRequest,
  StageOrTrashItemsResult,
} from '../shared/messages';
import type {
  AccountIdentity,
  AdapterError,
  AdapterErrorCode,
  Bucket,
  Pacing,
  PhotoItem,
  PhotosView,
} from '../shared/types';

// ---------------------------------------------------------------------------
// SELECTORS: update this block first when Google changes its UI.
// Each entry in `candidates` is tried in order; the first one that matches wins.
// Index 0 is the primary selector; later entries are fallbacks.
// ---------------------------------------------------------------------------
export const SELECTORS = {
  candidates: {
    /** Every photo or video tile links to its detail page. */
    itemLink: ['a[href*="/photo/"]', '[role="link"][href*="/photo/"]', '[data-media-key] a[href]'],
    /** Container of one tile; checkbox and thumbnail live inside it. */
    tileContainer: ['[role="listitem"]', '[data-item-id]', '[data-media-key]', 'div[jsaction]'],
    thumbnailImg: ['img[src*="googleusercontent.com"]', 'img[data-src*="googleusercontent.com"]'],
    checkbox: ['[role="checkbox"]', 'input[type="checkbox"]', '[aria-checked]'],
    /** Date section headings that define buckets. */
    bucketHeading: ['[role="heading"]', 'h2', 'h3', '[aria-level]'],
    /** Account switcher button in the top bar. */
    accountButton: [
      'a[aria-label*="Google Account"]',
      'a[href*="accounts.google.com/SignOutOptions"]',
      '[aria-label*="@"]',
    ],
    /** Selection toolbar action that moves the selection to Trash. */
    moveToTrashButton: [
      '[aria-label="Move to trash"]',
      '[data-tooltip="Move to trash"]',
      // Broad fallbacks: only used when the control's own label is exactly "Move to trash".
      'button',
      '[role="button"]',
    ],
    /** Trash view toolbar action that restores the selection. */
    restoreButton: ['[aria-label="Restore"]', '[data-tooltip="Restore"]', 'button', '[role="button"]'],
    /** Confirmation dialog shown after Move to trash or Restore. */
    dialog: ['[role="dialog"]', '[role="alertdialog"]'],
    dialogButton: ['button', '[role="button"]'],
    trashNavLink: ['a[href$="/trash"]', 'a[href*="/trash"]'],
    libraryNavLink: ['a[href="/"]', 'a[href="./"]', 'a[href$="photos.google.com/"]'],
    /** Used only by the diagnostic to count permanent delete controls (never clicked). */
    anyControl: ['button', '[role="button"]', '[role="menuitem"]'],
  },
  /** A destructive control is used only when its label matches exactly (English UI). */
  actionLabels: {
    moveToTrashButton: /^move to trash$/i,
    restoreButton: /^restore$/i,
  },
  confirmTrashLabel: /^move to trash$/i,
  confirmRestoreLabel: /^restore$/i,
  itemIdFromHref: /\/photo\/([^/?#]+)/,
  thumbnailBgAttr: 'style',
  thumbnailBgUrl: /url\(["']?(https:\/\/[^"')]*googleusercontent\.com[^"')]*)["']?\)/,
  videoLabelHint: /\bvideo\b/i,
  emailPattern: /[A-Za-z0-9._%+]+@[A-Za-z0-9.]+\.[A-Za-z]{2,}/,
  trashPath: /\/trash\/?$/,
  /** Any control whose label matches this is NEVER clicked. */
  unsafeLabel: /forever|permanent|empty trash|delete all/i,
} as const;

export type SelectorKey = keyof typeof SELECTORS.candidates;
type ActionKey = keyof typeof SELECTORS.actionLabels;

/** Destructive actions are only enabled for UI languages whose labels we match. */
export const SUPPORTED_LOCALES = ['en'];

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

class AdapterFailure extends Error {
  constructor(
    readonly code: AdapterErrorCode,
    readonly detail?: string,
  ) {
    super(code);
  }
}

const fail = (code: AdapterErrorCode, detail?: string): never => {
  throw new AdapterFailure(code, detail);
};

export function toAdapterError(err: unknown): AdapterError {
  if (err instanceof AdapterFailure) return { code: err.code, detail: err.detail };
  return { code: 'UNKNOWN', detail: err instanceof Error ? err.message : String(err) };
}

export interface GooglePhotosAdapter {
  getStatus(): Promise<AdapterStatusEvent>;
  scanNextBuckets(req: ScanNextBucketsRequest): Promise<ScanNextBucketsResult>;
  fetchItemMedia(req: FetchItemMediaRequest): Promise<FetchItemMediaResult>;
  stageOrTrashItems(req: StageOrTrashItemsRequest): Promise<StageOrTrashItemsResult>;
  restoreTrashItems(req: RestoreTrashItemsRequest): Promise<RestoreTrashItemsResult>;
  /** Read only: reports which selectors match. Never clicks, scrolls or edits the page. */
  runSelectorDiagnostic(): Promise<SelectorDiagnosticReport>;
  cancel(): void;
  /** Calls onChange with a fresh status whenever view, account or busy state changes. */
  watchStatus(onChange: (status: AdapterStatusEvent) => void): () => void;
}

export interface AdapterEnv {
  doc: Document;
  win: Window;
  fetchFn: typeof fetch;
  /** Injected for tests; defaults to setTimeout based sleeping. */
  sleep: (ms: number) => Promise<void>;
}

export function createGooglePhotosAdapter(partial: Partial<AdapterEnv> = {}): GooglePhotosAdapter {
  const env: AdapterEnv = {
    doc: partial.doc ?? document,
    win: partial.win ?? window,
    fetchFn: partial.fetchFn ?? ((...args) => fetch(...args)),
    sleep: partial.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
  };
  const { doc } = env;

  let busy = false;
  let lastError: AdapterError | undefined;
  let cancelGeneration = 0;
  let statusListener: ((s: AdapterStatusEvent) => void) | null = null;
  /** Items seen during scans, so fetch and trash can find thumbnails and buckets later. */
  const seen = new Map<string, PhotoItem>();

  // ----- selector resolution with fallbacks (read only) ----------------------

  /** querySelectorAll that treats an unsupported selector as "no match" instead of throwing. */
  const queryAll = (root: ParentNode, selector: string): Element[] => {
    try {
      return Array.from(root.querySelectorAll(selector));
    } catch {
      return [];
    }
  };
  const closestSafe = (el: Element, selector: string): Element | null => {
    try {
      return el.closest(selector);
    } catch {
      return null;
    }
  };

  /** First candidate with at least one match wins. */
  function resolve(key: SelectorKey, root: ParentNode = doc): { elements: Element[]; candidateIndex: number | null } {
    const list = SELECTORS.candidates[key];
    for (let i = 0; i < list.length; i++) {
      const elements = queryAll(root, list[i]);
      if (elements.length) return { elements, candidateIndex: i };
    }
    return { elements: [], candidateIndex: null };
  }
  const all = (key: SelectorKey, root: ParentNode = doc) => resolve(key, root).elements;
  /** Every candidate's matches combined, without duplicates. Used to find a known item. */
  const allUnion = (key: SelectorKey, root: ParentNode = doc) =>
    Array.from(new Set(SELECTORS.candidates[key].flatMap((sel) => queryAll(root, sel))));
  const closestAny = (el: Element, key: SelectorKey): Element | null => {
    for (const sel of SELECTORS.candidates[key]) {
      const hit = closestSafe(el, sel);
      if (hit) return hit;
    }
    return null;
  };

  // ----- small helpers ------------------------------------------------------

  const currentView = (): PhotosView => {
    const { hostname, pathname } = env.win.location;
    if (hostname !== 'photos.google.com') return 'OTHER';
    if (SELECTORS.trashPath.test(pathname)) return 'TRASH';
    if (pathname === '/' || pathname === '' || /^\/u\/\d+\/?$/.test(pathname)) return 'LIBRARY';
    return 'OTHER';
  };

  const locale = (): string => (doc.documentElement.lang || '').toLowerCase();
  const localeSupported = (): boolean => SUPPORTED_LOCALES.some((l) => locale() === l || locale().startsWith(`${l}-`));

  const labelOf = (el: Element): string =>
    (el.getAttribute('aria-label') || el.getAttribute('data-tooltip') || el.textContent || '').trim();

  const isVisible = (el: Element): boolean => {
    const h = el as HTMLElement;
    if (h.hidden || h.getAttribute('aria-hidden') === 'true') return false;
    const style = env.win.getComputedStyle?.(h);
    return !(style && (style.display === 'none' || style.visibility === 'hidden'));
  };

  const checkCancelled = (gen: number) => {
    if (gen !== cancelGeneration) fail('CANCELLED');
  };

  const pause = (range: [number, number]) => env.sleep(randomInRange(range));

  async function waitFor<T>(probe: () => T | null | undefined | false, timeoutMs: number, gen: number): Promise<T> {
    const start = Date.now();
    for (;;) {
      checkCancelled(gen);
      const value = probe();
      if (value) return value;
      if (Date.now() - start > timeoutMs) return fail('TIMEOUT');
      await env.sleep(ADAPTER_TIMING.pollMs);
    }
  }

  /** Clicks a control only after checking it is not a permanent delete control. */
  function safeClick(el: Element) {
    if (SELECTORS.unsafeLabel.test(labelOf(el))) fail('UNSAFE_CONTROL', labelOf(el));
    (el as HTMLElement).click();
  }

  /**
   * Finds a destructive control across all candidates, but only returns one whose label
   * exactly matches the action and is not a permanent delete control.
   */
  function findActionControl(key: ActionKey, onlyVisible: boolean): { el: Element | null; candidateIndex: number | null; present: boolean } {
    const list = SELECTORS.candidates[key];
    let present = false;
    for (let i = 0; i < list.length; i++) {
      for (const el of queryAll(doc, list[i])) {
        const label = labelOf(el);
        if (!SELECTORS.actionLabels[key].test(label) || SELECTORS.unsafeLabel.test(label)) continue;
        present = true;
        if (!onlyVisible || isVisible(el)) return { el, candidateIndex: i, present };
      }
    }
    return { el: null, candidateIndex: null, present };
  }

  async function sha256Hex(text: string): Promise<string | null> {
    const subtle = env.win.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function readAccount(): Promise<AccountIdentity> {
    for (const el of allUnion('accountButton')) {
      const match = labelOf(el).match(SELECTORS.emailPattern) ?? (el.getAttribute('title') || '').match(SELECTORS.emailPattern);
      if (match) {
        const hash = await sha256Hex(match[0].toLowerCase());
        if (hash) return { status: 'VERIFIED', accountKey: hash.slice(0, 32) };
      }
    }
    return { status: 'UNVERIFIED', accountKey: null };
  }

  async function assertSafeToAct(expectedAccountKey: string | null, view: PhotosView, destructive: boolean) {
    if (currentView() === 'OTHER') fail('NOT_ON_GOOGLE_PHOTOS');
    if (currentView() !== view) fail('WRONG_VIEW', `expected ${view}`);
    if (!destructive) return;
    if (!localeSupported()) fail('UNSUPPORTED_LOCALE', locale());
    const account = await readAccount();
    if (account.status !== 'VERIFIED') fail('ACCOUNT_UNVERIFIED');
    if (expectedAccountKey && account.accountKey !== expectedAccountKey) fail('ACCOUNT_MISMATCH');
  }

  const itemIdFromLink = (a: Element): string | null => {
    const m = (a.getAttribute('href') || '').match(SELECTORS.itemIdFromHref);
    return m ? m[1] : null;
  };

  const tileOf = (link: Element): Element => closestAny(link, 'tileContainer') ?? link;

  const findLink = (id: string): Element | null => allUnion('itemLink').find((a) => itemIdFromLink(a) === id) ?? null;

  const checkboxOf = (link: Element): Element | null => all('checkbox', tileOf(link))[0] ?? all('checkbox', link)[0] ?? null;

  const isChecked = (cb: Element | null) =>
    cb?.getAttribute('aria-checked') === 'true' || (cb instanceof HTMLInputElement && cb.type === 'checkbox' && cb.checked);

  function thumbnailOf(link: Element): string | null {
    const tile = tileOf(link);
    const img = all('thumbnailImg', tile)[0] ?? all('thumbnailImg', link)[0];
    if (img) return img.getAttribute('src') || img.getAttribute('data-src');
    for (const el of [link, ...queryAll(tile, '[style]')]) {
      const m = (el.getAttribute(SELECTORS.thumbnailBgAttr) || '').match(SELECTORS.thumbnailBgUrl);
      if (m) return m[1];
    }
    return null;
  }

  const headingKey = (el: Element) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return { key: text.toLowerCase(), label: text };
  };

  const headings = () => all('bucketHeading').filter((h) => (h.textContent || '').trim().length > 0);

  /** Reads all currently rendered tiles and assigns each to the nearest heading above it. */
  function readVisibleGrid(): PhotoItem[] {
    const hs = headings();
    const items: PhotoItem[] = [];
    for (const link of all('itemLink')) {
      const id = itemIdFromLink(link);
      if (!id) continue;
      let bucket = { key: 'unsorted', label: '' };
      for (const h of hs) {
        // Heading precedes the link in document order.
        if (h.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING) bucket = headingKey(h);
        else break;
      }
      const label = labelOf(link);
      items.push({
        id,
        bucketKey: bucket.key,
        bucketLabel: bucket.label,
        kind: SELECTORS.videoLabelHint.test(label) ? 'VIDEO' : 'PHOTO',
        thumbUrl: thumbnailOf(link),
        label,
      });
    }
    return items;
  }

  /** Finds the element that scrolls the grid. Read only. */
  function findScrollContainer(): { el: HTMLElement; isDocument: boolean } {
    const first = all('itemLink')[0];
    for (let el = first?.parentElement ?? null; el; el = el.parentElement) {
      const style = env.win.getComputedStyle?.(el);
      if (style && /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) return { el, isDocument: false };
    }
    return { el: (doc.scrollingElement as HTMLElement) ?? doc.documentElement, isDocument: true };
  }

  /** Scrolls one step. Returns false when the container did not move (end reached). */
  async function scrollStep(direction: 1 | -1, pacing: Pacing): Promise<boolean> {
    const { el } = findScrollContainer();
    const before = el.scrollTop;
    el.scrollTop = before + direction * Math.max(200, Math.round(el.clientHeight * 0.85));
    el.dispatchEvent(new Event('scroll'));
    await pause(pacing.scrollDelayMs);
    return el.scrollTop !== before;
  }

  /** Scrolls until the tile is rendered. Searches up first, then down, within maxScrollSteps. */
  async function locate(id: string, pacing: Pacing, gen: number): Promise<Element> {
    let link = findLink(id);
    for (const dir of [-1, 1] as const) {
      for (let step = 0; !link && step < pacing.maxScrollSteps; step++) {
        checkCancelled(gen);
        const moved = await scrollStep(dir, pacing);
        link = findLink(id);
        if (!moved) break;
      }
      if (link) break;
    }
    if (!link) return fail('ELEMENT_NOT_FOUND', id);
    (link as HTMLElement).scrollIntoView?.({ block: 'center' });
    return link;
  }

  const visibleCheckedIds = (): string[] =>
    allUnion('itemLink')
      .filter((a) => isChecked(checkboxOf(a)))
      .map((a) => itemIdFromLink(a))
      .filter((id): id is string => !!id);

  /** Selects exactly the given ids. Returns those that could not be selected. */
  async function selectExactly(ids: string[], pacing: Pacing, gen: number, action: ActionKey) {
    if (visibleCheckedIds().length > 0 || findActionControl(action, true).el) fail('SELECTION_NOT_EMPTY');
    const selected: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      checkCancelled(gen);
      try {
        const link = await locate(id, pacing, gen);
        const cb = checkboxOf(link) ?? fail('ELEMENT_NOT_FOUND', `checkbox ${id}`);
        if (!isChecked(cb)) safeClick(cb);
        await waitFor(() => isChecked(checkboxOf(findLink(id) ?? link)), ADAPTER_TIMING.elementTimeoutMs, gen);
        selected.push(id);
        await pause(pacing.actionDelayMs);
      } catch (err) {
        if (err instanceof AdapterFailure && err.code === 'CANCELLED') throw err;
        failed.push(id);
      }
    }
    // Nothing outside our request may be selected among rendered tiles.
    const unexpected = visibleCheckedIds().filter((id) => !ids.includes(id));
    if (unexpected.length > 0) fail('VERIFY_FAILED', `unexpected selection ${unexpected.join(',')}`);
    return { selected, failed };
  }

  async function clearSelection(gen: number) {
    for (const id of visibleCheckedIds()) {
      checkCancelled(gen);
      const cb = checkboxOf(findLink(id)!);
      if (cb && isChecked(cb)) safeClick(cb);
    }
  }

  function findDialogButton(label: RegExp): Element | null {
    for (const dialog of allUnion('dialog').filter(isVisible)) {
      const btn = allUnion('dialogButton', dialog).find((b) => label.test(labelOf(b)) && !SELECTORS.unsafeLabel.test(labelOf(b)));
      if (btn) return btn;
    }
    return null;
  }

  /** Runs the toolbar action, confirms its dialog when one appears, and verifies tiles left the grid. */
  async function runToolbarAction(action: ActionKey, confirmLabel: RegExp, ids: string[], gen: number) {
    const button = await waitFor(() => findActionControl(action, true).el, ADAPTER_TIMING.elementTimeoutMs, gen);
    safeClick(button);
    // Some flows confirm in a dialog, some act immediately. Wait for either.
    const confirm = await waitFor(
      () => findDialogButton(confirmLabel) ?? (ids.every((id) => !findLink(id)) ? 'GONE' : null),
      ADAPTER_TIMING.elementTimeoutMs,
      gen,
    );
    if (confirm !== 'GONE') safeClick(confirm);
    const deadline = Date.now() + ADAPTER_TIMING.verifyTimeoutMs;
    while (Date.now() < deadline && ids.some((id) => findLink(id))) {
      checkCancelled(gen);
      await env.sleep(ADAPTER_TIMING.pollMs);
    }
    const done = ids.filter((id) => !findLink(id));
    const failed = ids.filter((id) => findLink(id));
    return { done, failed };
  }

  async function goToView(view: 'TRASH' | 'LIBRARY', gen: number) {
    if (currentView() === view) return;
    const link = all(view === 'TRASH' ? 'trashNavLink' : 'libraryNavLink')[0];
    if (!link) fail('WRONG_VIEW', `no navigation link to ${view}`);
    safeClick(link!);
    await waitFor(() => currentView() === view, ADAPTER_TIMING.elementTimeoutMs, gen);
    await waitFor(() => all('itemLink')[0] ?? (view === 'TRASH' ? 'EMPTY' : null), ADAPTER_TIMING.elementTimeoutMs, gen);
  }

  async function guarded<T>(work: (gen: number) => Promise<T>): Promise<T> {
    if (busy) fail('BUSY');
    busy = true;
    lastError = undefined;
    const gen = cancelGeneration;
    void emitStatus();
    try {
      return await work(gen);
    } catch (err) {
      lastError = toAdapterError(err);
      throw err;
    } finally {
      busy = false;
      void emitStatus();
    }
  }

  async function getStatus(): Promise<AdapterStatusEvent> {
    return {
      type: 'ADAPTER_STATUS_EVENT',
      state: busy ? 'BUSY' : lastError && lastError.code !== 'CANCELLED' ? 'ERROR' : 'IDLE',
      view: currentView(),
      account: await readAccount(),
      locale: locale(),
      localeSupported: localeSupported(),
      error: lastError,
      at: Date.now(),
    };
  }

  async function emitStatus() {
    if (statusListener) statusListener(await getStatus());
  }

  // ----- read only selector diagnostic ----------------------------------------

  async function runSelectorDiagnostic(): Promise<SelectorDiagnosticReport> {
    const view = currentView();
    const account = await readAccount();
    const checks: DiagnosticCheck[] = [];

    const counts = (key: SelectorKey) =>
      SELECTORS.candidates[key].map((selector) => ({ selector, count: queryAll(doc, selector).length }));
    const statusFor = (index: number | null): DiagnosticStatus => (index === null ? 'MISSING' : index === 0 ? 'FOUND' : 'FALLBACK');
    const add = (key: DiagnosticCheckKey, status: DiagnosticStatus, count: number, candidateIndex: number | null, candidates: DiagnosticCheck['candidates'], samples: string[] = []) =>
      checks.push({ key, status, count, candidateIndex, candidates, samples });
    /** Masks an id so reports can be shared without exposing full media keys. */
    const mask = (id: string) => (id.length > 6 ? `${id.slice(0, 4)}…${id.slice(-2)}` : id);

    const tiles = resolve('itemLink');
    add('GRID_TILES', statusFor(tiles.candidateIndex), tiles.elements.length, tiles.candidateIndex, counts('itemLink'));

    const ids = tiles.elements.map(itemIdFromLink).filter((id): id is string => !!id);
    add('ITEM_IDS', tiles.elements.length ? (ids.length ? statusFor(tiles.candidateIndex) : 'MISSING') : 'MISSING', ids.length, tiles.candidateIndex,
      [{ selector: SELECTORS.itemIdFromHref.source, count: ids.length }], ids.slice(0, 3).map(mask));

    const thumbs = tiles.elements.filter((l) => thumbnailOf(l));
    add('THUMBNAILS', thumbs.length ? 'FOUND' : 'MISSING', thumbs.length, null, counts('thumbnailImg'));

    const dates = resolve('bucketHeading');
    const dateTexts = dates.elements.map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    add('ITEM_DATES', dateTexts.length ? statusFor(dates.candidateIndex) : 'MISSING', dateTexts.length, dates.candidateIndex,
      counts('bucketHeading'), dateTexts.slice(0, 3).map((t) => t.slice(0, 40)));

    const tileBoxes = tiles.elements.map((l) => ({ cb: checkboxOf(l), l }));
    const withBox = tileBoxes.filter((t) => t.cb);
    const boxIndex = withBox.length ? resolve('checkbox', tileOf(withBox[0].l)).candidateIndex : null;
    add('CHECKBOXES', withBox.length ? statusFor(boxIndex) : 'MISSING', withBox.length, boxIndex, counts('checkbox'));
    const selectionActive = withBox.some((t) => isChecked(t.cb));

    const acct = resolve('accountButton');
    add('ACCOUNT_BADGE', account.status === 'VERIFIED' ? statusFor(acct.candidateIndex ?? 0) : acct.elements.length ? 'FALLBACK' : 'MISSING',
      acct.elements.length, acct.candidateIndex, counts('accountButton'), [account.status === 'VERIFIED' ? 'verified' : 'unverified']);

    for (const [key, action, ownView] of [
      ['TRASH_BUTTON', 'moveToTrashButton', 'LIBRARY'],
      ['RESTORE_BUTTON', 'restoreButton', 'TRASH'],
    ] as const) {
      const ctl = findActionControl(action, false);
      const visible = findActionControl(action, true);
      const status: DiagnosticStatus =
        view !== ownView ? 'NOT_IN_VIEW'
        : visible.el ? statusFor(visible.candidateIndex)
        : !selectionActive ? 'EXPECTED_HIDDEN'
        : ctl.present ? 'EXPECTED_HIDDEN'
        : 'MISSING';
      add(key, status, visible.el ? 1 : 0, visible.candidateIndex, counts(action), [ctl.present ? 'present' : 'absent']);
    }

    const trashLink = resolve('trashNavLink');
    add('TRASH_LINK', statusFor(trashLink.candidateIndex), trashLink.elements.length, trashLink.candidateIndex, counts('trashNavLink'));

    const scroll = findScrollContainer();
    add('SCROLL_AREA', tiles.elements.length ? (scroll.isDocument ? 'FALLBACK' : 'FOUND') : 'MISSING', 1, scroll.isDocument ? 1 : 0, []);

    add('PAGE_LANGUAGE', localeSupported() ? 'FOUND' : 'MISSING', 1, null, [], [locale() || 'unknown']);

    const unsafe = allUnion('anyControl').filter((el) => SELECTORS.unsafeLabel.test(labelOf(el)));
    add('UNSAFE_CONTROLS', 'INFO', unsafe.length, null, counts('anyControl'));

    const ok = (k: DiagnosticCheckKey) => {
      const s = checks.find((c) => c.key === k)!.status;
      return s === 'FOUND' || s === 'FALLBACK';
    };
    const trashOk = (k: DiagnosticCheckKey) => checks.find((c) => c.key === k)!.status !== 'MISSING';
    const verdict =
      view === 'OTHER' ? 'NOT_ON_GOOGLE_PHOTOS'
      : !(ok('GRID_TILES') && ok('ITEM_IDS') && ok('ITEM_DATES')) ? 'NEEDS_TUNING'
      : ok('CHECKBOXES') && ok('ACCOUNT_BADGE') && account.status === 'VERIFIED' && localeSupported() && trashOk('TRASH_BUTTON') && trashOk('RESTORE_BUTTON')
        ? 'READY'
        : 'SCAN_ONLY';

    return {
      readOnly: true,
      at: Date.now(),
      path: env.win.location.pathname,
      view,
      locale: locale(),
      localeSupported: localeSupported(),
      account,
      selectionActive,
      checks,
      verdict,
    };
  }

  // ----- public operations --------------------------------------------------

  async function scanNextBuckets(req: ScanNextBucketsRequest): Promise<ScanNextBucketsResult> {
    return guarded(async (gen) => {
      await assertSafeToAct(req.expectedAccountKey, 'LIBRARY', false);
      if (req.expectedAccountKey) {
        const account = await readAccount();
        if (account.status === 'VERIFIED' && account.accountKey !== req.expectedAccountKey) fail('ACCOUNT_MISMATCH');
      }
      const collect = () => {
        for (const item of readVisibleGrid()) if (!seen.has(item.id) || !seen.get(item.id)!.thumbUrl) seen.set(item.id, item);
      };
      collect();

      // Resume: scroll down until the cursor bucket is rendered.
      if (req.from) {
        const hasCursor = () => readVisibleGrid().some((i) => i.bucketKey === req.from!.bucketKey);
        for (let step = 0; !hasCursor() && step < req.pacing.maxScrollSteps; step++) {
          checkCancelled(gen);
          if (!(await scrollStep(1, req.pacing))) break;
          collect();
        }
        if (!hasCursor()) fail('CURSOR_NOT_FOUND', req.from.bucketKey);
      }

      const order: string[] = [];
      const byBucket = new Map<string, Bucket>();
      const record = () => {
        collect();
        for (const item of readVisibleGrid()) {
          if (!byBucket.has(item.bucketKey)) {
            byBucket.set(item.bucketKey, { key: item.bucketKey, label: item.bucketLabel, itemIds: [] });
            order.push(item.bucketKey);
          }
          const b = byBucket.get(item.bucketKey)!;
          if (!b.itemIds.includes(item.id)) b.itemIds.push(item.id);
        }
      };
      record();

      const afterCursor = () => {
        const start = req.from ? order.indexOf(req.from.bucketKey) + 1 : 0;
        return order.slice(Math.max(0, start));
      };

      // Need lookahead complete buckets: a bucket is complete once a later one has started.
      let done = false;
      for (let step = 0; afterCursor().length <= req.lookahead && step < req.pacing.maxScrollSteps; step++) {
        checkCancelled(gen);
        if (!(await scrollStep(1, req.pacing))) {
          done = true;
          break;
        }
        record();
      }

      const candidates = afterCursor();
      const take = done ? candidates : candidates.slice(0, req.lookahead);
      const buckets = take.map((k) => byBucket.get(k)!);
      const items = buckets.flatMap((b) => b.itemIds.map((id) => seen.get(id)!).filter(Boolean));
      const last = buckets[buckets.length - 1];
      return {
        items,
        buckets,
        cursor: last ? { bucketKey: last.key } : req.from,
        done: done && take.length === candidates.length,
      };
    });
  }

  async function fetchItemMedia(req: FetchItemMediaRequest): Promise<FetchItemMediaResult> {
    const media: FetchedMedia[] = [];
    for (const id of req.ids) {
      const link = findLink(id);
      const base = (link && thumbnailOf(link)) || seen.get(id)?.thumbUrl || null;
      if (!base) {
        media.push({ id, url: null, base64: null, mimeType: null, error: { code: 'ELEMENT_NOT_FOUND', detail: id } });
        continue;
      }
      // Google image URLs take size options after the last "=".
      const url = base.replace(/=[^/=]*$/, '') + `=w${req.maxEdge}-h${req.maxEdge}`;
      try {
        const res = await env.fetchFn(url, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        media.push({ id, url, base64: env.win.btoa(binary), mimeType: blob.type || 'image/jpeg' });
      } catch (err) {
        // The extension page can still fetch the URL with its host permission.
        media.push({ id, url, base64: null, mimeType: null, error: { code: 'FETCH_FAILED', detail: String(err) } });
      }
    }
    return { media };
  }

  async function stageOrTrashItems(req: StageOrTrashItemsRequest): Promise<StageOrTrashItemsResult> {
    return guarded(async (gen) => {
      await assertSafeToAct(req.expectedAccountKey, 'LIBRARY', true);
      const ids = req.items.map((i) => i.id);
      const { selected, failed } = await selectExactly(ids, req.pacing, gen, 'moveToTrashButton');
      if (req.action === 'STAGE') return { action: 'STAGE', succeededIds: selected, failedIds: failed };
      if (selected.length === 0) {
        return { action: 'TRASH', succeededIds: [], failedIds: ids, error: { code: 'ELEMENT_NOT_FOUND' } };
      }
      await assertSafeToAct(req.expectedAccountKey, 'LIBRARY', true);
      const result = await runToolbarAction('moveToTrashButton', SELECTORS.confirmTrashLabel, selected, gen);
      if (result.failed.length > 0) await clearSelection(gen);
      return {
        action: 'TRASH',
        succeededIds: result.done,
        failedIds: [...failed, ...result.failed],
        error: result.failed.length || failed.length ? { code: 'VERIFY_FAILED' } : undefined,
      };
    });
  }

  async function restoreTrashItems(req: RestoreTrashItemsRequest): Promise<RestoreTrashItemsResult> {
    return guarded(async (gen) => {
      if (currentView() === 'OTHER') fail('NOT_ON_GOOGLE_PHOTOS');
      const startedIn = currentView();
      await goToView('TRASH', gen);
      await assertSafeToAct(req.expectedAccountKey, 'TRASH', true);
      const { selected, failed } = await selectExactly(req.ids, req.pacing, gen, 'restoreButton');
      if (selected.length === 0) return { restoredIds: [], failedIds: req.ids, error: { code: 'ELEMENT_NOT_FOUND' } };
      const result = await runToolbarAction('restoreButton', SELECTORS.confirmRestoreLabel, selected, gen);
      if (result.failed.length > 0) await clearSelection(gen);
      // Go back to the library so scanning can continue where the user was.
      else if (startedIn === 'LIBRARY') await goToView('LIBRARY', gen);
      return {
        restoredIds: result.done,
        failedIds: [...failed, ...result.failed],
        error: result.failed.length || failed.length ? { code: 'VERIFY_FAILED' } : undefined,
      };
    });
  }

  function watchStatus(onChange: (status: AdapterStatusEvent) => void) {
    statusListener = onChange;
    let lastSignature = '';
    const tick = async () => {
      const status = await getStatus();
      const signature = [status.state, status.view, status.account.accountKey, status.locale].join('|');
      if (signature !== lastSignature) {
        lastSignature = signature;
        onChange(status);
      }
    };
    void tick();
    const timer = env.win.setInterval(() => void tick(), ADAPTER_TIMING.statusWatchMs);
    return () => {
      env.win.clearInterval(timer);
      statusListener = null;
    };
  }

  return {
    getStatus,
    scanNextBuckets,
    fetchItemMedia,
    stageOrTrashItems,
    restoreTrashItems,
    runSelectorDiagnostic,
    watchStatus,
    cancel() {
      cancelGeneration++;
    },
  };
}

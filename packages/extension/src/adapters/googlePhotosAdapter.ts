// googlePhotosAdapter.ts
//
// The ONLY file in PhotoPulse that touches the photos.google.com page: DOM queries,
// scrolling, account identity, selection, trash triggers and trash restore.
// Everything it returns is plain data (see shared/types.ts and shared/messages.ts).
//
// Safety rules enforced here:
//  * Removal only ever uses Google Photos' own "Move to trash" action.
//  * No selector for "Delete forever" or "Empty trash" exists, and every click target
//    is checked against UNSAFE_LABEL before it is clicked.
//  * Every action verifies its own result and returns a typed failure instead of guessing.
//  * Destructive actions refuse to run when the signed in account cannot be verified
//    or does not match the session account, when the locale is unsupported, or when
//    something other than our items is already selected.
//
// NOTE: The selectors below were written against the public structure of Google Photos
// and have NOT yet been verified against a saved copy of the live UI. Refresh
// __fixtures__/ from the live site and adjust SELECTORS before relying on them.

import { ADAPTER_TIMING, randomInRange } from '../config/throttle';
import type {
  AdapterStatusEvent,
  FetchItemMediaRequest,
  FetchItemMediaResult,
  FetchedMedia,
  RestoreTrashItemsRequest,
  RestoreTrashItemsResult,
  ScanNextBucketsRequest,
  ScanNextBucketsResult,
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
// ---------------------------------------------------------------------------
export const SELECTORS = {
  /** Every photo or video tile links to its detail page. */
  itemLink: 'a[href*="/photo/"]',
  itemIdFromHref: /\/photo\/([^/?#]+)/,
  /** Container of one tile; checkbox and thumbnail live inside it. */
  tileContainer: '[role="listitem"], [data-item-id], div[jsaction]',
  thumbnailImg: 'img[src*="googleusercontent.com"]',
  thumbnailBgAttr: 'style',
  thumbnailBgUrl: /url\(["']?(https:\/\/[^"')]*googleusercontent\.com[^"')]*)["']?\)/,
  checkbox: '[role="checkbox"]',
  /** Date section headings that define buckets. */
  bucketHeading: '[role="heading"], h2, h3',
  videoLabelHint: /\bvideo\b/i,
  /** Account switcher button in the top bar. */
  accountButton: 'a[aria-label*="Google Account"], a[href*="accounts.google.com/SignOutOptions"]',
  emailPattern: /[A-Za-z0-9._%+]+@[A-Za-z0-9.]+\.[A-Za-z]{2,}/,
  /** Selection toolbar action that moves the selection to Trash (English UI). */
  moveToTrashButton: '[aria-label="Move to trash"], [data-tooltip="Move to trash"]',
  /** Confirmation dialog shown after Move to trash or Restore. */
  dialog: '[role="dialog"], [role="alertdialog"]',
  dialogButton: 'button, [role="button"]',
  confirmTrashLabel: /^move to trash$/i,
  /** Trash view toolbar action that restores the selection (English UI). */
  restoreButton: '[aria-label="Restore"], [data-tooltip="Restore"]',
  confirmRestoreLabel: /^restore$/i,
  trashNavLink: 'a[href$="/trash"]',
  libraryNavLink: 'a[href="/"], a[href="./"], a[href$="photos.google.com/"]',
  trashPath: /\/trash\/?$/,
  /** Any control whose label matches this is NEVER clicked. */
  unsafeLabel: /forever|permanent|empty trash|delete all/i,
} as const;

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

  async function sha256Hex(text: string): Promise<string | null> {
    const subtle = env.win.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function readAccount(): Promise<AccountIdentity> {
    for (const el of Array.from(doc.querySelectorAll(SELECTORS.accountButton))) {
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

  const tileOf = (link: Element): Element => link.closest(SELECTORS.tileContainer) ?? link;

  const findLink = (id: string): Element | null =>
    Array.from(doc.querySelectorAll(SELECTORS.itemLink)).find((a) => itemIdFromLink(a) === id) ?? null;

  const checkboxOf = (link: Element): Element | null =>
    tileOf(link).querySelector(SELECTORS.checkbox) ?? link.querySelector(SELECTORS.checkbox);

  const isChecked = (cb: Element | null) => cb?.getAttribute('aria-checked') === 'true';

  function thumbnailOf(link: Element): string | null {
    const tile = tileOf(link);
    const img = tile.querySelector(SELECTORS.thumbnailImg) ?? link.querySelector(SELECTORS.thumbnailImg);
    if (img) return img.getAttribute('src');
    for (const el of [link, ...Array.from(tile.querySelectorAll('[style]'))]) {
      const m = (el.getAttribute(SELECTORS.thumbnailBgAttr) || '').match(SELECTORS.thumbnailBgUrl);
      if (m) return m[1];
    }
    return null;
  }

  const headingKey = (el: Element) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return { key: text.toLowerCase(), label: text };
  };

  /** Reads all currently rendered tiles and assigns each to the nearest heading above it. */
  function readVisibleGrid(): PhotoItem[] {
    const headings = Array.from(doc.querySelectorAll(SELECTORS.bucketHeading)).filter(
      (h) => (h.textContent || '').trim().length > 0,
    );
    const items: PhotoItem[] = [];
    for (const link of Array.from(doc.querySelectorAll(SELECTORS.itemLink))) {
      const id = itemIdFromLink(link);
      if (!id) continue;
      let bucket = { key: 'unsorted', label: '' };
      for (const h of headings) {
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

  function scrollContainer(): HTMLElement {
    const first = doc.querySelector(SELECTORS.itemLink);
    for (let el = first?.parentElement ?? null; el; el = el.parentElement) {
      const style = env.win.getComputedStyle?.(el);
      if (style && /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) return el;
    }
    return (doc.scrollingElement as HTMLElement) ?? doc.documentElement;
  }

  /** Scrolls one step. Returns false when the container did not move (end reached). */
  async function scrollStep(direction: 1 | -1, pacing: Pacing): Promise<boolean> {
    const el = scrollContainer();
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
    Array.from(doc.querySelectorAll(SELECTORS.itemLink))
      .filter((a) => isChecked(checkboxOf(a)))
      .map((a) => itemIdFromLink(a))
      .filter((id): id is string => !!id);

  const selectionToolbarOpen = (selector: string) =>
    Array.from(doc.querySelectorAll(selector)).some((el) => isVisible(el));

  /** Selects exactly the given ids. Returns those that could not be selected. */
  async function selectExactly(ids: string[], pacing: Pacing, gen: number, actionSelector: string) {
    if (visibleCheckedIds().length > 0 || selectionToolbarOpen(actionSelector)) fail('SELECTION_NOT_EMPTY');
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
    for (const dialog of Array.from(doc.querySelectorAll(SELECTORS.dialog)).filter(isVisible)) {
      const btn = Array.from(dialog.querySelectorAll(SELECTORS.dialogButton)).find((b) => label.test(labelOf(b)));
      if (btn) return btn;
    }
    return null;
  }

  /** Runs the toolbar action, confirms its dialog when one appears, and verifies tiles left the grid. */
  async function runToolbarAction(toolbarSelector: string, confirmLabel: RegExp, ids: string[], gen: number) {
    const button = await waitFor(
      () => Array.from(doc.querySelectorAll(toolbarSelector)).find(isVisible) ?? null,
      ADAPTER_TIMING.elementTimeoutMs,
      gen,
    );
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
    const link = doc.querySelector(view === 'TRASH' ? SELECTORS.trashNavLink : SELECTORS.libraryNavLink);
    if (!link) fail('WRONG_VIEW', `no navigation link to ${view}`);
    safeClick(link!);
    await waitFor(() => currentView() === view, ADAPTER_TIMING.elementTimeoutMs, gen);
    await waitFor(() => doc.querySelector(SELECTORS.itemLink) ?? (view === 'TRASH' ? 'EMPTY' : null), ADAPTER_TIMING.elementTimeoutMs, gen);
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
      const { selected, failed } = await selectExactly(ids, req.pacing, gen, SELECTORS.moveToTrashButton);
      if (req.action === 'STAGE') return { action: 'STAGE', succeededIds: selected, failedIds: failed };
      if (selected.length === 0) {
        return { action: 'TRASH', succeededIds: [], failedIds: ids, error: { code: 'ELEMENT_NOT_FOUND' } };
      }
      await assertSafeToAct(req.expectedAccountKey, 'LIBRARY', true);
      const result = await runToolbarAction(SELECTORS.moveToTrashButton, SELECTORS.confirmTrashLabel, selected, gen);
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
      const { selected, failed } = await selectExactly(req.ids, req.pacing, gen, SELECTORS.restoreButton);
      if (selected.length === 0) return { restoredIds: [], failedIds: req.ids, error: { code: 'ELEMENT_NOT_FOUND' } };
      const result = await runToolbarAction(SELECTORS.restoreButton, SELECTORS.confirmRestoreLabel, selected, gen);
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
    watchStatus,
    cancel() {
      cancelGeneration++;
    },
  };
}

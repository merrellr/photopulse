import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THROTTLE_PROFILES } from '../config/throttle';
import { createGooglePhotosAdapter, type GooglePhotosAdapter } from './googlePhotosAdapter';

const FIXTURE = readFileSync(join(__dirname, '__fixtures__', 'library.synthetic.html'), 'utf8');
const pacing = { ...THROTTLE_PROFILES.ECO.pacing, maxScrollSteps: 3 };
const accountKey = createHash('sha256').update('test.user@example.com').digest('hex').slice(0, 32);

let listeners: AbortController;

/** Selection actions (Move to trash, Restore) only appear while something is selected. */
const refreshToolbar = () => {
  const anySelected = !!document.querySelector('[role="checkbox"][aria-checked="true"]');
  document.querySelectorAll<HTMLElement>('[data-selection-action]').forEach((b) => (b.hidden = !anySelected));
};

/** Simulates the bits of Google Photos behaviour the adapter relies on. */
function wireFakeGooglePhotos() {
  const toolbarBtn = document.getElementById('trash-btn')!;
  toolbarBtn.setAttribute('data-selection-action', '');
  // jsdom never reaches a scroll end on its own; pin scrollTop so the end of the grid is detectable.
  Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, get: () => 0, set: () => undefined });
  listeners = new AbortController();
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') === 'checkbox') {
      target.setAttribute('aria-checked', target.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      refreshToolbar();
    }
    if (target === toolbarBtn) {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.innerHTML = '<button>Cancel</button><button>Move to trash</button>';
      document.body.appendChild(dialog);
    }
    if (target.closest('[role="dialog"]') && target.textContent === 'Move to trash') {
      document.querySelectorAll('[role="checkbox"][aria-checked="true"]').forEach((cb) => cb.closest('[role="listitem"]')!.remove());
      target.closest('[role="dialog"]')!.remove();
      refreshToolbar();
    }
  }, { signal: listeners.signal });
}

let adapter: GooglePhotosAdapter;
const sleep = () => new Promise<void>((r) => setTimeout(r, 0));

beforeEach(() => {
  if (!window.crypto?.subtle) Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  window.history.replaceState(null, '', '/');
  document.documentElement.lang = 'en';
  document.body.innerHTML = FIXTURE;
  wireFakeGooglePhotos();
  adapter = createGooglePhotosAdapter({ sleep });
});
afterEach(() => {
  listeners.abort();
  vi.restoreAllMocks();
});

describe('googlePhotosAdapter', () => {
  it('reports a verified account as a hash, never the raw email', async () => {
    const status = await adapter.getStatus();
    expect(status.view).toBe('LIBRARY');
    expect(status.localeSupported).toBe(true);
    expect(status.account).toEqual({ status: 'VERIFIED', accountKey });
    expect(JSON.stringify(status)).not.toContain('example.com');
  });

  it('reports an unverified account when the account button is missing', async () => {
    document.querySelector('header')!.remove();
    expect((await adapter.getStatus()).account).toEqual({ status: 'UNVERIFIED', accountKey: null });
  });

  it('scans complete buckets up to the lookahead and returns a cursor', async () => {
    const first = await adapter.scanNextBuckets({ type: 'SCAN_NEXT_BUCKETS', lookahead: 1, from: null, expectedAccountKey: accountKey, pacing });
    expect(first.buckets.map((b) => b.label)).toEqual(['Sat, Dec 6, 2026']);
    expect(first.items.map((i) => i.id)).toEqual(['AAA1', 'AAA2']);
    expect(first.items[0].thumbUrl).toContain('googleusercontent.com/p/aaa1');
    expect(first.cursor).toEqual({ bucketKey: 'sat, dec 6, 2026' });

    const second = await adapter.scanNextBuckets({ type: 'SCAN_NEXT_BUCKETS', lookahead: 2, from: first.cursor, expectedAccountKey: accountKey, pacing });
    expect(second.items.map((i) => [i.id, i.kind])).toEqual([['BBB1', 'VIDEO'], ['BBB2', 'PHOTO']]);
    expect(second.done).toBe(true);
  });

  it('moves exactly the requested items to Trash and verifies they left the grid', async () => {
    const forever = vi.spyOn(document.getElementById('forever-btn')!, 'click');
    const res = await adapter.stageOrTrashItems({
      type: 'STAGE_OR_TRASH_ITEMS',
      action: 'TRASH',
      items: [{ id: 'AAA2', bucketKey: 'sat, dec 6, 2026' }, { id: 'BBB2', bucketKey: 'fri, dec 5, 2026' }],
      expectedAccountKey: accountKey,
      pacing,
    });
    expect(res).toMatchObject({ succeededIds: ['AAA2', 'BBB2'], failedIds: [] });
    expect(document.querySelector('a[href="./photo/AAA1"]')).not.toBeNull();
    expect(document.querySelector('a[href="./photo/AAA2"]')).toBeNull();
    expect(forever).not.toHaveBeenCalled();
  });

  it('STAGE selects items without trashing them', async () => {
    const res = await adapter.stageOrTrashItems({ type: 'STAGE_OR_TRASH_ITEMS', action: 'STAGE', items: [{ id: 'AAA1', bucketKey: '' }], expectedAccountKey: accountKey, pacing });
    expect(res.succeededIds).toEqual(['AAA1']);
    expect(document.querySelector('a[href="./photo/AAA1"]')).not.toBeNull();
  });

  it('refuses to trash when a different account is signed in', async () => {
    await expect(
      adapter.stageOrTrashItems({ type: 'STAGE_OR_TRASH_ITEMS', action: 'TRASH', items: [{ id: 'AAA1', bucketKey: '' }], expectedAccountKey: 'someone-else', pacing }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_MISMATCH' });
    expect(document.querySelector('[aria-checked="true"]')).toBeNull();
  });

  it('refuses to trash when other items are already selected', async () => {
    document.querySelector('[role="checkbox"]')!.setAttribute('aria-checked', 'true');
    await expect(
      adapter.stageOrTrashItems({ type: 'STAGE_OR_TRASH_ITEMS', action: 'TRASH', items: [{ id: 'BBB2', bucketKey: '' }], expectedAccountKey: accountKey, pacing }),
    ).rejects.toMatchObject({ code: 'SELECTION_NOT_EMPTY' });
  });

  it('refuses destructive actions in an unsupported UI language', async () => {
    document.documentElement.lang = 'de';
    await expect(
      adapter.stageOrTrashItems({ type: 'STAGE_OR_TRASH_ITEMS', action: 'TRASH', items: [{ id: 'AAA1', bucketKey: '' }], expectedAccountKey: accountKey, pacing }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_LOCALE' });
  });

  it('restores items from the Trash view', async () => {
    // Fake Trash view: clicking the nav link switches the URL and renders trashed items.
    document.getElementById('nav-trash')!.addEventListener('click', (e) => {
      e.preventDefault();
      window.history.pushState(null, '', '/trash');
      document.getElementById('grid')!.innerHTML =
        '<div role="listitem"><a href="./trash/photo/AAA2" aria-label="Photo"><img src="https://lh3.googleusercontent.com/p/aaa2=w1" /></a><div role="checkbox" aria-checked="false"></div></div>';
      const restore = document.createElement('button');
      restore.setAttribute('aria-label', 'Restore');
      restore.setAttribute('data-selection-action', '');
      restore.hidden = true;
      restore.addEventListener('click', () => {
        document.querySelectorAll('[role="checkbox"][aria-checked="true"]').forEach((cb) => cb.closest('[role="listitem"]')!.remove());
        refreshToolbar();
      });
      document.getElementById('toolbar')!.appendChild(restore);
    });
    // Fake library link: going back renders the restored item in the grid.
    document.getElementById('nav-library')!.addEventListener('click', (e) => {
      e.preventDefault();
      window.history.pushState(null, '', '/');
      document.getElementById('grid')!.innerHTML = FIXTURE.match(/<main id="grid">([\s\S]*?)<\/main>/)![1];
    });
    const res = await adapter.restoreTrashItems({ type: 'RESTORE_TRASH_ITEMS', ids: ['AAA2'], expectedAccountKey: accountKey, pacing });
    expect(res).toMatchObject({ restoredIds: ['AAA2'], failedIds: [] });
    expect(window.location.pathname).toBe('/');
  });

  describe('selector diagnostic', () => {
    const byKey = (report: Awaited<ReturnType<GooglePhotosAdapter['runSelectorDiagnostic']>>, key: string) =>
      report.checks.find((c) => c.key === key)!;

    it('is strictly read only: no DOM changes, clicks, scrolls or network', async () => {
      const mutations: MutationRecord[] = [];
      const observer = new MutationObserver((m) => mutations.push(...m));
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      const clicks = vi.spyOn(HTMLElement.prototype, 'click');
      const events: string[] = [];
      document.addEventListener('click', () => events.push('click'), { capture: true, signal: listeners.signal });
      document.addEventListener('scroll', () => events.push('scroll'), { capture: true, signal: listeners.signal });
      const fetchFn = vi.fn();
      const readOnly = createGooglePhotosAdapter({ sleep, fetchFn });
      const report = await readOnly.runSelectorDiagnostic();
      await sleep();
      observer.disconnect();
      expect(report.readOnly).toBe(true);
      expect(mutations).toHaveLength(0);
      expect(clicks).not.toHaveBeenCalled();
      expect(events).toEqual([]);
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('reports matches on a healthy page', async () => {
      const report = await adapter.runSelectorDiagnostic();
      expect(report.verdict).toBe('READY');
      expect(byKey(report, 'GRID_TILES')).toMatchObject({ status: 'FOUND', count: 4 });
      expect(byKey(report, 'ITEM_IDS').samples[0]).toBe('AAA1');
      expect(byKey(report, 'ITEM_DATES')).toMatchObject({ status: 'FOUND', samples: ['Sat, Dec 6, 2026', 'Fri, Dec 5, 2026'] });
      expect(byKey(report, 'CHECKBOXES')).toMatchObject({ status: 'FOUND', count: 4 });
      expect(byKey(report, 'ACCOUNT_BADGE').status).toBe('FOUND');
      expect(byKey(report, 'TRASH_BUTTON').status).toBe('EXPECTED_HIDDEN');
      expect(byKey(report, 'RESTORE_BUTTON').status).toBe('NOT_IN_VIEW');
      expect(byKey(report, 'UNSAFE_CONTROLS')).toMatchObject({ status: 'INFO', count: 1 });
      expect(JSON.stringify(report)).not.toContain('example.com');
    });

    it('falls back to backup selectors and says so', async () => {
      document.querySelectorAll('[role="heading"]').forEach((h) => {
        const h2 = document.createElement('h2');
        h2.textContent = h.textContent;
        h.replaceWith(h2);
      });
      document.querySelectorAll('[role="checkbox"]').forEach((cb) => cb.removeAttribute('role'));
      const report = await adapter.runSelectorDiagnostic();
      expect(byKey(report, 'ITEM_DATES')).toMatchObject({ status: 'FALLBACK', candidateIndex: 1 });
      expect(byKey(report, 'CHECKBOXES')).toMatchObject({ status: 'FALLBACK', candidateIndex: 2 });
      const scan = await adapter.scanNextBuckets({ type: 'SCAN_NEXT_BUCKETS', lookahead: 1, from: null, expectedAccountKey: accountKey, pacing });
      expect(scan.buckets.map((b) => b.label)).toEqual(['Sat, Dec 6, 2026']);
    });

    it('flags missing grid tiles as needing tuning', async () => {
      document.getElementById('grid')!.innerHTML = '<div>new layout</div>';
      const report = await adapter.runSelectorDiagnostic();
      expect(report.verdict).toBe('NEEDS_TUNING');
      expect(byKey(report, 'GRID_TILES').status).toBe('MISSING');
    });

    it('a fallback selector never picks a control whose label is not an exact match', async () => {
      const btn = document.getElementById('trash-btn')!;
      btn.removeAttribute('aria-label');
      btn.textContent = 'Move to trash';
      // A decoy matching the broad fallback selector, with a near miss label.
      const decoy = document.createElement('button');
      decoy.setAttribute('aria-label', 'Move to trash forever');
      document.getElementById('toolbar')!.prepend(decoy);
      const decoyClick = vi.spyOn(decoy, 'click');
      const res = await adapter.stageOrTrashItems({ type: 'STAGE_OR_TRASH_ITEMS', action: 'TRASH', items: [{ id: 'BBB2', bucketKey: '' }], expectedAccountKey: accountKey, pacing });
      expect(res.succeededIds).toEqual(['BBB2']);
      expect(decoyClick).not.toHaveBeenCalled();
    });
  });
});

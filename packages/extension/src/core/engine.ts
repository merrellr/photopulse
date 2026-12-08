// PhotoPulse engine: scan loop, scoring, grouping, keeper choice, trash queue and Trash Log.
// Runs in the dashboard page. Talks to Google Photos only through the AdapterClient.
//
// Gate: no scanning, scoring, worker startup or trashing happens until the startup
// question is answered (or there was no saved progress to ask about) AND the user
// starts a scan. Pause, or any failure, halts everything immediately.

import { SENSITIVITY_PROFILES, DEFAULT_WEIGHTS } from '../config/sensitivity';
import { BACKOFF, COLLAGE_THUMB_EDGE, SCORING_THUMB_EDGE, THROTTLE_PROFILES, pickLookahead, randomInRange } from '../config/throttle';
import { collageEligibleGroups } from '../collage/eligibility';
import { LAYOUT_SPECS } from '../collage/layouts';
import type { CollageSource } from '../collage/types';
import { noopReminderScheduler, type ReminderScheduler } from '../reminders/reminders';
import type { AdapterStatusEvent, SelectorDiagnosticReport } from '../shared/messages';
import type { AdapterErrorCode, ItemMetrics, PhotoItem, ScanCursor } from '../shared/types';
import type { KeyValueStore } from '../storage/kv';
import { EMPTY_STATS, clearSession, loadSession, saveSession, type SavedSession, type SessionStats } from '../storage/session';
import { applyRetention } from '../storage/retention';
import { loadSettings, saveSettings, type Settings } from '../storage/settings';
import {
  appendTrashBatch,
  clearAllEntries,
  markRestored,
  trashLogToCsv,
  trashLogToJson,
  undoableIds,
  type TrashLogBatch,
} from '../storage/trashLog';
import type { ScoringClient } from '../workers/scoringClient';
import { AdapterCallError, type AdapterClient } from './adapterClient';
import { classifyCategory, qualityFlags } from './classify';
import { buildGroups } from './grouping';
import { initialKeepers, nudgeWeights, rankItems, suggestKeepers } from './keeper';
import { startupPrompt, type StartupChoice, type StartupPrompt } from './startup';
import type { ReviewGroup, ReviewItem } from './types';

export type Phase = 'LOADING' | 'AWAITING_STARTUP' | 'IDLE' | 'SCANNING' | 'PAUSED' | 'DONE';
export type HaltCode = AdapterErrorCode | 'SCORING_FAILED';

export interface EngineState {
  phase: Phase;
  startup: StartupPrompt | null;
  settings: Settings;
  adapter: AdapterStatusEvent | null;
  groups: ReviewGroup[];
  readyForTrash: string[];
  autoQueue: string[];
  stats: SessionStats;
  trashLog: TrashLogBatch[];
  /** Why work stopped. Null for a manual pause. */
  haltCode: HaltCode | null;
  showApplyPrompt: boolean;
  trashInFlight: boolean;
  restoringBatchId: string | null;
  faceModel: 'UNKNOWN' | 'LOADED' | 'UNAVAILABLE';
  diagnostic: { running: boolean; report: SelectorDiagnosticReport | null; error: AdapterErrorCode | null };
  /** Set when an action was refused because safe test mode is on. */
  safeTestBlocked: boolean;
}

export interface EngineDeps {
  store: KeyValueStore;
  adapter: AdapterClient;
  createScoring: (concurrency: number) => ScoringClient;
  /** Turns a fetched thumbnail URL into bytes when the content script could not read them. */
  fetchImage: (url: string) => Promise<Blob>;
  /** Keeps 60 day reminder alarms in step with the Trash Log. */
  reminders?: ReminderScheduler;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

type Listener = () => void;

export class PhotoPulseEngine {
  private state: EngineState;
  private listeners = new Set<Listener>();
  private startupResolved = false;
  private cursor: ScanCursor | null = null;
  private sessionAccountKey: string | null = null;
  private scoring: ScoringClient | null = null;
  private runToken = 0;
  private backoff = 1;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly reminders: ReminderScheduler;

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.reminders = deps.reminders ?? noopReminderScheduler;
    this.state = {
      phase: 'LOADING',
      startup: null,
      settings: null as unknown as Settings,
      adapter: null,
      groups: [],
      readyForTrash: [],
      autoQueue: [],
      stats: { ...EMPTY_STATS },
      trashLog: [],
      haltCode: null,
      showApplyPrompt: false,
      trashInFlight: false,
      restoringBatchId: null,
      faceModel: 'UNKNOWN',
      diagnostic: { running: false, report: null, error: null },
      safeTestBlocked: false,
    };
  }

  // ----- store plumbing for React (useSyncExternalStore) -------------------

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.state;
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  get canWork() {
    return this.startupResolved && this.state.phase !== 'PAUSED' && this.state.phase !== 'AWAITING_STARTUP';
  }

  // ----- startup ------------------------------------------------------------

  async init() {
    const { store, adapter } = this.deps;
    const [settings, session] = await Promise.all([loadSettings(store), loadSession(store)]);
    const trashLog = await applyRetention(store, settings, this.now());
    void this.reminders.sync(trashLog, settings, this.now()).catch(() => undefined);
    adapter.onStatus((status) => this.onAdapterStatus(status));
    const status = await this.requestStatus();
    const prompt = startupPrompt(session, status?.account ?? null);
    this.startupResolved = !prompt;
    this.set({
      settings,
      trashLog,
      adapter: status,
      startup: prompt,
      phase: prompt ? 'AWAITING_STARTUP' : 'IDLE',
    });
  }

  private async requestStatus(): Promise<AdapterStatusEvent | null> {
    try {
      return await this.deps.adapter.send({ type: 'REQUEST_ADAPTER_STATUS' });
    } catch {
      return null;
    }
  }

  private onAdapterStatus(status: AdapterStatusEvent) {
    this.set({ adapter: status });
    // While the modal is open, keep its options in step with the account we can see.
    if (this.state.phase === 'AWAITING_STARTUP' && this.state.startup) {
      this.set({ startup: startupPrompt(this.state.startup.session, status.account) });
    }
    // Account switched under a running session: stop at once.
    if (
      this.startupResolved &&
      this.sessionAccountKey &&
      status.account.status === 'VERIFIED' &&
      status.account.accountKey !== this.sessionAccountKey &&
      (this.state.phase === 'SCANNING' || this.state.trashInFlight)
    ) {
      this.halt('ACCOUNT_MISMATCH');
    }
  }

  /** Re-checks the Google Photos tab, for when the user opens it after the panel. */
  async refreshAdapter() {
    const status = await this.requestStatus();
    if (status) this.onAdapterStatus(status);
    else if (this.state.phase === 'AWAITING_STARTUP' && this.state.startup) {
      this.set({ adapter: null, startup: startupPrompt(this.state.startup.session, null) });
    }
  }

  async chooseStartup(choice: StartupChoice) {
    const prompt = this.state.startup;
    if (!prompt || !prompt.options.includes(choice)) return;
    const status = await this.requestStatus();
    if (!status) {
      this.set({ adapter: null, startup: startupPrompt(prompt.session, null) });
      return;
    }
    // Re-check the account at the moment of choosing.
    const recheck = startupPrompt(prompt.session, status.account);
    if (!recheck || !recheck.options.includes(choice)) {
      this.set({ adapter: status, startup: recheck });
      return;
    }
    if (choice === 'CONTINUE') {
      const s = prompt.session;
      this.cursor = s.cursor;
      this.sessionAccountKey = s.accountKey;
      this.set({ groups: s.groups, readyForTrash: s.readyForTrash, stats: s.stats, phase: s.done ? 'DONE' : 'IDLE' });
    } else {
      await this.resetSession(status.account.accountKey);
    }
    this.startupResolved = true;
    this.set({ startup: null, adapter: status });
    if (this.state.phase !== 'DONE') void this.startScan();
  }

  private async resetSession(accountKey: string | null) {
    await clearSession(this.deps.store);
    this.cursor = null;
    this.sessionAccountKey = accountKey;
    this.set({ groups: [], readyForTrash: [], autoQueue: [], stats: { ...EMPTY_STATS }, phase: 'IDLE', haltCode: null });
  }

  // ----- scanning -----------------------------------------------------------

  async startScan() {
    if (!this.startupResolved) return;
    if (this.state.phase === 'SCANNING') return;
    if (!this.sessionAccountKey) {
      const status = await this.requestStatus();
      this.sessionAccountKey = status?.account.accountKey ?? null;
    }
    const token = ++this.runToken;
    this.backoff = 1;
    this.set({ phase: 'SCANNING', haltCode: null });
    void this.drainAutoQueue();
    await this.scanLoop(token);
  }

  /** Start over from wherever the user is in Google Photos, keeping settings and the log. */
  async startFreshAtCurrentView() {
    if (!this.startupResolved || this.state.phase === 'SCANNING') return;
    const status = await this.requestStatus();
    await this.resetSession(status?.account.accountKey ?? null);
    await this.startScan();
  }

  private ensureScoring(): ScoringClient {
    if (!this.scoring) {
      this.scoring = this.deps.createScoring(THROTTLE_PROFILES[this.state.settings.throttle].workerConcurrency);
      void this.scoring.faceModelAvailable().then((ok) => this.set({ faceModel: ok ? 'LOADED' : 'UNAVAILABLE' }));
    }
    return this.scoring;
  }

  private async scanLoop(token: number) {
    const live = () => token === this.runToken && this.state.phase === 'SCANNING' && this.canWork;
    while (live()) {
      const profile = THROTTLE_PROFILES[this.state.settings.throttle];
      const started = this.now();
      try {
        const res = await this.deps.adapter.send({
          type: 'SCAN_NEXT_BUCKETS',
          lookahead: pickLookahead(this.state.settings.throttle),
          from: this.cursor,
          expectedAccountKey: this.sessionAccountKey,
          pacing: profile.pacing,
        });
        if (!live()) return;
        await this.processItems(res.items, live);
        if (!live()) return;
        this.cursor = res.cursor ?? this.cursor;
        if (res.done) {
          this.set({ phase: 'DONE' });
          await this.persist(true);
          return;
        }
        await this.persist(false);
      } catch (err) {
        if (token === this.runToken) this.haltOn(err);
        return;
      }
      // Slow steps rest longer; fast ones ease back to normal.
      const slow = this.now() - started > profile.stepRestMs[1] * 4;
      this.backoff = slow ? Math.min(BACKOFF.maxMultiplier, this.backoff * BACKOFF.factor) : Math.max(1, this.backoff / BACKOFF.factor);
      await this.sleep(randomInRange(profile.stepRestMs) * this.backoff);
    }
  }

  private async processItems(items: PhotoItem[], live: () => boolean) {
    const { settings } = this.state;
    const profile = THROTTLE_PROFILES[settings.throttle];
    const sensitivity = SENSITIVITY_PROFILES[settings.sensitivity];
    const videos = items.filter((i) => i.kind === 'VIDEO');
    const photos = items.filter((i) => i.kind !== 'VIDEO');
    const scored: ReviewItem[] = [];
    let failures = 0;

    for (let i = 0; i < photos.length && live(); i += profile.mediaFetchBatch) {
      const batch = photos.slice(i, i + profile.mediaFetchBatch);
      const { media } = await this.deps.adapter.send({
        type: 'FETCH_ITEM_MEDIA',
        ids: batch.map((p) => p.id),
        maxEdge: SCORING_THUMB_EDGE,
      });
      const scoring = this.ensureScoring();
      const results = await Promise.all(
        batch.map(async (item): Promise<ReviewItem | null> => {
          const m = media.find((x) => x.id === item.id);
          let metrics: ItemMetrics | null = null;
          try {
            const blob = m?.base64
              ? base64ToBlob(m.base64, m.mimeType ?? 'image/jpeg')
              : m?.url
                ? await this.deps.fetchImage(m.url)
                : null;
            if (blob) metrics = await scoring.score(item.id, blob);
          } catch {
            metrics = null;
          }
          if (!metrics) {
            failures++;
            return null;
          }
          return {
            id: item.id,
            bucketKey: item.bucketKey,
            bucketLabel: item.bucketLabel,
            category: classifyCategory(item, metrics),
            thumbUrl: m?.url ?? item.thumbUrl,
            metrics,
            flags: qualityFlags(metrics, sensitivity),
          };
        }),
      );
      scored.push(...results.filter((r): r is ReviewItem => !!r));
    }
    if (photos.length > 0 && failures === photos.length) throw new AdapterCallError({ code: 'FETCH_FAILED' });

    const groups = buildGroups(scored, sensitivity).map((g) => this.withKeepers(g));
    this.set({
      groups: [...this.state.groups, ...groups],
      stats: {
        ...this.state.stats,
        scanned: this.state.stats.scanned + items.length,
        grouped: this.state.stats.grouped + groups.length,
        videos: this.state.stats.videos + videos.length,
      },
    });
  }

  private withKeepers(group: ReviewGroup): ReviewGroup {
    const suggestedKeeperIds = suggestKeepers(group, this.state.settings.weights);
    const next = { ...group, suggestedKeeperIds };
    return { ...next, keeperIds: initialKeepers(next, this.state.settings.reviewMode) };
  }

  // ----- pause, resume, halt -------------------------------------------------

  pause() {
    this.runToken++;
    this.set({ phase: 'PAUSED', haltCode: null });
    void this.deps.adapter.send({ type: 'CANCEL_ADAPTER_WORK' }).catch(() => undefined);
    void this.persist(false);
  }

  resume() {
    if (!this.startupResolved || this.state.phase !== 'PAUSED') return;
    this.set({ phase: 'IDLE', haltCode: null });
    void this.startScan();
  }

  private halt(code: HaltCode) {
    this.runToken++;
    this.set({ phase: 'PAUSED', haltCode: code });
    void this.deps.adapter.send({ type: 'CANCEL_ADAPTER_WORK' }).catch(() => undefined);
    void this.persist(false);
  }

  private haltOn(err: unknown) {
    if (err instanceof AdapterCallError) {
      if (err.error.code === 'CANCELLED') return;
      this.halt(err.error.code);
    } else {
      this.halt('UNKNOWN');
    }
  }

  // ----- review actions ------------------------------------------------------

  private updateGroup(id: string, fn: (g: ReviewGroup) => ReviewGroup) {
    this.set({ groups: this.state.groups.map((g) => (g.id === id ? fn(g) : g)) });
  }

  toggleKeeper(groupId: string, itemId: string) {
    const group = this.state.groups.find((g) => g.id === groupId);
    if (!group || group.status !== 'OPEN') return;
    const keeping = group.keeperIds.includes(itemId);
    const keeperIds = keeping ? group.keeperIds.filter((id) => id !== itemId) : [...group.keeperIds, itemId];
    // A similar group always keeps at least one photo.
    if (group.kind === 'SIMILAR' && keeperIds.length === 0) return;
    this.updateGroup(groupId, (g) => ({ ...g, keeperIds, touched: true }));

    const { settings } = this.state;
    const suggested = group.suggestedKeeperIds[0];
    if (settings.reviewMode === 'AUTO_SELECT' && group.kind === 'SIMILAR' && !keeping && suggested && suggested !== itemId) {
      const weights = nudgeWeights(settings.weights, group, itemId, suggested);
      void this.updateSettings({ weights });
      if (!settings.suppressApplyPrompt) this.set({ showApplyPrompt: true });
    }
    void this.persist(false);
  }

  /** Re-suggests keepers for open groups the user has not touched, using current weights. */
  applyTuningToRemaining() {
    this.set({
      showApplyPrompt: false,
      groups: this.state.groups.map((g) => (g.status === 'OPEN' && !g.touched ? this.withKeepers(g) : g)),
    });
    void this.persist(false);
  }

  dismissApplyPrompt(dontAskAgain: boolean) {
    this.set({ showApplyPrompt: false });
    if (dontAskAgain) void this.updateSettings({ suppressApplyPrompt: true });
  }

  resetTuning() {
    void this.updateSettings({ weights: { ...DEFAULT_WEIGHTS } });
  }

  /** Confirms a group's choice. In AUTO, these newly confirmed items are trashed right away. */
  confirmGroup(groupId: string) {
    const group = this.state.groups.find((g) => g.id === groupId);
    if (!group || group.status !== 'OPEN') return;
    const toTrash = group.items.filter((i) => !group.keeperIds.includes(i.id));
    this.updateGroup(groupId, (g) => ({ ...g, status: toTrash.length ? 'CONFIRMED' : 'TRASHED', confirmedAt: this.now() }));
    if (!toTrash.length) return void this.persist(false);

    const { trashMode, autoTrashScreenshots } = this.state.settings;
    const auto = trashMode === 'AUTO' ? toTrash.filter((i) => i.category !== 'SCREENSHOT' || autoTrashScreenshots) : [];
    const manual = toTrash.filter((i) => !auto.includes(i));
    this.set({
      readyForTrash: [...this.state.readyForTrash, ...manual.map((i) => i.id)],
      autoQueue: [...this.state.autoQueue, ...auto.map((i) => i.id)],
    });
    void this.persist(false);
    if (auto.length) void this.drainAutoQueue();
  }

  /** CONFIRM mode (and screenshots in AUTO): the explicit click that sends ready items to Trash. */
  /** Safe test mode refuses every trash and restore action. */
  private blockedBySafeTest(): boolean {
    if (!this.state.settings.safeTestMode) return false;
    this.set({ safeTestBlocked: true });
    return true;
  }

  async moveReadyToTrash() {
    if (!this.startupResolved || this.state.trashInFlight || this.state.phase === 'PAUSED') return;
    if (this.blockedBySafeTest()) return;
    const ids = [...this.state.readyForTrash];
    if (!ids.length) return;
    await this.trashIds(ids, 'CONFIRM', (done) =>
      this.set({ readyForTrash: this.state.readyForTrash.filter((id) => !done.includes(id)) }),
    );
  }

  private async drainAutoQueue() {
    if (!this.canWork || this.state.trashInFlight || !this.state.autoQueue.length) return;
    if (this.blockedBySafeTest()) return;
    await this.trashIds([...this.state.autoQueue], 'AUTO', (done) =>
      this.set({ autoQueue: this.state.autoQueue.filter((id) => !done.includes(id)) }),
    );
  }

  private itemIndex() {
    const map = new Map<string, { group: ReviewGroup; item: ReviewItem }>();
    for (const group of this.state.groups) for (const item of group.items) map.set(item.id, { group, item });
    return map;
  }

  private async trashIds(ids: string[], mode: 'CONFIRM' | 'AUTO', removeFromQueue: (done: string[]) => void) {
    const profile = THROTTLE_PROFILES[this.state.settings.throttle];
    this.set({ trashInFlight: true });
    try {
      for (let i = 0; i < ids.length; i += profile.trashBatchSize) {
        if (!this.canWork || this.state.settings.safeTestMode) return;
        const index = this.itemIndex();
        const batch = ids.slice(i, i + profile.trashBatchSize).filter((id) => index.has(id));
        if (!batch.length) continue;
        let result;
        try {
          result = await this.deps.adapter.send({
            type: 'STAGE_OR_TRASH_ITEMS',
            action: 'TRASH',
            items: batch.map((id) => ({ id, bucketKey: index.get(id)!.item.bucketKey })),
            expectedAccountKey: this.sessionAccountKey,
            pacing: profile.pacing,
          });
        } catch (err) {
          this.haltOn(err);
          return;
        }
        const trashed = result.succeededIds;
        if (trashed.length) {
          await appendTrashBatch(this.deps.store, {
            batchId: `b${this.now().toString(36)}${i}`,
            createdAt: this.now(),
            accountKey: this.sessionAccountKey,
            trashMode: mode,
            items: trashed.map((id) => {
              const { group, item } = index.get(id)!;
              return { id, category: item.category, reason: reasonFor(group, item), groupId: group.id, thumbUrl: item.thumbUrl };
            }),
            failedIds: [],
            restoredIds: [],
            restoredAt: null,
          });
          removeFromQueue(trashed);
          this.markTrashed(trashed);
          this.set({ stats: { ...this.state.stats, trashed: this.state.stats.trashed + trashed.length } });
          await this.afterLogChange();
          await this.persist(false);
        }
        if (result.failedIds.length || result.error) {
          this.halt(result.error?.code ?? 'VERIFY_FAILED');
          return;
        }
      }
    } finally {
      this.set({ trashInFlight: false });
    }
  }

  private markTrashed(ids: string[]) {
    this.set({
      groups: this.state.groups.map((g) => {
        if (g.status !== 'CONFIRMED') return g;
        const pending = g.items.filter((i) => !g.keeperIds.includes(i.id) && !ids.includes(i.id) && this.isQueued(i.id));
        return pending.length ? g : { ...g, status: 'TRASHED' };
      }),
    });
  }

  private isQueued(id: string) {
    return this.state.readyForTrash.includes(id) || this.state.autoQueue.includes(id);
  }

  // ----- Trash Log ---------------------------------------------------------------

  async undoBatch(batchId: string) {
    const batch = this.state.trashLog.find((b) => b.batchId === batchId);
    if (!batch || this.state.restoringBatchId || this.state.trashInFlight) return;
    if (this.blockedBySafeTest()) return;
    const ids = undoableIds(batch, this.now());
    if (!ids.length) return;
    const profile = THROTTLE_PROFILES[this.state.settings.throttle];
    this.set({ restoringBatchId: batchId });
    try {
      for (let i = 0; i < ids.length; i += profile.trashBatchSize) {
        const chunk = ids.slice(i, i + profile.trashBatchSize);
        let result;
        try {
          result = await this.deps.adapter.send({
            type: 'RESTORE_TRASH_ITEMS',
            ids: chunk,
            expectedAccountKey: batch.accountKey,
            pacing: profile.pacing,
          });
        } catch (err) {
          this.haltOn(err);
          return;
        }
        if (result.restoredIds.length) {
          await markRestored(this.deps.store, batchId, result.restoredIds, this.now());
          await this.afterLogChange();
        }
        if (result.failedIds.length || result.error) {
          this.halt(result.error?.code ?? 'VERIFY_FAILED');
          return;
        }
      }
    } finally {
      this.set({ restoringBatchId: null });
    }
  }

  exportLog(format: 'JSON' | 'CSV'): { filename: string; mimeType: string; text: string } {
    const d = new Date(this.now());
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return format === 'JSON'
      ? { filename: `photopulse_trash_log_${stamp}.json`, mimeType: 'application/json', text: trashLogToJson(this.state.trashLog) }
      : { filename: `photopulse_trash_log_${stamp}.csv`, mimeType: 'text/csv', text: trashLogToCsv(this.state.trashLog) };
  }

  async clearLogAll() {
    await clearAllEntries(this.deps.store);
    await this.afterLogChange();
  }

  /** Applies retention and keeps reminder alarms in step after any Trash Log change. */
  private async afterLogChange() {
    const kept = await applyRetention(this.deps.store, this.state.settings, this.now());
    this.set({ trashLog: kept });
    await this.reminders.sync(kept, this.state.settings, this.now()).catch(() => undefined);
  }

  // ----- selector diagnostic (read only) ----------------------------------------------

  async runDiagnostic() {
    if (this.state.diagnostic.running) return;
    this.set({ diagnostic: { ...this.state.diagnostic, running: true, error: null } });
    try {
      const report = await this.deps.adapter.send({ type: 'RUN_SELECTOR_DIAGNOSTIC' });
      this.set({ diagnostic: { running: false, report, error: null } });
    } catch (err) {
      const code = err instanceof AdapterCallError ? err.error.code : 'UNKNOWN';
      this.set({ diagnostic: { running: false, report: null, error: code } });
    }
  }

  // ----- collages -------------------------------------------------------------------------

  collageGroups() {
    return collageEligibleGroups(this.state.groups);
  }

  /**
   * Images for a collage, best photo first (keepers, then by keeper score). Uses the
   * adapter for larger thumbnails when the tile is still on the page, otherwise the
   * stored thumbnail URL through the extension's host permission.
   */
  async collageSources(groupId: string): Promise<CollageSource[]> {
    const group = this.state.groups.find((g) => g.id === groupId);
    if (!group) return [];
    const max = Math.max(...Object.values(LAYOUT_SPECS).map((s) => s.maxImages));
    const ranked = rankItems(group, this.state.settings.weights);
    const ordered = [...ranked.filter((i) => group.keeperIds.includes(i.id)), ...ranked.filter((i) => !group.keeperIds.includes(i.id))].slice(0, max);
    let media: { id: string; base64: string | null; mimeType: string | null; url: string | null }[] = [];
    try {
      media = (await this.deps.adapter.send({ type: 'FETCH_ITEM_MEDIA', ids: ordered.map((i) => i.id), maxEdge: COLLAGE_THUMB_EDGE })).media;
    } catch {
      media = [];
    }
    const sources: CollageSource[] = [];
    for (const item of ordered) {
      const m = media.find((x) => x.id === item.id);
      try {
        const image = m?.base64
          ? base64ToBlob(m.base64, m.mimeType ?? 'image/jpeg')
          : await this.deps.fetchImage(m?.url ?? item.thumbUrl ?? '');
        sources.push({ id: item.id, image, faceBoxes: item.metrics?.faceBoxes ?? [] });
      } catch {
        // Skip photos whose image could not be loaded.
      }
    }
    return sources;
  }

  // ----- settings ------------------------------------------------------------------

  async updateSettings(patch: Partial<Settings>) {
    const prev = this.state.settings;
    const settings = { ...prev, ...patch };
    let groups = this.state.groups;
    if (patch.reviewMode && patch.reviewMode !== prev.reviewMode) {
      groups = groups.map((g) => (g.status === 'OPEN' && !g.touched ? { ...g, keeperIds: initialKeepers(g, settings.reviewMode) } : g));
    }
    if (patch.sensitivity && patch.sensitivity !== prev.sensitivity) {
      const profile = SENSITIVITY_PROFILES[settings.sensitivity];
      groups = groups.map((g) =>
        g.status === 'OPEN' ? { ...g, items: g.items.map((i) => ({ ...i, flags: qualityFlags(i.metrics, profile) })) } : g,
      );
    }
    if (patch.throttle && this.scoring) this.scoring.resize(THROTTLE_PROFILES[settings.throttle].workerConcurrency);
    // Turning AUTO on never touches items confirmed earlier: they stay in readyForTrash.
    this.set({ settings, groups, safeTestBlocked: patch.safeTestMode === false ? false : this.state.safeTestBlocked });
    await saveSettings(this.deps.store, settings);
    const retentionChanged = 'retentionMode' in patch || 'manualRetentionDays' in patch;
    const remindersChanged = 'remindersEnabled' in patch || 'reminderLeadDays' in patch;
    if (retentionChanged || remindersChanged) await this.afterLogChange();
    // Leaving safe test mode lets confirmed AUTO items continue.
    if (patch.safeTestMode === false) void this.drainAutoQueue();
  }

  // ----- persistence -------------------------------------------------------------

  private async persist(done: boolean) {
    if (!this.startupResolved) return;
    const s = this.state;
    const session: SavedSession = {
      version: 1,
      accountKey: this.sessionAccountKey,
      cursor: this.cursor,
      groups: s.groups,
      // Pending AUTO items go back to the ready list, so nothing is trashed after a reload without a click.
      readyForTrash: [...s.readyForTrash, ...s.autoQueue],
      stats: s.stats,
      done: done || s.phase === 'DONE',
      updatedAt: this.now(),
    };
    await saveSession(this.deps.store, session);
  }

  dispose() {
    this.runToken++;
    this.scoring?.dispose();
  }
}

function reasonFor(group: ReviewGroup, item: ReviewItem): string {
  if (group.kind === 'SIMILAR') return 'similar';
  return item.flags.length ? item.flags.join('+').toLowerCase() : 'low_quality';
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

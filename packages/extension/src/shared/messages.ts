// Message protocol between extension pages (dashboard) and the content script that
// hosts googlePhotosAdapter.ts. chrome.runtime messaging is JSON only, so every
// payload here is plain serializable data.
import type {
  AccountIdentity,
  AdapterError,
  Bucket,
  Pacing,
  PhotoItem,
  PhotosView,
  ScanCursor,
} from './types';

export interface ScanNextBucketsRequest {
  type: 'SCAN_NEXT_BUCKETS';
  /** How many date buckets to read ahead (set by the throttle mode). */
  lookahead: number;
  /** Continue after this bucket. Null means start at the current view. */
  from: ScanCursor | null;
  expectedAccountKey: string | null;
  pacing: Pacing;
}
export interface ScanNextBucketsResult {
  items: PhotoItem[];
  buckets: Bucket[];
  cursor: ScanCursor | null;
  /** True when the end of the library was reached. */
  done: boolean;
}

export interface FetchItemMediaRequest {
  type: 'FETCH_ITEM_MEDIA';
  ids: string[];
  /** Longest edge in pixels requested from the thumbnail host. */
  maxEdge: number;
}
export interface FetchedMedia {
  id: string;
  /** Sized thumbnail URL on Google's image host. */
  url: string | null;
  /** Base64 image bytes when the content script could read them, otherwise null. */
  base64: string | null;
  mimeType: string | null;
  error?: AdapterError;
}
export interface FetchItemMediaResult {
  media: FetchedMedia[];
}

export interface StageOrTrashItemsRequest {
  type: 'STAGE_OR_TRASH_ITEMS';
  /** STAGE selects the items so the user can see them. TRASH moves them to Google Photos Trash. */
  action: 'STAGE' | 'TRASH';
  items: { id: string; bucketKey: string }[];
  expectedAccountKey: string | null;
  pacing: Pacing;
}
export interface StageOrTrashItemsResult {
  action: 'STAGE' | 'TRASH';
  succeededIds: string[];
  failedIds: string[];
  error?: AdapterError;
}

export interface RestoreTrashItemsRequest {
  type: 'RESTORE_TRASH_ITEMS';
  ids: string[];
  expectedAccountKey: string | null;
  pacing: Pacing;
}
export interface RestoreTrashItemsResult {
  restoredIds: string[];
  failedIds: string[];
  error?: AdapterError;
}

/** Control message: ask the adapter to emit a fresh ADAPTER_STATUS_EVENT and return it. */
export interface RequestAdapterStatus {
  type: 'REQUEST_ADAPTER_STATUS';
}
/** Control message: stop any adapter work in progress at the next safe point. */
export interface CancelAdapterWork {
  type: 'CANCEL_ADAPTER_WORK';
}

/** Pushed by the content script whenever adapter state changes. */
export interface AdapterStatusEvent {
  type: 'ADAPTER_STATUS_EVENT';
  state: 'IDLE' | 'BUSY' | 'ERROR';
  view: PhotosView;
  account: AccountIdentity;
  locale: string;
  localeSupported: boolean;
  error?: AdapterError;
  at: number;
}

export type AdapterRequest =
  | ScanNextBucketsRequest
  | FetchItemMediaRequest
  | StageOrTrashItemsRequest
  | RestoreTrashItemsRequest
  | RequestAdapterStatus
  | CancelAdapterWork;

export interface AdapterResultMap {
  SCAN_NEXT_BUCKETS: ScanNextBucketsResult;
  FETCH_ITEM_MEDIA: FetchItemMediaResult;
  STAGE_OR_TRASH_ITEMS: StageOrTrashItemsResult;
  RESTORE_TRASH_ITEMS: RestoreTrashItemsResult;
  REQUEST_ADAPTER_STATUS: AdapterStatusEvent;
  CANCEL_ADAPTER_WORK: { cancelled: true };
}

export type AdapterResponse<T> = { ok: true; data: T } | { ok: false; error: AdapterError };

export const PHOTOPULSE_MESSAGE_TAG = 'photopulse/v1';
export interface TaggedRequest {
  tag: typeof PHOTOPULSE_MESSAGE_TAG;
  request: AdapterRequest;
}

export function isAdapterStatusEvent(msg: unknown): msg is AdapterStatusEvent {
  return typeof msg === 'object' && msg !== null && (msg as { type?: string }).type === 'ADAPTER_STATUS_EVENT';
}

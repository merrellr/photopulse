// Plain data types shared by the adapter, the engine, the worker and the UI.
// Nothing here may reference DOM types: the adapter boundary is plain data only.

export type AdapterMediaKind = 'PHOTO' | 'VIDEO';
export type ReviewCategory = 'PHOTO' | 'SCREENSHOT' | 'VIDEO';

/** One tile in the Google Photos grid, as read by the adapter. */
export interface PhotoItem {
  id: string;
  bucketKey: string;
  bucketLabel: string;
  kind: AdapterMediaKind;
  thumbUrl: string | null;
  /** Raw accessible label of the tile, used only as a classification hint. */
  label: string;
}

/** A date section of the Google Photos grid. Lookahead is counted in buckets. */
export interface Bucket {
  key: string;
  label: string;
  itemIds: string[];
}

export interface ScanCursor {
  bucketKey: string;
}

export type AccountStatus = 'VERIFIED' | 'UNVERIFIED';

export interface AccountIdentity {
  status: AccountStatus;
  /** Truncated SHA 256 of the signed in email. The raw email is never stored. */
  accountKey: string | null;
}

export type PhotosView = 'LIBRARY' | 'TRASH' | 'OTHER';

export type AdapterErrorCode =
  | 'NO_PHOTOS_TAB'
  | 'NOT_ON_GOOGLE_PHOTOS'
  | 'WRONG_VIEW'
  | 'UNSUPPORTED_LOCALE'
  | 'ACCOUNT_UNVERIFIED'
  | 'ACCOUNT_MISMATCH'
  | 'SELECTION_NOT_EMPTY'
  | 'ELEMENT_NOT_FOUND'
  | 'UNSAFE_CONTROL'
  | 'CURSOR_NOT_FOUND'
  | 'VERIFY_FAILED'
  | 'FETCH_FAILED'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'BUSY'
  | 'UNKNOWN';

export interface AdapterError {
  code: AdapterErrorCode;
  /** Developer detail for logs. Never shown to users directly. */
  detail?: string;
}

/** Pacing values come from config/throttle.ts and are passed in by the engine. */
export interface Pacing {
  actionDelayMs: [number, number];
  scrollDelayMs: [number, number];
  maxScrollSteps: number;
}

export interface ItemMetrics {
  /** Variance of the Laplacian on a downscaled grayscale image. Higher is sharper. */
  sharpness: number;
  faceCount: number;
  /** 0 is closed, 1 is open. Null when no face was found. */
  eyesOpen: number | null;
  /** 64 bit difference hash as 16 hex chars. */
  dHash: string;
  width: number;
  height: number;
  /** Normalized face boxes (0 to 1), used later for face safe collage crops. */
  faceBoxes: { x: number; y: number; w: number; h: number }[];
  /** False when face scoring was unavailable (model failed to load). */
  faceModelUsed: boolean;
}

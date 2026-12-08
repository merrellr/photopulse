export type CollageLayout = 'BURST_GRID' | 'HERO_SPOTLIGHT' | 'MOMENT_STRIP' | 'STORY_MOSAIC';
export type CollageFormat = 'PNG' | 'JPEG';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Normalized (0 to 1) face box from MediaPipe, relative to the source image. */
export type FaceBox = Rect;

export interface CollageOptions {
  layout: CollageLayout;
  border: boolean;
  showDate: boolean;
  /** Already formatted and free of dashes. */
  dateText: string;
  format: CollageFormat;
}

export interface CollageSource {
  id: string;
  image: Blob;
  faceBoxes: FaceBox[];
}

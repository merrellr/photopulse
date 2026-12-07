// Sensitivity presets and adaptive tuning limits.
// STRICT groups only near identical shots and flags only clearly bad ones.
// RELAXED groups looser matches and flags more marginal shots.
export type SensitivityPreset = 'STRICT' | 'BALANCED' | 'RELAXED';
export const DEFAULT_SENSITIVITY: SensitivityPreset = 'BALANCED';

export interface SensitivityProfile {
  /** Max Hamming distance between 64 bit dHashes to count as similar. */
  similarMaxHamming: number;
  /** Laplacian variance below which a photo counts as blurry. */
  blurThreshold: number;
  /** Eye openness below which a face counts as eyes closed. */
  eyesClosedThreshold: number;
}

export const SENSITIVITY_PROFILES: Record<SensitivityPreset, SensitivityProfile> = {
  STRICT: { similarMaxHamming: 6, blurThreshold: 40, eyesClosedThreshold: 0.2 },
  BALANCED: { similarMaxHamming: 10, blurThreshold: 80, eyesClosedThreshold: 0.3 },
  RELAXED: { similarMaxHamming: 14, blurThreshold: 130, eyesClosedThreshold: 0.4 },
};

export interface KeeperWeights {
  sharpness: number;
  eyesOpen: number;
  faces: number;
  resolution: number;
}

export const DEFAULT_WEIGHTS: KeeperWeights = { sharpness: 0.45, eyesOpen: 0.3, faces: 0.1, resolution: 0.15 };

/** Quiet nudging: small, bounded steps so weights never drift far from defaults. */
export const TUNING = {
  learningRate: 0.04,
  minWeight: 0.05,
  maxDriftFromDefault: 0.25,
};

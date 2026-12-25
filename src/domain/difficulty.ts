import type { RatingTier } from '../types';

/**
 * AtCoder Problems standard display difficulty clipping formula.
 * Raw difficulties below 400 (including negative values) are smoothly mapped into [0, 400).
 * Reference: kenkoooo/AtCoderProblems (clipDifficulty).
 */
export function clipDifficulty(rawDifficulty: number | null): number | null {
  if (rawDifficulty === null || !Number.isFinite(rawDifficulty)) {
    return null;
  }
  if (rawDifficulty >= 400) {
    return Math.round(rawDifficulty);
  }
  return Math.round(400 / Math.exp((400 - rawDifficulty) / 400));
}

export interface DifficultyBand {
  id: string;
  label: string;
  min: number;
  max: number | null; // exclusive upper bound, null = open ended
}

export const DIFFICULTY_BANDS: readonly DifficultyBand[] = [
  { id: '0-399', label: '0–399（灰）', min: 0, max: 400 },
  { id: '400-799', label: '400–799（茶）', min: 400, max: 800 },
  { id: '800-1199', label: '800–1199（緑）', min: 800, max: 1200 },
  { id: '1200-1599', label: '1200–1599（水）', min: 1200, max: 1600 },
  { id: '1600-1999', label: '1600–1999（青）', min: 1600, max: 2000 },
  { id: '2000+', label: '2000+（黄以上）', min: 2000, max: null },
] as const;

export function getDifficultyBand(displayDifficulty: number | null): DifficultyBand | null {
  if (displayDifficulty === null || !Number.isFinite(displayDifficulty)) {
    return null;
  }
  const normalized = Math.max(0, displayDifficulty);
  for (const band of DIFFICULTY_BANDS) {
    if (band.max === null || normalized < band.max) {
      return band;
    }
  }
  return DIFFICULTY_BANDS[DIFFICULTY_BANDS.length - 1] ?? null;
}

export const RATING_TIERS: readonly RatingTier[] = [
  {
    id: 'gray',
    labelJa: '灰',
    minRating: 0,
    maxRating: 399,
    nextTierLabelJa: '茶',
    nextTierMinRating: 400,
  },
  {
    id: 'brown',
    labelJa: '茶',
    minRating: 400,
    maxRating: 799,
    nextTierLabelJa: '緑',
    nextTierMinRating: 800,
  },
  {
    id: 'green',
    labelJa: '緑',
    minRating: 800,
    maxRating: 1199,
    nextTierLabelJa: '水',
    nextTierMinRating: 1200,
  },
  {
    id: 'cyan',
    labelJa: '水',
    minRating: 1200,
    maxRating: 1599,
    nextTierLabelJa: '青',
    nextTierMinRating: 1600,
  },
  {
    id: 'blue',
    labelJa: '青',
    minRating: 1600,
    maxRating: 1999,
    nextTierLabelJa: '黄',
    nextTierMinRating: 2000,
  },
  {
    id: 'yellow',
    labelJa: '黄',
    minRating: 2000,
    maxRating: 2399,
    nextTierLabelJa: '橙',
    nextTierMinRating: 2400,
  },
  {
    id: 'orange',
    labelJa: '橙',
    minRating: 2400,
    maxRating: 2799,
    nextTierLabelJa: '赤',
    nextTierMinRating: 2800,
  },
  {
    id: 'red',
    labelJa: '赤',
    minRating: 2800,
    maxRating: null,
    nextTierLabelJa: null,
    nextTierMinRating: null,
  },
] as const;

export function getRatingTier(rating: number | null): RatingTier {
  if (rating === null || !Number.isFinite(rating) || rating < 0) {
    return {
      id: 'unrated',
      labelJa: '未設定',
      minRating: 0,
      maxRating: null,
      nextTierLabelJa: '茶',
      nextTierMinRating: 400,
    };
  }
  for (const tier of RATING_TIERS) {
    if (tier.maxRating === null || rating <= tier.maxRating) {
      return tier;
    }
  }
  return RATING_TIERS[RATING_TIERS.length - 1]!;
}

export function getPointsToNextColor(rating: number | null): number | null {
  if (rating === null || !Number.isFinite(rating) || rating < 0) {
    return null;
  }
  const tier = getRatingTier(rating);
  if (tier.nextTierMinRating === null) {
    return null;
  }
  return Math.max(0, tier.nextTierMinRating - Math.floor(rating));
}

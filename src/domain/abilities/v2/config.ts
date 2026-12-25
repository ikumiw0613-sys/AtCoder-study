import type { AbilityAxisId, TargetRatingValue } from './types';

export interface TimeDecayConfig {
  /** Exponential half-life in days (continuous decay, no hard date cliffs) */
  halfLifeDays: number;
  /** Minimum asymptotic weight for very old achievements (prevents erasing lifetime mastery) */
  floorWeight: number;
}

/**
 * Provisional v2 engine hyperparameters (centralized and separated from calculation formulas).
 * All values are transparent verification hypotheses—NOT fitted to any single user.
 */
export const V2_CONFIG = {
  timeDecay: {
    knowledge: { halfLifeDays: 240, floorWeight: 0.45 },
    insight: { halfLifeDays: 90, floorWeight: 0.2 },
    application: { halfLifeDays: 120, floorWeight: 0.25 },
    implementation: { halfLifeDays: 60, floorWeight: 0.15 },
    reproducibility: { halfLifeDays: 120, floorWeight: 0.25 },
  } satisfies Record<AbilityAxisId, TimeDecayConfig>,

  staleAgeDaysForDowngrade: 180,
  recentWindowDays: 90,

  knowledge: {
    minProblems: 5,
    minEffectiveSample: 3.0,
    topSupportRatio: 0.45,
    topSupportMinWeight: 5.0,
    categoryLevelQuantile: 0.65,
    breadthDecayScale: 3.2,
    tagBonusScale: 18,
    maxTagBonusPts: 80,
  },

  insight: {
    minDirectObservations: 5,
    minEffectiveSample: 3.0,
    logisticScale: 220,
    priorWeight: 0.85,
    /** Soft non-solve weight for the immediate next unsubmitted problem in a participated contest */
    participatedNextUnsolvedWeight: 0.35,
    participatedNextMaxDiffJump: 450,
    manualAttemptWeightMultiplier: 1.15,
  },

  application: {
    minProblems: 5,
    minProgressedCategories: 2,
    minEffectiveSample: 3.0,
    topSupportRatio: 0.4,
    topSupportMinWeight: 4.5,
    levelQuantile: 0.7,
    multiTechWeightBoost: 1.35,
    maxMultiTechBonusPts: 120,
    multiTechBonusScale: 4.0,
  },

  implementation: {
    minAttemptedProblems: 5,
    minEffectiveSample: 3.0,
    logisticScale: 240,
    priorWeight: 0.9,
    /** Error decay per WA/RE before first AC (e.g., 1 WA -> exp(-0.55) ≈ 0.58) */
    waReDecayRate: 0.55,
    /** Lower error decay per TLE/MLE (often complexity/algorithm choice rather than coding bug) */
    tleMleDecayRate: 0.18,
  },

  reproducibility: {
    spacingGapDays: 7,
    minReviewAttempts: 3,
    minReproducedTags: 3,
    minEffectiveSample: 2.5,
    logisticScale: 220,
    priorWeight: 0.75,
    maxSameProblemReAcBonusPts: 40,
  },
} as const;

/**
 * Elementary / scaffolding tags that frequently co-occur as routine building blocks
 * rather than independent combined algorithmic paradigms.
 */
export const ELEMENTARY_SCAFFOLD_TAGS: ReadonlySet<string> = new Set([
  'basic_implementation',
  'arithmetic',
  'casework',
  'simulation',
  'linear_search',
  'string_basic',
  'modular',
  'sorting',
  'queue',
  'stack',
  'deque',
  'recursion',
  'grid_scan',
  'deduplication',
  'precomputation',
  'canonicalization',
  'frequency',
  'set_map',
  'complete_search',
]);

/**
 * Canonical sorted pairs of tags that represent standard constituent components
 * or parent-child hierarchies of a SINGLE technique (NOT independent combinations).
 * Grounded in observed `public/data/problems.json` (mainTagIds, auxTagIds) pairs.
 */
export const STANDARD_CONSTITUENT_PAIRS: ReadonlySet<string> = new Set([
  'bfs|connected_components',
  'bfs|shortest_path',
  'bfs|zero_one_bfs',
  'binary_search|compression',
  'bit_dp|dp',
  'bitmask_search|complete_search',
  'combinatorics|modular',
  'connected_components|dfs',
  'connected_components|scc',
  'connected_components|union_find',
  'dfs|scc',
  'dfs|topological_sort',
  'dfs|tree_diameter',
  'dijkstra|heap',
  'dijkstra|shortest_path',
  'divisors|primes',
  'dp|knapsack',
  'dp|memoization',
  'dp|tree_dp',
  'fenwick|segment_tree',
  'floyd_warshall|shortest_path',
  'gcd|primes',
  'imos|prefix_sum',
  'lazy_segment_tree|segment_tree',
  'mst|union_find',
  'scc|topological_sort',
  'scc|two_sat',
  'shortest_path|zero_one_bfs',
]);

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export const TARGET_RATING_LABELS: Record<TargetRatingValue, string> = {
  400: '茶色（400）目標',
  800: '緑色（800）目標',
  1200: '水色（1200）目標',
  1600: '青色（1600）目標',
  2000: '黄色（2000）目標',
  2400: '橙色（2400）目標',
  2800: '赤色（2800）目標',
};

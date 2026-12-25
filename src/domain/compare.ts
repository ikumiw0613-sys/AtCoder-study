import type { PersonalAnalysisResult, PerformanceBucket } from './analyze';
import { getRatingTier } from './difficulty';

/**
 * Hypothesis-driven thresholds and weights for weakness prioritization.
 * Centralized here so they can be easily reviewed and tuned as real validation data grows.
 */
export const COMPARISON_RULES = {
  /** Minimum attempted problems in a category before ranking it as a weakness */
  minUserAttempts: 5,
  /** Minimum benchmark users/problems for high reliability */
  minBenchmarkUsersForHigh: 10,
  minBenchmarkProblemsForHigh: 10,
  /** Weight given to topic appearance frequency when prioritizing gaps */
  frequencyWeightBase: 0.5,
  /** Recent window (90 days) for recency bonus/context */
  recentWindowSeconds: 90 * 24 * 3600,
  /** Penalty factor per average non-AC submission before AC in personal fallback */
  nonAcFrictionWeight: 0.04,
} as const;

export interface BenchmarkBucketStat {
  id: string;
  userCount: number;
  uniqueProblemCount: number;
  pairCount: number;
  contestAcRate: number;
  macroContestAcRate: number;
  appearanceRate: number;
  upsolveRateAfterMiss: number | null;
}

export interface BenchmarkCohort {
  id: string;
  labelJa: string;
  fromTier: string;
  toTier: string;
  targetRating: number;
  problemIndices: string[];
  priorContestsPerUser: number;
  sampleUsers: number;
  uniqueContests: number;
  uniqueProblems: number;
  totalUserProblemPairs: number;
  byDifficultyBand: BenchmarkBucketStat[];
  byCategory: BenchmarkBucketStat[];
  byTag: BenchmarkBucketStat[];
}

export interface BenchmarksPayload {
  meta: {
    schemaVersion: number;
    generatedAt: string;
    status: 'available' | 'unavailable';
    reason: string | null;
    isSynthetic: boolean;
  };
  cohorts: BenchmarkCohort[];
}

export type ComparisonMode = 'benchmark_comparison' | 'personal_fallback';
export type ReliabilityLevel = 'high' | 'medium' | 'low';

export interface CategoryGapItem {
  categoryId: string;
  labelJa: string;
  userSolveRate: number | null;
  userContestSolveRate: number | null;
  userAttemptedCount: number;
  userUnsolvedCount: number;
  userAvgNonAcBeforeAc: number | null;
  /** Target benchmark rate (null in personal_fallback mode) */
  targetRate: number | null;
  /** Baseline rate used to compute gap (targetRate in benchmark mode, or user scope mean in fallback) */
  baselineRate: number | null;
  /** userRate - baselineRate (negative means behind baseline) */
  rateGap: number | null;
  /** Estimated topic frequency (0..1) */
  appearanceRate: number;
  /** Priority score (higher = higher priority to reinforce; null when sample insufficient) */
  priorityScore: number | null;
  reliability: ReliabilityLevel;
  isSufficient: boolean;
  reason: string;
}

export interface ComparisonResult {
  mode: ComparisonMode;
  targetLabel: string;
  cohort: BenchmarkCohort | null;
  unavailableReason: string | null;
  scopeLabel: string;
  hasSufficientData: boolean;
  /** Ranked categories with sufficient samples (highest priority first) */
  priorityCategories: CategoryGapItem[];
  /** Categories with insufficient samples (shown separately, never forced into ranking) */
  insufficientCategories: CategoryGapItem[];
  /** Difficulty-band comparison (only populated when cohort exists) */
  difficultyComparisons: Array<{
    bandId: string;
    label: string;
    userSolveRate: number | null;
    userContestSolveRate: number | null;
    userAttemptedCount: number;
    targetContestAcRate: number | null;
    rateGap: number | null;
    benchmarkPairCount: number;
  }>;
}

function assessReliability(
  userAttempts: number,
  benchmarkStat: BenchmarkBucketStat | null,
): ReliabilityLevel {
  if (userAttempts < COMPARISON_RULES.minUserAttempts) return 'low';
  if (!benchmarkStat) {
    return userAttempts >= 12 ? 'medium' : 'low';
  }
  if (
    userAttempts >= 10 &&
    benchmarkStat.userCount >= COMPARISON_RULES.minBenchmarkUsersForHigh &&
    benchmarkStat.uniqueProblemCount >= COMPARISON_RULES.minBenchmarkProblemsForHigh
  ) {
    return 'high';
  }
  return 'medium';
}

function selectMatchingCohort(
  benchmarks: BenchmarksPayload | null,
  effectiveRating: number | null,
): BenchmarkCohort | null {
  if (!benchmarks || benchmarks.meta.status !== 'available' || benchmarks.cohorts.length === 0) {
    return null;
  }
  const tier = getRatingTier(effectiveRating);
  const exact = benchmarks.cohorts.find((c) => c.fromTier === tier.id);
  if (exact) return exact;
  // Default to green->cyan cohort for unrated / brown users aiming upward if available
  return benchmarks.cohorts[0] ?? null;
}

function computeCatalogAppearanceMap(buckets: PerformanceBucket[]): Map<string, number> {
  const total = buckets.reduce((acc, b) => acc + b.catalogCount, 0);
  const map = new Map<string, number>();
  for (const b of buckets) {
    map.set(b.id, total > 0 ? b.catalogCount / total : 0);
  }
  return map;
}

export function compareWithTarget(
  analysis: PersonalAnalysisResult,
  benchmarks: BenchmarksPayload | null,
  nowEpochSecond: number = Math.floor(Date.now() / 1000),
): ComparisonResult {
  const cohort = selectMatchingCohort(benchmarks, analysis.effectiveRating);
  const sourceBuckets = analysis.comparableScope
    ? analysis.byCategoryScoped
    : analysis.byCategoryAll;
  const scopeLabel = analysis.comparableScope?.label ?? '全難易度';
  const catalogFreq = computeCatalogAppearanceMap(sourceBuckets);

  if (cohort) {
    const benchCatMap = new Map(cohort.byCategory.map((c) => [c.id, c]));
    const benchBandMap = new Map(cohort.byDifficultyBand.map((b) => [b.id, b]));

    const items: CategoryGapItem[] = sourceBuckets.map((bucket) => {
      const bench = benchCatMap.get(bucket.id) ?? null;
      const isSufficient =
        bucket.attemptedCount >= COMPARISON_RULES.minUserAttempts && bench !== null;
      // Prefer user's contest solve rate when enough contest attempts exist; otherwise overall solve rate in scope
      const userRate =
        bucket.contestAttemptedCount >= COMPARISON_RULES.minUserAttempts
          ? bucket.contestSolveRate
          : bucket.solveRate;
      const targetRate = bench ? bench.macroContestAcRate : null;
      const rateGap = userRate !== null && targetRate !== null ? userRate - targetRate : null;
      const appearanceRate = bench ? bench.appearanceRate : (catalogFreq.get(bucket.id) ?? 0);
      const reliability = assessReliability(bucket.attemptedCount, bench);

      let priorityScore: number | null = null;
      if (isSufficient && rateGap !== null) {
        // Positive deficit when behind target; weight by topic frequency so frequent gaps rank above rare ones
        const deficit = Math.max(0, -rateGap);
        const recencyBonus =
          bucket.latestAttemptEpochSecond !== null &&
          nowEpochSecond - bucket.latestAttemptEpochSecond <= COMPARISON_RULES.recentWindowSeconds
            ? 1.05
            : 1.0;
        priorityScore =
          deficit * (COMPARISON_RULES.frequencyWeightBase + appearanceRate) * recencyBonus;
      }

      const reason = !isSufficient
        ? `挑戦数が ${bucket.attemptedCount} 問のためサンプル不足（判定には ${COMPARISON_RULES.minUserAttempts} 問以上が必要）`
        : rateGap !== null && rateGap < 0
          ? `${scopeLabel}で本人 ${Math.round((userRate ?? 0) * 100)}% に対し目標群 ${Math.round((targetRate ?? 0) * 100)}%（差 ${Math.round(rateGap * 100)}pt、出題比率 ${Math.round(appearanceRate * 100)}%）`
          : `${scopeLabel}で目標群（${Math.round((targetRate ?? 0) * 100)}%）と同等以上（本人 ${Math.round((userRate ?? 0) * 100)}%）`;

      return {
        categoryId: bucket.id,
        labelJa: bucket.labelJa,
        userSolveRate: bucket.solveRate,
        userContestSolveRate: bucket.contestSolveRate,
        userAttemptedCount: bucket.attemptedCount,
        userUnsolvedCount: bucket.unsolvedCount,
        userAvgNonAcBeforeAc: bucket.avgNonAcBeforeAc,
        targetRate,
        baselineRate: targetRate,
        rateGap,
        appearanceRate,
        priorityScore,
        reliability,
        isSufficient,
        reason,
      };
    });

    const priorityCategories = items
      .filter((i) => i.isSufficient)
      .sort(
        (a, b) =>
          (b.priorityScore ?? -1) - (a.priorityScore ?? -1) ||
          a.categoryId.localeCompare(b.categoryId),
      );
    const insufficientCategories = items.filter((i) => !i.isSufficient);

    const difficultyComparisons = analysis.byDifficultyBand.map((band) => {
      const bench = benchBandMap.get(band.id);
      const userRate = band.contestAttemptedCount >= 3 ? band.contestSolveRate : band.solveRate;
      const targetContestAcRate = bench ? bench.macroContestAcRate : null;
      return {
        bandId: band.id,
        label: band.labelJa,
        userSolveRate: band.solveRate,
        userContestSolveRate: band.contestSolveRate,
        userAttemptedCount: band.attemptedCount,
        targetContestAcRate,
        rateGap:
          userRate !== null && targetContestAcRate !== null ? userRate - targetContestAcRate : null,
        benchmarkPairCount: bench?.pairCount ?? 0,
      };
    });

    return {
      mode: 'benchmark_comparison',
      targetLabel: cohort.labelJa,
      cohort,
      unavailableReason: null,
      scopeLabel,
      hasSufficientData: priorityCategories.length > 0,
      priorityCategories,
      insufficientCategories,
      difficultyComparisons,
    };
  }

  // Fallback mode: compare each category against the user's own comparable-difficulty mean solve rate
  const sufficientBuckets = sourceBuckets.filter(
    (b) => b.attemptedCount >= COMPARISON_RULES.minUserAttempts && b.solveRate !== null,
  );
  const totalAttemptedSufficient = sufficientBuckets.reduce((acc, b) => acc + b.attemptedCount, 0);
  const totalSolvedSufficient = sufficientBuckets.reduce((acc, b) => acc + b.solvedCount, 0);
  const personalBaselineRate =
    totalAttemptedSufficient > 0 ? totalSolvedSufficient / totalAttemptedSufficient : null;

  const items: CategoryGapItem[] = sourceBuckets.map((bucket) => {
    const isSufficient = bucket.attemptedCount >= COMPARISON_RULES.minUserAttempts;
    const appearanceRate = catalogFreq.get(bucket.id) ?? 0;
    const rateGap =
      isSufficient && bucket.solveRate !== null && personalBaselineRate !== null
        ? bucket.solveRate - personalBaselineRate
        : null;
    const reliability = assessReliability(bucket.attemptedCount, null);

    let priorityScore: number | null = null;
    if (isSufficient && bucket.solveRate !== null) {
      const deficitFromMean = rateGap !== null ? Math.max(0, -rateGap) : 0;
      const unsolvedRatio = bucket.unsolvedCount / bucket.attemptedCount;
      const nonAcPenalty = (bucket.avgNonAcBeforeAc ?? 0) * COMPARISON_RULES.nonAcFrictionWeight;
      priorityScore =
        (deficitFromMean + unsolvedRatio * 0.5 + nonAcPenalty) *
        (COMPARISON_RULES.frequencyWeightBase + appearanceRate);
    }

    const reason = !isSufficient
      ? `挑戦数が ${bucket.attemptedCount} 問のためサンプル不足（判定には ${COMPARISON_RULES.minUserAttempts} 問以上が必要）`
      : `${scopeLabel}の解決率 ${Math.round((bucket.solveRate ?? 0) * 100)}%（同難易度帯平均 ${Math.round((personalBaselineRate ?? 0) * 100)}% との差 ${Math.round((rateGap ?? 0) * 100)}pt、未AC ${bucket.unsolvedCount} 問）`;

    return {
      categoryId: bucket.id,
      labelJa: bucket.labelJa,
      userSolveRate: bucket.solveRate,
      userContestSolveRate: bucket.contestSolveRate,
      userAttemptedCount: bucket.attemptedCount,
      userUnsolvedCount: bucket.unsolvedCount,
      userAvgNonAcBeforeAc: bucket.avgNonAcBeforeAc,
      targetRate: null,
      baselineRate: personalBaselineRate,
      rateGap,
      appearanceRate,
      priorityScore,
      reliability,
      isSufficient,
      reason,
    };
  });

  const priorityCategories = items
    .filter((i) => i.isSufficient)
    .sort(
      (a, b) =>
        (b.priorityScore ?? -1) - (a.priorityScore ?? -1) ||
        a.categoryId.localeCompare(b.categoryId),
    );
  const insufficientCategories = items.filter((i) => !i.isSufficient);

  const tier = getRatingTier(analysis.effectiveRating);
  const nextLabel = tier.nextTierLabelJa
    ? `${tier.nextTierLabelJa}（${tier.nextTierMinRating}+）目標・本人成績フォールバック`
    : '本人成績フォールバック';

  return {
    mode: 'personal_fallback',
    targetLabel: nextLabel,
    cohort: null,
    unavailableReason:
      benchmarks?.meta.reason ??
      '目標レート帯の比較統計データが読み込まれていないため、本人の同一難易度帯成績に基づいて分析しています。',
    scopeLabel,
    hasSufficientData: priorityCategories.length > 0,
    priorityCategories,
    insufficientCategories,
    difficultyComparisons: [],
  };
}

import type { ClassificationStatus } from '../../types';
import type {
  TagInclusionMode,
  TargetBenchmarkConfig,
  TargetRatingValue,
} from './types';

/**
 * PROVISIONAL HYPOTHESIS CONFIGURATIONS (Verification MVP).
 *
 * IMPORTANT:
 * These values are provisional engineering hypotheses for verifying the 5-axis
 * evaluation model—NOT measured averages or proven prerequisites of real
 * AtCoder users who reached each color. Replace with empirically calibrated
 * cohort statistics once authorized datasets become available.
 */
export const BENCHMARK_CONFIG_VERSION = 'provisional-v1';

export const SCORE_MAX_CAP = 150;

export const CLASSIFICATION_WEIGHTS: Record<
  TagInclusionMode,
  Record<ClassificationStatus, number>
> = {
  verified_only: {
    editorial_verified: 1.0,
    editorial_auto: 0.0,
    statement_inferred: 0.0,
    statement_provisional: 0.0,
    third_party_provisional: 0.0,
    third_party_excluded: 0.0,
  },
  weighted_by_confidence: {
    editorial_verified: 1.0,
    editorial_auto: 0.7,
    statement_inferred: 0.7,
    statement_provisional: 0.4,
    third_party_provisional: 0.0,
    third_party_excluded: 0.0,
  },
};

export const TARGET_RATING_VALUES: readonly TargetRatingValue[] = [
  400, 800, 1200, 1600, 2000, 2400, 2800,
] as const;

export const TARGET_BENCHMARKS: Record<TargetRatingValue, TargetBenchmarkConfig> = {
  400: {
    targetRating: 400,
    labelJa: '茶色（400）目標',
    colorNameJa: '茶',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 0,
    difficultyCoreMin: 50,
    difficultyCoreMax: 450,
    difficultyUpperMin: 300,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 4,
      targetProblemsPerCategory: 3,
      targetWeightedTagBreadth: 8,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.6,
      targetManualSelfAcRate: 0.65,
      targetUpperContestAcCount: 3,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 2,
      targetUpperWeightedAc: 5,
      targetMultiTechAc: 2,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.6,
      targetAcceptableWaReAvg: 1.4,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 2,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.7,
      targetSpacedCategoryCount: 3,
    },
  },
  800: {
    targetRating: 800,
    labelJa: '緑色（800）目標',
    colorNameJa: '緑',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 150,
    difficultyCoreMin: 400,
    difficultyCoreMax: 850,
    difficultyUpperMin: 650,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 6,
      targetProblemsPerCategory: 3,
      targetWeightedTagBreadth: 14,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.65,
      targetManualSelfAcRate: 0.65,
      targetUpperContestAcCount: 5,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 4,
      targetUpperWeightedAc: 10,
      targetMultiTechAc: 4,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.65,
      targetAcceptableWaReAvg: 1.2,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.72,
      targetSpacedCategoryCount: 4,
    },
  },
  // Primary MVP focus tier: Green -> Cyan (1200)
  1200: {
    targetRating: 1200,
    labelJa: '水色（1200）目標',
    colorNameJa: '水',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 400,
    difficultyCoreMin: 800,
    difficultyCoreMax: 1250,
    difficultyUpperMin: 1000,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 7,
      targetProblemsPerCategory: 4,
      targetWeightedTagBreadth: 20,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.65,
      targetManualSelfAcRate: 0.65,
      targetUpperContestAcCount: 8,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 5,
      targetUpperWeightedAc: 16,
      targetMultiTechAc: 6,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.68,
      targetAcceptableWaReAvg: 1.0,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.75,
      targetSpacedCategoryCount: 5,
    },
  },
  1600: {
    targetRating: 1600,
    labelJa: '青色（1600）目標',
    colorNameJa: '青',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 800,
    difficultyCoreMin: 1200,
    difficultyCoreMax: 1650,
    difficultyUpperMin: 1400,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 8,
      targetProblemsPerCategory: 4,
      targetWeightedTagBreadth: 26,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.68,
      targetManualSelfAcRate: 0.68,
      targetUpperContestAcCount: 10,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 6,
      targetUpperWeightedAc: 22,
      targetMultiTechAc: 8,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.7,
      targetAcceptableWaReAvg: 0.9,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.78,
      targetSpacedCategoryCount: 6,
    },
  },
  2000: {
    targetRating: 2000,
    labelJa: '黄色（2000）目標',
    colorNameJa: '黄',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 1200,
    difficultyCoreMin: 1600,
    difficultyCoreMax: 2050,
    difficultyUpperMin: 1800,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 8,
      targetProblemsPerCategory: 5,
      targetWeightedTagBreadth: 30,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.7,
      targetManualSelfAcRate: 0.7,
      targetUpperContestAcCount: 12,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 7,
      targetUpperWeightedAc: 26,
      targetMultiTechAc: 10,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.72,
      targetAcceptableWaReAvg: 0.85,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.8,
      targetSpacedCategoryCount: 6,
    },
  },
  2400: {
    targetRating: 2400,
    labelJa: '橙色（2400）目標',
    colorNameJa: '橙',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 1600,
    difficultyCoreMin: 2000,
    difficultyCoreMax: 2450,
    difficultyUpperMin: 2200,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 9,
      targetProblemsPerCategory: 5,
      targetWeightedTagBreadth: 34,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.7,
      targetManualSelfAcRate: 0.7,
      targetUpperContestAcCount: 12,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 7,
      targetUpperWeightedAc: 28,
      targetMultiTechAc: 12,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.74,
      targetAcceptableWaReAvg: 0.8,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.8,
      targetSpacedCategoryCount: 7,
    },
  },
  2800: {
    targetRating: 2800,
    labelJa: '赤色（2800）目標',
    colorNameJa: '赤',
    isProvisional: true,
    configVersion: BENCHMARK_CONFIG_VERSION,
    difficultyFloor: 2000,
    difficultyCoreMin: 2400,
    difficultyCoreMax: 2900,
    difficultyUpperMin: 2600,
    knowledge: {
      minEligibleAc: 5,
      targetCategoryCount: 9,
      targetProblemsPerCategory: 5,
      targetWeightedTagBreadth: 36,
    },
    insight: {
      minObservations: 5,
      targetContestAcRate: 0.72,
      targetManualSelfAcRate: 0.72,
      targetUpperContestAcCount: 14,
    },
    application: {
      minEligibleAc: 5,
      targetAppliedCategories: 8,
      targetUpperWeightedAc: 30,
      targetMultiTechAc: 12,
    },
    implementation: {
      minAttemptedInRange: 5,
      targetFirstSubAcRate: 0.75,
      targetAcceptableWaReAvg: 0.75,
    },
    reproducibility: {
      minReviewAttempts: 3,
      minSpacedCategories: 3,
      spacingGapDays: 7,
      targetReviewSelfAcRate: 0.82,
      targetSpacedCategoryCount: 7,
    },
  },
};

export function resolveDefaultTargetRating(currentRating: number | null): TargetRatingValue {
  if (currentRating === null || !Number.isFinite(currentRating) || currentRating < 400) {
    return 400;
  }
  if (currentRating < 800) return 800;
  if (currentRating < 1200) return 1200;
  if (currentRating < 1600) return 1600;
  if (currentRating < 2000) return 2000;
  if (currentRating < 2400) return 2400;
  return 2800;
}

export function getTargetBenchmark(targetRating: TargetRatingValue): TargetBenchmarkConfig {
  return TARGET_BENCHMARKS[targetRating];
}

import { TARGET_RATING_LABELS } from './config';
import type {
  AbilityAxisId,
  AbilityComparison,
  AbilityComparisonResult,
  InternalAbilityEvaluationResult,
  TargetRatingValue,
} from './types';

/**
 * Stage 3: Pure, independent target comparison function.
 *
 * Compares precomputed target-independent internal ratings against a target rating
 * (or future empirically calibrated per-axis target baselines).
 * NEVER recalculates or mutates internal ratings, sample sizes, statuses, or evidence.
 */
export function compareAbilitiesToTarget(
  evaluation: InternalAbilityEvaluationResult,
  targetRating: TargetRatingValue,
  customAxisTargets?: Partial<Record<AbilityAxisId, number>>,
): AbilityComparisonResult {
  const axisTargets: Record<AbilityAxisId, number> = {
    knowledge: customAxisTargets?.knowledge ?? targetRating,
    insight: customAxisTargets?.insight ?? targetRating,
    application: customAxisTargets?.application ?? targetRating,
    implementation: customAxisTargets?.implementation ?? targetRating,
    reproducibility: customAxisTargets?.reproducibility ?? targetRating,
  };

  const makeItem = (axis: AbilityAxisId): AbilityComparison => {
    const ability = evaluation.abilities[axis];
    const target = Math.max(1, axisTargets[axis]);
    const internal = ability.rating;
    return {
      axis,
      labelJa: ability.labelJa,
      internalRating: internal,
      targetRating: target,
      achievement: internal !== null ? Math.round((internal / target) * 100) : null,
      gap: internal !== null ? internal - target : null,
    };
  };

  const knowledge = makeItem('knowledge');
  const insight = makeItem('insight');
  const application = makeItem('application');
  const implementation = makeItem('implementation');
  const reproducibility = makeItem('reproducibility');

  return {
    targetRating,
    targetLabelJa: TARGET_RATING_LABELS[targetRating],
    axisTargets,
    isProvisionalTarget: true,
    comparisons: {
      knowledge,
      insight,
      application,
      implementation,
      reproducibility,
    },
    comparisonList: [
      knowledge,
      insight,
      application,
      implementation,
      reproducibility,
    ],
    cautionNote:
      '達成度（内部レート ÷ 目標レート × 100）は比較用の暫定指標です。レートは比例尺度ではないため、実力の割合や昇格確率を示すものではありません。',
  };
}

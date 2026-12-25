import { clampScore, formatPct, makeEvidence } from './evidence';
import type {
  AbilityScore,
  EvaluatedProblemRecord,
  TagInclusionMode,
  TargetBenchmarkConfig,
} from './types';

/**
 * ③ 応用力（Application）
 *
 * Evaluates ability to adapt/combine techniques on higher-difficulty problems:
 * - Metric A: Progression from foundational (< difficultyCoreMin) to applied (>= difficultyUpperMin)
 *             within the same category.
 * - Metric B: Difficulty-weighted upper-band AC depth across categories (with per-category saturation).
 * - Metric C: Confirmed multi-technique combination ACs (`mainTagIds + auxTagIds >= 2`).
 *             Strictly excludes `altTagIds` so alternative solutions are NEVER counted as combinations.
 */
export function evaluateApplication(
  records: readonly EvaluatedProblemRecord[],
  benchmark: TargetBenchmarkConfig,
  tagMode: TagInclusionMode,
): AbilityScore {
  const limitations: string[] = [
    '複数技法の組み合わせ判定は主解法・補助技法が分離されている問題のみ対象とし、別解タグのみが複数ある問題は除外しています。',
    '自動推定・暫定タグ（主解法・補助技法の区分がない問題）では、複数タグの組み合わせ要否を確定できません。',
  ];

  const eligibleAc = records.filter(
    (r) => r.anyAc && r.difficulty !== null && r.tagWeight > 0 && r.problem.categories.length > 0,
  );

  if (eligibleAc.length === 0) {
    return {
      axis: 'application',
      labelJa: '応用力',
      score: null,
      status: 'unexperienced',
      confidence: 'none',
      sampleSize: 0,
      rawMetrics: {
        eligibleAcCount: 0,
        appliedCategoriesCount: 0,
        progressedCategoriesCount: 0,
        upperWeightedAc: 0,
        confirmedMultiTechAc: 0,
        roleSeparatedAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'application_none',
          '対象タグ・難易度付きAC問題数',
          '0 問',
          'observed',
          '応用力を評価するためのタグ・難易度付きAC問題がありません。',
        ),
      ],
      limitations,
    };
  }

  if (eligibleAc.length < benchmark.application.minEligibleAc) {
    return {
      axis: 'application',
      labelJa: '応用力',
      score: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: eligibleAc.length,
      rawMetrics: {
        eligibleAcCount: eligibleAc.length,
        appliedCategoriesCount: 0,
        progressedCategoriesCount: 0,
        upperWeightedAc: 0,
        confirmedMultiTechAc: 0,
        roleSeparatedAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'application_low',
          '対象タグ・難易度付きAC問題数',
          `${eligibleAc.length} 問（最低 ${benchmark.application.minEligibleAc} 問必要）`,
          'observed',
          'データ不足のため未評価としています。',
        ),
      ],
      limitations,
    };
  }

  // Track foundational vs applied ACs per category
  const catFoundational = new Map<string, number>();
  const catApplied = new Map<string, number>();
  const catUpperWeight = new Map<string, number>();
  let confirmedMultiTechWeighted = 0;
  let confirmedMultiTechRaw = 0;
  let roleSeparatedAcCount = 0;

  for (const r of eligibleAc) {
    const diff = r.difficulty!;
    const isApplied = diff >= benchmark.difficultyUpperMin;
    const isFoundational = diff < benchmark.difficultyCoreMin;

    for (const cat of r.problem.categories) {
      if (isFoundational) {
        catFoundational.set(cat, (catFoundational.get(cat) ?? 0) + 1);
      }
      if (isApplied) {
        catApplied.set(cat, (catApplied.get(cat) ?? 0) + 1);
        catUpperWeight.set(
          cat,
          (catUpperWeight.get(cat) ?? 0) + r.tagWeight * r.difficultyRelevance,
        );
      }
    }

    if (r.hasRoleSeparatedTags) {
      roleSeparatedAcCount += 1;
      if (r.hasConfirmedMultiTechnique && diff >= benchmark.difficultyCoreMin) {
        confirmedMultiTechRaw += 1;
        confirmedMultiTechWeighted += r.tagWeight * r.difficultyRelevance;
      }
    }
  }

  const appliedCategoriesCount = catApplied.size;
  let progressedCategoriesCount = 0;
  for (const cat of catApplied.keys()) {
    if ((catFoundational.get(cat) ?? 0) >= 1) {
      progressedCategoriesCount += 1;
    }
  }

  // Saturate per category so grinding high-diff problems in only 1 category cannot inflate indefinitely
  let upperWeightedAc = 0;
  for (const w of catUpperWeight.values()) {
    upperWeightedAc += Math.min(5.0, w);
  }

  const appliedCatRatio = appliedCategoriesCount / benchmark.application.targetAppliedCategories;
  const upperDepthRatio = upperWeightedAc / benchmark.application.targetUpperWeightedAc;
  const multiTechRatio = confirmedMultiTechWeighted / benchmark.application.targetMultiTechAc;

  let rawScore: number;
  if (roleSeparatedAcCount >= 3) {
    rawScore = 100 * (0.4 * appliedCatRatio + 0.35 * upperDepthRatio + 0.25 * multiTechRatio);
  } else {
    // When source problems lack main/aux role breakdown, do not guess—reweight cleanly & note limitation
    rawScore = 100 * (0.5 * appliedCatRatio + 0.5 * upperDepthRatio);
    limitations.push(
      '主解法・補助技法が記録されたAC問題が少ないため、複数技法の組み合わせ評価は計算から除外し、高難度到達実績のみで推定しています。',
    );
  }

  const score = clampScore(rawScore);
  const verifiedCount = eligibleAc.filter(
    (r) => r.problem.classificationStatus === 'editorial_verified',
  ).length;
  const isMeasured =
    tagMode === 'verified_only' && eligibleAc.length >= 10 && roleSeparatedAcCount >= 5;
  const status = isMeasured ? 'measured' : 'estimated';
  const confidence = isMeasured
    ? 'high'
    : appliedCategoriesCount >= 3 && eligibleAc.length >= 12
      ? 'medium'
      : 'low';

  return {
    axis: 'application',
    labelJa: '応用力',
    score,
    status,
    confidence,
    sampleSize: eligibleAc.length,
    rawMetrics: {
      eligibleAcCount: eligibleAc.length,
      verifiedAcCount: verifiedCount,
      appliedCategoriesCount,
      progressedCategoriesCount,
      upperWeightedAc: Number(upperWeightedAc.toFixed(2)),
      confirmedMultiTechRaw,
      confirmedMultiTechWeighted: Number(confirmedMultiTechWeighted.toFixed(2)),
      roleSeparatedAcCount,
    },
    evidence: [
      makeEvidence(
        'app_categories',
        `高難度帯（Diff ${benchmark.difficultyUpperMin}+）到達分野数`,
        `${appliedCategoriesCount} 分野（基礎→応用遷移 ${progressedCategoriesCount} 分野）`,
        'observed',
        `目標暫定基準 ${benchmark.application.targetAppliedCategories} 分野に対する到達率 ${formatPct(appliedCatRatio)}。`,
      ),
      makeEvidence(
        'app_upper_depth',
        `高難度帯の重み付きAC蓄積`,
        `${upperWeightedAc.toFixed(1)} / 目標 ${benchmark.application.targetUpperWeightedAc}`,
        'inferred',
        '1分野あたり上限を設けて特定分野への偏りを抑制しつつ、難易度・タグ信頼度を加味して集計。',
      ),
      makeEvidence(
        'app_multitech',
        '主解法＋補助技法の複数技法AC数（別解除外）',
        `${confirmedMultiTechRaw} 問（区分ありAC ${roleSeparatedAcCount} 問中）`,
        'observed',
        `目標暫定基準 ${benchmark.application.targetMultiTechAc} 問（別解タグのみの複数タグ問題は除外）。`,
      ),
    ],
    limitations,
  };
}

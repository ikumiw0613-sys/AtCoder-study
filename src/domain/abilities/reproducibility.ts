import { clampScore, formatPct, makeEvidence } from './evidence';
import type { AbilityScore, EvaluatedProblemRecord, TargetBenchmarkConfig } from './types';

/**
 * ⑤ 再現性（Reproducibility）
 *
 * Evaluates ability to re-apply learned techniques after time has elapsed:
 * - Signal A (direct, highest trust): Manual review self-AC rate (`StudyData.attempts` with `mode === 'review'`).
 * - Signal B (cross-problem transfer): Solving DIFFERENT problems in the same category across
 *   separate dates spaced by >= `spacingGapDays` (default 7 days) in/above the floor difficulty.
 * - Signal C (weak / cautionary): Same-problem re-AC after >= `spacingGapDays` — strictly capped
 *   and accompanied by an explicit warning that identical code could simply have been resubmitted.
 * - Returns `unexperienced` or `insufficient` (`score: null`) whenever review & spaced history are lacking.
 */
export function evaluateReproducibility(
  records: readonly EvaluatedProblemRecord[],
  benchmark: TargetBenchmarkConfig,
): AbilityScore {
  const gapDays = benchmark.reproducibility.spacingGapDays;
  const gapSeconds = gapDays * 86400;

  const limitations: string[] = [
    '同一問題の期間を空けた再ACは、過去コードの再提出だけでも発生するため単独では完全習得と判定しません。',
    '十分な復習履歴（復習モード記録または期間を空けた同分野別問題AC）がない場合は未評価としています。',
  ];

  // Signal A: Manual review attempts
  const reviewOutcomes: Array<'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved'> = [];
  for (const r of records) {
    for (const o of r.manualReviewOutcomes) {
      reviewOutcomes.push(o);
    }
  }
  const reviewSelfAcCount = reviewOutcomes.filter((o) => o === 'self_ac').length;
  const reviewSelfAcRate =
    reviewOutcomes.length > 0 ? reviewSelfAcCount / reviewOutcomes.length : null;

  // Signal B: Same-category DIFFERENT problems AC'd across >= spacingGapDays
  const categoryAcTimestamps = new Map<string, Array<{ problemId: string; epoch: number }>>();
  let spacedSameProblemReAcCount = 0;

  for (const r of records) {
    if (r.hasSpacedReAc && r.difficulty !== null && r.difficulty >= benchmark.difficultyFloor) {
      spacedSameProblemReAcCount += 1;
    }
    if (
      r.publicAc &&
      r.firstAcEpochSecond !== null &&
      r.difficulty !== null &&
      r.difficulty >= benchmark.difficultyFloor &&
      r.tagWeight > 0
    ) {
      for (const cat of r.problem.categories) {
        const list = categoryAcTimestamps.get(cat);
        if (list) list.push({ problemId: r.problem.problemId, epoch: r.firstAcEpochSecond });
        else
          categoryAcTimestamps.set(cat, [
            { problemId: r.problem.problemId, epoch: r.firstAcEpochSecond },
          ]);
      }
    }
  }

  let spacedDistinctCategories = 0;
  let spacedDistinctPairsCount = 0;
  for (const entries of categoryAcTimestamps.values()) {
    if (entries.length < 2) continue;
    const sorted = [...entries].sort((a, b) => a.epoch - b.epoch);
    const earliest = sorted[0]!;
    const latest = sorted[sorted.length - 1]!;
    if (latest.problemId !== earliest.problemId && latest.epoch - earliest.epoch >= gapSeconds) {
      spacedDistinctCategories += 1;
      spacedDistinctPairsCount += entries.length;
    }
  }

  const hasEnoughReviews = reviewOutcomes.length >= benchmark.reproducibility.minReviewAttempts;
  const hasEnoughSpacedTransfer =
    spacedDistinctCategories >= benchmark.reproducibility.minSpacedCategories;

  if (
    reviewOutcomes.length === 0 &&
    spacedDistinctCategories === 0 &&
    spacedSameProblemReAcCount === 0
  ) {
    const anyAc = records.some((r) => r.anyAc);
    return {
      axis: 'reproducibility',
      labelJa: '再現性',
      score: null,
      status: anyAc ? 'insufficient' : 'unexperienced',
      confidence: 'none',
      sampleSize: 0,
      rawMetrics: {
        reviewAttemptCount: 0,
        reviewSelfAcCount: 0,
        spacedDistinctCategories: 0,
        spacedSameProblemReAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'repro_none',
          '復習記録・期間経過後の同分野別問題AC',
          '0 件',
          'observed',
          `復習演習記録および ${gapDays} 日以上空けた同分野別問題の継続AC履歴が存在しないため未評価としています。`,
        ),
      ],
      limitations,
    };
  }

  // Strictly refuse to score on same-problem re-AC alone or insufficient review/spaced history
  if (!hasEnoughReviews && !hasEnoughSpacedTransfer) {
    return {
      axis: 'reproducibility',
      labelJa: '再現性',
      score: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: reviewOutcomes.length + spacedDistinctCategories,
      rawMetrics: {
        reviewAttemptCount: reviewOutcomes.length,
        reviewSelfAcCount,
        spacedDistinctCategories,
        spacedSameProblemReAcCount,
      },
      evidence: [
        makeEvidence(
          'repro_low',
          '復習・継続再現データ件数',
          `復習記録 ${reviewOutcomes.length} 件 / ${gapDays}日以上間隔の同分野継続 ${spacedDistinctCategories} 分野`,
          'observed',
          `評価には復習記録 ${benchmark.reproducibility.minReviewAttempts} 件以上、または ${gapDays} 日以上空けた同分野別問題の継続ACが ${benchmark.reproducibility.minSpacedCategories} 分野以上必要です（同一問題の再AC ${spacedSameProblemReAcCount} 件のみでは評価しません）。`,
        ),
      ],
      limitations,
    };
  }

  const reviewScore =
    reviewSelfAcRate !== null
      ? 100 * (reviewSelfAcRate / benchmark.reproducibility.targetReviewSelfAcRate)
      : 0;
  const transferScore =
    100 * (spacedDistinctCategories / benchmark.reproducibility.targetSpacedCategoryCount);
  // Bounded minor bonus for same-problem re-AC (max +10 pts, never dominant)
  const reAcBonus = Math.min(10, spacedSameProblemReAcCount * 2.5);

  let combined: number;
  if (hasEnoughReviews && hasEnoughSpacedTransfer) {
    combined = 0.6 * reviewScore + 0.35 * transferScore + Math.min(5, reAcBonus * 0.5);
  } else if (hasEnoughReviews) {
    combined = 0.9 * reviewScore + Math.min(10, reAcBonus);
  } else {
    // Spaced cross-problem transfer only (no manual review records yet)
    combined = 0.9 * transferScore + Math.min(10, reAcBonus);
    limitations.push(
      '復習モードでの自力AC記録がないため、期間を空けた同分野別問題の継続AC実績からの間接推定です。',
    );
  }

  const score = clampScore(combined);
  const isMeasured = reviewOutcomes.length >= 5;
  const status = isMeasured ? 'measured' : 'estimated';
  const confidence = isMeasured
    ? 'high'
    : hasEnoughReviews || spacedDistinctCategories >= 4
      ? 'medium'
      : 'low';

  return {
    axis: 'reproducibility',
    labelJa: '再現性',
    score,
    status,
    confidence,
    sampleSize: reviewOutcomes.length + spacedDistinctPairsCount,
    rawMetrics: {
      reviewAttemptCount: reviewOutcomes.length,
      reviewSelfAcCount,
      reviewSelfAcRate: reviewSelfAcRate !== null ? Number(reviewSelfAcRate.toFixed(3)) : null,
      spacedDistinctCategories,
      spacedDistinctPairsCount,
      spacedSameProblemReAcCount,
      gapDays,
    },
    evidence: [
      makeEvidence(
        'repro_review',
        '復習時の本人自力AC率',
        reviewOutcomes.length > 0
          ? `${formatPct(reviewSelfAcRate)} (${reviewSelfAcCount}/${reviewOutcomes.length}回)`
          : '復習記録なし',
        'observed',
        `目標暫定基準 ${formatPct(benchmark.reproducibility.targetReviewSelfAcRate)}。`,
      ),
      makeEvidence(
        'repro_transfer',
        `${gapDays}日以上間隔の同分野別問題・継続AC`,
        `${spacedDistinctCategories} 分野（延べ ${spacedDistinctPairsCount} 問）`,
        'inferred',
        `目標暫定基準 ${benchmark.reproducibility.targetSpacedCategoryCount} 分野。同一コード再提出ではない別問題での再利用を重視。`,
      ),
      makeEvidence(
        'repro_reac',
        `同一問題の${gapDays}日以上後の再AC（参考）`,
        `${spacedSameProblemReAcCount} 問`,
        'observed',
        '再提出の可能性があるため補助指標（上限+10点相当）に留めています。',
      ),
    ],
    limitations,
  };
}

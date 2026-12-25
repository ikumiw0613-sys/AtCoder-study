import { formatPct, makeEvidence } from '../evidence';
import { V2_CONFIG } from './config';
import {
  computeEffectiveSampleSize,
  computeRecencyMetrics,
  computeTimeWeight,
  estimateLogisticCapability,
  estimateTopSupportLevel,
  type LogisticObservation,
  type WeightedValue,
} from './stats';
import type {
  AbilityRating,
  ConfidenceLevel,
  ExtractedProblemEvidence,
} from './types';

/**
 * ⑤ 再現性 内部レート（reproducibilityRating）
 *
 * Target-independent estimation of the Difficulty level at which the user
 * reliably re-applies learned techniques after time has elapsed:
 * - Signal A (direct): Manual review self-AC outcomes weighted by problem Difficulty.
 * - Signal B (strict cross-problem transfer): Solving DIFFERENT problems sharing the SAME
 *   specific non-elementary `tagId` (NOT merely broad `大分類`!) spaced >= 7 days apart.
 *   Rated by the reproduced (later) problems' Difficulty distribution.
 * - Signal C (bounded auxiliary only): Same-problem spaced re-AC is NEVER sufficient on its own
 *   and is capped at a minor adjustment (+0..+40) to prevent code-resubmission inflation.
 */
export function evaluateReproducibilityV2(
  records: readonly ExtractedProblemEvidence[],
  nowEpochSecond: number,
): AbilityRating {
  const cfg = V2_CONFIG.reproducibility;
  const decayCfg = V2_CONFIG.timeDecay.reproducibility;
  const gapSeconds = cfg.spacingGapDays * 86400;
  const totalHistoryCount = records.filter((r) => r.anyAc || r.manualReviews.length > 0).length;

  const limitations: string[] = [
    '大分類の一致だけでは同一解法の再現と断定できないため、具体的な非基礎アルゴリズムタグ単位での別問題・期間経過後ACのみをクロス問題再現として扱っています。',
    '同一問題の期間を空けた再ACは過去コードの再提出で成立し得るため、単独では評価せず補助調整（上限+40）に限定しています。',
    '十分な復習記録・期間経過後の同技法別問題ACがない場合は未評価とします。',
  ];

  // Signal A: Manual review attempts with known difficulty
  const reviewObs: LogisticObservation[] = [];
  const reviewDated: Array<{ epochSecond: number | null; weight: number }> = [];
  let reviewCount = 0;
  let reviewSelfAcCount = 0;

  // Signal B: Specific non-elementary tag -> chronologically sorted distinct problems AC'd
  const tagAcEvents = new Map<
    string,
    Array<{ problemId: string; difficulty: number; epochSecond: number; tagWeight: number }>
  >();

  // Signal C: Same-problem spaced re-AC
  let spacedSameProblemReAcCount = 0;

  for (const r of records) {
    if (r.difficulty !== null) {
      for (const rev of r.manualReviews) {
        const tW = computeTimeWeight(rev.epochSecond, nowEpochSecond, decayCfg);
        reviewObs.push({
          difficulty: r.difficulty,
          outcome: rev.outcome === 'self_ac' ? 1 : 0,
          weight: tW,
        });
        reviewDated.push({ epochSecond: rev.epochSecond, weight: tW });
        reviewCount += 1;
        if (rev.outcome === 'self_ac') reviewSelfAcCount += 1;
      }
    }

    if (r.hasSpacedSameProblemReAc && r.difficulty !== null) {
      spacedSameProblemReAcCount += 1;
    }

    if (
      r.publicAc &&
      r.firstAcEpochSecond !== null &&
      r.difficulty !== null &&
      r.tagWeight > 0 &&
      r.specificReproTags.length > 0
    ) {
      for (const tid of r.specificReproTags) {
        const list = tagAcEvents.get(tid);
        const ev = {
          problemId: r.problem.problemId,
          difficulty: r.difficulty,
          epochSecond: r.firstAcEpochSecond,
          tagWeight: r.tagWeight,
        };
        if (list) list.push(ev);
        else tagAcEvents.set(tid, [ev]);
      }
    }
  }

  // Collect reproduced (later) problem events where a DIFFERENT problem with the same specific tag
  // was solved at least `spacingGapDays` after an earlier problem with that tag.
  const reproducedProblemMap = new Map<
    string,
    { difficulty: number; weight: number; epochSecond: number }
  >();
  let reproducedTagCount = 0;

  for (const events of tagAcEvents.values()) {
    if (events.length < 2) continue;
    const sorted = [...events].sort((a, b) => a.epochSecond - b.epochSecond);
    const earliest = sorted[0]!;
    const laterDistinct = sorted.filter(
      (ev) =>
        ev.problemId !== earliest.problemId &&
        ev.epochSecond - earliest.epochSecond >= gapSeconds,
    );
    if (laterDistinct.length > 0) {
      reproducedTagCount += 1;
      for (const ev of laterDistinct) {
        const tW = computeTimeWeight(ev.epochSecond, nowEpochSecond, decayCfg) * ev.tagWeight;
        const prev = reproducedProblemMap.get(ev.problemId);
        if (!prev || tW > prev.weight) {
          reproducedProblemMap.set(ev.problemId, {
            difficulty: ev.difficulty,
            weight: tW,
            epochSecond: ev.epochSecond,
          });
        }
      }
    }
  }

  const transferValues: WeightedValue[] = [];
  const transferDated: Array<{ epochSecond: number | null; weight: number }> = [];
  for (const entry of reproducedProblemMap.values()) {
    transferValues.push({ value: entry.difficulty, weight: entry.weight });
    transferDated.push({ epochSecond: entry.epochSecond, weight: entry.weight });
  }

  const allWeights = [
    ...reviewObs.map((o) => o.weight),
    ...transferValues.map((v) => v.weight),
  ];
  const allDated = [...reviewDated, ...transferDated];
  const sampleSize = reviewCount + reproducedProblemMap.size;
  const nEff = computeEffectiveSampleSize(allWeights);
  const recency = computeRecencyMetrics(allDated, nowEpochSecond, V2_CONFIG.recentWindowDays);

  const hasEnoughReviews = reviewCount >= cfg.minReviewAttempts;
  const hasEnoughTransfer = reproducedTagCount >= cfg.minReproducedTags;

  if (reviewCount === 0 && reproducedTagCount === 0 && spacedSameProblemReAcCount === 0) {
    return {
      axis: 'reproducibility',
      labelJa: '再現性',
      rating: null,
      status: totalHistoryCount > 0 ? 'insufficient' : 'unexperienced',
      confidence: 'low',
      sampleSize: 0,
      effectiveSampleSize: 0,
      totalHistoryCount,
      recent90dShare: null,
      rawMetrics: {
        reviewCount: 0,
        reviewSelfAcCount: 0,
        reproducedTagCount: 0,
        reproducedProblemCount: 0,
        spacedSameProblemReAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'r2_none',
          '復習記録・同技法別問題の期間経過AC',
          '0 件',
          'observed',
          `復習演習記録および ${cfg.spacingGapDays} 日以上間隔の同技法別問題ACが存在しないため未評価。`,
        ),
      ],
      limitations,
    };
  }

  if ((!hasEnoughReviews && !hasEnoughTransfer) || nEff < cfg.minEffectiveSample) {
    return {
      axis: 'reproducibility',
      labelJa: '再現性',
      rating: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize,
      effectiveSampleSize: Number(nEff.toFixed(1)),
      totalHistoryCount,
      recent90dShare: recency.recentShare,
      rawMetrics: {
        reviewCount,
        reviewSelfAcCount,
        reproducedTagCount,
        reproducedProblemCount: reproducedProblemMap.size,
        spacedSameProblemReAcCount,
        effectiveSampleSize: Number(nEff.toFixed(2)),
      },
      evidence: [
        makeEvidence(
          'r2_low',
          '再現性根拠件数',
          `復習 ${reviewCount} 件 / 同技法別問題再現 ${reproducedTagCount} タグ（${reproducedProblemMap.size} 問）`,
          'observed',
          `評価には復習記録 ${cfg.minReviewAttempts} 件以上、または ${cfg.spacingGapDays} 日以上空けた同技法別問題ACが ${cfg.minReproducedTags} タグ以上必要です（同一問題再AC ${spacedSameProblemReAcCount} 件のみでは未評価）。`,
        ),
      ],
      limitations,
    };
  }

  const reviewRating = hasEnoughReviews
    ? estimateLogisticCapability(reviewObs, cfg.logisticScale, cfg.priorWeight)
    : null;

  let transferRating: number | null = null;
  if (hasEnoughTransfer) {
    const baseTransferLevel =
      estimateTopSupportLevel(transferValues, 0.5, 3.0, 0.65) ?? 0;
    const tagBreadthFactor =
      0.75 + 0.25 * (1 - Math.exp(-reproducedTagCount / 4.0));
    transferRating = Math.round(baseTransferLevel * tagBreadthFactor);
  }

  // Minor bounded adjustment for same-problem spaced re-AC (never creates a rating on its own)
  const sameProblemBonus = Math.min(
    cfg.maxSameProblemReAcBonusPts,
    spacedSameProblemReAcCount * 8,
  );

  let combined: number;
  if (reviewRating !== null && transferRating !== null) {
    combined = 0.6 * reviewRating + 0.4 * transferRating + sameProblemBonus * 0.5;
  } else if (reviewRating !== null) {
    combined = reviewRating + sameProblemBonus * 0.5;
  } else {
    combined = (transferRating ?? 0) + sameProblemBonus * 0.5;
    limitations.push(
      '復習モードの本人自力AC記録がないため、期間を空けた同技法別問題のAC難易度からの間接推定です。',
    );
  }

  const rating = Math.max(0, Math.round(combined));
  const isStale =
    recency.weightedMeanAgeDays !== null &&
    recency.weightedMeanAgeDays > V2_CONFIG.staleAgeDaysForDowngrade;
  if (isStale) {
    limitations.push(
      `再現性データの加重平均経過日数が ${Math.round(recency.weightedMeanAgeDays!)} 日と古いため、信頼度を下げています。`,
    );
  }

  const isMeasured = reviewCount >= 5 && nEff >= 4 && !isStale;
  let confidence: ConfidenceLevel =
    isMeasured && reviewCount >= 8
      ? 'high'
      : hasEnoughReviews || (reproducedTagCount >= 5 && nEff >= 6)
        ? 'medium'
        : 'low';
  if (isStale && confidence === 'high') confidence = 'medium';
  else if (isStale && confidence === 'medium') confidence = 'low';

  return {
    axis: 'reproducibility',
    labelJa: '再現性',
    rating,
    status: isMeasured ? 'measured' : 'estimated',
    confidence,
    sampleSize,
    effectiveSampleSize: Number(nEff.toFixed(1)),
    totalHistoryCount,
    recent90dShare: recency.recentShare,
    rawMetrics: {
      reviewCount,
      reviewSelfAcCount,
      reviewSelfAcRate: reviewCount > 0 ? Number((reviewSelfAcCount / reviewCount).toFixed(3)) : null,
      reviewRating,
      reproducedTagCount,
      reproducedProblemCount: reproducedProblemMap.size,
      transferRating,
      spacedSameProblemReAcCount,
      effectiveSampleSize: Number(nEff.toFixed(2)),
      weightedMeanAgeDays:
        recency.weightedMeanAgeDays !== null ? Math.round(recency.weightedMeanAgeDays) : null,
    },
    evidence: [
      makeEvidence(
        'r2_review',
        '復習時の本人自力AC実績',
        reviewCount > 0
          ? `${reviewSelfAcCount} / ${reviewCount} 回 (${formatPct(reviewSelfAcCount / reviewCount)})`
          : '復習記録なし',
        'observed',
        reviewRating !== null ? `復習難易度からのロジスティック推定: ${reviewRating}` : '復習記録が増えると実測評価に切り替わります。',
      ),
      makeEvidence(
        'r2_transfer',
        `${cfg.spacingGapDays}日以上間隔の同技法・別問題再現`,
        `${reproducedTagCount} タグ / ${reproducedProblemMap.size} 問`,
        'inferred',
        transferRating !== null
          ? `再現できた別問題の難易度水準: 約 ${transferRating}（直近90日比率 ${formatPct(recency.recentShare)}）`
          : '条件を満たす同技法別問題の継続履歴が不足しています。',
      ),
      makeEvidence(
        'r2_reac',
        `同一問題の${cfg.spacingGapDays}日以上後再AC（補助参考）`,
        `${spacedSameProblemReAcCount} 問`,
        'observed',
        `再提出の可能性があるため補助加算（上限+${cfg.maxSameProblemReAcBonusPts}）に制限。`,
      ),
    ],
    limitations,
  };
}

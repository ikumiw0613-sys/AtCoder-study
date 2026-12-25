import { formatPct, makeEvidence } from '../evidence';
import { V2_CONFIG } from './config';
import {
  computeEffectiveSampleSize,
  computeRecencyMetrics,
  computeTimeWeight,
  estimateLogisticCapability,
  type LogisticObservation,
} from './stats';
import type {
  AbilityRating,
  ConfidenceLevel,
  ExtractedProblemEvidence,
} from './types';

/**
 * ④ 実装精度 内部レート（implementationRating）
 *
 * Target-independent 1D weighted logistic capability estimation estimating the
 * Difficulty level up to which the user implements solutions cleanly:
 * - Includes ALL attempted problems with known Difficulty (both AC and unsolved!).
 * - Per-problem clean-implementation quality q_i in [0, 1]:
 *     firstSubmissionAc -> 1.0
 *     AC with errors -> exp(-0.55 * waRe - 0.18 * tleMle)
 *     unsolved -> 0.0
 * - Easy-problem 100% first-AC naturally plateaus near the easy difficulty range instead of inflating.
 * - Sharp recency decay (halfLife=60d, floor=0.15) reflects current coding accuracy.
 */
export function evaluateImplementationV2(
  records: readonly ExtractedProblemEvidence[],
  nowEpochSecond: number,
  syncComplete: boolean,
): AbilityRating {
  const cfg = V2_CONFIG.implementation;
  const decayCfg = V2_CONFIG.timeDecay.implementation;
  const totalHistoryCount = records.filter((r) => r.attemptedPublic).length;

  const limitations: string[] = [
    'WA には実装ミスだけでなく考察誤り・コーナーケース見落としも含まれるため、提出履歴からの間接推定です。',
    'TLE/MLE は計算量や解法選択の要因が大きいため、WA/RE（減衰係数 0.55）より小さい係数（0.18）で扱っています。',
    '未AC挑戦問題も品質0として分母に含め、AC済み問題のみ集計による過大評価を防いでいます。',
  ];
  if (!syncComplete) {
    limitations.push('公開提出履歴の同期が不完全なため、初回AC率・誤提出回数が不正確な可能性があります。');
  }

  const contributing = records.filter(
    (r) => r.attemptedPublic && r.difficulty !== null,
  );

  if (contributing.length === 0) {
    return {
      axis: 'implementation',
      labelJa: '実装精度',
      rating: null,
      status: totalHistoryCount > 0 ? 'insufficient' : 'unexperienced',
      confidence: 'low',
      sampleSize: 0,
      effectiveSampleSize: 0,
      totalHistoryCount,
      recent90dShare: null,
      rawMetrics: {
        attemptedCount: 0,
        acCount: 0,
        unsolvedCount: 0,
        firstSubmissionAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'm2_none',
          '難易度付き挑戦問題数',
          '0 問',
          'observed',
          '実装精度を推定するための難易度付き提出履歴がありません。',
        ),
      ],
      limitations,
    };
  }

  const observations: LogisticObservation[] = [];
  const weights: number[] = [];
  const datedWeights: Array<{ epochSecond: number | null; weight: number }> = [];

  let acCount = 0;
  let unsolvedCount = 0;
  let firstSubAcCount = 0;
  let waReSum = 0;
  let tleMleSum = 0;
  let qualitySum = 0;

  for (const r of contributing) {
    const tW = computeTimeWeight(r.activityEpochSecond, nowEpochSecond, decayCfg);
    let quality: number;
    if (!r.publicAc) {
      quality = 0;
      unsolvedCount += 1;
    } else {
      acCount += 1;
      const waRe = r.waReBeforeFirstAc ?? 0;
      const tleMle = r.tleMleBeforeFirstAc ?? 0;
      waReSum += waRe;
      tleMleSum += tleMle;
      if (r.firstSubmissionAc) {
        firstSubAcCount += 1;
        quality = 1.0;
      } else {
        quality = Math.exp(-cfg.waReDecayRate * waRe - cfg.tleMleDecayRate * tleMle);
      }
    }

    observations.push({
      difficulty: r.difficulty!,
      outcome: quality,
      weight: tW,
    });
    weights.push(tW);
    datedWeights.push({ epochSecond: r.activityEpochSecond, weight: tW });
    qualitySum += quality;
  }

  const nEff = computeEffectiveSampleSize(weights);
  const recency = computeRecencyMetrics(datedWeights, nowEpochSecond, V2_CONFIG.recentWindowDays);

  if (contributing.length < cfg.minAttemptedProblems || nEff < cfg.minEffectiveSample) {
    return {
      axis: 'implementation',
      labelJa: '実装精度',
      rating: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: contributing.length,
      effectiveSampleSize: Number(nEff.toFixed(1)),
      totalHistoryCount,
      recent90dShare: recency.recentShare,
      rawMetrics: {
        attemptedCount: contributing.length,
        acCount,
        unsolvedCount,
        firstSubmissionAcCount: firstSubAcCount,
        effectiveSampleSize: Number(nEff.toFixed(2)),
      },
      evidence: [
        makeEvidence(
          'm2_low',
          '難易度付き挑戦問題数',
          `${contributing.length} 問（有効サンプル ${nEff.toFixed(1)}）`,
          'observed',
          `最低 ${cfg.minAttemptedProblems} 問かつ有効サンプル ${cfg.minEffectiveSample} 以上が必要なため未評価としています。`,
        ),
      ],
      limitations,
    };
  }

  const rating = estimateLogisticCapability(
    observations,
    cfg.logisticScale,
    cfg.priorWeight,
  );

  const firstAcRateAll = firstSubAcCount / contributing.length;
  const avgWaRe = acCount > 0 ? waReSum / acCount : null;
  const avgTleMle = acCount > 0 ? tleMleSum / acCount : null;
  const avgQuality = qualitySum / contributing.length;

  const isStale =
    recency.weightedMeanAgeDays !== null &&
    recency.weightedMeanAgeDays > V2_CONFIG.staleAgeDaysForDowngrade;
  if (isStale) {
    limitations.push(
      `実装精度データの加重平均経過日数が ${Math.round(recency.weightedMeanAgeDays!)} 日と古いため、信頼度を下げています。`,
    );
  }

  let confidence: ConfidenceLevel =
    nEff >= 20 && syncComplete ? 'medium' : 'low';
  if (isStale) confidence = 'low';

  return {
    axis: 'implementation',
    labelJa: '実装精度',
    rating,
    status: 'estimated',
    confidence,
    sampleSize: contributing.length,
    effectiveSampleSize: Number(nEff.toFixed(1)),
    totalHistoryCount,
    recent90dShare: recency.recentShare,
    rawMetrics: {
      attemptedCount: contributing.length,
      acCount,
      unsolvedCount,
      firstSubmissionAcCount: firstSubAcCount,
      firstAcRateAll: Number(firstAcRateAll.toFixed(3)),
      avgWaReBeforeAc: avgWaRe !== null ? Number(avgWaRe.toFixed(2)) : null,
      avgTleMleBeforeAc: avgTleMle !== null ? Number(avgTleMle.toFixed(2)) : null,
      avgImplementationQuality: Number(avgQuality.toFixed(3)),
      effectiveSampleSize: Number(nEff.toFixed(2)),
      weightedMeanAgeDays:
        recency.weightedMeanAgeDays !== null ? Math.round(recency.weightedMeanAgeDays) : null,
    },
    evidence: [
      makeEvidence(
        'm2_first_ac',
        '初回提出AC率（未AC含む全挑戦ベース）',
        `${formatPct(firstAcRateAll)} (${firstSubAcCount}/${contributing.length}問、未AC ${unsolvedCount}問)`,
        'observed',
        `ACまでの平均誤差: WA/RE ${avgWaRe !== null ? avgWaRe.toFixed(2) : '—'}回、TLE/MLE ${avgTleMle !== null ? avgTleMle.toFixed(2) : '—'}回。`,
      ),
      makeEvidence(
        'm2_logistic',
        '安定実装可能難易度のロジスティック推定',
        rating !== null ? `内部レート ${rating}` : '未評価',
        'inferred',
        `難易度別の実装品質スコア（平均 ${avgQuality.toFixed(2)}、半減期 ${decayCfg.halfLifeDays} 日）から推定。低難度の初回ACだけでは高レートになりません。`,
      ),
    ],
    limitations,
  };
}

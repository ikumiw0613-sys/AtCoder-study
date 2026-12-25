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
 * ② 発想力 内部レート（insightRating）
 *
 * Target-independent 1D weighted logistic capability estimation (Rasch/IRT style)
 * over strictly non-editorial signals:
 * - In-contest attempts (y=1 if contestAc else 0)
 * - Manual first-attempt study outcomes (y=1 if self_ac else 0)
 * - Soft selection-bias anchor (w=0.35, y=0) ONLY on the immediate next unsubmitted problem
 *   within contests the user actually participated in (never fails all unsubmitted problems).
 */
export function evaluateInsightV2(
  records: readonly ExtractedProblemEvidence[],
  nowEpochSecond: number,
  syncComplete: boolean,
): AbilityRating {
  const cfg = V2_CONFIG.insight;
  const decayCfg = V2_CONFIG.timeDecay.insight;
  const totalHistoryCount = records.filter(
    (r) => r.attemptedPublic || r.manualFirstOutcome !== null,
  ).length;

  const limitations: string[] = [
    'コンテスト外の練習ACは解説閲覧の有無を判別できないため自力AC根拠に含めていません。',
    '提出済み問題のみだと「解けそうな問題だけ提出する」選択バイアスが生じるため、参加済み大会の直上未提出1問のみ弱い重み（0.35）で補正し、未参加大会は対象外としています。',
  ];
  if (!syncComplete) {
    limitations.push('公開提出履歴の同期が不完全なため、本番実績が欠落している可能性があります。');
  }

  const observations: LogisticObservation[] = [];
  const directWeights: number[] = [];
  const datedWeights: Array<{ epochSecond: number | null; weight: number }> = [];

  let contestAttemptedCount = 0;
  let contestAcCount = 0;
  let manualCount = 0;
  let manualSelfAcCount = 0;
  let softAnchorCount = 0;

  // Group by contestId to identify immediate next unsubmitted problem in participated contests
  const byContest = new Map<string, ExtractedProblemEvidence[]>();

  for (const r of records) {
    if (r.difficulty === null) continue;

    if (r.contestParticipated) {
      const cid = r.problem.contestId.toLowerCase();
      const arr = byContest.get(cid);
      if (arr) arr.push(r);
      else byContest.set(cid, [r]);
    }

    if (r.contestAttempted) {
      const tW = computeTimeWeight(r.firstAttemptEpochSecond, nowEpochSecond, decayCfg);
      observations.push({
        difficulty: r.difficulty,
        outcome: r.contestAc ? 1 : 0,
        weight: tW,
      });
      directWeights.push(tW);
      datedWeights.push({ epochSecond: r.firstAttemptEpochSecond, weight: tW });
      contestAttemptedCount += 1;
      if (r.contestAc) contestAcCount += 1;
    }

    if (r.manualFirstOutcome !== null) {
      const tW =
        computeTimeWeight(r.manualFirstEpochSecond, nowEpochSecond, decayCfg) *
        cfg.manualAttemptWeightMultiplier;
      observations.push({
        difficulty: r.difficulty,
        outcome: r.manualFirstOutcome === 'self_ac' ? 1 : 0,
        weight: tW,
      });
      directWeights.push(tW);
      datedWeights.push({ epochSecond: r.manualFirstEpochSecond, weight: tW });
      manualCount += 1;
      if (r.manualFirstOutcome === 'self_ac') manualSelfAcCount += 1;
    }
  }

  // Gentle selection-bias anchor: within participated contests, add the single next unsubmitted problem
  // directly above the user's highest attempted problem (within +450 Diff) with soft weight 0.35.
  for (const contestProblems of byContest.values()) {
    const attempted = contestProblems.filter((p) => p.contestAttempted && p.difficulty !== null);
    if (attempted.length === 0) continue;
    const maxAttemptedDiff = Math.max(...attempted.map((p) => p.difficulty!));
    const contestEpoch = attempted[0]!.firstAttemptEpochSecond;
    const nextUnsubmitted = contestProblems
      .filter(
        (p) =>
          !p.contestAttempted &&
          p.difficulty !== null &&
          p.difficulty > maxAttemptedDiff &&
          p.difficulty <= maxAttemptedDiff + cfg.participatedNextMaxDiffJump,
      )
      .sort((a, b) => a.difficulty! - b.difficulty!)[0];

    if (nextUnsubmitted) {
      const tW =
        computeTimeWeight(contestEpoch, nowEpochSecond, decayCfg) *
        cfg.participatedNextUnsolvedWeight;
      observations.push({
        difficulty: nextUnsubmitted.difficulty!,
        outcome: 0,
        weight: tW,
      });
      softAnchorCount += 1;
    }
  }

  const directCount = contestAttemptedCount + manualCount;
  const nEff = computeEffectiveSampleSize(directWeights);
  const recency = computeRecencyMetrics(datedWeights, nowEpochSecond, V2_CONFIG.recentWindowDays);

  if (directCount === 0) {
    return {
      axis: 'insight',
      labelJa: '発想力',
      rating: null,
      status: totalHistoryCount > 0 ? 'insufficient' : 'unexperienced',
      confidence: 'low',
      sampleSize: 0,
      effectiveSampleSize: 0,
      totalHistoryCount,
      recent90dShare: null,
      rawMetrics: {
        contestAttemptedCount: 0,
        contestAcCount: 0,
        manualCount: 0,
        manualSelfAcCount: 0,
        softAnchorCount: 0,
      },
      evidence: [
        makeEvidence(
          'i2_none',
          '本番挑戦・本人初回記録数',
          '0 問',
          'observed',
          totalHistoryCount > 0
            ? '練習提出のみ存在しますが、解説閲覧有無が不明なため発想力は未評価としています。'
            : '本番提出および本人の演習記録がありません。',
        ),
      ],
      limitations,
    };
  }

  if (directCount < cfg.minDirectObservations || nEff < cfg.minEffectiveSample) {
    return {
      axis: 'insight',
      labelJa: '発想力',
      rating: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: directCount,
      effectiveSampleSize: Number(nEff.toFixed(1)),
      totalHistoryCount,
      recent90dShare: recency.recentShare,
      rawMetrics: {
        contestAttemptedCount,
        contestAcCount,
        manualCount,
        manualSelfAcCount,
        effectiveSampleSize: Number(nEff.toFixed(2)),
      },
      evidence: [
        makeEvidence(
          'i2_low',
          '本番挑戦・本人初回記録数',
          `${directCount} 問（有効サンプル ${nEff.toFixed(1)}）`,
          'observed',
          `最低 ${cfg.minDirectObservations} 問かつ有効サンプル ${cfg.minEffectiveSample} 以上が必要なため未評価としています。`,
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

  const isStale =
    recency.weightedMeanAgeDays !== null &&
    recency.weightedMeanAgeDays > V2_CONFIG.staleAgeDaysForDowngrade;
  if (isStale) {
    limitations.push(
      `発想力データの加重平均経過日数が ${Math.round(recency.weightedMeanAgeDays!)} 日と古いため、信頼度を下げています。`,
    );
  }

  const isMeasured = manualCount >= 8 && nEff >= 8 && !isStale;
  let confidence: ConfidenceLevel =
    nEff >= 18 && syncComplete ? 'high' : nEff >= 8 ? 'medium' : 'low';
  if (isStale && confidence === 'high') confidence = 'medium';
  else if (isStale && confidence === 'medium') confidence = 'low';

  return {
    axis: 'insight',
    labelJa: '発想力',
    rating,
    status: isMeasured ? 'measured' : 'estimated',
    confidence,
    sampleSize: directCount,
    effectiveSampleSize: Number(nEff.toFixed(1)),
    totalHistoryCount,
    recent90dShare: recency.recentShare,
    rawMetrics: {
      contestAttemptedCount,
      contestAcCount,
      contestAcRate:
        contestAttemptedCount > 0 ? Number((contestAcCount / contestAttemptedCount).toFixed(3)) : null,
      manualCount,
      manualSelfAcCount,
      softAnchorCount,
      effectiveSampleSize: Number(nEff.toFixed(2)),
      weightedMeanAgeDays:
        recency.weightedMeanAgeDays !== null ? Math.round(recency.weightedMeanAgeDays) : null,
    },
    evidence: [
      makeEvidence(
        'i2_contest',
        '本番初見問題の解決実績',
        contestAttemptedCount > 0
          ? `${contestAcCount} / ${contestAttemptedCount} 問 (${formatPct(contestAcCount / contestAttemptedCount)})`
          : '記録なし',
        'observed',
        `参加大会の直上未提出 ${softAnchorCount} 問を弱重み（0.35）で補正し、選択バイアスを緩和。`,
      ),
      makeEvidence(
        'i2_logistic',
        'ロジスティック推定による安定解決難易度',
        rating !== null ? `内部レート ${rating}` : '未評価',
        'inferred',
        `全難易度の本番AC/未AC・本人自力ACを連続的に重み付き最尤推定（スケール ${cfg.logisticScale}、半減期 ${decayCfg.halfLifeDays} 日）。`,
      ),
      ...(manualCount > 0
        ? [
            makeEvidence(
              'i2_manual',
              '本人記録の初回自力AC',
              `${manualSelfAcCount} / ${manualCount} 問 (${formatPct(manualSelfAcCount / manualCount)})`,
              'observed',
              '本人が記録した初回演習の自力AC結果を直接反映。',
            ),
          ]
        : []),
    ],
    limitations,
  };
}

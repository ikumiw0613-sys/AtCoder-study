import { clampScore, formatPct, makeEvidence } from './evidence';
import type {
  AbilityScore,
  EvaluatedProblemRecord,
  TargetBenchmarkConfig,
} from './types';

/**
 * ② 発想力（Insight）
 *
 * Estimates the ability to devise an appropriate approach on unseen problems:
 * - Direct signal: user's manual first-attempt self_ac rate in StudyData (when recorded).
 * - Indirect signal: in-contest AC rate in the target difficulty zone + upper-difficulty contest ACs.
 *   (Post-contest practice ACs are NEVER treated as confirmed self-AC because editorial usage is unknown.)
 */
export function evaluateInsight(
  records: readonly EvaluatedProblemRecord[],
  benchmark: TargetBenchmarkConfig,
  currentRating: number | null,
  syncComplete: boolean,
): AbilityScore {
  const limitations: string[] = [
    'コンテスト外（練習）の公開ACは解説参照の有無を判別できないため、自力ACと断定せず集計から除外しています。',
    '本番AC実績による評価は、思考過程や考察時間を含まない間接的な推定です。',
  ];
  if (!syncComplete) {
    limitations.push('公開提出履歴の同期が不完全なため、本番実績の一部が欠けている可能性があります。');
  }

  // Signal A: Manual first-attempt recorded outcomes (in/above floor difficulty)
  const manualCore = records.filter(
    (r) =>
      r.manualFirstOutcome !== null &&
      r.difficulty !== null &&
      r.difficulty >= benchmark.difficultyFloor,
  );
  const manualSelfAcCount = manualCore.filter((r) => r.manualFirstOutcome === 'self_ac').length;
  const manualSelfAcRate = manualCore.length > 0 ? manualSelfAcCount / manualCore.length : null;

  // Signal B: In-contest attempts in target zone [difficultyCoreMin - 200, difficultyCoreMax + 200]
  const contestMin = Math.max(0, benchmark.difficultyCoreMin - 200);
  const contestMax = benchmark.difficultyCoreMax + 200;
  const contestZone = records.filter(
    (r) =>
      r.contestAttempted &&
      r.difficulty !== null &&
      r.difficulty >= contestMin &&
      r.difficulty <= contestMax,
  );
  const contestZoneAc = contestZone.filter((r) => r.contestAc).length;
  const contestZoneAcRate = contestZone.length > 0 ? contestZoneAc / contestZone.length : null;

  // Signal C: Upper-difficulty / above-current-rating in-contest ACs
  const challengeThreshold =
    currentRating !== null
      ? Math.max(benchmark.difficultyUpperMin, currentRating)
      : benchmark.difficultyUpperMin;
  const upperContestAc = records.filter(
    (r) => r.contestAc && r.difficulty !== null && r.difficulty >= challengeThreshold,
  );

  const totalObservations = manualCore.length + contestZone.length;
  const anyPublicAcAtAll = records.some((r) => r.anyAc);

  if (totalObservations === 0) {
    return {
      axis: 'insight',
      labelJa: '発想力',
      score: null,
      status: anyPublicAcAtAll ? 'insufficient' : 'unexperienced',
      confidence: 'none',
      sampleSize: 0,
      rawMetrics: {
        contestZoneAttempted: 0,
        contestZoneAc: 0,
        upperContestAcCount: 0,
        manualFirstCount: 0,
        manualSelfAcCount: 0,
        challengeThreshold,
      },
      evidence: [
        makeEvidence(
          'insight_none',
          '評価対象の本番挑戦・本人初回記録',
          '0 問',
          'observed',
          anyPublicAcAtAll
            ? '練習ACのみ存在しますが、解説参照の有無が不明なため発想力は未評価としています。'
            : '本番提出および本人の演習記録が存在しません。',
        ),
      ],
      limitations,
    };
  }

  if (totalObservations < benchmark.insight.minObservations) {
    return {
      axis: 'insight',
      labelJa: '発想力',
      score: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: totalObservations,
      rawMetrics: {
        contestZoneAttempted: contestZone.length,
        contestZoneAc,
        upperContestAcCount: upperContestAc.length,
        manualFirstCount: manualCore.length,
        manualSelfAcCount,
        challengeThreshold,
      },
      evidence: [
        makeEvidence(
          'insight_low',
          '評価対象の本番挑戦・本人初回記録',
          `${totalObservations} 問（最低 ${benchmark.insight.minObservations} 問必要）`,
          'observed',
          `本番対象帯 ${contestZone.length} 問・本人初回記録 ${manualCore.length} 問のためサンプル不足で未評価。`,
        ),
      ],
      limitations,
    };
  }

  // Compute contest-based score component
  const contestRateComponent =
    contestZoneAcRate !== null
      ? contestZoneAcRate / benchmark.insight.targetContestAcRate
      : 0;
  const upperBonusComponent = Math.min(
    1.5,
    upperContestAc.length / benchmark.insight.targetUpperContestAcCount,
  );
  const contestScore = 100 * (0.7 * contestRateComponent + 0.3 * upperBonusComponent);

  // Compute manual self-AC score component
  const manualScore =
    manualSelfAcRate !== null
      ? 100 * (manualSelfAcRate / benchmark.insight.targetManualSelfAcRate)
      : 0;

  let combined: number;
  if (manualCore.length >= 3 && contestZone.length >= 3) {
    combined = 0.5 * manualScore + 0.5 * contestScore;
  } else if (manualCore.length >= benchmark.insight.minObservations && contestZone.length < 3) {
    combined = manualScore;
  } else {
    combined = contestScore;
  }

  const score = clampScore(combined);
  // Direct self-AC measurement requires sufficient manual study records; public contest AC alone is 'estimated'
  const isMeasured = manualCore.length >= 8;
  const status = isMeasured ? 'measured' : 'estimated';
  const confidence =
    isMeasured
      ? 'high'
      : totalObservations >= 12 && syncComplete
        ? 'medium'
        : 'low';

  const evidence = [
    makeEvidence(
      'insight_contest_rate',
      `本番対象帯（Diff ${contestMin}〜${contestMax}）AC率`,
      contestZone.length > 0
        ? `${formatPct(contestZoneAcRate)} (${contestZoneAc}/${contestZone.length}問)`
        : '記録なし',
      'observed',
      `目標暫定基準 ${formatPct(benchmark.insight.targetContestAcRate)} と比較（コンテスト開催中のACのみ集計）。`,
    ),
    makeEvidence(
      'insight_upper_ac',
      `上位難易度（Diff ${challengeThreshold}+）本番AC数`,
      `${upperContestAc.length} 問`,
      'inferred',
      `目標暫定基準 ${benchmark.insight.targetUpperContestAcCount} 問に対する到達度として間接推定に加味。`,
    ),
  ];

  if (manualCore.length > 0) {
    evidence.push(
      makeEvidence(
        'insight_manual_self',
        '本人記録の初回自力AC率',
        `${formatPct(manualSelfAcRate)} (${manualSelfAcCount}/${manualCore.length}問)`,
        'observed',
        '本人が「自力AC」と記録した初回演習結果を使用。',
      ),
    );
  }

  return {
    axis: 'insight',
    labelJa: '発想力',
    score,
    status,
    confidence,
    sampleSize: totalObservations,
    rawMetrics: {
      contestZoneAttempted: contestZone.length,
      contestZoneAc,
      contestZoneAcRate: contestZoneAcRate !== null ? Number(contestZoneAcRate.toFixed(3)) : null,
      upperContestAcCount: upperContestAc.length,
      challengeThreshold,
      manualFirstCount: manualCore.length,
      manualSelfAcCount,
      manualSelfAcRate: manualSelfAcRate !== null ? Number(manualSelfAcRate.toFixed(3)) : null,
    },
    evidence,
    limitations,
  };
}

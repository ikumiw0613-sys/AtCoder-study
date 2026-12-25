import { clampScore, formatPct, makeEvidence } from './evidence';
import type {
  AbilityScore,
  EvaluatedProblemRecord,
  TargetBenchmarkConfig,
} from './types';

/**
 * ④ 実装精度（Implementation）
 *
 * Evaluates accuracy of translating an intended approach into bug-free code:
 * - Denominator includes ALL attempted problems in the evaluation difficulty band (including unsolved!)
 *   so excluding unsolved problems cannot artificially inflate the score.
 * - Explicitly separates WA/RE (more often implementation/corner-case errors, though can also be logic)
 *   from TLE/MLE (often complexity/algorithm choice) with lower TLE penalty weight (0.35x).
 * - Clearly separates directly observed submission metrics from inferred implementation accuracy.
 */
export function evaluateImplementation(
  records: readonly EvaluatedProblemRecord[],
  benchmark: TargetBenchmarkConfig,
  syncComplete: boolean,
): AbilityScore {
  const limitations: string[] = [
    'WA には実装ミスだけでなく考察誤り・コーナーケース見落としも含まれるため、提出結果からの間接推定です。',
    'TLE/MLE は計算量設計や解法選択の要因が大きいため、WA/RE とは分離して低い重み（0.35倍）で扱っています。',
    '解けなかった挑戦問題（未AC）も分母に含め、AC済み問題のみの集計による過大評価を防いでいます。',
  ];
  if (!syncComplete) {
    limitations.push('公開提出履歴の同期が不完全なため、初回提出AC率・誤提出回数が不正確な可能性があります。');
  }

  const rangeMin = Math.max(0, benchmark.difficultyFloor);
  const rangeMax = benchmark.difficultyCoreMax + 250;

  const attemptedInRange = records.filter(
    (r) =>
      r.attemptedPublic &&
      r.difficulty !== null &&
      r.difficulty >= rangeMin &&
      r.difficulty <= rangeMax,
  );

  if (attemptedInRange.length === 0) {
    const anyAttemptAtAll = records.some((r) => r.attemptedPublic);
    return {
      axis: 'implementation',
      labelJa: '実装精度',
      score: null,
      status: anyAttemptAtAll ? 'insufficient' : 'unexperienced',
      confidence: 'none',
      sampleSize: 0,
      rawMetrics: {
        attemptedInRange: 0,
        acInRange: 0,
        firstSubAcCount: 0,
        unsolvedInRange: 0,
        avgWaReBeforeAc: null,
        avgTleBeforeAc: null,
      },
      evidence: [
        makeEvidence(
          'impl_none',
          `評価帯（Diff ${rangeMin}〜${rangeMax}）の挑戦問題数`,
          '0 問',
          'observed',
          '実装精度を評価するための対象難易度帯での提出履歴がありません。',
        ),
      ],
      limitations,
    };
  }

  if (attemptedInRange.length < benchmark.implementation.minAttemptedInRange) {
    return {
      axis: 'implementation',
      labelJa: '実装精度',
      score: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: attemptedInRange.length,
      rawMetrics: {
        attemptedInRange: attemptedInRange.length,
        acInRange: attemptedInRange.filter((r) => r.publicAc).length,
        firstSubAcCount: attemptedInRange.filter((r) => r.firstSubmissionAc).length,
        unsolvedInRange: attemptedInRange.filter((r) => !r.publicAc).length,
        avgWaReBeforeAc: null,
        avgTleBeforeAc: null,
      },
      evidence: [
        makeEvidence(
          'impl_low',
          `評価帯（Diff ${rangeMin}〜${rangeMax}）の挑戦問題数`,
          `${attemptedInRange.length} 問（最低 ${benchmark.implementation.minAttemptedInRange} 問必要）`,
          'observed',
          'サンプル不足のため未評価としています。',
        ),
      ],
      limitations,
    };
  }

  const acInRange = attemptedInRange.filter((r) => r.publicAc);
  const unsolvedInRange = attemptedInRange.filter((r) => !r.publicAc);
  const firstSubAcCount = attemptedInRange.filter((r) => r.firstSubmissionAc).length;

  // All-attempted first-submission AC rate (includes unsolved in denominator -> anti-inflation!)
  const effectiveFirstAcRate = firstSubAcCount / attemptedInRange.length;
  const acOnlyFirstAcRate = acInRange.length > 0 ? firstSubAcCount / acInRange.length : null;

  let totalWaReBeforeAc = 0;
  let totalTleBeforeAc = 0;
  for (const r of acInRange) {
    totalWaReBeforeAc += r.waReBeforeFirstAc ?? 0;
    totalTleBeforeAc += r.tleBeforeFirstAc ?? 0;
  }

  const avgWaReBeforeAc = acInRange.length > 0 ? totalWaReBeforeAc / acInRange.length : null;
  const avgTleBeforeAc = acInRange.length > 0 ? totalTleBeforeAc / acInRange.length : null;

  // Effective error friction across solved problems (WA/RE = 1.0, TLE/MLE = 0.35) + unsolved penalty
  const unsolvedRatio = unsolvedInRange.length / attemptedInRange.length;
  const weightedErrorAvg =
    avgWaReBeforeAc !== null
      ? avgWaReBeforeAc + (avgTleBeforeAc ?? 0) * 0.35 + unsolvedRatio * 1.5
      : 3.0;

  // Cleanliness: 1.0 when weightedErrorAvg === targetAcceptableWaReAvg, higher if cleaner, smoothly drops if noisier
  const cleanlinessRatio = Math.max(
    0,
    Math.min(
      1.35,
      1.25 - 0.25 * (weightedErrorAvg / benchmark.implementation.targetAcceptableWaReAvg),
    ),
  );
  const firstAcRatio = effectiveFirstAcRate / benchmark.implementation.targetFirstSubAcRate;

  const score = clampScore(100 * (0.6 * firstAcRatio + 0.4 * cleanlinessRatio));
  const confidence =
    attemptedInRange.length >= 20 && syncComplete
      ? 'medium'
      : 'low';

  return {
    axis: 'implementation',
    labelJa: '実装精度',
    score,
    status: 'estimated',
    confidence,
    sampleSize: attemptedInRange.length,
    rawMetrics: {
      rangeMin,
      rangeMax,
      attemptedInRange: attemptedInRange.length,
      acInRange: acInRange.length,
      unsolvedInRange: unsolvedInRange.length,
      firstSubAcCount,
      effectiveFirstAcRate: Number(effectiveFirstAcRate.toFixed(3)),
      acOnlyFirstAcRate: acOnlyFirstAcRate !== null ? Number(acOnlyFirstAcRate.toFixed(3)) : null,
      avgWaReBeforeAc: avgWaReBeforeAc !== null ? Number(avgWaReBeforeAc.toFixed(2)) : null,
      avgTleBeforeAc: avgTleBeforeAc !== null ? Number(avgTleBeforeAc.toFixed(2)) : null,
      weightedErrorAvg: Number(weightedErrorAvg.toFixed(2)),
    },
    evidence: [
      makeEvidence(
        'impl_first_ac_all',
        `初回提出AC率（未AC含む全挑戦ベース / Diff ${rangeMin}〜${rangeMax}）`,
        `${formatPct(effectiveFirstAcRate)} (${firstSubAcCount}/${attemptedInRange.length}問)`,
        'observed',
        `AC済みのみ基準では ${formatPct(acOnlyFirstAcRate)}（未AC ${unsolvedInRange.length} 問を分母に含めて過大評価を防止）。`,
      ),
      makeEvidence(
        'impl_ware_avg',
        'ACまでの平均 WA/RE 回数（TLE/MLE分離）',
        avgWaReBeforeAc !== null
          ? `WA/RE ${avgWaReBeforeAc.toFixed(2)}回 / TLE・MLE ${(avgTleBeforeAc ?? 0).toFixed(2)}回`
          : 'ACなし',
        'observed',
        `暫定基準（許容平均誤差 ${benchmark.implementation.targetAcceptableWaReAvg} 回）との相対比較から推定。`,
      ),
      makeEvidence(
        'impl_inferred',
        '実装精度スコア（間接推定）',
        `${score} 点`,
        'inferred',
        '初回提出AC率（重み60%）とWA/RE・未ACペナルティ指標（重み40%）から算出。',
      ),
    ],
    limitations,
  };
}

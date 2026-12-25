import { formatPct, makeEvidence } from '../evidence';
import { V2_CONFIG } from './config';
import {
  computeEffectiveSampleSize,
  computeRecencyMetrics,
  computeTimeWeight,
  estimateTopSupportLevel,
  weightedQuantile,
  type WeightedValue,
} from './stats';
import type {
  AbilityRating,
  ConfidenceLevel,
  ExtractedProblemEvidence,
  TagInclusionMode,
} from './types';

/**
 * ③ 応用力 内部レート（applicationRating）
 *
 * Target-independent estimation of upper-difficulty progression within categories
 * and resolution of confirmed independent multi-technique problems.
 * - Excludes `altTagIds` AND elementary scaffold / standard constituent pairs
 *   (e.g., bfs+shortest_path, dp+knapsack, combinatorics+modular) from multi-technique detection.
 * - Never extrapolates or guesses technique combinations when CSV role metadata is absent.
 */
export function evaluateApplicationV2(
  records: readonly ExtractedProblemEvidence[],
  nowEpochSecond: number,
  tagMode: TagInclusionMode,
): AbilityRating {
  const cfg = V2_CONFIG.application;
  const decayCfg = V2_CONFIG.timeDecay.application;
  const totalHistoryCount = records.filter((r) => r.anyAc).length;

  const limitations: string[] = [
    '独立した複数技法の組み合わせは、主解法・補助技法が分離された問題のみ対象とし、別解タグや単一技法の標準構成ペア（例: BFS+最短路、DP+ナップサック、組合せ+剰余）は除外しています。',
    '主解法・補助技法の区分がない自動推定・暫定タグ問題では、典型変形や複数技法の要否をCSVから確定できません。',
  ];

  const contributing = records.filter(
    (r) =>
      r.anyAc &&
      r.difficulty !== null &&
      r.tagWeight > 0 &&
      r.problem.categories.length > 0,
  );

  if (contributing.length === 0) {
    return {
      axis: 'application',
      labelJa: '応用力',
      rating: null,
      status: totalHistoryCount > 0 ? 'insufficient' : 'unexperienced',
      confidence: 'low',
      sampleSize: 0,
      effectiveSampleSize: 0,
      totalHistoryCount,
      recent90dShare: null,
      rawMetrics: {
        contributingAcCount: 0,
        progressedCategories: 0,
        independentMultiTechAc: 0,
        roleSeparatedAcCount: 0,
      },
      evidence: [
        makeEvidence(
          'a2_none',
          '評価に使用できたタグ・難易度付きAC数',
          '0 問',
          'observed',
          '応用力を評価するためのタグ・難易度付きAC問題がありません。',
        ),
      ],
      limitations,
    };
  }

  const catDiffs = new Map<string, WeightedValue[]>();
  const upperPool: WeightedValue[] = [];
  const allWeights: number[] = [];
  const datedWeights: Array<{ epochSecond: number | null; weight: number }> = [];

  let roleSeparatedAcCount = 0;
  let independentMultiTechAc = 0;
  let independentMultiTechWeight = 0;
  let verifiedCount = 0;

  for (const r of contributing) {
    const tW = computeTimeWeight(r.activityEpochSecond, nowEpochSecond, decayCfg);
    const baseW = tW * r.tagWeight;
    const boost = r.isIndependentMultiTechnique ? cfg.multiTechWeightBoost : 1.0;
    const w = baseW * boost;

    allWeights.push(w);
    datedWeights.push({ epochSecond: r.activityEpochSecond, weight: w });
    if (r.problem.classificationStatus === 'editorial_verified') verifiedCount += 1;

    if (r.hasRoleSeparatedTags) {
      roleSeparatedAcCount += 1;
      if (r.isIndependentMultiTechnique) {
        independentMultiTechAc += 1;
        independentMultiTechWeight += baseW;
      }
    }

    for (const cat of r.problem.categories) {
      const list = catDiffs.get(cat);
      const item: WeightedValue = { value: r.difficulty!, weight: baseW };
      if (list) list.push(item);
      else catDiffs.set(cat, [item]);
    }
    upperPool.push({ value: r.difficulty!, weight: w });
  }

  // Categories where user solved >= 2 problems (enabling within-category progression check)
  let progressedCategories = 0;
  let totalCategorySpread = 0;
  const catUpperLevels: WeightedValue[] = [];

  for (const entries of catDiffs.values()) {
    if (entries.length < 2) continue;
    const p25 = weightedQuantile(entries, 0.25);
    const p75 = weightedQuantile(entries, 0.75);
    if (p25 !== null && p75 !== null) {
      progressedCategories += 1;
      totalCategorySpread += Math.max(0, p75 - p25);
      catUpperLevels.push({
        value: p75,
        weight: Math.min(3.0, entries.reduce((acc, e) => acc + e.weight, 0)),
      });
    }
  }

  const nEff = computeEffectiveSampleSize(allWeights);
  const recency = computeRecencyMetrics(datedWeights, nowEpochSecond, V2_CONFIG.recentWindowDays);

  if (
    contributing.length < cfg.minProblems ||
    progressedCategories < cfg.minProgressedCategories ||
    nEff < cfg.minEffectiveSample
  ) {
    return {
      axis: 'application',
      labelJa: '応用力',
      rating: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: contributing.length,
      effectiveSampleSize: Number(nEff.toFixed(1)),
      totalHistoryCount,
      recent90dShare: recency.recentShare,
      rawMetrics: {
        contributingAcCount: contributing.length,
        progressedCategories,
        effectiveSampleSize: Number(nEff.toFixed(2)),
        independentMultiTechAc,
        roleSeparatedAcCount,
      },
      evidence: [
        makeEvidence(
          'a2_low',
          '複数問解決済み分野数・寄与AC数',
          `${progressedCategories} 分野 / ${contributing.length} 問（有効サンプル ${nEff.toFixed(1)}）`,
          'observed',
          `同分野での基礎→発展到達を確認するため最低 ${cfg.minProgressedCategories} 分野・${cfg.minProblems} 問（有効サンプル ${cfg.minEffectiveSample} 以上）が必要なため未評価。`,
        ),
      ],
      limitations,
    };
  }

  // Combine overall top-support applied difficulty (60%) + per-category upper-quartile level (40%)
  const topSupportApplied =
    estimateTopSupportLevel(
      upperPool,
      cfg.topSupportRatio,
      cfg.topSupportMinWeight,
      cfg.levelQuantile,
    ) ?? 0;
  const catUpperMedian = weightedQuantile(catUpperLevels, 0.65) ?? topSupportApplied;
  const baseAppliedLevel = 0.6 * topSupportApplied + 0.4 * catUpperMedian;

  // Smooth progression factor (rewards applying skills across multiple categories, not just 1)
  const progressionMultiplier =
    0.78 + 0.22 * (1 - Math.exp(-progressedCategories / 3.0));

  // Modest bonus for confirmed independent multi-technique resolutions
  const multiTechBonus =
    cfg.maxMultiTechBonusPts *
    (1 - Math.exp(-independentMultiTechWeight / cfg.multiTechBonusScale));

  const rating = Math.max(
    0,
    Math.round(baseAppliedLevel * progressionMultiplier + multiTechBonus),
  );

  const avgSpread = progressedCategories > 0 ? totalCategorySpread / progressedCategories : 0;
  const isStale =
    recency.weightedMeanAgeDays !== null &&
    recency.weightedMeanAgeDays > V2_CONFIG.staleAgeDaysForDowngrade;
  if (isStale) {
    limitations.push(
      `応用力データの加重平均経過日数が ${Math.round(recency.weightedMeanAgeDays!)} 日と古いため、信頼度を下げています。`,
    );
  }
  if (roleSeparatedAcCount < 3) {
    limitations.push(
      '主解法・補助技法が記録されたAC問題が少ないため、独立複数技法の実績は限定的です。',
    );
  }

  const isMeasured =
    tagMode === 'verified_only' &&
    contributing.length >= 10 &&
    independentMultiTechAc >= 3 &&
    !isStale;

  let confidence: ConfidenceLevel =
    nEff >= 16 && progressedCategories >= 4 && roleSeparatedAcCount >= 5
      ? 'high'
      : nEff >= 7 && progressedCategories >= 2
        ? 'medium'
        : 'low';
  if (isStale && confidence === 'high') confidence = 'medium';
  else if (isStale && confidence === 'medium') confidence = 'low';

  return {
    axis: 'application',
    labelJa: '応用力',
    rating,
    status: isMeasured ? 'measured' : 'estimated',
    confidence,
    sampleSize: contributing.length,
    effectiveSampleSize: Number(nEff.toFixed(1)),
    totalHistoryCount,
    recent90dShare: recency.recentShare,
    rawMetrics: {
      contributingAcCount: contributing.length,
      effectiveSampleSize: Number(nEff.toFixed(2)),
      verifiedAcCount: verifiedCount,
      progressedCategories,
      avgCategoryDifficultySpread: Math.round(avgSpread),
      topSupportApplied: Math.round(topSupportApplied),
      catUpperLevel: Math.round(catUpperMedian),
      independentMultiTechAc,
      roleSeparatedAcCount,
      multiTechBonus: Math.round(multiTechBonus),
      weightedMeanAgeDays:
        recency.weightedMeanAgeDays !== null ? Math.round(recency.weightedMeanAgeDays) : null,
    },
    evidence: [
      makeEvidence(
        'a2_progression',
        '同分野内の上位難度到達（基礎→発展）',
        `${progressedCategories} 分野（上位帯水準 Diff ${Math.round(baseAppliedLevel)} / 平均難度幅 +${Math.round(avgSpread)}）`,
        'observed',
        `寄与 ${contributing.length} 問（有効サンプル ${nEff.toFixed(1)}）から外れ値を抑えた上位水準を算出。`,
      ),
      makeEvidence(
        'a2_multitech',
        '独立した複数技法の組み合わせAC（標準構成ペア・別解除外）',
        `${independentMultiTechAc} 問（役割分離済みAC ${roleSeparatedAcCount} 問中）`,
        'observed',
        `独立複数技法ボーナス +${Math.round(multiTechBonus)}（直近90日比率 ${formatPct(recency.recentShare)}）。`,
      ),
    ],
    limitations,
  };
}

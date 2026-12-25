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
 * ① 知識力 内部レート（knowledgeRating）
 *
 * Target-independent estimator of the Difficulty level at which the user
 * demonstrates broad, repeated category/tag resolution.
 * - Long-term time decay (halfLife=240d, floor=0.45): knowledge does not vanish during breaks.
 * - Per-category top-support quantile prevents low-diff grinding from either inflating or dragging down mastery.
 * - Smooth breadth multiplier rewards multi-category balance over single-category bias.
 */
export function evaluateKnowledgeV2(
  records: readonly ExtractedProblemEvidence[],
  nowEpochSecond: number,
  tagMode: TagInclusionMode,
): AbilityRating {
  const cfg = V2_CONFIG.knowledge;
  const decayCfg = V2_CONFIG.timeDecay.knowledge;
  const totalHistoryCount = records.filter((r) => r.anyAc).length;

  const limitations: string[] = [
    '問題タグは代表解法であり、提出コードで実際にそのアルゴリズムを使用したとは断定できません。',
    '第三者由来で公開除外された問題（third_party_excluded）はタグ集計対象外です。',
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
      axis: 'knowledge',
      labelJa: '知識力',
      rating: null,
      status: totalHistoryCount > 0 ? 'insufficient' : 'unexperienced',
      confidence: 'low',
      sampleSize: 0,
      effectiveSampleSize: 0,
      totalHistoryCount,
      recent90dShare: null,
      rawMetrics: {
        contributingAcCount: 0,
        coveredCategories: 0,
        repeatedCategories: 0,
        distinctTags: 0,
      },
      evidence: [
        makeEvidence(
          'k2_none',
          '評価に使用できたタグ・難易度付きAC数',
          `0 問（全AC ${totalHistoryCount} 問中）`,
          'observed',
          tagMode === 'verified_only'
            ? '確認済みタグ（editorial_verified）付きACがありません。'
            : 'タグ・難易度が揃ったAC問題がありません。',
        ),
      ],
      limitations,
    };
  }

  const weights: number[] = [];
  const datedWeights: Array<{ epochSecond: number | null; weight: number }> = [];
  const catEntries = new Map<string, WeightedValue[]>();
  const tagMaxWeight = new Map<string, number>();
  let verifiedCount = 0;

  for (const r of contributing) {
    const tW = computeTimeWeight(r.activityEpochSecond, nowEpochSecond, decayCfg);
    const w = tW * r.tagWeight;
    weights.push(w);
    datedWeights.push({ epochSecond: r.activityEpochSecond, weight: w });
    if (r.problem.classificationStatus === 'editorial_verified') {
      verifiedCount += 1;
    }

    for (const cat of r.problem.categories) {
      const list = catEntries.get(cat);
      const item: WeightedValue = { value: r.difficulty!, weight: w };
      if (list) list.push(item);
      else catEntries.set(cat, [item]);
    }
    for (const tid of r.problem.tagIds) {
      tagMaxWeight.set(tid, Math.min(1.0, (tagMaxWeight.get(tid) ?? 0) + w * 0.5));
    }
  }

  const nEff = computeEffectiveSampleSize(weights);
  const recency = computeRecencyMetrics(datedWeights, nowEpochSecond, V2_CONFIG.recentWindowDays);
  const coveredCategories = catEntries.size;
  const repeatedCategories = Array.from(catEntries.values()).filter((list) => list.length >= 2).length;

  if (contributing.length < cfg.minProblems || nEff < cfg.minEffectiveSample) {
    return {
      axis: 'knowledge',
      labelJa: '知識力',
      rating: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: contributing.length,
      effectiveSampleSize: Number(nEff.toFixed(1)),
      totalHistoryCount,
      recent90dShare: recency.recentShare,
      rawMetrics: {
        contributingAcCount: contributing.length,
        effectiveSampleSize: Number(nEff.toFixed(2)),
        coveredCategories,
        repeatedCategories,
      },
      evidence: [
        makeEvidence(
          'k2_low',
          '評価に使用できたタグ・難易度付きAC数',
          `${contributing.length} 問（有効サンプル ${nEff.toFixed(1)}）`,
          'observed',
          `最低 ${cfg.minProblems} 問かつ有効サンプル ${cfg.minEffectiveSample} 以上が必要なため未評価としています。`,
        ),
      ],
      limitations,
    };
  }

  // Per-category stable mastery difficulty (outlier-resistant top-support quantile)
  const categoryLevels: Array<{ cat: string; level: number; support: number; count: number }> = [];
  let effectiveBreadth = 0;

  for (const [cat, entries] of catEntries.entries()) {
    const level =
      entries.length >= 3
        ? estimateTopSupportLevel(
            entries,
            cfg.topSupportRatio,
            Math.min(entries.length, 3.0),
            cfg.categoryLevelQuantile,
          )
        : weightedQuantile(entries, 0.5);

    if (level !== null) {
      const repeatDiscount = entries.length >= 2 ? 1.0 : 0.65;
      const support = Math.min(1.0, entries.length / 3.0) * repeatDiscount;
      categoryLevels.push({ cat, level, support, count: entries.length });
      effectiveBreadth += Math.min(1.0, entries.length / 2.5);
    }
  }

  // Depth: weighted average of top-5 (or all) mastered categories by level
  const sortedCats = [...categoryLevels].sort((a, b) => b.level - a.level);
  const topCats = sortedCats.slice(0, 6);
  const supportSum = topCats.reduce((acc, c) => acc + c.support, 0);
  const depthLevel =
    supportSum > 0
      ? topCats.reduce((acc, c) => acc + c.level * c.support, 0) / supportSum
      : 0;

  // Smooth breadth multiplier: 1 category ≈ 0.74, 4 categories ≈ 0.90, 8 categories ≈ 0.97
  const breadthMultiplier =
    0.65 + 0.35 * (1 - Math.exp(-effectiveBreadth / cfg.breadthDecayScale));

  // Modest tag-diversity bonus scaled by depthLevel so low-difficulty tags cannot inflate rating
  const effectiveDistinctTags = Array.from(tagMaxWeight.values()).reduce((a, b) => a + b, 0);
  const tagBonus =
    cfg.maxTagBonusPts *
    (1 - Math.exp(-effectiveDistinctTags / cfg.tagBonusScale)) *
    Math.min(1.2, depthLevel / 1200);

  const rating = Math.max(0, Math.round(depthLevel * breadthMultiplier + tagBonus));

  const unverifiedShare = 1 - verifiedCount / contributing.length;
  if (unverifiedShare > 0) {
    limitations.push(
      `寄与ACの ${formatPct(unverifiedShare)} は自動推定・暫定タグを含むため信頼度重み（0.4〜0.7）で調整しています。`,
    );
  }
  const isStale =
    recency.weightedMeanAgeDays !== null &&
    recency.weightedMeanAgeDays > V2_CONFIG.staleAgeDaysForDowngrade;
  if (isStale) {
    limitations.push(
      `評価データの加重平均経過日数が ${Math.round(recency.weightedMeanAgeDays!)} 日と古いため、信頼度を下げています（長期知識の下限重み ${decayCfg.floorWeight} は保持）。`,
    );
  }

  const isMeasured =
    tagMode === 'verified_only'
      ? contributing.length >= 12 && nEff >= 8 && !isStale
      : verifiedCount >= 12 && unverifiedShare <= 0.4 && nEff >= 10 && !isStale;

  let confidence: ConfidenceLevel =
    nEff >= 20 && repeatedCategories >= 4
      ? 'high'
      : nEff >= 8 && repeatedCategories >= 2
        ? 'medium'
        : 'low';
  if (isStale && confidence === 'high') confidence = 'medium';
  else if (isStale && confidence === 'medium') confidence = 'low';

  return {
    axis: 'knowledge',
    labelJa: '知識力',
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
      coveredCategories,
      repeatedCategories,
      effectiveBreadth: Number(effectiveBreadth.toFixed(2)),
      depthLevel: Math.round(depthLevel),
      breadthMultiplier: Number(breadthMultiplier.toFixed(3)),
      effectiveDistinctTags: Number(effectiveDistinctTags.toFixed(1)),
      weightedMeanAgeDays:
        recency.weightedMeanAgeDays !== null ? Math.round(recency.weightedMeanAgeDays) : null,
    },
    evidence: [
      makeEvidence(
        'k2_depth',
        '分野別の安定到達難易度（上位分野加重平均）',
        `約 Diff ${Math.round(depthLevel)}`,
        'observed',
        `寄与 ${contributing.length} 問（全AC ${totalHistoryCount} 問中・有効サンプル ${nEff.toFixed(1)}）から外れ値と低難度偏重を抑えて算出。`,
      ),
      makeEvidence(
        'k2_breadth',
        '習得分野の広さと複数問解決',
        `${coveredCategories} 分野（複数問AC ${repeatedCategories} 分野 / 補正係数 ${breadthMultiplier.toFixed(2)}）`,
        'inferred',
        '単一分野への偏りを抑え、複数分野で継続的に解けているほど高く評価します。',
      ),
      makeEvidence(
        'k2_recency',
        '直近90日重み比率・確認済みタグ比率',
        `直近90日 ${formatPct(recency.recentShare)} / 確認済み ${formatPct(verifiedCount / contributing.length)}`,
        'observed',
        `半減期 ${decayCfg.halfLifeDays} 日・長期下限 ${decayCfg.floorWeight} の連続減衰を適用。`,
      ),
    ],
    limitations,
  };
}

import { clampScore, formatPct, makeEvidence } from './evidence';
import type {
  AbilityScore,
  EvaluatedProblemRecord,
  TagInclusionMode,
  TargetBenchmarkConfig,
} from './types';

/**
 * ① 知識力（Knowledge）
 *
 * Evaluates breadth & repeated resolution across categories and tags,
 * weighted by difficulty relevance and classification confidence.
 * - Deduplicated per problem (repeat ACs on the same problem do not inflate).
 * - Saturates per category (grinding 1 category cannot reach 100 pts).
 * - Never claims a problem tag proves the user coded that exact algorithm.
 */
export function evaluateKnowledge(
  records: readonly EvaluatedProblemRecord[],
  benchmark: TargetBenchmarkConfig,
  tagMode: TagInclusionMode,
): AbilityScore {
  const limitations: string[] = [
    '問題カタログのタグは代表解法であり、提出コードで実際にそのアルゴリズムを使用したとは断定できません。',
    '第三者由来でライセンス未確認の分類（third_party_excluded）はタグ集計対象外です。',
  ];

  const eligibleAc = records.filter(
    (r) =>
      r.anyAc &&
      r.difficulty !== null &&
      r.tagWeight > 0 &&
      (r.problem.categories.length > 0 || r.problem.tagIds.length > 0),
  );

  if (eligibleAc.length === 0) {
    return {
      axis: 'knowledge',
      labelJa: '知識力',
      score: null,
      status: 'unexperienced',
      confidence: 'none',
      sampleSize: 0,
      rawMetrics: {
        eligibleTaggedAcCount: 0,
        verifiedAcCount: 0,
        coveredCategories: 0,
        repeatedCategories: 0,
        weightedTagBreadth: 0,
      },
      evidence: [
        makeEvidence(
          'knowledge_ac',
          '対象タグ付きAC問題数',
          '0 問',
          'observed',
          tagMode === 'verified_only'
            ? '確認済みタグ（editorial_verified）が付いたAC問題がありません。'
            : '難易度・タグが揃ったAC問題がありません。',
        ),
      ],
      limitations,
    };
  }

  const verifiedCount = eligibleAc.filter(
    (r) => r.problem.classificationStatus === 'editorial_verified',
  ).length;
  const unverifiedShare = 1 - verifiedCount / eligibleAc.length;

  // Per-category effective solved weight (difficulty-weighted * tagWeight)
  const categoryWeightSum = new Map<string, number>();
  const categoryRawCount = new Map<string, number>();
  // Per-tag max contribution (saturating per tag so spamming 1 tag does not explode breadth)
  const tagWeightSum = new Map<string, number>();

  for (const r of eligibleAc) {
    const contrib = r.difficultyRelevance * r.tagWeight;
    for (const cat of r.problem.categories) {
      categoryWeightSum.set(cat, (categoryWeightSum.get(cat) ?? 0) + contrib);
      categoryRawCount.set(cat, (categoryRawCount.get(cat) ?? 0) + 1);
    }
    for (const tid of r.problem.tagIds) {
      tagWeightSum.set(tid, (tagWeightSum.get(tid) ?? 0) + contrib);
    }
  }

  const coveredCategories = categoryRawCount.size;
  const repeatedCategories = Array.from(categoryRawCount.values()).filter((c) => c >= 2).length;

  // Category coverage: each category saturates at targetProblemsPerCategory (and rewards >=2 problems)
  let categoryScoreUnits = 0;
  for (const [cat, effWeight] of categoryWeightSum.entries()) {
    const rawCount = categoryRawCount.get(cat) ?? 0;
    const repeatFactor = rawCount >= 2 ? 1.0 : 0.65;
    const catProgress = Math.min(
      1.15,
      (effWeight / benchmark.knowledge.targetProblemsPerCategory) * repeatFactor,
    );
    categoryScoreUnits += catProgress;
  }
  const categoryCoverageRatio = categoryScoreUnits / benchmark.knowledge.targetCategoryCount;

  // Tag breadth: each distinct tag contributes up to 1.0 (saturating at 1.5 effective weight)
  let weightedTagBreadth = 0;
  for (const eff of tagWeightSum.values()) {
    weightedTagBreadth += Math.min(1.0, eff / 1.5);
  }
  const tagBreadthRatio = weightedTagBreadth / benchmark.knowledge.targetWeightedTagBreadth;

  if (eligibleAc.length < benchmark.knowledge.minEligibleAc) {
    return {
      axis: 'knowledge',
      labelJa: '知識力',
      score: null,
      status: 'insufficient',
      confidence: 'low',
      sampleSize: eligibleAc.length,
      rawMetrics: {
        eligibleTaggedAcCount: eligibleAc.length,
        verifiedAcCount: verifiedCount,
        coveredCategories,
        repeatedCategories,
        weightedTagBreadth: Number(weightedTagBreadth.toFixed(2)),
      },
      evidence: [
        makeEvidence(
          'knowledge_ac_low',
          '対象タグ付きAC問題数',
          `${eligibleAc.length} 問（最低 ${benchmark.knowledge.minEligibleAc} 問必要）`,
          'observed',
          `データ不足のため未評価としています（カバー大分類 ${coveredCategories} 分野）。`,
        ),
      ],
      limitations,
    };
  }

  const score = clampScore(100 * (0.65 * categoryCoverageRatio + 0.35 * tagBreadthRatio));

  if (unverifiedShare > 0) {
    limitations.push(
      `対象ACの ${formatPct(unverifiedShare)} は自動推定・暫定タグを含むため、信頼度重み（0.4〜0.7）を掛けて推定しています。`,
    );
  }

  const isMeasured =
    tagMode === 'verified_only'
      ? eligibleAc.length >= 10
      : verifiedCount >= 10 && unverifiedShare <= 0.4;
  const status = isMeasured ? 'measured' : 'estimated';
  const confidence =
    isMeasured && eligibleAc.length >= 15
      ? 'high'
      : eligibleAc.length >= 10
        ? 'medium'
        : 'low';

  return {
    axis: 'knowledge',
    labelJa: '知識力',
    score,
    status,
    confidence,
    sampleSize: eligibleAc.length,
    rawMetrics: {
      eligibleTaggedAcCount: eligibleAc.length,
      verifiedAcCount: verifiedCount,
      coveredCategories,
      repeatedCategories,
      categoryCoverageRatio: Number(categoryCoverageRatio.toFixed(3)),
      weightedTagBreadth: Number(weightedTagBreadth.toFixed(2)),
      tagBreadthRatio: Number(tagBreadthRatio.toFixed(3)),
    },
    evidence: [
      makeEvidence(
        'knowledge_categories',
        '大分類の網羅・複数解決実績',
        `${coveredCategories} 分野（うち複数問AC ${repeatedCategories} 分野）`,
        'observed',
        `難易度・タグ信頼度を加味した分野網羅率 ${formatPct(categoryCoverageRatio)}（目標 ${benchmark.knowledge.targetCategoryCount} 分野 × 各 ${benchmark.knowledge.targetProblemsPerCategory} 問相当）。`,
      ),
      makeEvidence(
        'knowledge_tags',
        '難易度重み付きタグ広がり',
        `${weightedTagBreadth.toFixed(1)} / 目標 ${benchmark.knowledge.targetWeightedTagBreadth}`,
        'inferred',
        `全 ${tagWeightSum.size} 種類のタグ付きAC問題から、低難易度偏重と単一タグ連打を抑えて算出。`,
      ),
      makeEvidence(
        'knowledge_verified_ratio',
        '確認済みタグ比率',
        `${verifiedCount} / ${eligibleAc.length} 問 (${formatPct(verifiedCount / eligibleAc.length)})`,
        'observed',
        `タグ利用モード: ${tagMode === 'verified_only' ? '確認済みタグのみ' : '信頼度重み付き'}。`,
      ),
    ],
    limitations,
  };
}

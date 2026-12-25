import type { CatalogProblem, ClassificationStatus, LoadedCatalog } from '../types';
import type { PersonalAnalysisResult, ProblemPerformance } from './analyze';
import type { ComparisonResult } from './compare';
import { getRatingTier } from './difficulty';

export type RecommendationSlotId = 'weakness' | 'stabilize' | 'step_up';

export interface RecommendationItem {
  slotId: RecommendationSlotId;
  slotLabelJa: string;
  /** Spoiler-free short purpose summary shown before solving */
  purposeSummary: string;
  problem: CatalogProblem;
  /** Detailed data-backed reason (may mention category/tags; collapsed by default for spoiler safety) */
  reasonDetail: string;
  /** Whether the user already tried this problem before (unsolved) */
  previouslyAttempted: boolean;
  /** Note shown if constraints had to be relaxed due to scarce candidates */
  relaxationNote: string | null;
}

export interface RecommendationResult {
  baseRatingUsed: number;
  baseRatingSource: 'official' | 'manual' | 'estimated_fallback' | 'default_beginner';
  items: RecommendationItem[];
  shortfallMessage: string | null;
}

const DEFAULT_BEGINNER_RATING = 400;

const TRUST_WEIGHT: Record<ClassificationStatus, number> = {
  editorial_verified: 30,
  editorial_auto: 22,
  statement_inferred: 18,
  statement_provisional: 8,
  third_party_provisional: 4,
  third_party_excluded: 0,
};

function isSolved(perf: ProblemPerformance | undefined): boolean {
  if (!perf) return false;
  return (
    perf.status === 'contest_ac' || perf.status === 'upsolve_ac' || perf.status === 'practice_ac'
  );
}

function extractContestNumber(contestName: string): number {
  const m = contestName.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

/**
 * Deterministic scoring for tie-breaking among valid candidates:
 * 1. Classification reliability (verified > auto/inferred > provisional > excluded)
 * 2. Proximity to ideal target difficulty
 * 3. Prefer relatively modern ABC problems (higher contest number, avoiding very old format quirks)
 * 4. Strict lexicographical tie-breaker on problemId for 100% reproducibility
 */
function pickBestCandidate(
  candidates: CatalogProblem[],
  idealDifficulty: number,
  preferPreviouslyAttempted: Map<string, boolean>,
): CatalogProblem | null {
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const aTried = preferPreviouslyAttempted.get(a.problemId) ? 1 : 0;
    const bTried = preferPreviouslyAttempted.get(b.problemId) ? 1 : 0;
    if (aTried !== bTried) return bTried - aTried;

    const aTrust = TRUST_WEIGHT[a.classificationStatus];
    const bTrust = TRUST_WEIGHT[b.classificationStatus];
    if (aTrust !== bTrust) return bTrust - aTrust;

    const aDist = Math.abs((a.displayDifficulty ?? idealDifficulty) - idealDifficulty);
    const bDist = Math.abs((b.displayDifficulty ?? idealDifficulty) - idealDifficulty);
    if (aDist !== bDist) return aDist - bDist;

    const aNum = extractContestNumber(a.contestName);
    const bNum = extractContestNumber(b.contestName);
    if (aNum !== bNum) return bNum - aNum;

    return a.problemId.localeCompare(b.problemId);
  });

  return sorted[0] ?? null;
}

interface CandidateFilter {
  minDiff: number;
  maxDiff: number;
  requiredCategory?: string;
  minTrust: number;
  relaxationNote: string | null;
}

function selectWithRelaxation(
  pool: CatalogProblem[],
  usedIds: Set<string>,
  idealDifficulty: number,
  tiers: CandidateFilter[],
  preferPreviouslyAttempted: Map<string, boolean>,
): { problem: CatalogProblem; relaxationNote: string | null } | null {
  for (const filter of tiers) {
    const matching = pool.filter((p) => {
      if (usedIds.has(p.problemId)) return false;
      if (p.displayDifficulty === null) return false;
      if (p.displayDifficulty < filter.minDiff || p.displayDifficulty > filter.maxDiff) {
        return false;
      }
      if (TRUST_WEIGHT[p.classificationStatus] < filter.minTrust) return false;
      if (filter.requiredCategory && !p.categories.includes(filter.requiredCategory)) {
        return false;
      }
      return true;
    });
    const best = pickBestCandidate(matching, idealDifficulty, preferPreviouslyAttempted);
    if (best) {
      return { problem: best, relaxationNote: filter.relaxationNote };
    }
  }
  return null;
}

export function recommendProblems(
  catalog: LoadedCatalog,
  analysis: PersonalAnalysisResult,
  comparison: ComparisonResult,
  officialRating: number | null = null,
  manualRating: number | null = null,
): RecommendationResult {
  const baseRatingSource: RecommendationResult['baseRatingSource'] =
    officialRating !== null
      ? 'official'
      : manualRating !== null
        ? 'manual'
        : analysis.estimatedRating !== null
          ? 'estimated_fallback'
          : 'default_beginner';
  const baseRating =
    officialRating ?? manualRating ?? analysis.estimatedRating ?? DEFAULT_BEGINNER_RATING;

  // Eligible pool: exists in catalog, NOT solved, and has a valid displayDifficulty
  const eligiblePool: CatalogProblem[] = [];
  const attemptedMap = new Map<string, boolean>();
  for (const problem of catalog.problems) {
    if (problem.displayDifficulty === null) continue;
    const perf = analysis.problemPerformances.get(problem.problemId);
    if (isSolved(perf)) continue;
    eligiblePool.push(problem);
    if (perf?.status === 'unsolved') {
      attemptedMap.set(problem.problemId, true);
    }
  }

  const usedIds = new Set<string>();
  const items: RecommendationItem[] = [];
  const emptyPrefer = new Map<string, boolean>();

  // --- Slot 1: 弱点克服 (Weakness Reinforcement) ---
  const topWeakness = comparison.priorityCategories[0] ?? null;
  const weaknessIdeal = baseRating;
  const weaknessTiers: CandidateFilter[] = [];
  if (topWeakness) {
    weaknessTiers.push(
      {
        minDiff: Math.max(0, baseRating - 150),
        maxDiff: baseRating + 150,
        requiredCategory: topWeakness.categoryId,
        minTrust: TRUST_WEIGHT.statement_inferred,
        relaxationNote: null,
      },
      {
        minDiff: Math.max(0, baseRating - 250),
        maxDiff: baseRating + 250,
        requiredCategory: topWeakness.categoryId,
        minTrust: TRUST_WEIGHT.statement_provisional,
        relaxationNote: '該当分野の候補が少ないため難易度幅・分類条件を少し緩和して選定しました。',
      },
      {
        minDiff: 0,
        maxDiff: 4000,
        requiredCategory: topWeakness.categoryId,
        minTrust: TRUST_WEIGHT.statement_provisional,
        relaxationNote: '適正難易度帯に該当分野の未AC問題がないため、全難易度から選定しました。',
      },
    );
  }
  // Fallback if no weakness category yet or all problems in weakness category are solved
  weaknessTiers.push(
    {
      minDiff: Math.max(0, baseRating - 150),
      maxDiff: baseRating + 150,
      minTrust: TRUST_WEIGHT.statement_inferred,
      relaxationNote: topWeakness
        ? `「${topWeakness.labelJa}」分野の未AC候補がなかったため、現在地付近の典型問題へ緩和しました。`
        : '十分な分野別データがまだないため、現在地付近の信頼性が高い未AC問題を選定しました。',
    },
    {
      minDiff: 0,
      maxDiff: 4000,
      minTrust: 0,
      relaxationNote: '未AC問題が限られているため、全未AC候補から最も近い難易度を選定しました。',
    },
  );

  const slot1 = selectWithRelaxation(
    eligiblePool,
    usedIds,
    weaknessIdeal,
    weaknessTiers,
    emptyPrefer,
  );
  if (slot1) {
    usedIds.add(slot1.problem.problemId);
    const matchesWeakness =
      topWeakness !== null && slot1.problem.categories.includes(topWeakness.categoryId);
    const reasonDetail =
      matchesWeakness && topWeakness
        ? comparison.mode === 'benchmark_comparison'
          ? `${comparison.scopeLabel}の「${topWeakness.labelJa}」関連問題で、目標レート帯との差が ${Math.round((topWeakness.rateGap ?? 0) * 100)}pt と大きいため推薦しました（${topWeakness.reason}）。`
          : `${comparison.scopeLabel}の「${topWeakness.labelJa}」関連問題が本人成績の中で優先強化候補 1 位（${topWeakness.reason}）のため推薦しました。`
        : `現在地（${baseRating} 相当）付近の未AC問題として、弱点発見と基礎固めのために推薦しました。`;

    items.push({
      slotId: 'weakness',
      slotLabelJa: '1. 弱点克服',
      purposeSummary: '現在の優先強化テーマに取り組む1問（分野名はネタバレ防止のため非表示）',
      problem: slot1.problem,
      reasonDetail,
      previouslyAttempted: attemptedMap.get(slot1.problem.problemId) === true,
      relaxationNote: slot1.relaxationNote,
    });
  }

  // --- Slot 2: 得点安定化 (Score Stabilization) ---
  // Look for a difficulty band at or slightly below current rating where contest misses or unsolved attempts exist
  const candidateStabilizeBands = analysis.byDifficultyBand
    .filter((b) => {
      const bandMid =
        b.id === '0-399'
          ? 200
          : b.id === '400-799'
            ? 600
            : b.id === '800-1199'
              ? 1000
              : b.id === '1200-1599'
                ? 1400
                : b.id === '1600-1999'
                  ? 1800
                  : 2200;
      return bandMid <= baseRating + 200;
    })
    .filter((b) => b.contestAttemptedCount > b.contestAcCount || b.unsolvedCount > 0)
    .sort((a, b) => {
      const aMiss = a.contestAttemptedCount - a.contestAcCount + a.unsolvedCount;
      const bMiss = b.contestAttemptedCount - b.contestAcCount + b.unsolvedCount;
      return bMiss - aMiss;
    });

  const missedBand = candidateStabilizeBands[0] ?? null;
  const stabilizeIdeal = Math.max(100, baseRating - 150);
  const stabilizeMin = Math.max(0, baseRating - 350);
  const stabilizeMax = baseRating + 50;

  const slot2 = selectWithRelaxation(
    eligiblePool,
    usedIds,
    stabilizeIdeal,
    [
      {
        minDiff: stabilizeMin,
        maxDiff: stabilizeMax,
        minTrust: TRUST_WEIGHT.statement_inferred,
        relaxationNote: null,
      },
      {
        minDiff: Math.max(0, stabilizeMin - 200),
        maxDiff: stabilizeMax + 150,
        minTrust: TRUST_WEIGHT.statement_provisional,
        relaxationNote: '安定化帯の候補が少ないため難易度範囲を少し広げて選定しました。',
      },
      {
        minDiff: 0,
        maxDiff: 4000,
        minTrust: 0,
        relaxationNote: '未AC問題が限られているため、全未AC候補から選定しました。',
      },
    ],
    attemptedMap, // Prefer retrying an unsolved attempted problem in this band if available
  );

  if (slot2) {
    usedIds.add(slot2.problem.problemId);
    const wasTried = attemptedMap.get(slot2.problem.problemId) === true;
    const reasonDetail = wasTried
      ? `Difficulty ${slot2.problem.displayDifficulty} の問題は過去に提出したものの未ACのまま残っているため、確実な得点力定着に向けてリベンジ問題として推薦しました。`
      : missedBand
        ? `${missedBand.labelJa} 帯で本番取りこぼし（本番AC ${missedBand.contestAcCount}/${missedBand.contestAttemptedCount}）や未AC（${missedBand.unsolvedCount}問）が見られるため、現在地（${baseRating} 相当）で確実に解き切りたい Difficulty ${slot2.problem.displayDifficulty} の未AC問題を推薦しました。`
        : `現在地（${baseRating} 相当）で確実に得点源にしたい難易度帯（Difficulty ${stabilizeMin}〜${stabilizeMax}）の未AC問題として推薦しました。`;

    items.push({
      slotId: 'stabilize',
      slotLabelJa: '2. 得点安定化',
      purposeSummary: wasTried
        ? '過去に挑戦して未ACだった実力圏の問題を確実に仕留める1問'
        : '現在の実力で確実に得点したい難易度帯を安定させる1問',
      problem: slot2.problem,
      reasonDetail,
      previouslyAttempted: wasTried,
      relaxationNote: slot2.relaxationNote,
    });
  }

  // --- Slot 3: ステップアップ (Step Up) ---
  const tier = getRatingTier(baseRating);
  const stepUpMin = baseRating + 100;
  const stepUpMax = baseRating + 350;
  const stepUpIdeal = baseRating + 200;

  const slot3 = selectWithRelaxation(
    eligiblePool,
    usedIds,
    stepUpIdeal,
    [
      {
        minDiff: stepUpMin,
        maxDiff: stepUpMax,
        minTrust: TRUST_WEIGHT.statement_inferred,
        relaxationNote: null,
      },
      {
        minDiff: baseRating + 50,
        maxDiff: baseRating + 500,
        minTrust: TRUST_WEIGHT.statement_provisional,
        relaxationNote: 'ステップアップ帯の候補が少ないため難易度範囲を少し広げて選定しました。',
      },
      {
        minDiff: 0,
        maxDiff: 4000,
        minTrust: 0,
        relaxationNote: '上位難易度の未AC候補が少ないため、残存する未AC問題から選定しました。',
      },
    ],
    emptyPrefer,
  );

  if (slot3) {
    usedIds.add(slot3.problem.problemId);
    const nextColorNote =
      tier.nextTierLabelJa && tier.nextTierMinRating !== null
        ? `次の色（${tier.nextTierLabelJa}: ${tier.nextTierMinRating}+）を見据え、`
        : '';
    const reasonDetail = `${nextColorNote}現在地（${baseRating} 相当）より少し高い難易度帯（Difficulty ${stepUpMin}〜${stepUpMax}）から、挑戦価値の高い未AC問題（Difficulty ${slot3.problem.displayDifficulty}）を推薦しました。`;

    items.push({
      slotId: 'step_up',
      slotLabelJa: '3. ステップアップ',
      purposeSummary: '現在の実力より少し高い難易度に挑戦する1問',
      problem: slot3.problem,
      reasonDetail,
      previouslyAttempted: attemptedMap.get(slot3.problem.problemId) === true,
      relaxationNote: slot3.relaxationNote,
    });
  }

  const shortfallMessage =
    items.length === 0
      ? '推薦できる未AC問題（難易度設定あり）がカタログ内に見つかりませんでした。'
      : items.length < 3
        ? `条件を満たす未AC問題が ${items.length} 問しか残っていないため、${items.length} 問のみ表示しています。`
        : null;

  return {
    baseRatingUsed: baseRating,
    baseRatingSource,
    items,
    shortfallMessage,
  };
}

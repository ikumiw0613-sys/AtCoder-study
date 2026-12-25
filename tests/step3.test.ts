import { describe, expect, it } from 'vitest';
import { analyzeUserPerformance } from '../src/domain/analyze';
import { compareWithTarget, type BenchmarksPayload } from '../src/domain/compare';
import type { CachedSubmission, CatalogProblem, ContestInfo, LoadedCatalog } from '../src/types';

function buildFixtureCatalog(): LoadedCatalog {
  const problems: CatalogProblem[] = [];
  // 10 DP problems at diff 950 and 10 データ構造 problems at diff 950
  for (let i = 1; i <= 10; i++) {
    problems.push({
      problemId: `abc30${i}_c`,
      contestId: `abc30${i}`,
      contestName: `ABC30${i}`,
      problemIndex: 'C',
      title: `DP Problem ${i}`,
      rawDifficulty: 950,
      displayDifficulty: 950,
      classificationStatus: 'editorial_verified',
      categories: ['DP'],
      tagIds: ['dp'],
      officialUrl: `https://atcoder.jp/contests/abc30${i}/tasks/abc30${i}_c`,
    });
    problems.push({
      problemId: `abc30${i}_d`,
      contestId: `abc30${i}`,
      contestName: `ABC30${i}`,
      problemIndex: 'D',
      title: `DS Problem ${i}`,
      rawDifficulty: 950,
      displayDifficulty: 950,
      classificationStatus: 'editorial_verified',
      categories: ['データ構造'],
      tagIds: ['segment_tree'],
      officialUrl: `https://atcoder.jp/contests/abc30${i}/tasks/abc30${i}_d`,
    });
  }
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      contestCount: 10,
      contestRange: 'ABC301..ABC310',
      totalProblems: problems.length,
      taggedProblems: problems.length,
      excludedThirdPartyCount: 0,
      missingDifficultyCount: 0,
      includesThirdPartyTags: false,
    },
    problems,
    problemById: new Map(problems.map((p) => [p.problemId, p])),
    categories: [
      { id: 'DP', labelJa: 'DP', problemCount: 10 },
      { id: 'データ構造', labelJa: 'データ構造', problemCount: 10 },
    ],
    tags: {
      dp: { id: 'dp', labelJa: '動的計画法', categories: ['DP'], problemCount: 10 },
      segment_tree: {
        id: 'segment_tree',
        labelJa: 'Segment Tree',
        categories: ['データ構造'],
        problemCount: 10,
      },
    },
  };
}

describe('Step 3: target rating benchmark comparison and fallback', () => {
  const catalog = buildFixtureCatalog();
  const contests: ContestInfo[] = Array.from({ length: 10 }, (_, idx) => ({
    id: `abc30${idx + 1}`,
    startEpochSecond: 1700000000 + idx * 604800,
    durationSecond: 6000,
    title: `ABC30${idx + 1}`,
  }));

  // User solves 45% (4/9 -> 44%) of DP, and 20% (2/10) of データ構造 in-contest
  const submissions: CachedSubmission[] = [];
  let subId = 1;
  for (let i = 1; i <= 10; i++) {
    const start = contests[i - 1]!.startEpochSecond;
    // DP: 4 AC, 6 WA (40%)
    submissions.push({
      submissionId: subId++,
      problemId: `abc30${i}_c`,
      contestId: `abc30${i}`,
      epochSecond: start + 1000,
      result: i <= 4 ? 'AC' : 'WA',
    });
    // データ構造: 2 AC, 8 WA (20%)
    submissions.push({
      submissionId: subId++,
      problemId: `abc30${i}_d`,
      contestId: `abc30${i}`,
      epochSecond: start + 2000,
      result: i <= 2 ? 'AC' : 'WA',
    });
  }

  it('prioritizes larger gap vs target cohort (DP -35pt) over lower raw rate with small gap (データ構造 -5pt)', () => {
    const analysis = analyzeUserPerformance({
      catalog,
      submissions,
      contests,
      manualRating: 1000,
    });

    const benchmark: BenchmarksPayload = {
      meta: {
        schemaVersion: 1,
        generatedAt: '2026-01-01T00:00:00Z',
        status: 'available',
        reason: null,
        isSynthetic: false,
      },
      cohorts: [
        {
          id: 'green_to_cyan',
          labelJa: '緑 → 水色（1200+）',
          fromTier: 'green',
          toTier: 'cyan',
          targetRating: 1200,
          problemIndices: ['C', 'D', 'E'],
          priorContestsPerUser: 20,
          sampleUsers: 10,
          uniqueContests: 30,
          uniqueProblems: 60,
          totalUserProblemPairs: 600,
          byDifficultyBand: [
            {
              id: '800-1199',
              userCount: 10,
              uniqueProblemCount: 25,
              pairCount: 200,
              contestAcRate: 0.72,
              macroContestAcRate: 0.72,
              appearanceRate: 0.4,
              upsolveRateAfterMiss: 0.5,
            },
          ],
          byCategory: [
            {
              id: 'DP',
              userCount: 10,
              uniqueProblemCount: 12,
              pairCount: 120,
              contestAcRate: 0.75,
              macroContestAcRate: 0.75,
              appearanceRate: 0.25,
              upsolveRateAfterMiss: 0.6,
            },
            {
              id: 'データ構造',
              userCount: 10,
              uniqueProblemCount: 10,
              pairCount: 90,
              contestAcRate: 0.25,
              macroContestAcRate: 0.25,
              appearanceRate: 0.15,
              upsolveRateAfterMiss: 0.4,
            },
          ],
          byTag: [],
        },
      ],
    };

    const result = compareWithTarget(analysis, benchmark, 1710000000);
    expect(result.mode).toBe('benchmark_comparison');
    expect(result.hasSufficientData).toBe(true);
    expect(result.priorityCategories[0]?.categoryId).toBe('DP');
    expect(result.priorityCategories[0]?.rateGap).toBeCloseTo(-0.35, 2);
    expect(result.priorityCategories[1]?.categoryId).toBe('データ構造');
    expect(result.priorityCategories[1]?.rateGap).toBeCloseTo(-0.05, 2);
  });

  it('falls back cleanly to personal analysis when benchmarks are unavailable or null', () => {
    const analysis = analyzeUserPerformance({
      catalog,
      submissions,
      contests,
      manualRating: 1000,
    });
    const unavailableBench: BenchmarksPayload = {
      meta: {
        schemaVersion: 1,
        generatedAt: '2026-01-01T00:00:00Z',
        status: 'unavailable',
        reason: 'robots.txt 制限により未収集',
        isSynthetic: false,
      },
      cohorts: [],
    };

    const res = compareWithTarget(analysis, unavailableBench);
    expect(res.mode).toBe('personal_fallback');
    expect(res.cohort).toBeNull();
    expect(res.unavailableReason).toContain('robots.txt');
    expect(res.hasSufficientData).toBe(true);
    expect(res.priorityCategories[0]?.categoryId).toBe('データ構造');
  });

  it('does not force a ranking when sample size is insufficient or submissions are empty', () => {
    const emptyAnalysis = analyzeUserPerformance({
      catalog,
      submissions: [],
      contests,
      manualRating: 1000,
    });
    const res = compareWithTarget(emptyAnalysis, null);
    expect(res.hasSufficientData).toBe(false);
    expect(res.priorityCategories).toHaveLength(0);
    expect(res.insufficientCategories.length).toBeGreaterThan(0);
  });
});

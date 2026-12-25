import { describe, expect, it } from 'vitest';
import { analyzeUserPerformance } from '../src/domain/analyze';
import { compareWithTarget } from '../src/domain/compare';
import { recommendProblems } from '../src/domain/recommend';
import type { CachedSubmission, CatalogProblem, ContestInfo, LoadedCatalog } from '../src/types';

function makeProblem(
  problemId: string,
  contestName: string,
  problemIndex: string,
  displayDifficulty: number | null,
  categories: string[],
  classificationStatus: CatalogProblem['classificationStatus'] = 'editorial_verified',
): CatalogProblem {
  return {
    problemId,
    contestId: contestName.toLowerCase(),
    contestName,
    problemIndex,
    title: `Title ${problemId}`,
    rawDifficulty: displayDifficulty,
    displayDifficulty,
    classificationStatus,
    categories,
    tagIds: categories.length > 0 ? ['dp'] : [],
    officialUrl: `https://atcoder.jp/contests/${contestName.toLowerCase()}/tasks/${problemId}`,
  };
}

function makeCatalog(problems: CatalogProblem[]): LoadedCatalog {
  const catMap = new Map<string, number>();
  for (const p of problems) {
    for (const c of p.categories) catMap.set(c, (catMap.get(c) ?? 0) + 1);
  }
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      contestCount: problems.length,
      contestRange: 'ABC300..ABC400',
      totalProblems: problems.length,
      taggedProblems: problems.filter((p) => p.tagIds.length > 0).length,
      excludedThirdPartyCount: 0,
      missingDifficultyCount: problems.filter((p) => p.displayDifficulty === null).length,
      includesThirdPartyTags: false,
    },
    problems,
    problemById: new Map(problems.map((p) => [p.problemId, p])),
    categories: Array.from(catMap.entries()).map(([id, problemCount]) => ({
      id,
      labelJa: id,
      problemCount,
    })),
    tags: {
      dp: { id: 'dp', labelJa: '動的計画法', categories: ['DP'], problemCount: problems.length },
    },
  };
}

describe('Step 4: problem recommendation engine', () => {
  const contests: ContestInfo[] = [
    { id: 'abc350', startEpochSecond: 1700000000, durationSecond: 6000, title: 'ABC350' },
  ];

  it('recommends 3 unique, unsolved problems with known difficulty and deterministic ordering', () => {
    const problems: CatalogProblem[] = [
      // Already AC'd -> must be excluded
      makeProblem('abc350_a', 'ABC350', 'A', 900, ['DP']),
      // Missing difficulty -> must be excluded
      makeProblem('abc350_x', 'ABC350', 'C', null, ['DP']),
      // Candidate for Slot 1 (weakness DP near 1000)
      makeProblem('abc351_d', 'ABC351', 'D', 1010, ['DP'], 'editorial_verified'),
      // Lower trust duplicate diff -> should lose to editorial_verified
      makeProblem('abc352_d', 'ABC352', 'D', 1010, ['DP'], 'statement_provisional'),
      // Candidate for Slot 2 (stabilize near 850, previously attempted & unsolved)
      makeProblem('abc350_c', 'ABC350', 'C', 860, ['探索'], 'editorial_auto'),
      // Candidate for Slot 3 (step up 1100..1350)
      makeProblem('abc360_e', 'ABC360', 'E', 1210, ['グラフ・木'], 'editorial_verified'),
    ];
    const catalog = makeCatalog(problems);
    const submissions: CachedSubmission[] = [
      {
        submissionId: 1,
        problemId: 'abc350_a',
        contestId: 'abc350',
        epochSecond: 1700001000,
        result: 'AC',
      },
      {
        submissionId: 2,
        problemId: 'abc350_c',
        contestId: 'abc350',
        epochSecond: 1700002000,
        result: 'WA',
      },
    ];

    const analysis = analyzeUserPerformance({ catalog, submissions, contests, manualRating: 1000 });
    const comparison = compareWithTarget(analysis, null);
    const rec1 = recommendProblems(catalog, analysis, comparison, 1000, null);
    const rec2 = recommendProblems(catalog, analysis, comparison, 1000, null);

    expect(rec1.items).toHaveLength(3);
    expect(rec1.shortfallMessage).toBeNull();
    // Strictly deterministic
    expect(rec1.items.map((i) => i.problem.problemId)).toEqual(
      rec2.items.map((i) => i.problem.problemId),
    );
    // No duplicates
    const ids = rec1.items.map((i) => i.problem.problemId);
    expect(new Set(ids).size).toBe(3);
    // Excluded AC'd and null difficulty
    expect(ids).not.toContain('abc350_a');
    expect(ids).not.toContain('abc350_x');
    // Slot 1 picked verified over provisional
    expect(rec1.items[0]?.slotId).toBe('weakness');
    expect(rec1.items[0]?.problem.problemId).toBe('abc351_d');
    // Slot 2 prioritized previously attempted unsolved problem in stabilize range
    expect(rec1.items[1]?.slotId).toBe('stabilize');
    expect(rec1.items[1]?.problem.problemId).toBe('abc350_c');
    expect(rec1.items[1]?.previouslyAttempted).toBe(true);
    // Slot 3 picked step-up problem
    expect(rec1.items[2]?.slotId).toBe('step_up');
    expect(rec1.items[2]?.problem.problemId).toBe('abc360_e');
  });

  it('handles fewer than 3 eligible candidates honestly without duplicating or returning AC problems', () => {
    const problems: CatalogProblem[] = [
      makeProblem('abc350_a', 'ABC350', 'A', 500, ['基礎']),
      makeProblem('abc350_b', 'ABC350', 'B', 600, ['探索']),
      makeProblem('abc350_c', 'ABC350', 'C', 700, ['DP']),
    ];
    const catalog = makeCatalog(problems);
    // User solved 2 of the 3 problems; only 1 unsolved remains
    const submissions: CachedSubmission[] = [
      {
        submissionId: 1,
        problemId: 'abc350_a',
        contestId: 'abc350',
        epochSecond: 1700001000,
        result: 'AC',
      },
      {
        submissionId: 2,
        problemId: 'abc350_b',
        contestId: 'abc350',
        epochSecond: 1700002000,
        result: 'AC',
      },
    ];

    const analysis = analyzeUserPerformance({ catalog, submissions, contests, manualRating: 600 });
    const comparison = compareWithTarget(analysis, null);
    const rec = recommendProblems(catalog, analysis, comparison, 600, null);

    expect(rec.items).toHaveLength(1);
    expect(rec.items[0]?.problem.problemId).toBe('abc350_c');
    expect(rec.shortfallMessage).toMatch(/1 問のみ/);
  });

  it('returns 0 items with clear message when all catalog problems are solved', () => {
    const problems = [makeProblem('abc350_a', 'ABC350', 'A', 500, ['基礎'])];
    const catalog = makeCatalog(problems);
    const submissions: CachedSubmission[] = [
      {
        submissionId: 1,
        problemId: 'abc350_a',
        contestId: 'abc350',
        epochSecond: 1700001000,
        result: 'AC',
      },
    ];
    const analysis = analyzeUserPerformance({ catalog, submissions, contests, manualRating: 600 });
    const comparison = compareWithTarget(analysis, null);
    const rec = recommendProblems(catalog, analysis, comparison, 600, null);

    expect(rec.items).toHaveLength(0);
    expect(rec.shortfallMessage).toMatch(/見つかりませんでした/);
  });
});

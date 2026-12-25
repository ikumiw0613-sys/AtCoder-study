import { describe, expect, it } from 'vitest';
import {
  analyzeUserPerformance,
  formatDateJst,
  formatDateTimeJst,
  isInContestWindow,
} from '../src/domain/analyze';
import type { CachedSubmission, CatalogProblem, ContestInfo, LoadedCatalog } from '../src/types';

function makeProblem(overrides: Partial<CatalogProblem> & { problemId: string }): CatalogProblem {
  return {
    contestId: 'abc300',
    contestName: 'ABC300',
    problemIndex: 'C',
    title: 'Sample Problem',
    rawDifficulty: 900,
    displayDifficulty: 900,
    classificationStatus: 'editorial_verified',
    categories: ['DP'],
    tagIds: ['dp'],
    officialUrl: `https://atcoder.jp/contests/abc300/tasks/${overrides.problemId}`,
    ...overrides,
  };
}

function makeCatalog(problems: CatalogProblem[]): LoadedCatalog {
  const catCounts = new Map<string, number>();
  const tags: LoadedCatalog['tags'] = {};
  for (const p of problems) {
    for (const c of p.categories) catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    for (const t of p.tagIds) {
      tags[t] = {
        id: t,
        labelJa: t,
        categories: p.categories,
        problemCount: (tags[t]?.problemCount ?? 0) + 1,
      };
    }
  }
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      contestCount: 1,
      contestRange: 'ABC300..ABC300',
      totalProblems: problems.length,
      taggedProblems: problems.filter((p) => p.tagIds.length > 0).length,
      excludedThirdPartyCount: problems.filter(
        (p) => p.classificationStatus === 'third_party_excluded',
      ).length,
      missingDifficultyCount: problems.filter((p) => p.displayDifficulty === null).length,
      includesThirdPartyTags: false,
    },
    problems,
    problemById: new Map(problems.map((p) => [p.problemId, p])),
    categories: Array.from(catCounts.entries()).map(([id, problemCount]) => ({
      id,
      labelJa: id,
      problemCount,
    })),
    tags,
  };
}

describe('Step 2: contest window boundaries and JST formatting', () => {
  const contest: ContestInfo = {
    id: 'abc300',
    startEpochSecond: 1700000000,
    durationSecond: 6000,
    title: 'ABC300',
  };

  it('treats [start, start + duration) as in-contest and boundaries accurately', () => {
    expect(isInContestWindow(1700000000 - 1, contest)).toBe(false);
    expect(isInContestWindow(1700000000, contest)).toBe(true);
    expect(isInContestWindow(1700000000 + 5999, contest)).toBe(true);
    expect(isInContestWindow(1700000000 + 6000, contest)).toBe(false);
  });

  it('formats unix epoch timestamps in JST (UTC+9)', () => {
    // 2024-01-01 15:30:00 UTC -> 2024-01-02 00:30 JST
    const epoch = Date.UTC(2024, 0, 1, 15, 30, 0) / 1000;
    expect(formatDateJst(epoch)).toBe('2024-01-02');
    expect(formatDateTimeJst(epoch)).toBe('2024-01-02 00:30');
  });
});

describe('Step 2: personal performance analysis', () => {
  const contests: ContestInfo[] = [
    { id: 'abc300', startEpochSecond: 1700000000, durationSecond: 6000, title: 'ABC300' },
    { id: 'abc301', startEpochSecond: 1700600000, durationSecond: 6000, title: 'ABC301' },
  ];

  it('classifies contest_ac, upsolve_ac, practice_ac, unsolved, and unsubmitted with participation status', () => {
    const catalog = makeCatalog([
      makeProblem({
        problemId: 'abc300_a',
        problemIndex: 'A',
        displayDifficulty: 100,
        categories: ['基礎'],
        tagIds: ['basic_implementation'],
      }),
      makeProblem({
        problemId: 'abc300_b',
        problemIndex: 'B',
        displayDifficulty: 500,
        categories: ['探索'],
        tagIds: ['complete_search'],
      }),
      makeProblem({
        problemId: 'abc300_c',
        problemIndex: 'C',
        displayDifficulty: 900,
        categories: ['DP'],
        tagIds: ['dp'],
      }),
      makeProblem({
        problemId: 'abc300_d',
        problemIndex: 'D',
        displayDifficulty: 1100,
        categories: ['数学'],
        tagIds: ['primes'],
      }),
      makeProblem({
        problemId: 'abc300_e',
        problemIndex: 'E',
        displayDifficulty: 1300,
        categories: ['DP'],
        tagIds: ['dp'],
      }),
      makeProblem({
        problemId: 'abc301_a',
        contestId: 'abc301',
        contestName: 'ABC301',
        problemIndex: 'A',
        displayDifficulty: 100,
        categories: ['基礎'],
        tagIds: ['basic_implementation'],
      }),
    ]);

    const submissions: CachedSubmission[] = [
      // abc300_a: 2 WAs then AC in-contest -> contest_ac (nonAcBeforeFirstAc = 2)
      {
        submissionId: 1,
        problemId: 'abc300_a',
        contestId: 'abc300',
        epochSecond: 1700000100,
        result: 'WA',
      },
      {
        submissionId: 2,
        problemId: 'abc300_a',
        contestId: 'abc300',
        epochSecond: 1700000200,
        result: 'WA',
      },
      {
        submissionId: 3,
        problemId: 'abc300_a',
        contestId: 'abc300',
        epochSecond: 1700000300,
        result: 'AC',
      },
      // Duplicate submissionId should be deduplicated
      {
        submissionId: 3,
        problemId: 'abc300_a',
        contestId: 'abc300',
        epochSecond: 1700000300,
        result: 'AC',
      },
      // abc300_b: WA in-contest, AC after contest -> upsolve_ac
      {
        submissionId: 4,
        problemId: 'abc300_b',
        contestId: 'abc300',
        epochSecond: 1700001000,
        result: 'WA',
      },
      {
        submissionId: 5,
        problemId: 'abc300_b',
        contestId: 'abc300',
        epochSecond: 1700007000,
        result: 'AC',
      },
      // abc300_c: first submitted after contest -> practice_ac
      {
        submissionId: 6,
        problemId: 'abc300_c',
        contestId: 'abc300',
        epochSecond: 1700010000,
        result: 'AC',
      },
      // abc300_d: only WA after contest -> unsolved
      {
        submissionId: 7,
        problemId: 'abc300_d',
        contestId: 'abc300',
        epochSecond: 1700020000,
        result: 'TLE',
      },
      // abc300_e: no submissions, but user participated in abc300 -> unsubmitted + participated
      // abc301_a: no submissions, abc301 not participated -> unsubmitted + unknown (or not_participated if explicit list)
    ];

    const res = analyzeUserPerformance({ catalog, submissions, contests });
    expect(res.overall.attemptedCount).toBe(4);
    expect(res.overall.solvedCount).toBe(3);
    expect(res.overall.contestAcCount).toBe(1);
    expect(res.overall.upsolveAcCount).toBe(1);
    expect(res.overall.practiceAcCount).toBe(1);
    expect(res.overall.unsolvedCount).toBe(1);

    const pA = res.problemPerformances.get('abc300_a')!;
    expect(pA.status).toBe('contest_ac');
    expect(pA.totalSubmissions).toBe(3);
    expect(pA.nonAcBeforeFirstAc).toBe(2);

    expect(res.problemPerformances.get('abc300_b')?.status).toBe('upsolve_ac');
    expect(res.problemPerformances.get('abc300_c')?.status).toBe('practice_ac');
    expect(res.problemPerformances.get('abc300_d')?.status).toBe('unsolved');
    expect(res.problemPerformances.get('abc300_e')?.status).toBe('unsubmitted');
    expect(res.problemPerformances.get('abc300_e')?.participation).toBe('participated');
    expect(res.problemPerformances.get('abc301_a')?.status).toBe('unsubmitted');
    expect(res.problemPerformances.get('abc301_a')?.participation).toBe('unknown');

    // When explicit participation list is provided, abc301 is distinguished as not_participated
    const resExplicit = analyzeUserPerformance({
      catalog,
      submissions,
      contests,
      participatedContestIds: ['abc300'],
    });
    expect(resExplicit.problemPerformances.get('abc301_a')?.participation).toBe('not_participated');
  });

  it('handles multi-category problems, missing difficulty, empty submissions, and insufficient sample status', () => {
    const catalog = makeCatalog([
      makeProblem({
        problemId: 'abc300_c',
        displayDifficulty: 950,
        categories: ['グラフ・木', '探索'],
        tagIds: ['bfs', 'shortest_path'],
      }),
      makeProblem({
        problemId: 'abc300_x',
        displayDifficulty: null,
        rawDifficulty: null,
        categories: ['基礎'],
        tagIds: ['basic_implementation'],
      }),
    ]);

    // Empty submissions
    const empty = analyzeUserPerformance({ catalog, submissions: [], contests });
    expect(empty.overall.attemptedCount).toBe(0);
    expect(empty.learningHistory).toHaveLength(0);
    expect(empty.estimatedRating).toBeNull();

    // Multi-category problem counted in both categories and flagged as insufficient (< 5 attempts)
    const oneSub = analyzeUserPerformance({
      catalog,
      submissions: [
        {
          submissionId: 10,
          problemId: 'abc300_c',
          contestId: 'abc300',
          epochSecond: 1700010000,
          result: 'AC',
        },
      ],
      contests,
    });
    const graphBucket = oneSub.byCategoryAll.find((b) => b.id === 'グラフ・木');
    const searchBucket = oneSub.byCategoryAll.find((b) => b.id === '探索');
    expect(graphBucket?.attemptedCount).toBe(1);
    expect(graphBucket?.sampleStatus).toBe('insufficient');
    expect(searchBucket?.attemptedCount).toBe(1);
    expect(searchBucket?.solvedCount).toBe(1);
  });
});

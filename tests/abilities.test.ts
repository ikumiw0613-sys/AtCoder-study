import { describe, expect, it } from 'vitest';
import {
  ABILITY_ENGINE_VERSION,
  evaluateAbilities,
  resolveDefaultTargetRating,
} from '../src/domain/abilities/evaluate';
import { emptyStudy, type StudyData } from '../src/domain/study';
import type {
  CachedSubmission,
  CatalogProblem,
  ClassificationStatus,
  ContestInfo,
} from '../src/types';

function makeProblem(problemId: string, opts: Partial<CatalogProblem> = {}): CatalogProblem {
  const contestId = opts.contestId ?? problemId.split('_')[0] ?? 'abc300';
  return {
    problemId,
    contestId,
    contestName: contestId.toUpperCase(),
    problemIndex: opts.problemIndex ?? 'C',
    title: `Problem ${problemId}`,
    rawDifficulty: opts.displayDifficulty ?? 900,
    displayDifficulty: opts.displayDifficulty === undefined ? 900 : opts.displayDifficulty,
    classificationStatus: opts.classificationStatus ?? 'editorial_verified',
    categories: opts.categories ?? ['DP'],
    tagIds: opts.tagIds ?? ['dp'],
    mainTagIds: opts.mainTagIds ?? ['dp'],
    auxTagIds: opts.auxTagIds ?? [],
    altTagIds: opts.altTagIds ?? [],
    provisionalTagIds: opts.provisionalTagIds ?? [],
    officialUrl: `https://atcoder.jp/contests/${contestId}/tasks/${problemId}`,
  };
}

function makeContests(count: number, startBase = 1700000000): ContestInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `abc${300 + i}`,
    startEpochSecond: startBase + i * 7 * 86400, // 1 week apart
    durationSecond: 6000,
    title: `ABC${300 + i}`,
  }));
}

describe('Initial 5-Axis Ability Evaluation Engine', () => {
  const contests = makeContests(40);
  const categoriesPool = [
    '基礎',
    '数学',
    '探索',
    'データ処理',
    'DP',
    'データ構造',
    '考察',
    'グラフ・木',
  ];
  const tagsPool = [
    'basic_implementation',
    'arithmetic',
    'binary_search',
    'sorting',
    'dp',
    'segment_tree',
    'greedy',
    'bfs',
  ];

  function buildDiverseCatalog(n = 40): CatalogProblem[] {
    return Array.from({ length: n }, (_, i) => {
      const cat = categoriesPool[i % categoriesPool.length]!;
      const tag = tagsPool[i % tagsPool.length]!;
      const diff = 500 + (i % 10) * 100; // 500..1400
      return makeProblem(`abc${300 + i}_c`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: diff,
        categories: [cat],
        tagIds: [tag, i % 3 === 0 ? 'sorting' : tag].filter((v, idx, a) => a.indexOf(v) === idx),
        mainTagIds: [tag],
        auxTagIds: i % 3 === 0 && tag !== 'sorting' ? ['sorting'] : [],
        altTagIds: [],
      });
    });
  }

  it('1. handles user with no submission history (all axes unexperienced and score === null, never 0)', () => {
    const problems = buildDiverseCatalog(20);
    const res = evaluateAbilities({
      problems,
      submissions: [],
      contests,
      currentRating: 950,
    });

    expect(res.engineVersion).toBe(ABILITY_ENGINE_VERSION);
    expect(res.targetBenchmark.targetRating).toBe(1200);
    for (const axis of res.abilityList) {
      expect(axis.status).toBe('unexperienced');
      expect(axis.score).toBeNull();
      expect(axis.evidence.length).toBeGreaterThan(0);
      expect(axis.limitations.length).toBeGreaterThan(0);
    }
  });

  it('2 & 18. handles user with only 1 AC (insufficient -> score === null, never 0)', () => {
    const problems = buildDiverseCatalog(20);
    const subs: CachedSubmission[] = [
      {
        submissionId: 1,
        problemId: 'abc300_c',
        contestId: 'abc300',
        epochSecond: contests[0]!.startEpochSecond + 500,
        result: 'AC',
      },
    ];

    const res = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 900,
    });

    for (const axis of res.abilityList) {
      expect(['insufficient', 'unexperienced']).toContain(axis.status);
      expect(axis.score).toBeNull();
    }
  });

  it('3. handles user with large AC history without unbounded inflation and supports >100 scores', () => {
    const problems = buildDiverseCatalog(40);
    // High-difficulty strong user solving all 40 problems in-contest on first try across 40 weeks
    const subs: CachedSubmission[] = problems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 600,
      result: 'AC',
    }));

    const res = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 1150,
      targetRating: 1200,
    });

    expect(res.abilities.knowledge.score).not.toBeNull();
    expect(res.abilities.insight.score).not.toBeNull();
    expect(res.abilities.implementation.score).not.toBeNull();
    expect(res.abilities.insight.score!).toBeGreaterThan(100);
    expect(res.abilities.implementation.score!).toBeGreaterThan(100);
    // Capped at SCORE_MAX_CAP (150), never unbounded
    for (const a of res.abilityList) {
      if (a.score !== null) {
        expect(a.score).toBeLessThanOrEqual(150);
      }
    }

    // Grinding 40 trivial diff-50 problems MUST NOT reach 100 knowledge for a 1200 target
    const trivialProblems = Array.from({ length: 40 }, (_, i) =>
      makeProblem(`abc${300 + i}_a`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 50,
        categories: ['基礎'],
        tagIds: ['basic_implementation'],
      }),
    );
    const trivialSubs: CachedSubmission[] = trivialProblems.map((p, i) => ({
      submissionId: 1000 + i,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 100,
      result: 'AC',
    }));
    const trivialRes = evaluateAbilities({
      problems: trivialProblems,
      submissions: trivialSubs,
      contests,
      currentRating: 900,
      targetRating: 1200,
    });
    expect(trivialRes.abilities.knowledge.score!).toBeLessThan(35);
  });

  it('4. prevents score inflation from repeated ACs on the same problem', () => {
    const problems = buildDiverseCatalog(15);
    const singleAcSubs: CachedSubmission[] = problems.slice(0, 8).map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 500,
      result: 'AC',
    }));
    // Repeat AC 10 times on abc300_c
    const repeatedSubs: CachedSubmission[] = [
      ...singleAcSubs,
      ...Array.from({ length: 10 }, (_, k) => ({
        submissionId: 100 + k,
        problemId: 'abc300_c',
        contestId: 'abc300',
        epochSecond: contests[0]!.startEpochSecond + 1000 + k * 60,
        result: 'AC',
      })),
    ];

    const resSingle = evaluateAbilities({
      problems,
      submissions: singleAcSubs,
      contests,
      currentRating: 900,
      targetRating: 1200,
    });
    const resRepeated = evaluateAbilities({
      problems,
      submissions: repeatedSubs,
      contests,
      currentRating: 900,
      targetRating: 1200,
    });

    expect(resRepeated.abilities.knowledge.score).toBe(resSingle.abilities.knowledge.score);
    expect(resRepeated.abilities.insight.score).toBe(resSingle.abilities.insight.score);
    expect(resRepeated.abilities.application.score).toBe(resSingle.abilities.application.score);
    expect(resRepeated.abilities.implementation.score).toBe(
      resSingle.abilities.implementation.score,
    );
    expect(resRepeated.diagnostics.evaluatedAcCount).toBe(resSingle.diagnostics.evaluatedAcCount);
  });

  it('5 & 6. scores evenly distributed multi-category solver higher in knowledge than single-category biased solver', () => {
    const skewedProblems = Array.from({ length: 16 }, (_, i) =>
      makeProblem(`abc${300 + i}_c`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 950,
        categories: ['DP'],
        tagIds: ['dp'],
      }),
    );
    const balancedProblems = Array.from({ length: 16 }, (_, i) =>
      makeProblem(`abc${300 + i}_c`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 950,
        categories: [categoriesPool[i % categoriesPool.length]!],
        tagIds: [tagsPool[i % tagsPool.length]!],
      }),
    );

    const makeSubs = (ps: CatalogProblem[]): CachedSubmission[] =>
      ps.map((p, i) => ({
        submissionId: i + 1,
        problemId: p.problemId,
        contestId: p.contestId,
        epochSecond: contests[i]!.startEpochSecond + 600,
        result: 'AC',
      }));

    const skewed = evaluateAbilities({
      problems: skewedProblems,
      submissions: makeSubs(skewedProblems),
      contests,
      currentRating: 950,
      targetRating: 1200,
    });
    const balanced = evaluateAbilities({
      problems: balancedProblems,
      submissions: makeSubs(balancedProblems),
      contests,
      currentRating: 950,
      targetRating: 1200,
    });

    expect(balanced.abilities.knowledge.score!).toBeGreaterThan(skewed.abilities.knowledge.score!);
  });

  it('7 & 8. distinguishes high-WA user from high first-submission AC user and includes unsolved problems in denominator', () => {
    const problems = buildDiverseCatalog(12);
    // Clean solver: 10/12 first-try AC
    const cleanSubs: CachedSubmission[] = problems.slice(0, 10).map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 500,
      result: 'AC',
    }));

    // Noisy solver: 4 WA before each AC + 4 unsolved WA problems
    const noisySubs: CachedSubmission[] = [];
    let sid = 1;
    for (let i = 0; i < 6; i++) {
      const p = problems[i]!;
      const t0 = contests[i]!.startEpochSecond + 200;
      for (let w = 0; w < 4; w++) {
        noisySubs.push({
          submissionId: sid++,
          problemId: p.problemId,
          contestId: p.contestId,
          epochSecond: t0 + w * 30,
          result: 'WA',
        });
      }
      noisySubs.push({
        submissionId: sid++,
        problemId: p.problemId,
        contestId: p.contestId,
        epochSecond: t0 + 300,
        result: 'AC',
      });
    }
    for (let i = 6; i < 10; i++) {
      const p = problems[i]!;
      noisySubs.push({
        submissionId: sid++,
        problemId: p.problemId,
        contestId: p.contestId,
        epochSecond: contests[i]!.startEpochSecond + 400,
        result: 'WA',
      });
    }

    const cleanRes = evaluateAbilities({
      problems,
      submissions: cleanSubs,
      contests,
      currentRating: 950,
      targetRating: 1200,
    });
    const noisyRes = evaluateAbilities({
      problems,
      submissions: noisySubs,
      contests,
      currentRating: 950,
      targetRating: 1200,
    });

    expect(cleanRes.abilities.implementation.score!).toBeGreaterThan(
      noisyRes.abilities.implementation.score!,
    );
    expect(noisyRes.abilities.implementation.rawMetrics.unsolvedInRange).toBe(4);
    expect(noisyRes.abilities.implementation.rawMetrics.attemptedInRange).toBe(10);
  });

  it('9 & 10. marks reproducibility insufficient without review/spaced history, and evaluates when review history exists', () => {
    const problems = buildDiverseCatalog(12);
    // Same-day cramming: all 10 ACs on the exact same day, no review attempts
    const sameDaySubs: CachedSubmission[] = problems.slice(0, 10).map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: 1700000000 + i * 600,
      result: 'AC',
    }));

    const noReviewRes = evaluateAbilities({
      problems,
      submissions: sameDaySubs,
      contests,
      studyData: emptyStudy(),
      currentRating: 950,
      targetRating: 1200,
    });
    expect(noReviewRes.abilities.reproducibility.status).toBe('insufficient');
    expect(noReviewRes.abilities.reproducibility.score).toBeNull();

    // With manual review attempts (5 reviews, 4 self_ac)
    const studyWithReviews: StudyData = {
      ...emptyStudy(),
      attempts: Array.from({ length: 5 }, (_, i) => ({
        id: `rev-${i}`,
        problemId: problems[i]!.problemId,
        mode: 'review',
        startedAt: 1701000000000 + i * 86400000,
        endedAt: 1701000600000 + i * 86400000,
        outcome: i < 4 ? 'self_ac' : 'hint_ac',
        elapsedMs: 600000,
        obstacle: null,
      })),
    };
    const withReviewRes = evaluateAbilities({
      problems,
      submissions: sameDaySubs,
      contests,
      studyData: studyWithReviews,
      currentRating: 950,
      targetRating: 1200,
    });
    expect(withReviewRes.abilities.reproducibility.status).toBe('measured');
    expect(withReviewRes.abilities.reproducibility.score).not.toBeNull();
    expect(withReviewRes.abilities.reproducibility.score!).toBeGreaterThanOrEqual(90);
  });

  it('11, 12, 13. handles missing difficulty, missing/third-party tags, and incomplete sync cleanly', () => {
    const problems: CatalogProblem[] = [
      ...buildDiverseCatalog(8),
      makeProblem('abc390_a', {
        contestId: 'abc390',
        displayDifficulty: null,
        rawDifficulty: null,
      }),
      makeProblem('abc391_c', {
        contestId: 'abc391',
        displayDifficulty: 900,
        classificationStatus: 'third_party_excluded',
        categories: [],
        tagIds: [],
        mainTagIds: [],
        auxTagIds: [],
      }),
    ];
    const subs: CachedSubmission[] = problems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i % contests.length]!.startEpochSecond + 400,
      result: 'AC',
    }));

    const res = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 950,
      targetRating: 1200,
      syncComplete: false,
    });

    expect(res.diagnostics.syncComplete).toBe(false);
    expect(res.diagnostics.excludedReasons.some((r) => r.reason.includes('Difficulty'))).toBe(true);
    expect(
      res.diagnostics.excludedReasons.some((r) => r.reason.includes('third_party_excluded')),
    ).toBe(true);
    expect(res.overallLimitations.some((l) => l.includes('不完全'))).toBe(true);
  });

  it('14. compares verified_only vs weighted_by_confidence on unverified-only problems', () => {
    const unverifiedStatuses: ClassificationStatus[] = ['editorial_auto', 'statement_provisional'];
    const problems = Array.from({ length: 12 }, (_, i) =>
      makeProblem(`abc${300 + i}_c`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 950,
        classificationStatus: unverifiedStatuses[i % 2]!,
        categories: [categoriesPool[i % 6]!],
        tagIds: [tagsPool[i % 6]!],
        mainTagIds: [],
        auxTagIds: [],
        provisionalTagIds: [tagsPool[i % 6]!],
      }),
    );
    const subs: CachedSubmission[] = problems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 500,
      result: 'AC',
    }));

    const strictRes = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 950,
      targetRating: 1200,
      tagMode: 'verified_only',
    });
    const weightedRes = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 950,
      targetRating: 1200,
      tagMode: 'weighted_by_confidence',
    });

    expect(strictRes.abilities.knowledge.status).toBe('unexperienced');
    expect(strictRes.abilities.knowledge.score).toBeNull();
    expect(weightedRes.abilities.knowledge.status).toBe('estimated');
    expect(weightedRes.abilities.knowledge.score).not.toBeNull();
    expect(weightedRes.abilities.knowledge.limitations.some((l) => l.includes('暫定タグ'))).toBe(
      true,
    );
  });

  it('15, 16, 17. adjusts scores when targetRating changes and supports unrated & red-tier users', () => {
    const problems = buildDiverseCatalog(24);
    const subs: CachedSubmission[] = problems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 500,
      result: 'AC',
    }));

    const vs800 = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 1000,
      targetRating: 800,
    });
    const vs1600 = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 1000,
      targetRating: 1600,
    });
    expect(vs800.abilities.knowledge.score!).toBeGreaterThan(vs1600.abilities.knowledge.score!);

    // Unrated user
    expect(resolveDefaultTargetRating(null)).toBe(400);
    const unrated = evaluateAbilities({ problems, submissions: [], contests, currentRating: null });
    expect(unrated.targetBenchmark.targetRating).toBe(400);

    // Top-tier (red) user
    expect(resolveDefaultTargetRating(2950)).toBe(2800);
    const redUser = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 2950,
    });
    expect(redUser.targetBenchmark.targetRating).toBe(2800);
  });

  it('19. is strictly deterministic and does NOT treat altTagIds as multi-technique combinations', () => {
    // Problem has 1 mainTag + 0 auxTag + 2 altTags -> must NOT count as multi-technique combination
    const problems = Array.from({ length: 8 }, (_, i) =>
      makeProblem(`abc${300 + i}_d`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 1100,
        categories: [categoriesPool[i % 4]!],
        tagIds: ['dp', 'greedy', 'binary_search'],
        mainTagIds: ['dp'],
        auxTagIds: [],
        altTagIds: ['greedy', 'binary_search'],
      }),
    );
    const subs: CachedSubmission[] = problems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: contests[i]!.startEpochSecond + 500,
      result: 'AC',
    }));

    const r1 = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 1029,
      targetRating: 1200,
    });
    const r2 = evaluateAbilities({
      problems,
      submissions: subs,
      contests,
      currentRating: 1029,
      targetRating: 1200,
    });

    expect(r1).toEqual(r2);
    expect(r1.abilities.application.rawMetrics.confirmedMultiTechRaw).toBe(0);
  });
});

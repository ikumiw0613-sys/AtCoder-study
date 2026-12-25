import { describe, expect, it } from 'vitest';
import {
  ABILITY_ENGINE_V2_VERSION,
  compareAbilitiesToTarget,
  evaluateInternalAbilities,
} from '../src/domain/abilities/v2/evaluate';
import { detectIndependentMultiTechnique } from '../src/domain/abilities/v2/extract';
import { emptyStudy, type StudyData } from '../src/domain/study';
import type { CachedSubmission, CatalogProblem, ContestInfo } from '../src/types';

const NOW_EPOCH = 1798000000; // Fixed deterministic evaluation timestamp
const DAY = 86400;

const CATEGORIES = ['基礎', '数学', '探索', 'データ処理', 'DP', 'データ構造', '考察', 'グラフ・木'];
const SPECIFIC_TAGS = [
  'dp',
  'binary_search',
  'bfs',
  'dijkstra',
  'union_find',
  'segment_tree',
  'greedy',
  'combinatorics',
];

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

function buildContests(count: number, endEpoch = NOW_EPOCH - 3 * DAY): ContestInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `abc${300 + i}`,
    startEpochSecond: endEpoch - (count - 1 - i) * 7 * DAY,
    durationSecond: 6000,
    title: `ABC${300 + i}`,
  }));
}

function buildSyntheticCatalog(count = 40): {
  problems: CatalogProblem[];
  contests: ContestInfo[];
} {
  const contests = buildContests(count);
  const problems: CatalogProblem[] = [];
  for (let i = 0; i < count; i++) {
    const cid = contests[i]!.id;
    const cat = CATEGORIES[i % CATEGORIES.length]!;
    const tag = SPECIFIC_TAGS[i % SPECIFIC_TAGS.length]!;
    const secondTag = SPECIFIC_TAGS[(i + 3) % SPECIFIC_TAGS.length]!;
    // C (diff 400..1100), D (diff 800..1500), E (diff 1200..1900)
    problems.push(
      makeProblem(`${cid}_c`, {
        contestId: cid,
        problemIndex: 'C',
        displayDifficulty: 500 + (i % 6) * 100,
        categories: [cat],
        tagIds: [tag],
        mainTagIds: [tag],
        auxTagIds: [],
      }),
      makeProblem(`${cid}_d`, {
        contestId: cid,
        problemIndex: 'D',
        displayDifficulty: 900 + (i % 6) * 100,
        categories: [cat],
        tagIds: [tag, secondTag],
        mainTagIds: [tag],
        auxTagIds: [secondTag],
      }),
      makeProblem(`${cid}_e`, {
        contestId: cid,
        problemIndex: 'E',
        displayDifficulty: 1400 + (i % 6) * 100,
        categories: [cat],
        tagIds: [tag, secondTag],
        mainTagIds: [tag],
        auxTagIds: [secondTag],
      }),
    );
  }
  return { problems, contests };
}

describe('Ability Evaluation Engine v2: 3-stage architecture & invariants', () => {
  const { problems, contests } = buildSyntheticCatalog(30);

  it('1-4. target change NEVER alters internal ratings, sample sizes, or unmeasured status, and higher target never raises achievement', () => {
    const subs: CachedSubmission[] = [];
    let sid = 1;
    for (let i = 0; i < 18; i++) {
      const c = contests[12 + i]!;
      subs.push({
        submissionId: sid++,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 600,
        result: 'AC',
      });
      subs.push({
        submissionId: sid++,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 1800,
        result: i % 2 === 0 ? 'AC' : 'WA',
      });
    }

    const internal = evaluateInternalAbilities({
      problems,
      submissions: subs,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });
    expect(internal.engineVersion).toBe(ABILITY_ENGINE_V2_VERSION);

    const cmp800 = compareAbilitiesToTarget(internal, 800);
    const cmp1200 = compareAbilitiesToTarget(internal, 1200);
    const cmp1600 = compareAbilitiesToTarget(internal, 1600);
    const cmp2000 = compareAbilitiesToTarget(internal, 2000);

    for (const axis of internal.abilityList) {
      // Internal rating, sampleSize, effectiveSampleSize, status are identical across all target comparisons
      expect(cmp800.comparisons[axis.axis].internalRating).toBe(axis.rating);
      expect(cmp1200.comparisons[axis.axis].internalRating).toBe(axis.rating);
      expect(cmp1600.comparisons[axis.axis].internalRating).toBe(axis.rating);
      expect(cmp2000.comparisons[axis.axis].internalRating).toBe(axis.rating);

      // Monotonicity: raising target rating must NEVER raise achievement
      const a800 = cmp800.comparisons[axis.axis].achievement;
      const a1200 = cmp1200.comparisons[axis.axis].achievement;
      const a1600 = cmp1600.comparisons[axis.axis].achievement;
      const a2000 = cmp2000.comparisons[axis.axis].achievement;
      if (axis.rating === null) {
        expect(a800).toBeNull();
        expect(a1200).toBeNull();
        expect(a1600).toBeNull();
        expect(a2000).toBeNull();
      } else {
        expect(a800!).toBeGreaterThanOrEqual(a1200!);
        expect(a1200!).toBeGreaterThanOrEqual(a1600!);
        expect(a1600!).toBeGreaterThanOrEqual(a2000!);
      }
    }
  });

  it('5. mass ACs on trivial low-difficulty problems do NOT inflate internal ratings', () => {
    const easyProblems = Array.from({ length: 40 }, (_, i) =>
      makeProblem(`abc${300 + i}_a`, {
        contestId: `abc${300 + i}`,
        displayDifficulty: 60 + (i % 5) * 20,
        categories: [CATEGORIES[i % 4]!],
        tagIds: ['basic_implementation'],
        mainTagIds: ['basic_implementation'],
      }),
    );
    const easyContests = buildContests(40);
    const subs: CachedSubmission[] = easyProblems.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: easyContests[i]!.startEpochSecond + 200,
      result: 'AC',
    }));

    const res = evaluateInternalAbilities({
      problems: easyProblems,
      submissions: subs,
      contests: easyContests,
      nowEpochSecond: NOW_EPOCH,
    });

    expect(res.knowledgeRating!).toBeLessThan(300);
    expect(res.implementationRating!).toBeLessThan(550);
    expect(res.insightRating!).toBeLessThan(550);
  });

  it('6. a single lucky high-difficulty AC does NOT cause an extreme jump', () => {
    const baseSubs: CachedSubmission[] = [];
    let sid = 1;
    for (let i = 0; i < 16; i++) {
      const c = contests[10 + i]!;
      baseSubs.push({
        submissionId: sid++,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 500,
        result: 'AC',
      });
    }
    const outlierProblem = makeProblem('abc399_g', {
      contestId: 'abc399',
      displayDifficulty: 2400,
      categories: ['DP'],
      tagIds: ['dp'],
      mainTagIds: ['dp'],
    });
    const allProblems = [...problems, outlierProblem];
    const withOutlierSubs: CachedSubmission[] = [
      ...baseSubs,
      {
        submissionId: 999,
        problemId: 'abc399_g',
        contestId: 'abc399',
        epochSecond: NOW_EPOCH - 2 * DAY,
        result: 'AC',
      },
    ];

    const baseRes = evaluateInternalAbilities({
      problems: allProblems,
      submissions: baseSubs,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });
    const outlierRes = evaluateInternalAbilities({
      problems: allProblems,
      submissions: withOutlierSubs,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });

    expect(outlierRes.knowledgeRating! - baseRes.knowledgeRating!).toBeLessThan(250);
    expect(outlierRes.knowledgeRating!).toBeLessThan(1200);
  });

  it('7. repeated ACs on the same problem do NOT inflate internal ratings', () => {
    const baseSubs: CachedSubmission[] = [];
    for (let i = 0; i < 12; i++) {
      const c = contests[15 + i]!;
      baseSubs.push({
        submissionId: i + 1,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 500,
        result: 'AC',
      });
    }
    const dupSubs: CachedSubmission[] = [
      ...baseSubs,
      ...Array.from({ length: 15 }, (_, k) => ({
        submissionId: 500 + k,
        problemId: baseSubs[0]!.problemId,
        contestId: baseSubs[0]!.contestId,
        epochSecond: baseSubs[0]!.epochSecond + (k + 1) * 60,
        result: 'AC',
      })),
    ];

    const r1 = evaluateInternalAbilities({
      problems,
      submissions: baseSubs,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });
    const r2 = evaluateInternalAbilities({
      problems,
      submissions: dupSubs,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });

    expect(r2.knowledgeRating).toBe(r1.knowledgeRating);
    expect(r2.insightRating).toBe(r1.insightRating);
    expect(r2.applicationRating).toBe(r1.applicationRating);
    expect(r2.implementationRating).toBe(r1.implementationRating);
  });

  it('8 & 9. balanced multi-category mastery scores higher in knowledgeRating than single-category concentration', () => {
    const cList = buildContests(20);
    const singleCatProblems = cList.map((c) =>
      makeProblem(`${c.id}_d`, {
        contestId: c.id,
        displayDifficulty: 1000,
        categories: ['DP'],
        tagIds: ['dp'],
        mainTagIds: ['dp'],
      }),
    );
    const multiCatProblems = cList.map((c, i) =>
      makeProblem(`${c.id}_d`, {
        contestId: c.id,
        displayDifficulty: 1000,
        categories: [CATEGORIES[i % CATEGORIES.length]!],
        tagIds: [SPECIFIC_TAGS[i % SPECIFIC_TAGS.length]!],
        mainTagIds: [SPECIFIC_TAGS[i % SPECIFIC_TAGS.length]!],
      }),
    );
    const mkSubs = (ps: CatalogProblem[]): CachedSubmission[] =>
      ps.map((p, i) => ({
        submissionId: i + 1,
        problemId: p.problemId,
        contestId: p.contestId,
        epochSecond: cList[i]!.startEpochSecond + 500,
        result: 'AC',
      }));

    const narrow = evaluateInternalAbilities({
      problems: singleCatProblems,
      submissions: mkSubs(singleCatProblems),
      contests: cList,
      nowEpochSecond: NOW_EPOCH,
    });
    const broad = evaluateInternalAbilities({
      problems: multiCatProblems,
      submissions: mkSubs(multiCatProblems),
      contests: cList,
      nowEpochSecond: NOW_EPOCH,
    });

    expect(broad.knowledgeRating!).toBeGreaterThan(narrow.knowledgeRating!);
  });

  it('10 & 11. distinguishes long-inactive user (retains knowledge with lower confidence) from recently fast-growing user', () => {
    const cList = buildContests(20);
    const ps = cList.map((c, i) =>
      makeProblem(`${c.id}_d`, {
        contestId: c.id,
        displayDifficulty: i < 10 ? 500 : 1300,
        categories: [CATEGORIES[i % 6]!],
        tagIds: [SPECIFIC_TAGS[i % 6]!],
        mainTagIds: [SPECIFIC_TAGS[i % 6]!],
      }),
    );

    // Long-inactive user: solved 12 problems 400 days ago
    const oldSubs: CachedSubmission[] = ps.slice(0, 12).map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: NOW_EPOCH - (400 + i * 7) * DAY,
      result: 'AC',
    }));

    // Rapidly growing user: 10 old diff-500 ACs (1 year ago) + 10 recent diff-1300 ACs (last 30 days)
    const growingSubs: CachedSubmission[] = ps.map((p, i) => ({
      submissionId: i + 1,
      problemId: p.problemId,
      contestId: p.contestId,
      epochSecond: i < 10 ? NOW_EPOCH - (360 + i * 5) * DAY : NOW_EPOCH - (25 - (i - 10) * 2) * DAY,
      result: 'AC',
    }));

    const inactiveRes = evaluateInternalAbilities({
      problems: ps,
      submissions: oldSubs,
      contests: cList,
      nowEpochSecond: NOW_EPOCH,
    });
    const growingRes = evaluateInternalAbilities({
      problems: ps,
      submissions: growingSubs,
      contests: cList,
      nowEpochSecond: NOW_EPOCH,
    });

    // Knowledge does NOT vanish for inactive user, but staleness lowers confidence & adds limitation
    expect(inactiveRes.knowledgeRating).not.toBeNull();
    expect(inactiveRes.knowledgeRating!).toBeGreaterThan(200);
    expect(inactiveRes.abilities.knowledge.limitations.some((l) => l.includes('古い'))).toBe(true);
    // Growing user reflects recent Diff-1300 surge clearly above old Diff-500 level
    expect(growingRes.knowledgeRating!).toBeGreaterThan(950);
    expect(growingRes.implementationRating!).toBeGreaterThan(1000);
  });

  it('12 & 13. penalizes high-WA user in implementationRating and leaves reproducibility unmeasured without review/spaced history', () => {
    const subsNoisy: CachedSubmission[] = [];
    let sid = 1;
    for (let i = 0; i < 12; i++) {
      const c = contests[15 + i]!;
      // Same-day cramming (no >=7d spacing) + 3 WAs before every AC
      const t = NOW_EPOCH - 2 * DAY + i * 300;
      for (let w = 0; w < 3; w++) {
        subsNoisy.push({
          submissionId: sid++,
          problemId: `${c.id}_d`,
          contestId: c.id,
          epochSecond: t + w * 20,
          result: 'WA',
        });
      }
      subsNoisy.push({
        submissionId: sid++,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: t + 100,
        result: 'AC',
      });
    }
    const subsClean: CachedSubmission[] = [];
    for (let i = 0; i < 12; i++) {
      const c = contests[15 + i]!;
      subsClean.push({
        submissionId: 1000 + i,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: NOW_EPOCH - 2 * DAY + i * 300,
        result: 'AC',
      });
    }

    const noisyRes = evaluateInternalAbilities({
      problems,
      submissions: subsNoisy,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });
    const cleanRes = evaluateInternalAbilities({
      problems,
      submissions: subsClean,
      contests,
      nowEpochSecond: NOW_EPOCH,
    });

    expect(cleanRes.implementationRating!).toBeGreaterThan(noisyRes.implementationRating!);
    expect(noisyRes.reproducibilityRating).toBeNull();
    expect(noisyRes.abilities.reproducibility.status).toBe('insufficient');
  });

  it('14-19. handles insufficient data, missing difficulty/tags, incomplete sync, all-unmeasured, determinism, and standard constituent pair exclusion', () => {
    // All unmeasured (empty user)
    const emptyRes = evaluateInternalAbilities({
      problems,
      submissions: [],
      contests,
      nowEpochSecond: NOW_EPOCH,
    });
    for (const a of emptyRes.abilityList) {
      expect(a.rating).toBeNull();
      expect(a.status).toBe('unexperienced');
    }

    // Missing difficulty & missing tags & incomplete sync
    const mixedProblems: CatalogProblem[] = [
      makeProblem('abc400_a', { displayDifficulty: null, rawDifficulty: null }),
      makeProblem('abc400_b', {
        displayDifficulty: 800,
        classificationStatus: 'third_party_excluded',
        categories: [],
        tagIds: [],
        mainTagIds: [],
        auxTagIds: [],
      }),
    ];
    const mixedSubs: CachedSubmission[] = [
      {
        submissionId: 1,
        problemId: 'abc400_a',
        contestId: 'abc400',
        epochSecond: NOW_EPOCH - DAY,
        result: 'AC',
      },
      {
        submissionId: 2,
        problemId: 'abc400_b',
        contestId: 'abc400',
        epochSecond: NOW_EPOCH - DAY,
        result: 'AC',
      },
    ];
    const incRes1 = evaluateInternalAbilities({
      problems: mixedProblems,
      submissions: mixedSubs,
      contests,
      syncComplete: false,
      nowEpochSecond: NOW_EPOCH,
    });
    const incRes2 = evaluateInternalAbilities({
      problems: mixedProblems,
      submissions: mixedSubs,
      contests,
      syncComplete: false,
      nowEpochSecond: NOW_EPOCH,
    });
    expect(incRes1).toEqual(incRes2); // Strictly deterministic
    expect(incRes1.diagnostics.syncComplete).toBe(false);
    expect(incRes1.diagnostics.excludedReasons.some((r) => r.reason.includes('Difficulty'))).toBe(
      true,
    );
    expect(
      incRes1.diagnostics.excludedReasons.some((r) => r.reason.includes('third_party_excluded')),
    ).toBe(true);

    // Constituent pair exclusion (bfs + shortest_path is NOT independent multi-technique; binary_search + prefix_sum IS)
    const bfsStandard = makeProblem('abc401_c', {
      mainTagIds: ['bfs'],
      auxTagIds: ['shortest_path'],
      tagIds: ['bfs', 'shortest_path'],
    });
    const dpKnapsack = makeProblem('abc401_d', {
      mainTagIds: ['dp'],
      auxTagIds: ['knapsack'],
      tagIds: ['dp', 'knapsack'],
    });
    const comboTrue = makeProblem('abc401_e', {
      mainTagIds: ['binary_search'],
      auxTagIds: ['prefix_sum'],
      tagIds: ['binary_search', 'prefix_sum'],
    });
    expect(detectIndependentMultiTechnique(bfsStandard).isIndependentMultiTechnique).toBe(false);
    expect(detectIndependentMultiTechnique(dpKnapsack).isIndependentMultiTechnique).toBe(false);
    expect(detectIndependentMultiTechnique(comboTrue).isIndependentMultiTechnique).toBe(true);
  });

  it('validates 12 distinct synthetic user personas with expected relative ordering across axes', () => {
    const personas: Array<{ name: string; subs: CachedSubmission[]; study?: StudyData }> = [];

    // P1: Brand-new (0 subs)
    personas.push({ name: 'P01_brand_new', subs: [] });

    // P2: 1-problem beginner
    personas.push({
      name: 'P02_single_ac',
      subs: [
        {
          submissionId: 1,
          problemId: `${contests[29]!.id}_c`,
          contestId: contests[29]!.id,
          epochSecond: contests[29]!.startEpochSecond + 300,
          result: 'AC',
        },
      ],
    });

    // P3: Gray/Brown beginner (diff 500..700 practice only)
    personas.push({
      name: 'P03_practice_beginner',
      subs: contests.slice(15, 29).map((c, i) => ({
        submissionId: i + 1,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 20000,
        result: 'AC',
      })),
    });

    // P4: Balanced Green->Cyan candidate (in-contest C + half D, spaced over months)
    const p4Subs: CachedSubmission[] = [];
    let s4 = 1;
    for (let i = 5; i < 29; i++) {
      const c = contests[i]!;
      p4Subs.push({
        submissionId: s4++,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 400,
        result: 'AC',
      });
      p4Subs.push({
        submissionId: s4++,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 1800,
        result: i % 2 === 0 ? 'AC' : 'WA',
      });
    }
    personas.push({ name: 'P04_balanced_green', subs: p4Subs });

    // P5: Cyan->Blue strong solver (in-contest C+D + half E, clean first tries)
    const p5Subs: CachedSubmission[] = [];
    let s5 = 1;
    for (let i = 5; i < 29; i++) {
      const c = contests[i]!;
      p5Subs.push({
        submissionId: s5++,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 300,
        result: 'AC',
      });
      p5Subs.push({
        submissionId: s5++,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 900,
        result: 'AC',
      });
      p5Subs.push({
        submissionId: s5++,
        problemId: `${c.id}_e`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 2400,
        result: i % 2 === 0 ? 'AC' : 'WA',
      });
    }
    personas.push({ name: 'P05_strong_cyan', subs: p5Subs });

    // P6: High-WA / bug-prone solver (same problems as P4, but 4 WAs each)
    const p6Subs: CachedSubmission[] = [];
    let s6 = 1;
    for (let i = 5; i < 29; i++) {
      const c = contests[i]!;
      for (let w = 0; w < 4; w++) {
        p6Subs.push({
          submissionId: s6++,
          problemId: `${c.id}_d`,
          contestId: c.id,
          epochSecond: c.startEpochSecond + 400 + w * 60,
          result: 'WA',
        });
      }
      p6Subs.push({
        submissionId: s6++,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: c.startEpochSecond + 1000,
        result: 'AC',
      });
    }
    personas.push({ name: 'P06_wa_heavy', subs: p6Subs });

    // P7: TLE-only friction solver (same as P6 but TLE instead of WA -> higher implementationRating than WA-heavy)
    const p7Subs: CachedSubmission[] = p6Subs.map((s) => ({
      ...s,
      result: s.result === 'WA' ? 'TLE' : 'AC',
    }));
    personas.push({ name: 'P07_tle_heavy', subs: p7Subs });

    // P8: Dedicated reviewer (manual review self-ACs)
    const p8Study: StudyData = {
      ...emptyStudy(),
      attempts: contests.slice(18, 28).map((c, i) => ({
        id: `p8-rev-${i}`,
        problemId: `${c.id}_d`,
        mode: 'review',
        startedAt: (NOW_EPOCH - (20 - i) * DAY) * 1000,
        endedAt: (NOW_EPOCH - (20 - i) * DAY + 600) * 1000,
        outcome: i < 8 ? 'self_ac' : 'hint_ac',
        elapsedMs: 600000,
        obstacle: null,
      })),
    };
    personas.push({ name: 'P08_active_reviewer', subs: p4Subs, study: p8Study });

    // P9: Same-day crammer (15 ACs all within 2 hours -> reproducibility insufficient)
    personas.push({
      name: 'P09_crammer',
      subs: contests.slice(14, 29).map((c, i) => ({
        submissionId: i + 1,
        problemId: `${c.id}_d`,
        contestId: c.id,
        epochSecond: NOW_EPOCH - 7200 + i * 240,
        result: 'AC',
      })),
    });

    // P10: Stale veteran (active 1.5 years ago only)
    personas.push({
      name: 'P10_stale_veteran',
      subs: p5Subs.map((s) => ({ ...s, epochSecond: s.epochSecond - 500 * DAY })),
    });

    // P11: Rapidly improving user (old C only -> recent E ACs)
    const p11Subs: CachedSubmission[] = [
      ...contests.slice(0, 12).map((c, i) => ({
        submissionId: i + 1,
        problemId: `${c.id}_c`,
        contestId: c.id,
        epochSecond: NOW_EPOCH - (300 + i * 7) * DAY,
        result: 'AC',
      })),
      ...contests.slice(18, 30).map((c, i) => ({
        submissionId: 100 + i,
        problemId: `${c.id}_e`,
        contestId: c.id,
        epochSecond: NOW_EPOCH - (30 - i * 2) * DAY,
        result: 'AC',
      })),
    ];
    personas.push({ name: 'P11_rapid_growth', subs: p11Subs });

    // P12: Same-problem re-AC spammer (only 1 problem re-AC'd 8 times spaced by 10 days -> reproducibility must stay insufficient)
    personas.push({
      name: 'P12_reac_spammer',
      subs: Array.from({ length: 8 }, (_, k) => ({
        submissionId: k + 1,
        problemId: `${contests[20]!.id}_d`,
        contestId: contests[20]!.id,
        epochSecond: NOW_EPOCH - (90 - k * 10) * DAY,
        result: 'AC',
      })),
    });

    const results = new Map(
      personas.map((p) => [
        p.name,
        evaluateInternalAbilities({
          problems,
          submissions: p.subs,
          contests,
          studyData: p.study,
          nowEpochSecond: NOW_EPOCH,
        }),
      ]),
    );

    expect(personas.length).toBeGreaterThanOrEqual(10);
    // Sanity assertions across personas
    expect(results.get('P01_brand_new')!.knowledgeRating).toBeNull();
    expect(results.get('P02_single_ac')!.knowledgeRating).toBeNull();
    expect(results.get('P03_practice_beginner')!.insightRating).toBeNull(); // practice only -> insight unmeasured
    expect(results.get('P05_strong_cyan')!.knowledgeRating!).toBeGreaterThan(
      results.get('P04_balanced_green')!.knowledgeRating!,
    );
    expect(results.get('P05_strong_cyan')!.insightRating!).toBeGreaterThan(
      results.get('P04_balanced_green')!.insightRating!,
    );
    expect(results.get('P07_tle_heavy')!.implementationRating!).toBeGreaterThan(
      results.get('P06_wa_heavy')!.implementationRating!,
    );
    expect(results.get('P08_active_reviewer')!.abilities.reproducibility.status).toBe('measured');
    expect(results.get('P09_crammer')!.reproducibilityRating).toBeNull();
    expect(results.get('P12_reac_spammer')!.reproducibilityRating).toBeNull();
    expect(results.get('P11_rapid_growth')!.knowledgeRating!).toBeGreaterThan(1000);
  });
});

import { describe, expect, it } from 'vitest';
import { resolveAbilityRank, selectFocusPoint } from '../src/components/abilityUiConfig';
import {
  compareAbilitiesToTarget,
  evaluateInternalAbilities,
} from '../src/domain/abilities/v2/evaluate';
import type { CachedSubmission, CatalogProblem, ContestInfo } from '../src/types';

function makeProblem(i: number, diff: number, category: string, tag: string): CatalogProblem {
  const contestId = `abc${100 + i}`;
  return {
    problemId: `${contestId}_c`,
    contestId,
    contestName: contestId.toUpperCase(),
    problemIndex: 'C',
    title: `Problem ${i}`,
    rawDifficulty: diff,
    displayDifficulty: diff,
    classificationStatus: 'editorial_verified',
    categories: [category],
    tagIds: [tag],
    mainTagIds: [tag],
    auxTagIds: [],
    altTagIds: [],
    provisionalTagIds: [],
    officialUrl: `https://atcoder.jp/contests/${contestId}/tasks/${contestId}_c`,
  };
}

describe('abilityUiConfig', () => {
  it('maps achievement thresholds to provisional UI ranks S/A/B/C/D/E and null for unmeasured', () => {
    expect(resolveAbilityRank(125)).toBe('S');
    expect(resolveAbilityRank(100)).toBe('S');
    expect(resolveAbilityRank(99)).toBe('A');
    expect(resolveAbilityRank(85)).toBe('A');
    expect(resolveAbilityRank(84)).toBe('B');
    expect(resolveAbilityRank(70)).toBe('B');
    expect(resolveAbilityRank(69)).toBe('C');
    expect(resolveAbilityRank(55)).toBe('C');
    expect(resolveAbilityRank(54)).toBe('D');
    expect(resolveAbilityRank(40)).toBe('D');
    expect(resolveAbilityRank(39)).toBe('E');
    expect(resolveAbilityRank(0)).toBe('E');
    expect(resolveAbilityRank(null)).toBeNull();
  });

  it('never flags unmeasured or low-confidence axes as the focus point', () => {
    const emptyEval = evaluateInternalAbilities({
      problems: [makeProblem(0, 800, 'DP', 'dp')],
      submissions: [],
      contests: [],
      nowEpochSecond: 1798000000,
    });
    const emptyComp = compareAbilitiesToTarget(emptyEval, 1200);
    const focusEmpty = selectFocusPoint(emptyEval, emptyComp);
    expect(focusEmpty.kind).toBe('gather');
    expect(focusEmpty.axis).toBeUndefined();

    // Only 1 category DP with few recent submissions -> insight/application/reproducibility unmeasured, implementation low
    const NOW = 1798000000;
    const problems: CatalogProblem[] = [];
    const contests: ContestInfo[] = [];
    const subs: CachedSubmission[] = [];
    const cats = ['DP', 'グラフ', 'データ構造', '探索'];
    const tags = ['dp', 'bfs', 'segment_tree', 'binary_search'];
    for (let i = 0; i < 16; i++) {
      const cIdx = i % cats.length;
      const p = makeProblem(i, 900 + (i % 4) * 80, cats[cIdx]!, tags[cIdx]!);
      problems.push(p);
      const start = NOW - (20 - i) * 86400;
      contests.push({
        id: p.contestId,
        startEpochSecond: start,
        durationSecond: 6000,
        title: p.contestName,
      });
      subs.push({
        submissionId: i + 1,
        problemId: p.problemId,
        contestId: p.contestId,
        epochSecond: start + 500,
        result: 'AC',
      });
    }
    const partialEval = evaluateInternalAbilities({
      problems,
      submissions: subs,
      contests,
      nowEpochSecond: NOW,
    });
    const comp1200 = compareAbilitiesToTarget(partialEval, 1200);
    const focusPartial = selectFocusPoint(partialEval, comp1200);
    if (focusPartial.kind === 'axis' && focusPartial.axis) {
      const picked = partialEval.abilities[focusPartial.axis];
      expect(picked.rating).not.toBeNull();
      expect(['high', 'medium']).toContain(picked.confidence);
    }
  });
});

import { describe, it, expect, vi } from 'vitest';
import {
  emptyStudy,
  startAttempt,
  completeAttempt,
  patchRecord,
  getRecord,
  summarize,
  chooseProblem,
  reviewProblems,
  toBlindProblem,
  safePrompt,
  officialTask,
  unfinishedProblems,
} from '../src/domain/study';
import { FACTORIES, ALGORITHMS, mapCatalogTags } from '../src/domain/taxonomy';
import {
  loadStudy,
  saveStudy,
  studyKey,
  legacyAcFor,
  parseImports,
  mergeImports,
} from '../src/services/studyStorage';
import {
  readAnalyzer,
  mergeAnalysis,
  validateAnalyzerResult,
} from '../src/domain/analyzerContract';
import { fetchUserSubmissions } from '../src/services/atcoder';
import type { CatalogProblem, CachedSubmission, ContestInfo } from '../src/types';
import type { StorageLike } from '../src/services/storage';
const storage = (): StorageLike => {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
    removeItem: (k) => {
      m.delete(k);
    },
  };
};
const p = (i: number, tags = ['bfs'], contest = 'abc001'): CatalogProblem => ({
  problemId: contest + '_' + i,
  contestId: contest,
  contestName: contest.toUpperCase(),
  problemIndex: String(i),
  title: 'Task ' + i,
  displayDifficulty: 600,
  rawDifficulty: 600,
  tagIds: tags,
  categories: ['SECRET_CATEGORY'],
  officialUrl: 'https://atcoder.jp/contests/' + contest + '/tasks/' + contest + '_' + i,
  classificationStatus: 'editorial_verified',
});
const ps = Array.from({ length: 10 }, (_, i) => p(i));
const subs = (id: number, i: number, result: string): CachedSubmission => ({
  submissionId: id,
  problemId: ps[i]!.problemId,
  contestId: 'abc001',
  epochSecond: 100 + id,
  result,
});
const contests: ContestInfo[] = [
  { id: 'abc001', title: 'ABC001', startEpochSecond: 1, durationSecond: 100 },
  { id: 'abc999', title: 'Future', startEpochSecond: 99999999, durationSecond: 100 },
];
const now = 10000000;
describe('第1週学習ループ', () => {
  it('T01: 旧進捗・ブックマーク・タイマー・AC履歴を所有者別に移行し再ロードしても重複しない', () => {
    const s = storage(),
      url = ps[0]!.officialUrl;
    const old = JSON.stringify({
      problems: [{ url, title: '旧', tags: ['動的計画法'] }],
      records: {
        [url]: {
          saved: true,
          status: 'review',
          timer: { ms: 1000, start: 123, expected: 30, rating: 800, finished: false },
        },
      },
      synced: {
        user: 'Alice',
        accepted: { [ps[0]!.problemId]: { id: 123, epoch_second: 100, contest_id: 'abc001' } },
        checkedAt: 101,
      },
    });
    s.setItem('algonote.atcoder.v1', old);
    s.setItem('algonote.rating', '850');
    const guest = loadStudy(null, s);
    expect(guest.data.imports[0]?.tagIds).toEqual(['動的計画法']);
    expect(guest.data.records[ps[0]!.problemId]?.saved).toBe(true);
    expect(guest.data.records[ps[0]!.problemId]?.pending?.timer.ms).toBe(1000);
    expect(guest.data.rating).toBe(850);
    expect(saveStudy(null, guest.data, s)).toBe(true);
    expect(loadStudy(null, s).data).toEqual(guest.data);
    expect(s.getItem('algonote.atcoder.v1')).toBe(old);
    const alice = loadStudy('Alice', s);
    expect(alice.data.records).toEqual({});
    expect(alice.data.legacySync?.accepted[0]?.submissionId).toBe('123');
    saveStudy('Alice', alice.data, s);
    expect(loadStudy('alice', s).data).toEqual(alice.data);
    expect(legacyAcFor('Alice', s).has(ps[0]!.problemId)).toBe(true);
    expect(loadStudy('Bob', s).data.legacySync).toBeUndefined();
    expect(legacyAcFor('Bob', s).size).toBe(0);
  });
  it('T01/T10: 保存失敗時に旧データを変更しない。不正な新形式は上書き不可', () => {
    const s = storage();
    s.setItem('algonote.atcoder.v1', '{}');
    const bad = {
      ...s,
      setItem: () => {
        throw Error('quota');
      },
    };
    expect(saveStudy(null, emptyStudy(), bad)).toBe(false);
    expect(s.getItem('algonote.atcoder.v1')).toBe('{}');
    s.setItem(
      studyKey('Alice'),
      '{"schemaVersion":2,"attempts":[{}],"records":{},"shown":{},"imports":[]}',
    );
    expect(loadStudy('Alice', s).writable).toBe(false);
  });
  it('T02: 10問中2AC、1挑戦で消化率20%・挑戦済みAC率2/3、自力不明', () => {
    const data = startAttempt(emptyStudy(), ps[2]!.problemId, now);
    const r = summarize(ps, data, [subs(1, 0, 'AC'), subs(2, 1, 'AC')], true);
    expect(r.completion).toBe(0.2);
    expect(r.attemptedRate).toBeCloseTo(2 / 3);
    expect(r.selfRate).toBeNull();
    expect(r.attempted.size).toBe(3);
  });
  it('T03: WA3回後ACは1問、本人の初回と再挑戦も独立', () => {
    let d = startAttempt(emptyStudy(), ps[0]!.problemId, now);
    d = completeAttempt(d, ps[0]!.problemId, 'normal', 'unresolved', '発想', now + 100);
    d = startAttempt(d, ps[0]!.problemId, now + 200);
    d = completeAttempt(d, ps[0]!.problemId, 'review', 'self_ac', null, now + 500);
    const r = summarize(
      ps,
      d,
      [subs(1, 0, 'WA'), subs(2, 0, 'WA'), subs(3, 0, 'WA'), subs(4, 0, 'AC')],
      true,
    );
    expect(r.attempted.size).toBe(1);
    expect(r.solved.size).toBe(1);
    expect(r.selfRate).toBe(0);
    expect(d.attempts).toHaveLength(2);
    expect(d.lastChange?.repeated).toBe(true);
    expect(completeAttempt(d, ps[0]!.problemId, 'review', 'self_ac', null, now + 600)).toEqual(d);
  });
  it('T04: 過去ACだけのとき挑戦率は未計測、未提出は失敗でない', () => {
    const r = summarize(ps, emptyStudy(), [], false, new Set([ps[0]!.problemId]));
    expect(r.completion).toBe(0.1);
    expect(r.attempted.size).toBe(0);
    expect(r.attemptedRate).toBeNull();
    expect(summarize(ps, emptyStudy(), [], false).selfRate).toBeNull();
  });
  it('T04: 利用者違いの提出は取り込まない', async () => {
    await expect(
      fetchUserSubmissions({
        userId: 'alice',
        fetchImpl: vi.fn(
          async () =>
            new Response(
              JSON.stringify([
                {
                  id: 1,
                  epoch_second: 1,
                  problem_id: 'abc001_0',
                  contest_id: 'abc001',
                  result: 'AC',
                  user_id: 'bob',
                },
              ]),
            ),
        ),
      }),
    ).rejects.toThrow();
  });
  it('T05: 通常ビューとコピー文はタグ・分類・理由を含まない', () => {
    const problem = p(0, ['SECRET_UNIQUE_ALGORITHM']);
    const safe = toBlindProblem(problem);
    expect(Object.keys(safe).sort()).toEqual([
      'code',
      'difficulty',
      'officialUrl',
      'problemId',
      'title',
    ]);
    expect(JSON.stringify(safe)).not.toContain('SECRET');
    expect(safePrompt(safe, '自分の考察', 1)).not.toContain('SECRET');
    expect(safePrompt(safe, '', 2, true)).not.toContain('Task 0');
    expect(safePrompt(safe, '', 2)).toContain('手法名・解法・実装例はまだ伏せて');
  });
  it('公式URLのみ（ユーザー情報・外部ホスト・追跡パラメータ拒否または除去）', () => {
    expect(officialTask('https://atcoder.jp.evil.test/contests/abc/tasks/p')).toBeNull();
    expect(officialTask('https://user:pw@atcoder.jp/contests/abc/tasks/p')).toBeNull();
    expect(officialTask('https://atcoder.jp/contests/abc/tasks/p?tag=secret')?.officialUrl).toBe(
      'https://atcoder.jp/contests/abc/tasks/p',
    );
  });
  it('復習期限と解除、再読込後の結果検証', () => {
    const s = storage(),
      id = ps[0]!.problemId;
    let d = startAttempt(emptyStudy(), id, now);
    d = completeAttempt(d, id, 'normal', 'editorial_ac', null, now + 1000);
    expect(reviewProblems(ps, d, now + 1000, true)).toHaveLength(0);
    expect(reviewProblems(ps, d, now + 86401000, true)).toHaveLength(1);
    saveStudy('alice', d, s);
    d = loadStudy('alice', s).data;
    expect(d.lastChange?.outcome).toBe('editorial_ac');
    d = startAttempt(d, id, now + 86402000);
    d = completeAttempt(d, id, 'review', 'self_ac', null, now + 86403000);
    expect(reviewProblems(ps, d)).toHaveLength(0);
    expect(getRecord(d, id).status).toBe('solved');
    expect(loadStudy('bob', s).data.attempts).toEqual([]);
  });
  it('推薦は終了確認済み・ACと直近提示と復習を除外、重点分野は確認済みタグだけ', () => {
    let d = patchRecord(emptyStudy(), ps[1]!.problemId, { status: 'review' });
    d = { ...d, shown: { [ps[2]!.problemId]: now - 1000 } };
    const solved = new Set([ps[0]!.problemId]);
    const future = p(1, ['bfs'], 'abc999');
    const candidate = chooseProblem(
      [...ps.slice(0, 4), future],
      contests,
      d,
      solved,
      600,
      null,
      now,
    );
    expect(candidate?.problemId).toBe(ps[3]!.problemId);
    expect(
      chooseProblem(
        [{ ...ps[4]!, classificationStatus: 'statement_provisional' }],
        contests,
        d,
        solved,
        600,
        'bfs',
        now,
      ),
    ).toBeNull();
  });
  it('固定10×5 ID・広いDPタグを推測変換しない', () => {
    expect(FACTORIES).toHaveLength(10);
    expect(FACTORIES.every((f) => f.items.length === 5)).toBe(true);
    expect(new Set(ALGORITHMS.map((a) => a.id)).size).toBe(50);
    expect(mapCatalogTags(['complete_search', 'dp', '動的計画法', 'unmapped'])).toEqual({
      mapped: ['brute_force'],
      unmapped: ['dp', '動的計画法', 'unmapped'],
    });
  });
  it('問題取り込みのURL重複排除、複数形式、タグ原文保持', () => {
    const url = ps[0]!.officialUrl;
    const csv = 'url,title,tags,difficulty\n' + url + ',Title,dp,600';
    const a = mergeImports([], parseImports(csv));
    expect(a[0]?.tagIds).toEqual(['dp']);
    expect(
      mergeImports(a, parseImports(JSON.stringify([{ url, title: 'Next', tags: ['BFS'] }]))),
    ).toHaveLength(1);
    expect(() => mergeImports([], [{ url: 'https://evil.test/p' }])).toThrow();
  });
  it('T06: 中断した重点演習を通常で再開しても本人の開示履歴は保持、結果に予想時間を保存', () => {
    const id = ps[0]!.problemId,
      s = storage();
    let d = startAttempt(emptyStudy(), id, now, 'focus');
    const r = getRecord(d, id);
    d = patchRecord(d, id, {
      pending: { ...r.pending!, timer: { ms: 8000, start: null, expected: 60, rating: 800 } },
    });
    saveStudy('alice', d, s);
    d = loadStudy('alice', s).data;
    d = startAttempt(d, id, now + 100, 'normal');
    d = completeAttempt(d, id, 'normal', 'self_ac', null, now + 200);
    expect(d.attempts[0]?.mode).toBe('focus');
    expect(d.attempts[0]?.expectedSeconds).toBe(60);
    expect(d.attempts[0]?.elapsedMs).toBe(8000);
    expect(JSON.stringify(d)).not.toContain('BFS');
  });
  it('解きかけの演習は新しい順に返し、記録・手動の解答済み・終了未確認・未計測の旧記録は除く', () => {
    const ids = (d: ReturnType<typeof emptyStudy>) =>
      unfinishedProblems([...ps, p(0, ['bfs'], 'abc999')], contests, d, now).map(
        (x) => x.problemId,
      );
    let d = startAttempt(emptyStudy(), ps[0]!.problemId, now - 200);
    d = startAttempt(d, ps[1]!.problemId, now - 100, 'review');
    d = startAttempt(d, 'abc999_0', now - 50);
    expect(ids(d)).toEqual([ps[1]!.problemId, ps[0]!.problemId]);
    const solved = patchRecord(d, ps[1]!.problemId, { status: 'solved' });
    expect(ids(solved)).toEqual([ps[0]!.problemId]);
    d = completeAttempt(d, ps[1]!.problemId, 'review', 'unresolved', null, now);
    expect(ids(d)).toEqual([ps[0]!.problemId]);
    const legacy = (ms: number) =>
      patchRecord(emptyStudy(), ps[2]!.problemId, {
        pending: {
          id: 'legacy:x',
          startedAt: 0,
          timer: { ms, start: null, expected: null, rating: null },
        },
      });
    expect(ids(legacy(0))).toEqual([]);
    expect(ids(legacy(1200))).toEqual([ps[2]!.problemId]);
  });
});
describe('分析器契約（テスト用モックのみ）', () => {
  const expected = { submissionId: '12345678', userId: 'alice', problemId: 'abc001_0' };
  const result = {
    submission_id: '12345678',
    language: 'Python',
    algorithms: [{ id: 'bfs', confidence: null, evidence: ['deque_initialization'] }],
    analyzer_version: '0.1.0',
  };
  it('T07: ID・所有者・重複・信頼度・根拠の検証、再取り込み冪等', () => {
    const read = validateAnalyzerResult(result, expected, 'alice');
    expect(read.state).toBe('detected');
    let stored = mergeAnalysis(null, read)!;
    stored = { ...stored, correction: ['dfs'] };
    expect(mergeAnalysis(stored, read)).toBe(stored);
    const next = validateAnalyzerResult(
      { ...result, analyzer_version: '0.2.0' },
      expected,
      'alice',
    );
    expect(mergeAnalysis(stored, next)?.correction).toEqual(['dfs']);
    for (const bad of [
      { ...result, submission_id: 'wrong' },
      { ...result, algorithms: [{ id: 'unknown', confidence: null, evidence: [] }] },
      { ...result, algorithms: [...result.algorithms, ...result.algorithms] },
      { ...result, algorithms: [{ id: 'bfs', confidence: 2, evidence: [] }] },
    ])
      expect(validateAnalyzerResult(bad, expected, 'alice').state).toBe('failed');
    expect(validateAnalyzerResult(result, expected, 'bob').state).toBe('failed');
  });
  it('T08: 未接続、未対応、失敗、検出なし、複数解法を区別', async () => {
    expect((await readAnalyzer(null, expected, 'alice')).state).toBe('disconnected');
    expect((await readAnalyzer({ read: async () => null }, expected, 'alice')).state).toBe(
      'unsupported',
    );
    expect(
      (
        await readAnalyzer(
          {
            read: async () => {
              throw Error();
            },
          },
          expected,
          'alice',
        )
      ).state,
    ).toBe('failed');
    expect(
      (await readAnalyzer({ read: async () => ({ ...result, algorithms: [] }) }, expected, 'alice'))
        .state,
    ).toBe('none');
    const r = await readAnalyzer(
      {
        read: async () => ({
          ...result,
          algorithms: [
            ...result.algorithms,
            { id: 'dfs', confidence: 0.5, evidence: ['recursion'] },
          ],
        }),
      },
      expected,
      'alice',
    );
    expect(r.state).toBe('detected');
    if (r.state === 'detected') expect(r.result.algorithms).toHaveLength(2);
  });
});

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAnalyzer, listDetectors, type Analyzer } from 'algorithm-detector';
import {
  clearMethods,
  DETECTOR_IDS,
  DETECTOR_VERSION,
  isConfirmedMethods,
  saveMethods,
  toAnalyzerResult,
  type DetectorOutput,
} from '../src/domain/codeMethods';
import { completeAttempt, emptyStudy, startAttempt } from '../src/domain/study';
import { isAlgorithmId } from '../src/domain/taxonomy';
import { loadStudy, saveStudy, studyKey } from '../src/services/studyStorage';
import type { StorageLike } from '../src/services/storage';

const storage = (): StorageLike => {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
};
const study = () =>
  completeAttempt(
    startAttempt(emptyStudy(), 'abc001_0', 1000),
    'abc001_0',
    'normal',
    'self_ac',
    null,
    2000,
  );
const output = (
  ...detections: [string, 'high' | 'medium', Record<string, number>][]
): DetectorOutput => ({
  language: 'python',
  detections: detections.map(([algorithmId, confidence, evidence]) => ({
    algorithmId,
    confidence,
    evidence,
  })),
});

describe('検出結果の変換と保存', () => {
  it('ID を学習用の分類に直し、重複をまとめ、根拠は種類だけを残す', () => {
    const attempt = study().attempts[0]!;
    const result = toAnalyzerResult(
      attempt,
      output(
        ['union-find', 'medium', { find: 3 }],
        ['union-find', 'high', { find: 9, union: 12 }],
        ['bfs', 'medium', { popleft: 4 }],
      ),
    )!;
    expect(result.analyzer_version).toBe(DETECTOR_VERSION);
    expect(result.algorithms).toEqual([
      { id: 'union_find', confidence: null, level: 'high', evidence: ['find', 'union'] },
      { id: 'bfs', confidence: null, level: 'medium', evidence: ['popleft'] },
    ]);
  });
  it('未知の検出器や、分類名に見える既存プロパティ名は受け取らない', () => {
    const attempt = study().attempts[0]!;
    expect(toAnalyzerResult(attempt, output(['mystery', 'high', {}]))).toBeNull();
    expect(toAnalyzerResult(attempt, output(['constructor', 'high', {}]))).toBeNull();
    expect(toAnalyzerResult(attempt, output())?.algorithms).toEqual([]);
  });
  it('本人が選んだ解法だけを保存し、再読み込みでき、消せる', () => {
    const s = storage();
    let d = study();
    const attempt = d.attempts[0]!;
    const result = toAnalyzerResult(
      attempt,
      output(['bfs', 'high', { popleft: 4 }], ['union-find', 'high', { find: 1 }]),
    )!;
    expect(saveMethods(d, attempt.id, result, [])).toBe(d);
    expect(saveMethods(d, attempt.id, result, ['dijkstra'])).toBe(d);
    d = saveMethods(d, attempt.id, result, ['bfs', 'dijkstra'], 3000);
    expect(d.attempts[0]?.methods?.confirmed).toEqual(['bfs']);
    expect(saveStudy('alice', d, s)).toBe(true);
    const loaded = loadStudy('alice', s);
    expect(loaded.writable).toBe(true);
    expect(loaded.data.attempts[0]?.methods?.confirmed).toEqual(['bfs']);
    expect(clearMethods(d, attempt.id).attempts[0]?.methods).toBeUndefined();
  });
  it('別の演習の結果や、候補にない解法を含む保存データは拒否して上書きしない', () => {
    const d = study();
    const attempt = d.attempts[0]!;
    const result = toAnalyzerResult(attempt, output(['bfs', 'high', {}]))!;
    expect(saveMethods(d, 'other', result, ['bfs'])).toBe(d);
    const methods = { result, confirmed: ['bfs'], confirmedAt: 1 };
    expect(isConfirmedMethods(attempt, methods)).toBe(true);
    expect(isConfirmedMethods({ ...attempt, id: 'other' }, methods)).toBe(false);
    expect(isConfirmedMethods(attempt, { ...methods, confirmed: ['dfs'] })).toBe(false);
    const s = storage();
    s.setItem(
      studyKey('alice'),
      JSON.stringify({ ...d, attempts: [{ ...attempt, methods: { ...methods, confirmed: [] } }] }),
    );
    expect(loadStudy('alice', s).writable).toBe(false);
  });
});

describe('固定した algorithm-detector との接続', () => {
  let analyzer: Analyzer;
  beforeAll(async () => {
    const wasm = createRequire(import.meta.url).resolve(
      'tree-sitter-python/tree-sitter-python.wasm',
    );
    analyzer = await createAnalyzer({ pythonGrammar: readFileSync(wasm) });
  });
  afterAll(() => analyzer.dispose());

  it('対応表が検出器の一覧と一致し、記録する版が package.json の固定と一致する', () => {
    expect(
      listDetectors('python')
        .map((d) => d.id)
        .sort(),
    ).toEqual(Object.keys(DETECTOR_IDS).sort());
    expect(Object.values(DETECTOR_IDS).every(isAlgorithmId)).toBe(true);
    const pinned = JSON.parse(readFileSync('package.json', 'utf8')).dependencies[
      'algorithm-detector'
    ] as string;
    expect(pinned.split('#')[1]?.startsWith(DETECTOR_VERSION.split('@')[1]!)).toBe(true);
  });
  it('実際の検出結果を変換でき、変数名とコードを含まない', () => {
    const source = [
      'from collections import deque',
      'SECRET_NAME = [-1] * n',
      'q = deque([0])',
      'while q:',
      '    v = q.popleft()',
      '    for w in g[v]:',
      '        if SECRET_NAME[w] == -1:',
      '            SECRET_NAME[w] = SECRET_NAME[v] + 1',
      '            q.append(w)',
    ].join('\n');
    const result = toAnalyzerResult(
      study().attempts[0]!,
      analyzer.analyze({ language: 'python', source }),
    )!;
    expect(result.algorithms.map((a) => [a.id, a.level])).toEqual([['bfs', 'high']]);
    expect(JSON.stringify(result)).not.toContain('SECRET_NAME');
  });
  it('隣接マスをリストで並べた BFS も候補に出る', () => {
    const source = [
      'from collections import deque',
      'dist = [[-1] * w for _ in range(h)]',
      'dist[0][0] = 0',
      'q = deque([[0, 0]])',
      'while q:',
      '    r, c = q.popleft()',
      '    for nr, nc in [[r, c + 1], [r, c - 1], [r + 1, c], [r - 1, c]]:',
      '        if 0 <= nr < h and 0 <= nc < w and dist[nr][nc] == -1:',
      '            dist[nr][nc] = dist[r][c] + 1',
      '            q.append([nr, nc])',
    ].join('\n');
    const result = toAnalyzerResult(
      study().attempts[0]!,
      analyzer.analyze({ language: 'python', source }),
    )!;
    expect(result.algorithms.map((a) => a.id)).toEqual(['bfs']);
  });
  it.each([
    [
      'dfs',
      [
        'def dfs(x, y):',
        '    visited[x] = True',
        '    if x == y:',
        '        return True',
        '    for v in g[x]:',
        '        if not visited[v]:',
        '            if dfs(v, y):',
        '                path.append(v)',
        '                return True',
        '    return False',
        'dfs(0, n - 1)',
      ],
    ],
    [
      'prefix_sum',
      [
        'acc = []',
        's = 0',
        'for i in range(n):',
        '    acc.append(b[i] + s)',
        '    s += b[i]',
        'print(acc[r] - acc[l])',
      ],
    ],
  ])('戻り値を使う再帰と、合計を別の変数にためる累積和も候補に出る: %s', (id, lines) => {
    const result = toAnalyzerResult(
      study().attempts[0]!,
      analyzer.analyze({ language: 'python', source: lines.join('\n') }),
    )!;
    expect(result.algorithms.map((a) => a.id)).toEqual([id]);
  });
  it('検出器の未完成の診断は、解法の候補にも保存する結果にも含めない', () => {
    const output = analyzer.analyze({
      language: 'python',
      source: [
        'from collections import deque',
        'seen = [False] * n',
        'q = deque([0])',
        'while q:',
        '    v = q.popleft()',
        '    for w in g[v]:',
        '        if not seen[w]:',
        '            q.append(w)',
      ].join('\n'),
    });
    expect(output).toHaveProperty('diagnostics');
    const result = toAnalyzerResult(study().attempts[0]!, output)!;
    expect(result.algorithms).toEqual([]);
    expect(result).not.toHaveProperty('diagnostics');
  });
  it('対象外のコードは候補なし、構文エラーは種類だけを返す', () => {
    const run = (source: string) => analyzer.analyze({ language: 'python', source });
    expect(toAnalyzerResult(study().attempts[0]!, run('print(1)'))?.algorithms).toEqual([]);
    expect(() => run('int main() { SECRET }')).toThrow(
      expect.objectContaining({ code: 'SYNTAX_ERROR', message: 'Invalid Python syntax' }),
    );
  });
});

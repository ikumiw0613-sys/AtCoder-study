import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAnalyzer, type Analyzer } from 'algorithm-detector';
import { formatTemporaryDetections } from '../src/components/TemporaryCodeAnalysis';
import type { DetectorOutput } from '../src/domain/codeMethods';

describe('一時的なコード解析の表示整形', () => {
  it('検出結果を日本語名・確信度ラベル・昇順の根拠行番号へ整形する', () => {
    const output: DetectorOutput = {
      language: 'python',
      detections: [
        {
          algorithmId: 'binary-search',
          confidence: 'medium',
          evidence: { loop: 12, bisect: 3, invalid: 0, negative: -2 },
        },
        {
          algorithmId: 'bfs',
          confidence: 'high',
          evidence: { popleft: 6, deque: 1 },
        },
      ],
    };

    expect(formatTemporaryDetections(output)).toEqual([
      {
        key: 'binary-search-0',
        algorithmId: 'binary-search',
        label: '二分探索',
        confidence: 'medium',
        confidenceLabel: '中',
        evidence: [
          { key: 'bisect', line: 3 },
          { key: 'loop', line: 12 },
        ],
      },
      {
        key: 'bfs-1',
        algorithmId: 'bfs',
        label: 'BFS',
        confidence: 'high',
        confidenceLabel: '高',
        evidence: [
          { key: 'deque', line: 1 },
          { key: 'popleft', line: 6 },
        ],
      },
    ]);
  });

  it('未対応IDが返った場合はID文字列をそのまま表示し、空配列も安全に扱う', () => {
    expect(
      formatTemporaryDetections({
        language: 'python',
        detections: [{ algorithmId: 'custom-algo', confidence: 'high', evidence: {} }],
      }),
    ).toEqual([
      {
        key: 'custom-algo-0',
        algorithmId: 'custom-algo',
        label: 'custom-algo',
        confidence: 'high',
        confidenceLabel: '高',
        evidence: [],
      },
    ]);

    expect(formatTemporaryDetections({ language: 'python', detections: [] })).toEqual([]);
  });
});

describe('一時的なコード解析と固定済み algorithm-detector の連携確認', () => {
  let analyzer: Analyzer;
  beforeAll(async () => {
    const wasm = createRequire(import.meta.url).resolve(
      'tree-sitter-python/tree-sitter-python.wasm',
    );
    analyzer = await createAnalyzer({ pythonGrammar: readFileSync(wasm) });
  });
  afterAll(() => analyzer.dispose());

  it('BFSコードからアルゴリズム名・確信度・根拠行番号を取得でき、識別子原文を含まない', () => {
    const source = [
      'from collections import deque',
      'SECRET_TOKEN_XYZ = [-1] * n',
      'q = deque([0])',
      'while q:',
      '    v = q.popleft()',
      '    for w in g[v]:',
      '        if SECRET_TOKEN_XYZ[w] == -1:',
      '            SECRET_TOKEN_XYZ[w] = SECRET_TOKEN_XYZ[v] + 1',
      '            q.append(w)',
    ].join('\n');

    const formatted = formatTemporaryDetections(analyzer.analyze({ language: 'python', source }));
    expect(formatted.length).toBe(1);
    expect(formatted[0]?.algorithmId).toBe('bfs');
    expect(formatted[0]?.label).toBe('BFS');
    expect(formatted[0]?.confidence).toBe('high');
    expect(formatted[0]?.evidence.length).toBeGreaterThan(0);
    expect(formatted[0]?.evidence.every((ev) => ev.line >= 1 && ev.line <= 9)).toBe(true);
    expect(JSON.stringify(formatted)).not.toContain('SECRET_TOKEN_XYZ');
  });
});

// 検出器の結果を、アプリの受け取り契約（analyzerContract）に合わせる。検出そのものは行わない。
import {
  validateAnalyzerResult,
  type AnalyzerAlgorithm,
  type AnalyzerResult,
} from './analyzerContract';
import type { Attempt, StudyData } from './study';
import type { AlgorithmId } from './taxonomy';

/** package.json で固定した algorithm-detector のコミット。更新時は両方を変える。 */
export const DETECTOR_VERSION = 'algorithm-detector@79262e7';

/** 検出器の ID から、学習用の分類 ID への対応。 */
export const DETECTOR_IDS: Readonly<Record<string, AlgorithmId>> = {
  bfs: 'bfs',
  dfs: 'dfs',
  'binary-search': 'binary_search',
  'prefix-sum': 'prefix_sum',
  'union-find': 'union_find',
  dijkstra: 'dijkstra',
};

export interface DetectorOutput {
  language: string;
  detections: readonly {
    algorithmId: string;
    confidence: 'high' | 'medium';
    evidence: Record<string, number>;
  }[];
}

/** 本人が確認した解法。コード本文・変数名・行番号は含めない。 */
export interface ConfirmedMethods {
  result: AnalyzerResult;
  confirmed: AlgorithmId[];
  confirmedAt: number;
}

/** 手動の演習記録には提出 ID がないため、演習記録の ID で結び付ける。 */
const targetId = (attemptId: string) => 'attempt:' + attemptId;

/** 同じ解法の複数の検出は1件にまとめ、根拠は種類だけを残す。不正・未知の結果は null。 */
export function toAnalyzerResult(attempt: Attempt, output: DetectorOutput): AnalyzerResult | null {
  const byId = new Map<string, AnalyzerAlgorithm>();
  for (const d of output.detections) {
    const id = Object.hasOwn(DETECTOR_IDS, d.algorithmId) ? DETECTOR_IDS[d.algorithmId] : undefined;
    if (!id) return null;
    const prev = byId.get(id);
    byId.set(id, {
      id,
      confidence: null,
      level: prev?.level === 'high' ? 'high' : d.confidence,
      evidence: [...new Set([...(prev?.evidence ?? []), ...Object.keys(d.evidence)])],
    });
  }
  return readResult(attempt, {
    submission_id: targetId(attempt.id),
    language: output.language,
    analyzer_version: DETECTOR_VERSION,
    algorithms: [...byId.values()],
  });
}

function readResult(attempt: { id: string; problemId: string }, raw: unknown) {
  const read = validateAnalyzerResult(
    raw,
    { submissionId: targetId(attempt.id), userId: '', problemId: attempt.problemId },
    '',
  );
  return read.state === 'detected' || read.state === 'none' ? read.result : null;
}

/** 保存済みデータの検証。確認済みの解法は、検出された候補の中から選ばれている必要がある。 */
export function isConfirmedMethods(
  attempt: { id: string; problemId: string },
  value: unknown,
): value is ConfirmedMethods {
  if (value === null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const result = readResult(attempt, v.result);
  return (
    !!result &&
    Number.isFinite(v.confirmedAt) &&
    Array.isArray(v.confirmed) &&
    v.confirmed.length > 0 &&
    v.confirmed.every((id) => result.algorithms.some((a) => a.id === id))
  );
}

export function saveMethods(
  data: StudyData,
  attemptId: string,
  result: AnalyzerResult,
  selected: readonly AlgorithmId[],
  now = Date.now(),
): StudyData {
  const confirmed = result.algorithms.map((a) => a.id).filter((id) => selected.includes(id));
  if (!confirmed.length || result.submission_id !== targetId(attemptId)) return data;
  return updateMethods(data, attemptId, { result, confirmed, confirmedAt: now });
}

export function clearMethods(data: StudyData, attemptId: string): StudyData {
  return updateMethods(data, attemptId, undefined);
}

function updateMethods(data: StudyData, id: string, methods: ConfirmedMethods | undefined) {
  return {
    ...data,
    attempts: data.attempts.map((a) => (a.id === id ? { ...a, methods } : a)),
  };
}

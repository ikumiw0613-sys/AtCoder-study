// Application-side contract only. No detector implementation or source code execution.
import { isAlgorithmId, type AlgorithmId } from './taxonomy';
export interface AnalyzerAlgorithm {
  id: AlgorithmId;
  confidence: number | null;
  /** 検出ルールの成立状況。確率ではない。 */
  level?: 'high' | 'medium';
  evidence: string[];
}
export interface AnalyzerResult {
  submission_id: string;
  language: string;
  algorithms: AnalyzerAlgorithm[];
  analyzer_version: string;
}
export interface KnownSubmission {
  submissionId: string;
  userId: string;
  problemId: string;
}
export type AnalyzerRead =
  | { state: 'disconnected' | 'unsupported' | 'failed'; reason: string }
  | { state: 'none' | 'detected'; result: AnalyzerResult; problemId: string };
export interface AnalyzerSource {
  read(submissionId: string): Promise<unknown>;
}
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
export function validateAnalyzerResult(
  raw: unknown,
  expected: KnownSubmission,
  activeUser: string,
): AnalyzerRead {
  const x = object(raw);
  if (!x) return { state: 'failed', reason: '不正な形式' };
  const id =
    typeof x.submission_id === 'string'
      ? x.submission_id
      : typeof x.submission_id === 'number' && Number.isSafeInteger(x.submission_id)
        ? String(x.submission_id)
        : null;
  if (id !== expected.submissionId || expected.userId.toLowerCase() !== activeUser.toLowerCase())
    return { state: 'failed', reason: '提出IDまたは利用者が一致しません' };
  if (
    typeof x.language !== 'string' ||
    !x.language.trim() ||
    typeof x.analyzer_version !== 'string' ||
    !x.analyzer_version.trim() ||
    !Array.isArray(x.algorithms)
  )
    return { state: 'failed', reason: '契約の必須項目が不足' };
  const algorithms: AnalyzerAlgorithm[] = [],
    seen = new Set<string>();
  for (const value of x.algorithms) {
    const a = object(value);
    if (!a || !isAlgorithmId(a.id) || seen.has(a.id))
      return { state: 'failed', reason: '未知または重複したID' };
    const confidence = a.confidence;
    if (
      confidence !== null &&
      (typeof confidence !== 'number' ||
        !Number.isFinite(confidence) ||
        confidence < 0 ||
        confidence > 1)
    )
      return { state: 'failed', reason: 'confidenceが不正' };
    if (
      !Array.isArray(a.evidence) ||
      !a.evidence.every((e) => typeof e === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(e))
    )
      return { state: 'failed', reason: '根拠識別子が不正' };
    const level = a.level;
    if (level !== undefined && level !== 'high' && level !== 'medium')
      return { state: 'failed', reason: '判定の段階が不正' };
    seen.add(a.id);
    algorithms.push({
      id: a.id,
      confidence,
      ...(level && { level }),
      evidence: a.evidence as string[],
    });
  }
  const result: AnalyzerResult = {
    submission_id: id,
    language: x.language,
    analyzer_version: x.analyzer_version,
    algorithms,
  };
  return { state: algorithms.length ? 'detected' : 'none', result, problemId: expected.problemId };
}
export async function readAnalyzer(
  source: AnalyzerSource | null,
  expected: KnownSubmission,
  activeUser: string,
): Promise<AnalyzerRead> {
  if (!source) return { state: 'disconnected', reason: '解析器未接続' };
  try {
    const raw = await source.read(expected.submissionId);
    if (raw === null) return { state: 'unsupported', reason: '対応結果なし' };
    return validateAnalyzerResult(raw, expected, activeUser);
  } catch {
    return { state: 'failed', reason: '解析結果の取得失敗' };
  }
}
export interface StoredAnalysis {
  submissionId: string;
  versions: Record<string, AnalyzerResult>;
  correction: AlgorithmId[] | null;
}
export function mergeAnalysis(
  existing: StoredAnalysis | null,
  next: AnalyzerRead,
): StoredAnalysis | null {
  if (next.state !== 'detected' && next.state !== 'none') return existing;
  const r = next.result;
  if (existing && existing.submissionId !== r.submission_id) return existing;
  const record = existing ?? { submissionId: r.submission_id, versions: {}, correction: null };
  if (Object.hasOwn(record.versions, r.analyzer_version)) return record;
  return { ...record, versions: { ...record.versions, [r.analyzer_version]: r } };
}

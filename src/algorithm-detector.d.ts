// algorithm-detector の公開 API のうち、このアプリが使う部分だけの型。
// 本体は TypeScript のソースで配布され、型検査の設定が異なるため、tsconfig の paths でここを参照する。
// 実物とのずれは tests/code_methods.test.ts が実際の検出器を動かして確認する。
export interface Detection {
  algorithmId: string;
  algorithm: string;
  confidence: 'high' | 'medium';
  evidence: Record<string, number>;
}
export interface Analyzer {
  analyze(request: { language: string; source: string }): {
    language: string;
    detections: Detection[];
  };
  dispose(): void;
}
export function createAnalyzer(options: {
  pythonGrammar: Uint8Array;
  runtimeWasmUrl?: string;
}): Promise<Analyzer>;
export function listDetectors(
  language: string,
): { language: string; id: string; displayName: string }[];
export class AnalysisError extends Error {
  readonly code: string;
}

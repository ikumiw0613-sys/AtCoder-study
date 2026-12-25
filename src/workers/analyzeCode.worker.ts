// 貼り付けたコードを端末内で構文解析する。コードは実行・保存・送信・ログ出力しない。
import { AnalysisError, createAnalyzer } from 'algorithm-detector';
import pythonGrammarUrl from 'tree-sitter-python/tree-sitter-python.wasm?url';
import runtimeWasmUrl from 'web-tree-sitter/web-tree-sitter.wasm?url';
import type { DetectorOutput } from '../domain/codeMethods';

export type WorkerReply = { ok: true; output: DetectorOutput } | { ok: false; code: string };

self.onmessage = async (event: MessageEvent<string>) => {
  let reply: WorkerReply;
  try {
    const response = await fetch(pythonGrammarUrl);
    if (!response.ok) throw new AnalysisError('WASM_INIT_FAILED');
    const analyzer = await createAnalyzer({
      pythonGrammar: new Uint8Array(await response.arrayBuffer()),
      runtimeWasmUrl,
    });
    try {
      reply = { ok: true, output: analyzer.analyze({ language: 'python', source: event.data }) };
    } finally {
      analyzer.dispose();
    }
  } catch (error) {
    // 元の例外には本文が含まれ得るため、種類だけを返す。
    reply = { ok: false, code: error instanceof AnalysisError ? error.code : 'WASM_INIT_FAILED' };
  }
  self.postMessage(reply);
};

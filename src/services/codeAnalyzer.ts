import type { DetectorOutput } from '../domain/codeMethods';
import type { WorkerReply } from '../workers/analyzeCode.worker';

const TIMEOUT_MS = 15000;
const MESSAGES: Record<string, string> = {
  EMPTY_INPUT: 'コードを貼り付けてください。',
  INPUT_TOO_LARGE: 'コードが長すぎます（上限 128,000 文字）。',
  SYNTAX_ERROR:
    'Python として読み取れませんでした。コード全体が貼り付けられているか、Python のコードかを確認してください。',
  TIMEOUT: '時間内に終わらなかったため、解析を中止しました。',
  WASM_INIT_FAILED: '解析の準備に失敗しました。通信状況を確認して再試行してください。',
};

/** 利用者にそのまま見せられる文言だけを持つ。コードの内容は含めない。 */
export class CodeAnalysisError extends Error {}
const failure = (code: string) =>
  new CodeAnalysisError(MESSAGES[code] ?? '解析に失敗しました。もう一度お試しください。');

/** 1回ごとに Worker を作り、終了・失敗・中断・時間切れのいずれでも破棄する。 */
export function analyzePythonCode(source: string, signal: AbortSignal): Promise<DetectorOutput> {
  if (!source.trim()) return Promise.reject(failure('EMPTY_INPUT'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/analyzeCode.worker.ts', import.meta.url), {
      type: 'module',
    });
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
      settle();
    };
    const fail = (code: string) => finish(() => reject(failure(code)));
    const onAbort = () => fail('ABORTED');
    const timer = setTimeout(() => fail('TIMEOUT'), TIMEOUT_MS);
    signal.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (reply.ok) finish(() => resolve(reply.output));
      else fail(reply.code);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail('WASM_INIT_FAILED');
    };
    worker.postMessage(source);
  });
}

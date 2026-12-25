/** AtCoder Problems の予想時間モデル。取得は1回にまとめ、失敗時は1.2秒以上空けて再試行できる。 */
let modelPromise: Promise<Record<string, unknown>> | null = null;
let lastModelRequest = 0;

export function loadModels() {
  if (!modelPromise)
    modelPromise = (async () => {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 1200 - (Date.now() - lastModelRequest))),
      );
      lastModelRequest = Date.now();
      return fetch('https://kenkoooo.com/atcoder/resources/problem-models.json', {
        credentials: 'omit',
        signal: AbortSignal.timeout(25000),
      });
    })()
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: unknown = await r.json();
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        return data as Record<string, unknown>;
      })
      .catch((e) => {
        modelPromise = null;
        throw e;
      });
  return modelPromise;
}

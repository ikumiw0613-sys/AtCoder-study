import type {
  CachedSubmission,
  ContestInfo,
  FetchProgress,
  RawAtCoderContest,
  RawAtCoderSubmission,
} from '../types';

export const ATCODER_PROBLEMS_BASE_URL = 'https://kenkoooo.com/atcoder';
export const SUBMISSIONS_PAGE_LIMIT = 500;
/** AtCoder Problems doc/api.md requires sleeping more than 1 second between accesses. */
export const DEFAULT_REQUEST_INTERVAL_MS = 1200;
const MAX_PAGES_GUARD = 200; // 100,000 submissions safety ceiling

export interface FetchSubmissionsOptions {
  userId: string;
  /** Existing cached submissions for the same user (for incremental updates) */
  existingSubmissions?: CachedSubmission[];
  /** Starting unix second for incremental fetch; omit or 0 for full fetch */
  fromSecond?: number;
  requestIntervalMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onProgress?: (progress: FetchProgress) => void;
  signal?: AbortSignal;
}

export interface FetchSubmissionsResult {
  submissions: CachedSubmission[];
  lastFetchedEpochSecond: number;
  pagesFetched: number;
  newCount: number;
  isComplete: boolean;
  /** Non-null when an error occurred mid-pagination; previously fetched complete pages are preserved cleanly */
  partialError: string | null;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function toCachedSubmission(raw: RawAtCoderSubmission): CachedSubmission {
  return {
    submissionId: raw.id,
    problemId: raw.problem_id,
    contestId: raw.contest_id,
    epochSecond: raw.epoch_second,
    result: raw.result,
  };
}

/**
 * Fetch user submissions from AtCoder Problems v3 API sequentially with:
 * - 500-item pagination via from_second
 * - >1s polite sleep between consecutive requests
 * - Deduplication by submissionId (handles multiple submissions within the same second)
 * - Infinite-loop protection if a page yields no new submission IDs or no timestamp progression
 */
export async function fetchUserSubmissions(
  options: FetchSubmissionsOptions,
): Promise<FetchSubmissionsResult> {
  const userId = options.userId.trim();
  if (!userId) {
    throw new Error('AtCoder ID を入力してください。');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const intervalMs = Math.max(0, options.requestIntervalMs ?? DEFAULT_REQUEST_INTERVAL_MS);
  const existing = options.existingSubmissions ?? [];
  const isIncremental = existing.length > 0 && (options.fromSecond ?? 0) > 0;

  const byId = new Map<number, CachedSubmission>();
  for (const s of existing) {
    byId.set(s.submissionId, s);
  }
  const initialSize = byId.size;

  let cursorSecond = Math.max(0, options.fromSecond ?? 0);
  let lastConfirmedEpochSecond = cursorSecond;
  let pagesFetched = 0;

  while (pagesFetched < MAX_PAGES_GUARD) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (pagesFetched > 0) {
      await sleepImpl(intervalMs, options.signal);
    }

    const url = `${ATCODER_PROBLEMS_BASE_URL}/atcoder-api/v3/user/submissions?user=${encodeURIComponent(userId)}&from_second=${cursorSecond}`;

    let response: Response;
    try {
      response = await fetchImpl(url, { signal: options.signal });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const message = `提出履歴の取得中に通信エラーが発生しました（${pagesFetched}ページ取得済み）。`;
      if (pagesFetched === 0 && !isIncremental) {
        throw new Error(message);
      }
      return {
        submissions: sortSubmissions(byId),
        lastFetchedEpochSecond: lastConfirmedEpochSecond,
        pagesFetched,
        newCount: byId.size - initialSize,
        isComplete: false,
        partialError: message,
      };
    }

    if (!response.ok) {
      const message =
        response.status === 429 || response.status === 503
          ? `AtCoder Problems API が混雑しています (HTTP ${response.status})。少し時間を置いて再試行してください。`
          : `AtCoder Problems API からエラーが返されました (HTTP ${response.status})。`;
      if (pagesFetched === 0 && !isIncremental) {
        throw new Error(message);
      }
      return {
        submissions: sortSubmissions(byId),
        lastFetchedEpochSecond: lastConfirmedEpochSecond,
        pagesFetched,
        newCount: byId.size - initialSize,
        isComplete: false,
        partialError: message,
      };
    }

    let page: RawAtCoderSubmission[];
    try {
      const json: unknown = await response.json();
      if (!Array.isArray(json)) {
        throw new Error('レスポンスが配列ではありません');
      }
      page = json as RawAtCoderSubmission[];
    } catch {
      const message = 'AtCoder Problems API のレスポンス解析に失敗しました。';
      if (pagesFetched === 0 && !isIncremental) {
        throw new Error(message);
      }
      return {
        submissions: sortSubmissions(byId),
        lastFetchedEpochSecond: lastConfirmedEpochSecond,
        pagesFetched,
        newCount: byId.size - initialSize,
        isComplete: false,
        partialError: message,
      };
    }

    pagesFetched += 1;

    if (page.length === 0) {
      options.onProgress?.({
        pagesFetched,
        fetchedCount: byId.size - initialSize,
        totalCount: byId.size,
        mode: isIncremental ? 'incremental' : 'full',
        message: `取得完了（全 ${byId.size.toLocaleString()} 件）`,
      });
      break;
    }

    let addedInPage = 0;
    let maxEpochInPage = cursorSecond;
    for (const raw of page) {
      if (
        typeof raw?.id !== 'number' ||
        typeof raw?.epoch_second !== 'number' ||
        typeof raw?.problem_id !== 'string' ||
        typeof raw?.contest_id !== 'string' ||
        typeof raw?.result !== 'string'
      ) {
        continue;
      }
      if (!byId.has(raw.id)) {
        byId.set(raw.id, toCachedSubmission(raw));
        addedInPage += 1;
      }
      if (raw.epoch_second > maxEpochInPage) {
        maxEpochInPage = raw.epoch_second;
      }
    }

    lastConfirmedEpochSecond = maxEpochInPage;

    options.onProgress?.({
      pagesFetched,
      fetchedCount: byId.size - initialSize,
      totalCount: byId.size,
      mode: isIncremental ? 'incremental' : 'full',
      message: `${pagesFetched}ページ目を取得（累計 ${byId.size.toLocaleString()} 件）`,
    });

    // End of pagination: API returned fewer than 500 items
    if (page.length < SUBMISSIONS_PAGE_LIMIT) {
      break;
    }

    // Infinite-loop protection:
    // Normally we re-query from `maxEpochInPage` to avoid missing same-second submissions.
    // If all 500 items share the exact same `epoch_second` as `cursorSecond` (or no new IDs were added),
    // advance by +1 second (or stop if no new IDs at all) so we never loop forever.
    if (addedInPage === 0) {
      break;
    }
    if (maxEpochInPage <= cursorSecond) {
      cursorSecond = maxEpochInPage + 1;
    } else {
      cursorSecond = maxEpochInPage;
    }
  }

  return {
    submissions: sortSubmissions(byId),
    lastFetchedEpochSecond: lastConfirmedEpochSecond,
    pagesFetched,
    newCount: byId.size - initialSize,
    isComplete: true,
    partialError: null,
  };
}

function sortSubmissions(byId: Map<number, CachedSubmission>): CachedSubmission[] {
  return Array.from(byId.values()).sort((a, b) => {
    if (a.epochSecond !== b.epochSecond) return a.epochSecond - b.epochSecond;
    return a.submissionId - b.submissionId;
  });
}

/**
 * Fetch contests list from AtCoder Problems static resource.
 * Trims to minimal fields needed for contest-window classification.
 */
export async function fetchContests(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ContestInfo[]> {
  const url = `${ATCODER_PROBLEMS_BASE_URL}/resources/contests.json`;
  const response = await fetchImpl(url, { signal });
  if (!response.ok) {
    throw new Error(`コンテスト情報の取得に失敗しました (HTTP ${response.status})`);
  }
  const rawList = (await response.json()) as RawAtCoderContest[];
  if (!Array.isArray(rawList)) {
    throw new Error('コンテスト情報のJSON形式が不正です');
  }
  return rawList
    .filter(
      (c) =>
        typeof c?.id === 'string' &&
        typeof c?.start_epoch_second === 'number' &&
        typeof c?.duration_second === 'number',
    )
    .map((c) => ({
      id: c.id,
      startEpochSecond: c.start_epoch_second,
      durationSecond: c.duration_second,
      title: typeof c.title === 'string' ? c.title : c.id,
    }));
}

import type {
  CachedSubmission,
  ContestInfo,
  FetchProgress,
  OfficialRatingInfo,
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
      if (
        !Array.isArray(json) ||
        json.length > SUBMISSIONS_PAGE_LIMIT ||
        json.some(
          (raw: RawAtCoderSubmission) =>
            !raw ||
            !Number.isSafeInteger(raw.id) ||
            !Number.isSafeInteger(raw.epoch_second) ||
            raw.epoch_second < cursorSecond ||
            typeof raw.problem_id !== 'string' ||
            typeof raw.contest_id !== 'string' ||
            typeof raw.result !== 'string' ||
            typeof raw.user_id !== 'string' ||
            raw.user_id.toLowerCase() !== userId.toLowerCase(),
        )
      ) {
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

    // A full page with no cursor progress can hide submissions sharing that second.
    // Never skip them or mark a possibly incomplete history as complete.
    if (addedInPage === 0 || maxEpochInPage <= cursorSecond || pagesFetched >= MAX_PAGES_GUARD) {
      return {
        submissions: sortSubmissions(byId),
        lastFetchedEpochSecond: lastConfirmedEpochSecond,
        pagesFetched,
        newCount: byId.size - initialSize,
        isComplete: false,
        partialError: '取得範囲の完全性を確認できませんでした（同一秒の上限または取得上限）。',
      };
    }
    cursorSecond = maxEpochInPage;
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

function normalizeContestEntries(rawList: unknown): ContestInfo[] | null {
  if (!Array.isArray(rawList)) return null;
  const out: ContestInfo[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<ContestInfo & RawAtCoderContest>;
    const id = typeof obj.id === 'string' ? obj.id.toLowerCase() : null;
    const start =
      typeof obj.startEpochSecond === 'number'
        ? obj.startEpochSecond
        : typeof obj.start_epoch_second === 'number'
          ? obj.start_epoch_second
          : null;
    const duration =
      typeof obj.durationSecond === 'number'
        ? obj.durationSecond
        : typeof obj.duration_second === 'number'
          ? obj.duration_second
          : null;
    if (id && start !== null && duration !== null) {
      out.push({
        id,
        startEpochSecond: start,
        durationSecond: duration,
        title: typeof obj.title === 'string' ? obj.title : id,
      });
    }
  }
  return out.length > 0 ? out : null;
}

/**
 * Fetch contests metadata with 3-tier resilience:
 * 1. Same-origin `/api/contests` (server-side proxy avoiding CloudFront CORS cache mismatches)
 * 2. Direct AtCoder Problems `resources/contests.json`
 * 3. Bundled static baseline `/data/contests.json` (ABC/ARC/AGC coverage)
 */
export async function fetchContests(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ContestInfo[]> {
  const candidates = [
    '/api/contests',
    `${ATCODER_PROBLEMS_BASE_URL}/resources/contests.json`,
    '/data/contests.json',
  ];

  let lastStatus: string | null = null;
  for (const url of candidates) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) {
        lastStatus = `${url}: HTTP ${response.status}`;
        continue;
      }
      const raw: unknown = await response.json();
      const parsed = normalizeContestEntries(raw);
      if (parsed) {
        return parsed;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      lastStatus = err instanceof Error ? err.message : 'network error';
    }
  }

  throw new Error(
    `コンテスト開催日時の取得に失敗しました (${lastStatus ?? 'すべての取得経路でエラー'})。`,
  );
}

/**
 * Fetch official AtCoder Algorithm rating via same-origin `/api/rating?user={userId}`.
 * Never fabricates or substitutes an estimated rating on failure.
 */
export async function fetchOfficialAlgorithmRating(
  userId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<OfficialRatingInfo> {
  const trimmed = userId.trim();
  const sourceUrl = `https://atcoder.jp/users/${encodeURIComponent(trimmed)}?contestType=algo&lang=en`;
  const fetchedAt = new Date().toISOString();

  try {
    const response = await fetchImpl(`/api/rating?user=${encodeURIComponent(trimmed)}`, { signal });

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as Partial<OfficialRatingInfo>;
      if (
        data.status === 'rated' ||
        data.status === 'unrated' ||
        data.status === 'not_found' ||
        data.status === 'error'
      ) {
        return {
          status: data.status,
          userId: data.userId ?? trimmed,
          contestType: 'algo',
          rating: typeof data.rating === 'number' ? data.rating : null,
          highestRating: typeof data.highestRating === 'number' ? data.highestRating : null,
          ratedMatches: typeof data.ratedMatches === 'number' ? data.ratedMatches : 0,
          lastContestName: typeof data.lastContestName === 'string' ? data.lastContestName : null,
          lastContestEndEpochSecond:
            typeof data.lastContestEndEpochSecond === 'number'
              ? data.lastContestEndEpochSecond
              : null,
          participatedContestIds: Array.isArray(data.participatedContestIds)
            ? data.participatedContestIds
            : null,
          sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : sourceUrl,
          fetchedAt: typeof data.fetchedAt === 'string' ? data.fetchedAt : fetchedAt,
          errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : null,
        };
      }
    }

    return {
      status: 'error',
      userId: trimmed,
      contestType: 'algo',
      rating: null,
      highestRating: null,
      ratedMatches: 0,
      lastContestName: null,
      lastContestEndEpochSecond: null,
      participatedContestIds: null,
      sourceUrl,
      fetchedAt,
      errorMessage: `公式レート取得 API から不正な応答が返されました (HTTP ${response.status})。`,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'error',
      userId: trimmed,
      contestType: 'algo',
      rating: null,
      highestRating: null,
      ratedMatches: 0,
      lastContestName: null,
      lastContestEndEpochSecond: null,
      participatedContestIds: null,
      sourceUrl,
      fetchedAt,
      errorMessage: '公式 Algorithm レートの自動取得に接続できませんでした。',
    };
  }
}

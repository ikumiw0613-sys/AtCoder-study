import type { CachedSubmission, ContestInfo, UserCacheData } from '../types';

export const USER_CACHE_SCHEMA_VERSION = 1;
export const CONTESTS_CACHE_SCHEMA_VERSION = 1;

const USER_CACHE_KEY = 'algonote:v1:userCache';
const CONTESTS_CACHE_KEY = 'algonote:v1:contestsCache';
const CONTESTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveCacheResult {
  saved: boolean;
  warning: string | null;
}

interface ContestsCachePayload {
  schemaVersion: number;
  cachedAt: number;
  contests: ContestInfo[];
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidSubmission(item: unknown): item is CachedSubmission {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.submissionId === 'number' &&
    typeof obj.problemId === 'string' &&
    typeof obj.contestId === 'string' &&
    typeof obj.epochSecond === 'number' &&
    typeof obj.result === 'string'
  );
}

export function loadUserCache(
  storage: StorageLike | null = getDefaultStorage(),
): { data: UserCacheData | null; warning: string | null } {
  if (!storage) {
    return { data: null, warning: 'ブラウザのストレージを利用できない環境のため、キャッシュなしで動作します。' };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(USER_CACHE_KEY);
  } catch {
    return { data: null, warning: 'キャッシュの読み込みに失敗しました。' };
  }

  if (!raw) {
    return { data: null, warning: null };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<UserCacheData>;
    if (
      parsed.schemaVersion !== USER_CACHE_SCHEMA_VERSION ||
      typeof parsed.userId !== 'string' ||
      !Array.isArray(parsed.submissions) ||
      typeof parsed.lastFetchedEpochSecond !== 'number' ||
      typeof parsed.isComplete !== 'boolean'
    ) {
      storage.removeItem(USER_CACHE_KEY);
      return {
        data: null,
        warning: '保存済みキャッシュの形式が古いか破損していたためリセットしました。',
      };
    }

    const validSubmissions = parsed.submissions.filter(isValidSubmission);
    if (validSubmissions.length !== parsed.submissions.length) {
      storage.removeItem(USER_CACHE_KEY);
      return {
        data: null,
        warning: '保存済みキャッシュの一部に破損を検知したためリセットしました。',
      };
    }

    return {
      data: {
        schemaVersion: USER_CACHE_SCHEMA_VERSION,
        userId: parsed.userId,
        submissions: validSubmissions,
        lastFetchedEpochSecond: parsed.lastFetchedEpochSecond,
        isComplete: parsed.isComplete,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        manualRating:
          typeof parsed.manualRating === 'number' && Number.isFinite(parsed.manualRating)
            ? parsed.manualRating
            : null,
        participatedContestIds: Array.isArray(parsed.participatedContestIds)
          ? parsed.participatedContestIds.filter((x): x is string => typeof x === 'string')
          : null,
      },
      warning: null,
    };
  } catch {
    try {
      storage.removeItem(USER_CACHE_KEY);
    } catch {
      // ignore cleanup error
    }
    return {
      data: null,
      warning: '保存済みキャッシュが破損していたためリセットしました。',
    };
  }
}

export function saveUserCache(
  data: UserCacheData,
  storage: StorageLike | null = getDefaultStorage(),
): SaveCacheResult {
  if (!storage) {
    return {
      saved: false,
      warning: 'LocalStorageを利用できないため、今回の取得結果はメモリ上のみで保持されます。',
    };
  }

  const serialized = JSON.stringify(data);
  try {
    storage.setItem(USER_CACHE_KEY, serialized);
    return { saved: true, warning: null };
  } catch {
    // Retry once after evicting contests cache in case of quota pressure
    try {
      storage.removeItem(CONTESTS_CACHE_KEY);
      storage.setItem(USER_CACHE_KEY, serialized);
      return {
        saved: true,
        warning: 'ストレージ容量確保のためコンテストキャッシュを削除して保存しました。',
      };
    } catch {
      return {
        saved: false,
        warning:
          'LocalStorageの容量上限に達したため提出履歴を保存できませんでした（既存の正常なキャッシュは維持されます）。',
      };
    }
  }
}

export function clearUserCache(
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(USER_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function loadContestsCache(
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now(),
): ContestInfo[] | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONTESTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ContestsCachePayload>;
    if (
      parsed.schemaVersion !== CONTESTS_CACHE_SCHEMA_VERSION ||
      typeof parsed.cachedAt !== 'number' ||
      !Array.isArray(parsed.contests)
    ) {
      storage.removeItem(CONTESTS_CACHE_KEY);
      return null;
    }
    if (nowMs - parsed.cachedAt > CONTESTS_CACHE_TTL_MS) {
      return null;
    }
    return parsed.contests;
  } catch {
    return null;
  }
}

export function saveContestsCache(
  contests: ContestInfo[],
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const payload: ContestsCachePayload = {
      schemaVersion: CONTESTS_CACHE_SCHEMA_VERSION,
      cachedAt: nowMs,
      contests,
    };
    storage.setItem(CONTESTS_CACHE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

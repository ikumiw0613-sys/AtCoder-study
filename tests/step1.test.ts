import { describe, expect, it, vi } from 'vitest';
import {
  clipDifficulty,
  getDifficultyBand,
  getPointsToNextColor,
  getRatingTier,
} from '../src/domain/difficulty';
import { fetchUserSubmissions, SUBMISSIONS_PAGE_LIMIT } from '../src/services/atcoder';
import {
  loadUserCache,
  saveUserCache,
  USER_CACHE_SCHEMA_VERSION,
  type StorageLike,
} from '../src/services/storage';
import type { RawAtCoderSubmission, UserCacheData } from '../src/types';

function createMemoryStorage(quotaBytes = Number.POSITIVE_INFINITY): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      if (value.length > quotaBytes) {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('Step 1: difficulty clipping and rating tiers', () => {
  it('clips raw difficulties below 400 smoothly and keeps >= 400 unchanged', () => {
    expect(clipDifficulty(null)).toBeNull();
    expect(clipDifficulty(400)).toBe(400);
    expect(clipDifficulty(1250)).toBe(1250);
    expect(clipDifficulty(0)).toBe(Math.round(400 / Math.exp(1))); // 147
    expect(clipDifficulty(-800)).toBe(Math.round(400 / Math.exp(3))); // 20
    expect(clipDifficulty(-1303)).toBeGreaterThanOrEqual(0);
    expect(clipDifficulty(-1303)).toBeLessThan(400);
  });

  it('assigns difficulty bands and rating tiers accurately', () => {
    expect(getDifficultyBand(null)).toBeNull();
    expect(getDifficultyBand(0)?.id).toBe('0-399');
    expect(getDifficultyBand(399)?.id).toBe('0-399');
    expect(getDifficultyBand(400)?.id).toBe('400-799');
    expect(getDifficultyBand(1199)?.id).toBe('800-1199');
    expect(getDifficultyBand(1200)?.id).toBe('1200-1599');
    expect(getDifficultyBand(2500)?.id).toBe('2000+');

    expect(getRatingTier(1050).id).toBe('green');
    expect(getRatingTier(1050).nextTierLabelJa).toBe('水');
    expect(getPointsToNextColor(1050)).toBe(150);
    expect(getRatingTier(1200).id).toBe('cyan');
    expect(getPointsToNextColor(1200)).toBe(400);
    expect(getRatingTier(null).id).toBe('unrated');
  });
});

describe('Step 1: AtCoder Problems submission fetching', () => {
  const makeRaw = (id: number, epoch: number, problemId = 'abc300_a'): RawAtCoderSubmission => ({
    id,
    epoch_second: epoch,
    problem_id: problemId,
    contest_id: 'abc300',
    user_id: 'tester',
    result: 'AC',
  });

  it('paginates 500-item pages, sleeps between requests, and deduplicates same-second submissions', async () => {
    const page1: RawAtCoderSubmission[] = Array.from({ length: SUBMISSIONS_PAGE_LIMIT }, (_, i) =>
      makeRaw(i + 1, 1000 + Math.floor(i / 2)),
    );
    const lastEpochPage1 = page1[page1.length - 1]!.epoch_second;
    // Page 2 overlaps on lastEpochPage1 (duplicate ID 500) + adds same-second new ID 501 + later ID 502
    const page2: RawAtCoderSubmission[] = [
      makeRaw(500, lastEpochPage1),
      makeRaw(501, lastEpochPage1),
      makeRaw(502, lastEpochPage1 + 10),
    ];

    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const body = calls.length === 1 ? page1 : page2;
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const sleepMock = vi.fn(async () => {});

    const res = await fetchUserSubmissions({
      userId: 'tester',
      requestIntervalMs: 1200,
      fetchImpl: fetchMock as unknown as typeof fetch,
      sleepImpl: sleepMock,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('from_second=0');
    expect(calls[1]).toContain(`from_second=${lastEpochPage1}`);
    expect(sleepMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).toHaveBeenCalledWith(1200, undefined);
    expect(res.isComplete).toBe(true);
    expect(res.submissions).toHaveLength(502);
    expect(res.lastFetchedEpochSecond).toBe(lastEpochPage1 + 10);
  });

  it('prevents infinite loops when all 500 items have the same epoch_second', async () => {
    const page1: RawAtCoderSubmission[] = Array.from({ length: SUBMISSIONS_PAGE_LIMIT }, (_, i) =>
      makeRaw(i + 1, 5000),
    );
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify(calls.length === 1 ? page1 : []), { status: 200 });
    });

    const res = await fetchUserSubmissions({
      userId: 'tester',
      fromSecond: 5000,
      requestIntervalMs: 0,
      fetchImpl: fetchMock as unknown as typeof fetch,
      sleepImpl: async () => {},
    });

    expect(calls).toHaveLength(1);
    expect(res.isComplete).toBe(false);
    expect(res.partialError).toMatch(/完全性/);
    expect(res.submissions).toHaveLength(500);
  });

  it('handles API failure on first page by throwing and mid-pagination by preserving completed pages', async () => {
    const failFirst = vi.fn(async () => new Response('Server Error', { status: 503 }));
    await expect(
      fetchUserSubmissions({
        userId: 'tester',
        fetchImpl: failFirst as unknown as typeof fetch,
        sleepImpl: async () => {},
      }),
    ).rejects.toThrow(/HTTP 503/);

    const page1: RawAtCoderSubmission[] = Array.from({ length: SUBMISSIONS_PAGE_LIMIT }, (_, i) =>
      makeRaw(i + 1, 1000 + i),
    );
    let attempt = 0;
    const failSecond = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) return new Response(JSON.stringify(page1), { status: 200 });
      return new Response('Internal Error', { status: 500 });
    });

    const partial = await fetchUserSubmissions({
      userId: 'tester',
      requestIntervalMs: 0,
      fetchImpl: failSecond as unknown as typeof fetch,
      sleepImpl: async () => {},
    });
    expect(partial.isComplete).toBe(false);
    expect(partial.partialError).toMatch(/HTTP 500/);
    expect(partial.submissions).toHaveLength(500);
    expect(partial.lastFetchedEpochSecond).toBe(1499);
  });
});

describe('Step 1: LocalStorage cache resilience', () => {
  const sampleCache: UserCacheData = {
    schemaVersion: USER_CACHE_SCHEMA_VERSION,
    userId: 'alice',
    submissions: [
      {
        submissionId: 1,
        problemId: 'abc300_a',
        contestId: 'abc300',
        epochSecond: 1700000000,
        result: 'AC',
      },
    ],
    lastFetchedEpochSecond: 1700000000,
    isComplete: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    officialRating: null,
    manualRating: 1050,
    participatedContestIds: null,
  };

  it('round-trips valid cache data', () => {
    const storage = createMemoryStorage();
    expect(saveUserCache(sampleCache, storage).saved).toBe(true);
    const loaded = loadUserCache(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.data?.userId).toBe('alice');
    expect(loaded.data?.manualRating).toBe(1050);
  });

  it('recovers gracefully from corrupted JSON or outdated schema version', () => {
    const storage = createMemoryStorage();
    storage.setItem('algonote:v1:userCache', '{broken json');
    const loadedCorrupt = loadUserCache(storage);
    expect(loadedCorrupt.data).toBeNull();
    expect(loadedCorrupt.warning).toMatch(/破損/);

    storage.setItem(
      'algonote:v1:userCache',
      JSON.stringify({ ...sampleCache, schemaVersion: 999 }),
    );
    const loadedOld = loadUserCache(storage);
    expect(loadedOld.data).toBeNull();
    expect(loadedOld.warning).toMatch(/形式/);
  });

  it('does not crash on QuotaExceededError', () => {
    const tinyStorage = createMemoryStorage(10);
    const res = saveUserCache(sampleCache, tinyStorage);
    expect(res.saved).toBe(false);
    expect(res.warning).toMatch(/容量上限/);
  });
});

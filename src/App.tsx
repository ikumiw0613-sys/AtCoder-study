import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ContestInfo,
  FetchProgress,
  LoadedCatalog,
  UserCacheData,
} from './types';
import { loadCatalog } from './services/catalog';
import { fetchContests, fetchUserSubmissions } from './services/atcoder';
import {
  clearUserCache,
  loadContestsCache,
  loadUserCache,
  saveContestsCache,
  saveUserCache,
  USER_CACHE_SCHEMA_VERSION,
} from './services/storage';
import { UserInput } from './components/UserInput';
import { RatingSummary } from './components/RatingSummary';
import styles from './App.module.css';

export function App() {
  const [catalog, setCatalog] = useState<LoadedCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [contests, setContests] = useState<ContestInfo[]>([]);
  const [userCache, setUserCache] = useState<UserCacheData | null>(() => loadUserCache().data);
  const [notice, setNotice] = useState<string | null>(() => loadUserCache().warning);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    loadCatalog()
      .then((loaded) => {
        if (active) setCatalog(loaded);
      })
      .catch((err: unknown) => {
        if (active) {
          setCatalogError(
            err instanceof Error ? err.message : '問題カタログの読み込みに失敗しました。',
          );
        }
      });

    const cachedContests = loadContestsCache();
    if (cachedContests) {
      setContests(cachedContests);
    } else {
      fetchContests()
        .then((list) => {
          if (active) {
            setContests(list);
            saveContestsCache(list);
          }
        })
        .catch(() => {
          // Contests fetch failure should not crash the app; analysis degrades gracefully.
        });
    }

    return () => {
      active = false;
    };
  }, []);

  const handleFetch = useCallback(
    async (userId: string, forceFullRefresh: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setError(null);
      setNotice(null);

      const isSameUser =
        userCache !== null && userCache.userId.toLowerCase() === userId.toLowerCase();
      const useIncremental = !forceFullRefresh && isSameUser && userCache.isComplete;

      setProgress({
        pagesFetched: 0,
        fetchedCount: 0,
        totalCount: useIncremental ? userCache.submissions.length : 0,
        mode: useIncremental ? 'incremental' : 'full',
        message: useIncremental ? '前回の続きから差分を取得中...' : '提出履歴を取得中...',
      });

      try {
        // Ensure contests are loaded if not cached yet
        if (contests.length === 0) {
          try {
            const list = await fetchContests(fetch, controller.signal);
            setContests(list);
            saveContestsCache(list);
          } catch {
            setNotice('コンテスト開催日時の取得に失敗しました。本番・練習の判定が一部制限されます。');
          }
        }

        const result = await fetchUserSubmissions({
          userId,
          existingSubmissions: useIncremental ? userCache.submissions : [],
          fromSecond: useIncremental ? userCache.lastFetchedEpochSecond : 0,
          signal: controller.signal,
          onProgress: (p) => setProgress(p),
        });

        const nextCache: UserCacheData = {
          schemaVersion: USER_CACHE_SCHEMA_VERSION,
          userId,
          submissions: result.submissions,
          lastFetchedEpochSecond: result.lastFetchedEpochSecond,
          isComplete: result.isComplete,
          updatedAt: new Date().toISOString(),
          manualRating: isSameUser ? userCache.manualRating : null,
          participatedContestIds: isSameUser ? userCache.participatedContestIds : null,
        };

        setUserCache(nextCache);
        const saveResult = saveUserCache(nextCache);

        if (result.partialError) {
          setError(`${result.partialError} 取得済みページまでを保持しています。`);
        } else if (result.submissions.length === 0) {
          setNotice(
            `「${userId}」の提出履歴は見つかりませんでした（存在しない ID または未提出の可能性があります）。`,
          );
        } else if (saveResult.warning) {
          setNotice(saveResult.warning);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setNotice('データ取得を中断しました。既存のキャッシュは維持されています。');
        } else {
          setError(
            err instanceof Error
              ? err.message
              : '提出履歴の取得中に予期しないエラーが発生しました。',
          );
        }
      } finally {
        setIsLoading(false);
        setProgress(null);
      }
    },
    [contests.length, userCache],
  );

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleClearCache = useCallback(() => {
    clearUserCache();
    setUserCache(null);
    setNotice('保存済みキャッシュを削除しました。');
    setError(null);
  }, []);

  const handleSaveManualRating = useCallback(
    (rating: number | null) => {
      if (!userCache) return;
      const updated: UserCacheData = { ...userCache, manualRating: rating };
      setUserCache(updated);
      const res = saveUserCache(updated);
      if (res.warning) setNotice(res.warning);
    },
    [userCache],
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>AlgoNote</h1>
          <p className={styles.subtitle}>
            次の色に行くために、今の自分に何が足りないのかを明らかにする
          </p>
        </div>
        {catalog && (
          <div className={styles.catalogBadge}>
            カタログ: {catalog.meta.contestRange}（{catalog.meta.totalProblems.toLocaleString()}問 /
            タグ付き {catalog.meta.taggedProblems.toLocaleString()}問）
          </div>
        )}
      </header>

      <main className={styles.main}>
        {catalogError && (
          <div className={styles.errorBanner} role="alert">
            {catalogError}
          </div>
        )}

        <UserInput
          initialUserId={userCache?.userId ?? ''}
          isLoading={isLoading}
          progress={progress}
          hasCacheForCurrentUser={userCache !== null}
          cacheUpdatedAt={userCache?.updatedAt ?? null}
          onFetch={handleFetch}
          onCancel={handleCancel}
          onClearCache={handleClearCache}
        />

        {error && (
          <div className={styles.errorBanner} role="alert">
            {error}
          </div>
        )}

        {notice && (
          <div className={styles.noticeBanner} role="status">
            {notice}
          </div>
        )}

        {userCache && (
          <>
            <RatingSummary
              userId={userCache.userId}
              manualRating={userCache.manualRating}
              estimatedRating={null}
              onSaveManualRating={handleSaveManualRating}
            />

            <section className={styles.card}>
              <h2 className={styles.sectionTitle}>取得済みデータサマリ（Step 1 基盤）</h2>
              <p className={styles.bodyText}>
                提出履歴: <strong>{userCache.submissions.length.toLocaleString()}</strong> 件 ／
                コンテスト情報: <strong>{contests.length.toLocaleString()}</strong> 件 ／
                同期状態: <strong>{userCache.isComplete ? '完了' : '一部未完了'}</strong>
              </p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

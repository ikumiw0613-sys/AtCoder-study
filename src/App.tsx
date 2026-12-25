import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContestInfo, FetchProgress, LoadedCatalog, UserCacheData } from './types';
import { loadBenchmarks, loadCatalog } from './services/catalog';
import {
  fetchContests,
  fetchOfficialAlgorithmRating,
  fetchUserSubmissions,
} from './services/atcoder';
import {
  clearUserCache,
  loadContestsCache,
  loadUserCache,
  saveContestsCache,
  saveUserCache,
  USER_CACHE_SCHEMA_VERSION,
} from './services/storage';
import { analyzeUserPerformance } from './domain/analyze';
import type { BenchmarksPayload } from './domain/compare';
import { getRatingTier } from './domain/difficulty';
import { Sidebar, type PageId } from './components/Sidebar';
import { RatingSummary } from './components/RatingSummary';
import { StudyWorkspace } from './components/StudyWorkspace';
import { ended } from './domain/study';
import { LearningHistory } from './components/LearningHistory';
import { Settings } from './components/Settings';
import { TemporaryCodeAnalysis } from './components/TemporaryCodeAnalysis';
import { MenuIcon, RefreshIcon } from './components/Icons';
import styles from './App.module.css';

const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  home: {
    title: 'ホーム',
    subtitle: '今日の1問から、学習の変化を確認する',
  },
  analysis: {
    title: '苦手分析',
    subtitle: '観測した実績・分類の根拠・判断できない範囲',
  },
  problems: { title: '問題一覧', subtitle: '解法を伏せて問題を探す' },
  review: { title: '復習', subtitle: '期限が来た問題を解き直す' },
  practice: { title: '演習', subtitle: '問題を解いて、結果を記録する' },
  history: {
    title: '学習履歴',
    subtitle: '問題単位に整理された取り組み記録（JST）',
  },
  'code-analysis': {
    title: 'コード解析',
    subtitle: '静的解析器の動作確認用（コードと結果は保存しません）',
  },
  settings: {
    title: '設定',
    subtitle: 'ユーザー切替・データ同期・キャッシュ管理',
  },
};

export function App() {
  const [catalog, setCatalog] = useState<LoadedCatalog | null>(null);
  const [benchmarks, setBenchmarks] = useState<BenchmarksPayload | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [contests, setContests] = useState<ContestInfo[]>([]);
  const [userCache, setUserCache] = useState<UserCacheData | null>(() => loadUserCache().data);
  const [notice, setNotice] = useState<string | null>(() => loadUserCache().warning);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingRating, setIsFetchingRating] = useState(false);
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const [localMode, setLocalMode] = useState(() => {
    try {
      return localStorage.getItem('algonote:v2:activeScope') === 'guest';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('algonote:v2:activeScope', localMode ? 'guest' : 'account');
    } catch {
      /* scope persistence is optional */
    }
  }, [localMode]);
  const [activePage, setActivePage] = useState<PageId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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

    loadBenchmarks().then((loadedBench) => {
      if (active) setBenchmarks(loadedBench);
    });

    const cachedContests = loadContestsCache();
    if (cachedContests) {
      setContests(cachedContests);
    } else {
      // Local verified baseline makes offline practice available before remote refresh.
      fetch('/data/contests.json')
        .then((r) => (r.ok ? r.json() : []))
        .then((list: ContestInfo[]) => {
          if (active && Array.isArray(list))
            setContests((previous) => (previous.length ? previous : list));
        })
        .catch(() => {});
      fetchContests()
        .then((list) => {
          if (active) {
            setContests(list);
            saveContestsCache(list);
          }
        })
        .catch(() => {
          // Contests fetch failure degrades gracefully
        });
    }

    return () => {
      active = false;
    };
  }, []);

  const activeCache = localMode ? null : userCache;
  const officialRatingValue =
    activeCache?.officialRating?.status === 'rated' ? activeCache.officialRating.rating : null;

  const analysis = useMemo(() => {
    if (!catalog || !activeCache) return null;
    return analyzeUserPerformance({
      catalog,
      submissions: activeCache.submissions,
      contests,
      officialRating: officialRatingValue,
      manualRating: activeCache.manualRating,
      participatedContestIds:
        activeCache.officialRating?.participatedContestIds ?? activeCache.participatedContestIds,
    });
  }, [catalog, activeCache, contests, officialRatingValue]);

  const ratingUser = userCache?.officialRating === null ? userCache.userId : null;
  useEffect(() => {
    if (!ratingUser || isLoading) return;
    const controller = new AbortController();
    setIsFetchingRating(true);
    fetchOfficialAlgorithmRating(ratingUser, fetch, controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setUserCache((prev) => {
          if (!prev || prev.userId.toLowerCase() !== ratingUser.toLowerCase()) return prev;
          const updated = { ...prev, officialRating: info };
          saveUserCache(updated);
          return updated;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setIsFetchingRating(false);
      });
    return () => controller.abort();
  }, [ratingUser, isLoading]);
  const handleFetch = useCallback(
    async (userId: string, forceFullRefresh: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setIsFetchingRating(true);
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
        message: useIncremental ? '差分を取得中...' : '提出履歴・公式レートを取得中...',
      });

      try {
        const ratingPromise = fetchOfficialAlgorithmRating(userId, fetch, controller.signal);

        if (contests.length === 0) {
          try {
            const list = await fetchContests(fetch, controller.signal);
            setContests(list);
            saveContestsCache(list);
          } catch {
            setNotice(
              'コンテスト開催日時の取得に失敗しました。本番・練習の判定が一部制限されます。',
            );
          }
        }

        const [result, officialRating] = await Promise.all([
          fetchUserSubmissions({
            userId,
            existingSubmissions: useIncremental ? userCache.submissions : [],
            fromSecond: useIncremental ? userCache.lastFetchedEpochSecond : 0,
            signal: controller.signal,
            onProgress: (p) => {
              if (abortRef.current === controller) setProgress(p);
            },
          }),
          ratingPromise,
        ]);

        if (controller.signal.aborted || abortRef.current !== controller) return;
        if (result.partialError && userCache) {
          setError(result.partialError + ' 前回の取得データを保持しています。');
          return;
        }
        const nextCache: UserCacheData = {
          schemaVersion: USER_CACHE_SCHEMA_VERSION,
          userId,
          submissions: result.submissions,
          lastFetchedEpochSecond: result.lastFetchedEpochSecond,
          isComplete: result.isComplete,
          updatedAt: new Date().toISOString(),
          officialRating,
          manualRating: isSameUser ? userCache.manualRating : null,
          participatedContestIds:
            officialRating.participatedContestIds ??
            (isSameUser ? userCache.participatedContestIds : null),
        };

        setUserCache(nextCache);
        setLocalMode(false);
        setActivePage('home');
        const saveResult = saveUserCache(nextCache);

        if (saveResult.warning) setNotice(saveResult.warning);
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
        if (abortRef.current !== controller) return;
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
        if (abortRef.current === controller) {
          setIsLoading(false);
          setIsFetchingRating(false);
          setProgress(null);
        }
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
    setActivePage('home');
    setNotice('保存済みキャッシュを削除しました。');
    setError(null);
  }, []);

  const handleRetryOfficialRating = useCallback(async () => {
    if (!userCache || isFetchingRating) return;
    setIsFetchingRating(true);
    try {
      const info = await fetchOfficialAlgorithmRating(userCache.userId);
      setUserCache((prev) => {
        if (!prev || prev.userId.toLowerCase() !== userCache.userId.toLowerCase()) return prev;
        const updated: UserCacheData = {
          ...prev,
          officialRating: info,
          participatedContestIds: info.participatedContestIds ?? prev.participatedContestIds,
        };
        saveUserCache(updated);
        return updated;
      });
    } finally {
      setIsFetchingRating(false);
    }
  }, [userCache, isFetchingRating]);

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

  const displayTier = getRatingTier(officialRatingValue ?? activeCache?.manualRating ?? null);
  const pageHeader = PAGE_TITLES[activePage];

  return (
    <div className={styles.shell}>
      <header className={styles.mobileTopBar}>
        <div className={styles.mobileBrandGroup}>
          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setMobileMenuOpen(true)}
            aria-label="メニューを開く"
            aria-expanded={mobileMenuOpen}
          >
            <MenuIcon />
          </button>
          <span className={styles.mobileLogo} aria-hidden="true">
            AN
          </span>
          <span className={styles.mobileTitle}>AlgoNote</span>
        </div>

        {activeCache && (
          <div className={styles.mobileTopActions}>
            <button
              type="button"
              className={styles.mobileSyncBtn}
              disabled={isLoading}
              onClick={() => handleFetch(activeCache.userId, false)}
              aria-label="データを更新"
            >
              <RefreshIcon size={14} />
              <span>{isLoading ? '更新中' : '更新'}</span>
            </button>
          </div>
        )}
      </header>

      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        userId={activeCache?.userId ?? null}
        officialRating={activeCache?.officialRating ?? null}
        manualRating={activeCache?.manualRating ?? null}
        historyCount={analysis?.learningHistory.length ?? 0}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className={styles.contentArea}>
        <div className={styles.contentInner}>
          {catalogError && (
            <div className={styles.errorBanner} role="alert">
              {catalogError}
            </div>
          )}

          <>
            <header className={styles.pageHead}>
              <div>
                <h1 className={styles.pageTitle}>{pageHeader.title}</h1>
                <p className={styles.pageSubtitle}>{pageHeader.subtitle}</p>
              </div>

              {activeCache && (
                <div className={styles.headActions}>
                  <span className={styles.userChip}>
                    <span
                      className={styles.userChipDot}
                      data-tier={displayTier.id}
                      aria-hidden="true"
                    />
                    <span>{activeCache.userId}</span>
                  </span>
                  {isLoading ? (
                    <button type="button" className={styles.iconButton} onClick={handleCancel}>
                      中断
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.iconButton}
                      onClick={() => handleFetch(activeCache.userId, false)}
                      title="最新の提出履歴と公式レートを取得"
                    >
                      <RefreshIcon size={14} />
                      <span>更新</span>
                    </button>
                  )}
                </div>
              )}
            </header>

            {isLoading && progress && (
              <div className={styles.progressBarBox} role="status" aria-live="polite">
                <span className={styles.progressPill}>
                  {progress.mode === 'incremental' ? '差分取得' : '全件取得'}
                </span>
                <span>{progress.message}</span>
              </div>
            )}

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

            {activePage === 'home' && !activeCache && (
              <section className={styles.panel}>
                <h2 className={styles.panelTitle}>履歴を連携する（任意）</h2>
                <p>
                  AtCoder ID
                  を設定すると公開提出履歴を確認できます。ローカルの記録は特定IDに自動で紐付けません。
                </p>
                <button
                  className={styles.secondaryButton}
                  onClick={() => setActivePage('settings')}
                >
                  AtCoder ID の設定
                </button>
              </section>
            )}

            {catalog && (
              <StudyWorkspace
                key={activeCache ? 'user:' + activeCache.userId.toLowerCase() : 'guest'}
                page={activePage}
                onPage={setActivePage}
                catalog={catalog}
                contests={contests}
                userCache={activeCache}
                publicRating={officialRatingValue}
              />
            )}
            {!catalog &&
              !catalogError &&
              activePage !== 'settings' &&
              activePage !== 'code-analysis' && <p role="status">問題カタログを読み込み中です…</p>}

            {activePage === 'code-analysis' && <TemporaryCodeAnalysis />}

            {activePage === 'home' && activeCache && analysis && (
              <RatingSummary
                officialRating={activeCache.officialRating}
                manualRating={activeCache.manualRating}
                estimatedRating={analysis.estimatedRating}
                isFetchingRating={isFetchingRating}
                onRetryOfficialRating={handleRetryOfficialRating}
                onSaveManualRating={handleSaveManualRating}
              />
            )}
            {activePage === 'history' && analysis && catalog && (
              <LearningHistory
                items={analysis.learningHistory}
                dailyHistory={analysis.dailyHistory}
                tags={catalog.tags}
                canReveal={(id) => {
                  const p = catalog.problemById.get(id);
                  return !!p && ended(p, contests);
                }}
              />
            )}

            {activePage === 'settings' && (
              <section className={styles.panel}>
                <h2 className={styles.panelTitle}>記録する利用者</h2>
                <p>
                  ローカル記録と各AtCoder IDの記録は分離しています。ID入力は本人認証ではありません。
                </p>
                {userCache && (
                  <button
                    className={styles.secondaryButton}
                    onClick={() => {
                      setLocalMode((v) => !v);
                      setActivePage('home');
                    }}
                  >
                    {localMode
                      ? userCache.userId + ' の記録に戻る'
                      : 'ローカル（未紐付け）記録を開く'}
                  </button>
                )}
              </section>
            )}

            {activePage === 'settings' && (
              <Settings
                userCache={userCache}
                catalogMeta={catalog?.meta ?? null}
                contestsCount={contests.length}
                benchmarkStatus={benchmarks === null ? 'unloaded' : benchmarks.meta.status}
                isLoading={isLoading}
                isFetchingRating={isFetchingRating}
                progress={progress}
                onFetch={handleFetch}
                onCancel={handleCancel}
                onClearCache={handleClearCache}
                onRetryOfficialRating={handleRetryOfficialRating}
                onSaveManualRating={handleSaveManualRating}
              />
            )}
          </>
        </div>
      </main>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ContestInfo,
  FetchProgress,
  LoadedCatalog,
  UserCacheData,
} from './types';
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
import { compareWithTarget, type BenchmarksPayload } from './domain/compare';
import { recommendProblems } from './domain/recommend';
import { UserInput } from './components/UserInput';
import { RatingSummary } from './components/RatingSummary';
import { Recommendations } from './components/Recommendations';
import { Analysis } from './components/Analysis';
import { LearningHistory } from './components/LearningHistory';
import styles from './App.module.css';

type ActiveTab = 'home' | 'analysis' | 'history';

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
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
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

  const officialRatingValue =
    userCache?.officialRating?.status === 'rated' ? userCache.officialRating.rating : null;

  const analysis = useMemo(() => {
    if (!catalog || !userCache) return null;
    const participatedIds =
      userCache.officialRating?.participatedContestIds ?? userCache.participatedContestIds;
    return analyzeUserPerformance({
      catalog,
      submissions: userCache.submissions,
      contests,
      officialRating: officialRatingValue,
      manualRating: userCache.manualRating,
      participatedContestIds: participatedIds,
    });
  }, [catalog, userCache, contests, officialRatingValue]);

  const comparison = useMemo(() => {
    if (!analysis) return null;
    return compareWithTarget(analysis, benchmarks);
  }, [analysis, benchmarks]);

  const recommendation = useMemo(() => {
    if (!catalog || !analysis || !comparison || !userCache) return null;
    return recommendProblems(
      catalog,
      analysis,
      comparison,
      officialRatingValue,
      userCache.manualRating,
    );
  }, [catalog, analysis, comparison, userCache, officialRatingValue]);

  // If loaded from an older cache without officialRating, fetch it automatically in the background
  useEffect(() => {
    if (!userCache || userCache.officialRating !== null || isLoading || isFetchingRating) {
      return;
    }
    let active = true;
    setIsFetchingRating(true);
    fetchOfficialAlgorithmRating(userCache.userId)
      .then((info) => {
        if (!active) return;
        setUserCache((prev) => {
          if (!prev || prev.userId.toLowerCase() !== userCache.userId.toLowerCase()) return prev;
          const updated: UserCacheData = { ...prev, officialRating: info };
          saveUserCache(updated);
          return updated;
        });
      })
      .finally(() => {
        if (active) setIsFetchingRating(false);
      });
    return () => {
      active = false;
    };
  }, [userCache, isLoading, isFetchingRating]);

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
        message: useIncremental ? '前回の続きから差分を取得中...' : '提出履歴・公式レートを取得中...',
      });

      try {
        // Fetch official Algorithm rating and contests metadata (with 3-tier fallback)
        const ratingPromise = fetchOfficialAlgorithmRating(userId, fetch, controller.signal);

        if (contests.length === 0) {
          try {
            const list = await fetchContests(fetch, controller.signal);
            setContests(list);
            saveContestsCache(list);
          } catch {
            setNotice('コンテスト開催日時の取得に失敗しました。本番・練習の判定が一部制限されます。');
          }
        }

        const [result, officialRating] = await Promise.all([
          fetchUserSubmissions({
            userId,
            existingSubmissions: useIncremental ? userCache.submissions : [],
            fromSecond: useIncremental ? userCache.lastFetchedEpochSecond : 0,
            signal: controller.signal,
            onProgress: (p) => setProgress(p),
          }),
          ratingPromise,
        ]);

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
        setIsFetchingRating(false);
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

  const handleRetryOfficialRating = useCallback(async () => {
    if (!userCache || isFetchingRating) return;
    setIsFetchingRating(true);
    try {
      const info = await fetchOfficialAlgorithmRating(userCache.userId);
      const updated: UserCacheData = {
        ...userCache,
        officialRating: info,
        participatedContestIds: info.participatedContestIds ?? userCache.participatedContestIds,
      };
      setUserCache(updated);
      saveUserCache(updated);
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

        {userCache && analysis && comparison && recommendation && catalog && (
          <>
            <nav className={styles.tabBar} aria-label="表示領域の切り替え">
              <button
                type="button"
                className={styles.tabButton}
                aria-current={activeTab === 'home' ? 'page' : undefined}
                onClick={() => setActiveTab('home')}
              >
                ホーム
              </button>
              <button
                type="button"
                className={styles.tabButton}
                aria-current={activeTab === 'analysis' ? 'page' : undefined}
                onClick={() => setActiveTab('analysis')}
              >
                分析
              </button>
              <button
                type="button"
                className={styles.tabButton}
                aria-current={activeTab === 'history' ? 'page' : undefined}
                onClick={() => setActiveTab('history')}
              >
                学習履歴 ({analysis.learningHistory.length})
              </button>
            </nav>

            {activeTab === 'home' && (
              <div className={styles.stack}>
                <RatingSummary
                  userId={userCache.userId}
                  officialRating={userCache.officialRating}
                  manualRating={userCache.manualRating}
                  estimatedRating={analysis.estimatedRating}
                  isFetchingRating={isFetchingRating}
                  onRetryOfficialRating={handleRetryOfficialRating}
                  onSaveManualRating={handleSaveManualRating}
                />

                <Recommendations
                  recommendation={recommendation}
                  tags={catalog.tags}
                />

                <section className={styles.card}>
                  <h2 className={styles.sectionTitle}>優先して強化する分野（第1階層）</h2>
                  {comparison.hasSufficientData ? (
                    <div className={styles.priorityRow}>
                      {comparison.priorityCategories.slice(0, 3).map((item, idx) => (
                        <div key={item.categoryId} className={styles.priorityCard}>
                          <div className={styles.summaryLabel}>優先候補 {idx + 1}</div>
                          <div className={styles.priorityTitle}>{item.labelJa}</div>
                          <div className={styles.summarySub}>{item.reason}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.mutedText}>
                      データ不足のため優先分野はまだ確定していません（各分野 5 問以上の挑戦で表示されます）。
                    </p>
                  )}
                </section>

                <section className={styles.card}>
                  <h2 className={styles.sectionTitle}>学習サマリ</h2>
                  <div className={styles.kpiRow}>
                    <div className={styles.kpiItem}>
                      <span className={styles.kpiLabel}>ABC 解決数</span>
                      <strong className={styles.kpiValue}>
                        {analysis.overall.solvedCount} / {analysis.overall.attemptedCount} 問
                      </strong>
                    </div>
                    <div className={styles.kpiItem}>
                      <span className={styles.kpiLabel}>本番AC</span>
                      <strong className={styles.kpiValue}>{analysis.overall.contestAcCount} 問</strong>
                    </div>
                    <div className={styles.kpiItem}>
                      <span className={styles.kpiLabel}>練習・後日AC</span>
                      <strong className={styles.kpiValue}>
                        {analysis.overall.practiceAcCount + analysis.overall.upsolveAcCount} 問
                      </strong>
                    </div>
                    <div className={styles.kpiItem}>
                      <span className={styles.kpiLabel}>未AC（挑戦済み）</span>
                      <strong className={styles.kpiValue}>{analysis.overall.unsolvedCount} 問</strong>
                    </div>
                  </div>
                  <div className={styles.quickLinks}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setActiveTab('analysis')}
                    >
                      分野別・難易度別の詳細を見る
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setActiveTab('history')}
                    >
                      最近の学習履歴を見る
                    </button>
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'analysis' && (
              <Analysis analysis={analysis} comparison={comparison} />
            )}

            {activeTab === 'history' && (
              <LearningHistory
                items={analysis.learningHistory}
                dailyHistory={analysis.dailyHistory}
                tags={catalog.tags}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

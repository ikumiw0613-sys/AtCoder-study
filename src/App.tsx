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
import {
  analyzeUserPerformance,
  type ProblemAttemptStatus,
} from './domain/analyze';
import { compareWithTarget, type BenchmarksPayload } from './domain/compare';
import { getRatingTier } from './domain/difficulty';
import { recommendProblems } from './domain/recommend';
import { Sidebar, type PageId } from './components/Sidebar';
import { UserInput } from './components/UserInput';
import { RatingSummary } from './components/RatingSummary';
import { Recommendations } from './components/Recommendations';
import { Analysis } from './components/Analysis';
import { LearningHistory } from './components/LearningHistory';
import { Settings } from './components/Settings';
import { MenuIcon, RefreshIcon } from './components/Icons';
import styles from './App.module.css';

const RECENT_STATUS_LABELS: Record<ProblemAttemptStatus, string> = {
  contest_ac: '本番AC',
  upsolve_ac: '後日AC',
  practice_ac: '練習AC',
  unsolved: '未AC',
  unsubmitted: '未提出',
};

const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  home: {
    title: 'ホーム',
    subtitle: '今日取り組むべき問題と次の色までの進捗',
  },
  analysis: {
    title: '分析',
    subtitle: '難易度別・分野別の成績と強化優先度',
  },
  history: {
    title: '学習履歴',
    subtitle: '問題単位に整理された取り組み記録（JST）',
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
    setActivePage('home');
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

  const displayTier = getRatingTier(officialRatingValue ?? userCache?.manualRating ?? null);
  const pageHeader = PAGE_TITLES[activePage];
  const isOnboarding = userCache === null && activePage !== 'settings';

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

        {userCache && (
          <div className={styles.mobileTopActions}>
            <button
              type="button"
              className={styles.mobileSyncBtn}
              disabled={isLoading}
              onClick={() => handleFetch(userCache.userId, false)}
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
        userId={userCache?.userId ?? null}
        officialRating={userCache?.officialRating ?? null}
        manualRating={userCache?.manualRating ?? null}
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

          {isOnboarding ? (
            <>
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
              <UserInput
                initialUserId=""
                isLoading={isLoading}
                progress={progress}
                onFetch={handleFetch}
                onCancel={handleCancel}
              />
            </>
          ) : (
            <>
              <header className={styles.pageHead}>
                <div>
                  <h1 className={styles.pageTitle}>{pageHeader.title}</h1>
                  <p className={styles.pageSubtitle}>{pageHeader.subtitle}</p>
                </div>

                {userCache && (
                  <div className={styles.headActions}>
                    <span className={styles.userChip}>
                      <span
                        className={styles.userChipDot}
                        data-tier={displayTier.id}
                        aria-hidden="true"
                      />
                      <span>{userCache.userId}</span>
                    </span>
                    {isLoading ? (
                      <button
                        type="button"
                        className={styles.iconButton}
                        onClick={handleCancel}
                      >
                        中断
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.iconButton}
                        onClick={() => handleFetch(userCache.userId, false)}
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

              {activePage === 'home' &&
                userCache &&
                analysis &&
                comparison &&
                recommendation &&
                catalog && (
                  <>
                    {/* 1. 現在のレートと次の色までの進捗 */}
                    <RatingSummary
                      officialRating={userCache.officialRating}
                      manualRating={userCache.manualRating}
                      estimatedRating={analysis.estimatedRating}
                      isFetchingRating={isFetchingRating}
                      onRetryOfficialRating={handleRetryOfficialRating}
                      onSaveManualRating={handleSaveManualRating}
                    />

                    {/* 2. 優先して強化すべき分野 */}
                    <section className={styles.sectionBlock} aria-label="優先して強化すべき分野">
                      <div className={styles.sectionHeaderRow}>
                        <h2 className={styles.sectionHeading}>優先して強化すべき分野</h2>
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => setActivePage('analysis')}
                        >
                          詳しい分析を見る →
                        </button>
                      </div>

                      {comparison.hasSufficientData ? (
                        <div className={styles.focusGrid}>
                          {comparison.priorityCategories.slice(0, 3).map((item, idx) => (
                            <div key={item.categoryId} className={styles.focusCard}>
                              <div className={styles.focusCardTop}>
                                <span className={styles.focusRank}>優先 {idx + 1}</span>
                                {item.rateGap !== null && (
                                  <span className={styles.focusGap}>
                                    {Math.round(item.rateGap * 100) > 0 ? '+' : ''}
                                    {Math.round(item.rateGap * 100)} pt
                                  </span>
                                )}
                              </div>
                              <div className={styles.focusName}>{item.labelJa}</div>
                              <div className={styles.focusStat}>
                                解決率{' '}
                                {item.userSolveRate !== null
                                  ? `${Math.round(item.userSolveRate * 100)}%`
                                  : '—'}{' '}
                                · 未AC {item.userUnsolvedCount}問
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className={styles.panel}>
                          <p className={styles.mutedText}>
                            各分野 5 問以上の挑戦履歴が揃うと優先強化分野が表示されます。
                          </p>
                        </div>
                      )}
                    </section>

                    {/* 3. 今日のおすすめ問題 3 問 */}
                    <Recommendations
                      recommendation={recommendation}
                      tags={catalog.tags}
                    />

                    {/* 4. 直近の学習状況 */}
                    <section className={styles.panel} aria-label="直近の学習状況">
                      <div className={styles.sectionHeaderRow} style={{ marginBottom: 10 }}>
                        <h2 className={styles.panelTitle} style={{ margin: 0 }}>
                          直近の学習状況
                        </h2>
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => setActivePage('history')}
                        >
                          学習履歴をすべて見る →
                        </button>
                      </div>

                      <div className={styles.recentStatsBar}>
                        <span>
                          ABC 解決{' '}
                          <strong>
                            {analysis.overall.solvedCount} / {analysis.overall.attemptedCount}
                          </strong>{' '}
                          問
                        </span>
                        <span>
                          本番AC <strong>{analysis.overall.contestAcCount}</strong> 問
                        </span>
                        <span>
                          練習・後日AC{' '}
                          <strong>
                            {analysis.overall.practiceAcCount + analysis.overall.upsolveAcCount}
                          </strong>{' '}
                          問
                        </span>
                        <span>
                          未AC <strong>{analysis.overall.unsolvedCount}</strong> 問
                        </span>
                      </div>

                      {analysis.learningHistory.length > 0 ? (
                        <ul className={styles.recentList}>
                          {analysis.learningHistory.slice(0, 4).map((item) => (
                            <li key={item.problemId} className={styles.recentItem}>
                              <div className={styles.recentLeft}>
                                <span className={styles.mono}>{item.dateJst}</span>
                                <a
                                  href={item.officialUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={styles.inlineLink}
                                >
                                  {item.contestName} {item.problemIndex} — {item.title}
                                </a>
                              </div>
                              <span
                                className={styles.statusBadge}
                                data-status={item.status}
                              >
                                {RECENT_STATUS_LABELS[item.status]}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.mutedText}>まだ学習履歴がありません。</p>
                      )}
                    </section>
                  </>
                )}

              {activePage === 'analysis' && analysis && comparison && (
                <Analysis analysis={analysis} comparison={comparison} />
              )}

              {activePage === 'history' && analysis && catalog && (
                <LearningHistory
                  items={analysis.learningHistory}
                  dailyHistory={analysis.dailyHistory}
                  tags={catalog.tags}
                />
              )}

              {activePage === 'settings' && (
                <Settings
                  userCache={userCache}
                  catalogMeta={catalog?.meta ?? null}
                  contestsCount={contests.length}
                  benchmarkStatus={
                    benchmarks === null ? 'unloaded' : benchmarks.meta.status
                  }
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
          )}
        </div>
      </main>
    </div>
  );
}

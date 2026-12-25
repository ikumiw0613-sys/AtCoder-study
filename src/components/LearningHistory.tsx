import { useMemo, useState } from 'react';
import type {
  DailyLearningSummary,
  LearningHistoryItem,
  ProblemAttemptStatus,
} from '../domain/analyze';
import type { TagDefinition } from '../types';
import { officialTask } from '../domain/study';
import styles from '../App.module.css';

interface LearningHistoryProps {
  items: LearningHistoryItem[];
  dailyHistory: DailyLearningSummary[];
  tags: Record<string, TagDefinition>;
  canReveal: (problemId: string) => boolean;
}

const STATUS_LABELS: Record<ProblemAttemptStatus, string> = {
  contest_ac: '本番AC',
  upsolve_ac: '本番未AC→後日AC',
  practice_ac: '練習AC',
  unsolved: '未AC',
  unsubmitted: '未提出',
};

const PAGE_SIZE = 30;

export function LearningHistory({ items, dailyHistory, tags, canReveal }: LearningHistoryProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [showDaily, setShowDaily] = useState(false);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      return true;
    });
  }, [items, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (items.length === 0) {
    return (
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>学習履歴</h2>
        <p className={styles.mutedText}>ABC 問題カタログに一致する提出履歴がまだありません。</p>
      </section>
    );
  }

  return (
    <div className={styles.stack}>
      <section className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.panelTitle}>学習履歴（日本時間 / JST）</h2>
            <p className={styles.mutedText}>
              同一問題への複数提出は 1 問として集約（全 {items.length.toLocaleString()} 問）
            </p>
          </div>
          <div className={styles.filterRow}>
            <select
              className={styles.selectInput}
              aria-label="ステータスで絞り込み"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">すべての状態</option>
              <option value="contest_ac">本番AC</option>
              <option value="upsolve_ac">本番未AC→後日AC</option>
              <option value="practice_ac">練習AC</option>
              <option value="unsolved">未AC</option>
            </select>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setShowDaily((v) => !v)}
            >
              {showDaily ? '問題一覧を表示' : `日付別サマリ (${dailyHistory.length}日)`}
            </button>
          </div>
        </div>

        {showDaily ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>日付 (JST)</th>
                  <th>挑戦問題数</th>
                  <th>解決数（本番 / 練習・後日）</th>
                </tr>
              </thead>
              <tbody>
                {dailyHistory.slice(0, 60).map((day) => (
                  <tr key={day.dateJst}>
                    <td className={styles.mono}>{day.dateJst}</td>
                    <td className={styles.num}>{day.attemptedCount}</td>
                    <td className={styles.num}>
                      {day.solvedCount}（本番 {day.contestAcCount} / 練習・後日{' '}
                      {day.practiceOrUpsolveAcCount}）
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>学習日時 (JST)</th>
                    <th>問題</th>
                    <th>Difficulty</th>
                    <th>状態（本番/練習）</th>
                    <th>問題タグ（参考）</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((item) => (
                    <tr key={item.problemId}>
                      <td className={styles.mono}>{item.dateTimeJst}</td>
                      <td>
                        <a
                          href={officialTask(item.officialUrl)?.officialUrl ?? undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.inlineLink}
                        >
                          {item.contestName} {item.problemIndex} - {item.title}
                        </a>
                        <div className={styles.subCell}>
                          提出 {item.totalSubmissions} 回
                          {item.nonAcBeforeFirstAc !== null && item.nonAcBeforeFirstAc > 0
                            ? `（初ACまで非AC ${item.nonAcBeforeFirstAc} 回）`
                            : ''}
                        </div>
                      </td>
                      <td className={styles.num}>
                        {item.displayDifficulty !== null ? item.displayDifficulty : '未設定'}
                      </td>
                      <td>
                        <span className={styles.statusBadge} data-status={item.status}>
                          {STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td>
                        {canReveal(item.problemId) &&
                        item.status !== 'unsolved' &&
                        item.status !== 'unsubmitted' &&
                        item.tagIds.length > 0 ? (
                          <>
                            <button
                              type="button"
                              className={styles.textButton}
                              onClick={() =>
                                setRevealed(revealed === item.problemId ? null : item.problemId)
                              }
                            >
                              {revealed === item.problemId ? '詳細を閉じる' : 'AC済みの分類を表示'}
                            </button>
                            {revealed === item.problemId && (
                              <div className={styles.tagList}>
                                {item.categories.map((cat) => (
                                  <span key={cat} className={styles.categoryChip}>
                                    {cat}
                                  </span>
                                ))}
                                {item.tagIds.slice(0, 3).map((tid) => (
                                  <span key={tid} className={styles.tagChip}>
                                    {tags[tid]?.labelJa ?? tid}
                                  </span>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className={styles.mutedText}>分類非表示</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className={styles.pagination}>
                <span className={styles.mutedText}>
                  {filtered.length.toLocaleString()} 件中 {(safePage - 1) * PAGE_SIZE + 1}〜
                  {Math.min(safePage * PAGE_SIZE, filtered.length)} 件を表示
                </span>
                <div className={styles.paginationButtons}>
                  <button
                    type="button"
                    className={styles.smallSecondaryButton}
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    前へ
                  </button>
                  <span className={styles.mono}>
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className={styles.smallSecondaryButton}
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    次へ
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

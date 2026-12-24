import { useState } from 'react';
import type { RecommendationResult } from '../domain/recommend';
import type { TagDefinition } from '../types';
import styles from '../App.module.css';

interface RecommendationsProps {
  recommendation: RecommendationResult;
  tags: Record<string, TagDefinition>;
}

const SOURCE_LABELS: Record<RecommendationResult['baseRatingSource'], string> = {
  official: '公式 Algorithm レート基準',
  manual: '手動設定レート基準',
  estimated_fallback: '提出履歴からの参考値基準（公式レート未取得時フォールバック）',
  default_beginner: '入門基準（Difficulty 400 付近）',
};

export function Recommendations({
  recommendation,
  tags,
}: RecommendationsProps) {
  const [revealedTags, setRevealedTags] = useState<Record<string, boolean>>({});

  return (
    <section className={styles.card} aria-label="今日のおすすめ問題">
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionTitle}>今日のおすすめ問題（3 問）</h2>
          <p className={styles.mutedText}>
            選定基準: <strong>{SOURCE_LABELS[recommendation.baseRatingSource]}</strong>（
            基準値 {recommendation.baseRatingUsed}）。ネタバレ防止のため、アルゴリズム名は既定で非表示にしています。
          </p>
        </div>
      </div>

      {recommendation.shortfallMessage && (
        <div className={styles.noticeBanner} role="status">
          {recommendation.shortfallMessage}
        </div>
      )}

      {recommendation.items.length > 0 && (
        <div className={styles.recGrid}>
          {recommendation.items.map((item) => {
            const showTags = Boolean(revealedTags[item.problem.problemId]);
            return (
              <article key={item.problem.problemId} className={styles.recCard}>
                <div className={styles.recTop}>
                  <span className={styles.slotBadge} data-slot={item.slotId}>
                    {item.slotLabelJa}
                  </span>
                  <span className={styles.diffBadge}>
                    Difficulty {item.problem.displayDifficulty ?? '未設定'}
                  </span>
                </div>

                <h3 className={styles.recTitle}>
                  {item.problem.contestName} {item.problem.problemIndex} — {item.problem.title}
                </h3>

                <p className={styles.recPurpose}>{item.purposeSummary}</p>

                {item.previouslyAttempted && (
                  <p className={styles.retryNote}>※ 過去に提出済み・未AC のリベンジ問題</p>
                )}

                <div className={styles.recActions}>
                  <a
                    href={item.problem.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.primaryLinkButton}
                  >
                    AtCoder で解きに行く ↗
                  </a>
                </div>

                <details className={styles.recDetails}>
                  <summary>推薦理由を見る（分野名を含む場合があります）</summary>
                  <p className={styles.recReason}>{item.reasonDetail}</p>
                  {item.relaxationNote && (
                    <p className={styles.mutedText}>補足: {item.relaxationNote}</p>
                  )}
                  {item.problem.tagIds.length > 0 && (
                    <div className={styles.spoilerTagArea}>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() =>
                          setRevealedTags((prev) => ({
                            ...prev,
                            [item.problem.problemId]: !prev[item.problem.problemId],
                          }))
                        }
                      >
                        {showTags ? '問題タグを隠す' : '問題タグ（ネタバレ）を表示する'}
                      </button>
                      {showTags && (
                        <div className={styles.tagList}>
                          {item.problem.categories.map((cat) => (
                            <span key={cat} className={styles.categoryChip}>
                              {cat}
                            </span>
                          ))}
                          {item.problem.tagIds.map((tid) => (
                            <span key={tid} className={styles.tagChip}>
                              {tags[tid]?.labelJa ?? tid}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </details>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

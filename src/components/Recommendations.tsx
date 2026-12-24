import { useState } from 'react';
import { getRatingTier } from '../domain/difficulty';
import type { RecommendationResult, RecommendationSlotId } from '../domain/recommend';
import type { TagDefinition } from '../types';
import {
  ExternalLinkIcon,
  ShieldCheckIcon,
  TargetIcon,
  TrendUpIcon,
} from './Icons';
import styles from '../App.module.css';

interface RecommendationsProps {
  recommendation: RecommendationResult;
  tags: Record<string, TagDefinition>;
}

const SOURCE_LABELS: Record<RecommendationResult['baseRatingSource'], string> = {
  official: '公式レート基準',
  manual: '手動レート基準',
  estimated_fallback: '提出履歴の参考値基準',
  default_beginner: '入門基準',
};

function SlotIcon({ slotId }: { slotId: RecommendationSlotId }) {
  if (slotId === 'weakness') return <TargetIcon size={13} />;
  if (slotId === 'stabilize') return <ShieldCheckIcon size={13} />;
  return <TrendUpIcon size={13} />;
}

export function Recommendations({
  recommendation,
  tags,
}: RecommendationsProps) {
  const [revealedTags, setRevealedTags] = useState<Record<string, boolean>>({});

  return (
    <section className={styles.sectionBlock} aria-label="今日のおすすめ問題">
      <div className={styles.sectionHeaderRow}>
        <h2 className={styles.sectionHeading}>今日のおすすめ問題</h2>
        <span className={styles.sectionSubtle}>
          {SOURCE_LABELS[recommendation.baseRatingSource]}（{recommendation.baseRatingUsed}）
        </span>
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
            const diffTier = getRatingTier(item.problem.displayDifficulty);
            return (
              <article key={item.problem.problemId} className={styles.recCard}>
                <div className={styles.recTop}>
                  <span className={styles.slotBadge} data-slot={item.slotId}>
                    <SlotIcon slotId={item.slotId} />
                    <span>{item.slotLabelJa}</span>
                  </span>
                  <span className={styles.diffPill}>
                    <span className={styles.diffDot} data-tier={diffTier.id} aria-hidden="true" />
                    <span>
                      Diff {item.problem.displayDifficulty ?? '未設定'}
                    </span>
                  </span>
                </div>

                <div className={styles.recCodeRow}>
                  <span className={styles.problemCode}>
                    {item.problem.contestName} {item.problem.problemIndex}
                  </span>
                  {item.previouslyAttempted && (
                    <span className={styles.retryChip}>リベンジ</span>
                  )}
                </div>

                <h3 className={styles.recTitle}>{item.problem.title}</h3>

                <p className={styles.recPurpose}>{item.purposeSummary}</p>

                <a
                  href={item.problem.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.solveLinkBtn}
                >
                  <span>問題を解く</span>
                  <ExternalLinkIcon size={14} />
                </a>

                <details className={styles.recDetails}>
                  <summary>推薦理由を見る（ネタバレ注意）</summary>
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
                        {showTags ? '問題タグを隠す' : '問題タグ（ネタバレ）を表示'}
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

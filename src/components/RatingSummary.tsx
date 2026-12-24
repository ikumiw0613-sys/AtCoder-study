import { useState, type FormEvent } from 'react';
import { getPointsToNextColor, getRatingTier } from '../domain/difficulty';
import type { OfficialRatingInfo } from '../types';
import styles from '../App.module.css';

interface RatingSummaryProps {
  userId: string;
  officialRating: OfficialRatingInfo | null;
  manualRating: number | null;
  estimatedRating: number | null;
  isFetchingRating: boolean;
  onRetryOfficialRating: () => void;
  onSaveManualRating: (rating: number | null) => void;
}

export function RatingSummary({
  userId,
  officialRating,
  manualRating,
  estimatedRating,
  isFetchingRating,
  onRetryOfficialRating,
  onSaveManualRating,
}: RatingSummaryProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(manualRating !== null ? String(manualRating) : '');

  // Never treat estimatedRating as the official AtCoder rating.
  const confirmedOfficialValue =
    officialRating?.status === 'rated' ? officialRating.rating : null;
  const displayedRatingValue = confirmedOfficialValue ?? manualRating;
  const tier = getRatingTier(displayedRatingValue);
  const pointsToNext = getPointsToNextColor(displayedRatingValue);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed === '') {
      onSaveManualRating(null);
      setEditing(false);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 5000) {
      onSaveManualRating(Math.round(parsed));
      setEditing(false);
    }
  };

  return (
    <section className={styles.summaryGrid} aria-label="現在地と次の色">
      <div className={styles.summaryCard}>
        <div className={styles.summaryLabel}>対象ユーザー</div>
        <div className={styles.summaryValue}>{userId}</div>
        <div className={styles.summarySub}>
          <a
            href={`https://atcoder.jp/users/${encodeURIComponent(userId)}?contestType=algo`}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.inlineLink}
          >
            AtCoder プロフィール（Algorithm）を開く ↗
          </a>
        </div>
      </div>

      <div className={styles.summaryCard}>
        <div className={styles.summaryLabel}>
          公式 Algorithm レート
          {confirmedOfficialValue === null && manualRating !== null ? '（手動設定・参考）' : ''}
        </div>

        <div className={styles.summaryValue}>
          {isFetchingRating ? (
            <span className={styles.mutedText}>公式レートを取得中...</span>
          ) : confirmedOfficialValue !== null ? (
            <>
              <span className={styles.tierPill} data-tier={tier.id}>
                {tier.labelJa}
              </span>
              <span>{confirmedOfficialValue}</span>
            </>
          ) : officialRating?.status === 'unrated' && manualRating === null ? (
            <>
              <span className={styles.tierPill} data-tier="unrated">
                未設定
              </span>
              <span>Unrated</span>
            </>
          ) : manualRating !== null ? (
            <>
              <span className={styles.tierPill} data-tier={tier.id}>
                {tier.labelJa}
              </span>
              <span>{manualRating}</span>
            </>
          ) : (
            <>
              <span className={styles.tierPill} data-tier="unrated">
                未取得
              </span>
              <span>
                {officialRating?.status === 'not_found' ? 'ユーザー未発見' : '取得失敗'}
              </span>
            </>
          )}
        </div>

        <div className={styles.summarySub}>
          {officialRating?.status === 'rated' && (
            <div>
              最高: {officialRating.highestRating ?? officialRating.rating} ／ Rated:{' '}
              {officialRating.ratedMatches}回
              {officialRating.lastContestName ? `（最新: ${officialRating.lastContestName}）` : ''}
            </div>
          )}

          {officialRating?.status === 'unrated' && (
            <div>Algorithm の Rated 参加履歴がありません（Heuristic とは区別しています）。</div>
          )}

          {(officialRating === null ||
            officialRating.status === 'error' ||
            officialRating.status === 'not_found') && (
            <div>
              <div>
                {officialRating?.errorMessage ?? '公式 Algorithm レートを取得できませんでした。'}
              </div>
              {estimatedRating !== null && manualRating === null && (
                <div>
                  ※ 公式レート未取得のため、問題推薦のみ提出履歴からの参考値（約 {estimatedRating}
                  ）を使用しています（公式レートとしては扱いません）。
                </div>
              )}
              <div className={styles.inlineForm}>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={onRetryOfficialRating}
                  disabled={isFetchingRating}
                >
                  公式レートを再取得
                </button>
                {!editing && (
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => {
                      setDraft(manualRating !== null ? String(manualRating) : '');
                      setEditing(true);
                    }}
                  >
                    {manualRating !== null ? '手動レートを変更' : '手動入力（任意）'}
                  </button>
                )}
              </div>
            </div>
          )}

          {editing && (
            <form className={styles.inlineForm} onSubmit={handleSubmit}>
              <input
                type="number"
                min={0}
                max={5000}
                step={1}
                className={styles.smallInput}
                placeholder="例: 1029"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label="任意のレート入力"
              />
              <button type="submit" className={styles.smallPrimaryButton}>
                保存
              </button>
              <button
                type="button"
                className={styles.smallSecondaryButton}
                onClick={() => setEditing(false)}
              >
                閉じる
              </button>
            </form>
          )}
        </div>
      </div>

      <div className={styles.summaryCard}>
        <div className={styles.summaryLabel}>次の色までの目標（Algorithm）</div>
        <div className={styles.summaryValue}>
          {displayedRatingValue === null ? (
            <span>
              {officialRating?.status === 'unrated' ? '茶（400+）' : '公式レート未取得'}
            </span>
          ) : tier.nextTierLabelJa && tier.nextTierMinRating !== null ? (
            <span>
              {tier.nextTierLabelJa}（{tier.nextTierMinRating}+）
            </span>
          ) : (
            <span>最上位帯（赤）</span>
          )}
        </div>
        <div className={styles.summarySub}>
          {pointsToNext !== null && tier.nextTierLabelJa
            ? `あと ${pointsToNext} pt（目標: ${tier.nextTierMinRating}）`
            : officialRating?.status === 'unrated'
              ? 'Rated コンテスト参加後に公式レートが表示されます'
              : '公式レート取得成功時に目標との差分を表示します'}
        </div>
      </div>
    </section>
  );
}

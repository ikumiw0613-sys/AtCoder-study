import { useState, type FormEvent } from 'react';
import { getPointsToNextColor, getRatingTier } from '../domain/difficulty';
import type { OfficialRatingInfo } from '../types';
import styles from '../App.module.css';

interface RatingSummaryProps {
  officialRating: OfficialRatingInfo | null;
  manualRating: number | null;
  estimatedRating: number | null;
  isFetchingRating: boolean;
  onRetryOfficialRating: () => void;
  onSaveManualRating: (rating: number | null) => void;
}

export function RatingSummary({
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

  // Compute progress percentage inside current rating color band
  let progressPercent = 0;
  if (displayedRatingValue !== null) {
    if (tier.nextTierMinRating !== null) {
      const span = Math.max(1, tier.nextTierMinRating - tier.minRating);
      progressPercent = Math.max(
        0,
        Math.min(100, Math.round(((displayedRatingValue - tier.minRating) / span) * 100)),
      );
    } else {
      progressPercent = 100;
    }
  }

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
    <section
      className={styles.heroCard}
      data-tier={tier.id}
      aria-label="現在のレートと次の色までの進捗"
    >
      <div className={styles.heroLeft}>
        <span className={styles.eyebrow}>
          公式 Algorithm レート
          {confirmedOfficialValue === null && manualRating !== null ? '（手動設定）' : ''}
        </span>

        <div className={styles.ratingRow}>
          {isFetchingRating ? (
            <span className={styles.mutedText}>公式レートを取得中...</span>
          ) : confirmedOfficialValue !== null ? (
            <>
              <span className={styles.ratingNumber} data-tier={tier.id}>
                {confirmedOfficialValue}
              </span>
              <span className={styles.tierBadge} data-tier={tier.id}>
                {tier.labelJa}
              </span>
            </>
          ) : officialRating?.status === 'unrated' && manualRating === null ? (
            <>
              <span className={styles.ratingFallbackText}>Unrated</span>
              <span className={styles.tierBadge} data-tier="unrated">
                未設定
              </span>
            </>
          ) : manualRating !== null ? (
            <>
              <span className={styles.ratingNumber} data-tier={tier.id}>
                {manualRating}
              </span>
              <span className={styles.tierBadge} data-tier={tier.id}>
                {tier.labelJa}
              </span>
            </>
          ) : (
            <>
              <span className={styles.ratingFallbackText}>
                {officialRating?.status === 'not_found' ? 'ユーザー未発見' : '取得失敗'}
              </span>
              <span className={styles.tierBadge} data-tier="unrated">
                未取得
              </span>
            </>
          )}
        </div>

        <div className={styles.heroMeta}>
          {officialRating?.status === 'rated' && (
            <>
              <span>最高 {officialRating.highestRating ?? officialRating.rating}</span>
              <span>·</span>
              <span>Rated {officialRating.ratedMatches}回</span>
            </>
          )}

          {officialRating?.status === 'unrated' && (
            <span>Algorithm の Rated 参加履歴なし</span>
          )}

          {(officialRating === null ||
            officialRating.status === 'error' ||
            officialRating.status === 'not_found') && (
            <>
              <span>
                {officialRating?.errorMessage ?? '公式レートを取得できませんでした。'}
              </span>
              <button
                type="button"
                className={styles.textButton}
                onClick={onRetryOfficialRating}
                disabled={isFetchingRating}
              >
                再取得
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
                  手動入力（任意）
                </button>
              )}
            </>
          )}
        </div>

        {(officialRating === null || officialRating.status === 'error') &&
          estimatedRating !== null &&
          manualRating === null && (
            <div className={styles.mutedText}>
              ※ 問題推薦のみ提出履歴の参考値（約 {estimatedRating}）を使用（公式レートではありません）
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

      <div className={styles.heroRight}>
        <div className={styles.goalHeader}>
          <span className={styles.goalTitle}>
            {displayedRatingValue === null
              ? officialRating?.status === 'unrated'
                ? '目標：茶色（400）'
                : '次の色までの目標'
              : tier.nextTierLabelJa && tier.nextTierMinRating !== null
                ? `目標：${tier.nextTierLabelJa}色（${tier.nextTierMinRating}）`
                : '最上位ランク（赤）'}
          </span>
          <span className={styles.goalRemaining}>
            {pointsToNext !== null && tier.nextTierLabelJa
              ? `あと ${pointsToNext} pt`
              : displayedRatingValue !== null
                ? '達成済み'
                : '—'}
          </span>
        </div>

        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label="次の色までの進捗"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={styles.progressFill}
            data-tier={tier.id}
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className={styles.progressScale}>
          <span>
            {displayedRatingValue !== null ? `${tier.minRating} (${tier.labelJa})` : '0'}
          </span>
          <span>
            {displayedRatingValue !== null ? `${progressPercent}%` : '公式レート未取得'}
          </span>
          <span>
            {tier.nextTierMinRating !== null && tier.nextTierLabelJa
              ? `${tier.nextTierMinRating} (${tier.nextTierLabelJa})`
              : '2800+'}
          </span>
        </div>
      </div>
    </section>
  );
}

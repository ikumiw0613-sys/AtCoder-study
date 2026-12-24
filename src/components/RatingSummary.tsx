import { useState, type FormEvent } from 'react';
import { getPointsToNextColor, getRatingTier } from '../domain/difficulty';
import styles from '../App.module.css';

interface RatingSummaryProps {
  userId: string;
  manualRating: number | null;
  estimatedRating: number | null;
  onSaveManualRating: (rating: number | null) => void;
}

export function RatingSummary({
  userId,
  manualRating,
  estimatedRating,
  onSaveManualRating,
}: RatingSummaryProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(manualRating !== null ? String(manualRating) : '');

  const effectiveRating = manualRating ?? estimatedRating;
  const tier = getRatingTier(effectiveRating);
  const pointsToNext = getPointsToNextColor(effectiveRating);
  const isEstimated = manualRating === null && estimatedRating !== null;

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
            href={`https://atcoder.jp/users/${encodeURIComponent(userId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.inlineLink}
          >
            AtCoder プロフィールを開く ↗
          </a>
        </div>
      </div>

      <div className={styles.summaryCard}>
        <div className={styles.summaryLabel}>
          現在のレート {isEstimated ? '（提出履歴からの推定）' : manualRating !== null ? '（手動設定）' : ''}
        </div>
        <div className={styles.summaryValue}>
          <span className={styles.tierPill} data-tier={tier.id}>
            {tier.labelJa}
          </span>
          <span>{effectiveRating !== null ? `${effectiveRating}` : '未設定'}</span>
        </div>
        <div className={styles.summarySub}>
          {!editing ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setDraft(manualRating !== null ? String(manualRating) : '');
                setEditing(true);
              }}
            >
              {manualRating !== null ? 'レートを変更' : '公式レートを入力（任意）'}
            </button>
          ) : (
            <form className={styles.inlineForm} onSubmit={handleSubmit}>
              <input
                type="number"
                min={0}
                max={5000}
                step={1}
                className={styles.smallInput}
                placeholder="例: 1050"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label="現在の公式レート"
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
        <div className={styles.summaryLabel}>次の色までの目標</div>
        <div className={styles.summaryValue}>
          {tier.nextTierLabelJa && tier.nextTierMinRating !== null ? (
            <>
              <span>{tier.nextTierLabelJa}（{tier.nextTierMinRating}+）</span>
            </>
          ) : (
            <span>最上位帯（赤）</span>
          )}
        </div>
        <div className={styles.summarySub}>
          {pointsToNext !== null && tier.nextTierLabelJa
            ? `あと ${pointsToNext} pt（目標: ${tier.nextTierMinRating}）`
            : 'レートを入力すると差分を表示します'}
        </div>
      </div>
    </section>
  );
}

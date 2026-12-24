import { useState, type FormEvent } from 'react';
import type { FetchProgress } from '../types';
import styles from '../App.module.css';

interface UserInputProps {
  initialUserId: string;
  isLoading: boolean;
  progress: FetchProgress | null;
  hasCacheForCurrentUser: boolean;
  cacheUpdatedAt: string | null;
  onFetch: (userId: string, forceFullRefresh: boolean) => void;
  onCancel: () => void;
  onClearCache: () => void;
}

export function UserInput({
  initialUserId,
  isLoading,
  progress,
  hasCacheForCurrentUser,
  cacheUpdatedAt,
  onFetch,
  onCancel,
  onClearCache,
}: UserInputProps) {
  const [userId, setUserId] = useState(initialUserId);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = userId.trim();
    if (!trimmed || isLoading) return;
    onFetch(trimmed, false);
  };

  const trimmed = userId.trim();

  return (
    <section className={styles.card} aria-label="AtCoder ID 入力">
      <form className={styles.inputForm} onSubmit={handleSubmit}>
        <div className={styles.inputGroup}>
          <label htmlFor="atcoder-id-input" className={styles.label}>
            AtCoder ID
          </label>
          <input
            id="atcoder-id-input"
            type="text"
            className={styles.textInput}
            placeholder="例: chokudai"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            disabled={isLoading}
            autoComplete="username"
          />
        </div>
        <div className={styles.inputActions}>
          <button
            type="submit"
            className={styles.primaryButton}
            disabled={isLoading || !trimmed}
          >
            {isLoading ? '取得中...' : hasCacheForCurrentUser ? '差分を更新' : '分析を開始'}
          </button>
          {hasCacheForCurrentUser && !isLoading && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => trimmed && onFetch(trimmed, true)}
            >
              全件再取得
            </button>
          )}
          {isLoading && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={onCancel}
            >
              中断
            </button>
          )}
          {hasCacheForCurrentUser && !isLoading && (
            <button
              type="button"
              className={styles.ghostButton}
              onClick={onClearCache}
            >
              キャッシュ削除
            </button>
          )}
        </div>
      </form>

      {isLoading && progress && (
        <div className={styles.progressBox} role="status" aria-live="polite">
          <span className={styles.progressBadge}>
            {progress.mode === 'incremental' ? '差分取得' : '全件取得'}
          </span>
          <span>{progress.message}</span>
          <span className={styles.mutedText}>
            （AtCoder Problems API の負荷配慮のため1.2秒間隔で取得します）
          </span>
        </div>
      )}

      {!isLoading && cacheUpdatedAt && (
        <p className={styles.metaLine}>
          キャッシュ最終更新: {new Date(cacheUpdatedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })} (JST)
        </p>
      )}
    </section>
  );
}

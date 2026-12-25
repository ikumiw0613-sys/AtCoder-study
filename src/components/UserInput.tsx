import { useState, type FormEvent } from 'react';
import type { FetchProgress } from '../types';
import styles from '../App.module.css';

interface UserInputProps {
  initialUserId: string;
  isLoading: boolean;
  progress: FetchProgress | null;
  onFetch: (userId: string, forceFullRefresh: boolean) => void;
  onCancel: () => void;
}

/**
 * Focused onboarding form shown on first visit before an AtCoder ID is registered.
 * Once a user is registered, switching users and cache controls live in Settings.
 */
export function UserInput({
  initialUserId,
  isLoading,
  progress,
  onFetch,
  onCancel,
}: UserInputProps) {
  const [userId, setUserId] = useState(initialUserId);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = userId.trim();
    if (!trimmed || isLoading) return;
    onFetch(trimmed, false);
  };

  return (
    <div className={styles.onboardingWrap}>
      <section className={styles.onboardingCard} aria-label="AtCoder ID 入力">
        <span className={styles.onboardingBadge}>AtCoder 色変支援</span>
        <h1 className={styles.onboardingTitle}>次の色へ、今日解く3問を。</h1>
        <p className={styles.onboardingDesc}>
          AtCoder ID を入力するだけで、公式 Algorithm
          レートと提出履歴から強化すべき分野とおすすめ問題を提案します。
        </p>

        <form className={styles.onboardingForm} onSubmit={handleSubmit}>
          <input
            id="atcoder-id-input"
            type="text"
            className={styles.onboardingInput}
            placeholder="AtCoder ID を入力（例: Ikupika）"
            aria-label="AtCoder ID"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            disabled={isLoading}
            autoComplete="username"
            autoFocus
          />
          <button
            type="submit"
            className={styles.primaryButton}
            disabled={isLoading || !userId.trim()}
          >
            {isLoading ? '取得中...' : '分析をはじめる'}
          </button>
          {isLoading && (
            <button type="button" className={styles.secondaryButton} onClick={onCancel}>
              中断
            </button>
          )}
        </form>

        {isLoading && progress && (
          <div
            className={styles.progressBarBox}
            role="status"
            aria-live="polite"
            style={{ marginTop: 14 }}
          >
            <span className={styles.progressPill}>
              {progress.mode === 'incremental' ? '差分取得' : '全件取得'}
            </span>
            <span>{progress.message}</span>
          </div>
        )}
      </section>
    </div>
  );
}

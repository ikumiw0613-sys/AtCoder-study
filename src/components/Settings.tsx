import { useState, type FormEvent } from 'react';
import type {
  CatalogMeta,
  FetchProgress,
  OfficialRatingInfo,
  UserCacheData,
} from '../types';
import { RefreshIcon } from './Icons';
import styles from '../App.module.css';

interface SettingsProps {
  userCache: UserCacheData | null;
  catalogMeta: CatalogMeta | null;
  contestsCount: number;
  benchmarkStatus: 'available' | 'unavailable' | 'unloaded';
  isLoading: boolean;
  isFetchingRating: boolean;
  progress: FetchProgress | null;
  onFetch: (userId: string, forceFullRefresh: boolean) => void;
  onCancel: () => void;
  onClearCache: () => void;
  onRetryOfficialRating: () => void;
  onSaveManualRating: (rating: number | null) => void;
}

export function Settings({
  userCache,
  catalogMeta,
  contestsCount,
  benchmarkStatus,
  isLoading,
  isFetchingRating,
  progress,
  onFetch,
  onCancel,
  onClearCache,
  onRetryOfficialRating,
  onSaveManualRating,
}: SettingsProps) {
  const [userIdDraft, setUserIdDraft] = useState(userCache?.userId ?? '');
  const [ratingDraft, setRatingDraft] = useState(
    userCache?.manualRating !== null && userCache?.manualRating !== undefined
      ? String(userCache.manualRating)
      : '',
  );

  const officialRating: OfficialRatingInfo | null = userCache?.officialRating ?? null;

  const handleUserSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = userIdDraft.trim();
    if (!trimmed || isLoading) return;
    onFetch(trimmed, false);
  };

  const handleManualRatingSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = ratingDraft.trim();
    if (trimmed === '') {
      onSaveManualRating(null);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 5000) {
      onSaveManualRating(Math.round(parsed));
    }
  };

  return (
    <div className={styles.stack}>
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>AtCoder ID の変更・データ同期</h2>
        <p className={styles.panelDesc}>
          別の AtCoder ID に切り替えたり、提出履歴の再同期を行えます。
        </p>

        <form className={styles.settingsForm} onSubmit={handleUserSubmit}>
          <div className={styles.inputGroup}>
            <label htmlFor="settings-atcoder-id" className={styles.fieldLabel}>
              AtCoder ID
            </label>
            <input
              id="settings-atcoder-id"
              type="text"
              className={styles.textInput}
              placeholder="例: Ikupika"
              value={userIdDraft}
              onChange={(e) => setUserIdDraft(e.target.value)}
              disabled={isLoading}
              autoComplete="username"
            />
          </div>
          <div className={styles.actionGroup}>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={isLoading || !userIdDraft.trim()}
            >
              <RefreshIcon size={15} />
              <span>{userCache ? 'ID を反映・差分更新' : '取得を開始'}</span>
            </button>
            {isLoading && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={onCancel}
              >
                中断
              </button>
            )}
          </div>
        </form>

        {isLoading && progress && (
          <div className={styles.progressBarBox} role="status" aria-live="polite">
            <span className={styles.progressPill}>
              {progress.mode === 'incremental' ? '差分取得' : '全件取得'}
            </span>
            <span>{progress.message}</span>
          </div>
        )}

        {userCache && (
          <div className={styles.settingsDivider}>
            <div className={styles.settingsMetaRow}>
              <span>
                最終同期:{' '}
                <strong>
                  {new Date(userCache.updatedAt).toLocaleString('ja-JP', {
                    timeZone: 'Asia/Tokyo',
                  })}{' '}
                  (JST)
                </strong>
              </span>
              <span>
                提出キャッシュ: <strong>{userCache.submissions.length.toLocaleString()} 件</strong>
              </span>
              <span>
                同期状態: <strong>{userCache.isComplete ? '完了' : '一部未完了'}</strong>
              </span>
            </div>

            <div className={styles.actionGroup}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={isLoading}
                onClick={() => onFetch(userCache.userId, true)}
              >
                全件再取得
              </button>
              <button
                type="button"
                className={styles.dangerButton}
                disabled={isLoading}
                onClick={onClearCache}
              >
                キャッシュを削除
              </button>
            </div>
          </div>
        )}
      </section>

      {userCache && (
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>公式 Algorithm レート設定</h2>
          <p className={styles.panelDesc}>
            通常は AtCoder 公式プロフィール（Algorithm）から自動取得します。手動入力は必須ではありません。
          </p>

          <div className={styles.settingsMetaRow}>
            <span>
              取得ステータス:{' '}
              <strong>
                {officialRating?.status === 'rated'
                  ? `取得済み（${officialRating.rating} / Rated ${officialRating.ratedMatches}回）`
                  : officialRating?.status === 'unrated'
                    ? 'Unrated（Algorithm Rated 参加なし）'
                    : officialRating?.status === 'not_found'
                      ? 'ユーザー未発見'
                      : '取得失敗'}
              </strong>
            </span>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isFetchingRating}
              onClick={onRetryOfficialRating}
            >
              <RefreshIcon size={14} />
              <span>{isFetchingRating ? '取得中...' : '公式レートを再取得'}</span>
            </button>
          </div>

          <form className={styles.settingsForm} onSubmit={handleManualRatingSubmit}>
            <div className={styles.inputGroup}>
              <label htmlFor="settings-manual-rating" className={styles.fieldLabel}>
                手動レート（任意・公式未取得時の上書き用）
              </label>
              <input
                id="settings-manual-rating"
                type="number"
                min={0}
                max={5000}
                step={1}
                className={styles.textInput}
                placeholder="未設定（空欄で解除）"
                value={ratingDraft}
                onChange={(e) => setRatingDraft(e.target.value)}
              />
            </div>
            <div className={styles.actionGroup}>
              <button type="submit" className={styles.secondaryButton}>
                手動レートを保存
              </button>
              {userCache.manualRating !== null && (
                <button
                  type="button"
                  className={styles.ghostButton}
                  onClick={() => {
                    setRatingDraft('');
                    onSaveManualRating(null);
                  }}
                >
                  手動設定を解除
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>データソース・システム情報</h2>
        <dl className={styles.definitionGrid}>
          <div>
            <dt>問題カタログ</dt>
            <dd>
              {catalogMeta
                ? `${catalogMeta.contestRange}（${catalogMeta.totalProblems.toLocaleString()}問 / タグ付き ${catalogMeta.taggedProblems.toLocaleString()}問）`
                : '読み込み中'}
            </dd>
          </div>
          <div>
            <dt>コンテスト開催日時</dt>
            <dd>{contestsCount.toLocaleString()} 大会読み込み済み</dd>
          </div>
          <div>
            <dt>目標レート帯比較統計</dt>
            <dd>
              {benchmarkStatus === 'available'
                ? '読み込み済み'
                : '未ロード（本人成績フォールバック稼働中）'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

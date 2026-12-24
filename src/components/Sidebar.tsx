import { useEffect } from 'react';
import { getRatingTier } from '../domain/difficulty';
import type { OfficialRatingInfo } from '../types';
import {
  ChartIcon,
  CloseIcon,
  ExternalLinkIcon,
  HistoryIcon,
  HomeIcon,
  SettingsIcon,
} from './Icons';
import styles from '../App.module.css';

export type PageId = 'home' | 'analysis' | 'history' | 'settings' | 'problems' | 'review' | 'practice';

interface SidebarProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  userId: string | null;
  officialRating: OfficialRatingInfo | null;
  manualRating: number | null;
  historyCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activePage,
  onSelectPage,
  userId,
  officialRating,
  manualRating,
  historyCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const confirmedRating =
    officialRating?.status === 'rated' ? officialRating.rating : null;
  const displayRating = confirmedRating ?? manualRating;
  const tier = getRatingTier(displayRating);

  const handleNav = (page: PageId) => {
    onSelectPage(page);
    onCloseMobile();
  };

  const navItems: Array<{
    id: PageId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    disabled?: boolean;
  }> = [
    { id: 'home', label: 'ホーム', icon: <HomeIcon /> },
    { id: 'analysis', label: '苦手分析', icon: <ChartIcon /> },
    { id: 'problems', label: '問題一覧', icon: <HomeIcon /> },
    { id: 'review', label: '復習', icon: <HistoryIcon /> },
    {
      id: 'history',
      label: '学習履歴',
      icon: <HistoryIcon />,
      badge: userId && historyCount > 0 ? historyCount : undefined,
    },
    { id: 'settings', label: '設定', icon: <SettingsIcon /> },
  ];

  return (
    <>
      {mobileOpen && (
        <div
          className={styles.sidebarBackdrop}
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ''}`}
        aria-label="メインナビゲーション"
      >
        <div className={styles.sidebarHead}>
          <button
            type="button"
            className={styles.brand}
            onClick={() => handleNav('home')}
          >
            <span className={styles.logo} aria-hidden="true">
              AN
            </span>
            <span className={styles.brandText}>
              <span className={styles.wordmark}>AlgoNote</span>
              <small>ATCODER STUDY</small>
            </span>
          </button>
          <button
            type="button"
            className={styles.mobileCloseBtn}
            onClick={onCloseMobile}
            aria-label="メニューを閉じる"
          >
            <CloseIcon />
          </button>
        </div>

        <nav className={styles.nav} aria-label="ページ切り替え">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.navButton}
              aria-current={activePage === item.id ? 'page' : undefined}
              disabled={item.disabled}
              onClick={() => handleNav(item.id)}
            >
              <span className={styles.navIcon}>{item.icon}</span>
              <span className={styles.navLabel}>{item.label}</span>
              {item.badge !== undefined && (
                <span className={styles.navCount}>{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className={styles.sideBottom}>
          {userId && (
            <button
              type="button"
              className={styles.sideUserCard}
              onClick={() => handleNav('settings')}
              title="ユーザー設定を開く"
            >
              <span
                className={styles.sideAvatar}
                data-tier={tier.id}
                aria-hidden="true"
              >
                {userId.slice(0, 1).toUpperCase()}
              </span>
              <span className={styles.sideUserInfo}>
                <span className={styles.sideUserName}>{userId}</span>
                <span className={styles.sideUserMeta}>
                  {confirmedRating !== null
                    ? `${tier.labelJa} · ${confirmedRating}`
                    : officialRating?.status === 'unrated'
                      ? 'Unrated'
                      : manualRating !== null
                        ? `${tier.labelJa} · ${manualRating} (手動)`
                        : '公式レート未取得'}
                </span>
              </span>
            </button>
          )}

          <div className={styles.sideLinks}>
            <a
              href="https://atcoder.jp/"
              target="_blank"
              rel="noopener noreferrer"
              className={styles.sideLink}
            >
              <span>AtCoder</span>
              <ExternalLinkIcon size={13} />
            </a>
            {userId && (
              <a
                href={`https://atcoder.jp/users/${encodeURIComponent(userId)}?contestType=algo`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.sideLink}
              >
                <span>マイプロフィール</span>
                <ExternalLinkIcon size={13} />
              </a>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

import type { BlindProblem, LocalRecord } from '../../domain/study';
import styles from '../../App.module.css';

export function ProblemCard({
  problem,
  numberOnly,
  onOpen,
  record,
  publicAc,
  canStart,
  onBookmark,
  onStatus,
}: {
  problem: BlindProblem;
  numberOnly: boolean;
  onOpen: () => void;
  record: LocalRecord;
  publicAc: boolean;
  canStart: boolean;
  onBookmark?: () => void;
  onStatus?: (status: 'todo' | 'solved' | 'review') => void;
}) {
  return (
    <article className={styles.studyCard}>
      <div className={styles.studyBetween}>
        <strong>{problem.code}</strong>
        <span className={styles.diffPill}>Diff {problem.difficulty ?? '不明'}</span>
      </div>
      {!numberOnly && <h3 className={styles.recTitle}>{problem.title}</h3>}
      <p className={styles.mutedText}>
        公開履歴: {publicAc ? 'AC確認済み' : 'AC未確認'} ・ 手動:{' '}
        {record.status === 'solved'
          ? '解答済み'
          : record.status === 'review'
            ? '復習待ち'
            : record.pending
              ? '演習中'
              : '未記録'}
      </p>
      <div className={styles.studyActions}>
        {canStart ? (
          <button className={styles.primaryButton} onClick={onOpen}>
            {record.pending ? '演習を再開' : '演習を始める'}
          </button>
        ) : (
          <span className={styles.mutedText}>終了未確認：演習支援対象外</span>
        )}
        {problem.officialUrl && (
          <a
            className={styles.inlineLink}
            href={problem.officialUrl}
            target="_blank"
            rel="noreferrer"
          >
            公式問題
          </a>
        )}
        {onStatus && (
          <label>
            手動進捗{' '}
            <select
              aria-label={problem.code + ' 手動進捗'}
              className={styles.selectInput}
              value={record.status}
              onChange={(e) => onStatus(e.target.value as 'todo' | 'solved' | 'review')}
            >
              <option value="todo">未記録</option>
              <option value="solved">解答済み</option>
              <option value="review">復習待ち</option>
            </select>
          </label>
        )}
        {onBookmark && (
          <button
            className={styles.secondaryButton}
            aria-pressed={record.saved}
            onClick={onBookmark}
          >
            {record.saved ? '★ 保存済み' : '☆ 保存'}
          </button>
        )}
      </div>
    </article>
  );
}

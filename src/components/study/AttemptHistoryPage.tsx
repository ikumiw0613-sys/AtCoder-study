import { OUTCOMES, patchRecord, type StudyData, type StudySummary } from '../../domain/study';
import type { CatalogProblem } from '../../types';
import { date, duration } from './format';
import styles from '../../App.module.css';

export function AttemptHistoryPage({
  byId,
  data,
  summaries,
  numberOnly,
  onChange,
}: {
  byId: ReadonlyMap<string, CatalogProblem>;
  data: StudyData;
  summaries: StudySummary;
  numberOnly: boolean;
  onChange: (next: StudyData) => void;
}) {
  return (
    <section className={styles.panel}>
      <h2 className={styles.panelTitle}>本人の演習記録</h2>
      <p className={styles.mutedText}>
        公開提出履歴とは別に保存。自力／ヒント／解説を本人が記録します。
      </p>
      {!data.attempts.length ? (
        <p>まだ演習記録がありません。</p>
      ) : (
        <div className={styles.stack}>
          {[...data.attempts].reverse().map((a) => (
            <article className={styles.studyCard} key={a.id}>
              <strong>
                {byId.get(a.problemId)?.contestName ?? a.problemId}{' '}
                {numberOnly ? '' : (byId.get(a.problemId)?.title ?? '')}
              </strong>
              <p>
                {OUTCOMES[a.outcome]} ・{' '}
                {a.mode === 'focus'
                  ? '苦手克服（分野開示）'
                  : a.mode === 'review'
                    ? '復習'
                    : '通常'}{' '}
                ・ {duration(a.elapsedMs)} ・ {date(a.endedAt)}
                {a.obstacle ? ' ・ ' + a.obstacle : ''}
              </p>
              {a.expectedSeconds != null && (
                <p>
                  予想 {duration(a.expectedSeconds * 1000)}（レート {a.ratingForEstimate ?? '不明'}
                  ）／差 {Math.round(a.elapsedMs / 1000) - a.expectedSeconds} 秒
                </p>
              )}
              <p>公開AC: {summaries.publicAc.has(a.problemId) ? '確認済み' : '未確認'}</p>
              {byId.has(a.problemId) && (
                <button
                  className={styles.secondaryButton}
                  onClick={() => {
                    const p = byId.get(a.problemId)!;
                    onChange(
                      patchRecord(data, p.problemId, {
                        status: 'review',
                        reviewAt: Date.now(),
                      }),
                    );
                  }}
                >
                  復習待ちに追加
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

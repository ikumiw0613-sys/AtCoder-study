import type { ReactNode } from 'react';
import {
  getRecord,
  patchRecord,
  reviewProblems,
  type Mode,
  type StudyData,
  type StudySummary,
} from '../../domain/study';
import type { CatalogProblem } from '../../types';
import styles from '../../App.module.css';

export function ReviewPage({
  problems,
  data,
  summaries,
  renderCard,
  onChange,
}: {
  problems: readonly CatalogProblem[];
  data: StudyData;
  summaries: StudySummary;
  renderCard: (problem: CatalogProblem, mode?: Mode) => ReactNode;
  onChange: (next: StudyData) => void;
}) {
  const reviews = reviewProblems(problems, data);
  return (
    <section className={styles.panel}>
      <h2 className={styles.panelTitle}>復習リスト</h2>
      {!reviews.length ? (
        <p>復習待ちの問題はありません。</p>
      ) : (
        reviews.map((p) => (
          <div key={p.problemId}>
            {renderCard(p, 'review')}
            <div className={styles.studyActions}>
              <label>
                復習期限{' '}
                <input
                  type="date"
                  value={
                    getRecord(data, p.problemId).reviewAt
                      ? new Date(getRecord(data, p.problemId).reviewAt! + 9 * 3600000)
                          .toISOString()
                          .slice(0, 10)
                      : ''
                  }
                  onChange={(e) =>
                    onChange(
                      patchRecord(data, p.problemId, {
                        reviewAt: e.target.value
                          ? Date.parse(e.target.value + 'T00:00:00+09:00')
                          : null,
                      }),
                    )
                  }
                />
              </label>
              <button
                className={styles.textButton}
                onClick={() =>
                  onChange(
                    patchRecord(data, p.problemId, {
                      status: summaries.manualAc.has(p.problemId) ? 'solved' : 'todo',
                      reviewAt: null,
                    }),
                  )
                }
              >
                復習待ちを解除
              </button>
            </div>
          </div>
        ))
      )}
    </section>
  );
}

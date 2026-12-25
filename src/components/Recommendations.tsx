import type { RecommendationResult } from '../domain/recommend';
import { toBlindProblem } from '../domain/study';
import styles from '../App.module.css';
// Retained for callers of the original 3-slot view. No reason/tag data crosses the ordinary view boundary.
export function Recommendations({ recommendation }: { recommendation: RecommendationResult }) {
  const safe = recommendation.items.map((x) => toBlindProblem(x.problem));
  return (
    <section className={styles.sectionBlock}>
      <h2 className={styles.sectionHeading}>おすすめ問題</h2>
      <p>最近の学習履歴から選定（解法非表示）</p>
      <div className={styles.recGrid}>
        {safe.map((p) => (
          <article key={p.problemId} className={styles.recCard}>
            <strong>{p.code}</strong>
            <h3>{p.title}</h3>
            <p>Diff {p.difficulty ?? '未設定'}</p>
            {p.officialUrl && (
              <a
                className={styles.inlineLink}
                href={p.officialUrl}
                rel="noreferrer"
                target="_blank"
              >
                公式問題
              </a>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

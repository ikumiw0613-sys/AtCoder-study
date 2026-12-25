import type { ReactNode } from 'react';
import {
  chooseProblem,
  elapsed,
  getRecord,
  OUTCOMES,
  reviewProblems,
  unfinishedProblems,
  type Mode,
  type StudyData,
  type StudySummary,
} from '../../domain/study';
import type { CatalogProblem, ContestInfo } from '../../types';
import type { PageId } from '../Sidebar';
import { date, duration, rate } from './format';
import styles from '../../App.module.css';

export function HomePage({
  problems,
  contests,
  data,
  summaries,
  rating,
  renderCard,
  onPage,
}: {
  problems: readonly CatalogProblem[];
  contests: readonly ContestInfo[];
  data: StudyData;
  summaries: StudySummary;
  rating: number | null;
  renderCard: (problem: CatalogProblem, mode?: Mode) => ReactNode;
  onPage: (p: PageId) => void;
}) {
  const due = reviewProblems(problems, data, Date.now(), true);
  const reviews = reviewProblems(problems, data);
  const unfinished = unfinishedProblems(problems, contests, data);
  const resume = unfinished[0];
  const resumePending = resume && getRecord(data, resume.problemId).pending;
  // 解きかけの問題は上の「演習を再開」に出すので、今日の1問とは重ねない。
  const excluded = new Set([...summaries.solved, ...unfinished.map((p) => p.problemId)]);
  const today = chooseProblem(problems, contests, data, excluded, rating);
  return (
    <>
      {resume && resumePending && (
        <section className={styles.panel} aria-label="解きかけの演習">
          <h2 className={styles.panelTitle}>解きかけの演習</h2>
          <p className={styles.mutedText}>
            経過 {duration(elapsed(resumePending.timer))}
            {resumePending.timer.start === null ? '（停止中）' : '（計測中）'}
            {unfinished.length > 1 && ` ・ ほか ${unfinished.length - 1} 問`}
          </p>
          {renderCard(resume, resumePending.mode === 'review' ? 'review' : 'normal')}
        </section>
      )}
      <div className={styles.studyTopGrid}>
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>今日の1問</h2>
          <p className={styles.mutedText}>最近の練習履歴と難易度から選定。分野・解法は非表示。</p>
          {today ? (
            renderCard(today)
          ) : (
            <p>候補がありません。履歴同期または問題一覧から条件を変更してください。</p>
          )}
        </section>
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>復習待ち</h2>
          <strong className={styles.studyBig}>{due.length} 問</strong>
          <p className={styles.mutedText}>全 {reviews.length} 問・期限到来分を表示</p>
          <button className={styles.secondaryButton} onClick={() => onPage('review')}>
            復習へ
          </button>
        </section>
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>前回からの変化</h2>
          {data.lastChange ? (
            <>
              <strong>{OUTCOMES[data.lastChange.outcome]}</strong>
              <p>{data.lastChange.repeated ? '再挑戦' : '初回の記録'}を保存（演習記録 +1）</p>
              <p className={styles.mutedText}>
                {data.lastChange.outcome === 'self_ac'
                  ? '自力ACを記録・復習待ち解除'
                  : '復習候補に追加'}
              </p>
              <p className={styles.mutedText}>{date(data.lastChange.at)}</p>
            </>
          ) : (
            <p className={styles.mutedText}>
              記録が足りません。1問解いて結果を残すと変化が見えます。
            </p>
          )}
          <button className={styles.textButton} onClick={() => onPage('history')}>
            記録を見る →
          </button>
        </section>
      </div>
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>学習の現在地</h2>
        <div className={styles.kpiRow}>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>消化率</span>
            <strong>
              {rate(summaries.completion)} ({summaries.solved.size}/{summaries.total})
            </strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>挑戦済みAC率</span>
            <strong>{rate(summaries.attemptedRate)}</strong>
            <small>確認した挑戦 {summaries.attempted.size}問</small>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>初回自力AC率</span>
            <strong>{rate(summaries.selfRate)}</strong>
            <small>本人記録 {summaries.knownFirstCount}問</small>
          </div>
        </div>
        <p className={styles.mutedText}>
          公開AC {summaries.publicAc.size}問／手動AC {summaries.manualAc.size}
          問（重複は消化率で1問）。未提出を失敗と扱いません。
        </p>
        <button className={styles.textButton} onClick={() => onPage('analysis')}>
          苦手分析を見る →
        </button>
      </section>
    </>
  );
}

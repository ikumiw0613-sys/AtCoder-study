import { useEffect, useMemo, useState } from 'react';
import {
  completeAttempt,
  ended,
  getRecord,
  markShown,
  patchRecord,
  startAttempt,
  summarize,
  toBlindProblem,
  type ImportedProblem,
  type Mode,
} from '../domain/study';
import type { CatalogProblem, ContestInfo, LoadedCatalog, UserCacheData } from '../types';
import type { PageId } from './Sidebar';
import { AnalysisPage } from './study/AnalysisPage';
import { AttemptHistoryPage } from './study/AttemptHistoryPage';
import { HomePage } from './study/HomePage';
import { PracticePage } from './study/PracticePage';
import { ProblemCard } from './study/ProblemCard';
import { ProblemsPage } from './study/ProblemsPage';
import { ReviewPage } from './study/ReviewPage';
import type { Session } from './study/session';
import { useProblemListState } from './study/useProblemListState';
import { useStudyData } from './study/useStudyData';
import styles from '../App.module.css';

function asProblem(p: ImportedProblem): CatalogProblem {
  const d =
    p.difficulty.trim() && Number.isFinite(Number(p.difficulty)) ? Number(p.difficulty) : null;
  return {
    ...p,
    contestName: p.code,
    problemIndex: '',
    rawDifficulty: d,
    displayDifficulty: d,
    classificationStatus: 'statement_provisional',
    categories: [],
  };
}

export function StudyWorkspace({
  page,
  onPage,
  catalog,
  contests,
  userCache,
  publicRating,
}: {
  page: PageId;
  onPage: (p: PageId) => void;
  catalog: LoadedCatalog;
  contests: ContestInfo[];
  userCache: UserCacheData | null;
  publicRating: number | null;
}) {
  const owner = userCache?.userId ?? null;
  const { data, dataRef, warning, change, legacyAc } = useStudyData(owner);
  const [session, setSession] = useState<Session | null>(null);
  const [numberOnly, setNumberOnly] = useState(false);
  const [difficultyBand, setDifficultyBand] = useState('all');
  const problemListState = useProblemListState();
  useEffect(() => {
    if (page !== 'practice') setSession(null);
  }, [page]);
  const all = useMemo(() => {
    const m = new Map(catalog.problems.map((p) => [p.problemId, p]));
    for (const p of data.imports) if (!m.has(p.problemId)) m.set(p.problemId, asProblem(p));
    return [...m.values()];
  }, [catalog, data.imports]);
  const summaries = useMemo(
    () =>
      summarize(all, data, userCache?.submissions ?? [], userCache?.isComplete ?? false, legacyAc),
    [all, data, userCache, legacyAc],
  );
  const byId = useMemo(() => new Map(all.map((p) => [p.problemId, p])), [all]);
  const rating = publicRating ?? userCache?.manualRating ?? data.rating ?? null;
  const source = userCache
    ? userCache.isComplete
      ? '提出履歴同期済み'
      : '提出履歴の取得不完全'
    : owner
      ? '未同期'
      : 'ローカル記録（AtCoder ID 未紐付け）';
  function open(p: CatalogProblem, mode: Mode, label?: string) {
    if (!ended(p, contests)) return;
    change(markShown(startAttempt(data, p.problemId, Date.now(), mode), p.problemId));
    setSession({ problemId: p.problemId, mode, focusLabel: label });
    onPage('practice');
  }
  function back() {
    const dest =
      session?.mode === 'review' ? 'review' : session?.mode === 'focus' ? 'analysis' : 'home';
    setSession(null);
    onPage(dest);
  }
  function card(p: CatalogProblem, mode: Mode = 'normal') {
    return (
      <ProblemCard
        key={p.problemId}
        problem={toBlindProblem(p)}
        numberOnly={numberOnly}
        onOpen={() => open(p, mode)}
        record={getRecord(data, p.problemId)}
        publicAc={summaries.publicAc.has(p.problemId)}
        canStart={ended(p, contests)}
        onStatus={(status) =>
          change(
            patchRecord(data, p.problemId, {
              status,
              reviewAt: status === 'review' ? Date.now() : null,
            }),
          )
        }
        onBookmark={() =>
          change(patchRecord(data, p.problemId, { saved: !getRecord(data, p.problemId).saved }))
        }
      />
    );
  }
  const problem = session ? byId.get(session.problemId) : null;
  if (page === 'settings' || page === 'code-analysis') return null;
  return (
    <div className={styles.stack}>
      {warning && (
        <div role="alert" className={styles.errorBanner}>
          {warning}
        </div>
      )}
      <div className={styles.studyBetween}>
        <span className={styles.catalogBadge}>{source}</span>
        <label>
          <input
            type="checkbox"
            checked={numberOnly}
            onChange={(e) => setNumberOnly(e.target.checked)}
          />{' '}
          問題番号だけ表示
        </label>
      </div>
      {page === 'home' && (
        <HomePage
          problems={all}
          contests={contests}
          data={data}
          summaries={summaries}
          rating={rating}
          renderCard={card}
          onPage={onPage}
        />
      )}
      {page === 'analysis' && (
        <AnalysisPage
          catalogProblems={catalog.problems}
          problems={all}
          contests={contests}
          userCache={userCache}
          data={data}
          summaries={summaries}
          legacyAc={legacyAc}
          rating={rating}
          difficultyBand={difficultyBand}
          onDifficultyBand={setDifficultyBand}
          onOpen={open}
          onPage={onPage}
        />
      )}
      {page === 'problems' && (
        <ProblemsPage
          problems={all}
          data={data}
          numberOnly={numberOnly}
          state={problemListState}
          renderCard={card}
          onChange={change}
        />
      )}
      {page === 'review' && (
        <ReviewPage
          problems={all}
          data={data}
          summaries={summaries}
          renderCard={card}
          onChange={change}
        />
      )}
      {page === 'history' && (
        <AttemptHistoryPage
          byId={byId}
          data={data}
          summaries={summaries}
          numberOnly={numberOnly}
          onChange={change}
        />
      )}
      {page === 'practice' &&
        (problem && session && ended(problem, contests) ? (
          <PracticePage
            key={session.problemId + '-' + session.mode}
            p={toBlindProblem(problem)}
            session={session}
            record={getRecord(data, session.problemId)}
            onTimer={(id, timer) => {
              const current = dataRef.current,
                pending = getRecord(current, session.problemId).pending;
              if (pending?.id === id)
                change(patchRecord(current, session.problemId, { pending: { ...pending, timer } }));
            }}
            onFinish={(outcome, obstacle) => {
              change(
                completeAttempt(
                  dataRef.current,
                  session.problemId,
                  session.mode,
                  outcome,
                  obstacle,
                ),
              );
              back();
            }}
            numberOnly={numberOnly}
            publicAc={summaries.publicAc.has(problem.problemId)}
            back={back}
          />
        ) : (
          <section className={styles.panel}>
            <p>演習を選び直してください。</p>
            <button className={styles.primaryButton} onClick={() => onPage('home')}>
              ホームへ
            </button>
          </section>
        ))}
    </div>
  );
}

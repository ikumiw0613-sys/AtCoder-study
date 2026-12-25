import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogProblem, ContestInfo, LoadedCatalog, UserCacheData } from '../types';
import type { PageId } from './Sidebar';
import { FACTORIES, mapCatalogTags } from '../domain/taxonomy';
import {
  chooseProblem,
  completeAttempt,
  elapsed,
  ended,
  getRecord,
  markShown,
  OUTCOMES,
  patchRecord,
  predictSeconds,
  reviewProblems,
  safePrompt,
  startAttempt,
  summarize,
  toBlindProblem,
  type BlindProblem,
  type ImportedProblem,
  type Mode,
  type Outcome,
  type StudyData,
  type Timer,
} from '../domain/study';
import {
  legacyAcFor,
  loadStudy,
  mergeImports,
  parseImports,
  saveStudy,
} from '../services/studyStorage';
import { AbilityEvaluationPanel } from './AbilityEvaluationPanel';
import styles from '../App.module.css';

type Session = { problemId: string; mode: Mode; focusLabel?: string };
const rate = (value: number | null) => (value === null ? '未計測' : Math.round(value * 100) + '%');
const duration = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const date = (ms: number) => new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
const Obstacles = ['発想', '知識', '状態設計', '実装', '計算量', '時間', '読み違い', 'その他'];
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
function ProblemCard({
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
  record: ReturnType<typeof getRecord>;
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
let modelPromise: Promise<Record<string, unknown>> | null = null;
let lastModelRequest = 0;
function loadModels() {
  if (!modelPromise)
    modelPromise = (async () => {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 1200 - (Date.now() - lastModelRequest))),
      );
      lastModelRequest = Date.now();
      return fetch('https://kenkoooo.com/atcoder/resources/problem-models.json', {
        credentials: 'omit',
        signal: AbortSignal.timeout(25000),
      });
    })()
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: unknown = await r.json();
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        return data as Record<string, unknown>;
      })
      .catch((e) => {
        modelPromise = null;
        throw e;
      });
  return modelPromise;
}
function Practice({
  p,
  session,
  record,
  onTimer,
  onFinish,
  numberOnly,
  publicAc,
  rating,
  back,
}: {
  p: BlindProblem;
  session: Session;
  record: ReturnType<typeof getRecord>;
  onTimer: (id: string, timer: Timer) => void;
  onFinish: (outcome: Exclude<Outcome, 'legacy_solved'>, obstacle: string | null) => void;
  numberOnly: boolean;
  publicAc: boolean;
  rating: number | null;
  back: () => void;
}) {
  const pending = record.pending;
  const latest = useRef(pending);
  latest.current = pending;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [now, setNow] = useState(Date.now()),
    [context, setContext] = useState(''),
    [level, setLevel] = useState<1 | 2>(1),
    [obstacle, setObstacle] = useState(''),
    [copy, setCopy] = useState(''),
    [estimate, setEstimate] = useState(''),
    [ratingDraft, setRatingDraft] = useState(String(pending?.timer.rating ?? rating ?? ''));
  const [estimating, setEstimating] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const prompt = safePrompt(p, context, level, numberOnly);
  if (!pending)
    return (
      <section className={styles.panel}>
        <p>演習がありません。</p>
        <button onClick={back}>戻る</button>
      </section>
    );
  const timer = pending.timer;
  const setTimer = (t: Timer) => onTimer(pending.id, t);
  const total = elapsed(timer, now);
  function finish(outcome: Exclude<Outcome, 'legacy_solved'>) {
    onFinish(outcome, obstacle || null);
  }
  return (
    <div className={styles.stack}>
      <section className={styles.panel}>
        <div className={styles.studyBetween}>
          <button className={styles.textButton} onClick={back}>
            ← 戻る
          </button>
          <span>
            {session.mode === 'focus'
              ? '苦手克服（分野開示）'
              : session.mode === 'review'
                ? '復習'
                : '通常演習'}
          </span>
        </div>
        <h2>
          {p.code}
          {numberOnly ? '' : ' — ' + p.title}
        </h2>
        {session.mode === 'focus' && session.focusLabel && (
          <p className={styles.noticeBanner}>
            選択した分野：{session.focusLabel}（本人が開示を選択）
          </p>
        )}
        <p className={styles.mutedText}>
          公開AC: {publicAc ? '確認済み' : '未確認'} ／ 本人の今回の記録は独立して保存します。
        </p>
        {p.officialUrl && (
          <a className={styles.primaryButton} href={p.officialUrl} target="_blank" rel="noreferrer">
            公式問題を開く ↗
          </a>
        )}
        <div className={styles.timerBox}>
          <strong aria-label="演習タイマー">{duration(total)}</strong>
          <div className={styles.studyActions}>
            <button
              className={styles.secondaryButton}
              onClick={() =>
                setTimer(
                  timer.start === null
                    ? { ...timer, start: Date.now() }
                    : { ...timer, ms: elapsed(timer), start: null },
                )
              }
            >
              {timer.start === null ? '開始・再開' : '一時停止'}
            </button>
            <button
              className={styles.secondaryButton}
              onClick={() => setTimer({ ...timer, ms: 0, start: null })}
            >
              リセット
            </button>
          </div>
        </div>
        <div className={styles.studyActions}>
          <label>
            予想時間用レート{' '}
            <input
              className={styles.textInput}
              type="number"
              min="1"
              max="5000"
              value={ratingDraft}
              onChange={(e) => setRatingDraft(e.target.value)}
            />
          </label>
          <button
            className={styles.secondaryButton}
            disabled={estimating || !(Number(ratingDraft) > 0)}
            onClick={async () => {
              setEstimating(true);
              try {
                const results = await loadModels();
                const exp = predictSeconds(results[p.problemId], Number(ratingDraft));
                if (!mounted.current) return;
                const current = latest.current;
                if (current?.id === pending.id) {
                  onTimer(current.id, {
                    ...current.timer,
                    expected: exp,
                    rating: Number(ratingDraft),
                  });
                  setEstimate(exp === null ? '予想データなし' : '');
                }
              } catch {
                setEstimate('予想時間を取得できません。再試行できます。');
              } finally {
                setEstimating(false);
              }
            }}
          >
            {estimating ? '取得中' : '予想時間を取得'}
          </button>
        </div>
        {timer.expected !== null && (
          <p>
            AtCoder Problems 推定 {duration(timer.expected * 1000)} ／ 差{' '}
            {Math.round(total / 1000) - timer.expected} 秒（参考）
          </p>
        )}
        {estimate && <p role="status">{estimate}</p>}
      </section>
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>質問文を作る</h2>
        <p className={styles.mutedText}>
          外部AIに自動送信しません。貼り付ける前に確認してください。手法名や解法を含む回答は避けます。
        </p>
        <label>
          ヒント段階{' '}
          <select
            className={styles.selectInput}
            value={level}
            onChange={(e) => setLevel(Number(e.target.value) === 2 ? 2 : 1)}
          >
            <option value={1}>① 問いかけ</option>
            <option value={2}>② 考察の方向</option>
          </select>
        </label>
        <label className={styles.studyField}>
          考えたこと・試したこと（任意／保存しません）
          <textarea
            maxLength={10000}
            value={context}
            onChange={(e) => setContext(e.target.value)}
            className={styles.studyTextarea}
          />
        </label>
        <label className={styles.studyField}>
          質問文（手動選択できます）
          <textarea readOnly value={prompt} className={styles.studyTextarea} rows={6} />
        </label>
        <button
          className={styles.secondaryButton}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              setCopy('コピーしました');
            } catch {
              setCopy('コピーできませんでした。上の欄を選択して手動でコピーしてください。');
            }
          }}
        >
          コピー
        </button>{' '}
        <span role="status">{copy}</span>
      </section>
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>今回の結果</h2>
        <label>
          つまずき（任意）{' '}
          <select
            value={obstacle}
            onChange={(e) => setObstacle(e.target.value)}
            className={styles.selectInput}
          >
            <option value="">選択しない</option>
            {Obstacles.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <div className={styles.studyActions}>
          {(['self_ac', 'hint_ac', 'editorial_ac', 'unresolved'] as const).map((o) => (
            <button
              className={o === 'self_ac' ? styles.primaryButton : styles.secondaryButton}
              key={o}
              onClick={() => finish(o)}
            >
              {OUTCOMES[o]}
            </button>
          ))}
        </div>
        <p className={styles.mutedText}>
          解説AC・未解決は翌日、ヒントACは3日後に復習候補。自力ACは復習待ちを解除。
        </p>
      </section>
    </div>
  );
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
  const [initial] = useState(() => loadStudy(owner));
  const [data, setData] = useState(initial.data);
  const dataRef = useRef(data);
  dataRef.current = data;
  const [warning, setWarning] = useState(initial.warning);
  const [session, setSession] = useState<Session | null>(null),
    [numberOnly, setNumberOnly] = useState(false),
    [query, setQuery] = useState(''),
    [onlySaved, setOnlySaved] = useState(false),
    [pageNum, setPageNum] = useState(0),
    [importText, setImportText] = useState(''),
    [importNotice, setImportNotice] = useState('');
  const [difficultyBand, setDifficultyBand] = useState('all');
  const [legacyAc] = useState(() =>
    initial.data.legacySync
      ? new Set(initial.data.legacySync.accepted.map((x) => x.problemId))
      : legacyAcFor(owner),
  );
  useEffect(() => {
    if (initial.migrated && initial.writable && !saveStudy(owner, initial.data))
      setWarning('旧記録は保持されています。新形式への保存に失敗しました。');
  }, [initial, owner]);
  useEffect(() => {
    if (page !== 'practice') setSession(null);
  }, [page]);
  function change(next: StudyData) {
    dataRef.current = next;
    setData(next);
    if (!initial.writable || !saveStudy(owner, next))
      setWarning(
        '保存できませんでした。記録はこの画面のメモリ上のみです。旧データは維持されます。',
      );
    else setWarning(null);
  }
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
  const analysisPool = useMemo(
    () =>
      all.filter((p) => {
        if (difficultyBand === 'all') return true;
        const [min, max] = difficultyBand.split('-').map(Number);
        return (
          p.displayDifficulty !== null &&
          min !== undefined &&
          max !== undefined &&
          p.displayDifficulty >= min &&
          p.displayDifficulty <= max
        );
      }),
    [all, difficultyBand],
  );
  const rawUnmapped = useMemo(
    () =>
      Array.from(
        new Set([
          ...all.flatMap((p) => mapCatalogTags(p.tagIds).unmapped),
          ...data.imports.flatMap((p) => mapCatalogTags(p.tagIds).unmapped),
        ]),
      ).sort(),
    [all, data.imports],
  );
  const byId = useMemo(() => new Map(all.map((p) => [p.problemId, p])), [all]);
  const due = reviewProblems(all, data, Date.now(), true),
    reviews = reviewProblems(all, data);
  const rating = publicRating ?? userCache?.manualRating ?? data.rating;
  const today = chooseProblem(all, contests, data, summaries.solved, rating ?? null);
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
  if (page === 'settings') return null;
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
        <>
          <div className={styles.studyTopGrid}>
            <section className={styles.panel}>
              <h2 className={styles.panelTitle}>今日の1問</h2>
              <p className={styles.mutedText}>
                最近の練習履歴と難易度から選定。分野・解法は非表示。
              </p>
              {today ? (
                card(today)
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
      )}
      {page === 'analysis' && (
        <>
          <AbilityEvaluationPanel
            problems={catalog.problems}
            submissions={userCache?.submissions ?? []}
            contests={contests}
            studyData={data}
            currentRating={rating ?? null}
            participatedContestIds={
              userCache?.officialRating?.participatedContestIds ?? userCache?.participatedContestIds
            }
            syncComplete={userCache?.isComplete ?? false}
            onNavigate={onPage}
          />
          <section className={styles.panel}>
            <h2 className={styles.panelTitle}>苦手分析の根拠</h2>
            <p>解析器：未接続。問題タグは使用した解法の証明ではありません。</p>
            <p className={styles.noticeBanner}>
              苦手判定の閾値は未合意のため無効です。記録が足りない分野は未計測とし、確認できた問題解決実績のみ表示します。
            </p>
            <label>
              対象難易度{' '}
              <select
                className={styles.selectInput}
                value={difficultyBand}
                onChange={(e) => setDifficultyBand(e.target.value)}
              >
                <option value="all">全難易度</option>
                <option value="0-399">0–399</option>
                <option value="400-799">400–799</option>
                <option value="800-1199">800–1199</option>
                <option value="1200-1599">1200–1599</option>
                <option value="1600-99999">1600以上</option>
              </select>
            </label>
            <p className={styles.mutedText}>
              対象期間：取得できた全期間。
              {userCache?.isComplete
                ? '最終成功 ' + date(Date.parse(userCache.updatedAt))
                : '公開履歴が未同期または不完全です。'}{' '}
              複数タグの問題は各分野で数えます。比較の条件が整うまでは弱点順位を確定しません。
            </p>
            {FACTORIES.map((f) => (
              <details className={styles.detailsBox} key={f.id}>
                <summary>{f.label}（5項目）</summary>
                <div className={styles.stack}>
                  {f.items.map(([id, label]) => {
                    const matching = analysisPool.filter((p) =>
                      mapCatalogTags(p.tagIds).mapped.includes(id),
                    );
                    const verified = matching.filter(
                      (p) => p.classificationStatus === 'editorial_verified',
                    );
                    const observed = summarize(
                      verified,
                      data,
                      userCache?.submissions ?? [],
                      userCache?.isComplete ?? false,
                      legacyAc,
                    );
                    const pick = chooseProblem(
                      analysisPool,
                      contests,
                      data,
                      summaries.solved,
                      rating ?? null,
                      id,
                    );
                    return (
                      <div key={id} className={styles.studyCard}>
                        <strong>{label}</strong>
                        <div className={styles.mutedText}>
                          確認済みタグ {verified.length}問 / 残りの候補{' '}
                          {matching.length - verified.length}問
                        </div>
                        <p>
                          消化率 {rate(observed.completion)}（{observed.solved.size}/
                          {observed.total}） ・ 挑戦 {observed.attempted.size}問 ・ 挑戦済みAC{' '}
                          {rate(observed.attemptedRate)} ・ 本人初回自力AC {rate(observed.selfRate)}
                        </p>
                        <span className={styles.mutedText}>
                          {observed.knownFirstCount < 5
                            ? '経験・本人記録が少ない／判定保留'
                            : '本人記録あり／比較条件・閾値の合意待ち'}
                        </span>
                        <div className={styles.studyActions}>
                          <button
                            className={styles.secondaryButton}
                            disabled={!pick}
                            onClick={() => {
                              if (pick) open(pick, 'focus', label);
                            }}
                          >
                            苦手克服へ・分野名を表示
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            ))}
            <details className={styles.detailsBox}>
              <summary>固定50項目に未対応のタグ（原文保持・{rawUnmapped.length}種類）</summary>
              <p className={styles.mutedText}>
                広いタグを個別手法へ推定変換していません。未対応タグは集計対象外です。
              </p>
              <p>{rawUnmapped.join('、') || 'なし'}</p>
            </details>
          </section>
        </>
      )}
      {page === 'problems' && (
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>問題一覧</h2>
          <div className={styles.studyActions}>
            <input
              aria-label="問題名・番号で検索"
              className={styles.textInput}
              placeholder="問題名・番号"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPageNum(0);
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={onlySaved}
                onChange={(e) => {
                  setOnlySaved(e.target.checked);
                  setPageNum(0);
                }}
              />{' '}
              ブックマークのみ
            </label>
          </div>
          {(() => {
            const q = query.toLowerCase();
            const list = all.filter(
              (p) =>
                (!onlySaved || getRecord(data, p.problemId).saved) &&
                (p.problemId.toLowerCase().includes(q) ||
                  (!numberOnly && p.title.toLowerCase().includes(q)) ||
                  p.contestName.toLowerCase().includes(q)),
            );
            const max = Math.max(0, Math.ceil(list.length / 12) - 1),
              n = Math.min(pageNum, max);
            return (
              <>
                <p>{list.length}問（タグ絞り込みは苦手分析から）</p>
                <div className={styles.studyProblemGrid}>
                  {list.slice(n * 12, n * 12 + 12).map((p) => card(p))}
                </div>
                <div className={styles.studyActions}>
                  <button
                    className={styles.secondaryButton}
                    disabled={!n}
                    onClick={() => setPageNum(n - 1)}
                  >
                    前へ
                  </button>
                  <span>
                    {n + 1}/{max + 1}
                  </span>
                  <button
                    className={styles.secondaryButton}
                    disabled={n === max}
                    onClick={() => setPageNum(n + 1)}
                  >
                    次へ
                  </button>
                </div>
              </>
            );
          })()}
          <details className={styles.detailsBox}>
            <summary>問題カタログを取り込む（JSON・CSV・TSV・Markdown）</summary>
            <label className={styles.studyField}>
              ファイルを選択
              <input
                type="file"
                accept=".txt,.csv,.tsv,.json,.md"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    try {
                      setImportText(await file.text());
                    } catch {
                      setImportNotice('読み込みに失敗しました');
                    }
                  }
                }}
              />
            </label>
            <textarea
              className={styles.studyTextarea}
              aria-label="取り込む問題一覧"
              placeholder="url,title,tags,difficulty"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <button
              className={styles.secondaryButton}
              onClick={() => {
                try {
                  const imported = mergeImports(data.imports, parseImports(importText));
                  change({ ...data, imports: imported });
                  setImportNotice(
                    '取り込みました。公式カタログと重複する問題は原文を保存し、公式分類を上書きしません。',
                  );
                  setImportText('');
                } catch (e) {
                  setImportNotice(e instanceof Error ? e.message : '取り込み失敗');
                }
              }}
            >
              取り込む
            </button>
            <p role="status">{importNotice}</p>
          </details>
        </section>
      )}
      {page === 'review' && (
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>復習リスト</h2>
          {!reviews.length ? (
            <p>復習待ちの問題はありません。</p>
          ) : (
            reviews.map((p) => (
              <div key={p.problemId}>
                {card(p, 'review')}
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
                        change(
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
                      change(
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
      )}
      {page === 'history' && (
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
                      予想 {duration(a.expectedSeconds * 1000)}（レート{' '}
                      {a.ratingForEstimate ?? '不明'}）／差{' '}
                      {Math.round(a.elapsedMs / 1000) - a.expectedSeconds} 秒
                    </p>
                  )}
                  <p>公開AC: {summaries.publicAc.has(a.problemId) ? '確認済み' : '未確認'}</p>
                  {byId.has(a.problemId) && (
                    <button
                      className={styles.secondaryButton}
                      onClick={() => {
                        const p = byId.get(a.problemId)!;
                        change(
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
      )}
      {page === 'practice' &&
        (problem && session && ended(problem, contests) ? (
          <Practice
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
            rating={rating ?? null}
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

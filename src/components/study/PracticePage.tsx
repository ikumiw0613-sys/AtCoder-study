import { useEffect, useRef, useState } from 'react';
import {
  elapsed,
  OUTCOMES,
  predictSeconds,
  safePrompt,
  type BlindProblem,
  type LocalRecord,
  type Outcome,
  type Timer,
} from '../../domain/study';
import { loadModels } from '../../services/problemModels';
import { duration } from './format';
import type { Session } from './session';
import styles from '../../App.module.css';

const Obstacles = ['発想', '知識', '状態設計', '実装', '計算量', '時間', '読み違い', 'その他'];

export function PracticePage({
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
  record: LocalRecord;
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

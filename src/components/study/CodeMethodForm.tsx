import { useEffect, useRef, useState } from 'react';
import type { AnalyzerResult } from '../../domain/analyzerContract';
import { toAnalyzerResult } from '../../domain/codeMethods';
import type { Attempt } from '../../domain/study';
import { algorithmLabel, type AlgorithmId } from '../../domain/taxonomy';
import { analyzePythonCode, CodeAnalysisError } from '../../services/codeAnalyzer';
import styles from '../../App.module.css';

/** コードの貼り付け → 端末内で解析 → 本人が確認 → 保存。コード本文はこの画面のメモリにだけ置く。 */
export function CodeMethodForm({
  attempt,
  onSave,
  onClose,
}: {
  attempt: Attempt;
  onSave: (result: AnalyzerResult, confirmed: AlgorithmId[]) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState('');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<AnalyzerResult | null>(null);
  const [selected, setSelected] = useState<AlgorithmId[]>([]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  function reset() {
    setResult(null);
    setSelected([]);
    setMessage('');
  }
  async function analyze() {
    const current = new AbortController();
    controller.current = current;
    reset();
    setRunning(true);
    try {
      const next = toAnalyzerResult(attempt, await analyzePythonCode(source, current.signal));
      if (current.signal.aborted) return;
      if (!next) setMessage('解析結果を読み取れませんでした。');
      else if (!next.algorithms.length)
        setMessage(
          '対応している解法は見つかりませんでした。解法を使っていないという意味ではありません。',
        );
      else setResult(next);
    } catch (error) {
      if (current.signal.aborted) return;
      setMessage(error instanceof CodeAnalysisError ? error.message : '解析に失敗しました。');
    } finally {
      if (!current.signal.aborted) setRunning(false);
    }
  }

  return (
    <div className={styles.detailsBox}>
      <label className={styles.studyField}>
        この問題で書いた Python コード
        <textarea
          className={styles.studyTextarea}
          rows={8}
          value={source}
          disabled={running}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setSource(e.target.value);
            reset();
          }}
        />
      </label>
      <p className={styles.mutedText}>
        端末内だけで解析し、コードは保存も送信もしません。対応は Python の
        BFS・DFS・二分探索・累積和・Union-Find・ダイクストラ法です。
      </p>
      <div className={styles.studyActions}>
        <button
          className={styles.primaryButton}
          disabled={running || !source.trim()}
          onClick={analyze}
        >
          {running ? '解析中' : '解析する'}
        </button>
        <button className={styles.secondaryButton} onClick={onClose}>
          閉じる
        </button>
      </div>
      <p role="status">{message}</p>
      {result && (
        <fieldset className={styles.methodChoices}>
          <legend>実際に使った解法を選んでください</legend>
          {result.algorithms.map((a) => (
            <label key={a.id}>
              <input
                type="checkbox"
                checked={selected.includes(a.id)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id),
                  )
                }
              />{' '}
              {algorithmLabel(a.id)}（{a.level === 'high' ? '可能性が高い' : '可能性あり'}）
            </label>
          ))}
          <p className={styles.mutedText}>
            貼り付けただけで使っていないテンプレートも候補に出ることがあります。
          </p>
          <button
            className={styles.primaryButton}
            disabled={!selected.length}
            onClick={() => onSave(result, selected)}
          >
            選んだ解法を保存
          </button>
        </fieldset>
      )}
    </div>
  );
}

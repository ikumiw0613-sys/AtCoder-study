import { useEffect, useRef, useState } from 'react';
import { DETECTOR_IDS, type DetectorOutput } from '../domain/codeMethods';
import { algorithmLabel } from '../domain/taxonomy';
import { analyzePythonCode, CodeAnalysisError } from '../services/codeAnalyzer';
import styles from '../App.module.css';

export interface FormattedEvidenceLine {
  key: string;
  line: number;
}

export interface FormattedDetectionItem {
  key: string;
  algorithmId: string;
  label: string;
  confidence: 'high' | 'medium';
  confidenceLabel: string;
  evidence: FormattedEvidenceLine[];
}

const CONFIDENCE_LABELS: Record<'high' | 'medium', string> = {
  high: '高',
  medium: '中',
};

/** 検出器出力を表示用に整形する（純粋関数・保存や検出条件の変更は行わない）。 */
export function formatTemporaryDetections(output: DetectorOutput): FormattedDetectionItem[] {
  return output.detections.map((detection, index) => {
    const mappedId = Object.hasOwn(DETECTOR_IDS, detection.algorithmId)
      ? DETECTOR_IDS[detection.algorithmId]
      : undefined;
    const label = mappedId ? algorithmLabel(mappedId) : detection.algorithmId;
    const evidence = Object.entries(detection.evidence)
      .filter(([, line]) => Number.isFinite(line) && line > 0)
      .map(([key, line]) => ({ key, line: Math.trunc(line) }))
      .sort((a, b) => a.line - b.line || a.key.localeCompare(b.key));
    return {
      key: `${detection.algorithmId}-${index}`,
      algorithmId: detection.algorithmId,
      label,
      confidence: detection.confidence,
      confidenceLabel: CONFIDENCE_LABELS[detection.confidence],
      evidence,
    };
  });
}

/**
 * 静的解析器の動作確認用の一時的な独立コンポーネント。
 * コード本文・解析結果はコンポーネント内のメモリのみに保持し、保存・外部送信・学習データ変更を一切行わない。
 */
export function TemporaryCodeAnalysis() {
  const [source, setSource] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detections, setDetections] = useState<FormattedDetectionItem[] | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function handleAnalyze() {
    controllerRef.current?.abort();
    const current = new AbortController();
    controllerRef.current = current;
    setRunning(true);
    setError(null);
    setDetections(null);

    try {
      const output = await analyzePythonCode(source, current.signal);
      if (current.signal.aborted || controllerRef.current !== current) return;
      setDetections(formatTemporaryDetections(output));
    } catch (err) {
      if (current.signal.aborted || controllerRef.current !== current) return;
      setError(err instanceof CodeAnalysisError ? err.message : '解析に失敗しました。');
    } finally {
      if (controllerRef.current === current) {
        controllerRef.current = null;
        if (!current.signal.aborted) setRunning(false);
      }
    }
  }

  function handleClear() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setRunning(false);
    setSource('');
    setError(null);
    setDetections(null);
  }

  const canClear = running || source.length > 0 || error !== null || detections !== null;

  return (
    <div className={styles.stack}>
      <section className={styles.panel} aria-label="一時的なコード解析">
        <div className={styles.tempCodeHeader}>
          <h2 className={styles.panelTitle}>Python コードを入力</h2>
          <span className={styles.catalogBadge}>一時的な動作確認用・保存なし</span>
        </div>

        <label className={styles.studyField}>
          <span>Python コード</span>
          <textarea
            className={`${styles.studyTextarea} ${styles.tempCodeTextarea}`}
            rows={12}
            value={source}
            disabled={running}
            spellCheck={false}
            autoComplete="off"
            placeholder="Python コードをここに貼り付けて「解析する」を押してください"
            onChange={(e) => {
              setSource(e.target.value);
              if (error !== null) setError(null);
            }}
          />
        </label>

        <p className={styles.mutedText}>
          端末内の Web
          Worker（既存の静的解析器）のみで解析します。コードの実行・保存・外部送信は行わず、学習履歴やステータスにも影響しません。
        </p>

        <div className={styles.studyActions}>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={running || !source.trim()}
            onClick={handleAnalyze}
          >
            {running ? '解析中...' : '解析する'}
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={!canClear}
            onClick={handleClear}
          >
            クリア
          </button>
        </div>

        {error && (
          <div className={styles.errorBanner} role="alert" style={{ marginTop: '12px' }}>
            {error}
          </div>
        )}
      </section>

      {detections !== null && (
        <section className={styles.panel} aria-label="解析結果" aria-live="polite">
          <div className={styles.tempCodeHeader}>
            <h2 className={styles.panelTitle}>検出されたアルゴリズム</h2>
            <span className={styles.mutedText}>{detections.length}件</span>
          </div>

          {detections.length === 0 ? (
            <p className={styles.mutedText}>
              対応しているアルゴリズムは検出されませんでした（未対応の手法や記述形式の場合もあります）。
            </p>
          ) : (
            <ul className={styles.tempCodeResultList}>
              {detections.map((item) => (
                <li key={item.key} className={styles.tempCodeResultItem}>
                  <div className={styles.tempCodeResultHead}>
                    <div className={styles.tempCodeAlgoTitle}>
                      <strong>{item.label}</strong>
                      <span className={styles.mono}>{item.algorithmId}</span>
                    </div>
                    <span className={styles.tempCodeConfidence} data-confidence={item.confidence}>
                      確信度: {item.confidenceLabel}
                    </span>
                  </div>

                  {item.evidence.length > 0 ? (
                    <div className={styles.tempCodeEvidenceRow}>
                      <span className={styles.tempCodeEvidenceLabel}>検出根拠（行番号）</span>
                      <div className={styles.tempCodeEvidenceTags}>
                        {item.evidence.map((ev) => (
                          <span
                            key={`${item.key}-${ev.key}-${ev.line}`}
                            className={styles.tempCodeEvidenceTag}
                          >
                            <span className={styles.mono}>{ev.key}</span>
                            <strong>{ev.line}行目</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className={styles.mutedText} style={{ margin: 0 }}>
                      行番号の根拠情報はありません。
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

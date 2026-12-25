import type { ReactNode } from 'react';
import { getRecord, type Mode, type StudyData } from '../../domain/study';
import { mergeImports, parseImports } from '../../services/studyStorage';
import type { CatalogProblem } from '../../types';
import type { ProblemListState } from './useProblemListState';
import styles from '../../App.module.css';

export function ProblemsPage({
  problems,
  data,
  numberOnly,
  state,
  renderCard,
  onChange,
}: {
  problems: readonly CatalogProblem[];
  data: StudyData;
  numberOnly: boolean;
  state: ProblemListState;
  renderCard: (problem: CatalogProblem, mode?: Mode) => ReactNode;
  onChange: (next: StudyData) => void;
}) {
  const {
    query,
    setQuery,
    onlySaved,
    setOnlySaved,
    pageNum,
    setPageNum,
    importText,
    setImportText,
    importNotice,
    setImportNotice,
  } = state;
  return (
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
        const list = problems.filter(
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
              {list.slice(n * 12, n * 12 + 12).map((p) => renderCard(p))}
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
              onChange({ ...data, imports: imported });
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
  );
}

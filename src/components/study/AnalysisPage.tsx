import { useMemo } from 'react';
import {
  chooseProblem,
  summarize,
  type Mode,
  type StudyData,
  type StudySummary,
} from '../../domain/study';
import { FACTORIES, mapCatalogTags } from '../../domain/taxonomy';
import type { CatalogProblem, ContestInfo, UserCacheData } from '../../types';
import { AbilityEvaluationPanel } from '../AbilityEvaluationPanel';
import type { PageId } from '../Sidebar';
import { date, rate } from './format';
import styles from '../../App.module.css';

export function AnalysisPage({
  catalogProblems,
  problems,
  contests,
  userCache,
  data,
  summaries,
  legacyAc,
  rating,
  difficultyBand,
  onDifficultyBand,
  onOpen,
  onPage,
}: {
  catalogProblems: CatalogProblem[];
  problems: readonly CatalogProblem[];
  contests: ContestInfo[];
  userCache: UserCacheData | null;
  data: StudyData;
  summaries: StudySummary;
  legacyAc: ReadonlySet<string>;
  rating: number | null;
  difficultyBand: string;
  onDifficultyBand: (band: string) => void;
  onOpen: (problem: CatalogProblem, mode: Mode, label: string) => void;
  onPage: (p: PageId) => void;
}) {
  const analysisPool = useMemo(
    () =>
      problems.filter((p) => {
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
    [problems, difficultyBand],
  );
  const rawUnmapped = useMemo(
    () =>
      Array.from(
        new Set([
          ...problems.flatMap((p) => mapCatalogTags(p.tagIds).unmapped),
          ...data.imports.flatMap((p) => mapCatalogTags(p.tagIds).unmapped),
        ]),
      ).sort(),
    [problems, data.imports],
  );
  return (
    <>
      <AbilityEvaluationPanel
        problems={catalogProblems}
        submissions={userCache?.submissions ?? []}
        contests={contests}
        studyData={data}
        currentRating={rating}
        participatedContestIds={
          userCache?.officialRating?.participatedContestIds ?? userCache?.participatedContestIds
        }
        syncComplete={userCache?.isComplete ?? false}
        onNavigate={onPage}
      />
      <section className={styles.panel}>
        <h2 className={styles.panelTitle}>苦手分析の根拠</h2>
        <p>この分析は問題タグに基づきます。学習履歴で記録した解法は、まだ反映していません。</p>
        <p className={styles.noticeBanner}>
          苦手判定の閾値は未合意のため無効です。記録が足りない分野は未計測とし、確認できた問題解決実績のみ表示します。
        </p>
        <label>
          対象難易度{' '}
          <select
            className={styles.selectInput}
            value={difficultyBand}
            onChange={(e) => onDifficultyBand(e.target.value)}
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
                  rating,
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
                      消化率 {rate(observed.completion)}（{observed.solved.size}/{observed.total}）
                      ・ 挑戦 {observed.attempted.size}問 ・ 挑戦済みAC{' '}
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
                          if (pick) onOpen(pick, 'focus', label);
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
  );
}

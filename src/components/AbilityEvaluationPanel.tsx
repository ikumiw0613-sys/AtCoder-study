import { useEffect, useMemo, useState } from 'react';
import type {
  CachedSubmission,
  CatalogProblem,
  ClassificationStatus,
  ContestInfo,
} from '../types';
import type { StudyData } from '../domain/study';
import type { PageId } from './Sidebar';
import { getRatingTier } from '../domain/difficulty';
import {
  evaluateAbilities as evaluateAbilitiesV1,
  resolveDefaultTargetRating,
  TARGET_RATING_VALUES,
  type AbilityAxisId,
  type EvaluationStatus,
  type TagInclusionMode,
  type TargetRatingValue,
} from '../domain/abilities/evaluate';
import {
  compareAbilitiesToTarget,
  evaluateInternalAbilities,
} from '../domain/abilities/v2/evaluate';
import { AbilityRadarChart } from './AbilityRadarChart';
import {
  AXIS_UI_META,
  resolveAbilityRank,
  selectFocusPoint,
  UI_CONFIDENCE_JA,
} from './abilityUiConfig';
import styles from '../App.module.css';

interface AbilityEvaluationPanelProps {
  problems: readonly CatalogProblem[];
  submissions: readonly CachedSubmission[];
  contests: readonly ContestInfo[];
  studyData: StudyData;
  currentRating: number | null;
  participatedContestIds?: readonly string[] | null;
  syncComplete: boolean;
  onNavigate?: (page: PageId) => void;
}

const TARGET_COLOR_LABELS: Record<TargetRatingValue, string> = {
  400: '茶色',
  800: '緑色',
  1200: '水色',
  1600: '青色',
  2000: '黄色',
  2400: '橙色',
  2800: '赤色',
};

const DEV_STATUS_LABELS: Record<EvaluationStatus, string> = {
  measured: '実績確認',
  estimated: '間接推定',
  insufficient: '未計測（データ不足）',
  unexperienced: '未計測（未経験）',
};

const CLASSIFICATION_LABELS: Record<ClassificationStatus, string> = {
  editorial_verified: '公式解説・確認済み',
  editorial_auto: '公式解説・自動推定',
  statement_inferred: '問題文・独立推定',
  statement_provisional: '問題文・暫定',
  third_party_provisional: '第三者・暫定',
  third_party_excluded: '第三者・公開除外',
};

export function AbilityEvaluationPanel({
  problems,
  submissions,
  contests,
  studyData,
  currentRating,
  participatedContestIds,
  syncComplete,
  onNavigate,
}: AbilityEvaluationPanelProps) {
  const defaultTarget = resolveDefaultTargetRating(currentRating);
  const [targetOverride, setTargetOverride] = useState<TargetRatingValue | null>(null);
  const [tagMode, setTagMode] = useState<TagInclusionMode>('weighted_by_confidence');
  const [detailAxis, setDetailAxis] = useState<AbilityAxisId | null>(null);
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // Capture a stable evaluation timestamp so target switching never changes internal ratings
  const [evalNowEpoch] = useState(() => Math.floor(Date.now() / 1000));

  const activeTarget = targetOverride ?? defaultTarget;

  // Stage 1 + Stage 2: Target-independent internal ratings (v2 engine untouched)
  const internalEval = useMemo(
    () =>
      evaluateInternalAbilities({
        problems,
        submissions,
        contests,
        studyData,
        participatedContestIds,
        tagMode,
        syncComplete,
        nowEpochSecond: evalNowEpoch,
      }),
    [
      problems,
      submissions,
      contests,
      studyData,
      participatedContestIds,
      tagMode,
      syncComplete,
      evalNowEpoch,
    ],
  );

  // Stage 3: Pure target comparison (re-runs cheaply on target change)
  const comparison = useMemo(
    () => compareAbilitiesToTarget(internalEval, activeTarget),
    [internalEval, activeTarget],
  );

  // Legacy v1 computed ONLY when developer verification modal is open
  const v1ComparisonResult = useMemo(() => {
    if (!devModalOpen) return null;
    return evaluateAbilitiesV1({
      problems,
      submissions,
      contests,
      studyData,
      currentRating,
      targetRating: activeTarget,
      tagMode,
      syncComplete,
    });
  }, [
    devModalOpen,
    problems,
    submissions,
    contests,
    studyData,
    currentRating,
    activeTarget,
    tagMode,
    syncComplete,
  ]);

  // Escape key closes open modal
  useEffect(() => {
    if (!detailAxis && !devModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDetailAxis(null);
        setDevModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailAxis, devModalOpen]);

  const currentTier = getRatingTier(currentRating);
  const focusPoint = useMemo(
    () => selectFocusPoint(internalEval, comparison),
    [internalEval, comparison],
  );

  const activeDetailAbility = detailAxis ? internalEval.abilities[detailAxis] : null;
  const activeDetailComp = detailAxis ? comparison.comparisons[detailAxis] : null;
  const activeDetailRank = activeDetailComp
    ? resolveAbilityRank(activeDetailComp.achievement)
    : null;
  const activeDetailMeta = detailAxis ? AXIS_UI_META[detailAxis] : null;

  return (
    <section className={styles.statusPanel} aria-label="ステータス">
      {/* Compact Header: Title + Current Rating + Target Rating */}
      <div className={styles.statusTopBar}>
        <div className={styles.statusTitleGroup}>
          <h2 className={styles.statusHeading}>ステータス</h2>
          <button
            type="button"
            className={styles.statusHelpBtn}
            aria-expanded={helpOpen}
            aria-label="能力値についての補足"
            title="提出履歴をもとにした推定値です"
            onClick={() => setHelpOpen((prev) => !prev)}
          >
            ?
          </button>
        </div>

        <div className={styles.statusRatingControls}>
          <div className={styles.statusMetricItem}>
            <span className={styles.statusMetricLabel}>現在のレート</span>
            <div className={styles.statusCurrentRating}>
              <span className={styles.tierBadge} data-tier={currentTier.id}>
                {currentTier.labelJa}
              </span>
              <strong
                className={styles.statusCurrentNum}
                data-tier={currentTier.id}
              >
                {currentRating !== null ? currentRating : '未設定'}
              </strong>
            </div>
          </div>

          <label className={styles.statusMetricItem}>
            <span className={styles.statusMetricLabel}>目標レート</span>
            <select
              aria-label="目標レート"
              className={styles.statusTargetSelect}
              value={activeTarget}
              onChange={(e) =>
                setTargetOverride(Number(e.target.value) as TargetRatingValue)
              }
            >
              {TARGET_RATING_VALUES.map((val) => (
                <option key={val} value={val}>
                  {val}（{TARGET_COLOR_LABELS[val]}）
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {helpOpen && (
        <p className={styles.statusHelpNote} role="status">
          各能力値は提出履歴と学習記録をもとに算出した推定値であり、AtCoder公式レートとは別の独自指標です。目標レートを変更しても能力値自体は変わりません。
        </p>
      )}

      {/* Main 2-column Hero: Radar (Left) + Compact 5-row Ability List (Right) */}
      <div className={styles.statusHeroGrid}>
        <AbilityRadarChart
          abilities={internalEval.abilityList}
          targetRating={activeTarget}
          selectedAxis={detailAxis}
          onSelectAxis={(axis) => setDetailAxis(axis)}
        />

        <div className={styles.statusListCol}>
          <div className={styles.statusRows} role="list" aria-label="5つの能力一覧">
            {internalEval.abilityList.map((item) => {
              const comp = comparison.comparisons[item.axis];
              const rank = resolveAbilityRank(comp.achievement);
              const barPercent =
                item.rating !== null && activeTarget > 0
                  ? Math.min(100, Math.max(0, (item.rating / activeTarget) * 100))
                  : 0;
              const isOverTarget =
                item.rating !== null && activeTarget > 0 && item.rating >= activeTarget;

              return (
                <button
                  key={item.axis}
                  type="button"
                  role="listitem"
                  className={styles.statusRowBtn}
                  onClick={() => setDetailAxis(item.axis)}
                  aria-label={`${item.labelJa} ${item.rating !== null ? item.rating : '未計測'}${rank ? ` ランク${rank}` : ''} の詳細を見る`}
                >
                  <div className={styles.statusRowMain}>
                    <span className={styles.statusRowName}>{item.labelJa}</span>
                    <div className={styles.statusRowMetrics}>
                      <span
                        className={
                          item.rating !== null
                            ? styles.statusRowValue
                            : styles.statusRowUnmeasured
                        }
                      >
                        {item.rating !== null ? item.rating : '未計測'}
                      </span>
                      {rank ? (
                        <span className={styles.rankBadge} data-rank={rank}>
                          {rank}
                        </span>
                      ) : (
                        <span
                          className={styles.rankPlaceholder}
                          aria-hidden="true"
                        >
                          —
                        </span>
                      )}
                      <span className={styles.statusRowChevron} aria-hidden="true">
                        ›
                      </span>
                    </div>
                  </div>
                  <div className={styles.statusBarTrack} aria-hidden="true">
                    {item.rating !== null && (
                      <div
                        className={styles.statusBarFill}
                        data-over-target={isOverTarget ? 'true' : 'false'}
                        style={{ width: `${barPercent.toFixed(1)}%` }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Enhancement Point (Max 1 item) */}
      <div className={styles.focusPointBar}>
        <div className={styles.focusPointContent}>
          <span className={styles.focusPointEyebrow}>強化ポイント</span>
          <strong className={styles.focusPointTitle}>
            「{focusPoint.title}」
          </strong>
          <p className={styles.focusPointBody}>{focusPoint.body}</p>
        </div>
        {onNavigate && (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => onNavigate(focusPoint.actionPage)}
          >
            {focusPoint.actionLabel}
          </button>
        )}
      </div>

      {/* Minimal Footer: estimation note + detail link + discreet developer verification trigger */}
      <div className={styles.statusFooter}>
        <span className={styles.statusEstimateNote}>
          ※ 提出履歴をもとにした推定値です
        </span>
        <div className={styles.statusFooterLinks}>
          <button
            type="button"
            className={styles.textButton}
            onClick={() =>
              setDetailAxis(focusPoint.axis ?? internalEval.abilityList[0]!.axis)
            }
          >
            評価の詳細を見る
          </button>
          <button
            type="button"
            className={styles.statusDevTrigger}
            onClick={() => setDevModalOpen(true)}
          >
            検証情報
          </button>
        </div>
      </div>

      {/* Ability Detail Modal */}
      {activeDetailAbility && activeDetailComp && activeDetailMeta && (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailAxis(null);
          }}
        >
          <div
            className={styles.modalDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ability-detail-title"
          >
            <div className={styles.modalHeader}>
              <h3 id="ability-detail-title" className={styles.modalTitle}>
                {activeDetailAbility.labelJa}の詳細
              </h3>
              <button
                type="button"
                className={styles.modalCloseBtn}
                aria-label="閉じる"
                onClick={() => setDetailAxis(null)}
              >
                ✕
              </button>
            </div>

            {/* Quick axis tabs inside modal */}
            <div className={styles.modalAxisTabs} role="tablist" aria-label="能力の切り替え">
              {internalEval.abilityList.map((a) => (
                <button
                  key={a.axis}
                  type="button"
                  role="tab"
                  aria-selected={a.axis === detailAxis}
                  className={`${styles.modalAxisTab} ${
                    a.axis === detailAxis ? styles.modalAxisTabActive : ''
                  }`}
                  onClick={() => setDetailAxis(a.axis)}
                >
                  {a.labelJa}
                </button>
              ))}
            </div>

            <div className={styles.modalBody}>
              <p className={styles.modalMeaning}>{activeDetailMeta.meaning}</p>

              <div className={styles.modalStatsStrip}>
                <div className={styles.modalStatCell}>
                  <span className={styles.modalStatLabel}>能力値</span>
                  <div className={styles.modalStatValRow}>
                    <strong className={styles.modalStatNum}>
                      {activeDetailAbility.rating !== null
                        ? activeDetailAbility.rating
                        : '未計測'}
                    </strong>
                    {activeDetailRank && (
                      <span className={styles.rankBadge} data-rank={activeDetailRank}>
                        {activeDetailRank}
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.modalStatCell}>
                  <span className={styles.modalStatLabel}>評価対象問題数</span>
                  <strong className={styles.modalStatNum}>
                    {activeDetailAbility.sampleSize}問
                  </strong>
                </div>
                <div className={styles.modalStatCell}>
                  <span className={styles.modalStatLabel}>評価の信頼度</span>
                  <strong className={styles.modalStatNum}>
                    {UI_CONFIDENCE_JA[activeDetailAbility.confidence]}
                  </strong>
                </div>
              </div>

              <div className={styles.modalSection}>
                <h4 className={styles.modalSectionTitle}>評価根拠</h4>
                <ul className={styles.evidenceList}>
                  {activeDetailAbility.evidence.map((ev) => (
                    <li key={ev.id} className={styles.evidenceItem}>
                      <div className={styles.evidenceHead}>
                        <strong>{ev.label}</strong>
                        <span className={styles.evidenceVal}>{ev.value}</span>
                      </div>
                      <div className={styles.mutedText}>{ev.detail}</div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={styles.modalSection}>
                <h4 className={styles.modalSectionTitle}>改善するための学習方法</h4>
                <ul className={styles.bulletList}>
                  {activeDetailMeta.studyTips.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>

              <details className={styles.detailsBox}>
                <summary>計算式と技術的な制約</summary>
                <p className={styles.mutedText} style={{ marginTop: '8px' }}>
                  {activeDetailMeta.formulaSummary}
                </p>
                <p className={styles.mutedText}>
                  有効サンプル数: {activeDetailAbility.effectiveSampleSize} ／ 全履歴:{' '}
                  {activeDetailAbility.totalHistoryCount}件 ／ 目標レート {activeTarget} 比較
                  {activeDetailComp.gap !== null
                    ? `（差 ${activeDetailComp.gap >= 0 ? '+' : ''}${activeDetailComp.gap}）`
                    : '（未計測）'}
                </p>
                <ul className={styles.bulletList}>
                  {activeDetailAbility.limitations.map((lim, idx) => (
                    <li key={idx}>{lim}</li>
                  ))}
                </ul>
              </details>
            </div>
          </div>
        </div>
      )}

      {/* Developer / Verification Modal (hidden from initial screen, preserves all diagnostics & v1 comparison) */}
      {devModalOpen && (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDevModalOpen(false);
          }}
        >
          <div
            className={`${styles.modalDialog} ${styles.modalDialogWide}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dev-diag-title"
          >
            <div className={styles.modalHeader}>
              <h3 id="dev-diag-title" className={styles.modalTitle}>
                開発・検証情報
              </h3>
              <button
                type="button"
                className={styles.modalCloseBtn}
                aria-label="閉じる"
                onClick={() => setDevModalOpen(false)}
              >
                ✕
              </button>
            </div>

            <div className={styles.modalBody}>
              <p className={styles.mutedText}>
                エンジン: {internalEval.engineVersion} ／ 設定: {internalEval.configVersion}
              </p>

              <label className={styles.abilityControlItem} style={{ maxWidth: '380px' }}>
                <span className={styles.fieldLabel}>タグ分類の扱い（比較検証用）</span>
                <select
                  aria-label="タグ分類の扱い"
                  className={styles.selectInput}
                  value={tagMode}
                  onChange={(e) => setTagMode(e.target.value as TagInclusionMode)}
                >
                  <option value="weighted_by_confidence">
                    信頼度重み付き（確認済み1.0 / 推定0.7 / 暫定0.4）
                  </option>
                  <option value="verified_only">
                    確認済みタグのみ（editorial_verified のみ）
                  </option>
                </select>
              </label>

              <div className={styles.diagGrid}>
                <div>
                  <strong>カタログと評価対象</strong>
                  <ul className={styles.bulletList}>
                    <li>
                      全問題数: {internalEval.diagnostics.totalCatalogProblems.toLocaleString()} 問
                    </li>
                    <li>
                      分析対象問題数（現在モード・難易度あり）:{' '}
                      {internalEval.diagnostics.eligibleCatalogProblems.toLocaleString()} 問
                    </li>
                    <li>
                      独立複数技法カタログ問題数:{' '}
                      {internalEval.diagnostics.confirmedIndependentMultiTechCatalogCount} 問
                    </li>
                    <li>
                      利用者のユニークAC問題数: {internalEval.diagnostics.userUniqueAcCount} 問
                    </li>
                    <li>
                      タグ・難易度評価に使用できたAC問題数:{' '}
                      {internalEval.diagnostics.evaluatedTaggedAcCount} 問
                    </li>
                    <li>
                      公開履歴同期状態:{' '}
                      {internalEval.diagnostics.syncComplete ? '完全同期' : '不完全／未同期'}
                    </li>
                  </ul>
                </div>

                <div>
                  <strong>分類状態別件数</strong>
                  <ul className={styles.bulletList}>
                    {(Object.keys(CLASSIFICATION_LABELS) as ClassificationStatus[]).map(
                      (statusKey) => (
                        <li key={statusKey}>
                          {CLASSIFICATION_LABELS[statusKey]}:{' '}
                          {(
                            internalEval.diagnostics.classificationCounts[statusKey] ?? 0
                          ).toLocaleString()}{' '}
                          問
                        </li>
                      ),
                    )}
                  </ul>
                </div>

                <div>
                  <strong>評価対象外となった理由</strong>
                  {internalEval.diagnostics.excludedReasons.length === 0 ? (
                    <p className={styles.mutedText}>対象外AC問題はありません。</p>
                  ) : (
                    <ul className={styles.bulletList}>
                      {internalEval.diagnostics.excludedReasons.map((ex) => (
                        <li key={ex.reason}>
                          {ex.reason}: {ex.count} 問
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {v1ComparisonResult && (
                <div className={styles.subSection}>
                  <strong>v2 と v1（旧方式）の比較（目標 {activeTarget}）</strong>
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>能力</th>
                          <th>v2 内部レート</th>
                          <th>v2 比較値 (/{activeTarget})</th>
                          <th>v2 寄与 / 有効サンプル</th>
                          <th>v1 旧スコア</th>
                          <th>v1 状態 / 件数</th>
                        </tr>
                      </thead>
                      <tbody>
                        {internalEval.abilityList.map((a) => {
                          const comp = comparison.comparisons[a.axis];
                          const v1 = v1ComparisonResult.abilities[a.axis];
                          return (
                            <tr key={a.axis}>
                              <td>
                                <strong>{a.labelJa}</strong>
                              </td>
                              <td className={styles.num}>
                                {a.rating !== null ? a.rating : '未計測'}
                              </td>
                              <td className={styles.num}>
                                {comp.achievement !== null ? comp.achievement : '未計測'}
                              </td>
                              <td className={styles.num}>
                                {a.sampleSize} / {a.effectiveSampleSize}
                              </td>
                              <td className={styles.num}>
                                {v1.score !== null ? `${v1.score}点` : '未計測'}
                              </td>
                              <td>
                                {DEV_STATUS_LABELS[v1.status]} / {v1.sampleSize}件
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className={styles.subSection}>
                <strong>v2 各能力の計算前指標 (JSON)</strong>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>能力</th>
                        <th>内部レート</th>
                        <th>状態 / 信頼度</th>
                        <th>計算前指標</th>
                      </tr>
                    </thead>
                    <tbody>
                      {internalEval.abilityList.map((a) => (
                        <tr key={a.axis}>
                          <td>
                            <strong>{a.labelJa}</strong>
                          </td>
                          <td className={styles.num}>
                            {a.rating !== null ? a.rating : '未計測'}
                          </td>
                          <td>
                            {DEV_STATUS_LABELS[a.status]} / 信頼度:{' '}
                            {UI_CONFIDENCE_JA[a.confidence]}
                          </td>
                          <td className={styles.mono}>{JSON.stringify(a.rawMetrics)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

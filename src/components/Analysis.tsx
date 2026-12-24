import { useState } from 'react';
import {
  MIN_SAMPLE_SIZE,
  type PerformanceBucket,
  type PersonalAnalysisResult,
} from '../domain/analyze';
import type { ComparisonResult, ReliabilityLevel } from '../domain/compare';
import styles from '../App.module.css';

interface AnalysisProps {
  analysis: PersonalAnalysisResult;
  comparison: ComparisonResult;
}

const RELIABILITY_LABELS: Record<ReliabilityLevel, string> = {
  high: '信頼性: 高',
  medium: '信頼性: 中',
  low: '信頼性: 低（参考）',
};

function formatGap(gap: number | null): string {
  if (gap === null) return '—';
  const pts = Math.round(gap * 100);
  return `${pts > 0 ? '+' : ''}${pts} pt`;
}

function formatRate(rate: number | null): string {
  if (rate === null) return '—';
  return `${Math.round(rate * 100)}%`;
}

function BucketTable({
  rows,
  firstColumnLabel,
}: {
  rows: PerformanceBucket[];
  firstColumnLabel: string;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{firstColumnLabel}</th>
            <th>挑戦数</th>
            <th>解決率 (解決/挑戦)</th>
            <th>本番AC率 (本番AC/本番挑戦)</th>
            <th>後日AC / 練習AC / 未AC</th>
            <th>初AC前平均非AC</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <strong>{row.labelJa}</strong>
                {row.sampleStatus === 'insufficient' && (
                  <span className={styles.insufficientTag}>サンプル不足</span>
                )}
              </td>
              <td className={styles.num}>
                {row.attemptedCount}
                <span className={styles.mutedText}> / {row.catalogCount}</span>
              </td>
              <td className={styles.num}>
                <strong>{formatRate(row.solveRate)}</strong>
                <span className={styles.mutedText}>
                  {' '}
                  ({row.solvedCount}/{row.attemptedCount})
                </span>
              </td>
              <td className={styles.num}>
                {formatRate(row.contestSolveRate)}
                <span className={styles.mutedText}>
                  {' '}
                  ({row.contestAcCount}/{row.contestAttemptedCount})
                </span>
              </td>
              <td className={styles.num}>
                {row.upsolveAcCount} / {row.practiceAcCount} / {row.unsolvedCount}
              </td>
              <td className={styles.num}>
                {row.avgNonAcBeforeAc !== null ? `${row.avgNonAcBeforeAc.toFixed(1)}回` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Analysis({ analysis, comparison }: AnalysisProps) {
  const [useScopedCategories, setUseScopedCategories] = useState(true);
  const [showTagBreakdown, setShowTagBreakdown] = useState(false);

  const categoryRows =
    useScopedCategories && analysis.comparableScope
      ? analysis.byCategoryScoped
      : analysis.byCategoryAll;

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle}>
              目標レート帯との比較・強化優先分野
            </h2>
            <p className={styles.mutedText}>
              モード:{' '}
              <strong>
                {comparison.mode === 'benchmark_comparison'
                  ? `目標レート帯比較（${comparison.targetLabel}）`
                  : `本人成績フォールバック（${comparison.scopeLabel}基準）`}
              </strong>
            </p>
          </div>
          {comparison.cohort && (
            <span className={styles.catalogBadge}>
              比較対象: {comparison.cohort.sampleUsers}人 / {comparison.cohort.totalUserProblemPairs}ペア（概念実証規模）
            </span>
          )}
        </div>

        {comparison.mode === 'personal_fallback' && comparison.unavailableReason && (
          <div className={styles.noticeBanner} role="status">
            <strong>比較統計未ロード（フォールバック動作中）：</strong>
            {comparison.unavailableReason}
          </div>
        )}

        {!comparison.hasSufficientData ? (
          <p className={styles.bodyText}>
            データ不足のため優先ランキングを生成していません（{comparison.scopeLabel} で各分野{' '}
            {MIN_SAMPLE_SIZE} 問以上の挑戦が必要です）。
          </p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>優先順位 / 分野</th>
                  <th>本人解決率</th>
                  <th>
                    {comparison.mode === 'benchmark_comparison'
                      ? '目標群解決率'
                      : '同難易度帯平均'}
                  </th>
                  <th>差</th>
                  <th>挑戦数 / 未AC</th>
                  <th>根拠・信頼性</th>
                </tr>
              </thead>
              <tbody>
                {comparison.priorityCategories.map((item, idx) => (
                  <tr key={item.categoryId}>
                    <td>
                      <strong>
                        {idx + 1}. {item.labelJa}
                      </strong>
                    </td>
                    <td className={styles.num}>
                      {formatRate(
                        comparison.mode === 'benchmark_comparison' &&
                          item.userContestSolveRate !== null
                          ? item.userContestSolveRate
                          : item.userSolveRate,
                      )}
                    </td>
                    <td className={styles.num}>{formatRate(item.baselineRate)}</td>
                    <td className={styles.num}>
                      <strong>{formatGap(item.rateGap)}</strong>
                    </td>
                    <td className={styles.num}>
                      {item.userAttemptedCount}問 / 未AC {item.userUnsolvedCount}
                    </td>
                    <td>
                      <div>{item.reason}</div>
                      <span className={styles.insufficientTag}>
                        {RELIABILITY_LABELS[item.reliability]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {comparison.insufficientCategories.length > 0 && (
          <details className={styles.detailsBox}>
            <summary>
              データ不足のためランキング対象外の分野（{comparison.insufficientCategories.length} 分野）
            </summary>
            <ul className={styles.bulletList}>
              {comparison.insufficientCategories.map((item) => (
                <li key={item.categoryId}>
                  <strong>{item.labelJa}</strong>：{item.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>全体の解答実績（ABC 問題カタログ基準）</h2>
        <div className={styles.kpiRow}>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>挑戦問題数</span>
            <strong className={styles.kpiValue}>{analysis.overall.attemptedCount} 問</strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>解決問題数</span>
            <strong className={styles.kpiValue}>{analysis.overall.solvedCount} 問</strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>本番AC</span>
            <strong className={styles.kpiValue}>{analysis.overall.contestAcCount} 問</strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>本番未AC→後日AC</span>
            <strong className={styles.kpiValue}>{analysis.overall.upsolveAcCount} 問</strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>練習AC</span>
            <strong className={styles.kpiValue}>{analysis.overall.practiceAcCount} 問</strong>
          </div>
          <div className={styles.kpiItem}>
            <span className={styles.kpiLabel}>未AC（提出あり）</span>
            <strong className={styles.kpiValue}>{analysis.overall.unsolvedCount} 問</strong>
          </div>
        </div>
        <p className={styles.metaLine}>
          確認できた参加大会（本番提出あり）: {analysis.overall.participatedContestCount} 大会 ／
          カタログ一致提出: {analysis.matchedSubmissions.toLocaleString()} 件（ABC外等: {analysis.unmatchedSubmissions.toLocaleString()} 件）
        </p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>難易度帯別の成績</h2>
        <p className={styles.mutedText}>
          分母＝その難易度帯で1回以上提出した問題数、分子＝ACした問題数（未提出は分母に含みません）。
          難易度未設定の {analysis.missingDifficultyCount} 問は除外しています。
        </p>
        <BucketTable rows={analysis.byDifficultyBand} firstColumnLabel="Difficulty 帯" />
      </section>

      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle}>分野別の問題解決実績</h2>
            <p className={styles.mutedText}>
              {useScopedCategories && analysis.comparableScope
                ? `現在地付近（${analysis.comparableScope.label}）に難易度を揃えて集計しています。`
                : '全難易度の問題を対象に集計しています。'}
              挑戦数が {MIN_SAMPLE_SIZE} 問未満の分野は「サンプル不足」とし、苦手とは断定しません。
            </p>
          </div>
          {analysis.comparableScope && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setUseScopedCategories((v) => !v)}
            >
              {useScopedCategories ? '全難易度で表示' : `${analysis.comparableScope.label} に揃える`}
            </button>
          )}
        </div>

        <BucketTable rows={categoryRows} firstColumnLabel="大分類" />

        <details className={styles.detailsBox}>
          <summary>集計ルールと注意点（第3階層・分析根拠）</summary>
          <ul className={styles.bulletList}>
            <li>
              <strong>分野別の問題解決実績</strong>として集計しています。問題に複数解法が存在するため、
              特定のタグ付き問題を AC していても、そのアルゴリズムを使用した・理解しているとは断定しません。
            </li>
            <li>
              <strong>複数タグ・複数大分類の扱い</strong>：1 問に複数の大分類が付与されている場合、
              該当する各分野に 1 問ずつ計上します。
            </li>
            <li>
              <strong>未提出の扱い</strong>：未提出の問題は無条件に未 AC とみなさず、解決率の分母に含めていません。
            </li>
            <li>
              <strong>第三者データの除外</strong>：再配布ライセンス未明示の {analysis.excludedThirdPartyCount} 問は
              分類タグを持たないため分野別集計から除外されています（難易度別集計には含まれます）。
            </li>
          </ul>
        </details>

        {analysis.byTagScoped.length > 0 && (
          <div className={styles.subSection}>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => setShowTagBreakdown((v) => !v)}
            >
              {showTagBreakdown
                ? '詳細タグ別一覧を閉じる'
                : `詳細タグ別の実績を見る（${analysis.byTagScoped.length} タグ）`}
            </button>
            {showTagBreakdown && (
              <div className={styles.subTableGap}>
                <BucketTable
                  rows={analysis.byTagScoped.slice(0, 30)}
                  firstColumnLabel="アルゴリズムタグ（上位30）"
                />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

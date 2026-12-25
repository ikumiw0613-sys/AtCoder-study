import type { AbilityAxisId, ConfidenceLevel } from '../domain/abilities/types';
import type {
  AbilityComparisonResult,
  InternalAbilityEvaluationResult,
} from '../domain/abilities/v2/types';
import type { PageId } from './Sidebar';

export type AbilityRank = 'S' | 'A' | 'B' | 'C' | 'D' | 'E';

/**
 * UI-only provisional rank thresholds based on comparison achievement against target rating.
 * Kept strictly outside the v2 evaluation engine so rating logic remains unaffected.
 */
export const UI_RANK_THRESHOLDS: ReadonlyArray<{
  rank: AbilityRank;
  minAchievement: number;
}> = [
  { rank: 'S', minAchievement: 100 },
  { rank: 'A', minAchievement: 85 },
  { rank: 'B', minAchievement: 70 },
  { rank: 'C', minAchievement: 55 },
  { rank: 'D', minAchievement: 40 },
  { rank: 'E', minAchievement: -Infinity },
];

export function resolveAbilityRank(achievement: number | null): AbilityRank | null {
  if (achievement === null || !Number.isFinite(achievement)) return null;
  for (const tier of UI_RANK_THRESHOLDS) {
    if (achievement >= tier.minAchievement) return tier.rank;
  }
  return 'E';
}

export const UI_CONFIDENCE_JA: Record<ConfidenceLevel, string> = {
  high: '高',
  medium: '中',
  low: '低',
  none: '—',
};

export interface AxisUiMeta {
  meaning: string;
  formulaSummary: string;
  studyTips: readonly string[];
  focusTitle: string;
  focusBody: string;
  actionLabel: string;
  actionPage: PageId;
}

export const AXIS_UI_META: Record<AbilityAxisId, AxisUiMeta> = {
  knowledge: {
    meaning: '典型アルゴリズムやデータ構造を知り、幅広い分野の問題へ当てはめる土台の力です。',
    formulaSummary:
      '各分野の安定到達難易度（上位サポート分位点）と分野の広がり係数から算出します（時間減衰: 半減期240日・長期下限0.45）。',
    studyTips: [
      '解いた問題が少ない分野の基礎〜標準難度から順に触れ、レパートリーを広げましょう。',
      '解説を読んだ典型手法は、同難度帯の類題をもう1問解いて定着を確かめましょう。',
    ],
    focusTitle: '知識力を伸ばそう',
    focusBody: 'まだ触れていない分野の標準問題に取り組み、解法の引き出しを広げましょう。',
    actionLabel: '今日の1問を見る',
    actionPage: 'home',
  },
  insight: {
    meaning: '初見の問題文から制約や性質を読み取り、有効な解法方針を自力で思いつく力です。',
    formulaSummary:
      '本番提出と本人記録の初回演習結果に対し、1次元ロジスティック最尤推定で50%自力解決できる難易度を推定します（半減期90日）。',
    studyTips: [
      '解説を見る前に、小さな入力例を手計算して規則性や不変量を探す時間を確保しましょう。',
      '自分の現在レート前後の初見問題に、タイマー付きで取り組む習慣を作りましょう。',
    ],
    focusTitle: '発想力を伸ばそう',
    focusBody: '初見問題で手計算と考察の時間を確保し、自力で方針を立てる練習を増やしましょう。',
    actionLabel: '今日の1問に挑戦',
    actionPage: 'home',
  },
  application: {
    meaning: '既知の典型解法を変形したり、複数の独立した考え方を組み合わせて解く力です。',
    formulaSummary:
      '同一分野内の上位難度到達水準と、標準構成・別解を除いた複数技法問題の解決実績から算出します（半減期120日）。',
    studyTips: [
      '得意分野で1段階上の難易度帯に挑戦し、典型パターンのひねり方を経験しましょう。',
      '解けた後に「どの条件が変わると別手法が必要になるか」を1分だけ振り返りましょう。',
    ],
    focusTitle: '応用力を伸ばそう',
    focusBody: '慣れた分野で少し上の難易度に挑戦し、典型解法の応用パターンを増やしましょう。',
    actionLabel: '今日の1問に挑戦',
    actionPage: 'home',
  },
  implementation: {
    meaning: '考えた解法をバグやコーナーケースの見落としなく、正確にコードへ落とし込む力です。',
    formulaSummary:
      '未ACを含む全挑戦問題の初回AC・WA/RE・TLE/MLE回数から実装品質を定義し、ロジスティック推定で算出します（半減期60日）。',
    studyTips: [
      '提出前に境界ケース（最小値・最大値・空入力・オーバーフロー）を1つ確認しましょう。',
      'WAが出た原因を「方針ミス」と「実装ミス」に分けてメモすると再発が減ります。',
    ],
    focusTitle: '実装精度を伸ばそう',
    focusBody: '誤提出の傾向を振り返り、提出前の境界チェックで初回AC率の改善を目指しましょう。',
    actionLabel: '今日の1問で試す',
    actionPage: 'home',
  },
  reproducibility: {
    meaning: '一度理解した解法を時間を置いた後でも自力で再現し、別の問題に活かせる力です。',
    formulaSummary:
      '復習モードの自力AC結果と、7日以上空けて同タグの別問題を解いた実績から算出します（同一問題の再提出のみでは加点しません）。',
    studyTips: [
      '解説AC・ヒントACだった問題は、数日後にヒントなしで再挑戦して定着を確認しましょう。',
      '復習リストに溜まった問題を1日1問ペースで消化すると、実戦での再現性が上がります。',
    ],
    focusTitle: '再現性を伸ばそう',
    focusBody: '時間を空けた復習で、過去に学んだ解法をヒントなしで再現できるか確かめましょう。',
    actionLabel: '復習リストへ',
    actionPage: 'review',
  },
};

export interface FocusPointView {
  kind: 'axis' | 'cleared' | 'gather';
  axis?: AbilityAxisId;
  title: string;
  body: string;
  actionLabel: string;
  actionPage: PageId;
}

/**
 * Selects at most ONE actionable focus point without ever flagging
 * unmeasured or low-confidence axes as weak.
 */
export function selectFocusPoint(
  internalEval: InternalAbilityEvaluationResult,
  comparison: AbilityComparisonResult,
): FocusPointView {
  // Only consider axes with measured/estimated rating AND at least medium confidence
  const reliable = internalEval.abilityList
    .map((ability) => ({
      ability,
      comp: comparison.comparisons[ability.axis],
    }))
    .filter(
      ({ ability, comp }) =>
        ability.rating !== null &&
        comp.achievement !== null &&
        (ability.confidence === 'high' || ability.confidence === 'medium'),
    );

  if (reliable.length === 0) {
    return {
      kind: 'gather',
      title: 'まずは問題に取り組もう',
      body: '提出や演習の記録が増えると、優先して伸ばすべきポイントが表示されます。',
      actionLabel: '今日の1問へ',
      actionPage: 'home',
    };
  }

  const belowTarget = reliable
    .filter(({ comp }) => (comp.achievement ?? 0) < 100)
    .sort((a, b) => (a.comp.achievement ?? 0) - (b.comp.achievement ?? 0));

  if (belowTarget.length === 0) {
    return {
      kind: 'cleared',
      title: '目標基準を上回っています',
      body: '計測済みの能力はいずれも現在の目標水準以上です。次の目標レートでの挑戦も検討しましょう。',
      actionLabel: '今日の1問へ',
      actionPage: 'home',
    };
  }

  const target = belowTarget[0]!;
  const meta = AXIS_UI_META[target.ability.axis];
  return {
    kind: 'axis',
    axis: target.ability.axis,
    title: meta.focusTitle,
    body: meta.focusBody,
    actionLabel: meta.actionLabel,
    actionPage: meta.actionPage,
  };
}

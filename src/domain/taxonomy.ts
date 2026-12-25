// Stable application taxonomy. This is a catalog, not a source-code detector.
export const FACTORIES = [
  {
    id: 'basic_search',
    label: '基本探索',
    items: [
      ['brute_force', '全探索'],
      ['bit_exhaustive', 'bit全探索'],
      ['permutations', '順列全探索'],
      ['binary_search', '二分探索'],
      ['binary_search_answer', '答えの二分探索'],
    ],
  },
  {
    id: 'basic_techniques',
    label: '基本テクニック',
    items: [
      ['greedy', '貪欲法'],
      ['prefix_sum', '累積和'],
      ['prefix_sum_2d', '二次元累積和'],
      ['imos', 'いもす法'],
      ['sliding_window', 'しゃくとり法'],
    ],
  },
  {
    id: 'data_structures_1',
    label: 'データ構造①',
    items: [
      ['stack', 'スタック'],
      ['queue', 'キュー'],
      ['deque', 'Deque'],
      ['priority_queue', '優先度付きキュー'],
      ['hash_table', 'ハッシュテーブル'],
    ],
  },
  {
    id: 'data_structures_2',
    label: 'データ構造②',
    items: [
      ['union_find', 'Union-Find'],
      ['weighted_union_find', '重み付きUnion-Find'],
      ['segment_tree', 'セグメント木'],
      ['lazy_segment_tree', '遅延セグメント木'],
      ['fenwick_tree', 'Fenwick Tree'],
    ],
  },
  {
    id: 'graph_1',
    label: 'グラフ①',
    items: [
      ['bfs', 'BFS'],
      ['dfs', 'DFS'],
      ['dijkstra', 'ダイクストラ法'],
      ['bellman_ford', 'ベルマンフォード法'],
      ['floyd_warshall', 'ワーシャルフロイド法'],
    ],
  },
  {
    id: 'graph_2',
    label: 'グラフ②',
    items: [
      ['topological_sort', 'トポロジカルソート'],
      ['scc', '強連結成分分解'],
      ['mst', '最小全域木'],
      ['bipartite', '二部グラフ判定'],
      ['zero_one_bfs', '0-1 BFS'],
    ],
  },
  {
    id: 'dp_1',
    label: '動的計画法①',
    items: [
      ['dp_1d', '一次元DP'],
      ['dp_2d', '二次元DP'],
      ['knapsack_dp', 'ナップサックDP'],
      ['interval_dp', '区間DP'],
      ['bit_dp', 'bit DP'],
    ],
  },
  {
    id: 'dp_2',
    label: '動的計画法②',
    items: [
      ['digit_dp', '桁DP'],
      ['tree_dp', '木DP'],
      ['probability_dp', '確率DP'],
      ['memoization', 'メモ化再帰'],
      ['lis', '最長増加部分列'],
    ],
  },
  {
    id: 'math',
    label: '数学',
    items: [
      ['gcd', '最大公約数'],
      ['factorization', '素因数分解'],
      ['sieve', 'エラトステネスの篩'],
      ['combinations', '組合せ計算'],
      ['fast_power', '繰り返し二乗法'],
    ],
  },
  {
    id: 'advanced',
    label: '応用テクニック',
    items: [
      ['compression', '座標圧縮'],
      ['doubling', 'ダブリング'],
      ['two_pointers_other', 'しゃくとり法以外の二ポインタ法'],
      ['rolling_hash', 'ローリングハッシュ'],
      ['z_algorithm', 'Zアルゴリズム'],
    ],
  },
] as const;
export type AlgorithmId = (typeof FACTORIES)[number]['items'][number][0];
export const ALGORITHMS = FACTORIES.flatMap((f) =>
  (f.items as readonly (readonly [AlgorithmId, string])[]).map(([id, label]) => ({
    id,
    label,
    factoryId: f.id,
  })),
);
const ids = new Set<string>(ALGORITHMS.map((x) => x.id));
const labels = new Map<string, AlgorithmId>(ALGORITHMS.map((x) => [x.label, x.id]));
export const algorithmLabel = (id: AlgorithmId) => ALGORITHMS.find((a) => a.id === id)?.label ?? id;
export const isAlgorithmId = (id: unknown): id is AlgorithmId =>
  typeof id === 'string' && ids.has(id);
const alias: Readonly<Record<string, AlgorithmId>> = {
  complete_search: 'brute_force',
  bitmask_search: 'bit_exhaustive',
  permutation_search: 'permutations',
  heap: 'priority_queue',
  fenwick: 'fenwick_tree',
  knapsack: 'knapsack_dp',
  exponentiation: 'fast_power',
  two_pointers: 'sliding_window',
  全探索: 'brute_force',
  bit全探索: 'bit_exhaustive',
  順列全探索: 'permutations',
  二分探索: 'binary_search',
  幅優先探索: 'bfs',
  深さ優先探索: 'dfs',
  累積和: 'prefix_sum',
  ヒープ: 'priority_queue',
};
export function mapCatalogTags(tags: readonly string[]) {
  const mapped = new Set<AlgorithmId>(),
    unmapped = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim();
    const id = isAlgorithmId(tag) ? tag : Object.hasOwn(alias, tag) ? alias[tag] : labels.get(tag);
    if (id) mapped.add(id);
    else if (tag) unmapped.add(raw);
  }
  return { mapped: [...mapped], unmapped: [...unmapped] };
}

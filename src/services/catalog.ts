import type {
  LoadedCatalog,
  ProblemCatalogPayload,
  TagCatalogPayload,
} from '../types';
import type { BenchmarksPayload } from '../domain/compare';

export async function loadCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<LoadedCatalog> {
  const [problemsRes, tagsRes] = await Promise.all([
    fetchImpl('/data/problems.json'),
    fetchImpl('/data/tags.json'),
  ]);

  if (!problemsRes.ok) {
    throw new Error(`問題カタログの読み込みに失敗しました (HTTP ${problemsRes.status})`);
  }
  if (!tagsRes.ok) {
    throw new Error(`タグ定義の読み込みに失敗しました (HTTP ${tagsRes.status})`);
  }

  const problemsPayload = (await problemsRes.json()) as ProblemCatalogPayload;
  const tagsPayload = (await tagsRes.json()) as TagCatalogPayload;

  if (!Array.isArray(problemsPayload.problems) || !problemsPayload.meta) {
    throw new Error('問題カタログのJSON形式が不正です');
  }

  const problemById = new Map(
    problemsPayload.problems.map((p) => [p.problemId, p]),
  );

  return {
    meta: problemsPayload.meta,
    problems: problemsPayload.problems,
    problemById,
    categories: tagsPayload.categories ?? [],
    tags: tagsPayload.tags ?? {},
  };
}

export async function loadBenchmarks(
  fetchImpl: typeof fetch = fetch,
): Promise<BenchmarksPayload | null> {
  try {
    const res = await fetchImpl('/data/benchmarks.json');
    if (!res.ok) return null;
    const payload = (await res.json()) as BenchmarksPayload;
    if (!payload?.meta || !Array.isArray(payload.cohorts)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

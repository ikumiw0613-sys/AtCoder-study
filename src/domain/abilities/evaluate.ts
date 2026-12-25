import type { ClassificationStatus } from '../../types';
import { evaluateApplication } from './application';
import {
  CLASSIFICATION_WEIGHTS,
  getTargetBenchmark,
  resolveDefaultTargetRating,
} from './benchmarks';
import { buildEvaluatedProblemRecords } from './evidence';
import { evaluateImplementation } from './implementation';
import { evaluateInsight } from './insight';
import { evaluateKnowledge } from './knowledge';
import { evaluateReproducibility } from './reproducibility';
import {
  ABILITY_ENGINE_VERSION,
  type AbilityAxisId,
  type AbilityEvaluationInput,
  type AbilityEvaluationResult,
  type AbilityScore,
  type ExcludedReasonCount,
  type VerificationDiagnostics,
} from './types';

export * from './types';
export * from './benchmarks';

/**
 * Main pure entry point for the 5-axis initial ability evaluation engine.
 *
 * Guarantees:
 * - Pure & deterministic: identical inputs always produce identical results.
 * - Never touches DOM, React, LocalStorage, network, or source code.
 * - Never coerces insufficient/unexperienced axes to 0 (returns `score: null`).
 * - Tracks full verification diagnostics (counts by classification status & exclusion reasons).
 */
export function evaluateAbilities(input: AbilityEvaluationInput): AbilityEvaluationResult {
  const targetRating = input.targetRating ?? resolveDefaultTargetRating(input.currentRating);
  const targetBenchmark = getTargetBenchmark(targetRating);
  const tagMode = input.tagMode ?? 'weighted_by_confidence';
  const syncComplete = input.syncComplete ?? true;

  const classificationCounts: Record<ClassificationStatus, number> = {
    editorial_verified: 0,
    editorial_auto: 0,
    statement_inferred: 0,
    statement_provisional: 0,
    third_party_provisional: 0,
    third_party_excluded: 0,
  };

  const weightTable = CLASSIFICATION_WEIGHTS[tagMode];
  let eligibleCatalogProblems = 0;

  for (const p of input.problems) {
    classificationCounts[p.classificationStatus] =
      (classificationCounts[p.classificationStatus] ?? 0) + 1;
    if (p.displayDifficulty !== null && (weightTable[p.classificationStatus] ?? 0) > 0) {
      eligibleCatalogProblems += 1;
    }
  }

  const records = buildEvaluatedProblemRecords(
    input.problems,
    input.submissions,
    input.contests,
    input.studyData,
    targetBenchmark,
    tagMode,
  );

  // Diagnostics: unique AC problems and explicit exclusion reasons
  const catalogIdSet = new Set(input.problems.map((p) => p.problemId));
  const nonCatalogAcIds = new Set<string>();
  for (const s of input.submissions) {
    if (s.result === 'AC' && !catalogIdSet.has(s.problemId)) {
      nonCatalogAcIds.add(s.problemId);
    }
  }

  let catalogAcCount = 0;
  let evaluatedTaggedAcCount = 0;
  let excludedMissingDiff = 0;
  let excludedThirdParty = 0;
  let excludedUnverifiedInStrictMode = 0;
  let excludedNoTags = 0;

  for (const r of records) {
    if (!r.anyAc) continue;
    catalogAcCount += 1;
    if (r.difficulty === null) {
      excludedMissingDiff += 1;
      continue;
    }
    if (r.problem.classificationStatus === 'third_party_excluded') {
      excludedThirdParty += 1;
      continue;
    }
    if (r.tagWeight === 0) {
      excludedUnverifiedInStrictMode += 1;
      continue;
    }
    if (r.problem.tagIds.length === 0 && r.problem.categories.length === 0) {
      excludedNoTags += 1;
      continue;
    }
    evaluatedTaggedAcCount += 1;
  }

  const excludedReasons: ExcludedReasonCount[] = [];
  if (nonCatalogAcIds.size > 0) {
    excludedReasons.push({
      reason: 'ABCカタログ対象外の問題（ARC/AGC/AHC等）',
      count: nonCatalogAcIds.size,
    });
  }
  if (excludedThirdParty > 0) {
    excludedReasons.push({
      reason:
        '第三者由来タグ除外済み（third_party_excluded：難易度評価には利用可・タグ評価対象外）',
      count: excludedThirdParty,
    });
  }
  if (excludedUnverifiedInStrictMode > 0) {
    excludedReasons.push({
      reason: '確認済みタグのみモードのため未確認分類を除外',
      count: excludedUnverifiedInStrictMode,
    });
  }
  if (excludedMissingDiff > 0) {
    excludedReasons.push({
      reason: 'Difficulty が未設定（null）',
      count: excludedMissingDiff,
    });
  }
  if (excludedNoTags > 0) {
    excludedReasons.push({
      reason: 'タグ・大分類が未付与',
      count: excludedNoTags,
    });
  }

  const knowledge = evaluateKnowledge(records, targetBenchmark, tagMode);
  const insight = evaluateInsight(records, targetBenchmark, input.currentRating, syncComplete);
  const application = evaluateApplication(records, targetBenchmark, tagMode);
  const implementation = evaluateImplementation(records, targetBenchmark, syncComplete);
  const reproducibility = evaluateReproducibility(records, targetBenchmark);

  const abilities: Record<AbilityAxisId, AbilityScore> = {
    knowledge,
    insight,
    application,
    implementation,
    reproducibility,
  };
  const abilityList: AbilityScore[] = [
    knowledge,
    insight,
    application,
    implementation,
    reproducibility,
  ];

  const diagnostics: VerificationDiagnostics = {
    engineVersion: ABILITY_ENGINE_VERSION,
    tagMode,
    totalCatalogProblems: input.problems.length,
    eligibleCatalogProblems,
    classificationCounts,
    userUniqueAcCount: catalogAcCount + nonCatalogAcIds.size,
    evaluatedAcCount: evaluatedTaggedAcCount,
    excludedReasons,
    syncComplete,
    hasManualStudyRecords: (input.studyData?.attempts?.length ?? 0) > 0,
  };

  const overallLimitations: string[] = [
    `本評価は検証用MVP（${ABILITY_ENGINE_VERSION}）であり、各目標レートの100点基準は暫定仮説値（${targetBenchmark.configVersion}）です。実測された目標レート帯ユーザーの平均値や必須条件ではありません。`,
    '提出コードの静的解析は行っていないため、問題タグや提出履歴からの間接推定を含みます。',
  ];
  if (tagMode === 'verified_only') {
    overallLimitations.push(
      `「確認済みタグのみ」モードでは対象カタログが ${eligibleCatalogProblems} / ${input.problems.length} 問に絞られるため、データ不足（未評価）になりやすくなります。`,
    );
  }
  if (!syncComplete) {
    overallLimitations.push(
      '公開提出履歴の取得が不完全な状態です。完全同期後に再評価してください。',
    );
  }

  return {
    engineVersion: ABILITY_ENGINE_VERSION,
    targetBenchmark,
    tagMode,
    currentRating: input.currentRating,
    abilities,
    abilityList,
    diagnostics,
    overallLimitations,
  };
}

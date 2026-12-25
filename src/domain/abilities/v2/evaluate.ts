import type { ClassificationStatus } from '../../../types';
import { CLASSIFICATION_WEIGHTS } from '../benchmarks';
import { evaluateApplicationV2 } from './application';
import { extractProblemEvidence } from './extract';
import { evaluateImplementationV2 } from './implementation';
import { evaluateInsightV2 } from './insight';
import { evaluateKnowledgeV2 } from './knowledge';
import { evaluateReproducibilityV2 } from './reproducibility';
import {
  ABILITY_ENGINE_V2_VERSION,
  V2_CONFIG_VERSION,
  type AbilityAxisId,
  type AbilityRating,
  type ExcludedReasonCount,
  type InternalAbilityEvaluationInput,
  type InternalAbilityEvaluationResult,
  type V2Diagnostics,
} from './types';

export * from './types';
export * from './config';
export * from './compare';

/**
 * Stage 1 + Stage 2 pure entry point:
 * Evaluates 5 target-independent internal ratings (Difficulty-scale provisional indicators).
 *
 * Architectural guarantee:
 * - Does NOT accept `targetRating` or `currentRating`.
 * - Changing target rating NEVER requires re-running this function.
 * - Strictly deterministic for identical inputs & `nowEpochSecond`.
 */
export function evaluateInternalAbilities(
  input: InternalAbilityEvaluationInput,
): InternalAbilityEvaluationResult {
  const tagMode = input.tagMode ?? 'weighted_by_confidence';
  const syncComplete = input.syncComplete ?? true;
  const evaluatedAtEpochSecond =
    input.nowEpochSecond ?? Math.floor(Date.now() / 1000);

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

  // Stage 1: Extract target-independent per-problem evidence
  const { records, uniqueSubmissionsCount, nonCatalogAcIds } = extractProblemEvidence(
    input.problems,
    input.submissions,
    input.contests,
    input.studyData,
    input.participatedContestIds,
    tagMode,
  );

  let catalogAcCount = 0;
  let evaluatedTaggedAcCount = 0;
  let excludedMissingDiff = 0;
  let excludedThirdParty = 0;
  let excludedUnverifiedStrict = 0;
  let excludedNoTags = 0;
  let confirmedIndependentMultiTechCatalogCount = 0;

  for (const r of records) {
    if (r.isIndependentMultiTechnique) {
      confirmedIndependentMultiTechCatalogCount += 1;
    }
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
      excludedUnverifiedStrict += 1;
      continue;
    }
    if (r.problem.categories.length === 0 && r.problem.tagIds.length === 0) {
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
      reason: '第三者由来タグ除外済み（third_party_excluded：タグ系対象外・難易度系は利用可）',
      count: excludedThirdParty,
    });
  }
  if (excludedUnverifiedStrict > 0) {
    excludedReasons.push({
      reason: '確認済みタグのみモードのため未確認分類を除外',
      count: excludedUnverifiedStrict,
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

  // Stage 2: Compute 5 target-independent internal ratings
  const knowledge = evaluateKnowledgeV2(records, evaluatedAtEpochSecond, tagMode);
  const insight = evaluateInsightV2(records, evaluatedAtEpochSecond, syncComplete);
  const application = evaluateApplicationV2(records, evaluatedAtEpochSecond, tagMode);
  const implementation = evaluateImplementationV2(records, evaluatedAtEpochSecond, syncComplete);
  const reproducibility = evaluateReproducibilityV2(records, evaluatedAtEpochSecond);

  const abilities: Record<AbilityAxisId, AbilityRating> = {
    knowledge,
    insight,
    application,
    implementation,
    reproducibility,
  };
  const abilityList: AbilityRating[] = [
    knowledge,
    insight,
    application,
    implementation,
    reproducibility,
  ];

  const diagnostics: V2Diagnostics = {
    engineVersion: ABILITY_ENGINE_V2_VERSION,
    configVersion: V2_CONFIG_VERSION,
    evaluatedAtEpochSecond,
    tagMode,
    totalCatalogProblems: input.problems.length,
    eligibleCatalogProblems,
    classificationCounts,
    totalSubmissionCount: uniqueSubmissionsCount,
    userUniqueAcCount: catalogAcCount + nonCatalogAcIds.size,
    catalogAcCount,
    evaluatedTaggedAcCount,
    confirmedIndependentMultiTechCatalogCount,
    excludedReasons,
    syncComplete,
    hasManualStudyRecords: (input.studyData?.attempts?.length ?? 0) > 0,
  };

  const overallLimitations: string[] = [
    '5つの内部レートは AtCoder Difficulty との対応を意識した AlgoNote 独自の暫定内部指標であり、AtCoder 公式レートと同等の統計的意味を保証するものではありません。',
    '提出コードの静的解析は行っていないため、問題タグ・提出履歴からの間接推定を含みます。',
  ];
  if (!syncComplete) {
    overallLimitations.push(
      '公開提出履歴の取得が不完全な状態です。完全同期後に再評価してください。',
    );
  }

  return {
    engineVersion: ABILITY_ENGINE_V2_VERSION,
    configVersion: V2_CONFIG_VERSION,
    evaluatedAtEpochSecond,
    tagMode,
    knowledgeRating: knowledge.rating,
    insightRating: insight.rating,
    applicationRating: application.rating,
    implementationRating: implementation.rating,
    reproducibilityRating: reproducibility.rating,
    abilities,
    abilityList,
    diagnostics,
    overallLimitations,
  };
}

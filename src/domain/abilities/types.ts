import type {
  CachedSubmission,
  CatalogProblem,
  ClassificationStatus,
  ContestInfo,
} from '../../types';
import type { AnalyzerResult } from '../analyzerContract';
import type { StudyData } from '../study';

/** Semantic version of the ability evaluation formulas & rules. */
export const ABILITY_ENGINE_VERSION = '0.1.0-mvp';

export type AbilityAxisId =
  | 'knowledge'
  | 'insight'
  | 'application'
  | 'implementation'
  | 'reproducibility';

export type EvaluationStatus =
  | 'measured'       // 実績が確認できている
  | 'estimated'      // 間接的なデータから推定している
  | 'insufficient'   // データが不足している（未評価）
  | 'unexperienced'; // 未経験（未評価）

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

export type TagInclusionMode = 'verified_only' | 'weighted_by_confidence';

export type TargetRatingValue = 400 | 800 | 1200 | 1600 | 2000 | 2400 | 2800;

export interface TargetBenchmarkConfig {
  targetRating: TargetRatingValue;
  labelJa: string;
  colorNameJa: string;
  /** Clearly indicates this config is a provisional hypothesis, not measured cohort averages */
  isProvisional: true;
  configVersion: string;
  /** Relevant difficulty window for evaluating readiness toward this target */
  difficultyFloor: number;
  difficultyCoreMin: number;
  difficultyCoreMax: number;
  difficultyUpperMin: number;
  /** ① Knowledge provisional targets (= 100 pts) */
  knowledge: {
    minEligibleAc: number;
    targetCategoryCount: number;
    targetProblemsPerCategory: number;
    targetWeightedTagBreadth: number;
  };
  /** ② Insight provisional targets (= 100 pts) */
  insight: {
    minObservations: number;
    targetContestAcRate: number;
    targetManualSelfAcRate: number;
    targetUpperContestAcCount: number;
  };
  /** ③ Application provisional targets (= 100 pts) */
  application: {
    minEligibleAc: number;
    targetAppliedCategories: number;
    targetUpperWeightedAc: number;
    targetMultiTechAc: number;
  };
  /** ④ Implementation provisional targets (= 100 pts) */
  implementation: {
    minAttemptedInRange: number;
    targetFirstSubAcRate: number;
    targetAcceptableWaReAvg: number;
  };
  /** ⑤ Reproducibility provisional targets (= 100 pts) */
  reproducibility: {
    minReviewAttempts: number;
    minSpacedCategories: number;
    spacingGapDays: number;
    targetReviewSelfAcRate: number;
    targetSpacedCategoryCount: number;
  };
}

export interface EvaluationEvidence {
  id: string;
  label: string;
  value: string;
  /** Strictly distinguishes directly observed submission/study metrics from inferred capability */
  basis: 'observed' | 'inferred';
  detail: string;
}

export interface AbilityScore {
  axis: AbilityAxisId;
  labelJa: string;
  /** Null whenever status is 'insufficient' or 'unexperienced' (never coerced to 0) */
  score: number | null;
  status: EvaluationStatus;
  confidence: ConfidenceLevel;
  sampleSize: number;
  /** Pre-calculation raw indicators for verification & transparency */
  rawMetrics: Record<string, number | string | null>;
  evidence: EvaluationEvidence[];
  limitations: string[];
}

export interface ExcludedReasonCount {
  reason: string;
  count: number;
}

export interface VerificationDiagnostics {
  engineVersion: string;
  tagMode: TagInclusionMode;
  totalCatalogProblems: number;
  eligibleCatalogProblems: number;
  classificationCounts: Record<ClassificationStatus, number>;
  userUniqueAcCount: number;
  evaluatedAcCount: number;
  excludedReasons: ExcludedReasonCount[];
  syncComplete: boolean;
  hasManualStudyRecords: boolean;
}

export interface AbilityEvaluationInput {
  problems: readonly CatalogProblem[];
  submissions: readonly CachedSubmission[];
  contests: readonly ContestInfo[];
  studyData?: StudyData | null;
  currentRating: number | null;
  /** Optional explicit target rating; defaults to next color tier from currentRating */
  targetRating?: TargetRatingValue;
  tagMode?: TagInclusionMode;
  syncComplete?: boolean;
  /** Optional hook for future verified static-analysis results (unused in MVP; no detector code here) */
  staticAnalysisResults?: ReadonlyMap<string, AnalyzerResult>;
}

export interface AbilityEvaluationResult {
  engineVersion: string;
  targetBenchmark: TargetBenchmarkConfig;
  tagMode: TagInclusionMode;
  currentRating: number | null;
  abilities: Record<AbilityAxisId, AbilityScore>;
  abilityList: AbilityScore[];
  diagnostics: VerificationDiagnostics;
  overallLimitations: string[];
}

/** Internal preprocessed per-problem record used consistently across all 5 axes. */
export interface EvaluatedProblemRecord {
  problem: CatalogProblem;
  tagWeight: number;
  difficulty: number | null;
  difficultyRelevance: number;
  /** Public submission observations */
  attemptedPublic: boolean;
  publicAc: boolean;
  contestAttempted: boolean;
  contestAc: boolean;
  firstSubmissionAc: boolean;
  nonAcBeforeFirstAc: number | null;
  waReBeforeFirstAc: number | null;
  tleBeforeFirstAc: number | null;
  unsolvedWithWaRe: boolean;
  firstAcEpochSecond: number | null;
  /** Whether a later AC occurred at least spacingGapDays after firstAcEpochSecond */
  hasSpacedReAc: boolean;
  /** Sorted distinct JST date epochs (seconds) of AC submissions */
  acEpochs: number[];
  /** Manual study record observations (from StudyData.attempts) */
  manualFirstOutcome: 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved' | null;
  manualReviewOutcomes: Array<'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved'>;
  /** Effective AC across public submissions or confirmed manual attempts */
  anyAc: boolean;
  /** Confirmed multi-technique combination (mainTagIds + auxTagIds >= 2; strictly excludes altTagIds) */
  hasConfirmedMultiTechnique: boolean;
  hasRoleSeparatedTags: boolean;
}

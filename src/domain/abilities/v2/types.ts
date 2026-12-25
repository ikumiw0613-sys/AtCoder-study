import type {
  CachedSubmission,
  CatalogProblem,
  ClassificationStatus,
  ContestInfo,
} from '../../../types';
import type { AnalyzerResult } from '../../analyzerContract';
import type { StudyData } from '../../study';
import type {
  AbilityAxisId,
  ConfidenceLevel,
  EvaluationEvidence,
  EvaluationStatus,
  ExcludedReasonCount,
  TagInclusionMode,
  TargetRatingValue,
} from '../types';

export const ABILITY_ENGINE_V2_VERSION = '2.0.0-mvp';
export const V2_CONFIG_VERSION = 'v2-provisional-1';

export type {
  AbilityAxisId,
  ConfidenceLevel,
  EvaluationEvidence,
  EvaluationStatus,
  ExcludedReasonCount,
  TagInclusionMode,
  TargetRatingValue,
};

export interface AbilityRating {
  axis: AbilityAxisId;
  labelJa: string;
  /** Target-independent AlgoNote provisional internal rating on Difficulty scale (null when unmeasured) */
  rating: number | null;
  status: EvaluationStatus;
  confidence: ConfidenceLevel;
  /** Number of actual contributing problems/attempts used in this axis calculation */
  sampleSize: number;
  /** Kish effective sample size accounting for time decay and tag confidence weights */
  effectiveSampleSize: number;
  /** Total history records inspected before axis-specific filtering */
  totalHistoryCount: number;
  /** Share of weighted mass coming from the recent 90 days (0..1, null if no dated samples) */
  recent90dShare: number | null;
  rawMetrics: Record<string, number | string | null>;
  evidence: EvaluationEvidence[];
  limitations: string[];
}

export interface AbilityComparison {
  axis: AbilityAxisId;
  labelJa: string;
  internalRating: number | null;
  targetRating: number;
  /** Provisional reference ratio: round(internalRating / targetRating * 100); NOT promotion probability */
  achievement: number | null;
  gap: number | null;
}

export interface AbilityComparisonResult {
  targetRating: TargetRatingValue;
  targetLabelJa: string;
  axisTargets: Record<AbilityAxisId, number>;
  isProvisionalTarget: true;
  comparisons: Record<AbilityAxisId, AbilityComparison>;
  comparisonList: AbilityComparison[];
  cautionNote: string;
}

export interface V2Diagnostics {
  engineVersion: string;
  configVersion: string;
  evaluatedAtEpochSecond: number;
  tagMode: TagInclusionMode;
  totalCatalogProblems: number;
  eligibleCatalogProblems: number;
  classificationCounts: Record<ClassificationStatus, number>;
  totalSubmissionCount: number;
  userUniqueAcCount: number;
  catalogAcCount: number;
  evaluatedTaggedAcCount: number;
  confirmedIndependentMultiTechCatalogCount: number;
  excludedReasons: ExcludedReasonCount[];
  syncComplete: boolean;
  hasManualStudyRecords: boolean;
}

/**
 * Stage 1 + Stage 2 input.
 * Deliberately DOES NOT accept `targetRating` or `currentRating` so internal ratings
 * are strictly independent of target selection and cannot copy/fit AtCoder official rating.
 */
export interface InternalAbilityEvaluationInput {
  problems: readonly CatalogProblem[];
  submissions: readonly CachedSubmission[];
  contests: readonly ContestInfo[];
  studyData?: StudyData | null;
  participatedContestIds?: readonly string[] | null;
  tagMode?: TagInclusionMode;
  syncComplete?: boolean;
  /** Explicit evaluation timestamp (unix seconds) for 100% deterministic reproducibility */
  nowEpochSecond?: number;
  /** Reserved hook for future verified static-analysis outputs (unused in MVP) */
  staticAnalysisResults?: ReadonlyMap<string, AnalyzerResult>;
}

export interface InternalAbilityEvaluationResult {
  engineVersion: string;
  configVersion: string;
  evaluatedAtEpochSecond: number;
  tagMode: TagInclusionMode;
  knowledgeRating: number | null;
  insightRating: number | null;
  applicationRating: number | null;
  implementationRating: number | null;
  reproducibilityRating: number | null;
  abilities: Record<AbilityAxisId, AbilityRating>;
  abilityList: AbilityRating[];
  diagnostics: V2Diagnostics;
  overallLimitations: string[];
}

/** Stage 1 extracted target-independent per-problem evidence record. */
export interface ExtractedProblemEvidence {
  problem: CatalogProblem;
  tagWeight: number;
  difficulty: number | null;
  attemptedPublic: boolean;
  publicAc: boolean;
  contestAttempted: boolean;
  contestAc: boolean;
  /** Whether the user participated in this problem's contest */
  contestParticipated: boolean;
  firstSubmissionAc: boolean;
  nonAcBeforeFirstAc: number | null;
  waReBeforeFirstAc: number | null;
  tleMleBeforeFirstAc: number | null;
  firstAttemptEpochSecond: number | null;
  firstAcEpochSecond: number | null;
  latestSubmissionEpochSecond: number | null;
  /** All AC timestamps (seconds, sorted) */
  acEpochs: number[];
  /** Whether an AC occurred >= 7 days after firstAcEpochSecond on the SAME problem */
  hasSpacedSameProblemReAc: boolean;
  /** Manual study records (excluding legacy_solved) */
  manualFirstOutcome: 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved' | null;
  manualFirstEpochSecond: number | null;
  manualReviews: Array<{
    outcome: 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved';
    epochSecond: number;
  }>;
  anyAc: boolean;
  /** Representative timestamp of the achievement (prefer first AC, else latest submission or manual attempt) */
  activityEpochSecond: number | null;
  /** Role-separated tag diagnostics */
  hasRoleSeparatedTags: boolean;
  /** Confirmed independent multi-technique combination (excludes altTagIds and standard constituent pairs) */
  isIndependentMultiTechnique: boolean;
  independentTechniqueTags: string[];
  /** Specific non-elementary tags suitable for cross-problem reproducibility tracking */
  specificReproTags: string[];
}

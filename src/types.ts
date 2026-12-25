export type ClassificationStatus =
  | 'editorial_verified'
  | 'editorial_auto'
  | 'statement_inferred'
  | 'statement_provisional'
  | 'third_party_provisional'
  | 'third_party_excluded';

export interface CatalogProblem {
  problemId: string;
  contestId: string;
  contestName: string;
  problemIndex: string;
  title: string;
  rawDifficulty: number | null;
  displayDifficulty: number | null;
  classificationStatus: ClassificationStatus;
  categories: string[];
  tagIds: string[];
  /** Optional role-separated tag IDs preserved from source CSV when available */
  mainTagIds?: string[];
  auxTagIds?: string[];
  altTagIds?: string[];
  provisionalTagIds?: string[];
  officialUrl: string;
}

export interface CatalogMeta {
  schemaVersion: number;
  generatedAt: string;
  contestCount: number;
  contestRange: string;
  totalProblems: number;
  taggedProblems: number;
  excludedThirdPartyCount: number;
  missingDifficultyCount: number;
  includesThirdPartyTags: boolean;
}

export interface ProblemCatalogPayload {
  meta: CatalogMeta;
  problems: CatalogProblem[];
}

export interface TagDefinition {
  id: string;
  labelJa: string;
  categories: string[];
  problemCount: number;
}

export interface CategorySummary {
  id: string;
  labelJa: string;
  problemCount: number;
}

export interface TagCatalogPayload {
  meta: {
    schemaVersion: number;
    generatedAt: string;
    totalTags: number;
    totalCategories: number;
  };
  categories: CategorySummary[];
  tags: Record<string, TagDefinition>;
}

export interface LoadedCatalog {
  meta: CatalogMeta;
  problems: CatalogProblem[];
  problemById: Map<string, CatalogProblem>;
  categories: CategorySummary[];
  tags: Record<string, TagDefinition>;
}

/**
 * Minimal submission fields persisted in LocalStorage cache.
 * Preserves full timestamp history so learning history is never lost.
 */
export interface CachedSubmission {
  submissionId: number;
  problemId: string;
  contestId: string;
  epochSecond: number;
  result: string;
}

/** Raw response shape from AtCoder Problems v3/user/submissions */
export interface RawAtCoderSubmission {
  id: number;
  epoch_second: number;
  problem_id: string;
  contest_id: string;
  user_id: string;
  language?: string;
  point?: number;
  length?: number;
  result: string;
  execution_time?: number | null;
}

export interface ContestInfo {
  id: string;
  startEpochSecond: number;
  durationSecond: number;
  title: string;
}

export interface RawAtCoderContest {
  id: string;
  start_epoch_second: number;
  duration_second: number;
  title: string;
  rate_change?: string;
}

import type { OfficialRatingInfo } from './services/ratingParser';

export type { OfficialRatingInfo, OfficialRatingStatus } from './services/ratingParser';

export interface UserCacheData {
  schemaVersion: number;
  userId: string;
  submissions: CachedSubmission[];
  /** Highest epochSecond from completed pages; used for incremental fetches */
  lastFetchedEpochSecond: number;
  /** Whether an initial full sync finished without interruption */
  isComplete: boolean;
  updatedAt: string;
  /** Official AtCoder Algorithm rating fetched via /api/rating (never populated with estimates) */
  officialRating: OfficialRatingInfo | null;
  /** Optional user-provided manual rating override (never required) */
  manualRating: number | null;
  /** Optional participated contest IDs */
  participatedContestIds: string[] | null;
}

export interface FetchProgress {
  pagesFetched: number;
  fetchedCount: number;
  totalCount: number;
  mode: 'full' | 'incremental';
  message: string;
}

export type RatingColorId =
  | 'unrated'
  | 'gray'
  | 'brown'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'yellow'
  | 'orange'
  | 'red';

export interface RatingTier {
  id: RatingColorId;
  labelJa: string;
  minRating: number;
  maxRating: number | null;
  nextTierLabelJa: string | null;
  nextTierMinRating: number | null;
}

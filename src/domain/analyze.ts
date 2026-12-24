import type {
  CachedSubmission,
  CatalogProblem,
  ContestInfo,
  LoadedCatalog,
} from '../types';
import {
  DIFFICULTY_BANDS,
  getDifficultyBand,
} from './difficulty';

export const MIN_SAMPLE_SIZE = 5;

export type ProblemAttemptStatus =
  | 'contest_ac'       // 本番AC
  | 'upsolve_ac'       // 本番未AC・後日AC
  | 'practice_ac'      // 練習AC
  | 'unsolved'         // 未AC（提出あり・ACなし）
  | 'unsubmitted';     // 未提出

export type ContestParticipationStatus =
  | 'participated'
  | 'not_participated'
  | 'unknown';

export type SampleSufficiency = 'sufficient' | 'insufficient' | 'none';

export interface ProblemPerformance {
  problem: CatalogProblem;
  status: ProblemAttemptStatus;
  participation: ContestParticipationStatus;
  totalSubmissions: number;
  inContestSubmissionCount: number;
  nonAcBeforeFirstAc: number | null;
  firstAttemptEpochSecond: number | null;
  firstAcEpochSecond: number | null;
  latestSubmissionEpochSecond: number | null;
}

export interface PerformanceBucket {
  id: string;
  labelJa: string;
  catalogCount: number;
  attemptedCount: number;
  solvedCount: number;
  contestAttemptedCount: number;
  contestAcCount: number;
  upsolveAcCount: number;
  practiceAcCount: number;
  unsolvedCount: number;
  participatedUnsubmittedCount: number;
  solveRate: number | null;
  contestSolveRate: number | null;
  avgNonAcBeforeAc: number | null;
  latestAttemptEpochSecond: number | null;
  sampleStatus: SampleSufficiency;
}

export interface LearningHistoryItem {
  problemId: string;
  contestName: string;
  problemIndex: string;
  title: string;
  officialUrl: string;
  displayDifficulty: number | null;
  categories: string[];
  tagIds: string[];
  status: ProblemAttemptStatus;
  totalSubmissions: number;
  nonAcBeforeFirstAc: number | null;
  activityEpochSecond: number;
  dateJst: string;
  dateTimeJst: string;
}

export interface DailyLearningSummary {
  dateJst: string;
  solvedCount: number;
  attemptedCount: number;
  contestAcCount: number;
  practiceOrUpsolveAcCount: number;
  categories: string[];
}

export interface DifficultyScope {
  minDisplayDifficulty: number;
  maxDisplayDifficulty: number;
  label: string;
}

export interface PersonalAnalysisResult {
  totalSubmissions: number;
  matchedSubmissions: number;
  unmatchedSubmissions: number;
  catalogTotalProblems: number;
  excludedThirdPartyCount: number;
  missingDifficultyCount: number;
  estimatedRating: number | null;
  effectiveRating: number | null;
  comparableScope: DifficultyScope | null;
  overall: {
    attemptedCount: number;
    solvedCount: number;
    contestAcCount: number;
    upsolveAcCount: number;
    practiceAcCount: number;
    unsolvedCount: number;
    participatedContestCount: number;
  };
  problemPerformances: Map<string, ProblemPerformance>;
  byDifficultyBand: PerformanceBucket[];
  byCategoryAll: PerformanceBucket[];
  byCategoryScoped: PerformanceBucket[];
  byTagScoped: PerformanceBucket[];
  learningHistory: LearningHistoryItem[];
  dailyHistory: DailyLearningSummary[];
}

export interface AnalyzeUserOptions {
  catalog: LoadedCatalog;
  submissions: CachedSubmission[];
  contests: ContestInfo[];
  /** Official Algorithm rating fetched from AtCoder (takes top priority when present) */
  officialRating?: number | null;
  manualRating?: number | null;
  /** Explicit participated contest IDs when known; null means derive from in-contest submissions only */
  participatedContestIds?: string[] | null;
}

const JST_OFFSET_SECONDS = 9 * 3600;

export function formatDateJst(epochSecond: number): string {
  const d = new Date((epochSecond + JST_OFFSET_SECONDS) * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateTimeJst(epochSecond: number): string {
  const d = new Date((epochSecond + JST_OFFSET_SECONDS) * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function isInContestWindow(
  epochSecond: number,
  contest: ContestInfo | undefined,
): boolean {
  if (!contest) return false;
  return (
    epochSecond >= contest.startEpochSecond &&
    epochSecond < contest.startEpochSecond + contest.durationSecond
  );
}

/**
 * Estimate working level from solved problems' clipped display difficulties.
 * Uses the 80th percentile of the 50 most recently solved problems (minimum 5 solved problems).
 * Explicitly labeled in UI as a reference estimate, never an official AtCoder rating.
 */
export function estimateWorkingRating(
  performances: Iterable<ProblemPerformance>,
): number | null {
  const solvedWithDiff: Array<{ acEpoch: number; diff: number }> = [];
  for (const perf of performances) {
    if (
      perf.firstAcEpochSecond !== null &&
      perf.problem.displayDifficulty !== null
    ) {
      solvedWithDiff.push({
        acEpoch: perf.firstAcEpochSecond,
        diff: perf.problem.displayDifficulty,
      });
    }
  }
  if (solvedWithDiff.length < 5) {
    return null;
  }
  solvedWithDiff.sort((a, b) => b.acEpoch - a.acEpoch);
  const recent = solvedWithDiff.slice(0, 50).map((x) => x.diff).sort((a, b) => a - b);
  const idx = Math.min(recent.length - 1, Math.floor(recent.length * 0.8));
  return Math.round(recent[idx]!);
}

export function buildComparableScope(effectiveRating: number | null): DifficultyScope | null {
  if (effectiveRating === null) return null;
  const min = Math.max(0, Math.floor((effectiveRating - 300) / 100) * 100);
  const max = Math.ceil((effectiveRating + 300) / 100) * 100;
  return {
    minDisplayDifficulty: min,
    maxDisplayDifficulty: max,
    label: `Difficulty ${min}〜${max}`,
  };
}

function classifySample(attemptedCount: number): SampleSufficiency {
  if (attemptedCount === 0) return 'none';
  if (attemptedCount < MIN_SAMPLE_SIZE) return 'insufficient';
  return 'sufficient';
}

interface MutableBucket {
  id: string;
  labelJa: string;
  catalogCount: number;
  attemptedCount: number;
  solvedCount: number;
  contestAttemptedCount: number;
  contestAcCount: number;
  upsolveAcCount: number;
  practiceAcCount: number;
  unsolvedCount: number;
  participatedUnsubmittedCount: number;
  nonAcSum: number;
  nonAcCount: number;
  latestAttemptEpochSecond: number | null;
}

function createMutableBucket(id: string, labelJa: string): MutableBucket {
  return {
    id,
    labelJa,
    catalogCount: 0,
    attemptedCount: 0,
    solvedCount: 0,
    contestAttemptedCount: 0,
    contestAcCount: 0,
    upsolveAcCount: 0,
    practiceAcCount: 0,
    unsolvedCount: 0,
    participatedUnsubmittedCount: 0,
    nonAcSum: 0,
    nonAcCount: 0,
    latestAttemptEpochSecond: null,
  };
}

function addPerformanceToBucket(bucket: MutableBucket, perf: ProblemPerformance): void {
  bucket.catalogCount += 1;

  if (perf.status === 'unsubmitted') {
    if (perf.participation === 'participated') {
      bucket.participatedUnsubmittedCount += 1;
    }
    return;
  }

  bucket.attemptedCount += 1;
  if (perf.inContestSubmissionCount > 0) {
    bucket.contestAttemptedCount += 1;
  }

  if (perf.status === 'contest_ac') {
    bucket.solvedCount += 1;
    bucket.contestAcCount += 1;
  } else if (perf.status === 'upsolve_ac') {
    bucket.solvedCount += 1;
    bucket.upsolveAcCount += 1;
  } else if (perf.status === 'practice_ac') {
    bucket.solvedCount += 1;
    bucket.practiceAcCount += 1;
  } else if (perf.status === 'unsolved') {
    bucket.unsolvedCount += 1;
  }

  if (perf.nonAcBeforeFirstAc !== null) {
    bucket.nonAcSum += perf.nonAcBeforeFirstAc;
    bucket.nonAcCount += 1;
  }

  if (
    perf.latestSubmissionEpochSecond !== null &&
    (bucket.latestAttemptEpochSecond === null ||
      perf.latestSubmissionEpochSecond > bucket.latestAttemptEpochSecond)
  ) {
    bucket.latestAttemptEpochSecond = perf.latestSubmissionEpochSecond;
  }
}

function finalizeBucket(b: MutableBucket): PerformanceBucket {
  return {
    id: b.id,
    labelJa: b.labelJa,
    catalogCount: b.catalogCount,
    attemptedCount: b.attemptedCount,
    solvedCount: b.solvedCount,
    contestAttemptedCount: b.contestAttemptedCount,
    contestAcCount: b.contestAcCount,
    upsolveAcCount: b.upsolveAcCount,
    practiceAcCount: b.practiceAcCount,
    unsolvedCount: b.unsolvedCount,
    participatedUnsubmittedCount: b.participatedUnsubmittedCount,
    solveRate: b.attemptedCount > 0 ? b.solvedCount / b.attemptedCount : null,
    contestSolveRate:
      b.contestAttemptedCount > 0 ? b.contestAcCount / b.contestAttemptedCount : null,
    avgNonAcBeforeAc: b.nonAcCount > 0 ? b.nonAcSum / b.nonAcCount : null,
    latestAttemptEpochSecond: b.latestAttemptEpochSecond,
    sampleStatus: classifySample(b.attemptedCount),
  };
}

export function analyzeUserPerformance(
  options: AnalyzeUserOptions,
): PersonalAnalysisResult {
  const { catalog, submissions, contests } = options;
  const officialRating = options.officialRating ?? null;
  const manualRating = options.manualRating ?? null;
  const explicitParticipated = options.participatedContestIds
    ? new Set(options.participatedContestIds.map((c) => c.toLowerCase()))
    : null;

  const contestById = new Map<string, ContestInfo>();
  for (const c of contests) {
    contestById.set(c.id.toLowerCase(), c);
  }

  // Deduplicate by submissionId defensively and sort chronologically
  const uniqueSubMap = new Map<number, CachedSubmission>();
  for (const sub of submissions) {
    uniqueSubMap.set(sub.submissionId, sub);
  }
  const sortedSubs = Array.from(uniqueSubMap.values()).sort((a, b) => {
    if (a.epochSecond !== b.epochSecond) return a.epochSecond - b.epochSecond;
    return a.submissionId - b.submissionId;
  });

  // Group submissions by problemId & infer participated contests from in-contest submissions
  const subsByProblem = new Map<string, CachedSubmission[]>();
  const inferredParticipatedContests = new Set<string>();
  let matchedSubmissions = 0;
  let unmatchedSubmissions = 0;

  for (const sub of sortedSubs) {
    const contestKey = sub.contestId.toLowerCase();
    const subContest = contestById.get(contestKey);
    if (isInContestWindow(sub.epochSecond, subContest)) {
      inferredParticipatedContests.add(contestKey);
    }

    if (catalog.problemById.has(sub.problemId)) {
      matchedSubmissions += 1;
      const list = subsByProblem.get(sub.problemId);
      if (list) {
        list.push(sub);
      } else {
        subsByProblem.set(sub.problemId, [sub]);
      }
    } else {
      unmatchedSubmissions += 1;
    }
  }

  // Build per-problem performance across the entire catalog
  const problemPerformances = new Map<string, ProblemPerformance>();
  const participatedContestsAll = new Set<string>(inferredParticipatedContests);
  if (explicitParticipated) {
    for (const c of explicitParticipated) participatedContestsAll.add(c);
  }

  let attemptedCount = 0;
  let solvedCount = 0;
  let contestAcCount = 0;
  let upsolveAcCount = 0;
  let practiceAcCount = 0;
  let unsolvedCount = 0;

  for (const problem of catalog.problems) {
    const contestKey = problem.contestId.toLowerCase();
    const contest = contestById.get(contestKey);
    const problemSubs = subsByProblem.get(problem.problemId) ?? [];

    let participation: ContestParticipationStatus;
    if (
      inferredParticipatedContests.has(contestKey) ||
      (explicitParticipated !== null && explicitParticipated.has(contestKey))
    ) {
      participation = 'participated';
    } else if (explicitParticipated !== null) {
      participation = 'not_participated';
    } else {
      participation = 'unknown';
    }

    if (problemSubs.length === 0) {
      problemPerformances.set(problem.problemId, {
        problem,
        status: 'unsubmitted',
        participation,
        totalSubmissions: 0,
        inContestSubmissionCount: 0,
        nonAcBeforeFirstAc: null,
        firstAttemptEpochSecond: null,
        firstAcEpochSecond: null,
        latestSubmissionEpochSecond: null,
      });
      continue;
    }

    let inContestCount = 0;
    let hasContestAc = false;
    let firstAcEpoch: number | null = null;
    let nonAcBeforeFirstAc = 0;

    for (const s of problemSubs) {
      const inContest = isInContestWindow(s.epochSecond, contest);
      if (inContest) {
        inContestCount += 1;
      }
      if (s.result === 'AC') {
        if (firstAcEpoch === null) {
          firstAcEpoch = s.epochSecond;
        }
        if (inContest) {
          hasContestAc = true;
        }
      } else if (firstAcEpoch === null) {
        nonAcBeforeFirstAc += 1;
      }
    }

    let status: ProblemAttemptStatus;
    if (hasContestAc) {
      status = 'contest_ac';
      contestAcCount += 1;
      solvedCount += 1;
    } else if (firstAcEpoch !== null && inContestCount > 0) {
      status = 'upsolve_ac';
      upsolveAcCount += 1;
      solvedCount += 1;
    } else if (firstAcEpoch !== null) {
      status = 'practice_ac';
      practiceAcCount += 1;
      solvedCount += 1;
    } else {
      status = 'unsolved';
      unsolvedCount += 1;
    }

    attemptedCount += 1;

    problemPerformances.set(problem.problemId, {
      problem,
      status,
      participation,
      totalSubmissions: problemSubs.length,
      inContestSubmissionCount: inContestCount,
      nonAcBeforeFirstAc: firstAcEpoch !== null ? nonAcBeforeFirstAc : null,
      firstAttemptEpochSecond: problemSubs[0]!.epochSecond,
      firstAcEpochSecond: firstAcEpoch,
      latestSubmissionEpochSecond: problemSubs[problemSubs.length - 1]!.epochSecond,
    });
  }

  const estimatedRating = estimateWorkingRating(problemPerformances.values());
  const effectiveRating = officialRating ?? manualRating ?? estimatedRating;
  const comparableScope = buildComparableScope(effectiveRating);

  // Aggregate by difficulty band
  const bandBuckets = new Map<string, MutableBucket>();
  for (const band of DIFFICULTY_BANDS) {
    bandBuckets.set(band.id, createMutableBucket(band.id, band.label));
  }

  // Aggregate by category (all difficulties & comparable difficulty scope)
  // Note: Multi-category problems are counted once per assigned category (explicitly documented).
  const categoryAllBuckets = new Map<string, MutableBucket>();
  const categoryScopedBuckets = new Map<string, MutableBucket>();
  const tagScopedBuckets = new Map<string, MutableBucket>();

  for (const cat of catalog.categories) {
    categoryAllBuckets.set(cat.id, createMutableBucket(cat.id, cat.labelJa));
    categoryScopedBuckets.set(cat.id, createMutableBucket(cat.id, cat.labelJa));
  }

  for (const perf of problemPerformances.values()) {
    const diff = perf.problem.displayDifficulty;
    const band = getDifficultyBand(diff);
    if (band) {
      addPerformanceToBucket(bandBuckets.get(band.id)!, perf);
    }

    const inScope =
      comparableScope === null ||
      (diff !== null &&
        diff >= comparableScope.minDisplayDifficulty &&
        diff <= comparableScope.maxDisplayDifficulty);

    for (const catId of perf.problem.categories) {
      let allBucket = categoryAllBuckets.get(catId);
      if (!allBucket) {
        allBucket = createMutableBucket(catId, catId);
        categoryAllBuckets.set(catId, allBucket);
      }
      addPerformanceToBucket(allBucket, perf);

      if (inScope) {
        let scopedBucket = categoryScopedBuckets.get(catId);
        if (!scopedBucket) {
          scopedBucket = createMutableBucket(catId, catId);
          categoryScopedBuckets.set(catId, scopedBucket);
        }
        addPerformanceToBucket(scopedBucket, perf);
      }
    }

    if (inScope) {
      for (const tagId of perf.problem.tagIds) {
        let tagBucket = tagScopedBuckets.get(tagId);
        if (!tagBucket) {
          const labelJa = catalog.tags[tagId]?.labelJa ?? tagId;
          tagBucket = createMutableBucket(tagId, labelJa);
          tagScopedBuckets.set(tagId, tagBucket);
        }
        addPerformanceToBucket(tagBucket, perf);
      }
    }
  }

  // Build learning history (problem-level, newest first, JST)
  const learningHistory: LearningHistoryItem[] = [];
  const dailyMap = new Map<
    string,
    {
      solvedCount: number;
      attemptedCount: number;
      contestAcCount: number;
      practiceOrUpsolveAcCount: number;
      categories: Set<string>;
    }
  >();

  for (const perf of problemPerformances.values()) {
    if (perf.status === 'unsubmitted') continue;
    const activityEpoch =
      perf.firstAcEpochSecond ?? perf.latestSubmissionEpochSecond ?? perf.firstAttemptEpochSecond;
    if (activityEpoch === null) continue;

    const dateJst = formatDateJst(activityEpoch);
    learningHistory.push({
      problemId: perf.problem.problemId,
      contestName: perf.problem.contestName,
      problemIndex: perf.problem.problemIndex,
      title: perf.problem.title,
      officialUrl: perf.problem.officialUrl,
      displayDifficulty: perf.problem.displayDifficulty,
      categories: perf.problem.categories,
      tagIds: perf.problem.tagIds,
      status: perf.status,
      totalSubmissions: perf.totalSubmissions,
      nonAcBeforeFirstAc: perf.nonAcBeforeFirstAc,
      activityEpochSecond: activityEpoch,
      dateJst,
      dateTimeJst: formatDateTimeJst(activityEpoch),
    });

    let day = dailyMap.get(dateJst);
    if (!day) {
      day = {
        solvedCount: 0,
        attemptedCount: 0,
        contestAcCount: 0,
        practiceOrUpsolveAcCount: 0,
        categories: new Set<string>(),
      };
      dailyMap.set(dateJst, day);
    }
    day.attemptedCount += 1;
    if (perf.status === 'contest_ac') {
      day.solvedCount += 1;
      day.contestAcCount += 1;
    } else if (perf.status === 'upsolve_ac' || perf.status === 'practice_ac') {
      day.solvedCount += 1;
      day.practiceOrUpsolveAcCount += 1;
    }
    for (const cat of perf.problem.categories) {
      day.categories.add(cat);
    }
  }

  learningHistory.sort((a, b) => b.activityEpochSecond - a.activityEpochSecond);

  const dailyHistory: DailyLearningSummary[] = Array.from(dailyMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dateJst, stats]) => ({
      dateJst,
      solvedCount: stats.solvedCount,
      attemptedCount: stats.attemptedCount,
      contestAcCount: stats.contestAcCount,
      practiceOrUpsolveAcCount: stats.practiceOrUpsolveAcCount,
      categories: Array.from(stats.categories),
    }));

  const sortBuckets = (buckets: Iterable<MutableBucket>): PerformanceBucket[] =>
    Array.from(buckets)
      .map(finalizeBucket)
      .sort((a, b) => b.attemptedCount - a.attemptedCount || b.catalogCount - a.catalogCount);

  return {
    totalSubmissions: sortedSubs.length,
    matchedSubmissions,
    unmatchedSubmissions,
    catalogTotalProblems: catalog.problems.length,
    excludedThirdPartyCount: catalog.meta.excludedThirdPartyCount,
    missingDifficultyCount: catalog.meta.missingDifficultyCount,
    estimatedRating,
    effectiveRating,
    comparableScope,
    overall: {
      attemptedCount,
      solvedCount,
      contestAcCount,
      upsolveAcCount,
      practiceAcCount,
      unsolvedCount,
      participatedContestCount: participatedContestsAll.size,
    },
    problemPerformances,
    byDifficultyBand: Array.from(bandBuckets.values()).map(finalizeBucket),
    byCategoryAll: sortBuckets(categoryAllBuckets.values()),
    byCategoryScoped: sortBuckets(categoryScopedBuckets.values()),
    byTagScoped: sortBuckets(tagScopedBuckets.values()).filter((t) => t.attemptedCount > 0),
    learningHistory,
    dailyHistory,
  };
}

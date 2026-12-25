import type { CachedSubmission, CatalogProblem, ContestInfo } from '../../types';
import { isInContestWindow } from '../analyze';
import type { Attempt, StudyData } from '../study';
import { CLASSIFICATION_WEIGHTS, SCORE_MAX_CAP } from './benchmarks';
import type {
  EvaluatedProblemRecord,
  EvaluationEvidence,
  TagInclusionMode,
  TargetBenchmarkConfig,
} from './types';

export function clampScore(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(SCORE_MAX_CAP, Math.round(raw)));
}

export function formatPct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '未計測';
  return `${Math.round(ratio * 100)}%`;
}

export function makeEvidence(
  id: string,
  label: string,
  value: string,
  basis: 'observed' | 'inferred',
  detail: string,
): EvaluationEvidence {
  return { id, label, value, basis, detail };
}

/**
 * Difficulty relevance weight relative to target rating.
 * Prevents grinding hundreds of trivial problems far below target from inflating scores.
 */
export function computeDifficultyRelevance(
  displayDifficulty: number | null,
  benchmark: TargetBenchmarkConfig,
): number {
  if (displayDifficulty === null || !Number.isFinite(displayDifficulty)) {
    return 0;
  }
  if (displayDifficulty >= benchmark.targetRating) {
    return 1.25;
  }
  if (displayDifficulty >= benchmark.difficultyCoreMin) {
    return 1.0;
  }
  if (displayDifficulty >= benchmark.difficultyFloor) {
    return 0.55;
  }
  return 0.15;
}

const WA_RE_RESULTS = new Set(['WA', 'RE', 'OLE', 'CE']);
const TLE_MLE_RESULTS = new Set(['TLE', 'MLE']);

/**
 * Build deterministic per-problem evaluation records from catalog, submissions, contests, and studyData.
 * - Deduplicates submissions by submissionId.
 * - Deduplicates multiple ACs on the same problem into one problem record (anti-inflation).
 * - Tracks spaced re-ACs separately for reproducibility without double-counting AC totals.
 */
export function buildEvaluatedProblemRecords(
  problems: readonly CatalogProblem[],
  submissions: readonly CachedSubmission[],
  contests: readonly ContestInfo[],
  studyData: StudyData | null | undefined,
  benchmark: TargetBenchmarkConfig,
  tagMode: TagInclusionMode,
): EvaluatedProblemRecord[] {
  const contestById = new Map<string, ContestInfo>();
  for (const c of contests) {
    contestById.set(c.id.toLowerCase(), c);
  }

  // Deduplicate by submissionId & sort deterministically
  const uniqueSubs = new Map<number, CachedSubmission>();
  for (const sub of submissions) {
    uniqueSubs.set(sub.submissionId, sub);
  }
  const sortedSubs = Array.from(uniqueSubs.values()).sort((a, b) =>
    a.epochSecond !== b.epochSecond
      ? a.epochSecond - b.epochSecond
      : a.submissionId - b.submissionId,
  );

  const subsByProblem = new Map<string, CachedSubmission[]>();
  for (const sub of sortedSubs) {
    const arr = subsByProblem.get(sub.problemId);
    if (arr) arr.push(sub);
    else subsByProblem.set(sub.problemId, [sub]);
  }

  // Index manual attempts per problem (chronological, excluding legacy_solved)
  const attemptsByProblem = new Map<string, Attempt[]>();
  if (studyData?.attempts) {
    const sortedAttempts = [...studyData.attempts]
      .filter((a) => a.outcome !== 'legacy_solved')
      .sort((a, b) => (a.endedAt !== b.endedAt ? a.endedAt - b.endedAt : a.id.localeCompare(b.id)));
    for (const att of sortedAttempts) {
      const arr = attemptsByProblem.get(att.problemId);
      if (arr) arr.push(att);
      else attemptsByProblem.set(att.problemId, [att]);
    }
  }

  const gapSeconds = benchmark.reproducibility.spacingGapDays * 86400;
  const weightTable = CLASSIFICATION_WEIGHTS[tagMode];

  const records: EvaluatedProblemRecord[] = [];
  for (const problem of problems) {
    const psubs = subsByProblem.get(problem.problemId) ?? [];
    const pattempts = attemptsByProblem.get(problem.problemId) ?? [];
    const contest = contestById.get(problem.contestId.toLowerCase());
    const tagWeight = weightTable[problem.classificationStatus] ?? 0;
    const diff = problem.displayDifficulty;
    const difficultyRelevance = computeDifficultyRelevance(diff, benchmark);

    let contestAttempted = false;
    let contestAc = false;
    let firstAcEpochSecond: number | null = null;
    let nonAcBefore = 0;
    let waReBefore = 0;
    let tleBefore = 0;
    let hadWaReAny = false;
    const acEpochs: number[] = [];

    for (const s of psubs) {
      const inContest = isInContestWindow(s.epochSecond, contest);
      if (inContest) contestAttempted = true;
      if (s.result === 'AC') {
        acEpochs.push(s.epochSecond);
        if (firstAcEpochSecond === null) {
          firstAcEpochSecond = s.epochSecond;
        }
        if (inContest) contestAc = true;
      } else {
        if (WA_RE_RESULTS.has(s.result)) hadWaReAny = true;
        if (firstAcEpochSecond === null) {
          nonAcBefore += 1;
          if (WA_RE_RESULTS.has(s.result)) waReBefore += 1;
          if (TLE_MLE_RESULTS.has(s.result)) tleBefore += 1;
        }
      }
    }

    const publicAc = firstAcEpochSecond !== null;
    const firstSubmissionAc = psubs.length > 0 && psubs[0]!.result === 'AC';
    const hasSpacedReAc =
      firstAcEpochSecond !== null &&
      acEpochs.some((ep) => ep - firstAcEpochSecond >= gapSeconds);

    const manualFirstOutcome =
      pattempts.length > 0
        ? (pattempts[0]!.outcome as 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved')
        : null;
    const manualReviewOutcomes = pattempts
      .filter((a) => a.mode === 'review')
      .map((a) => a.outcome as 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved');
    const manualAc = pattempts.some((a) => a.outcome !== 'unresolved');

    // Role-separated tags: mainTagIds + auxTagIds represent required combination;
    // altTagIds are alternative solutions and are STRICTLY excluded from multi-technique detection.
    const hasRoleSeparatedTags =
      Array.isArray(problem.mainTagIds) &&
      Array.isArray(problem.auxTagIds) &&
      (problem.mainTagIds.length > 0 || problem.auxTagIds.length > 0);
    const combinedMainAux = hasRoleSeparatedTags
      ? new Set([...(problem.mainTagIds ?? []), ...(problem.auxTagIds ?? [])]).size
      : 0;
    const hasConfirmedMultiTechnique = hasRoleSeparatedTags && combinedMainAux >= 2;

    records.push({
      problem,
      tagWeight,
      difficulty: diff,
      difficultyRelevance,
      attemptedPublic: psubs.length > 0,
      publicAc,
      contestAttempted,
      contestAc,
      firstSubmissionAc,
      nonAcBeforeFirstAc: publicAc ? nonAcBefore : null,
      waReBeforeFirstAc: publicAc ? waReBefore : null,
      tleBeforeFirstAc: publicAc ? tleBefore : null,
      unsolvedWithWaRe: psubs.length > 0 && !publicAc && hadWaReAny,
      firstAcEpochSecond,
      hasSpacedReAc,
      acEpochs,
      manualFirstOutcome,
      manualReviewOutcomes,
      anyAc: publicAc || manualAc,
      hasConfirmedMultiTechnique,
      hasRoleSeparatedTags,
    });
  }

  return records;
}

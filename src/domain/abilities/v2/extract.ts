import type { CachedSubmission, CatalogProblem, ContestInfo } from '../../../types';
import { isInContestWindow } from '../../analyze';
import type { Attempt, StudyData } from '../../study';
import { CLASSIFICATION_WEIGHTS } from '../benchmarks';
import {
  ELEMENTARY_SCAFFOLD_TAGS,
  pairKey,
  STANDARD_CONSTITUENT_PAIRS,
  V2_CONFIG,
} from './config';
import type { ExtractedProblemEvidence, TagInclusionMode } from './types';

const WA_RE_RESULTS = new Set(['WA', 'RE', 'OLE', 'CE']);
const TLE_MLE_RESULTS = new Set(['TLE', 'MLE']);

/**
 * Determine whether a problem's role-separated main+aux tags represent an
 * independent multi-technique combination (excluding altTagIds, elementary scaffolding,
 * and standard single-technique constituent pairs like bfs+shortest_path or dp+knapsack).
 */
export function detectIndependentMultiTechnique(problem: CatalogProblem): {
  hasRoleSeparatedTags: boolean;
  isIndependentMultiTechnique: boolean;
  independentTechniqueTags: string[];
} {
  const mainTags = Array.isArray(problem.mainTagIds) ? problem.mainTagIds : [];
  const auxTags = Array.isArray(problem.auxTagIds) ? problem.auxTagIds : [];
  const hasRoleSeparatedTags = mainTags.length > 0 || auxTags.length > 0;

  if (!hasRoleSeparatedTags) {
    return {
      hasRoleSeparatedTags: false,
      isIndependentMultiTechnique: false,
      independentTechniqueTags: [],
    };
  }

  const combined = Array.from(new Set([...mainTags, ...auxTags]));
  const substantive = combined.filter((t) => !ELEMENTARY_SCAFFOLD_TAGS.has(t));

  if (substantive.length < 2) {
    return {
      hasRoleSeparatedTags: true,
      isIndependentMultiTechnique: false,
      independentTechniqueTags: substantive,
    };
  }

  // Check whether there exists at least one pair of substantive tags that is NOT a standard constituent pair
  let hasIndependentPair = false;
  for (let i = 0; i < substantive.length; i++) {
    for (let j = i + 1; j < substantive.length; j++) {
      if (!STANDARD_CONSTITUENT_PAIRS.has(pairKey(substantive[i]!, substantive[j]!))) {
        hasIndependentPair = true;
        break;
      }
    }
    if (hasIndependentPair) break;
  }

  return {
    hasRoleSeparatedTags: true,
    isIndependentMultiTechnique: hasIndependentPair,
    independentTechniqueTags: substantive,
  };
}

/**
 * Stage 1: Extract target-independent per-problem evidence records.
 * Strictly deduplicates submission IDs and per-problem ACs.
 */
export function extractProblemEvidence(
  problems: readonly CatalogProblem[],
  submissions: readonly CachedSubmission[],
  contests: readonly ContestInfo[],
  studyData: StudyData | null | undefined,
  participatedContestIds: readonly string[] | null | undefined,
  tagMode: TagInclusionMode,
): {
  records: ExtractedProblemEvidence[];
  uniqueSubmissionsCount: number;
  nonCatalogAcIds: Set<string>;
} {
  const contestById = new Map<string, ContestInfo>();
  for (const c of contests) {
    contestById.set(c.id.toLowerCase(), c);
  }

  // Deduplicate submissions by submissionId and sort chronologically
  const uniqueSubs = new Map<number, CachedSubmission>();
  for (const sub of submissions) {
    uniqueSubs.set(sub.submissionId, sub);
  }
  const sortedSubs = Array.from(uniqueSubs.values()).sort((a, b) =>
    a.epochSecond !== b.epochSecond
      ? a.epochSecond - b.epochSecond
      : a.submissionId - b.submissionId,
  );

  const catalogIds = new Set(problems.map((p) => p.problemId));
  const subsByProblem = new Map<string, CachedSubmission[]>();
  const inferredParticipatedContests = new Set<string>();
  const nonCatalogAcIds = new Set<string>();

  for (const sub of sortedSubs) {
    const cid = sub.contestId.toLowerCase();
    const contest = contestById.get(cid);
    if (isInContestWindow(sub.epochSecond, contest)) {
      inferredParticipatedContests.add(cid);
    }

    if (catalogIds.has(sub.problemId)) {
      const arr = subsByProblem.get(sub.problemId);
      if (arr) arr.push(sub);
      else subsByProblem.set(sub.problemId, [sub]);
    } else if (sub.result === 'AC') {
      nonCatalogAcIds.add(sub.problemId);
    }
  }

  const participatedSet = new Set<string>(inferredParticipatedContests);
  if (participatedContestIds) {
    for (const cid of participatedContestIds) {
      participatedSet.add(cid.toLowerCase());
    }
  }

  // Index manual study attempts per problem (excluding legacy_solved)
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

  const weightTable = CLASSIFICATION_WEIGHTS[tagMode];
  const gapSeconds = V2_CONFIG.reproducibility.spacingGapDays * 86400;
  const records: ExtractedProblemEvidence[] = [];

  for (const problem of problems) {
    const psubs = subsByProblem.get(problem.problemId) ?? [];
    const pattempts = attemptsByProblem.get(problem.problemId) ?? [];
    const contestKey = problem.contestId.toLowerCase();
    const contest = contestById.get(contestKey);
    const tagWeight = weightTable[problem.classificationStatus] ?? 0;

    let contestAttempted = false;
    let contestAc = false;
    let firstAcEpochSecond: number | null = null;
    let nonAcBefore = 0;
    let waReBefore = 0;
    let tleMleBefore = 0;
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
      } else if (firstAcEpochSecond === null) {
        nonAcBefore += 1;
        if (WA_RE_RESULTS.has(s.result)) waReBefore += 1;
        if (TLE_MLE_RESULTS.has(s.result)) tleMleBefore += 1;
      }
    }

    const publicAc = firstAcEpochSecond !== null;
    const firstSubmissionAc = psubs.length > 0 && psubs[0]!.result === 'AC';
    const hasSpacedSameProblemReAc =
      firstAcEpochSecond !== null &&
      acEpochs.some((ep) => ep - firstAcEpochSecond >= gapSeconds);

    const manualFirst = pattempts[0] ?? null;
    const manualFirstOutcome = manualFirst
      ? (manualFirst.outcome as 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved')
      : null;
    const manualFirstEpochSecond = manualFirst ? Math.floor(manualFirst.endedAt / 1000) : null;
    const manualReviews = pattempts
      .filter((a) => a.mode === 'review')
      .map((a) => ({
        outcome: a.outcome as 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved',
        epochSecond: Math.floor(a.endedAt / 1000),
      }));
    const manualAc = pattempts.some((a) => a.outcome !== 'unresolved');

    const latestSubmissionEpochSecond =
      psubs.length > 0 ? psubs[psubs.length - 1]!.epochSecond : null;
    const activityEpochSecond =
      firstAcEpochSecond ??
      latestSubmissionEpochSecond ??
      manualFirstEpochSecond;

    const multiTech = detectIndependentMultiTechnique(problem);
    // Specific non-elementary tags for cross-problem reproducibility (excludes altTagIds when role-separated)
    const reproTagSource = multiTech.hasRoleSeparatedTags
      ? Array.from(new Set([...(problem.mainTagIds ?? []), ...(problem.auxTagIds ?? [])]))
      : problem.tagIds;
    const specificReproTags = reproTagSource.filter((t) => !ELEMENTARY_SCAFFOLD_TAGS.has(t));

    records.push({
      problem,
      tagWeight,
      difficulty: problem.displayDifficulty,
      attemptedPublic: psubs.length > 0,
      publicAc,
      contestAttempted,
      contestAc,
      contestParticipated: participatedSet.has(contestKey),
      firstSubmissionAc,
      nonAcBeforeFirstAc: publicAc ? nonAcBefore : null,
      waReBeforeFirstAc: publicAc ? waReBefore : null,
      tleMleBeforeFirstAc: publicAc ? tleMleBefore : null,
      firstAttemptEpochSecond: psubs.length > 0 ? psubs[0]!.epochSecond : null,
      firstAcEpochSecond,
      latestSubmissionEpochSecond,
      acEpochs,
      hasSpacedSameProblemReAc,
      manualFirstOutcome,
      manualFirstEpochSecond,
      manualReviews,
      anyAc: publicAc || manualAc,
      activityEpochSecond,
      hasRoleSeparatedTags: multiTech.hasRoleSeparatedTags,
      isIndependentMultiTechnique: multiTech.isIndependentMultiTechnique,
      independentTechniqueTags: multiTech.independentTechniqueTags,
      specificReproTags,
    });
  }

  return {
    records,
    uniqueSubmissionsCount: sortedSubs.length,
    nonCatalogAcIds,
  };
}

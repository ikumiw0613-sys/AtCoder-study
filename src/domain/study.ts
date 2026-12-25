import type { CatalogProblem, ContestInfo, CachedSubmission } from '../types';
import type { ConfirmedMethods } from './codeMethods';
import type { AlgorithmId } from './taxonomy';
import { mapCatalogTags } from './taxonomy';

export type Mode = 'normal' | 'review' | 'focus';
export type Outcome = 'self_ac' | 'hint_ac' | 'editorial_ac' | 'unresolved' | 'legacy_solved';
export const OUTCOMES = {
  self_ac: '自力AC',
  hint_ac: 'ヒントAC',
  editorial_ac: '解説AC',
  unresolved: '未解決',
  legacy_solved: '旧記録：解答済み（自力不明）',
} as const;
export interface Attempt {
  id: string;
  problemId: string;
  mode: Mode;
  startedAt: number;
  endedAt: number;
  outcome: Outcome;
  elapsedMs: number;
  obstacle: string | null;
  expectedSeconds?: number | null;
  ratingForEstimate?: number | null;
  methods?: ConfirmedMethods;
}
export interface Timer {
  ms: number;
  start: number | null;
  expected: number | null;
  rating: number | null;
}
export interface Pending {
  id: string;
  startedAt: number;
  timer: Timer;
  mode?: Mode;
}
export interface LocalRecord {
  saved: boolean;
  status: 'todo' | 'solved' | 'review';
  pending?: Pending;
  reviewAt?: number | null;
}
export interface ImportedProblem {
  problemId: string;
  contestId: string;
  officialUrl: string;
  title: string;
  code: string;
  tagIds: string[];
  difficulty: string;
}
export interface LegacyAc {
  problemId: string;
  epochSecond: number | null;
  submissionId: string | null;
  contestId: string | null;
}
export interface StudyData {
  legacySync?: { userId: string; checkedAt: number | null; accepted: LegacyAc[] };
  schemaVersion: 2;
  attempts: Attempt[];
  records: Record<string, LocalRecord>;
  shown: Record<string, number>;
  imports: ImportedProblem[];
  rating: number | null;
  lastChange: { problemId: string; outcome: Outcome; at: number; repeated: boolean } | null;
}
export const emptyStudy = (): StudyData => ({
  schemaVersion: 2,
  attempts: [],
  records: {},
  shown: {},
  imports: [],
  rating: null,
  lastChange: null,
});
export const emptyRecord = (): LocalRecord => ({ saved: false, status: 'todo' });
export const nowTimer = (): Timer => ({ ms: 0, start: null, expected: null, rating: null });
export function officialTask(url: string) {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/^\/contests\/([a-z0-9_-]+)\/tasks\/([a-z0-9_-]+)\/?$/i);
    if (u.origin !== 'https://atcoder.jp' || u.username || u.password || !m || !m[1] || !m[2])
      return null;
    return {
      contestId: m[1],
      problemId: m[2],
      officialUrl: 'https://atcoder.jp/contests/' + m[1] + '/tasks/' + m[2],
    };
  } catch {
    return null;
  }
}
export function toBlindProblem(p: CatalogProblem) {
  const task = officialTask(p.officialUrl);
  return {
    problemId: p.problemId,
    code: p.contestName + ' ' + p.problemIndex,
    title: p.title,
    difficulty: p.displayDifficulty,
    officialUrl: task?.problemId === p.problemId ? task.officialUrl : null,
  };
}
export type BlindProblem = ReturnType<typeof toBlindProblem>;
export function ended(p: CatalogProblem, contests: readonly ContestInfo[], now = Date.now()) {
  const c = contests.find((c) => c.id === p.contestId);
  return (
    !!c &&
    Number.isFinite(c.startEpochSecond) &&
    c.durationSecond > 0 &&
    (c.startEpochSecond + c.durationSecond) * 1000 <= now
  );
}
export function elapsed(timer: Timer, now = Date.now()) {
  return Math.max(0, timer.ms) + (timer.start === null ? 0 : Math.max(0, now - timer.start));
}
export function getRecord(data: StudyData, id: string): LocalRecord {
  return Object.hasOwn(data.records, id) ? data.records[id]! : emptyRecord();
}
export function patchRecord(data: StudyData, id: string, patch: Partial<LocalRecord>): StudyData {
  return { ...data, records: { ...data.records, [id]: { ...getRecord(data, id), ...patch } } };
}
export function markShown(data: StudyData, id: string, now = Date.now()): StudyData {
  return { ...data, shown: { ...data.shown, [id]: now } };
}
export function startAttempt(
  data: StudyData,
  id: string,
  now = Date.now(),
  mode: Mode = 'normal',
): StudyData {
  const old = getRecord(data, id);
  // Persist that an attempt used explicit focus, but never persist the disclosed label.
  // The user may resume a focused attempt blindly; its historical mode must remain honest.
  if (old.pending) {
    if (mode === 'focus' && old.pending.mode !== 'focus')
      return patchRecord(data, id, { pending: { ...old.pending, mode: 'focus' } });
    return data;
  }
  return patchRecord(data, id, {
    pending: { id: crypto.randomUUID(), startedAt: now, timer: nowTimer(), mode },
  });
}
export function completeAttempt(
  data: StudyData,
  id: string,
  mode: Mode,
  outcome: Exclude<Outcome, 'legacy_solved'>,
  obstacle: string | null,
  now = Date.now(),
): StudyData {
  const record = getRecord(data, id),
    pending = record.pending;
  if (!pending || data.attempts.some((a) => a.id === pending.id)) return data;
  const prior = data.attempts.some((a) => a.problemId === id);
  const attempt: Attempt = {
    id: pending.id,
    problemId: id,
    mode: pending.mode ?? mode,
    outcome,
    obstacle,
    startedAt: pending.startedAt,
    endedAt: now,
    elapsedMs: elapsed(pending.timer, now),
    expectedSeconds: pending.timer.expected,
    ratingForEstimate: pending.timer.rating,
  };
  const days =
    outcome === 'editorial_ac'
      ? 1
      : outcome === 'hint_ac'
        ? 3
        : outcome === 'unresolved'
          ? 1
          : null;
  const updated = patchRecord(data, id, {
    pending: undefined,
    status: days === null ? 'solved' : 'review',
    reviewAt: days === null ? null : now + days * 86400000,
  });
  return {
    ...updated,
    attempts: [...data.attempts, attempt],
    lastChange: { problemId: id, outcome, at: now, repeated: prior },
  };
}
export function summarize(
  problems: readonly CatalogProblem[],
  data: StudyData,
  submissions: readonly CachedSubmission[],
  syncComplete: boolean,
  legacyAc: ReadonlySet<string> = new Set(),
) {
  const scope = new Set(problems.map((p) => p.problemId));
  const publicAc = new Set([...legacyAc].filter((x) => scope.has(x))),
    attempted = new Set<string>(),
    manualAc = new Set<string>();
  for (const s of submissions) {
    if (!scope.has(s.problemId)) continue;
    attempted.add(s.problemId);
    if (s.result === 'AC') publicAc.add(s.problemId);
  }
  for (const a of data.attempts) {
    if (!scope.has(a.problemId)) continue;
    attempted.add(a.problemId);
    if (a.outcome !== 'unresolved') manualAc.add(a.problemId);
  }
  for (const [id, r] of Object.entries(data.records)) {
    if (!scope.has(id)) continue;
    if (r.pending || r.status === 'review' || r.status === 'solved') attempted.add(id);
    if (r.status === 'solved') manualAc.add(id);
  }
  const solved = new Set([...publicAc, ...manualAc]);
  // A legacy AC-only import is not a denominator for prior challenges. Current manual-only sessions can still be counted.
  const enough = legacyAc.size === 0 || syncComplete;
  const knownOutcome = data.attempts
    .filter((a) => scope.has(a.problemId) && a.outcome !== 'legacy_solved')
    .sort((a, b) => a.endedAt - b.endedAt);
  const first = new Map<string, Attempt>();
  for (const a of knownOutcome) if (!first.has(a.problemId)) first.set(a.problemId, a);
  const self = [...first.values()].filter((a) => a.outcome === 'self_ac').length;
  return {
    total: scope.size,
    publicAc,
    manualAc,
    solved,
    attempted,
    completion: scope.size ? solved.size / scope.size : null,
    attemptedRate:
      enough && attempted.size > 0
        ? [...solved].filter((id) => attempted.has(id)).length / attempted.size
        : null,
    selfRate: first.size ? self / first.size : null,
    selfCount: self,
    knownFirstCount: first.size,
  };
}
export type StudySummary = ReturnType<typeof summarize>;
export function reviewProblems(
  problems: readonly CatalogProblem[],
  data: StudyData,
  now = Date.now(),
  dueOnly = false,
) {
  return problems
    .filter((p) => {
      const r = getRecord(data, p.problemId);
      return r.status === 'review' && (!dueOnly || !r.reviewAt || r.reviewAt <= now);
    })
    .sort(
      (a, b) =>
        (getRecord(data, a.problemId).reviewAt ?? 0) - (getRecord(data, b.problemId).reviewAt ?? 0),
    );
}
/**
 * 結果をまだ記録していない演習を、始めたのが新しい順に返す。
 * 手動で解答済みにした問題と、旧形式から移行しただけの未計測タイマーは除く。
 */
export function unfinishedProblems(
  problems: readonly CatalogProblem[],
  contests: readonly ContestInfo[],
  data: StudyData,
  now = Date.now(),
) {
  const startedAt = (p: CatalogProblem) => getRecord(data, p.problemId).pending?.startedAt ?? 0;
  return problems
    .filter((p) => {
      const { pending, status } = getRecord(data, p.problemId);
      return (
        !!pending &&
        status !== 'solved' &&
        (pending.startedAt > 0 || elapsed(pending.timer, now) > 0) &&
        ended(p, contests, now)
      );
    })
    .sort((a, b) => startedAt(b) - startedAt(a) || a.problemId.localeCompare(b.problemId));
}
export function chooseProblem(
  problems: readonly CatalogProblem[],
  contests: readonly ContestInfo[],
  data: StudyData,
  solved: ReadonlySet<string>,
  rating: number | null,
  focus: AlgorithmId | null = null,
  now = Date.now(),
) {
  const recent = now - 86400000;
  const endedIds = new Set(
    contests
      .filter(
        (c) =>
          Number.isFinite(c.startEpochSecond) &&
          c.durationSecond > 0 &&
          (c.startEpochSecond + c.durationSecond) * 1000 <= now,
      )
      .map((c) => c.id),
  );
  const candidates = problems.filter(
    (p) =>
      endedIds.has(p.contestId) &&
      !solved.has(p.problemId) &&
      getRecord(data, p.problemId).status !== 'review' &&
      (!Object.hasOwn(data.shown, p.problemId) || data.shown[p.problemId]! < recent) &&
      (!focus ||
        (p.classificationStatus === 'editorial_verified' &&
          mapCatalogTags(p.tagIds).mapped.includes(focus))),
  );
  const target = rating ?? 600;
  return (
    candidates.sort(
      (a, b) =>
        Math.abs((a.displayDifficulty ?? target + 1500) - target) -
          Math.abs((b.displayDifficulty ?? target + 1500) - target) ||
        a.problemId.localeCompare(b.problemId),
    )[0] ?? null
  );
}
export function safePrompt(p: BlindProblem, context: string, level: 1 | 2, showNumber = false) {
  return [
    '競技プログラミングの学習を日本語で助けてください。',
    p.code + (showNumber ? '' : ' ' + p.title),
    p.officialUrl ?? '',
    '問題文が確認できなければ推測せず尋ねてください。',
    level === 1
      ? '次に考えるための問いを一つだけ出して返答を待ってください。'
      : '考察の方向を一つ示し、私の返答を待ってください。',
    '手法名・解法・実装例はまだ伏せてください。',
    context ? '私の考察（必要な範囲だけ）:\n' + context : '',
  ]
    .filter(Boolean)
    .join('\n');
}

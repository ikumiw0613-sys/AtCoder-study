import { isConfirmedMethods } from '../domain/codeMethods';
import type { StorageLike } from './storage';
import {
  emptyStudy,
  emptyRecord,
  officialTask,
  nowTimer,
  type StudyData,
  type ImportedProblem,
  type LocalRecord,
  type Timer,
  type LegacyAc,
} from '../domain/study';
const LEGACY = 'algonote.atcoder.v1',
  LEGACY_RATING = 'algonote.rating';
export function studyKey(userId: string | null) {
  return (
    'algonote:v2:study:' +
    (userId ? 'user:' + encodeURIComponent(userId.trim().toLowerCase()) : 'guest')
  );
}
function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
const obj = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const validString = (x: unknown): x is string => typeof x === 'string';
function legacyRead(storage: StorageLike) {
  const raw = storage.getItem(LEGACY);
  const legacy = raw ? obj(JSON.parse(raw)) : {};
  return legacy;
}
export function normalizeImported(item: unknown): ImportedProblem | null {
  const x = obj(item);
  const url =
    typeof x.url === 'string' ? x.url : typeof x.officialUrl === 'string' ? x.officialUrl : '';
  const embedded = url.match(/https:\/\/[^\s)<>]+/)?.[0] ?? url;
  const task = officialTask(embedded);
  if (!task) return null;
  let tags = x.tags ?? x.tagIds;
  if (typeof tags === 'string') tags = tags.split(/[/、|;]/);
  return {
    ...task,
    title: typeof x.title === 'string' ? x.title : task.problemId,
    code: typeof x.code === 'string' ? x.code : task.problemId,
    tagIds: Array.isArray(tags) ? tags.filter(validString) : [],
    difficulty:
      typeof x.difficulty === 'string' || finite(x.difficulty) ? String(x.difficulty) : '',
  };
}
export function mergeImports(existing: ImportedProblem[], input: unknown[]): ImportedProblem[] {
  const byUrl = new Map(existing.map((p) => [p.officialUrl, p]));
  for (const item of input) {
    const p = normalizeImported(item);
    if (!p) throw new Error('AtCoder公式問題URLを確認してください');
    byUrl.set(p.officialUrl, p);
  }
  return Array.from(byUrl.values());
}
function legacyMigrate(storage: StorageLike): StudyData {
  const legacy = legacyRead(storage),
    data = emptyStudy();
  if (Array.isArray(legacy.problems))
    data.imports = legacy.problems
      .map(normalizeImported)
      .filter((p): p is ImportedProblem => p !== null);
  const r = storage.getItem(LEGACY_RATING);
  if (r && finite(Number(r)) && Number(r) > 0) data.rating = Number(r);
  for (const [url, v] of Object.entries(obj(legacy.records))) {
    const p = officialTask(url);
    if (!p) continue;
    const old = obj(v),
      t = obj(old.timer);
    const record: LocalRecord = {
      ...emptyRecord(),
      saved: old.saved === true,
      status: old.status === 'review' ? 'review' : old.status === 'solved' ? 'solved' : 'todo',
    };
    if (Object.keys(t).length) {
      const timer: Timer = {
        ...nowTimer(),
        ms: finite(t.ms) ? Math.max(0, t.ms) : 0,
        start: finite(t.start) ? t.start : null,
        expected: finite(t.expected) ? t.expected : null,
        rating: finite(t.rating) ? t.rating : null,
      };
      record.pending = { id: 'legacy:' + p.problemId, startedAt: timer.start ?? 0, timer };
    }
    data.records[p.problemId] = record;
    if (!data.imports.some((x) => x.problemId === p.problemId))
      data.imports.push({
        ...p,
        title: p.problemId,
        code: p.problemId,
        tagIds: [],
        difficulty: '',
      });
    // Old records do not establish self-AC or an account owner.
  }
  return data;
}
export interface StudyLoad {
  data: StudyData;
  warning: string | null;
  writable: boolean;
  migrated: boolean;
}
export function loadStudy(
  userId: string | null,
  storage: StorageLike | null = browserStorage(),
): StudyLoad {
  if (!storage)
    return {
      data: emptyStudy(),
      warning: '保存領域を利用できません。記録は未保存です。',
      writable: false,
      migrated: false,
    };
  try {
    const raw = storage.getItem(studyKey(userId));
    if (raw) {
      const x = obj(JSON.parse(raw));
      if (
        x.schemaVersion !== 2 ||
        !Array.isArray(x.attempts) ||
        !x.records ||
        typeof x.records !== 'object' ||
        Array.isArray(x.records) ||
        !x.shown ||
        typeof x.shown !== 'object' ||
        !Array.isArray(x.imports)
      )
        throw new Error('invalid study state');
      for (const record of Object.values(obj(x.records))) {
        const r = obj(record);
        if (
          typeof r.saved !== 'boolean' ||
          !['todo', 'solved', 'review'].includes(String(r.status))
        )
          throw new Error('invalid record');
        if (r.pending) {
          const p = obj(r.pending),
            t = obj(p.timer);
          if (
            !validString(p.id) ||
            !finite(p.startedAt) ||
            !finite(t.ms) ||
            (t.start !== null && !finite(t.start))
          )
            throw new Error('invalid timer');
        }
      }
      if (
        x.attempts.some((v) => {
          const a = obj(v);
          return (
            !validString(a.id) ||
            !validString(a.problemId) ||
            !finite(a.endedAt) ||
            !finite(a.startedAt) ||
            !finite(a.elapsedMs) ||
            !['normal', 'review', 'focus'].includes(String(a.mode)) ||
            !['self_ac', 'hint_ac', 'editorial_ac', 'unresolved', 'legacy_solved'].includes(
              String(a.outcome),
            ) ||
            (a.methods !== undefined &&
              !isConfirmedMethods({ id: a.id, problemId: a.problemId }, a.methods))
          );
        })
      )
        throw new Error('invalid attempt');
      if (x.legacySync) {
        const l = obj(x.legacySync);
        if (
          !userId ||
          typeof l.userId !== 'string' ||
          l.userId.toLowerCase() !== userId.toLowerCase() ||
          !Array.isArray(l.accepted) ||
          l.accepted.some((v) => typeof obj(v).problemId !== 'string')
        )
          throw new Error('legacy owner mismatch');
      }
      if (x.imports.some((v) => normalizeImported(v) === null))
        throw new Error('invalid imported problem');
      return { data: x as unknown as StudyData, warning: null, writable: true, migrated: false };
    }
    const data = userId ? emptyStudy() : legacyMigrate(storage);
    if (userId) {
      const sync = obj(legacyRead(storage).synced);
      if (typeof sync.user === 'string' && sync.user.toLowerCase() === userId.toLowerCase()) {
        const accepted: LegacyAc[] = Object.entries(obj(sync.accepted))
          .filter(([id]) => /^[a-z0-9_-]+$/i.test(id))
          .map(([id, v]) => {
            const e = obj(v);
            return {
              problemId: id,
              epochSecond: finite(e.epoch_second) ? e.epoch_second : null,
              submissionId:
                finite(e.id) && Number.isSafeInteger(e.id) && e.id > 0 ? String(e.id) : null,
              contestId: validString(e.contest_id) ? e.contest_id : null,
            };
          });
        data.legacySync = {
          userId: sync.user,
          checkedAt: finite(sync.checkedAt) ? sync.checkedAt : null,
          accepted,
        };
      }
    }
    return { data, warning: null, writable: true, migrated: !userId || !!data.legacySync };
  } catch {
    return {
      data: emptyStudy(),
      warning: '保存データを読み込めません。元データを保護し、この画面からは上書きしません。',
      writable: false,
      migrated: false,
    };
  }
}
export function saveStudy(
  userId: string | null,
  data: StudyData,
  storage: StorageLike | null = browserStorage(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(studyKey(userId), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
export function legacyAcFor(
  userId: string | null,
  storage: StorageLike | null = browserStorage(),
): Set<string> {
  if (!userId || !storage) return new Set();
  try {
    const sync = obj(legacyRead(storage).synced);
    if (typeof sync.user !== 'string' || sync.user.toLowerCase() !== userId.toLowerCase())
      return new Set();
    return new Set(
      Object.entries(obj(sync.accepted))
        .filter(([, a]) => a !== null && typeof a === 'object')
        .map(([id]) => id),
    );
  } catch {
    return new Set();
  }
}
export function parseImports(text: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('取り込む問題がありません');
  if (trimmed[0] === '[' || trimmed[0] === '{') {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    const rows = obj(parsed).problems;
    if (Array.isArray(rows)) return rows;
    throw new Error('JSON配列または problems 配列を指定してください');
  }
  const lines = trimmed.split(/\r?\n/).filter((x) => x.trim() && !/^\s*\|?[\s:|-]+\|?\s*$/.test(x));
  if (lines.length < 2) throw new Error('ヘッダーと問題が必要です');
  const head = lines[0]!,
    sep = head.includes('\t') ? '\t' : head.includes('|') ? '|' : ',';
  function split(line: string) {
    if (sep === '|')
      return line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((x) => x.trim());
    const cells: string[] = [];
    let value = '',
      quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (c === '"') {
        if (quoted && line[i + 1] === '"') {
          value += '"';
          i++;
        } else quoted = !quoted;
      } else if (c === sep && !quoted) {
        cells.push(value.trim());
        value = '';
      } else value += c;
    }
    if (quoted) throw new Error('引用符が閉じていません');
    cells.push(value.trim());
    return cells;
  }
  const headers = split(head).map((x) => x.toLowerCase());
  const alias: Record<string, string> = {
    問題url: 'url',
    リンク: 'url',
    タイトル: 'title',
    タグ: 'tags',
    難易度: 'difficulty',
    problemurl: 'url',
    taskurl: 'url',
    link: 'url',
    問題リンク: 'url',
    問題名: 'title',
    label: 'title',
  };
  return lines.slice(1).map((l) => {
    const values = split(l);
    return Object.fromEntries(headers.map((h, i) => [alias[h] ?? h, values[i] ?? '']));
  });
}

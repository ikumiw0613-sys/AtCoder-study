// Fail a Vercel build before exposing any non-approved dataset.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
const root = process.argv.includes('--dist') ? 'dist' : 'public';
const folder = join(root, 'data');
const files = (await readdir(folder)).sort();
assert.deepEqual(
  files,
  ['benchmarks.json', 'contests.json', 'problems.json', 'tags.json'],
  'Unknown public data file: review redistribution before exposing it',
);
const read = async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'));
const { meta, problems } = await read('problems.json');
assert.equal(
  meta.includesThirdPartyTags,
  false,
  'Third-party classifications cannot be publicly redistributed',
);
assert.equal(meta.totalProblems, problems.length);
assert.equal(new Set(problems.map((p) => p.problemId)).size, problems.length);
const approvedFields = [
  'problemId',
  'contestId',
  'contestName',
  'problemIndex',
  'title',
  'rawDifficulty',
  'displayDifficulty',
  'classificationStatus',
  'categories',
  'tagIds',
  'mainTagIds',
  'auxTagIds',
  'altTagIds',
  'provisionalTagIds',
  'officialUrl',
];
let exclusions = 0;
for (const p of problems) {
  assert.ok(
    Object.keys(p).every((k) => approvedFields.includes(k)),
    'Unknown or private problem field',
  );
  const url = new URL(p.officialUrl);
  assert.equal(url.origin, 'https://atcoder.jp');
  assert.ok(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /^\/contests\/[a-z0-9_-]+\/tasks\/[a-z0-9_-]+$/i.test(url.pathname),
    'Invalid problem URL',
  );
  assert.notEqual(p.classificationStatus, 'third_party_provisional', 'Unapproved third-party tag');
  assert.ok(Array.isArray(p.categories) && Array.isArray(p.tagIds));
  if (p.classificationStatus === 'third_party_excluded') {
    exclusions++;
    assert.equal(p.categories.length, 0);
    assert.equal(p.tagIds.length, 0);
    assert.equal((p.mainTagIds ?? []).length, 0);
    assert.equal((p.auxTagIds ?? []).length, 0);
    assert.equal((p.altTagIds ?? []).length, 0);
    assert.equal((p.provisionalTagIds ?? []).length, 0);
  }
}
assert.equal(exclusions, meta.excludedThirdPartyCount);
const benchmark = await read('benchmarks.json');
assert.equal(
  benchmark.meta.status,
  'unavailable',
  'Review terms and real statistics before enabling comparison data',
);
assert.equal(benchmark.meta.isSynthetic, false);
assert.deepEqual(benchmark.cohorts, []);
console.log(
  `PASS public dataset (${root}): ${problems.length} problems; ${exclusions} excluded third-party classifications; no synthetic benchmarks`,
);

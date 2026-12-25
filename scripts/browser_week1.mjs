// Isolated Chromium smoke test of the built React app; no live AtCoder requests or real browser data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = path.resolve('dist');
const realCatalog = process.argv.includes('--real-catalog');
const chrome =
  process.env.CHROME_PATH ||
  (process.platform === 'win32'
    ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    : 'chromium');
const fixture = Array.from({ length: 10 }, (_, i) => ({
  problemId: 'abc001_' + i,
  contestId: 'abc001',
  contestName: 'ABC001',
  problemIndex: String(i),
  title: 'Fixture problem ' + i,
  rawDifficulty: 600 + i,
  displayDifficulty: 600 + i,
  classificationStatus: 'editorial_verified',
  categories: ['SECRET_CATEGORY'],
  tagIds: ['bfs', 'SECRET_UNIQUE_ALGORITHM'],
  officialUrl: 'https://atcoder.jp/contests/abc001/tasks/abc001_' + i,
}));
const contests = [{ id: 'abc001', startEpochSecond: 100, durationSecond: 100, title: 'ABC001' }];
const mock = {
  meta: {
    schemaVersion: 1,
    generatedAt: '2026-01-01',
    contestCount: 1,
    contestRange: 'ABC001',
    totalProblems: 10,
    taggedProblems: 10,
    excludedThirdPartyCount: 0,
    missingDifficultyCount: 0,
    includesThirdPartyTags: false,
  },
  problems: fixture,
};
const tags = {
  meta: { schemaVersion: 1, generatedAt: '2026-01-01', totalTags: 2, totalCategories: 1 },
  categories: [{ id: 'SECRET_CATEGORY', labelJa: '分類テスト', problemCount: 10 }],
  tags: {
    bfs: { id: 'bfs', labelJa: 'BFS', categories: ['SECRET_CATEGORY'], problemCount: 10 },
    SECRET_UNIQUE_ALGORITHM: {
      id: 'SECRET_UNIQUE_ALGORITHM',
      labelJa: 'SECRET_UNIQUE_ALGORITHM',
      categories: ['SECRET_CATEGORY'],
      problemCount: 10,
    },
  },
};
const sentToServer = [];
const server = createServer(async (req, res) => {
  sentToServer.push(req.method + ' ' + decodeURIComponent(req.url));
  const url = new URL(req.url, 'http://localhost');
  const json = (x) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(x));
  };
  if (!realCatalog && url.pathname === '/data/problems.json') return json(mock);
  if (!realCatalog && url.pathname === '/data/tags.json') return json(tags);
  if (url.pathname === '/api/contests')
    return json(
      realCatalog
        ? JSON.parse(await readFile(path.join(dist, 'data/contests.json'), 'utf8'))
        : contests,
    );
  if (!realCatalog && url.pathname === '/data/contests.json') return json(contests);
  if (!realCatalog && url.pathname === '/data/benchmarks.json')
    return json({ meta: { status: 'unavailable' }, cohorts: [] });
  if (url.pathname === '/api/rating')
    return json({
      status: 'rated',
      userId: url.searchParams.get('user'),
      rating: 600,
      contestType: 'algo',
    });
  const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(dist + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    const ext = path.extname(file);
    res.setHeader(
      'Content-Type',
      ext === '.js'
        ? 'text/javascript'
        : ext === '.css'
          ? 'text/css'
          : ext === '.html'
            ? 'text/html'
            : 'application/octet-stream',
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + '/';
const profile = await mkdtemp(path.join(tmpdir(), 'algonote-week1-smoke-'));
let child;
let ws;
const pending = new Map();
let seq = 0;
const errors = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error('CDP timeout ' + method));
    }, 10000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
async function wait(expression, label) {
  for (let i = 0; i < 140; i++) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw Error(
    'Timeout: ' + label + '\n' + String(await evaluate('document.body.innerText')).slice(0, 3000),
  );
}
async function click(text, scope = 'document') {
  await wait(
    `Array.from(${scope}.querySelectorAll('button')).some(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`,
    'button ' + text,
  );
  await evaluate(
    `Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled).click()`,
  );
}
async function input(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
}
const has = (s) => `!!document.body?.innerText.includes(${JSON.stringify(s)})`;
const seed = `(()=>{
 if(!localStorage.getItem('browser-test-seeded')){
  localStorage.setItem('browser-test-seeded','1');
  localStorage.setItem('algonote.atcoder.v1',JSON.stringify({records:{'https://atcoder.jp/contests/abc001/tasks/abc001_9':{saved:true,status:'review',timer:{ms:1200,start:null}}},synced:{user:'alice',accepted:{abc001_0:{id:1,epoch_second:100,contest_id:'abc001'}},checkedAt:120}}));
 }
 const fetchOriginal=window.fetch.bind(window);
 window.fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input.url??input.href,location.href);
  if(url.hostname==='kenkoooo.com'){
    const u=url.searchParams.get('user');
    if(u==='fail')return new Response('Unavailable',{status:503});
    const entries=u==='alice'?[{id:1,epoch_second:100,problem_id:'abc001_0',contest_id:'abc001',result:'AC',user_id:u},{id:2,epoch_second:101,problem_id:'abc001_1',contest_id:'abc001',result:'AC',user_id:u},{id:3,epoch_second:102,problem_id:'abc001_2',contest_id:'abc001',result:'WA',user_id:u}]:[];
    return new Response(JSON.stringify(entries),{status:200});
  }
  if(url.origin!==location.origin)throw new Error('external requests blocked for fixture test');
  return fetchOriginal(input,init);
 };
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('fixture denied')}}});
})()`;
try {
  child = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  let launchError;
  child.on('error', (e) => {
    launchError = e;
  });
  let port;
  for (let i = 0; i < 100; i++) {
    if (launchError) throw launchError;
    try {
      port = Number(
        (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0],
      );
      if (port) break;
    } catch {}
    await delay(150);
  }
  if (!port) throw Error('Chrome did not start');
  let targets;
  for (let i = 0; i < 40; i++) {
    try {
      targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      if (targets.some((t) => t.type === 'page')) break;
    } catch {}
    await delay(150);
  }
  const target = targets.find((t) => t.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(msg.id);
      msg.error ? p.reject(Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown')
      errors.push(msg.params.exceptionDetails.text);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: realCatalog
      ? seed
          .split('\n')
          .filter((line) => !line.includes("localStorage.setItem('algonote.atcoder.v1'"))
          .join('\n')
      : seed,
  });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url });
  await wait(has('今日の1問'), 'guest home');
  if (realCatalog) {
    await wait(has('/3061'), 'all 3061 catalog problems');
    await wait("document.body.innerText.includes('演習を始める')", 'real catalog recommendation');
    const t = Date.now();
    await click('苦手分析');
    await wait(has('苦手分析の根拠'), 'real analysis');
    console.log(
      'Real catalog render after click: ' +
        (Date.now() - t) +
        'ms (technical smoke, not user timing)',
    );
    await click('問題一覧');
    await wait(has('3061問'), 'real problem list');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await delay(200);
    assert.ok(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      'real mobile list no overflow',
    );
    await click('演習を始める');
    await wait(has('今回の結果'), 'real practice');
    assert.ok(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      'real mobile practice no overflow',
    );
    assert.equal(errors.length, 0, errors.join('\\n'));
    console.log(
      'PASS: actual 3061-problem catalog + bundled contests, 1280px analysis and 375px list/practice. No live AtCoder requests.',
    );
  } else {
    await wait(`document.body.innerText.includes('演習を始める')`, 'recommendation present');
    assert.equal(
      await evaluate("document.documentElement.outerHTML.includes('SECRET_UNIQUE_ALGORITHM')"),
      false,
    );
    await click('演習を始める');
    await wait(has('今回の結果'), 'practice');
    assert.equal(
      await evaluate("document.documentElement.outerHTML.includes('SECRET_UNIQUE_ALGORITHM')"),
      false,
    );
    await click('開始・再開');
    await delay(1100);
    await click('一時停止');
    assert.ok(
      await evaluate(
        "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='自力AC').getBoundingClientRect().bottom<=innerHeight",
      ),
      'result buttons visible without scrolling',
    );
    const started = await evaluate("document.querySelector('h2').textContent");
    await send('Page.reload');
    await wait(has('解きかけの演習'), 'resume card after reload');
    assert.equal(
      await evaluate("document.documentElement.outerHTML.includes('SECRET_UNIQUE_ALGORITHM')"),
      false,
    );
    await click('演習を再開', 'document.querySelector(\'[aria-label="解きかけの演習"]\')');
    await wait(has('今回の結果'), 'resumed practice');
    assert.equal(await evaluate("document.querySelector('h2').textContent"), started);
    await evaluate("document.querySelector('details summary').click()");
    await input('textarea:not([readonly])', 'PRIVATE_TEST_CODE_123');
    await click('コピー');
    await wait(has('手動でコピー'), 'clipboard fallback');
    assert.equal(
      await evaluate("Object.values(localStorage).some(v=>v.includes('PRIVATE_TEST_CODE_123'))"),
      false,
    );
    await click('解説AC');
    await wait(has('解説AC'), 'saved home');
    const stored = await evaluate("JSON.parse(localStorage.getItem('algonote:v2:study:guest'))");
    assert.equal(stored.attempts.length, 1);
    assert.equal(stored.attempts[0].outcome, 'editorial_ac');
    assert.ok(stored.attempts[0].elapsedMs > 0);
    await send('Page.reload');
    await wait(has('今日の1問'), 'reloaded home');
    await wait(has('解説AC'), 'persistent result');
    await click('学習履歴');
    await click('コードから解法を記録');
    const paste = "document.querySelector('fieldset, textarea')";
    await wait(paste + '!=null', 'code form');
    await input('textarea', 'int main() { PRIVATE_TEST_CODE_456 }');
    await click('解析する');
    await wait(has('Python として読み取れませんでした'), 'syntax error message');
    await input(
      'textarea',
      'from collections import deque\nPRIVATE_TEST_CODE_456=[-1]*n\nq=deque([0])\nwhile q:\n  v=q.popleft()\n  for w in g[v]:\n    if PRIVATE_TEST_CODE_456[w]==-1:\n      PRIVATE_TEST_CODE_456[w]=PRIVATE_TEST_CODE_456[v]+1\n      q.append(w)\n',
    );
    await click('解析する');
    await wait(has('BFS（可能性が高い）'), 'BFS candidate');
    assert.equal(
      await evaluate(
        "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='選んだ解法を保存').disabled",
      ),
      true,
      'nothing is saved without explicit confirmation',
    );
    await evaluate("document.querySelector('fieldset input').click()");
    await click('選んだ解法を保存');
    await wait(has('記録した解法を見る'), 'saved method');
    await send('Page.reload');
    await wait(has('今日の1問'), 'home after saving method');
    const withMethod = await evaluate(
      "JSON.parse(localStorage.getItem('algonote:v2:study:guest')).attempts[0].methods",
    );
    assert.deepEqual(withMethod.confirmed, ['bfs']);
    assert.equal(
      await evaluate(
        "[...Object.values(localStorage),...Object.values(sessionStorage)].some(v=>v.includes('PRIVATE_TEST_CODE_456'))",
      ),
      false,
      'pasted code is never stored',
    );
    assert.equal(
      sentToServer.some((x) => x.includes('PRIVATE_TEST_CODE_456')),
      false,
      'pasted code is never sent',
    );
    await click('苦手分析');
    await wait(has('苦手分析の根拠'), 'analysis');
    assert.equal(
      await evaluate(
        "Array.from(document.querySelectorAll('summary')).filter(x=>x.textContent.includes('（5項目）')).length",
      ),
      10,
    );
    await evaluate(
      "Array.from(document.querySelectorAll('summary')).find(s=>s.textContent.includes('グラフ①')).click()",
    );
    const findFocus =
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='苦手克服へ・分野名を表示'&&!b.disabled)";
    await wait(findFocus + '!=null', 'focus candidate');
    await evaluate(findFocus + '.click()');
    await wait(has('選択した分野：BFS'), 'explicit focus');
    await send('Page.reload');
    await wait(has('今日の1問'), 'focus reset');
    assert.equal(await evaluate(has('選択した分野：BFS')), false);
    await click('復習');
    await wait(has('復習リスト'), 'review');
    await click('演習を始める');
    await wait(has('今回の結果'), 'review practice');
    assert.equal(
      await evaluate("document.documentElement.outerHTML.includes('SECRET_UNIQUE_ALGORITHM')"),
      false,
    );
    await click('自力AC');
    await wait(has('復習リスト'), 'review saved');
    assert.equal(
      await evaluate("JSON.parse(localStorage.getItem('algonote:v2:study:guest')).attempts.length"),
      2,
    );
    await click('設定');
    await wait(has('AtCoder ID の変更'), 'settings');
    await input('#settings-atcoder-id', 'alice');
    await click('取得を開始');
    await wait(has('提出履歴同期済み'), 'Alice synced');
    await wait(has('公開AC 2問'), 'Alice AC count');
    assert.equal(await evaluate(has('解説AC')), false);
    await click('設定');
    await input('#settings-atcoder-id', 'fail');
    await click('ID を反映・差分更新');
    await wait(has('HTTP 503'), 'sync failure');
    assert.equal(
      await evaluate("JSON.parse(localStorage.getItem('algonote:v1:userCache')).userId"),
      'alice',
    );
    await input('#settings-atcoder-id', 'bob');
    await click('ID を反映・差分更新');
    await wait(
      "JSON.parse(localStorage.getItem('algonote:v1:userCache')).userId==='bob'",
      'Bob sync',
    );
    await wait(has('公開AC 0問'), 'Bob isolated');
    assert.equal(
      await evaluate("Object.values(localStorage).some(v=>v.includes('PRIVATE_TEST_CODE_123'))"),
      false,
    );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await delay(250);
    assert.ok(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      '375px home no overflow',
    );
    await evaluate('document.querySelector(\'[aria-label="メニューを開く"]\').click()');
    await click('問題一覧', "document.querySelector('nav')");
    await wait(has('問題一覧'), 'mobile navigation');
    assert.ok(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      '375px problem list no overflow',
    );
    await click('演習を始める');
    await wait(has('今回の結果'), 'mobile practice');
    assert.ok(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      '375px practice no overflow',
    );
    await evaluate(
      "window.__originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes('algonote:v2:study:'))throw new Error('fixture quota');return window.__originalSetItem.call(this,k,v)}",
    );
    await click('未解決');
    await wait(has('保存できませんでした'), 'save failure');
    assert.equal(await evaluate("localStorage.getItem('algonote.atcoder.v1')!==null"), true);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(
      'PASS: isolated Chromium (1280px / 375px), home, resume after reload, pasted code analysis (confirm/save, no code stored or sent), analysis, focused mode/reset, blind practice, timer, copy denial, saved/reloaded result, review, account switch/failure, save failure. No live AtCoder requests.',
    );
  }
} finally {
  if (ws?.readyState === WebSocket.OPEN) {
    try {
      await send('Browser.close');
    } catch {}
    ws.close();
  }
  if (child && !child.killed) {
    child.kill();
    await delay(600);
  }
  await new Promise((r) => server.close(r));
  // Delete only the fresh test profile created by mkdtemp, never a user's browser profile.
  const expectedPrefix = path.join(tmpdir(), 'algonote-week1-smoke-');
  if (profile.startsWith(expectedPrefix) && path.dirname(profile) === tmpdir())
    await rm(profile, { recursive: true, force: true }).catch(() => {});
}

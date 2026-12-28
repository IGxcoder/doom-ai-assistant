// Test the AutoBuild pipeline logic WITHOUT real GitHub/AI:
// - mocks global fetch (GitHub + AI) with a fake "advanced project" plan
// - verifies: research -> design -> python syntax validate -> fix retry -> files written
// Uses a temp WORK dir; no network needed.
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'doom-ab-'));
process.env.GITHUB_TOKEN = 'fake-token-for-test';
const ai = require('../src/ai');
// stub AI: first response contains a BROKEN python file (syntax error), after fix a valid one
let call = 0;
ai.chatJSON = async (messages) => {
  call++;
  const sys = String(messages[0] && messages[0].content || '');
  if (/Fix the syntax/i.test(sys)) {
    // fix step: return fixed content
    return { files: [{ path: 'doom_ai/core.py', content: 'def add(a, b):\n    return a + b\n' }] };
  }
  // design step: one file broken on purpose (to exercise the fix retry), one valid
  return {
    name: 'timeseries-advanced', title: 'Advanced Time Series Forecasting Toolkit', summary: 'Production-grade forecasting',
    readme: '# Advanced Time Series Forecasting\n', requirements: 'numpy\nscikit-learn\n',
    files: [
      { path: 'doom_ai/__init__.py', content: '"""DOOM AI toolkit."""\n' },
      { path: 'doom_ai/core.py', content: 'def add(a, b)\n    return a + b\n' }, // bad syntax -> triggers retry
      { path: 'doom_ai/cli.py', content: 'import argparse\n\ndef main():\n    print("ok")\n\nif __name__ == "__main__":\n    main()\n' }
    ],
    tests: [{ path: 'tests/test_core.py', content: 'from doom_ai.core import add\n\ndef test_add():\n    assert add(2, 3) == 5\n' }]
  };
};

// mock fetch for GitHub API only (git clone is local repos -> stub run git clone not needed if we stub child_process too)
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api.github.com')) {
    if (u.includes('/user/repos') && opts && opts.method === 'POST') {
      return { ok: true, status: 201, json: async () => ({ full_name: 'igxcoder/test-ab', clone_url: 'https://github.com/igxcoder/test-ab.git', html_url: 'https://github.com/igxcoder/test-ab' }) };
    }
    if (u.includes('/user')) return { ok: true, json: async () => ({ login: 'igxcoder' }) };
    if (u.includes('/search/repositories')) {
      const body = (u.includes('created:>=')) ? { items: [{ full_name: 'a/trend-ts', name: 'trend-ts', owner: { login: 'a' }, description: 'trending ts', stargazers_count: 120, language: 'Python', html_url: 'https://github.com/a/trend-ts', default_branch: 'main', topics: ['time-series'] }] }
        : { items: [{ full_name: 'b/best-ts', name: 'best-ts', owner: { login: 'b' }, description: 'best ts', stargazers_count: 5000, language: 'Python', html_url: 'https://github.com/b/best-ts', default_branch: 'main', topics: ['time-series'] }] };
      return { ok: true, json: async () => body };
    }
    if (u.match(/\/repos\/[^/]+\/[^/]+$/)) return { ok: true, json: async () => ({ full_name: 'a/trend-ts', name: 'trend-ts', owner: { login: 'a' }, description: 'trending ts', stargazers_count: 120, language: 'Python', html_url: 'https://github.com/a/trend-ts', default_branch: 'main', topics: ['time-series'] }) };
  }
  return realFetch(url, opts);
};

// stub child_process.execFile: git clone creates a dir; git init/add/commit/push resolve; python py_compile runs
const cp = require('child_process');
const realExecFile = cp.execFile;
cp.execFile = (cmd, args, opts, cb) => {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  const a = args.join(' ');
  if (cmd === 'git' && a.startsWith('clone')) {
    const dir = args[args.length - 1]; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'README.md'), '# trend-ts'); fs.writeFileSync(path.join(dir, 'main.py'), 'print(1)');
    return cb(null, '', '');
  }
  if (cmd === 'git' && a.includes('rev-parse')) return cb(null, 'abc1234', '');
  if (cmd === 'git' && a.includes('push')) return cb(null, 'ok', '');
  if (cmd === 'git') return cb(null, '', '');
  if (/python/.test(cmd) && a.includes('py_compile')) {
    const f = args[args.length - 1];
    try { const src = fs.readFileSync(f, 'utf8'); if (/def\s+\w+\([^)]*\)\s*$/m.test(src) && !src.includes(':')) { const e = new Error('syntax'); e.stderr = 'SyntaxError: expected \":\"'; return cb(e, '', 'SyntaxError: expected \":\"'); } cb(null, '', ''); }
    catch (e) { cb(e, '', String(e)); }
    return;
  }
  return realExecFile(cmd, args, opts, cb);
};

(async () => {
  const coding = require('../src/coding');
  let pass = 0, fail = 0;
  const t = (n, c, ex) => { console.log((c ? '✔ ' : '✘ ') + n + (c ? '' : ' ' + JSON.stringify(ex))); c ? pass++ : fail++; };
  const job = await coding.autoBuild({ topic: 'time-series', language: 'Python', repoName: 'timeseries-advanced' });
  t('status done', job.status === 'done', job.status);
  t('base chosen from best/top repo', job.base && (job.base.fullName === 'b/best-ts' || job.base.fullName === 'a/trend-ts'), job.base);
  t('references found', Array.isArray(job.references) && job.references.length >= 1, job.references);
  t('repo created', !!job.repo && job.repo.fullName === 'igxcoder/test-ab', job.repo);
  t('commit sha', job.commit === 'abc1234', job.commit);
  t('html url', job.htmlUrl === 'https://github.com/igxcoder/test-ab', job.htmlUrl);
  t('validated (fix retry used)', job.steps.some(s => /Syntax errors in 1 file/.test(s.s)), job.steps.map(s => s.s));
  t('files written', job.files && job.files.includes('doom_ai/core.py'), job.files);
  t('AI called for fix', call === 2, call);
  console.log('\nsteps:');
  job.steps.forEach(s => console.log(' - ' + s.s));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error('CRASH', e); process.exitCode = 2; });
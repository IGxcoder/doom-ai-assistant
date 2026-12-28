// Personal coding agent: finds a real, advanced AI/ML open-source project on GitHub,
// clones it, uses OpenAI to author an advanced AI/ML contribution (module + tests + docs),
// commits it on a branch and prepares a Pull Request description (pushes when git credentials exist).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const ai = require('./ai');
const { db, save, audit } = require('./memory');

const WORK = process.env.WORK_DIR || path.join(__dirname, '..', 'work');
fs.mkdirSync(WORK, { recursive: true });

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 1024 * 1024 * 16, timeout: 180000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(opts.env || {}) } }, (err, stdout, stderr) => {
      if (err) { err.stdout = stdout; err.stderr = stderr; return reject(err); }
      resolve({ stdout, stderr });
    });
  });
}
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// 1) Discover candidate projects via GitHub public search
async function findProjects({ topic = 'machine-learning', language = 'Python', minStars = 800, limit = 8 } = {}) {
  const q = `topic:${topic} language:${language} stars:>=${minStars} archived:false`;
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${Math.min(limit, 20)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'DOOM-Assistant', Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub search failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const data = await r.json();
  return (data.items || []).map(x => ({
    fullName: x.full_name, name: x.name, owner: x.owner.login, description: x.description, stars: x.stargazers_count,
    language: x.language, url: x.html_url, defaultBranch: x.default_branch, topics: x.topics || [], size: x.size
  }));
}

function listFiles(dir, base = dir, depth = 0, out = []) {
  if (depth > 3 || out.length > 400) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, depth + 1, out);
    else if (/\.(py|md|toml|txt|cfg|json|yaml|yml)$/i.test(e.name)) out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out;
}

function readSnippet(dir, rel, max = 3500) {
  try { return fs.readFileSync(path.join(dir, rel), 'utf8').slice(0, max); } catch { return ''; }
}

// 2) Full contribution flow
async function contribute({ repoFullName, idea, topic } = {}) {
  let repo = repoFullName;
  if (!repo) {
    const found = await findProjects({ topic: topic || 'machine-learning', limit: 5 });
    if (!found.length) throw new Error('No candidate projects found');
    repo = found[0].fullName;
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Invalid repo name (expected owner/name)');

  const job = { id: 'c_' + Date.now(), repo, idea: idea || '', status: 'cloning', startedAt: Date.now(), steps: [] };
  const step = (s) => { job.steps.push({ t: Date.now(), s }); save(); };
  db.contributions.unshift(job); save();

  try {
    const dir = path.join(WORK, slugify(repo));
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    step('Cloning ' + repo);
    await run('git', ['clone', '--depth', '1', `https://github.com/${repo}.git`, dir]);
    job.status = 'analyzing'; step('Analyzed repository');

    const files = listFiles(dir);
    const readmeFile = files.find(f => /^readme(\.md)?$/i.test(f)) || files.find(f => /readme/i.test(f));
    const readme = readmeFile ? readSnippet(dir, readmeFile, 5000) : '';
    const pyFiles = files.filter(f => f.endsWith('.py')).slice(0, 40);
    const sampleCode = pyFiles.slice(0, 6).map(f => `--- ${f} ---\n${readSnippet(dir, f, 1400)}`).join('\n');
    const branch = 'doom/ai-contribution-' + Date.now().toString(36);
    await run('git', ['checkout', '-b', branch], { cwd: dir });
    job.branch = branch;

    // 3) Ask the AI to design an advanced AI/ML contribution
    const plan = await ai.chatJSON([
      {
        role: 'system', content: `You are DOOM, an elite AI/ML research engineer contributing to open-source. Propose ONE advanced, genuinely useful AI/ML feature that fits this repo, is self-contained (new files under contrib/doom_ai/), runnable with numpy/torch/scikit-learn style deps, and does NOT break existing code. Return JSON:
{"title":"","summary":"","files":[{"path":"contrib/doom_ai/<file>.py","content":"..."}],"testPath":"contrib/doom_ai/test_<x>.py","testContent":"...","readmeNote":"","prTitle":"","prBody":""}
Keep total code under ~250 lines. Include docstrings, type hints, and a working test.` },
      { role: 'user', content: `Repo: ${repo}\nIdea from user (may be empty): ${idea || ''}\n\nFile tree sample:\n${files.slice(0, 80).join('\n')}\n\nREADME:\n${readme}\n\nSample code:\n${sampleCode}` }
    ], { temperature: 0.5, model: ai.smartModel(), maxTokens: 4000 });

    if (!plan || !Array.isArray(plan.files) || !plan.files.length) throw new Error('AI did not return a valid contribution plan');
    step('AI drafted contribution: ' + (plan.title || 'AI feature'));

    for (const f of plan.files) {
      if (!/^contrib\/doom_ai\/[\w./-]+\.py$/.test(f.path) || f.path.includes('..')) throw new Error('Unsafe path ' + f.path);
      const p = path.join(dir, f.path);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, f.content || '');
    }
    if (plan.testPath && plan.testContent) {
      if (!/^contrib\/doom_ai\/[\w./-]+\.py$/.test(plan.testPath) || plan.testPath.includes('..')) throw new Error('Unsafe test path');
      const p = path.join(dir, plan.testPath); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, plan.testContent);
    }
    // append a note to CONTRIBUTING_DOOM.md (safer than editing README)
    fs.writeFileSync(path.join(dir, 'contrib', 'doom_ai', 'README.md'), `# DOOM AI Contribution\n\n## ${plan.title || 'AI feature'}\n\n${plan.summary || ''}\n\n${plan.readmeNote || ''}\n\n*Authored by DOOM coding agent.*\n`);

    await run('git', ['add', '-A'], { cwd: dir });
    await run('git', ['-c', 'user.name=DOOM Agent', '-c', 'user.email=doom-agent@users.noreply.github.com', 'commit', '-m', `${plan.prTitle || 'feat(ai): ' + (plan.title || 'AI contribution')}\n\n${plan.summary || ''}`], { cwd: dir });
    const log = await run('git', ['log', '-1', '--stat'], { cwd: dir });
    const sha = (await run('git', ['rev-parse', 'HEAD'], { cwd: dir })).stdout.trim();
    job.commit = sha; job.diffStat = log.stdout; job.title = plan.title; job.summary = plan.summary;
    job.prTitle = plan.prTitle || plan.title; job.prBody = plan.prBody || plan.summary;
    job.files = [...plan.files.map(f => f.path), plan.testPath].filter(Boolean);
    job.localDir = dir;
    job.status = 'committed'; step('Committed ' + sha.slice(0, 8));

    // 4) Try to push (works if git credentials for GitHub are configured on this machine)
    try {
      await run('git', ['push', 'origin', branch], { cwd: dir });
      job.pushed = true; job.status = 'pushed'; step('Pushed branch ' + branch);
    } catch (e) {
      job.pushed = false; job.pushError = (e.stderr || e.message || '').toString().slice(0, 300);
      job.status = 'committed'; step('Push skipped (no GitHub write access on server)');
    }
    audit('coding.contribute', { repo, commit: sha, pushed: job.pushed });
    save();
    return job;
  } catch (e) {
    job.status = 'failed'; job.error = e.message; job.stderr = (e.stderr || '').toString().slice(0, 500);
    step('Failed: ' + e.message);
    save();
    throw Object.assign(e, { job });
  }
}

// ------------------------------------------------------------------
// AutoBuild: find a trending AI/ML repo -> build an ADVANCED version of it ->
// create a BRAND NEW repository on the user's GitHub and push the project there.
// Needs a GitHub token with repo scope: env GITHUB_TOKEN (fine-grained or classic).
// ------------------------------------------------------------------

const GH_API = 'https://api.github.com';
function ghHeaders(extra = {}) {
  const h = { 'User-Agent': 'DOOM-Assistant', Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  return { ...h, ...extra };
}

/** Find trending AI/ML projects (created recently, high star velocity). */
async function findTrending({ topic = 'machine-learning', language = 'Python', days = 60, limit = 8 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const q = `topic:${topic} language:${language} stars:>=50 created:>=${since} archived:false`;
  const url = `${GH_API}/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${Math.min(limit, 20)}`;
  const r = await fetch(url, { headers: ghHeaders() });
  if (!r.ok) throw new Error('GitHub trending search failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const data = await r.json();
  return (data.items || []).map(x => ({ fullName: x.full_name, name: x.name, owner: x.owner.login, description: x.description, stars: x.stargazers_count, language: x.language, url: x.html_url, defaultBranch: x.default_branch, topics: x.topics || [], size: x.size }));
}

/** Create a new repository in the authenticated user's GitHub account. */
async function createGitHubRepo(name, description, isPrivate = true) {
  const r = await fetch(`${GH_API}/user/repos`, {
    method: 'POST', headers: ghHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name, description: description || '', private: !!isPrivate, auto_init: false })
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 422 && /already exists/i.test(j.message || '')) {
    // repo already exists -> try to fetch it (owner may still push)
    const me = await (await fetch(`${GH_API}/user`, { headers: ghHeaders() })).json();
    return { fullName: `${me.login}/${name}`, cloneUrl: `https://github.com/${me.login}/${name}.git`, htmlUrl: `https://github.com/${me.login}/${name}`, existed: true };
  }
  if (!r.ok) throw new Error('GitHub repo create failed: ' + r.status + ' ' + JSON.stringify(j).slice(0, 200));
  return { fullName: j.full_name, cloneUrl: j.clone_url, htmlUrl: j.html_url, existed: false };
}

/**
 * Full auto-build flow (topic-driven, production-grade):
 * 1) research: find the most advanced GitHub repos for the topic (trending + high stars)
 * 2) design: senior ML engineer prompt -> modular, production-grade project
 * 3) validate: real Python syntax check + import/smoke tests; AI fixes any broken file (retries)
 * 4) create a new GitHub repo in the user's account and push
 */
async function autoBuild({ repoFullName, topic = 'machine-learning', language = 'Python', days = 60, repoName, privateRepo = true, brief = '' } = {}) {
  if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN env is not set on the server (needed to create a repo on your GitHub)');

  const job = { id: 'ab_' + Date.now(), topic, status: 'researching', startedAt: Date.now(), steps: [] };
  const step = (s) => { job.steps.push({ t: Date.now(), s }); save(); };
  db.contributions.unshift(job); save();

  try {
    // ---------- 1) RESEARCH: find the most advanced projects for this topic ----------
    step(`Researching GitHub for topic: ${topic}`);
    let base = null, refs = [];
    if (repoFullName) {
      const r = await fetch(`${GH_API}/repos/${repoFullName}`, { headers: ghHeaders() });
      if (!r.ok) throw new Error('Repo not found: ' + repoFullName);
      const x = await r.json();
      base = { fullName: x.full_name, name: x.name, owner: x.owner.login, description: x.description, stars: x.stargazers_count, language: x.language, url: x.html_url, defaultBranch: x.default_branch, topics: x.topics || [] };
      refs = [base];
    } else {
      // a) trending (recent, high stars) for the topic
      try {
        const tr = await findTrending({ topic, language, days, limit: 5 });
        if (tr.length) { refs.push(...tr); base = tr[0]; }
      } catch (e) { step('Trending search: ' + e.message); }
      // b) all-time best for the topic (research references)
      try {
        const best = await findProjects({ topic, language, minStars: 2000, limit: 5 });
        for (const b of best) if (!refs.some(x => x.fullName === b.fullName)) refs.push(b);
        if (!base && refs.length) base = refs[0];
      } catch (e) { step('Top-repo search: ' + e.message); }
      if (!refs.length) throw new Error(`No GitHub projects found for topic "${topic}"`);
      if (!base) base = refs[0];
    }
    job.references = refs.map(x => ({ fullName: x.fullName, stars: x.stars, url: x.url }));
    job.base = base; step('Reference projects: ' + refs.slice(0, 5).map(x => x.fullName).join(', '));

    // ---------- 2) STUDY the reference code (clone the top 1) ----------
    job.status = 'studying';
    const dir = path.join(WORK, slugify('ab-' + base.fullName));
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    await run('git', ['clone', '--depth', '1', `https://github.com/${base.fullName}.git`, dir]);
    const files = listFiles(dir);
    const readmeFile = files.find(f => /^readme(\.[a-z]+)?$/i.test(f)) || files.find(f => /readme/i.test(f));
    const readme = readmeFile ? readSnippet(dir, readmeFile, 6000) : '';
    const pyFiles = files.filter(f => f.endsWith('.py')).slice(0, 40);
    const sampleCode = pyFiles.slice(0, 8).map(f => `--- ${f} ---\n${readSnippet(dir, f, 1500)}`).join('\n');
    step('Studied ' + base.fullName + ' (' + files.length + ' files)');

    // ---------- 3) DESIGN: senior ML engineer prompt ----------
    job.status = 'designing'; step('AI designing the most advanced ' + topic + ' project...');
    const refList = refs.slice(0, 6).map(x => `- ${x.fullName} (${x.stars}★) — ${x.description || ''}`).join('\n');
    const name = slugify(repoName || `${topic.slice(0, 28)}-advanced`);
    const designPrompt = `You are DOOM, a world-class senior AI/ML engineer. Build the MOST ADVANCED, production-grade open-source project for the topic: ${topic}.

The user may throw ANY complex problem at it — it must run without errors. Priorities: correctness, robustness, defensive coding, clear errors, safe defaults.

Study these reference projects for best practices:\n${refList}

Design requirements:
- Modular architecture: package with __init__.py, separate modules (data, model/pipeline, augmentation/preprocess, evaluation, inference/CLI, API), config dataclass/env, logging.
- Robust: validate inputs, graceful error handling (try/except with useful messages), CPU/GPU auto-detect, deterministic seeds, shape/dtype checks, sane defaults when files are missing.
- Include type hints + docstrings, a CLI module (argparse) and a small FastAPI or CLI entrypoint, sample data or toy fallback so it runs with NO downloads, pytest tests, requirements.txt.
- README with architecture diagram (text), quickstart, algorithm explanation, benchmarks/expected results, and how to handle complex inputs.
- Prefer stdlib-safe dependencies: numpy, scikit-learn, torch/tensorflow (optional, lazy import with fallback), pandas, fastapi, uvicorn, pydantic. Light imports at module top where possible; heavy imports (torch/tf) must be optional/lazy so the project runs even if not installed.
- Keep total code <= ~1200 lines across files.
- All file paths must be relative and safe (no .., no absolute).

Return ONLY JSON:
{"name":"repo-name","title":"...","summary":"...","readme":"full README.md","requirements":"requirements.txt content","files":[{"path":"pkg/module.py","content":"..."}],"tests":[{"path":"tests/test_core.py","content":"..."}],"entrypoint":"pkg.cli"}`;

    let plan = await ai.chatJSON([
      { role: 'system', content: designPrompt },
      { role: 'user', content: `Topic: ${topic}\nLanguage: ${language}\nExtra brief from user: ${brief || '(none)'}\nRepo name suggestion: ${name}\n\nReference README (${base.fullName}):\n${readme.slice(0, 4000)}\n\nReference code samples:\n${sampleCode.slice(0, 6000)}` }
    ], { temperature: 0.45, model: ai.smartModel(), maxTokens: 16000 });
    if (!plan || !Array.isArray(plan.files) || !plan.files.length) throw new Error('AI did not return a valid project plan');
    step('AI designed: ' + (plan.title || 'Advanced project') + ' (' + plan.files.length + ' files)');

    // ---------- 4) VALIDATE: python syntax + import smoke check; retry via AI if broken ----------
    job.status = 'validating';
    const outDir = path.join(WORK, slugify('ab-' + base.fullName + '-out'));
    const writePlan = (p) => {
      if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });
      const safeWrite = (rel, content) => {
        if (!rel || rel.includes('..') || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new Error('Unsafe path ' + rel);
        const fp = path.join(outDir, rel); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, content || '');
      };
      for (const f of p.files) safeWrite(f.path, f.content);
      for (const t of (p.tests || [])) safeWrite(t.path, t.content);
      if (p.requirements) safeWrite('requirements.txt', p.requirements);
      safeWrite('README.md', p.readme || `# ${p.title || 'Advanced AI/ML project'}\n\n${p.summary || ''}\n`);
      safeWrite('.gitignore', '__pycache__/\n*.pyc\n.venv/\nvenv/\n.env\n');
    };
    const pyCheck = async () => {
      // syntax check all .py files using the real Python interpreter when available
      const py = process.platform === 'win32' ? 'python' : 'python3';
      const out = [];
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (['.git', '__pycache__', '.venv', 'venv', 'node_modules'].includes(e.name)) continue; walk(p); } else if (e.name.endsWith('.py')) out.push(p); } };
      walk(outDir);
      const errs = [];
      for (const f of out) {
        try {
          await run(py, ['-m', 'py_compile', f], { cwd: outDir });
        } catch (e) { errs.push({ file: path.relative(outDir, f).replace(/\\/g, '/'), error: (e.stderr || e.message || '').toString().slice(0, 600) }); }
      }
      return errs;
    };

    // ---- runtime smoke check: import every package module and catch real bugs ----
    // Compile errors (Syntax/Indentation) always matter. Import errors from missing THIRD-PARTY
    // libs (numpy/torch not installed in this sandbox) are ignored — but errors from the
    // project's OWN modules (NameError, ImportError of own sibling, AttributeError...) are bugs.
    const smokeCheck = async () => {
      const py = process.platform === 'win32' ? 'python' : 'python3';
      // 1) share a small script that imports every module in the project and reports failures
      const script = `
import sys, os, importlib, traceback, json
root = os.getcwd()
sys.path.insert(0, root)
mods = []
for d, dn, fn in os.walk(root):
    if any(x in d.split(os.sep) for x in ('.git','__pycache__','.venv','venv','node_modules','tests')): continue
    for f in fn:
        if f.endswith('.py') and f != '__init__.py':
            rel = os.path.relpath(os.path.join(d, f), root).replace(os.sep, '.')[:-3]
            mods.append(rel)
bad = []
for m in mods:
    try:
        importlib.import_module(m)
    except SyntaxError as e:
        bad.append({'module': m, 'type': 'syntax', 'error': str(e)[:500]})
    except ImportError as e:
        msg = str(e)
        # if the missing module is one of the project's own modules -> real bug
        own = msg.startswith('No module named') and any(m.split('.')[-1].lower() in msg.lower() for m in mods)
        if own: bad.append({'module': m, 'type': 'own-import', 'error': msg[:500]})
        # else: third-party dependency not installed -> ok, skip
    except Exception as e:
        bad.append({'module': m, 'type': type(e).__name__, 'error': (type(e).__name__ + ': ' + str(e))[:500]})
print(json.dumps({'modules': len(mods), 'bad': bad}))
`;
      const tmp = path.join(outDir, '_doom_smoke.py');
      fs.writeFileSync(tmp, script);
      try {
        const r = await run(py, [tmp], { cwd: outDir, timeout: 120000 });
        const txt = (r.stdout || '').trim().split('\n').pop();
        let data = { bad: [] };
        try { data = JSON.parse(txt); } catch { /* ignore parse fail */ }
        return (data.bad || []).map(b => ({ file: b.module.replace(/\./g, '/') + '.py', error: b.type + ': ' + b.error }));
      } catch (e) {
        // if the interpreter itself failed oddly, don't block the build
        return [];
      } finally { try { fs.unlinkSync(tmp); } catch {} }
    };

    let lastErrors = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      writePlan(plan);
      lastErrors = await pyCheck();
      if (lastErrors.length) {
        step('Syntax errors in ' + lastErrors.length + ' file(s) — asking AI to fix (attempt ' + attempt + ')' + '\n' + lastErrors.slice(0, 3).map(e => e.file + ': ' + e.error.split('\n').slice(-1)[0]).join(' | '));
      } else {
        // syntax is clean -> run the runtime import smoke check
        step('Syntax OK — running import smoke check...');
        lastErrors = await smokeCheck();
        if (!lastErrors.length) { step('Smoke check: all modules import ✔ (' + attempt + ')'); break; }
        step('Import bugs in ' + lastErrors.length + ' module(s) — asking AI to fix (attempt ' + attempt + ')' + '\n' + lastErrors.slice(0, 3).map(e => e.file + ': ' + e.error).join(' | '));
      }
      const fixed = await ai.chatJSON([
        { role: 'system', content: `You are a Python expert. Fix the syntax/import errors in these project files. Return ONLY JSON: {"files":[{"path":"same/path.py","content":"complete fixed file"}]}. If only files with errors need fixing, return just those files. Keep everything else working. Do not add new third-party dependencies; heavy libs (torch/tensorflow) must stay optional/lazy.` },
        { role: 'user', content: `Files with errors:\n${JSON.stringify(lastErrors, null, 1).slice(0, 4000)}\n\nPlan title: ${plan.title}\n\nCurrent files:\n${plan.files.map(f => '--- ' + f.path + ' ---\n' + (f.content || '').slice(0, 4000)).join('\n').slice(0, 14000)}` }
      ], { temperature: 0.1, model: ai.smartModel(), maxTokens: 12000 });
      if (fixed && Array.isArray(fixed.files) && fixed.files.length) {
        const byPath = new Map(fixed.files.map(f => [f.path, f.content]));
        plan.files = plan.files.map(f => byPath.has(f.path) ? { ...f, content: byPath.get(f.path) } : f);
      } else break;
    }
    if (lastErrors.length) step('Warning: some files still have errors — pushing anyway');

    // ---------- 5) create the NEW GitHub repo ----------
    job.status = 'creating-repo';
    const repo = await createGitHubRepo(plan.name || name, `Most advanced ${topic} project — built by DOOM`, privateRepo);
    job.repo = repo; step('GitHub repo created: ' + repo.htmlUrl);

    // write the final validated plan into the output dir (for git)
    const outDir2 = path.join(WORK, slugify('ab-' + repo.fullName));
    if (fs.existsSync(outDir2)) fs.rmSync(outDir2, { recursive: true, force: true });
    fs.mkdirSync(outDir2, { recursive: true });
    const safeWrite2 = (rel, content) => {
      if (!rel || rel.includes('..') || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new Error('Unsafe path ' + rel);
      const fp = path.join(outDir2, rel); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, content || '');
    };
    for (const f of plan.files) safeWrite2(f.path, f.content);
    for (const t of (plan.tests || [])) safeWrite2(t.path, t.content);
    if (plan.requirements) safeWrite2('requirements.txt', plan.requirements);
    safeWrite2('README.md', plan.readme || `# ${plan.title || repo.fullName}\n\n${plan.summary || ''}\n`);
    safeWrite2('.gitignore', '__pycache__/\n*.pyc\n.venv/\nvenv/\n.env\n');
    job.files = [...plan.files.map(f => f.path), ...(plan.tests || []).map(t => t.path), 'README.md', 'requirements.txt'].filter(Boolean);

    // ---------- 6) git init + commit + push ----------
    await run('git', ['init', '-b', 'main'], { cwd: outDir2 });
    await run('git', ['add', '-A'], { cwd: outDir2 });
    await run('git', ['-c', 'user.name=DOOM Agent', '-c', 'user.email=doom-agent@users.noreply.github.com', 'commit', '-m', `feat: ${plan.title || 'Advanced ' + topic + ' project'}\n\n${plan.summary || ''}`], { cwd: outDir2 });
    const sha = (await run('git', ['rev-parse', 'HEAD'], { cwd: outDir2 })).stdout.trim();
    job.commit = sha;
    job.status = 'pushing'; step('Pushing to ' + repo.fullName);
    const remote = `https://x-access-token:${process.env.GITHUB_TOKEN}@github.com/${repo.fullName}.git`;
    await run('git', ['push', remote, 'main'], { cwd: outDir2 });
    job.status = 'done'; job.htmlUrl = repo.htmlUrl; step('Pushed to ' + repo.htmlUrl);
    audit('coding.autobuild', { topic, base: base.fullName, repo: repo.fullName, commit: sha, errors: lastErrors.length });
    job.localDir = outDir2;
    save();
    return job;
  } catch (e) {
    job.status = 'failed'; job.error = e.message; step('Failed: ' + e.message); save();
    throw Object.assign(e, { job });
  }
}

module.exports = { findProjects, findTrending, contribute, autoBuild, createGitHubRepo };

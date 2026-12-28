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
 * Full auto-build flow:
 * 1) find a trending AI/ML repo (or use the one passed in `repoFullName`)
 * 2) ask the AI to design an ADVANCED version (better architecture, new features, docs, tests)
 * 3) create a new GitHub repo in the user's account
 * 4) write the project files, git init/commit and push
 */
async function autoBuild({ repoFullName, topic = 'machine-learning', language = 'Python', days = 60, repoName, privateRepo = true } = {}) {
  if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN env is not set on the server (needed to create a repo on your GitHub)');

  const job = { id: 'ab_' + Date.now(), status: 'searching', startedAt: Date.now(), steps: [] };
  const step = (s) => { job.steps.push({ t: Date.now(), s }); save(); };
  db.contributions.unshift(job); save();

  try {
    // 1) pick the base project
    let base = null;
    if (repoFullName) {
      const r = await fetch(`${GH_API}/repos/${repoFullName}`, { headers: ghHeaders() });
      if (!r.ok) throw new Error('Repo not found: ' + repoFullName);
      const x = await r.json();
      base = { fullName: x.full_name, name: x.name, owner: x.owner.login, description: x.description, stars: x.stargazers_count, language: x.language, url: x.html_url, defaultBranch: x.default_branch, topics: x.topics || [] };
    } else {
      const found = await findTrending({ topic, language, days, limit: 5 });
      if (!found.length) throw new Error('No trending projects found for topic ' + topic);
      base = found[0]; step('Found trending project: ' + base.fullName + ' (' + base.stars + '★)');
    }
    job.base = base;
    job.status = 'cloning'; step('Cloning ' + base.fullName);

    const dir = path.join(WORK, slugify('ab-' + base.fullName));
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    await run('git', ['clone', '--depth', '1', `https://github.com/${base.fullName}.git`, dir]);

    const files = listFiles(dir);
    const readmeFile = files.find(f => /^readme(\.[a-z]+)?$/i.test(f)) || files.find(f => /readme/i.test(f));
    const readme = readmeFile ? readSnippet(dir, readmeFile, 6000) : '';
    const pyFiles = files.filter(f => f.endsWith('.py')).slice(0, 40);
    const sampleCode = pyFiles.slice(0, 8).map(f => `--- ${f} ---\n${readSnippet(dir, f, 1500)}`).join('\n');

    // 2) AI: design an ADVANCED version of the project (not a PR into the original)
    job.status = 'designing'; step('AI designing an advanced version...');
    const name = slugify(repoName || (base.name + '-advanced'));
    const plan = await ai.chatJSON([
      { role: 'system', content: `You are DOOM, an elite AI/ML engineer. Build an ADVANCED, production-quality version of an open-source AI/ML project as a NEW standalone repository.
Return ONLY JSON:
{"name":"repo-name","title":"...","summary":"...","readme":"full README.md markdown","files":[{"path":"relative/path.py","content":"..."}],"tests":[{"path":"tests/test_x.py","content":"..."}],"requirements":"requirements.txt content"}
Guidelines: keep it runnable with numpy/torch/scikit-learn/pandas; include a small CLI or FastAPI server, config, tests (pytest), type hints + docstrings; explain improvements over the base project in the README; keep total code under ~600 lines. file paths must be relative and safe.` },
      { role: 'user', content: `Base project: ${base.fullName} (${base.stars}★)\nDescription: ${base.description || ''}\nTopics: ${(base.topics || []).join(', ')}\nNew repo name suggestion: ${name}\n\nFile tree sample:\n${files.slice(0, 100).join('\n')}\n\nREADME:\n${readme}\n\nSample code:\n${sampleCode}` }
    ], { temperature: 0.5, model: ai.smartModel(), maxTokens: 6000 });
    if (!plan || !Array.isArray(plan.files) || !plan.files.length) throw new Error('AI did not return a valid project plan');
    step('AI designed: ' + (plan.title || 'Advanced version'));

    // 3) create the NEW GitHub repo
    job.status = 'creating-repo';
    const repo = await createGitHubRepo(plan.name || name, `Advanced AI/ML project built from ${base.fullName} — by DOOM`, privateRepo);
    job.repo = repo; job.status = 'building'; step('GitHub repo created: ' + repo.htmlUrl);

    // 4) write files into a fresh dir (start from the base project's code only if plan doesn't
    //    include enough; otherwise a clean new project)
    const outDir = path.join(WORK, slugify('ab-' + repo.fullName));
    if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const safeWrite = (p, content) => {
      if (!p || p.includes('..') || path.isAbsolute(p)) throw new Error('Unsafe path ' + p);
      const fp = path.join(outDir, p); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, content || '');
    };
    for (const f of plan.files) safeWrite(f.path, f.content);
    for (const t of (plan.tests || [])) safeWrite(t.path, t.content);
    if (plan.requirements) safeWrite('requirements.txt', plan.requirements);
    safeWrite('README.md', plan.readme || `# ${plan.title || repo.fullName}\n\n${plan.summary || ''}\n\nBuilt by DOOM from [${base.fullName}](${base.url}).\n`);
    safeWrite('.gitignore', '__pycache__/\n*.pyc\n.venv/\nvenv/\n.env\n');
    job.files = [...plan.files.map(f => f.path), ...(plan.tests || []).map(t => t.path), 'README.md', 'requirements.txt'].filter(Boolean);

    // 5) git init + commit + push to the new repo (token in the remote URL only in memory)
    await run('git', ['init', '-b', 'main'], { cwd: outDir });
    await run('git', ['add', '-A'], { cwd: outDir });
    await run('git', ['-c', 'user.name=DOOM Agent', '-c', 'user.email=doom-agent@users.noreply.github.com', 'commit', '-m', `feat: ${plan.title || 'Advanced AI/ML project'}\n\n${plan.summary || ''}`], { cwd: outDir });
    const sha = (await run('git', ['rev-parse', 'HEAD'], { cwd: outDir })).stdout.trim();
    job.commit = sha;
    job.status = 'pushing'; step('Pushing to ' + repo.fullName);
    const remote = `https://x-access-token:${process.env.GITHUB_TOKEN}@github.com/${repo.fullName}.git`;
    await run('git', ['push', remote, 'main'], { cwd: outDir });
    job.status = 'done'; job.htmlUrl = repo.htmlUrl; step('Pushed to ' + repo.htmlUrl);
    audit('coding.autobuild', { base: base.fullName, repo: repo.fullName, commit: sha });
    job.localDir = outDir;
    save();
    return job;
  } catch (e) {
    job.status = 'failed'; job.error = e.message; step('Failed: ' + e.message); save();
    throw Object.assign(e, { job });
  }
}

module.exports = { findProjects, findTrending, contribute, autoBuild, createGitHubRepo };

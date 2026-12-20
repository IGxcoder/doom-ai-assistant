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

module.exports = { findProjects, contribute };

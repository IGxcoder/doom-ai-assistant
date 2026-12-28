import React, { useEffect, useState } from 'react';
import { Search, GitBranch, Star, Code2, LoaderCircle, ExternalLink, CheckCircle2, Rocket } from 'lucide-react';
import { get, post } from '../api';

const TOPICS = ['machine-learning', 'deep-learning', 'llm', 'computer-vision', 'nlp', 'mlops', 'generative-ai', 'reinforcement-learning'];
const LANGS = ['Python', 'TypeScript', 'JavaScript', 'C++', 'Rust', 'Go'];

export default function Coding({ toast }) {
  const [topic, setTopic] = useState('machine-learning'); const [language, setLanguage] = useState('Python');
  const [abTopic, setAbTopic] = useState(''); const [abBrief, setAbBrief] = useState('');
  const [projects, setProjects] = useState([]); const [loading, setLoading] = useState(false);
  const [repo, setRepo] = useState(''); const [idea, setIdea] = useState('');
  const [contrib, setContrib] = useState([]); const [job, setJob] = useState(null); const [busy, setBusy] = useState(false);

  const load = async () => { try { setContrib(await get('/api/coding/contributions')); } catch (e) { toast(e.message, true); } };
  useEffect(() => { load(); }, []);

  const search = async () => {
    setLoading(true);
    try { const r = await get(`/api/coding/projects?topic=${encodeURIComponent(topic)}&language=${encodeURIComponent(language)}&limit=8`); setProjects(r); if (!r.length) toast('Koi project nahi mila — topic badal ke try karo'); }
    catch (e) { toast(e.message, true); } finally { setLoading(false); }
  };
  const go = async (repoName) => {
    setBusy(true); setJob(null);
    try { const r = await post('/api/coding/contribute', { repoFullName: repoName || repo || undefined, idea: idea || undefined, topic }); setJob(r); await load(); toast('Contribution committed: ' + (r.commit || '').slice(0, 8)); }
    catch (e) { toast(e.message, true); if (e.job) setJob(e.job); } finally { setBusy(false); }
  };
  const autoBuild = async () => {
    setBusy(true); setJob(null);
    try { const r = await post('/api/coding/autobuild', { repoFullName: repo || undefined, topic: abTopic || topic, language, brief: abBrief || undefined }); setJob(r); await load(); toast('Naya repo ban gaya: ' + (r.htmlUrl || r.repo?.fullName || '')); }
    catch (e) { toast(e.message, true); if (e.job) setJob(e.job); } finally { setBusy(false); }
  };

  return (
    <div className="fade-in">
      <div className="grid-2">
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">Project Finder</div>
            <div className="row">
              <select value={topic} onChange={(e) => setTopic(e.target.value)} style={{ flex: 2, minWidth: 160 }} aria-label="Topic">{TOPICS.map(t => <option key={t} value={t}>{t}</option>)}</select>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} style={{ flex: 1, minWidth: 110 }} aria-label="Language">{LANGS.map(l => <option key={l} value={l}>{l}</option>)}</select>
              <button className="btn" onClick={search} disabled={loading}>{loading ? <LoaderCircle size={14} className="spin" /> : <Search size={14} />} Search GitHub</button>
            </div>
            <div style={{ marginTop: 12 }}>
              {!projects.length && <div className="empty">Advanced AI/ML open-source projects dhundo (e.g. machine-learning, llm, computer-vision) — GitHub se live.</div>}
              {projects.map(p => (
                <div key={p.fullName} className="proj">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h4><GitBranch size={14} /> {p.fullName}</h4>
                    <span className="badge"><Star size={11} /> {p.stars.toLocaleString()}</span>
                  </div>
                  <p>{p.description || 'No description'}</p>
                  <div className="row">
                    <span className="badge muted">{p.language}</span>
                    <button className="btn sm primary" onClick={() => go(p.fullName)} disabled={busy}><Rocket size={12} /> DOOM Contribute</button>
                    <a href={p.url} target="_blank" rel="noreferrer" className="btn sm ghost"><ExternalLink size={12} /> View</a>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-title">Advanced AI/ML Contribution</div>
            <label>GitHub repo (owner/name) — ya upar se ek project choose karo</label>
            <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="e.g. scikit-learn/scikit-learn" />
            <label>Idea (optional) — DOOM ko batao kya add karna hai</label>
            <input value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. add a transformer-based feature importance module with tests" />
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn primary" onClick={() => go()} disabled={busy || (!repo && !projects.length)}>{busy ? <LoaderCircle size={14} className="spin" /> : <Code2 size={14} />} {busy ? 'Cloning → Analysing → Writing → Committing…' : 'Let DOOM Contribute'}</button>
              {projects[0] && <button className="btn ghost" onClick={() => go(projects[0].fullName)} disabled={busy}>Auto: {projects[0].fullName}</button>}
            </div>
            <div className="divider" />
            <div className="card-title">AutoBuild — naya AI/ML repo (topic do)</div>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>Koi bhi <b>topic</b> do (e.g. "image segmentation", "time series forecasting", "fraud detection") — DOOM GitHub se us topic ke sabse advanced projects study karega, unse bhi zyada advanced production-grade project banayega (syntax + tests verify karke), aur tumhare GitHub pe <b>naya repository</b> bana ke push karega.</p>
            <label>Topic (jo chahiye)</label>
            <input value={abTopic} onChange={(e) => setAbTopic(e.target.value)} placeholder="e.g. image segmentation / time series forecasting / fraud detection" />
            <label>Extra brief (optional) — kuch specific chahiye</label>
            <input value={abBrief} onChange={(e) => setAbBrief(e.target.value)} placeholder="e.g. FastAPI + CLI, handles missing data, CPU-only friendly" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={autoBuild} disabled={busy}>{busy ? <LoaderCircle size={14} className="spin" /> : <Rocket size={14} />} {busy ? 'Researching → Designing → Validating → Pushing…' : 'AutoBuild ' + (abTopic || topic)}</button>
            </div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>DOOM GitHub se repo clone karta hai, codebase padhta hai, AI se naya advanced feature + tests + README likhwata hai, branch banake commit karta hai, aur GitHub credentials available ho to branch push kar deta hai. Repo ke local clone ka path Contributions me hai — wahan se tum PR bhi bana sakte ho.</p>
          </div>
        </div>

        <div className="card" style={{ position: 'sticky', top: 16 }}>
          <div className="card-title">Agent Status</div>
          {!job && <div className="empty">Agent idle. Koi project select karke "DOOM Contribute" dabao — DOOM khud AI/ML feature add karega.</div>}
          {job && (
            <div>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <h4 style={{ fontSize: 16 }}>{job.repo || job.fullName}</h4>
                <span className={'badge ' + (job.status === 'failed' ? 'danger' : job.status === 'pushed' ? '' : 'warn')}>{job.status}</span>
              </div>
              {job.title && <div style={{ fontSize: 15, color: '#eafff2', fontWeight: 600, marginBottom: 4 }}>{job.title}</div>}
              {job.summary && <div className="muted" style={{ fontSize: 13.5, marginBottom: 8 }}>{job.summary}</div>}
              {job.files && <div className="row" style={{ marginBottom: 8 }}>{job.files.map(f => <span key={f} className="badge muted">{f}</span>)}</div>}
              {job.commit && <div className="code">commit {job.commit}{job.branch ? '\nbranch ' + job.branch : ''}{job.pushed ? '\n✔ pushed to origin' : ''}{job.htmlUrl ? '\nrepo: ' + job.htmlUrl : ''}{job.repo && job.repo.fullName ? '\nrepo: ' + job.repo.fullName : ''}{job.pushError ? '\n(push skipped: ' + job.pushError + ')' : ''}\n{job.localDir ? '\nlocal clone: ' + job.localDir : ''}{job.diffStat ? '\n\n' + job.diffStat : ''}</div>}
              {job.error && <div className="code" style={{ color: '#ffb3b3', marginTop: 8 }}>{job.error}</div>}
              <ul className="steps">{job.steps && job.steps.map((s, i) => <li key={i}>{s.s}</li>)}</ul>
            </div>
          )}
          <div className="divider" />
          <div className="card-title">Contribution History ({contrib.length})</div>
          {!contrib.length && <div className="empty">No contributions yet.</div>}
          {contrib.slice(0, 10).map(c => (
            <div key={c.id} className="proj" style={{ cursor: 'pointer' }} onClick={() => setJob(c)}>
              <div className="row" style={{ justifyContent: 'space-between' }}><h4>{c.repo}</h4><span className={'badge ' + (c.status === 'failed' ? 'danger' : c.status === 'pushed' ? '' : 'warn')}>{c.status}</span></div>
              <p>{c.title || c.idea || '—'} · {c.commit ? c.commit.slice(0, 8) : ''}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

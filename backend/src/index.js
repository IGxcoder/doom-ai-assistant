require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { db, save, audit, flush } = require('./memory');
const { issueToken, authRequired, loginPassword, safeEqual } = require('./auth');
const ai = require('./ai');
const email = require('./email');
const gmail = require('./gmail');
const coding = require('./coding');
const assistant = require('./assistant');
const resume = require('./resume');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use('/api/', rateLimit({ windowMs: 60 * 1000, limit: 240, standardHeaders: true, legacyHeaders: false, skip: (req) => req.path.startsWith('/health') }));

const WEB_DIST = path.join(__dirname, '..', '..', 'web', 'dist');
app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));

// ---------- health / config ----------
// Ultra-light ping for cron-job.org (tiny response — never "output too large").
app.get('/api/ping', (req, res) => res.json({ ok: true }));
app.get('/api/health', (req, res) => res.json({
  ok: true, name: 'DOOM', time: Date.now(),
  ai: !!ai.key(), gmail: gmail.configured(), gmailMode: gmail.mode(),
  deviceOnline: (() => { const d = db.devices.find(x => x.id === 'device'); return d ? (Date.now() - d.lastSeen < 90000) : false; })(),
  version: '1.0.0'
}));

// ---------- auth ----------
app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  const expected = loginPassword();
  if (!expected) return res.status(500).json({ error: 'LOGIN_PASSWORD not configured on server' });
  if (!password || !safeEqual(password, expected)) { audit('login.fail', { ip: req.ip }); return res.status(401).json({ error: 'Invalid credentials' }); }
  audit('login.ok', { ip: req.ip });
  res.json({ token: issueToken(), user: { name: db.settings.profile?.name || 'Master' } });
});
app.get('/api/auth/me', authRequired, (req, res) => res.json({ user: { sub: req.user.sub, name: db.settings.profile?.name || 'Master' } }));

// ---------- settings / profile / resume ----------
app.get('/api/settings', authRequired, (req, res) => {
  const s = db.settings || {};
  res.json({ profile: s.profile || {}, resumeName: s.resumeName || null, resumeSize: s.resumeBase64 ? Math.round(s.resumeBase64.length * 0.75) : 0, resumeBase64: s.resumeBase64 || null, hasOpenAI: !!ai.key(), gmail: gmail.configured(), gmailMode: gmail.mode() });
});
app.put('/api/settings', authRequired, (req, res) => {
  const b = req.body || {};
  db.settings = db.settings || {};
  if (b.profile) db.settings.profile = { ...(db.settings.profile || {}), ...b.profile };
  if (b.resumeBase64 !== undefined) { db.settings.resumeBase64 = b.resumeBase64; db.settings.resumeName = b.resumeName || db.settings.resumeName || 'resume.pdf'; }
  if (b.resumeName !== undefined && !b.resumeBase64) db.settings.resumeName = b.resumeName;
  save(); res.json({ ok: true, profile: db.settings.profile || {}, resumeName: db.settings.resumeName || null });
});
app.get('/api/settings/resume', authRequired, (req, res) => {
  const s = db.settings || {};
  if (!s.resumeBase64) return res.status(404).json({ error: 'No resume uploaded' });
  res.setHeader('Content-Disposition', `attachment; filename="${s.resumeName || 'resume.pdf'}"`);
  res.setHeader('Content-Type', 'application/pdf');
  res.send(Buffer.from(s.resumeBase64, 'base64'));
});

// ---------- resume parser ----------
// Parses an uploaded resume (base64) OR the resume already saved in settings into a profile.
app.post('/api/resume/parse', authRequired, async (req, res) => {
  try {
    const b = req.body || {};
    let base64 = b.resumeBase64;
    let filename = b.resumeName || 'resume.pdf';
    if (!base64) {
      const s = db.settings || {};
      base64 = s.resumeBase64; filename = s.resumeName || 'resume.pdf';
    }
    if (!base64) return res.status(400).json({ error: 'No resume provided (upload one or set resumeBase64)' });
    const buf = Buffer.from(String(base64).split(',').pop(), 'base64');
    const parsed = await resume.parse(buf, filename);
    // keep the raw resume saved too, so the letter writer can attach it
    db.settings = db.settings || {};
    if (b.saveResume !== false) { db.settings.resumeBase64 = String(base64).split(',').pop(); db.settings.resumeName = filename; }
    save();
    res.json(parsed);
  } catch (e) { console.error('[resume]', e.message); res.status(500).json({ error: e.message }); }
});

// ---------- resume tailor (same file, format kept, AI-verified till 100% JD skill match) ----------
app.post('/api/resume/tailor', authRequired, async (req, res) => {
  try {
    const b = req.body || {};
    let base64 = b.resumeBase64, filename = b.resumeName || 'resume.docx';
    if (!base64) { const s = db.settings || {}; base64 = s.resumeBase64; filename = s.resumeName || 'resume.docx'; }
    if (!base64) return res.status(400).json({ error: 'No resume provided' });
    if (!b.jobDescription) return res.status(400).json({ error: 'jobDescription required' });
    const buf = Buffer.from(String(base64).split(',').pop(), 'base64');
    const out = await resume.tailor(buf, filename, b.jobDescription);
    const outB64 = out.buffer.toString('base64');
    if (b.saveResume !== false) {
      db.settings = db.settings || {};
      db.settings.resumeBase64 = outB64;
      db.settings.resumeName = out.filename;
      save();
    }
    res.json({ ok: true, pct: out.pct, skills: out.skills, present: out.present, missing: out.missing, attempts: out.attempts, resumeBase64: outB64, resumeName: out.filename });
  } catch (e) { console.error('[resume-tailor]', e.message); res.status(500).json({ error: e.message }); }
});

// ---------- DOOM chat ----------
app.post('/api/chat', authRequired, async (req, res) => {
  try {
    const { message, conversationId, context } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ error: 'message required' });
    const out = await assistant.converse(conversationId || 'main', String(message), { context: context || {} });
    res.json(out);
  } catch (e) { console.error('[chat]', e.message); res.status(500).json({ error: e.message }); }
});
app.get('/api/conversations', authRequired, (req, res) => res.json(db.conversations.map(c => ({ id: c.id, createdAt: c.createdAt, count: c.messages.length, last: c.messages[c.messages.length - 1] }))));
app.get('/api/conversations/:id', authRequired, (req, res) => {
  const c = db.conversations.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' }); res.json(c);
});
app.delete('/api/conversations/:id', authRequired, (req, res) => { db.conversations = db.conversations.filter(x => x.id !== req.params.id); save(); res.json({ ok: true }); });

// ---------- voice: STT + TTS ----------
app.post('/api/voice/transcribe', authRequired, async (req, res) => {
  try {
    const { audioBase64, filename, language } = req.body || {};
    if (!audioBase64) return res.status(400).json({ error: 'audioBase64 required' });
    const text = await ai.transcribe(audioBase64, filename || 'speech.m4a', language);
    res.json({ text });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/voice/tts', authRequired, async (req, res) => {
  try {
    const { text, voice, instructions } = req.body || {};
    if (!text) return res.status(400).json({ error: 'text required' });
    const buf = await ai.tts(String(text), { voice, instructions });
    res.setHeader('Content-Type', 'audio/mpeg'); res.setHeader('Cache-Control', 'no-store'); res.send(buf);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- email automation ----------
app.get('/api/email/drafts', authRequired, (req, res) => res.json(db.drafts.map(email.hydrate)));
app.post('/api/email/scan', authRequired, async (req, res) => {
  try { const items = await email.scanInbox({ max: req.body?.max || 25, pasted: req.body?.pasted }); res.json({ found: items.length, items }); }
  catch (e) { res.status(e.code === 'NO_GMAIL' ? 409 : 500).json({ error: e.message, code: e.code }); }
});
app.post('/api/email/write', authRequired, async (req, res) => {
  try {
    const { draftId, tone, language, jobDescription } = req.body || {};
    const d = await email.writeApplication(draftId, { tone, language, jobDescription }); res.json(email.hydrate(d));
  } catch (e) { res.status(e.code === 'NOT_FOUND' ? 404 : 500).json({ error: e.message }); }
});
app.post('/api/email/schedule', authRequired, (req, res) => {
  try {
    const d = email.scheduleAt(req.body?.draftId, null); // always next 9:00 AM IST unless explicit
    if (req.body?.scheduledAt) d.scheduledAt = req.body.scheduledAt;
    save(); res.json(email.hydrate(d));
  } catch (e) { res.status(404).json({ error: e.message }); }
});
app.post('/api/email/send-now', authRequired, async (req, res) => {
  try { res.json(await email.sendNow(req.body?.draftId)); } catch (e) { res.status(404).json({ error: e.message }); }
});
app.put('/api/email/drafts/:id', authRequired, (req, res) => {
  const d = db.drafts.find(x => x.id === req.params.id); if (!d) return res.status(404).json({ error: 'not found' });
  const b = req.body || {}; for (const k of ['appSubject', 'appBody', 'to', 'hrEmail']) if (b[k] !== undefined) d[k] = b[k];
  d.updatedAt = Date.now(); save(); res.json(email.hydrate(d));
});
app.delete('/api/email/drafts/:id', authRequired, (req, res) => { db.drafts = db.drafts.filter(d => d.id !== req.params.id); save(); res.json({ ok: true }); });
app.get('/auth/google/url', authRequired, (req, res) => res.json({ url: (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) ? gmail.authUrl(req) : null }));
app.get('/auth/google/callback', async (req, res) => {
  try {
    if (!req.query.code) return res.status(400).send('missing code');
    const { google } = require('googleapis');
    // Use the same origin the browser is already on (Render URL in prod, localhost locally) —
    // this must also be listed as an Authorized redirect URI on the Google OAuth client.
    const o = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, gmail.redirectUri(req));
    const { tokens } = await o.getToken(req.query.code);
    if (tokens.refresh_token) gmail.saveRefreshToken(tokens.refresh_token);
    res.send(`<pre style="background:#020403;color:#39ff14;padding:24px;font-size:14px">Gmail connected ✔\n\nRefresh token saved on server: ${tokens.refresh_token ? 'yes' : 'no (GOOGLE_REFRESH_TOKEN already set, or re-consent needed)'}\n\nYou can close this tab and go back to DOOM.</pre>`);
  } catch (e) { res.status(500).send(e.message); }
});
setInterval(() => { email.deliverDue().catch(() => { }); }, 60 * 1000).unref();

// ---------- coding agent ----------
app.get('/api/coding/projects', authRequired, async (req, res) => {
  try { res.json(await coding.findProjects({ topic: req.query.topic || 'machine-learning', language: req.query.language || 'Python', minStars: +(req.query.minStars || 800), limit: +(req.query.limit || 8) })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
// one-shot: find a trending AI/ML project -> build an advanced version -> create a NEW repo on the user's GitHub
app.post('/api/coding/autobuild', authRequired, async (req, res) => {
  try { const job = await coding.autoBuild(req.body || {}); const { localDir, ...j } = job; res.json(j); }
  catch (e) { res.status(500).json({ error: e.message, job: e.job }); }
});
app.get('/api/coding/contributions', authRequired, (req, res) => res.json(db.contributions.map(({ localDir, ...c }) => c)));
app.post('/api/coding/contribute', authRequired, async (req, res) => {
  try { const job = await coding.contribute(req.body || {}); const { localDir, ...c } = job; res.json(c); }
  catch (e) { res.status(500).json({ error: e.message, job: e.job }); }
});

// ---------- tasks ----------
app.get('/api/tasks', authRequired, (req, res) => res.json(db.tasks));
app.post('/api/tasks', authRequired, (req, res) => {
  const { title, due, priority } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title required' });
  res.json(assistant.addTask(title, { due: due ? new Date(due).getTime() : null, priority, source: 'api' }));
});
app.post('/api/tasks/quick', authRequired, (req, res) => {
  const { text } = req.body || {}; if (!text) return res.status(400).json({ error: 'text required' });
  const p = assistant.parseTask(text); res.json(assistant.addTask(p.title, { due: p.due, source: 'quick' }));
});
app.put('/api/tasks/:id', authRequired, (req, res) => {
  const t = db.tasks.find(x => x.id === req.params.id); if (!t) return res.status(404).json({ error: 'not found' });
  Object.assign(t, req.body || {}, { updatedAt: Date.now() }); save(); res.json(t);
});
app.delete('/api/tasks/:id', authRequired, (req, res) => { db.tasks = db.tasks.filter(x => x.id !== req.params.id); save(); res.json({ ok: true }); });

// ---------- device / accessibility bridge ----------
app.post('/api/device/ping', authRequired, (req, res) => res.json(assistant.markDeviceOnline({ id: 'device', ...(req.body || {}) })));
app.post('/api/device/message', authRequired, (req, res) => {
  const m = { id: 'm_' + Date.now(), text: req.body?.text || '', t: Date.now(), read: false };
  db.messages.unshift(m); if (db.messages.length > 200) db.messages.length = 200; save(); res.json(m);
});
app.get('/api/device/messages', authRequired, (req, res) => res.json(db.messages));
app.post('/api/ae/command', authRequired, (req, res) => res.json({ id: assistant.enqueueAE(req.body?.args || req.body, req.body?.convId, 'manual'), queued: true }));
app.get('/api/ae/next', authRequired, (req, res) => { assistant.markDeviceOnline({ id: 'device', ...(req.query.battery ? { battery: +req.query.battery } : {}) }); res.json({ command: assistant.nextAE() }); });
app.post('/api/ae/ack', authRequired, (req, res) => { res.json({ ok: true, command: assistant.ackAE(req.body?.id, req.body?.result) }); });
app.get('/api/ae/queue', authRequired, (req, res) => res.json((db.aeQueue.device || []).slice(-20).reverse()));

// ---------- logs ----------
app.get('/api/logs', authRequired, (req, res) => res.json(db.log.slice(0, 100)));

// ---------- SPA fallback (web dashboard) ----------
// Only serve the big HTML app for real UI routes. Everything else → tiny 404 JSON so
// monitoring/cron tools never download the whole web app ("output too large").
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) return res.status(404).json({ error: 'Not found' });
  const idx = path.join(WEB_DIST, 'index.html');
  // Serve the app only for the dashboard root + known client-side routes
  const uiRoutes = ['/', '/home', '/email', '/coding', '/tasks', '/settings', '/login'];
  const clean = req.path.replace(/\/$/, '') || '/';
  if (uiRoutes.includes(clean) && fs.existsSync(idx)) return res.sendFile(idx);
  if (fs.existsSync(idx) && !req.path.includes('.')) return res.sendFile(idx);
  res.status(404).json({ error: 'Not found' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  const server = app.listen(PORT, () => console.log(`[DOOM] backend listening on :${PORT}  ai=${!!ai.key()} gmail=${gmail.configured()}`));

  // ---- 24x7 keepalive: self-ping every 10 min so Render free tier never sleeps ----
  // Uses RENDER_EXTERNAL_URL (auto-set by Render) or PUBLIC_URL. Disabled if not set.
  const PUBLIC_URL = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '').replace(/\/$/, '');
  if (PUBLIC_URL) {
    const ping = () => { fetch(PUBLIC_URL + '/api/ping').catch(() => {}); };
    setInterval(ping, 10 * 60 * 1000).unref();
    setTimeout(ping, 60 * 1000).unref(); // first ping after 1 min
    console.log('[DOOM] self-keepalive every 10 min ->', PUBLIC_URL + '/api/ping');
  }

  const shutdown = () => { try { flush(); } catch { } server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
module.exports = app;

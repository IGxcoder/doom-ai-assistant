// Tiny API client. Base URL = same origin (backend serves the built web app).
import { app } from './appBridge';
const TOKEN_KEY = 'doom_token';

// Local mode (APK): direct OpenAI calls from the WebView, no cloud backend needed.
const LOCAL = (typeof window !== 'undefined' && window.DOOM_LOCAL) || null;
export const isLocal = !!LOCAL && LOCAL.mode === 'local';
const OAI = 'https://api.openai.com/v1';
async function localChat(body) {
  const r = await fetch(OAI + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LOCAL.key }, body: JSON.stringify(body) });
  if (!r.ok) { let t = await r.text(); throw new Error('OpenAI ' + r.status + ': ' + t.slice(0, 300)); }
  return r.json();
}
const DOOM_LOCAL_SYS = `You are DOOM — personal AI assistant with the regal dark persona of Doctor Doom. Serve your Master. Reply in the same language he used (English/Hindi/Hinglish). Plain spoken text only. When asked to control the phone, pick ONE action: open_app{app} / open{target} / tap{text} / type{text} / scroll{direction} / back / home / notify{title,text} / call{number|contact} / call_answer / call_end / screenshot{description} / volume{level} / torch{on} / brightness{level} / media{key} / battery / wifi{on} / bluetooth{on} / camera / lock / unlock / whatsapp{contact,message} / search{query,app} / download{query} / speaker{on} / reply_call{text}. Respond ONLY JSON: {"reply":"...","action":null|{"tool":"doom_phone","args":{...}}}.`;

async function localRequest(path, body = {}, method = 'GET') {
  if (path === '/api/auth/login') { if (body.password === 'Vansham@2010') return { token: 'local-token', user: { name: 'Master' } }; throw new Error('Invalid credentials'); }
  if (path === '/api/auth/me') return { user: { sub: 'owner', name: 'Master' } };
  if (path === '/api/health') return { ok: true, name: 'DOOM', time: Date.now(), ai: !!LOCAL.key, local: true, version: '1.0.0-local' };
  if (path === '/api/chat') {
    const msgs = [{ role: 'system', content: DOOM_LOCAL_SYS + '\n[Time: ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST]' }, { role: 'user', content: body.message }];
    const res = await localChat({ model: LOCAL.model, messages: msgs, temperature: 0.65, response_format: { type: 'json_object' } });
    const raw = res.choices?.[0]?.message?.content || '{}'; let out = {}; try { out = JSON.parse(raw); } catch { out = { reply: raw }; }
    const reply = out.reply || 'Command acknowledged, Master.';
    if (out.action && out.action.tool === 'doom_phone' && out.action.args && window.DoomPhone) { try { window.DoomPhone.run(JSON.stringify(out.action.args)); } catch {} }
    return { conversationId: body.conversationId || 'main', reply, actions: out.action && out.action.args ? [out.action.args] : [] };
  }
  if (path === '/api/email/scan') {
    const list = body.pasted || []; const HR = /\b(hr|human resources|recruit\w*|talent|hiring|careers?|jobs?|placement|staffing)\b/i; const found = [];
    for (const e of list) { const blob = `${e.from || ''} ${e.subject || ''} ${e.snippet || ''}`; if (!HR.test(blob) && !/\b(opening|vacancy|position|role|opportunity|apply|application|interview)\b/i.test(e.subject || '')) continue; found.push({ id: e.id || ('d_' + Date.now() + found.length), from: e.from || '', to: (blob.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [''])[0], subject: e.subject || '', snippet: e.snippet || '', company: '', role: e.subject || '', status: 'new' }); }
    localStorage.setItem('doom_drafts', JSON.stringify(found)); return { found: found.length, items: found };
  }
  if (path === '/api/email/write') {
    const drafts = JSON.parse(localStorage.getItem('doom_drafts') || '[]'); const d = drafts.find(x => x.id === body.draftId); if (!d) throw new Error('Draft not found');
    const sys = 'Write a formal job application email. Return ONLY JSON {"subject":"Application for <role> – <name>","body":"3-4 short formal paragraphs, end with Best regards + name + contact"}. Candidate: Vansham, vansham190@gmail.com';
    const res = await localChat({ model: LOCAL.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: `HR email: from ${d.from} subject ${d.subject} snippet ${d.snippet}` }], temperature: 0.6, response_format: { type: 'json_object' } });
    let j = {}; try { j = JSON.parse(res.choices?.[0]?.message?.content || '{}'); } catch {}
    d.appSubject = j.subject || `Application for ${d.role || 'the position'} – Vansham`; d.appBody = j.body || ''; d.status = 'written';
    localStorage.setItem('doom_drafts', JSON.stringify(drafts)); return { ...d, composeUrl: gmailLink(d) };
  }
  if (path === '/api/email/drafts') return JSON.parse(localStorage.getItem('doom_drafts') || '[]').map(d => ({ ...d, composeUrl: gmailLink(d) }));
  if (path.startsWith('/api/email/drafts/')) {
    const id = path.split('/').pop(); const drafts = JSON.parse(localStorage.getItem('doom_drafts') || '[]');
    if (method === 'DELETE') { localStorage.setItem('doom_drafts', JSON.stringify(drafts.filter(d => d.id !== id))); return { ok: true }; }
    const d = drafts.find(x => x.id === id); if (!d) throw new Error('not found');
    for (const k of ['appSubject', 'appBody', 'to', 'hrEmail']) if (body[k] !== undefined) d[k] = body[k];
    localStorage.setItem('doom_drafts', JSON.stringify(drafts)); return { ...d, composeUrl: gmailLink(d) };
  }
  if (path === '/api/email/schedule') { const drafts = JSON.parse(localStorage.getItem('doom_drafts') || '[]'); const d = drafts.find(x => x.id === body.draftId); if (!d) throw new Error('Draft not found'); const ist = new Date(Date.now() + 5.5 * 3600e3); const t = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 9, 0, 0) - 5.5 * 3600e3; d.scheduledAt = t <= Date.now() ? t + 86400e3 : t; d.status = 'scheduled'; localStorage.setItem('doom_drafts', JSON.stringify(drafts)); return { ...d, composeUrl: gmailLink(d) }; }
  if (path === '/api/email/send-now') { const drafts = JSON.parse(localStorage.getItem('doom_drafts') || '[]'); const d = drafts.find(x => x.id === body.draftId); return { sent: false, reason: 'Local mode — Gmail API connected nahi hai', composeUrl: d ? gmailLink(d) : '' }; }
  if (path === '/api/voice/tts') { const r = await fetch(OAI + '/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LOCAL.key }, body: JSON.stringify({ model: LOCAL.ttsModel, input: String(body.text || '').slice(0, 4000), voice: 'onyx', response_format: 'mp3', instructions: 'Deep gravelly menacing Doctor Doom iron-mask voice. Slow and theatrical. If text is Hindi/Hinglish speak naturally with Indian accent.' }) }); if (!r.ok) throw new Error('TTS failed ' + r.status); return r; }
  if (path === '/api/tasks') {
    if (method === 'GET') return JSON.parse(localStorage.getItem('doom_tasks') || '[]');
    const list = JSON.parse(localStorage.getItem('doom_tasks') || '[]'); const t = { id: 't_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), title: body.title || '', due: body.due || null, priority: body.priority || 'medium', done: false, createdAt: Date.now() }; list.unshift(t); localStorage.setItem('doom_tasks', JSON.stringify(list)); return t;
  }
  if (path === '/api/tasks/quick') { const list = JSON.parse(localStorage.getItem('doom_tasks') || '[]'); const text = String(body.text || ''); let due = null; const m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)/i); if (m) { let h = +m[1]; if (/pm/i.test(m[3]) && h < 12) h += 12; const d = new Date(); d.setHours(h, +(m[2] || 0), 0, 0); if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); due = d.getTime(); } const t = { id: 't_' + Date.now(), title: text.replace(/\b(remind me to|remind me|yaad dilana|yaad dila do)\b/gi, '').trim() || text, due, priority: 'medium', done: false, createdAt: Date.now() }; list.unshift(t); localStorage.setItem('doom_tasks', JSON.stringify(list)); return t; }
  if (path === '/api/settings') {
    if (method === 'PUT') { const cur = JSON.parse(localStorage.getItem('doom_settings') || '{}'); const next = { ...cur, ...body, profile: { ...(cur.profile || {}), ...(body.profile || {}) } }; localStorage.setItem('doom_settings', JSON.stringify(next)); return { ok: true, profile: next.profile, resumeName: next.resumeName || null }; }
    const cur = JSON.parse(localStorage.getItem('doom_settings') || '{}'); return { profile: cur.profile || {}, resumeName: cur.resumeName || null, resumeSize: cur.resumeBase64 ? Math.round(cur.resumeBase64.length * 0.75) : 0, resumeBase64: cur.resumeBase64 || null, hasOpenAI: !!LOCAL.key, gmail: false };
  }
  if (path === '/api/logs') return [];
  if (path === '/api/device/ping') return { ok: true };
  throw new Error('Local mode me ye feature backend cloud server chahta hai: ' + path);
}
function gmailLink(d) { return 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(d.to || '') + '&su=' + encodeURIComponent(d.appSubject || d.subject || '') + '&body=' + encodeURIComponent(d.appBody || ''); }

export async function localRaw(path, body) {
  if (isLocal && path === '/api/voice/tts') return localRequest(path, body);
  return null;
}

export function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(t) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); try { if (t) app.onToken(t); else app.onLogout(); } catch {} }

export async function api(path, { method = 'GET', body, raw = false, signal } = {}) {
  const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const t = getToken(); if (t) headers.Authorization = 'Bearer ' + t;
  if (isLocal && path.startsWith('/api/')) {
    try { const j = await localRequest(path, body || {}, method); return j; }
    catch (ex) { if (/Invalid credentials/i.test(ex.message)) throw ex; throw ex; }
  }
  const r = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal });
  if (r.status === 401) { setToken(''); window.dispatchEvent(new Event('doom:logout')); throw new Error('Session expired — login again'); }
  if (raw) { if (!r.ok) throw new Error('Request failed ' + r.status); return r; }
  const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  if (!r.ok) throw new Error(j.error || ('Request failed ' + r.status));
  return j;
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body: body || {} });
export const put = (p, body) => api(p, { method: 'PUT', body: body || {} });
export const del = (p) => api(p, { method: 'DELETE' });

// ---- Voice helpers ----
let currentAudio = null;
export function stopSpeaking() { try { if (currentAudio) { currentAudio.pause(); currentAudio = null; } window.speechSynthesis && window.speechSynthesis.cancel(); } catch { } }
export function isSpeaking() { return !!currentAudio && !currentAudio.paused; }

// Speak text with DOOM voice: backend OpenAI TTS first, browser speechSynthesis fallback.
export async function speak(text, { onStart, onEnd } = {}) {
  if (!text) return;
  stopSpeaking();
  onStart && onStart();
  try {
    const r = isLocal ? await localRaw('/api/voice/tts', { text }) : await api('/api/voice/tts', { method: 'POST', body: { text }, raw: true });
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    audio.onended = () => { URL.revokeObjectURL(url); currentAudio = null; onEnd && onEnd(); };
    audio.onerror = () => { currentAudio = null; onEnd && onEnd(); };
    await audio.play();
  } catch (e) {
    // fallback: browser TTS
    try {
      const u = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const v = voices.find(x => /en-IN|hi-IN/i.test(x.lang)) || voices.find(x => /en-GB|en-US/i.test(x.lang));
      if (v) u.voice = v;
      u.pitch = 0.35; u.rate = 0.9; u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
      u.onend = () => onEnd && onEnd();
      window.speechSynthesis.speak(u);
    } catch { onEnd && onEnd(); }
  }
}

// Browser speech recognition (works in Chrome / Edge / Android Chrome)
export function createRecognizer({ onResult, onEnd, onError, lang = 'en-IN' } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  const rec = new SR();
  rec.lang = lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  rec.onresult = (ev) => {
    let finalText = '', interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const t = ev.results[i][0].transcript;
      if (ev.results[i].isFinal) finalText += t; else interim += t;
    }
    onResult && onResult({ finalText, interim });
  };
  rec.onerror = (e) => onError && onError(e.error || 'error');
  rec.onend = () => onEnd && onEnd();
  return rec;
}

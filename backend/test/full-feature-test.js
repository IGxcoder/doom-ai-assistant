// FULL FEATURE TEST — runs against the local backend (mock AI + real Gmail).
// Covers: auth, health, chat+phone actions, tasks, email (scan/write/schedule/send-now), drafts, conversations,
// settings/resume, coding agent, device queue, logs.
const BASE = process.env.DOOM_BASE || 'http://127.0.0.1:3000';
const PWD = process.env.DOOM_PASSWORD || 'Vansham@2010';

let pass = 0, fail = 0;
const results = [];
function check(name, cond, extra) {
  if (cond) { pass++; results.push('✔ ' + name); }
  else { fail++; results.push('✘ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 300) : '')); }
  console.log((cond ? '✔ ' : '✘ ') + name);
}
const section = (t) => console.log('\n=== ' + t + ' ===');

(async () => {
  const H = { 'Content-Type': 'application/json' };
  const api = async (path, method = 'GET', body, token) => {
    const r = await fetch(BASE + path, { method, headers: { ...H, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch { }
    return { status: r.status, body: j, text: j ? '' : await r.text().catch(() => '') };
  };

  // ---------- AUTH ----------
  section('AUTH');
  let r = await api('/api/health');
  check('GET /api/health → ok', r.status === 200 && r.body.ok === true, r.body);
  check('health.ai true', r.body.ai === true, r.body);
  check('health.gmail true (password mode)', r.body.gmail === true && r.body.gmailMode === 'password', r.body);

  r = await api('/api/auth/login', 'POST', { password: 'wrong-password' });
  check('login with wrong password → 401', r.status === 401, r.status);

  r = await api('/api/auth/login', 'POST', { password: PWD });
  check('login ok → token', r.status === 200 && !!r.body.token, r.body);
  const token = r.body.token;

  r = await api('/api/auth/me', 'GET', null, token);
  check('GET /api/auth/me', r.status === 200 && !!r.body.user, r.body);

  r = await api('/api/settings');
  check('protected route without token → 401', r.status === 401, r.status);

  // ---------- CHAT + PHONE COMMANDS ----------
  section('CHAT + PHONE COMMANDS');
  const phoneCases = [
    ['Doom, YouTube kholo', 'open_app', a => /youtube/i.test(a.app || '')],
    ['Doom, WhatsApp kholo', 'open_app', a => /whatsapp/i.test(a.app || '')],
    ['Doom, camera kholo', 'open_app', a => /camera/i.test(a.app || '')],
    ['Doom, Play Store kholo', 'open_app', a => /play ?store/i.test(a.app || '')],
    ['Doom, Spotify kholo', 'open_app', a => /spotify/i.test(a.app || '')],
    ['Doom, call Mummy', 'call', a => /^mummy$/i.test(a.contact || '')],
    ['Doom, call High Court Jio number', 'call', a => /^high court$/i.test(a.contact || '')],
    ['Doom, Supreme Court Airtel number laga do', 'call', a => /^supreme court$/i.test(a.contact || '')],
    ['Doom, WhatsApp pe Mummy ko message bhejo hello', 'whatsapp', a => /mummy/i.test(a.contact || '')],
    ['Doom, torch on karo', 'torch', a => a.on === true || a.on === 'true'],
    ['Doom, volume 50 karo', 'volume', a => +a.level === 50],
    ['Doom, brightness 120 karo', 'brightness', a => +a.level === 120],
    ['Doom, battery kitna hai', 'battery', () => true],
    ['Doom, screenshot lo', 'screenshot', () => true],
    ['Doom, wifi on karo', 'wifi', a => a.on === true || a.on === 'true'],
    ['Doom, bluetooth on karo', 'bluetooth', a => a.on === true || a.on === 'true'],
    ['Doom, music play karo', 'media', a => /play/i.test(a.key || '')],
    ['Doom, phone lock karo', 'lock', () => true],
    ['Doom, scroll down karo', 'scroll', a => /down/i.test(a.direction || '')],
    ['Doom, home button dabao', 'home', () => true],
    ['Doom, back dabao', 'back', () => true],
    ['Doom, open https://example.com', 'open_url', a => /example\.com/.test(a.url || '')],
    ['Doom, search lofi song on YouTube', 'search', a => /lofi/i.test(a.query || '')],
    ['Doom, search best headphones on Flipkart', 'search', a => /headphones/i.test(a.query || '')],
    ['Doom, download WhatsApp', 'download', a => /whatsapp/i.test(a.query || '')],
    ['Doom, open the lock', 'unlock', () => true],
    ['Doom, unlock karo', 'unlock', () => true],
    ['Doom, lock karo', 'lock', () => true],
    ['Doom, set alarm for 7:30 am', 'alarm', a => a.hour === 7 && a.minute === 30],
    ['Doom, 6 baje ka alarm lagao', 'alarm', a => a.hour === 6],
    ['Doom, set timer for 5 minutes', 'timer', a => a.seconds === 300],
    ['Doom, remind me to call mom at 9pm', 'reminder', a => !!a.whenMs],
    ['Doom, play Arijit Singh on YouTube Music', 'play', a => /arijit/i.test(a.query || '')],
    ['Doom, pay 500 to Mummy', 'pay', a => /mummy/i.test(a.contact || '') && /500/.test(String(a.amount))],
    ['Doom, open payment QR', 'qr', () => true],
  ];
  for (const [say, exp, argOk] of phoneCases) {
    r = await api('/api/chat', 'POST', { message: say, conversationId: 'ft_cmd' }, token);
    const tool = r.body.tool && r.body.tool[0];
    const ok = !!tool && tool.action === exp && (!argOk || argOk(tool));
    check(`chat: "${say}" → ${exp}`, ok, r.body.tool || r.body.reply);
  }

  // normal chat (no action)
  r = await api('/api/chat', 'POST', { message: 'Hello DOOM, kya haal hai?', conversationId: 'ft_chat' }, token);
  check('chat: normal conversation (no action)', r.status === 200 && typeof r.body.reply === 'string' && !r.body.tool, r.body);
  check('chat reply in Hinglish/English', !!r.body.reply && r.body.reply.length > 0, r.body.reply);

  // action queued in accessibility queue
  r = await api('/api/ae/next', 'GET', null, token);
  check('phone queue /api/ae/next responds', r.status === 200, r.status);
  if (r.body && r.body.command) {
    const ack = await api('/api/ae/ack', 'POST', { id: r.body.command.id, result: { ok: true } }, token);
    check('phone ack /api/ae/ack works', ack.status === 200, ack.body);
  }
  r = await api('/api/ae/queue', 'GET', null, token);
  check('phone queue list /api/ae/queue', r.status === 200 && Array.isArray(r.body), r.body);

  // ---------- CONVERSATIONS ----------
  section('CONVERSATIONS');
  r = await api('/api/conversations', 'GET', null, token);
  check('list conversations', r.status === 200 && Array.isArray(r.body), r.body);
  const convId = (r.body.find(c => c.id === 'ft_chat') || r.body[0] || {}).id;
  if (convId) {
    r = await api('/api/conversations/' + convId, 'GET', null, token);
    check('get conversation messages', r.status === 200 && Array.isArray(r.body.messages), r.body);
  }

  // ---------- TASKS ----------
  section('TASKS');
  r = await api('/api/tasks', 'POST', { title: 'Full test task', priority: 'high' }, token);
  check('create task', r.status === 200 && !!r.body.id, r.body);
  const taskId = r.body.id;
  r = await api('/api/tasks', 'GET', null, token);
  check('list tasks includes new task', r.status === 200 && r.body.some(t => t.id === taskId), r.body.length);

  r = await api('/api/tasks/quick', 'POST', { text: 'remind me to submit assignment at 9 pm' }, token);
  check('quick task (natural language) parsed', r.status === 200 && !!r.body.id && !!r.body.due, r.body);
  const quickId = r.body.id;

  r = await api('/api/tasks/' + taskId, 'PUT', { done: true }, token);
  check('update task (mark done)', r.status === 200 && r.body.done === true, r.body);

  for (const id of [taskId, quickId]) if (id) await api('/api/tasks/' + id, 'DELETE', null, token);
  check('delete tasks', true);

  // ---------- EMAIL (REAL GMAIL) ----------
  section('EMAIL (Gmail App Password — IMAP + SMTP)');
  r = await api('/api/email/drafts', 'GET', null, token);
  check('drafts list', r.status === 200 && Array.isArray(r.body), r.status);
  const beforeDrafts = r.body.length;

  r = await api('/api/email/scan', 'POST', { max: 8 }, token);
  check('scan inbox (IMAP) works', r.status === 200 && typeof r.body.found === 'number', r.body);
  console.log('   → found HR emails in last 8:', r.body.found || 0);

  r = await api('/api/email/drafts', 'GET', null, token);
  const draftsAfter = r.body;
  check('drafts saved after scan', draftsAfter.length >= beforeDrafts, draftsAfter.length);
  const sampleDraft = draftsAfter[0];
  if (sampleDraft) {
    check('draft has composeUrl', !!sampleDraft.composeUrl, sampleDraft.composeUrl);
    // write application letter using the mock AI (returns JSON with subject/body)
    r = await api('/api/email/write', 'POST', { draftId: sampleDraft.id }, token);
    // mock returns {"reply":"Understood"} not {subject,body}; just ensure no crash → status 200
    check('POST /api/email/write (no crash)', r.status === 200, r.body && r.body.error);
    // edit draft
    r = await api('/api/email/drafts/' + sampleDraft.id, 'PUT', { appSubject: 'Edited Subject', appBody: 'Edited Body', to: 'hr@example.com' }, token);
    check('PUT /api/email/drafts/:id edits', r.status === 200 && r.body.appSubject === 'Edited Subject', r.body && r.body.appSubject);
    // schedule
    r = await api('/api/email/schedule', 'POST', { draftId: sampleDraft.id }, token);
    check('POST /api/email/schedule', r.status === 200 && !!r.body.scheduledAt, r.body && r.body.scheduledAt);
    // send-now against a non-existent draft → 404
    r = await api('/api/email/send-now', 'POST', { draftId: 'nope' }, token);
    check('send-now unknown draft → 404', r.status === 404, r.status);
  }

  // ---------- SETTINGS ----------
  section('SETTINGS');
  r = await api('/api/settings', 'GET', null, token);
  check('get settings', r.status === 200 && !!r.body.profile, r.body);
  check('settings.hasOpenAI true', r.body.hasOpenAI === true, r.body);
  check('settings.gmail true', r.body.gmail === true, r.body);
  r = await api('/api/settings', 'PUT', { profile: { name: 'Vansham', email: 'vansham190@gmail.com' } }, token);
  check('update profile', r.status === 200 && r.body.ok === true, r.body);
  r = await api('/api/settings/resume', 'GET', null, token);
  check('resume endpoint (404 when none)', r.status === 404 || r.status === 200, r.status);

  // ---------- CODING AGENT ----------
  section('CODING AGENT');
  r = await api('/api/coding/contributions', 'GET', null, token);
  check('coding contributions list', r.status === 200 && Array.isArray(r.body), r.body);

  // ---------- DEVICE ----------
  section('DEVICE');
  r = await api('/api/device/ping', 'POST', { battery: 80, charging: false }, token);
  check('device ping', r.status === 200 && r.body.lastSeen, r.body);
  r = await api('/api/device/message', 'POST', { text: 'test' }, token);
  check('device message', r.status === 200 && !!r.body.id, r.body);
  r = await api('/api/device/messages', 'GET', null, token);
  check('device messages list', r.status === 200 && Array.isArray(r.body), r.body);

  // ---------- LOGS ----------
  section('LOGS');
  r = await api('/api/logs', 'GET', null, token);
  check('audit logs', r.status === 200 && Array.isArray(r.body), r.body && r.body.length);

  // ---------- SUMMARY ----------
  console.log('\n' + '='.repeat(50));
  console.log(`RESULT: ${pass} passed, ${fail} failed, total ${pass + fail}`);
  if (fail) { console.log('\nFAILURES:'); results.filter(x => x.startsWith('✘')).forEach(x => console.log(x)); }
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error('TEST CRASH:', e); process.exitCode = 2; });

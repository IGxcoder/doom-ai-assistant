// Smoke test: boots the app on a random port and exercises the core endpoints (no external calls except optional OpenAI).
process.env.PORT = process.env.PORT || '3999';
const assert = require('assert');
const app = require('../src/index');

async function main() {
  const server = app.listen(3999);
  const base = 'http://127.0.0.1:3999';
  const call = async (method, p, body, token) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j; try { j = await r.json(); } catch { j = null; }
    return { status: r.status, json: j };
  };
  const results = [];
  const t = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message]); } };

  await t('health', async () => { const r = await call('GET', '/api/health'); assert.equal(r.status, 200); assert.equal(r.json.name, 'DOOM'); });
  await t('login rejects wrong password', async () => { const r = await call('POST', '/api/auth/login', { password: 'nope' }); assert.equal(r.status, 401); });
  let token;
  await t('login ok', async () => { const r = await call('POST', '/api/auth/login', { password: process.env.LOGIN_PASSWORD || 'Vansham@2010' }); assert.equal(r.status, 200); token = r.json.token; assert.ok(token); });
  await t('protected route requires auth', async () => { const r = await call('GET', '/api/tasks'); assert.equal(r.status, 401); });
  await t('tasks CRUD', async () => {
    const a = await call('POST', '/api/tasks', { title: 'Buy milk' }, token); assert.equal(a.status, 200);
    const q = await call('POST', '/api/tasks/quick', { text: 'remind me to call HR at 9 am' }, token); assert.equal(q.status, 200); assert.ok(q.json.due);
    const list = await call('GET', '/api/tasks', null, token); assert.ok(list.json.some(x => x.id === a.json.id));
    await call('DELETE', '/api/tasks/' + a.json.id, null, token);
    const list2 = await call('GET', '/api/tasks', null, token); assert.ok(!list2.json.some(x => x.id === a.json.id));
  });
  await t('email classify HR', async () => {
    const email = require('../src/email');
    const c1 = email.classify({ from: 'HR Team <hr@acme.com>', subject: 'Hiring: AI Intern opening', snippet: 'We are hiring interns' });
    assert.equal(c1.isHR, true);
    const c2 = email.classify({ from: 'friend@gmail.com', subject: 'party tonight', snippet: 'come fast' });
    assert.equal(c2.isHR, false);
    assert.ok(email.next9AM(Date.now()) > Date.now());
  });
  await t('device ping + AE queue roundtrip', async () => {
    await call('POST', '/api/device/ping', { battery: 80 }, token);
    const c = await call('POST', '/api/ae/command', { args: { action: 'open_app', app: 'YouTube' } }, token); assert.ok(c.json.id);
    const n = await call('GET', '/api/ae/next', null, token); assert.equal(n.json.command.args.app, 'YouTube');
    await call('POST', '/api/ae/ack', { id: n.json.command.id, result: { ok: true } }, token);
  });
  await t('settings + resume', async () => {
    const s = await call('PUT', '/api/settings', { profile: { name: 'Vansham' }, resumeBase64: Buffer.from('PDF').toString('base64'), resumeName: 'resume.pdf' }, token); assert.equal(s.status, 200);
    const g = await fetch(base + '/api/settings/resume', { headers: { Authorization: 'Bearer ' + token } }); assert.equal(g.status, 200);
  });
  if (process.env.LIVE_AI === '1') {
    await t('AI chat (live)', async () => {
      const r = await call('POST', '/api/chat', { message: 'Hello DOOM, open YouTube', context: { battery: 90 } }, token);
      assert.equal(r.status, 200, JSON.stringify(r.json)); assert.ok(r.json.reply); console.log('   AI reply:', r.json.reply, '| action:', JSON.stringify(r.json.tool));
    });
    await t('AI write application (live)', async () => {
      const scan = await call('POST', '/api/email/scan', { pasted: [{ id: 'x1', from: 'HR <hr@acme.com>', subject: 'Hiring AI Engineer', snippet: 'We are hiring AI Engineer. Apply by Friday.' }] }, token);
      assert.equal(scan.status, 200, JSON.stringify(scan.json)); assert.equal(scan.json.found, 1);
      const w = await call('POST', '/api/email/write', { draftId: scan.json.items[0].id }, token); assert.equal(w.status, 200, JSON.stringify(w.json)); assert.ok(w.json.appSubject); console.log('   Subject:', w.json.appSubject);
      const sc = await call('POST', '/api/email/schedule', { draftId: scan.json.items[0].id }, token); assert.equal(sc.json.status, 'scheduled');
    });
    await t('AI TTS returns mp3 (live)', async () => {
      const r = await fetch(base + '/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ text: 'Shaant raho, Master. DOOM sun raha hai.' }) });
      assert.equal(r.status, 200); const b = Buffer.from(await r.arrayBuffer()); assert.ok(b.length > 1000); console.log('   mp3 bytes:', b.length);
    });
  }
  for (const r of results) console.log(r[0], '-', r[1], r[2] ? ':: ' + r[2] : '');
  server.close();
  process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
}
main();

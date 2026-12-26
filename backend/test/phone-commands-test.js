// Fake Android system test: sends realistic day-to-day commands to the backend chat
// and checks that the correct phone action is returned.
// Run: node backend/test/phone-commands-test.js   (needs backend running on :3000)
const BASE = process.env.DOOM_BASE || 'http://127.0.0.1:3000';

const CASES = [
  // [spoken command, expected action name, expected arg check]
  { say: 'Doom, YouTube kholo', expect: 'open_app', arg: ['app', /youtube/i] },
  { say: 'Doom, WhatsApp kholo', expect: 'open_app', arg: ['app', /whatsapp/i] },
  { say: 'Doom, camera kholo', expect: 'open_app', arg: ['app', /camera/i] },
  { say: 'Doom, Play Store kholo', expect: 'open_app', arg: ['app', /play ?store/i] },
  { say: 'Doom, call Mummy', expect: 'call', arg: ['contact', /mummy/i] },
  { say: 'Doom, call High Court Jio number', expect: 'call', arg: ['contact', /^high court$/i] },
  { say: 'Doom, Supreme Court Airtel number laga do', expect: 'call', arg: ['contact', /^supreme court$/i] },
  { say: 'Doom, torch on karo', expect: 'torch', arg: ['on', v => v === true || v === 'true'] },
  { say: 'Doom, volume 50 karo', expect: 'volume', arg: ['level', v => v === 50 || v === '50'] },
  { say: 'Doom, phone ka battery kitna hai', expect: 'battery', arg: null },
  { say: 'Doom, screenshot lo', expect: 'screenshot', arg: null },
  { say: 'Doom, WhatsApp pe Mummy ko message bhejo hello', expect: 'whatsapp', arg: ['contact', /mummy/i] },
  { say: 'Doom, wifi on karo', expect: 'wifi', arg: ['on', v => v === true || v === 'true'] },
  { say: 'Doom, music play karo', expect: 'media', arg: ['key', /play/i] },
  { say: 'Doom, phone lock karo', expect: 'lock', arg: null },
];

(async () => {
  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: process.env.DOOM_PASSWORD || 'Vansham@2010' })
  });
  if (!loginRes.ok) { console.log('LOGIN FAIL', loginRes.status, await loginRes.text()); process.exit(1); }
  const { token } = await loginRes.json();
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

  let pass = 0, fail = 0;
  for (const c of CASES) {
    try {
      const r = await fetch(BASE + '/api/chat', { method: 'POST', headers: H, body: JSON.stringify({ message: c.say, conversationId: 'cmd_test_' + Date.now() }) });
      const j = await r.json();
      const tool = j.tool && j.tool[0] ? j.tool[0] : null;
      let ok = !!tool && String(tool.action || '').toLowerCase() === c.expect;
      let argInfo = '';
      if (ok && c.arg) {
        const [k, check] = c.arg;
        const v = tool[k];
        const good = typeof check === 'function' ? check(v) : check.test(String(v || ''));
        argInfo = ` ${k}=${JSON.stringify(v)} ${good ? '✔' : '✘'}`;
        if (!good) ok = false;
      }
      console.log((ok ? '✔' : '✘') + ' ' + c.say + '  →  ' + (tool ? JSON.stringify(tool) : 'NO ACTION') + argInfo + (ok ? '' : '\n   reply: ' + String(j.reply || '').slice(0, 150)));
      ok ? pass++ : fail++;
    } catch (e) { console.log('✘ ' + c.say + ' → ERROR ' + e.message); fail++; }
  }
  console.log(`\n== ${pass} passed, ${fail} failed of ${CASES.length} ==`);
})();

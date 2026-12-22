// UI QA via Chrome DevTools Protocol (Edge headless): opens DOOM web app, logs in, visits every tab, screenshots, reports console errors.
// Usage: node test/ui-cdp.js [port]
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CDP_PORT = 9333;
const URL = 'http://localhost:' + (process.argv[2] || 3998) + '/';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(__dirname, '..', '..', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const prof = path.join(require('os').tmpdir(), 'doom-cdp-' + Date.now());

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${prof}`, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`); const j = await r.json(); target = j.find(t => t.type === 'page'); if (target) break; } catch { } await sleep(400); }
  if (!target) throw new Error('Edge CDP not available');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE: ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('shot', name); };

  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL }); await sleep(3500);
  await shot('01-login');
  // login
  await evalJs(`(() => { const i = document.querySelector('input'); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(i, 'Vansham@2010'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(300);
  await evalJs(`document.querySelector('button.btn.primary').click()`);
  await sleep(4500);
  const loggedIn = await evalJs(`!!document.querySelector('.shell')`);
  console.log('logged in:', loggedIn);
  await shot('02-home-jarvis');
  for (const [label, file] of [['Email AI', '03-email'], ['Coding Agent', '04-coding'], ['Task Force', '05-tasks'], ['Settings', '06-settings'], ['JARVIS', '07-home-again']]) {
    await evalJs(`(() => { const b = [...document.querySelectorAll('.nav-item')].find(x => x.textContent.includes(${JSON.stringify(label)})); b && b.click(); return !!b; })()`);
    await sleep(1800); await shot(file);
  }
  // test adding a task through UI
  await evalJs(`(() => { const b = [...document.querySelectorAll('.nav-item')].find(x => x.textContent.includes('Task Force')); b.click(); })()`); await sleep(800);
  await evalJs(`(() => { const i = document.querySelector('input[placeholder*="remind me"]'); const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(i, 'QA test task at 9 am'); i.dispatchEvent(new Event('input', { bubbles: true })); const f = i.closest('form'); f.requestSubmit ? f.requestSubmit() : [...f.querySelectorAll('button')][0].click(); })()`);
  await sleep(1500); const hasTask = await evalJs(`document.body.innerText.includes('QA test task')`); console.log('task added via UI:', hasTask);
  await shot('08-task-added');
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await send('Browser.close').catch(() => { });
  try { proc.kill(); } catch { }
  process.exit(errors.length ? 2 : 0);
}
main().catch(e => { console.error('UI QA failed', e); process.exit(1); });

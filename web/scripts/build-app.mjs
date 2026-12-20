// Builds the web UI in "local APK mode" and copies it into the Android app assets:
//  - credentials are injected into index.html (window.DOOM_LOCAL)
//  - service worker registration is disabled for local (file://) mode
// Usage: node scripts/build-app.mjs   (reads backend/.env for OPENAI key + model)
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, '..');
const root = path.resolve(webDir, '..');
const envFile = path.join(root, 'backend', '.env');
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const e = { ...env, ...process.env };
e.DOOM_APP = '1';
e.DOOM_OPENAI_KEY = e.DOOM_OPENAI_KEY || e.OPENAI_API_KEY || '';
e.DOOM_OPENAI_MODEL = e.DOOM_OPENAI_MODEL || e.OPENAI_MODEL || 'gpt-4o-mini';
e.DOOM_TTS_MODEL = e.DOOM_TTS_MODEL || e.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
console.log('[build-app] key present:', !!e.DOOM_OPENAI_KEY, 'model:', e.DOOM_OPENAI_MODEL);

execSync('npx vite build --mode app', { cwd: webDir, env: e, stdio: 'inherit' });

const out = path.join(webDir, 'dist-app');
let html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
html = html.replace(/<script[^>]*type="module"[^>]*src="\.\/assets\/([^"]+)"[^>]*><\/script>/, '<script type="module" src="./assets/$1"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);

const assets = path.join(root, 'android', 'app', 'src', 'main', 'assets');
fs.mkdirSync(assets, { recursive: true });
for (const f of fs.readdirSync(assets)) if (f !== 'doom-logo.png') fs.rmSync(path.join(assets, f), { recursive: true, force: true });
const dest = path.join(assets, 'web');
fs.mkdirSync(dest, { recursive: true });
fs.cpSync(out, dest, { recursive: true });
console.log('[build-app] copied UI to', dest);

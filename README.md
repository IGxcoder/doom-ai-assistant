# DOOM — Sovereign AI Assistant (Doctor Doom × JARVIS)

Personal AI assistant inspired by **Doctor Doom's iron mask** with a **JARVIS-style 3D hologram**.
Speaks Hindi / Hinglish / English in a deep menacing DOOM voice, controls your phone, writes job
applications, contributes to AI/ML open-source projects and manages your tasks.

| Part | What it is | Where |
|---|---|---|
| 📱 **DOOM.apk** | Android app (WebView + native agent). Works **locally on the phone** — UI + OpenAI key are bundled inside. | `DOOM.apk` (root) |
| 🧠 **backend** | Node.js/Express cloud server: login (JWT), email automation, coding agent, tasks, phone command hub, OpenAI proxy (key **never** leaves the server) | `backend/` |
| 🌐 **web** | React + three.js futuristic dashboard (same UI that the APK bundles) | `web/` |
| ☁ **deploy** | Dockerfile, Render blueprint, Railway, docker-compose | `deploy/` |

---

## 1. Install the APK (phone-local mode — recommended start)

1. Copy `DOOM.apk` to the phone → tap to install (allow **Install unknown apps**).
2. Open **DOOM** → login password: `Vansham@2010` (local mode).
3. On **JARVIS** screen tap the permission buttons once:
   - **Accessibility Agent** → toggle **DOOM Agent** ON (this lets DOOM open apps, tap, type, screenshot, WhatsApp…)
   - **Notification Reader** → allow DOOM (reads WhatsApp/Gmail/SMS notifications)
   - **Display over apps** → for the call screen over lock screen
   - **Battery Unrestricted** → so DOOM never sleeps
   - **Device Admin** → only needed for "phone lock karo"
   - **Grant Runtime Permissions** → mic, camera, call, contacts
4. **Settings → DOOM Android Agent** → turn **AI Call Secretary** ON (auto answer calls as DOOM) and **Always Listening** ON.
5. Tap mic or type: *"Screenshot lo"*, *"YouTube kholo"*, *"Mummy ko call karo"*, *"Reminder lagao 9 baje task ka"*, *"WhatsApp par Amit ko bolo kal milte hain"*.

**What works locally (phone only):** chat, voice in/out (DOOM voice), phone control, calls + AI
call secretary, notifications, tasks, email scan/write/schedule (Gmail compose link, no auto-send),
screenshot, app open, WhatsApp send, torch, volume, brightness, media, battery, wifi.
**What needs the cloud backend:** Gmail inbox auto-scan + real Gmail API send, coding agent
(clone/commit/push to GitHub), web dashboard + phone control from anywhere.

> 🔐 API key note: to make local mode work without a server, the OpenAI key is **injected at build
> time only into your APK** (`web/scripts/build-app.mjs`). It is never in git. Anyone who gets your
> APK can extract it — rotate the key if you share the APK. In cloud mode the key stays only on the server.

### Build the APK yourself
```powershell
# 1) start backend once so you have backend/.env (OPENAI_API_KEY). Key never goes to git.
cd web
npm install
npm run build-app        # builds UI (local mode) → android/app/src/main/assets/web  (+ injects key)
cd ..\android
$env:JAVA_HOME='C:\Program Files\Eclipse Adoptium\jdk-17*'
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
gradle assembleDebug     # → app\build\outputs\apk\debug\app-debug.apk
```
Change the default cloud server at build time: `gradle assembleRelease -PdoomServer=https://your-server` (or change it
in the app's login screen → ⚙ Server).

---

## 2. Run the backend

```powershell
cd backend
npm install
# secrets live in backend/.env (already created locally, gitignored) — see .env.example
npm start                 # http://localhost:3000  (serves the web dashboard too)
npm test                  # smoke tests (add LIVE_AI=1 for live OpenAI tests)
```
`.env` keys: `LOGIN_PASSWORD`, `JWT_SECRET`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TTS_MODEL`,
optional `GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN` (Gmail API + Calendar), optional `OLLAMA_BASE_URL` fallback.

### Gmail "schedule send" reality check
Gmail's schedule-send is a Gmail **web UI** feature — the Gmail API can't set it directly. DOOM handles it in 3 layers:
1. **Gmail API connected** (`GOOGLE_*` env): backend sends the email at the scheduled time (default **9:00 AM IST**).
2. **No Gmail API**: the app/dashboard opens Gmail compose with the generated subject/body + resume attached (pre-filled) and a Calendar reminder at 9:00 AM; the app also notifies you at 9:00 AM.
3. Resume is uploaded once in **Email AI → Resume Vault** and auto-attached to every application.

---

## 3. Cloud deploy (always on — laptop off ho ya on)

**Render (free, one click):** push this repo to GitHub → Render → New → Blueprint → choose `deploy/render.yaml` → set `LOGIN_PASSWORD` and `OPENAI_API_KEY`.
**Railway / Fly.io / VPS:** `docker build -f deploy/Dockerfile .` and run with your env vars (`deploy/railway.json`, `deploy/docker-compose.yml`).
**VPS without Docker:** `cd web && npm install && npm run build && cd ../backend && npm install && node src/index.js` (under pm2/systemd).
Then in the APK login screen: ⚙ Server → paste `https://your-server` → login with `LOGIN_PASSWORD` → full cloud features (email auto-scan, coding agent, remote phone control from the web).

---

## 4. Features map

| Feature | How |
|---|---|
| **Email AI** | Paste HR emails (or Gmail inbox) → AI classifies HR/job mails → writes formal application (subject + body from your profile in Settings) → attach resume → schedule 9:00 AM IST → Gmail API send / compose link |
| **Coding agent** | Search GitHub AI/ML repos (machine-learning, llm, computer-vision…) → clone → AI reads codebase → writes an advanced feature + tests + README under `contrib/doom_ai/` → commits on branch → pushes if GitHub creds available |
| **Task management** | Natural language quick add ("kal 5 baje project submit karna"), due reminders (Android notifications), sync from cloud, spoken by DOOM |
| **Phone control** | AccessibilityService (`DoomAccessibilityService`) executes JSON actions from voice/chat/web: open_app, tap, type, scroll, back, home, screenshot (Android 11+), call, call_answer, call_end, speaker, volume, brightness, torch, media, battery, wifi, bluetooth, camera, lock, unlock, stay_awake, whatsapp, open_url, notify |
| **Call secretary** | `InCallService` + lock-screen overlay: incoming call → JARVIS screen → **Answer / Reject / Let DOOM handle it** → DOOM answers, speaks a polite greeting on speaker (Hindi/English), auto-answer toggle in Settings |
| **Always on** | Foreground service (`DoomService`) + boot receiver + battery-unrestricted + wake lock; polls cloud for remote commands and tasks |
| **3D JARVIS** | Three.js mask (procedural Doctor Doom mask), bloom, orbit rings, particles — blooms/pulses with real audio levels while DOOM speaks; listens animation while mic is on |
| **Voice** | Device SpeechRecognizer (en-IN, Hinglish supported) → backend OpenAI TTS (`gpt-4o-mini-tts`, voice `onyx`, DOOM-style instructions) → MP3 playback; device TTS fallback |

## 5. Security
- JWT auth (30 days), rate-limit on `/api`, bcrypt-free constant-time password compare, audit log.
- OpenAI key only in server env (cloud mode) — never in web bundle or source. Local APK build injects it into the APK only.
- `.gitignore` blocks `.env`, `*.keystore`, `backend/data`, `backend/work`.
- Never commit `backend/.env`. If a key was ever shared in a chat, **rotate it** at platform.openai.com.

## 6. Tests
- `backend/test/smoke.js` — API smoke tests (`LIVE_AI=1` for live OpenAI).
- `backend/test/ui-cdp.js` — headless Edge opens the dashboard, logs in, visits all tabs, screenshots in `screenshots/`.

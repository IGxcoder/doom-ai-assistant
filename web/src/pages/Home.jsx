import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Mic, Send, MicOff, Square, Sparkles } from 'lucide-react';
import { get, post, speak, stopSpeaking, createRecognizer, isLocal, localRaw } from '../api';
import Jarvis3D from '../components/Jarvis3D';
import { app, isApp } from '../appBridge';
import ErrorBoundary from '../components/ErrorBoundary';

const SUGGESTIONS = [
  'Hello DOOM, kya haal hai?',
  'Open YouTube on my phone',
  'Screenshot lo aur bhej do',
  'Take a screenshot',
  'Call Mummy',
  'Remind me to submit assignment at 9 pm',
  'Mera phone kitne percent charge par hai?',
];

export default function Home({ toast, onChanged }) {
  const [messages, setMessages] = useState(() => JSON.parse(localStorage.getItem('doom_chat') || '[]'));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [health, setHealth] = useState({});
  const [convId, setConvId] = useState(localStorage.getItem('doom_conv') || 'main');
  const logRef = useRef(); const recRef = useRef(null);
  const audioCtxRef = useRef(null); const analyserRef = useRef(null); const rafRef = useRef(0);
  const audioLevelRef = useRef(0);

  useEffect(() => { localStorage.setItem('doom_chat', JSON.stringify(messages.slice(-60))); if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [messages]);
  useEffect(() => { get('/api/health').then(setHealth).catch(() => { }); }, []);
  const toggleMicRef = useRef(() => {});
  useEffect(() => { window.doomStartVoice = () => toggleMicRef.current(); return () => { delete window.doomStartVoice; }; }, []);

  // Real audio-level metering for the 3D mask while DOOM speaks (falls back to a simulated pulse if blocked)
  const meterAudio = async (text) => {
    try {
      let r;
      if (isLocal) { r = await localRaw('/api/voice/tts', { text }); }
      else r = await fetch('/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('doom_token') || '') }, body: JSON.stringify({ text }) });
      if (!r.ok) throw new Error('tts failed');
      const buf = await r.arrayBuffer();
      if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      const ctx = audioCtxRef.current; if (ctx.state === 'suspended') await ctx.resume();
      const src = ctx.createBufferSource(); src.buffer = await ctx.decodeAudioData(buf);
      const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an); an.connect(ctx.destination);
      analyserRef.current = an;
      src.onended = () => { audioLevelRef.current = 0; setSpeaking(false); cancelAnimationFrame(rafRef.current); };
      setSpeaking(true); src.start();
      const data = new Uint8Array(an.frequencyBinCount);
      const tick = () => { an.getByteFrequencyData(data); let s = 0; for (let i = 0; i < 24; i++) s += data[i * 3]; audioLevelRef.current = Math.min(1, s / (24 * 140)); rafRef.current = requestAnimationFrame(tick); };
      tick();
      return true;
    } catch { return false; }
  };

  const say = useCallback(async (text) => {
    stopSpeaking(); setSpeaking(false);
    const ok = await meterAudio(text);
    if (!ok) {
      // fallback: speak + simulated mouth pulse
      setSpeaking(true); let t0 = Date.now(); const iv = setInterval(() => { audioLevelRef.current = 0.35 + Math.random() * 0.5; if (Date.now() - t0 > Math.max(1500, text.length * 55)) { clearInterval(iv); audioLevelRef.current = 0; setSpeaking(false); } }, 90);
      await speak(text, { onEnd: () => { clearInterval(iv); audioLevelRef.current = 0; setSpeaking(false); } });
    }
  }, []);

  const send = useCallback(async (raw) => {
    const text = (raw ?? input).trim(); if (!text || busy) return;
    setInput(''); setBusy(true); stopSpeaking(); setSpeaking(false);
    setMessages(m => [...m, { role: 'user', content: text }]);
    try {
      const ctx = { battery: navigator.getBattery ? undefined : undefined, time: new Date().toLocaleString() };
      try { if (navigator.getBattery) { const b = await navigator.getBattery(); ctx.battery = Math.round(b.level * 100); ctx.charging = b.charging; } } catch { }
      const r = await post('/api/chat', { message: text, conversationId: convId, context: ctx });
      setConvId(r.conversationId); localStorage.setItem('doom_conv', r.conversationId);
      setMessages(m => [...m, { role: 'assistant', content: r.reply }]);
      onChanged && onChanged();
      await say(r.reply);
    } catch (e) {
      const msg = e.message || 'Network error';
      const friendly = /credits|quota/i.test(msg)
        ? 'Master, AI provider ka quota/credit khatam ho gaya hai. Provider dashboard me check karo.'
        : /429|rate.?limit|too many/i.test(msg)
          ? 'Master, abhi bahut requests ho gayi hain (rate limit). Thodi der baad dobara try karo.'
          : /503|unavailable|high demand/i.test(msg)
            ? 'Master, AI model abhi busy hai (high demand). Thodi der baad try karo.'
            : msg;
      setMessages(m => [...m, { role: 'assistant', content: '⚠ ' + friendly }]);
      toast(friendly, true);
    } finally { setBusy(false); }
  }, [input, busy, convId, say, toast, onChanged]);

  const toggleMic = () => {
    if (listening) { recRef.current && recRef.current.stop(); setListening(false); return; }
    const rec = createRecognizer({
      onResult: ({ finalText, interim }) => { setInterim(interim); if (finalText) { setInterim(''); send(finalText); } },
      onEnd: () => { setListening(false); setInterim(''); },
      onError: (e) => { setListening(false); setInterim(''); if (e !== 'aborted' && e !== 'no-speech') toast('Mic error: ' + e + ' (Chrome/Edge me try karo)', true); }
    });
    if (!rec) return toast('Voice recognition is not supported in this browser — use Chrome/Edge or the DOOM Android app.', true);
    recRef.current = rec; setListening(true); stopSpeaking(); setSpeaking(false);
    try { rec.start(); } catch { setListening(false); }
  };

  toggleMicRef.current = toggleMic;
  const stop = () => { stopSpeaking(); setSpeaking(false); audioLevelRef.current = 0; setInterim(''); setListening(false); recRef.current && recRef.current.abort && recRef.current.abort(); };

  return (
    <div className="home fade-in">
      <div className="jarvis-stage">
        <ErrorBoundary speaking={speaking} listening={listening}>
          <Jarvis3D className="jarvis-canvas" speaking={speaking} listening={listening} audioLevelRef={audioLevelRef} />
        </ErrorBoundary>
        <div className="jarvis-overlay">
          <div className="jarvis-hud">
            <div>
              <div className="hud-name">DOOM</div>
              <div className="hud-state">{speaking ? 'SPEAKING…' : listening ? 'LISTENING…' : busy ? 'THINKING…' : 'ONLINE · AWAITING COMMAND'}</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="badge"><span className={'dot ' + (health.ai ? 'on' : 'off')} />AI</span>
              <span className="badge"><span className={'dot ' + (health.deviceOnline ? 'on' : 'off')} />Phone</span>
            </div>
          </div>
          <div>
            <div className="jarvis-caption">
              <div className={'wave ' + (speaking || listening ? 'on' : '')}><i /><i /><i /><i /><i /><i /><i /></div>
              <p>{interim ? '“' + interim + '”' : speaking ? messages.filter(m => m.role === 'assistant').slice(-1)[0]?.content || 'DOOM is speaking…' : listening ? 'Sun raha hoon, Master… boliye.' : busy ? 'Processing your command…' : '“I am DOOM. Speak, Master, and it shall be done.”'}</p>
            </div>
            <div className="voice-bar">
              <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder="Command DOOM… (English / हिंदी / Hinglish)" aria-label="Command input" />
              {(speaking || listening) && <button className="btn-icon" onClick={stop} title="Stop"><Square size={16} /></button>}
              <button className={'btn-icon voice-mic ' + (listening ? 'listening' : '')} onClick={toggleMic} title="Voice command">{listening ? <MicOff size={20} /> : <Mic size={20} />}</button>
              <button className="btn-icon voice-mic" onClick={() => send()} disabled={busy || !input.trim()} title="Send" style={{ background: input.trim() && !busy ? 'var(--green)' : undefined, color: input.trim() && !busy ? '#001a0c' : undefined }}>{busy ? <Sparkles size={18} className="spin" /> : <Send size={18} />}</button>
            </div>
          </div>
        </div>
      </div>

      <div className="side-stack">
        <div className="card">
          <div className="card-title">Command Console</div>
          <div className="chat-log" ref={logRef}>
            {!messages.length && <div className="empty">Abhi koi baat nahi hui. Neeche se ya mic dabake DOOM se baat karo — Hindi, Hinglish ya English me.</div>}
            {messages.map((m, i) => (<div key={i} className={'msg ' + m.role}><span className="who">{m.role === 'user' ? 'Master' : 'DOOM'}</span>{m.content}</div>))}
            {busy && <div className="msg assistant"><span className="who">DOOM</span>…thinking</div>}
          </div>
          <div className="quick-chips">
            {SUGGESTIONS.map(s => <button key={s} className="chip" onClick={() => send(s)} disabled={busy}>{s}</button>)}
          </div>
          {isLocal && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Local mode: chat, voice, screenshot, open apps, calls, tasks sab phone par hi chalega — internet sirf AI ke liye chahiye.</div>}
        </div>
        <div className="card">
          <div className="card-title">What DOOM Can Do</div>
          <div className="stat-grid">
            <div className="stat"><b>✉</b><span>Email AI</span></div>
            <div className="stat"><b>⌥</b><span>Coding Agent</span></div>
            <div className="stat"><b>☑</b><span>Task Force</span></div>
            <div className="stat"><b>📱</b><span>Phone Control</span></div>
          </div>
          {isApp && (
            <>
              <div className="divider" />
              <div className="card-title"><Sparkles size={13} /> Phone Permissions</div>
              <div className="row">
                <button className="btn sm" onClick={() => app.openAccessibility()}>Accessibility Agent</button>
                <button className="btn sm" onClick={() => app.openNotificationListener()}>Notification Reader</button>
                <button className="btn sm" onClick={() => app.openOverlay()}>Display over apps</button>
                <button className="btn sm" onClick={() => app.openBattery()}>Battery Unrestricted</button>
                <button className="btn sm" onClick={() => app.openDeviceAdmin()}>Device Admin (lock)</button>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn sm primary" onClick={() => app.startService()}>Start Always-On Service</button>
                <button className="btn sm ghost" onClick={() => app.requestPermissions()}>Grant Runtime Permissions</button>
              </div>
            </>
          )}
          <div className="divider" />
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>Phone commands work when the <b style={{ color: 'var(--green)' }}>DOOM Android app</b> is running with its Accessibility Agent enabled. Email, coding & tasks run fully on the cloud backend — laptop off ho ya on.</p>
        </div>
      </div>
    </div>
  );
}

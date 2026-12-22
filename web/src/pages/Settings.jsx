import React, { useEffect, useState } from 'react';
import { Save, ShieldCheck, Cpu, Smartphone, Server, Mail } from 'lucide-react';
import { get, put, post } from '../api';
import { app, isApp } from '../appBridge';

export default function Settings({ toast, logout }) {
  const [autoAnswer, setAutoAnswer] = useState(false); const [alwaysListen, setAlwaysListen] = useState(false); const [native, setNative] = useState(null);
  useEffect(() => { const ns = app.nativeStatus(); if (ns) { setNative(ns); setAutoAnswer(!!ns.autoAnswer); } setAlwaysListen(localStorage.getItem('doom_always_listen') === '1'); }, []);
  const toggleAuto = () => { const v = !autoAnswer; setAutoAnswer(v); app.setAutoAnswer(v); toast(v ? 'Auto-answer ON — DOOM will answer calls with AI' : 'Auto-answer OFF'); };
  const toggleListen = () => { const v = !alwaysListen; setAlwaysListen(v); localStorage.setItem('doom_always_listen', v ? '1' : '0'); app.setAlwaysListen(v); toast(v ? 'Always listening mode ON' : 'Always listening mode OFF'); };
  const [s, setS] = useState({ profile: {}, resumeName: null, resumeSize: 0, hasOpenAI: false, gmail: false });
  const [health, setHealth] = useState({});
  const [profile, setProfile] = useState({ name: '', email: '', phone: '', education: '', skills: '', experience: '' });
  const [logs, setLogs] = useState([]);
  useEffect(() => { get('/api/settings').then(x => { setS(x); setProfile(p => ({ ...p, name: 'Vansham', ...(x.profile || {}) })); }).catch(() => { }); get('/api/health').then(setHealth).catch(() => { }); get('/api/logs').then(setLogs).catch(() => { }); }, []);
  const set = (k) => (e) => setProfile(p => ({ ...p, [k]: e.target.value }));
  const save = async () => { try { await put('/api/settings', { profile }); toast('Profile saved — letters me use hoga'); } catch (e) { toast(e.message, true); } };
  const pingPhone = async () => { try { await post('/api/device/ping', { battery: null, note: 'web ping' }); toast('Ping sent'); } catch (e) { toast(e.message, true); } };

  return (
    <div className="fade-in" style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title"><ShieldCheck size={14} /> Security & Backend</div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div style={{ fontSize: 14.5, lineHeight: 1.7 }}>
            <div><Server size={13} /> Backend: <b style={{ color: 'var(--green)' }}>{health.ok ? 'ONLINE' : '…'}</b></div>
            <div><Cpu size={13} /> OpenAI AI: <b style={{ color: s.hasOpenAI ? 'var(--green)' : 'var(--amber)' }}>{s.hasOpenAI ? 'configured on server' : 'missing'}</b> <span className="muted">(key sirf server par rehti hai)</span></div>
            <div><Mail size={13} /> Gmail API: <b style={{ color: s.gmail ? 'var(--green)' : 'var(--amber)' }}>{s.gmail ? 'connected' : 'not connected'}</b></div>
            <div><Smartphone size={13} /> Phone (DOOM app): <b style={{ color: health.deviceOnline ? 'var(--green)' : 'var(--amber)' }}>{health.deviceOnline ? 'ONLINE' : 'offline'}</b></div>
          </div>
          <div className="row"><button className="btn ghost sm" onClick={pingPhone}>Ping phone</button><button className="btn danger sm" onClick={logout}>Logout</button></div>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 12, marginBottom: 0 }}>🔒 Security: OpenAI API key, JWT secret aur login password sirf backend environment me hain — app/website me kabhi embed nahi hote. Login token 30 din valid hota hai.</p>
      </div>
      {isApp && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-title"><Smartphone size={14} /> DOOM Android Agent</div>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className={'badge ' + (native?.accessibility ? '' : 'warn')}>Accessibility: {native?.accessibility ? 'ON' : 'OFF'}</span>
            <span className={'badge ' + (native?.service ? '' : 'warn')}>Service: {native?.service ? 'RUNNING' : 'STOPPED'}</span>
            <span className={'badge ' + (native?.overlay ? '' : 'warn')}>Overlay: {native?.overlay ? 'ON' : 'OFF'}</span>
          </div>
          <div className="row">
            <button className="btn sm primary" onClick={() => app.openAccessibility()}>Enable Accessibility Agent</button>
            <button className="btn sm" onClick={() => app.openNotificationListener()}>Notification Reader</button>
            <button className="btn sm" onClick={() => app.openOverlay()}>Display over apps</button>
            <button className="btn sm" onClick={() => app.openBattery()}>Battery Unrestricted</button>
            <button className="btn sm" onClick={() => app.openDeviceAdmin()}>Device Admin (Lock)</button>
          </div>
          <div className="divider" />
          <div className="row">
            <button className="btn sm" onClick={() => app.requestPermissions()}>Grant Runtime Permissions</button>
            <button className="btn sm" onClick={() => app.startService()}>Start Service</button>
            <button className="btn sm ghost" onClick={() => app.stopService()}>Stop Service</button>
          </div>
          <div className="divider" />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div><b style={{ color: '#eafff2' }}>AI Call Secretary (auto-answer)</b><div className="muted" style={{ fontSize: 12.5 }}>Incoming call par DOOM khud uthake caller se baat karega (JARVIS lock-screen par dikhega).</div></div>
            <button className={'btn sm ' + (autoAnswer ? 'primary' : 'ghost')} onClick={toggleAuto}>{autoAnswer ? 'ON' : 'OFF'}</button>
          </div>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <div><b style={{ color: '#eafff2' }}>Always Listening {alwaysListen && <span className="badge" style={{ marginLeft: 6 }}>{app.isListening() ? 'LISTENING' : 'starting…'}</span>}</b><div className="muted" style={{ fontSize: 12.5 }}>DOOM background me sunta rahega. Bolo “Doom, YouTube kholo” ya “Doom, call Mummy” — turant kaam karega (app band ho tab bhi).</div></div>
            <button className={'btn sm ' + (alwaysListen ? 'primary' : 'ghost')} onClick={toggleListen}>{alwaysListen ? 'ON' : 'OFF'}</button>
          </div>
        </div>
      )}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title">Candidate Profile (for application letters)</div>
        <div className="row"><div className="grow"><label>Full name</label><input value={profile.name} onChange={set('name')} /></div><div className="grow"><label>Email</label><input value={profile.email} onChange={set('email')} /></div><div className="grow"><label>Phone</label><input value={profile.phone} onChange={set('phone')} /></div></div>
        <label>Education / College</label><input value={profile.education} onChange={set('education')} placeholder="e.g. B.Tech CSE, XYZ University (2026)" />
        <label>Skills</label><input value={profile.skills} onChange={set('skills')} placeholder="e.g. Python, ML, React, Node.js, SQL" />
        <label>Experience / Projects</label><textarea value={profile.experience} onChange={set('experience')} placeholder="Short summary of internships/projects DOOM should mention" />
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary" onClick={save}><Save size={14} /> Save Profile</button></div>
      </div>
      <div className="card">
        <div className="card-title">Audit Log</div>
        {!logs.length && <div className="empty">No log entries.</div>}
        {logs.slice(0, 15).map((l, i) => <div key={i} className="muted" style={{ fontSize: 12.5, fontFamily: 'ui-monospace, monospace' }}>{new Date(l.t).toLocaleString()} · {l.action} {l.detail ? '· ' + JSON.stringify(l.detail).slice(0, 80) : ''}</div>)}
      </div>
    </div>
  );
}

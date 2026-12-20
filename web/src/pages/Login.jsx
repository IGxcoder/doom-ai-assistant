import React, { useState } from 'react';
import { Eye, EyeOff, LogIn, LoaderCircle } from 'lucide-react';
import { api, setToken, speak, isLocal } from '../api';
import Jarvis3D from '../components/Jarvis3D';
import { app, isApp } from '../appBridge';
import ErrorBoundary from '../components/ErrorBoundary';

export default function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [server, setServer] = useState(() => (isApp ? app.getServer() : ''));
  const [showServer, setShowServer] = useState(false);

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { password } });
      setToken(r.token); setWelcome(true);
      speak('Welcome back, Master. DOOM is online and awaiting your command.').catch(() => { });
      setTimeout(() => onLogin(r.user), 1200);
    } catch (ex) { setErr(ex.message || 'Access denied'); setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-bg"><ErrorBoundary simple speaking={welcome}><Jarvis3D speaking={welcome} /></ErrorBoundary></div>
      <form className="login-card" onSubmit={submit}>
        <img src="./doom-logo.png" alt="DOOM" className="login-logo" />
        <div className="login-title">DOOM</div>
        <div className="login-sub">Sovereign AI · Personal Assistant · Iron Mask Protocol</div>
        <div className="login-field">
          <input type={show ? 'text' : 'password'} placeholder="Enter access key" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" aria-label="Access key" />
          <button type="button" className="eye" onClick={() => setShow(s => !s)} aria-label="Toggle password">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        <button className="btn primary" style={{ width: '100%', padding: '13px' }} disabled={busy || !password}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <LogIn size={16} />} {busy ? 'Verifying…' : 'Enter the Lair'}
        </button>
        <div className="login-err">{err}</div>
        {isApp && (
          <div style={{ marginTop: 6, textAlign: 'center' }}>
            <button type="button" className="btn ghost sm" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', display: 'inline-flex' }} onClick={() => setShowServer(s => !s)}>{showServer ? 'Hide' : '⚙'} {isLocal ? 'Local mode · offline UI' : ('Server: ' + (server || 'default'))}</button>
            {showServer && (<div className="row" style={{ marginTop: 8 }}><input value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://your-doom-server.example" style={{ minWidth: 0 }} /><button type="button" className="btn sm primary" onClick={() => app.setServer(server)}>Save</button></div>)}
          </div>
        )}
        <div className="login-foot">EMAIL AUTOMATION · CODING AGENT · PHONE CONTROL · TASK FORCE</div>
      </form>
    </div>
  );
}

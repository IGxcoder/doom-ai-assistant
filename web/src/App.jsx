import React, { useEffect, useState, useCallback } from 'react';
import { Home as HomeIcon, Mail, Code2, ListTodo, Settings as SettingsIcon, LogOut, Menu, X } from 'lucide-react';
import { get, setToken, getToken } from './api';
import Login from './pages/Login';
import Home from './pages/Home';
import Email from './pages/Email';
import Coding from './pages/Coding';
import Tasks from './pages/Tasks';
import SettingsPage from './pages/Settings';

const NAV = [
  { key: 'home', label: 'JARVIS', icon: HomeIcon, title: 'DOOM', sub: 'Your sovereign AI — bolke ya likhke command do' },
  { key: 'email', label: 'Email AI', icon: Mail, title: 'Email Automation', sub: 'HR emails dhoondo, formal application likho, resume attach karo, 9:00 AM par schedule karo' },
  { key: 'coding', label: 'Coding Agent', icon: Code2, title: 'Coding Agent', sub: 'Advanced AI/ML open-source projects me khud contribution add karo' },
  { key: 'tasks', label: 'Task Force', icon: ListTodo, title: 'Task Management', sub: 'Tasks + reminders — phone se bolo, yahan manage karo' },
  { key: 'settings', label: 'Settings', icon: SettingsIcon, title: 'Settings', sub: 'Profile, security & backend status' }
];

export default function App() {
  const [authed, setAuthed] = useState(!!getToken());
  const [tab, setTab] = useState(() => localStorage.getItem('doom_tab') || 'home');
  const [toastMsg, setToastMsg] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [health, setHealth] = useState({});

  const toast = useCallback((msg, err = false) => { setToastMsg({ msg, err }); clearTimeout(toast._t); toast._t = setTimeout(() => setToastMsg(null), 3800); }, []);
  const logout = useCallback(() => { setToken(''); setAuthed(false); }, []);

  useEffect(() => { const onLogout = () => setAuthed(false); window.addEventListener('doom:logout', onLogout); return () => window.removeEventListener('doom:logout', onLogout); }, []);
  useEffect(() => { if (!authed) return; const check = () => get('/api/health').then(setHealth).catch(() => { }); check(); const iv = setInterval(check, 20000); return () => clearInterval(iv); }, [authed]);
  useEffect(() => { localStorage.setItem('doom_tab', tab); setMenuOpen(false); }, [tab]);
  useEffect(() => { window.doomOpenTab = (t) => { if (NAV.some(n => n.key === t)) setTab(t); }; return () => { delete window.doomOpenTab; }; }, []);
  useEffect(() => { if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !(window.DOOM_LOCAL && window.DOOM_LOCAL.mode === 'local')) navigator.serviceWorker.register('/sw.js').catch(() => { }); }, []);

  if (!authed) return <Login onLogin={(u) => { setAuthed(true); setTab('home'); toast('Welcome, ' + (u?.name || 'Master')); }} />;

  const cur = NAV.find(n => n.key === tab) || NAV[0];
  return (
    <div className="shell">
      <div className={'backdrop ' + (menuOpen ? 'show' : '')} onClick={() => setMenuOpen(false)} />
      <aside className={'sidebar ' + (menuOpen ? 'open' : '')}>
        <div className="brand"><img src="./doom-logo.png" alt="" /><div><b>DOOM</b><span>Sovereign AI</span></div><button className="btn-icon mobile-menu" style={{ marginLeft: 'auto', display: menuOpen ? 'inline-flex' : undefined }} onClick={() => setMenuOpen(false)}><X size={16} /></button></div>
        {NAV.map(n => { const I = n.icon; return <button key={n.key} className={'nav-item ' + (tab === n.key ? 'active' : '')} onClick={() => setTab(n.key)}><I size={18} /> {n.label}</button>; })}
        <div className="sidebar-foot">
          <div className="status-line"><span className={'dot ' + (health.ok ? 'on' : 'off')} /> Backend {health.ok ? 'online' : 'offline'}</div>
          <div className="status-line"><span className={'dot ' + (health.deviceOnline ? 'on' : 'off')} /> Phone {health.deviceOnline ? 'connected' : 'offline'}</div>
          <button className="nav-item" onClick={logout}><LogOut size={17} /> Logout</button>
        </div>
      </aside>
      <main className="main">
        <div className="topbar">
          <div className="row" style={{ gap: 12 }}>
            <button className="btn-icon mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Menu"><Menu size={18} /></button>
            <div><h2>{cur.title === 'DOOM' ? <>DOOM <span>· JARVIS</span></> : cur.title}</h2><div className="sub">{cur.sub}</div></div>
          </div>
          <span className="badge"><span className={'dot ' + (health.ok ? 'on' : 'off')} /> {health.version ? 'v' + health.version : 'DOOM'}</span>
        </div>
        {tab === 'home' && <Home toast={toast} />}
        {tab === 'email' && <Email toast={toast} />}
        {tab === 'coding' && <Coding toast={toast} />}
        {tab === 'tasks' && <Tasks toast={toast} />}
        {tab === 'settings' && <SettingsPage toast={toast} logout={logout} />}
      </main>
      {toastMsg && <div className={'toast ' + (toastMsg.err ? 'err' : '')}>{toastMsg.msg}</div>}
    </div>
  );
}

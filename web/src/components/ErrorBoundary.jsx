import React from 'react';

// Catches 3D/WebGL failures (some phones / emulators have no WebGL) and shows a CSS hologram
// fallback instead of crashing the whole app to a blank screen.
export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { try { console.warn('[DOOM] 3D view failed, using CSS fallback:', err && err.message); } catch { } }
  render() {
    if (!this.state.failed) return this.props.children;
    const { speaking, listening, simple = false } = this.props;
    const active = speaking || listening;
    return (
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 'env(safe-area-inset-top, 0px)', background: 'radial-gradient(ellipse at 50% 45%, rgba(30,120,70,0.35), rgba(3,7,5,0.98) 70%)', overflow: 'hidden' }}>
        <div style={{ position: 'relative', width: 'min(46vw, 240px)', height: 'min(46vw, 240px)', display: 'grid', placeItems: 'center', flex: 'none', background: 'transparent' }}>
          <div style={{ position: 'absolute', top: '-4%', left: '-4%', right: '-4%', bottom: '-4%', borderRadius: '50%', border: '2px solid rgba(61,255,143,0.55)', boxShadow: '0 0 40px rgba(61,255,143,0.35), inset 0 0 30px rgba(61,255,143,0.15)', animation: active ? 'doomSpin 3s linear infinite' : 'doomSpin 14s linear infinite' }} />
          <div style={{ position: 'absolute', top: '-12%', left: '-12%', right: '-12%', bottom: '-12%', borderRadius: '50%', border: '1px dashed rgba(61,255,143,0.35)', animation: 'doomSpinRev 22s linear infinite' }} />
          <img src="./doom-logo.png" alt="DOOM" style={{ width: '76%', height: '76%', borderRadius: '50%', objectFit: 'cover', position: 'relative', backgroundColor: 'transparent', filter: active ? 'drop-shadow(0 0 26px rgba(61,255,143,0.95))' : 'drop-shadow(0 0 14px rgba(61,255,143,0.6))', animation: active ? 'doomPulse 0.6s ease-in-out infinite' : 'doomPulse 2.8s ease-in-out infinite', transition: 'filter .2s' }} />
        </div>
        {simple && <div style={{ marginTop: 10, fontFamily: 'Orbitron, monospace', fontSize: 10, letterSpacing: 2.5, color: '#3dff8f', textTransform: 'uppercase', textShadow: '0 0 12px rgba(61,255,143,0.6)', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', padding: '0 12px', textAlign: 'center' }}>{speaking ? 'SPEAKING…' : listening ? 'LISTENING…' : ''}</div>}
        <style>{`@keyframes doomSpin{to{transform:rotate(360deg)}}@keyframes doomSpinRev{to{transform:rotate(-360deg)}}@keyframes doomPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}`}</style>
      </div>
    );
  }
}

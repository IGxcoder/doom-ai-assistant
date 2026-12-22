import React, { useEffect, useState, useRef } from 'react';
import { RefreshCw, Sparkles, Clock, Send, Paperclip, Check, Trash2, ExternalLink, Plus, LoaderCircle } from 'lucide-react';
import { get, post, del, put } from '../api';

const STATUS_BADGE = { new: 'badge', written: 'badge warn', scheduled: 'badge', sent: 'badge muted' };

function fmtTime(ms) { return new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', day: '10', month: 'short' }); }

export default function Email({ toast }) {
  const [drafts, setDrafts] = useState([]);
  const [selId, setSelId] = useState(null);
  const [scanning, setScanning] = useState(false); const [writing, setWriting] = useState(false); const [schedBusy, setSchedBusy] = useState(false);
  const [pasted, setPasted] = useState(''); const [showPaste, setShowPaste] = useState(false);
  const [settings, setSettings] = useState({}); const [resumeName, setResumeName] = useState('');
  const [resume, setResume] = useState(null);
  const [editSubject, setEditSubject] = useState(''); const [editBody, setEditBody] = useState(''); const [editTo, setEditTo] = useState('');
  const fileRef = useRef();

  const load = async () => { try { const [d, s] = await Promise.all([get('/api/email/drafts'), get('/api/settings')]); setDrafts(d); setSettings(s); setResumeName(s.resumeName || ''); if (!resume && (s.resumeBase64 || s.resumeName)) setResume({ name: s.resumeName, size: s.resumeSize }); } catch (e) { toast(e.message, true); } };
  useEffect(() => { load(); }, []);
  const sel = drafts.find(d => d.id === selId) || null;
  useEffect(() => { if (sel) { setEditSubject(sel.appSubject || sel.subject || ''); setEditBody(sel.appBody || ''); setEditTo(sel.hrEmail || sel.to || ''); } }, [selId, sel?.appBody]);

  const disconnectGmail = () => toast('Gmail disconnect karne ke liye Google account permissions revoke karo (myaccount.google.com/permissions)', false);
  const connectGmail = async () => { try { const r = await get('/auth/google/url'); if (!r.url) return toast('Backend me GOOGLE_CLIENT_ID aur GOOGLE_CLIENT_SECRET env set karo (Google Cloud Console → OAuth client)', true); window.open(r.url, '_blank'); } catch (e) { toast(e.message, true); } };
  const scan = async () => {
    setScanning(true);
    try { const r = await post('/api/email/scan', { max: 20 }); toast(r.found ? `${r.found} HR/job email mile` : 'Koi naya HR email nahi mila'); await load(); if (r.items[0]) setSelId(r.items[0].id); }
    catch (e) { if (/NO_GMAIL|Gmail is not connected/i.test(e.message)) { setShowPaste(true); toast('Gmail connected nahi hai — HR emails paste karo (ya backend me GOOGLE_* env set karo)', true); } else toast(e.message, true); }
    finally { setScanning(false); }
  };
  const scanPasted = async () => {
    let emails; try { emails = JSON.parse(pasted); if (!Array.isArray(emails)) throw new Error(); } catch { emails = pasted.split(/\n\s*\n/).map((blk, i) => { const lines = blk.trim().split('\n'); const from = (lines[0].match(/from[:\s]+\s*([^\n]+)/i) || [, ''])[1] || lines[0]; const m = blk.match(/[\w.+-]+@[\w-]+\.[\w.]+/); const subject = (blk.match(/subject[:\s]+([^\n]+)/i) || [, lines[1] || ''])[1]; return { id: 'p_' + Date.now() + '_' + i, from: m ? m[0] : from, subject, snippet: blk }; }); }
    setScanning(true);
    try { const r = await post('/api/email/scan', { pasted: emails }); toast(`${r.found} HR email detect hue`); await load(); if (r.items[0]) setSelId(r.items[0].id); } catch (e) { toast(e.message, true); } finally { setScanning(false); }
  };

  const write = async (id) => {
    setWriting(true);
    try { await post('/api/email/write', { draftId: id }); await load(); toast('Application letter तैयार! DOOM ne likh diya.'); }
    catch (e) { toast(e.message, true); } finally { setWriting(false); }
  };
  const saveEdit = async () => {
    if (!sel) return;
    // persist edits on the draft via schedule? need server; simplest: use /api/email/write unavailable - so we keep local edit and send in schedule not supported. Update draft with a small PUT route.
    try { await put('/api/email/drafts/' + sel.id, { appSubject: editSubject, appBody: editBody, to: editTo }); await load(); toast('Edits saved'); } catch (e) { toast(e.message, true); }
  };
  const schedule = async (id) => {
    setSchedBusy(true);
    try { const d = await post('/api/email/schedule', { draftId: id }); toast('Scheduled for ' + fmtTime(d.scheduledAt) + ' IST (9:00 AM)'); await load(); }
    catch (e) { toast(e.message, true); } finally { setSchedBusy(false); }
  };
  const sendNow = async (id) => {
    try { const r = await post('/api/email/send-now', { draftId: id }); if (r.sent) toast('Email sent via Gmail API!'); else { copy(r.composeUrl); toast(r.reason + ' — Gmail compose link copied khul raha hai'); window.open(r.composeUrl, '_blank'); } await load(); }
    catch (e) { toast(e.message, true); }
  };
  const remove = async (id) => { await del('/api/email/drafts/' + id); if (selId === id) setSelId(null); await load(); };
  const copy = (t) => { try { navigator.clipboard.writeText(t); return true; } catch { return false; } };

  const uploadResume = (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 12 * 1024 * 1024) return toast('File 12 MB se chhoti honi chahiye', true);
    const fr = new FileReader(); fr.onload = async () => {
      const b64 = String(fr.result).split(',')[1];
      try { await put('/api/settings', { resumeBase64: b64, resumeName: f.name }); setResume({ name: f.name, size: f.size }); toast('Resume attached: ' + f.name); } catch (er) { toast(er.message, true); }
    }; fr.readAsDataURL(f);
  };
  const downloadResume = async () => { try { const r = await fetch('/api/settings/resume', { headers: { Authorization: 'Bearer ' + localStorage.getItem('doom_token') } }); if (!r.ok) throw new Error('No resume on server'); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = resumeName || 'resume.pdf'; a.click(); } catch (e) { toast(e.message, true); } };
  const openCompose = () => { if (!sel) return; const url = sel.composeUrl || ('https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(editTo || '') + '&su=' + encodeURIComponent(editSubject) + '&body=' + encodeURIComponent(editBody)); window.open(url, '_blank'); };

  return (
    <div className="fade-in">
      <div className="grid-2">
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">Resume Vault</div>
            <div className="resume-box">
              <div className="row"><Paperclip size={18} color="var(--green)" /><div><b style={{ color: '#eafff2' }}>{resume?.name || 'No resume attached'}</b><div className="muted" style={{ fontSize: 12 }}>{resume?.size ? (resume.size / 1024).toFixed(0) + ' KB · auto-attached to every application' : 'Upload your resume once — DOOM attaches it to every application'}</div></div></div>
              <div className="row">
                {resume && <button className="btn ghost sm" onClick={downloadResume}>Download</button>}
                <button className="btn sm" onClick={() => fileRef.current.click()}><Paperclip size={13} /> {resume ? 'Replace' : 'Upload'}</button>
                <input ref={fileRef} type="file" accept=".pdf,.doc,.docx" style={{ display: 'none' }} onChange={uploadResume} />
              </div>
            </div>
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">Email Scanner</div>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 14 }}>{settings.gmail ? 'Gmail is connected — DOOM will scan your inbox for HR / hiring emails.' : 'Gmail not connected on server yet. "Connect Gmail" dabao (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET backend env me hone chahiye), ya HR emails paste karo.'}</p>
            <div className="row">
              {settings.gmail
                ? <button className="btn ghost" onClick={disconnectGmail}>Gmail connected ✔</button>
                : <button className="btn sm" onClick={connectGmail}>Connect Gmail</button>}
              <button className="btn primary" onClick={scan} disabled={scanning}>{scanning ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Scan Inbox for HR Emails</button>
              <button className="btn ghost" onClick={() => setShowPaste(s => !s)}><Plus size={14} /> Paste Emails</button>
            </div>
            {showPaste && (
              <div style={{ marginTop: 12 }}>
                <label>Paste 1 or more emails (separate with a blank line)</label>
                <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'From: HR Team <hr@company.com>\nSubject: Hiring for AI Engineer\nWe are hiring an AI Engineer at Company…\n\nFrom: recruiter@xyz.io\nSubject: Software Developer opening\n…'} />
                <button className="btn primary" style={{ marginTop: 10 }} onClick={scanPasted} disabled={scanning || !pasted.trim()}>{scanning ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />} Detect HR Emails</button>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-title">Detected HR Emails ({drafts.length})</div>
            {!drafts.length && <div className="empty">Abhi koi HR email detect nahi hua. "Scan Inbox" dabao ya emails paste karo.</div>}
            {drafts.map(d => (
              <div key={d.id} className={'draft ' + (d.id === selId ? 'sel' : '')} onClick={() => setSelId(d.id)} style={{ cursor: 'pointer' }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h4>{d.role || d.subject || 'Job opportunity'}{d.company ? ' · ' + d.company : ''}</h4>
                  <span className={STATUS_BADGE[d.status] || 'badge'}>{d.status}</span>
                </div>
                <div className="meta">{d.from} {d.scheduledAt ? ' · ⏰ ' + fmtTime(d.scheduledAt) : ''}</div>
                <div className="snippet">{d.snippet}</div>
                <div className="row">
                  <button className="btn sm" onClick={(e) => { e.stopPropagation(); write(d.id); }} disabled={writing}>{writing ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />} Write Application</button>
                  <button className="btn-icon" title="Delete" onClick={(e) => { e.stopPropagation(); remove(d.id); }}><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ position: 'sticky', top: 16 }}>
          <div className="card-title">Application Composer</div>
          {!sel && <div className="empty">Left side se ek HR email select karo, phir <b>Write Application</b> dabao. DOOM formal letter likhega, resume attach karega aur 9:00 AM IST par schedule karega.</div>}
          {sel && (
            <div>
              <label>To (HR email)</label><input value={editTo} onChange={(e) => setEditTo(e.target.value)} />
              <label>Subject</label><input value={editSubject} onChange={(e) => setEditSubject(e.target.value)} />
              <label>Body</label><textarea style={{ minHeight: 260 }} value={editBody} onChange={(e) => setEditBody(e.target.value)} placeholder="Click 'Write Application' first…" />
              <div className="schedule-note"><b>Attachment:</b> {resume?.name || 'No resume uploaded yet'} {!resume && '— upar Resume Vault me upload karo'}</div>
              {sel.scheduledAt && <div className="schedule-note">⏰ <b>Scheduled:</b> {fmtTime(sel.scheduledAt)} IST {sel.delivery ? ' · delivery: ' + sel.delivery : ''} — DOOM backend 9:00 AM par auto-send karega (Gmail API connected ho to), warna Gmail compose link/calendar reminder ready hai.</div>}
              <div className="row" style={{ marginTop: 14 }}>
                <button className="btn" onClick={() => write(sel.id)} disabled={writing}>{writing ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />} Rewrite</button>
                <button className="btn ghost" onClick={saveEdit}><Check size={14} /> Save edits</button>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" onClick={() => schedule(sel.id)} disabled={!sel.appBody || schedBusy}>{schedBusy ? <LoaderCircle size={14} className="spin" /> : <Clock size={14} />} Schedule for 9:00 AM IST</button>
                <button className="btn" onClick={() => sendNow(sel.id)} disabled={!sel.appBody}><Send size={14} /> Send now</button>
                <button className="btn ghost" onClick={openCompose} disabled={!sel.appBody}><ExternalLink size={14} /> Gmail compose</button>
              </div>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 12, lineHeight: 1.5 }}>ℹ Gmail "schedule send" sirf Gmail web ke andar available hai. DOOM backend jab scheduled time aata hai tab Gmail API se send karta hai, ya Gmail compose link (jo bhi aapne body edit kiya hai wo included) + Calendar reminder banata hai.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

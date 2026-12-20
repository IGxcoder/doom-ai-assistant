import React, { useEffect, useState } from 'react';
import { Plus, Zap, Check, Trash2, Clock, ListTodo, AlertTriangle } from 'lucide-react';
import { get, post, put, del } from '../api';

const fmt = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Tasks({ toast }) {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState(''); const [due, setDue] = useState(''); const [priority, setPriority] = useState('medium');
  const [quick, setQuick] = useState(''); const [filter, setFilter] = useState('all');

  const load = async () => { try { setTasks(await get('/api/tasks')); } catch (e) { toast(e.message, true); } };
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv); }, []);

  const add = async (e) => { e && e.preventDefault(); if (!title.trim()) return; try { await post('/api/tasks', { title: title.trim(), due: due ? new Date(due).getTime() : null, priority }); setTitle(''); setDue(''); await load(); toast('Task added to Task Force'); } catch (er) { toast(er.message, true); } };
  const addQuick = async (e) => { e && e.preventDefault(); if (!quick.trim()) return; try { const t = await post('/api/tasks/quick', { text: quick }); setQuick(''); await load(); toast('Task added' + (t.due ? ' · due ' + fmt(t.due) : '')); } catch (er) { toast(er.message, true); } };
  const toggle = async (t) => { await put('/api/tasks/' + t.id, { done: !t.done }); await load(); };
  const remove = async (id) => { await del('/api/tasks/' + id); await load(); };

  const shown = tasks.filter(t => filter === 'all' ? true : filter === 'open' ? !t.done : t.done);
  const now = Date.now();

  return (
    <div className="fade-in" style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title">Quick Add — Natural Language</div>
        <form className="row" onSubmit={addQuick}>
          <input className="grow" value={quick} onChange={(e) => setQuick(e.target.value)} placeholder='e.g. "remind me to call HR at 9 am tomorrow" / "kal 5 baje project submit karna"' style={{ minWidth: 220 }} />
          <button className="btn primary" disabled={!quick.trim()}><Zap size={14} /> Quick Add</button>
        </form>
        <div className="divider" />
        <div className="card-title">New Task</div>
        <form className="row" onSubmit={add}>
          <input className="grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task title" style={{ minWidth: 180 }} />
          <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 200 }} aria-label="Due" />
          <select value={priority} onChange={(e) => setPriority(e.target.value)} style={{ width: 120 }} aria-label="Priority"><option value="low">low</option><option value="medium">medium</option><option value="high">high</option></select>
          <button className="btn" disabled={!title.trim()}><Plus size={14} /> Add</button>
        </form>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="card-title" style={{ marginBottom: 0 }}><ListTodo size={14} /> Task Force · {tasks.filter(t => !t.done).length} open</div>
          <div className="row">{[['all', 'All'], ['open', 'Open'], ['done', 'Done']].map(([k, l]) => <button key={k} className={'btn sm ' + (filter === k ? 'primary' : 'ghost')} onClick={() => setFilter(k)}>{l}</button>)}</div>
        </div>
        {!shown.length && <div className="empty">No tasks here. Add one above, ya DOOM app me bolke bolo — "remind me to…"</div>}
        {shown.map(t => {
          const overdue = t.due && !t.done && t.due < now;
          return (
            <div key={t.id} className={'task ' + (t.done ? 'done' : '')}>
              <button className={'check ' + (t.done ? 'on' : '')} onClick={() => toggle(t)} aria-label="Toggle done">{t.done && <Check size={15} />}</button>
              <div className="grow">
                <div className="t-title">{t.title}</div>
                <div className={'t-meta ' + (overdue ? 'overdue' : '')}>{t.due ? (overdue ? <><AlertTriangle size={12} /> Overdue · </> : <><Clock size={12} /> </>) + fmt(t.due) + ' IST' : 'No due date'} · {t.priority || 'medium'} priority</div>
              </div>
              <button className="btn-icon" onClick={() => remove(t.id)} title="Delete"><Trash2 size={15} /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

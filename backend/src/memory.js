// Tiny persistent JSON store (no native dependencies -> works on any cloud host / free tier).
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DEFAULTS = {
  settings: {},
  conversations: [],
  drafts: [],
  repos: [],
  contributions: [],
  tasks: [],
  notes: [],
  devices: [],
  messages: [],
  aeQueue: {},          // accessibility commands waiting for the phone to execute
  log: []               // security audit log
};

let db = {};
function load() {
  db = {};
  for (const key of Object.keys(DEFAULTS)) {
    const file = path.join(DATA_DIR, key + '.json');
    try {
      db[key] = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      db[key] = Array.isArray(DEFAULTS[key]) ? [] : { ...DEFAULTS[key] };
    }
  }
  return db;
}
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    for (const key of Object.keys(DEFAULTS)) {
      try {
        fs.writeFileSync(path.join(DATA_DIR, key + '.json'), JSON.stringify(db[key], null, 1));
      } catch (e) { console.error('[store] save failed', key, e.message); }
    }
  }, 150);
}
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  for (const key of Object.keys(DEFAULTS)) {
    try { fs.writeFileSync(path.join(DATA_DIR, key + '.json'), JSON.stringify(db[key], null, 1)); } catch {}
  }
}

function audit(action, detail) {
  db.log.unshift({ t: Date.now(), action, detail });
  if (db.log.length > 500) db.log.length = 500;
  save();
}

load();

module.exports = { db, save, flush, audit, DATA_DIR };

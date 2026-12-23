// Gmail integration (optional). Two ways to connect:
//  1) Google OAuth (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET + refresh token) -> Gmail API
//  2) Gmail App Password (GMAIL_USER + GMAIL_APP_PASSWORD) -> SMTP (send) + IMAP (read)
//     Simplest: 2 env vars, no Google Cloud console needed (needs 2-step verification on Gmail).
const { google } = require('googleapis');
const { db, save } = require('./memory');

function smtpMode() {
  return !!(process.env.GMAIL_USER && (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim());
}
function oauthMode() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && refreshToken());
}
function configured() { return smtpMode() || oauthMode(); }
function mode() { return smtpMode() ? 'password' : (oauthMode() ? 'oauth' : null); }
// Refresh token may come from env OR from the OAuth connect flow (saved in the data dir).
function refreshToken() {
  if (process.env.GOOGLE_REFRESH_TOKEN) return process.env.GOOGLE_REFRESH_TOKEN;
  try { return JSON.parse(require('fs').readFileSync(require('path').join(require('./memory').DATA_DIR, 'google.json'), 'utf8')).refreshToken || ''; } catch { return ''; }
}
function saveRefreshToken(tok) {
  if (!tok) return;
  const { DATA_DIR } = require('./memory');
  require('fs').writeFileSync(require('path').join(DATA_DIR, 'google.json'), JSON.stringify({ refreshToken: tok, savedAt: Date.now() }), { mode: 0o600 });
}
function oauth() {
  const o = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback');
  o.setCredentials({ refresh_token: refreshToken() });
  return o;
}
function gmail() { return google.gmail({ version: 'v1', auth: oauth() }); }

function redirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  if (req && req.get && req.get('host')) return req.protocol + '://' + req.get('host') + '/auth/google/callback';
  return 'http://localhost:3000/auth/google/callback';
}
function authUrl(req) {
  const o = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri(req));
  return o.generateAuthUrl({
    access_type: 'offline', prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/calendar.events'
    ]
  });
}

function b64url(s) { return Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function buildRaw({ to, subject, body, attachmentName, attachmentBase64, attachmentMime = 'application/pdf' }) {
  const boundary = 'doom_' + Date.now();
  const lines = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject || '').toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(body || '').toString('base64')
  ];
  if (attachmentBase64) {
    lines.push(`--${boundary}`, `Content-Type: ${attachmentMime}; name="${attachmentName || 'resume.pdf'}"`,
      'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${attachmentName || 'resume.pdf'}"`, '',
      attachmentBase64.replace(/\s+/g, ''));
  }
  lines.push(`--${boundary}--`);
  return b64url(lines.join('\r\n'));
}

function smtpTransport() {
  const nodemailer = require('nodemailer');
  return nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: process.env.GMAIL_USER, pass: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '') }
  });
}

async function sendMail(draft) {
  if (smtpMode()) {
    const mail = {
      from: process.env.GMAIL_USER, to: draft.to,
      subject: draft.subject || '', text: draft.body || ''
    };
    if (draft.attachmentBase64) {
      mail.attachments = [{
        filename: draft.attachmentName || 'resume.pdf',
        content: Buffer.from(draft.attachmentBase64.replace(/\s+/g, ''), 'base64'),
        contentType: draft.attachmentMime || 'application/pdf'
      }];
    }
    const info = await smtpTransport().sendMail(mail);
    return { id: info.messageId, threadId: null };
  }
  const raw = buildRaw(draft);
  const g = gmail();
  const res = await g.users.messages.send({ userId: 'me', requestBody: { raw } });
  return { id: res.data.id, threadId: res.data.threadId };
}

async function listInboxImap(max = 20) {
  const { ImapFlow } = require('imapflow');
  const c = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: process.env.GMAIL_USER, pass: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '') }
  });
  await c.connect();
  const out = [];
  try {
    const lock = await c.getMailboxLock('INBOX');
    try {
      // newest emails first: UID list -> reversed
      let uids = [];
      if (c.mailbox && c.mailbox.uidNext > 1) {
        uids = await c.search({ all: true }, { uid: true });
      }
      uids = (uids || []).slice(-max).reverse();
      for (const uid of uids) {
        try {
          const msg = await c.fetchOne(uid.toString(), { envelope: true, uid: true }, { uid: true });
          if (!msg || !msg.envelope) continue;
          const e = msg.envelope;
          const from = (e.from || []).map(x => x.address ? (x.name ? `${x.name} <${x.address}>` : x.address) : '').filter(Boolean).join(', ');
          const to = (e.to || []).map(x => x.address).filter(Boolean).join(', ');
          out.push({
            id: 'imap_' + (msg.uid || uid), from, to,
            subject: e.subject || '', date: e.date ? new Date(e.date).toISOString() : '',
            snippet: ''
          });
        } catch { }
      }
    } finally { lock.release(); }
  } finally { await c.logout().catch(() => { }); }
  return out;
}

async function listInbox(max = 20) {
  if (!configured()) return [];
  if (smtpMode()) return listInboxImap(max);
  const g = gmail();
  const list = await g.users.messages.list({ userId: 'me', maxResults: max, q: 'in:inbox' });
  const out = [];
  for (const m of list.data.messages || []) {
    const full = await g.users.messages.get({ userId: 'me', id: m.id, format: 'metadata', metadataHeaders: ['From', 'Subject', 'Date', 'To'] });
    const h = Object.fromEntries((full.data.payload?.headers || []).map(x => [x.name.toLowerCase(), x.value]));
    out.push({ id: m.id, from: h.from, to: h.to, subject: h.subject, date: h.date, snippet: full.data.snippet });
  }
  return out;
}

// Gmail API does not expose "schedule send" for third-party clients (it is a Gmail web UI feature).
// Best approach: create a calendar event with a sendAt reminder + link, or use Gmail's compose deeplink.
// For real scheduled send in-app, the app's WorkManager calls POST /api/email/messages/:id/send-now at the time.
function composeLink({ to, subject, body }) {
  return 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(to || '') + '&su=' + encodeURIComponent(subject || '') + '&body=' + encodeURIComponent(body || '');
}

// Calendar event "schedule send": creates an event at sendAt with the mail in description + attachments.
async function scheduleViaCalendar(draft) {
  const cal = google.calendar({ version: 'v3', auth: oauth() });
  const start = new Date(draft.scheduledAt || Date.now() + 3600000);
  const end = new Date(start.getTime() + 15 * 60000);
  const ev = await cal.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: `📤 Schedule-send: ${draft.subject || 'Application'} → ${draft.to}`,
      description: `To: ${draft.to}\nSubject: ${draft.subject}\n\n${draft.body}\n\nOpen Gmail compose link:\n${composeLink(draft)}`,
      start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] }
    }
  });
  return ev.data.id;
}

module.exports = { configured, mode, smtpMode, oauthMode, authUrl, oauth, sendMail, listInbox, composeLink, scheduleViaCalendar, buildRaw, refreshToken, saveRefreshToken, redirectUri };

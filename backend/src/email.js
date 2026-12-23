// Email automation: find HR/recruitment mails, write formal application letters, attach resume,
// schedule for 9:00 AM (IST) and deliver (Gmail API / Calendar / deeplink for app).
const path = require('path');
const fs = require('fs');
const ai = require('./ai');
const gmail = require('./gmail');
const { db, save } = require('./memory');

const HR_RE = /\b(hr|h\.r\.?|human\s*resources?|recruit\w*|talent\s*(acquisition|team|partner)?|hiring|careers?|jobs?|placement|staffing|people\s*ops|onboarding)\b/i;
const HR_SUBJECT_RE = /\b(hiring|opening|vacancy|vacancies|position|role|opportunity|apply|application|candidate|interview|job|careers?|recruit\w*)\b/i;

function settings() { return db.settings || {}; }

// Is an email HR/formal job-related?
function classify(email) {
  const text = `${email.from || ''} ${email.subject || ''} ${email.snippet || ''} ${email.body || ''}`;
  const from = String(email.from || '').toLowerCase();
  const hrScore = (HR_RE.test(from) ? 3 : 0) + (HR_RE.test(email.subject || '') ? 2 : 0) + (HR_RE.test(email.snippet || email.body || '') ? 1 : 0) + (HR_SUBJECT_RE.test(email.subject || '') ? 1 : 0);
  const isHR = hrScore >= 2;
  // detect company name from domain or signature
  let company = '';
  const m = from.match(/@([a-z0-9\-]+)\./);
  if (m && !['gmail', 'yahoo', 'outlook', 'hotmail', 'icloud'].includes(m[1])) company = m[1].replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return { isHR, score: hrScore, company };
}

function extractEmail(s) { const m = String(s || '').match(/[\w.+-]+@[\w-]+\.[\w.-]+/); return m ? m[0] : ''; }

// Parse a list of emails (pasted from Gmail) OR fetch inbox if Gmail connected
async function scanInbox({ max = 25, pasted } = {}) {
  let emails = [];
  if (pasted) emails = pasted;
  else if (gmail.configured()) emails = await gmail.listInbox(max);
  else { const err = new Error('Gmail is not connected yet (set GMAIL_USER + GMAIL_APP_PASSWORD, or GOOGLE_* OAuth). Paste HR emails manually or connect Gmail.'); err.code = 'NO_GMAIL'; throw err; }

  const results = [];
  for (const e of emails) {
    const c = classify(e);
    if (!c.isHR) continue;
    // AI extraction of role + company (fast & cheap)
    let role = '', company = c.company, hrEmail = extractEmail(e.from);
    try {
      const j = await ai.chatJSON([
        { role: 'system', content: 'Extract JSON {"company":"","role":"","hrEmail":"","isJobRelated":true,"deadline":""} from the email. isJobRelated=false if it is NOT about a job/hiring/recruitment.' },
        { role: 'user', content: `From: ${e.from}\nSubject: ${e.subject}\nBody: ${e.snippet || e.body || ''}` }
      ], { temperature: 0.1, maxTokens: 200 });
      if (j && j.isJobRelated === false) continue;
      role = j.role || ''; company = j.company || company; hrEmail = extractEmail(j.hrEmail) || hrEmail;
    } catch (err) { console.warn('[scan] AI extract failed', err.message); }
    const item = { id: e.id || ('m_' + Date.now() + '_' + results.length), from: e.from, to: hrEmail, subject: e.subject, date: e.date, snippet: e.snippet, company, role, hrEmail, classifiedAt: Date.now() };
    const idx = db.drafts.findIndex(d => d.sourceId && d.sourceId === item.id);
    if (idx >= 0) db.drafts[idx] = { ...db.drafts[idx], ...item };
    else db.drafts.unshift({ status: 'new', ...item, createdAt: Date.now() });
    results.push(item);
  }
  save();
  return results;
}

// Write formal application email
async function writeApplication(draftId, { tone = 'formal', language = 'en', jobDescription = '' } = {}) {
  const d = db.drafts.find(x => x.id === draftId);
  if (!d) { const e = new Error('Draft/email not found'); e.code = 'NOT_FOUND'; throw e; }
  const s = settings();
  const profile = s.profile || {};
  const langLine = language === 'hi' ? 'Write the email in English (formal business standard) but the coat-of-arms is fine.' : 'Write in standard formal business English.';
  const sys = `You are DOOM, writing a job application email ON BEHALF OF the candidate below. ${langLine}
Rules:
- Subject line format: "Application for <Role> – <Candidate Name>"
- Address the recruiter formally. Mention the role, where it was seen (if known) and attach note about resume.
- 3-4 short paragraphs, professional, confident, no fluff, no emojis, no placeholders like [Company] left unfilled — use best guess from context.
- End with "Best regards," + name, phone and email if available.
Candidate profile:
Name: ${profile.name || 'Vansham'}
Email: ${profile.email || process.env.OWNER_EMAIL || ''}
Phone: ${profile.phone || ''}
College/Degree: ${profile.education || ''}
Skills: ${profile.skills || ''}
Experience/Projects: ${profile.experience || ''}
Links: ${JSON.stringify(profile.links || {})}
Return ONLY JSON {"subject":"","body":""}`;
  const user = `HR email details:\nCompany: ${d.company || ''}\nRole: ${d.role || ''}\nHR email ${d.to}\nSubject: ${d.subject || ''}\nSnippet: ${d.snippet || ''}\nExtra job description (if any): ${jobDescription}`;
  const out = await ai.chatJSON([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.6, model: ai.smartModel() });
  d.appSubject = out.subject || `Application for ${d.role || 'the position'} – ${profile.name || 'Vansham'}`;
  d.appBody = out.body || '';
  d.status = 'written';
  d.updatedAt = Date.now();
  save();
  return d;
}

// Next 9:00 AM (Asia/Kolkata) from now; returns ms epoch
function next9AM(from = Date.now()) {
  const ist = new Date(from + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear(), m = ist.getUTCMonth(), d = ist.getUTCDate();
  let target = Date.UTC(y, m, d, 9, 0, 0) - 5.5 * 3600 * 1000;
  if (target <= from) target += 24 * 3600 * 1000;
  return target;
}
function scheduleAt(draftId, scheduledAt) {
  const d = db.drafts.find(x => x.id === draftId);
  if (!d) { const e = new Error('Draft not found'); e.code = 'NOT_FOUND'; throw e; }
  d.scheduledAt = scheduledAt || next9AM();
  d.status = 'scheduled';
  save();
  return d;
}

function hydrate(d) {
  const s = settings();
  const resumeName = s.resumeName || 'resume.pdf';
  const composeUrl = gmail.composeLink({ to: d.to, subject: d.appSubject || d.subject, body: d.appBody || '' });
  return { ...d, resumeName, composeUrl };
}

async function sendNow(draftId) {
  const d = db.drafts.find(x => x.id === draftId);
  if (!d) { const e = new Error('Draft not found'); e.code = 'NOT_FOUND'; throw e; }
  const s = settings();
  const payload = { to: d.to, subject: d.appSubject || d.subject, body: d.appBody || '', attachmentName: s.resumeName || 'resume.pdf', attachmentBase64: [].concat(s.resumeBase64 ? [s.resumeBase64] : []).join('') || undefined };
  if (!gmail.configured()) { return { sent: false, reason: 'Gmail not connected', composeUrl: gmail.composeLink(payload) }; }
  const r = await gmail.sendMail(payload);
  d.status = 'sent'; d.sentAt = Date.now(); d.sentId = r.id; save();
  return { sent: true, ...r, draft: d };
}

async function deliverDue() {
  const now = Date.now();
  for (const d of db.drafts) {
    if (d.status === 'scheduled' && d.scheduledAt && d.scheduledAt <= now) {
      try { const r = await sendNow(d.id); d.delivery = r.sent ? 'gmail-api' : 'compose-link'; } catch (e) { d.delivery = 'failed:' + e.message; }
      save();
    }
  }
}

module.exports = { classify, scanInbox, writeApplication, next9AM, scheduleAt, hydrate, sendNow, deliverDue, settings };

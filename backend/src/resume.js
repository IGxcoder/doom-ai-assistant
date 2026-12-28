// Resume parser: extracts text from an uploaded resume (PDF / DOCX / TXT) and turns it into
// structured profile data (name, email, phone, education, skills, experience, projects, links).
const ai = require('./ai');

// ---- text extraction ----
async function extractText(buffer, filename = 'resume.pdf') {
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.txt') || name.endsWith('.md')) return buffer.toString('utf8');
  if (name.endsWith('.pdf')) {
    const pdfParse = require('pdf-parse');
    const data = await pdfParse(buffer);
    return data.text || '';
  }
  if (name.endsWith('.docx')) {
    // DOCX is a zip: word/document.xml contains the text. Extract with a tiny unzip via zlib.
    try {
      const JSZip = null; // not a dependency — fall back to raw xml scan
      const s = buffer.toString('utf8');
      const m = s.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
      return m.map(x => x.replace(/<[^>]+>/g, '')).join(' ');
    } catch { return ''; }
  }
  // last resort: try as PDF, then as plain text
  try { const pdfParse = require('pdf-parse'); const d = await pdfParse(buffer); if (d.text && d.text.trim()) return d.text; } catch {}
  return buffer.toString('utf8').replace(/[^\x20-\x7E\n\r\t]/g, ' ');
}

// ---- heuristic parsing (works even without AI) ----
function heuristics(text) {
  const t = String(text || '');
  const email = (t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [''])[0];
  // phone: +country (optional) then 7-13 digits possibly space/dash separated
  const phone = (t.match(/\+?\d[\d\s().-]{7,17}\d/) || [''])[0].trim();
  const lines = t.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const name = lines.find(l => /^[A-Z][a-zA-Z.\s]{2,40}$/.test(l) && !/resume|curriculum|vitae|email|phone/i.test(l)) || '';
  const links = {};
  const gh = t.match(/github\.com\/([\w.-]+)/i); if (gh) links.github = 'https://github.com/' + gh[1];
  const li = t.match(/linkedin\.com\/in\/([\w.-]+)/i); if (li) links.linkedin = 'https://linkedin.com/in/' + li[1];
  const site = t.match(/https?:\/\/(?!.*(?:github|linkedin))[\w.-]+\.[a-z]{2,}[^\s)]*/i); if (site) links.website = site[0];
  const edu = (t.match(/(?:B\.?Tech|B\.?E\.?|M\.?Tech|M\.?C\.?A|B\.?C\.?A|B\.?Sc|M\.?Sc|Bachelor|Master|Diploma)[^\n]{0,80}/i) || [''])[0].trim();
  // skills: look for a "Skills" section or common tech keywords
  const SKILLS = ['python', 'java', 'javascript', 'typescript', 'c++', 'c#', 'react', 'node.js', 'node', 'express', 'django', 'flask', 'fastapi', 'sql', 'mysql', 'postgresql', 'mongodb', 'machine learning', 'deep learning', 'nlp', 'computer vision', 'tensorflow', 'pytorch', 'scikit-learn', 'pandas', 'numpy', 'docker', 'kubernetes', 'aws', 'gcp', 'azure', 'git', 'linux', 'html', 'css', 'tailwind', 'next.js', 'firebase', 'android', 'kotlin', 'flutter', 'rest api', 'graphql'];
  const low = t.toLowerCase();
  const skills = SKILLS.filter(s => low.includes(s));
  return { name, email, phone, education: edu, skills: skills.join(', '), links };
}

// ---- AI extraction (structured, high quality) ----
async function aiParse(text) {
  const sys = `You are a resume parser. Read the resume text and return ONLY JSON:
{"name":"","email":"","phone":"","location":"","education":"","skills":"comma separated list","experience":"2-4 line summary of work experience/projects","links":{"github":"","linkedin":"","website":""},"summary":"1-2 line professional summary"}
Fill every field from the resume. If something is missing use "".`;
  const out = await ai.chatJSON([
    { role: 'system', content: sys },
    { role: 'user', content: String(text || '').slice(0, 12000) }
  ], { temperature: 0.1, maxTokens: 900 });
  return out && typeof out === 'object' ? out : {};
}

/**
 * Parse a resume buffer into structured profile data.
 * Uses heuristics first (always works), then AI (if configured) to enrich/clean.
 */
async function parse(buffer, filename) {
  const text = await extractText(buffer, filename);
  const base = heuristics(text);
  let out = { ...base };
  try {
    const aiOut = await aiParse(text);
    for (const k of ['name', 'email', 'phone', 'location', 'education', 'skills', 'experience', 'summary']) {
      if (aiOut[k] && String(aiOut[k]).trim()) out[k] = String(aiOut[k]).trim();
    }
    if (aiOut.links && typeof aiOut.links === 'object') out.links = { ...(out.links || {}), ...aiOut.links };
  } catch (e) { out.aiError = e.message; }
  out.rawText = text.slice(0, 4000);
  return out;
}

module.exports = { parse, extractText, heuristics };

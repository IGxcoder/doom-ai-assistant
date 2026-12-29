// Resume engine: parse (PDF/DOCX/TXT) + tailor to a job description.
// Tailor keeps the SAME file & formatting (DOCX: edits text runs inside word/document.xml,
// does NOT create a new Word doc) and loops with AI until the skill match reaches 100%.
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
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(buffer);
      const xml = await zip.file('word/document.xml').async('string');
      return docxXmlToText(xml);
    } catch { return ''; }
  }
  try { const pdfParse = require('pdf-parse'); const d = await pdfParse(buffer); if (d.text && d.text.trim()) return d.text; } catch { }
  return buffer.toString('utf8').replace(/[^\x20-\x7E\n\r\t]/g, ' ');
}

function docxXmlToText(xml) {
  // paragraphs (w:p) -> lines, runs (w:t) -> text
  const paras = String(xml || '').split(/<\/w:p>/);
  const out = [];
  for (const p of paras) {
    const runs = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    const line = runs.map(r => r.replace(/<[^>]+>/g, '')).join('');
    if (line.trim()) out.push(decodeXml(line));
  }
  return out.join('\n');
}
function decodeXml(s) { return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"); }
function xmlEscape(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// ---- heuristic parsing (works even without AI) ----
function heuristics(text) {
  const t = String(text || '');
  const email = (t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [''])[0];
  const phone = (t.match(/\+?\d[\d\s().-]{7,17}\d/) || [''])[0].trim();
  const lines = t.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const name = lines.find(l => /^[A-Z][a-zA-Z.\s]{2,40}$/.test(l) && !/resume|curriculum|vitae|email|phone/i.test(l)) || '';
  const links = {};
  const gh = t.match(/github\.com\/([\w.-]+)/i); if (gh) links.github = 'https://github.com/' + gh[1];
  const li = t.match(/linkedin\.com\/in\/([\w.-]+)/i); if (li) links.linkedin = 'https://linkedin.com/in/' + li[1];
  const site = t.match(/https?:\/\/(?!.*(?:github|linkedin))[\w.-]+\.[a-z]{2,}[^\s)]*/i); if (site) links.website = site[0];
  const edu = (t.match(/(?:B\.?Tech|B\.?E\.?|M\.?Tech|M\.?C\.?A|B\.?C\.?A|B\.?Sc|M\.?Sc|Bachelor|Master|Diploma)[^\n]{0,80}/i) || [''])[0].trim();
  const SKILLS = ['python', 'java', 'javascript', 'typescript', 'c++', 'c#', 'react', 'node.js', 'node', 'express', 'django', 'flask', 'fastapi', 'sql', 'mysql', 'postgresql', 'mongodb', 'machine learning', 'deep learning', 'nlp', 'computer vision', 'tensorflow', 'pytorch', 'scikit-learn', 'pandas', 'numpy', 'docker', 'kubernetes', 'aws', 'gcp', 'azure', 'git', 'linux', 'html', 'css', 'tailwind', 'next.js', 'firebase', 'android', 'kotlin', 'flutter', 'rest api', 'graphql'];
  const low = t.toLowerCase();
  const skills = SKILLS.filter(s => low.includes(s));
  return { name, email, phone, education: edu, skills: skills.join(', '), links };
}

// ---- AI extraction ----
async function aiParse(text) {
  const sys = `You are a resume parser. Read the resume text and return ONLY JSON:
{"name":"","email":"","phone":"","location":"","education":"","skills":"comma separated list","experience":"2-4 line summary of work experience/projects","links":{"github":"","linkedin":"","website":""},"summary":"1-2 line professional summary"}
Fill every field from the resume. If something is missing use "".`;
  const out = await ai.chatJSON([
    { role: 'system', content: sys },
    { role: 'user', content: String(text || '').slice(0, 8000) }
  ], { temperature: 0.1, maxTokens: 900 });
  return out && typeof out === 'object' ? out : {};
}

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

// ======================= TAILOR TO JOB DESCRIPTION =======================

/** Extract the required skills from a job description (heuristic + AI). */
async function jdSkills(jdText) {
  const jd = String(jdText || '');
  const found = new Set();
  const low = jd.toLowerCase();
  const COMMON = ['python', 'java', 'javascript', 'typescript', 'c++', 'c#', 'react', 'node.js', 'node', 'express', 'django', 'flask', 'fastapi', 'sql', 'mysql', 'postgresql', 'mongodb', 'machine learning', 'deep learning', 'nlp', 'computer vision', 'tensorflow', 'pytorch', 'scikit-learn', 'pandas', 'numpy', 'docker', 'kubernetes', 'aws', 'gcp', 'azure', 'git', 'linux', 'html', 'css', 'tailwind', 'next.js', 'firebase', 'android', 'kotlin', 'flutter', 'rest api', 'graphql', 'llm', 'generative ai', 'mlops', 'data science', 'devops'];
  for (const s of COMMON) if (low.includes(s)) found.add(s);
  try {
    const out = await ai.chatJSON([
      { role: 'system', content: 'Extract the REQUIRED hard skills/keywords from this job description. Return ONLY JSON: {"skills":["skill1","skill2"],"role":"job title"}' },
      { role: 'user', content: jd.slice(0, 6000) }
    ], { temperature: 0.1, maxTokens: 400 });
    if (out && Array.isArray(out.skills)) for (const s of out.skills) if (s && String(s).trim()) found.add(String(s).trim().toLowerCase());
  } catch { /* heuristics only */ }
  return [...found];
}

/** How many JD skills does the resume text already contain? */
function matchSkills(resumeText, skills) {
  const low = String(resumeText || '').toLowerCase();
  const present = skills.filter(s => low.includes(String(s).toLowerCase()));
  const missing = skills.filter(s => !low.includes(String(s).toLowerCase()));
  const pct = skills.length ? Math.round((present.length / skills.length) * 100) : 100;
  return { present, missing, pct };
}

/** Ask AI: rewrite resume text so it includes all missing JD skills naturally (format kept by
 *  the caller). Returns the full new plain-text resume (paragraphs). */
async function tailorText(resumeText, jd, missing, attempt) {
  const sys = `You are an expert resume editor. You will rewrite a resume so it matches the job description.
RULES:
- Keep ALL existing true facts (name, contact, education, companies, dates). Never invent jobs/degrees.
- Add the MISSING skills naturally into Skills / Experience / Projects lines.
- Keep the SAME section order and PARAGRAPH structure (one line per paragraph) so formatting maps 1:1.
- Keep line count the same or +2 lines max. No markdown.
Return ONLY JSON: {"lines":["line 1","line 2",...]}`;
  const out = await ai.chatJSON([
    { role: 'system', content: sys },
    { role: 'user', content: `ATTEMPT ${attempt}\\nMISSING SKILLS: ${missing.join(', ')}\\nJOB: ${String(jd || '').slice(0, 2500)}\\n\\nCURRENT RESUME LINES:\\n${String(resumeText).split('\\n').map((l, i) => (i + 1) + ': ' + l).join('\\n').slice(0, 7000)}` }
  ], { temperature: 0.3, maxTokens: 4000 });
  const lines = out && Array.isArray(out.lines) ? out.lines.map(String) : null;
  return lines;
}

/**
 * Edit the ORIGINAL docx buffer in place — replace <w:t> text run-by-run so the document
 * formatting (styles, fonts, tables, margins) stays identical.
 * `oldLines` / `newLines` are the paragraph texts (one paragraph per line).
 */
async function editDocxText(buffer, oldLines, newLines) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buffer);
  let xml = await zip.file('word/document.xml').async('string');
  const paras = String(xml).match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  let pIdx = 0;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    const runs = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    if (!runs.length) continue;
    const text = decodeXml(runs.map(r => r.replace(/<[^>]+>/g, '')).join('')).trim();
    // match against oldLines (line could be split over multiple paragraphs — keep order)
    const target = newLines[pIdx];
    if (target !== undefined && text && oldLines[pIdx] !== undefined && text === String(oldLines[pIdx]).trim()) {
      // replace the first run's text with the new line, clear the rest of the runs
      let first = true;
      const rebuilt = p.replace(/<w:t([^>]*)>([\s\S]*?)<\/w:t>/g, (m, attrs) => {
        const t = first ? xmlEscape(String(target)) : '';
        first = false;
        return `<w:t${attrs}>${t}</w:t>`;
      });
      xml = xml.replace(p, rebuilt);
      pIdx++;
    } else if (text) {
      // unmatched paragraph advances only if the old line matched exactly nothing -> skip
      // (we leave unmatched paragraphs untouched so non-resume lines stay as-is)
      if (oldLines[pIdx] !== undefined && text === String(oldLines[pIdx]).trim()) pIdx++;
    }
  }
  zip.file('word/document.xml', xml);
  return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Full tailor flow:
 *  1) parse the resume + JD skills
 *  2) loop: ask AI to rewrite text to include missing skills -> verify match
 *     until 100% (or max attempts)
 *  3) apply the final text to the ORIGINAL file (DOCX in-place; TXT rewritten text)
 * Returns { buffer, filename, pct, skills, missing, attempts }
 */
async function tailor(buffer, filename, jd, { maxAttempts = 4 } = {}) {
  const text = await extractText(buffer, filename);
  const skills = await jdSkills(jd);
  let current = text;
  let m = matchSkills(current, skills);
  let attempts = 0;
  while (m.pct < 100 && attempts < maxAttempts) {
    attempts++;
    const lines = await tailorText(current, jd, m.missing, attempts);
    if (lines && lines.length) {
      current = lines.join('\n');
    } else break;
    m = matchSkills(current, skills);
  }

  const isDocx = String(filename || '').toLowerCase().endsWith('.docx');
  let outBuffer = buffer;
  if (isDocx) {
    const oldLines = text.split('\n');
    const newLines = current.split('\n');
    if (newLines.length !== oldLines.length) {
      // line count changed -> fall back to replacing paragraphs sequentially; pad with "" to be safe
      while (newLines.length < oldLines.length) newLines.push('');
      newLines.length = oldLines.length;
    }
    try { outBuffer = await editDocxText(buffer, oldLines, newLines); }
    catch { outBuffer = buffer; } // if editing fails, return original (no data loss)
  } else if (!String(filename || '').toLowerCase().endsWith('.pdf')) {
    outBuffer = Buffer.from(current, 'utf8');
  }

  return {
    buffer: outBuffer, filename, pct: m.pct, skills,
    present: m.present, missing: m.missing, attempts, aiSkillMatch: m.pct
  };
}

module.exports = { parse, extractText, heuristics, jdSkills, matchSkills, tailor, editDocxText };
// Test resume parser heuristics + extractText (no AI key needed)
const resume = require('../src/resume');

const SAMPLE = `VANSHAM SHARMA
vansham190@gmail.com | +91 98765 43210 | India
github.com/IGxcoder | linkedin.com/in/vansham

EDUCATION
B.Tech CSE, XYZ University (2026)

SKILLS
Python, Machine Learning, Deep Learning, React, Node.js, SQL, Docker, PyTorch, TensorFlow, NLP

EXPERIENCE
Intern at ABC Corp — built ML pipeline with pandas, numpy, scikit-learn.
Projects: DOOM AI assistant (React + Node + Android).

SUMMARY
AI/ML enthusiast building personal AI assistants.
`;

let pass = 0, fail = 0;
function t(name, cond, extra) { console.log((cond ? '✔' : '✘') + ' ' + name + (cond ? '' : ' ' + JSON.stringify(extra))); cond ? pass++ : fail++; }

(async () => {
  const h = resume.heuristics(SAMPLE);
  t('name extracted', /vansham/i.test(h.name), h.name);
  t('email extracted', h.email === 'vansham190@gmail.com', h.email);
  t('phone extracted', /\d{5}/.test(h.phone.replace(/\D/g, '')), h.phone);
  t('education extracted', /B\.?Tech/i.test(h.education), h.education);
  t('skills extracted', /python/i.test(h.skills) && /machine learning/i.test(h.skills), h.skills);
  t('github link', /github/i.test(JSON.stringify(h.links)), h.links);
  t('linkedin link', /linkedin/i.test(JSON.stringify(h.links)), h.links);

  // extractText with txt buffer
  const txt = await resume.extractText(Buffer.from(SAMPLE), 'resume.txt');
  t('extractText txt', /VANSHAM/i.test(txt), txt.slice(0, 40));

  // full parse (no AI key configured -> falls back to heuristics + aiError)
  const parsed = await resume.parse(Buffer.from(SAMPLE), 'resume.txt');
  t('parse returns name', /vansham/i.test(parsed.name), parsed.name);
  t('parse returns skills', /python/i.test(parsed.skills || ''), parsed.skills);
  t('parse has rawText', !!parsed.rawText, (parsed.rawText || '').length);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();

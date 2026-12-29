// Test resume tailor: JD skill extraction + match + AI rewrite loop (mocked AI)
const resume = require('../src/resume');
const ai = require('../src/ai');

let pass = 0, fail = 0;
const t = (n, c, ex) => { console.log((c ? '✔ ' : '✘ ') + n + (c ? '' : ' ' + JSON.stringify(ex))); c ? pass++ : fail++; };

(async () => {
  const JD = `Senior ML Engineer
Requirements: Python, Machine Learning, Deep Learning, PyTorch, TensorFlow, NLP, Docker, Kubernetes, AWS, SQL.
`;
  const RESUME = `VANSHAM SHARMA
vansham190@gmail.com | +91 98765 43210
EDUCATION
B.Tech CSE, XYZ University (2026)
SKILLS
Python, Machine Learning, React, Node.js, SQL
EXPERIENCE
Built ML models with pandas, numpy, scikit-learn.
`;


  // 1) JD skill extraction (heuristic — AI mocked to return nothing)
  const realChat = ai.chatJSON;
  ai.chatJSON = async () => ({});
  const skills = await resume.jdSkills(JD);
  t('JD skills include python', skills.includes('python'), skills);
  t('JD skills include pytorch', skills.includes('pytorch'), skills);
  t('JD skills include kubernetes', skills.includes('kubernetes'), skills);
  t('JD skills include docker', skills.includes('docker'), skills);

  // 2) Match → resume lacks many skills
  const before = resume.matchSkills(RESUME, skills);
  t('match < 100% initially', before.pct < 100, before);
  t('missing has pytorch', before.missing.includes('pytorch'), before.missing);
  t('present has python', before.present.includes('python'), before.present);

  // 3) Tailor loop: AI returns rewritten lines that include all missing skills
  let fixAttempts = 0;
  ai.chatJSON = async (messages) => {
    const sys = String(messages[0] && messages[0].content || '');
    if (/resume editor/i.test(sys) || /rewrite a resume/i.test(sys)) {
      fixAttempts++;
      // return the same number of lines but with missing skills added to SKILLS line
      const lines = RESUME.split('\n');
      // append missing skills to the SKILLS line (index 5)
      const extra = before.missing.join(', ');
      lines[5] = lines[5] + ', ' + extra;
      return { lines };
    }
    return {};
  };

  const out = await resume.tailor(Buffer.from(RESUME, 'utf8'), 'resume.txt', JD, { maxAttempts: 3 });
  t('tailor reached 100%', out.pct === 100, { pct: out.pct, missing: out.missing });
  t('tailor attempts >= 1', out.attempts >= 1, out.attempts);
  t('AI rewrite called', fixAttempts >= 1, fixAttempts);
  t('output buffer has new skills', /pytorch/i.test(out.buffer.toString('utf8')), out.buffer.toString('utf8').slice(0, 400));
  t('output has same lines count', out.buffer.toString('utf8').split('\n').length === RESUME.split('\n').length, out.buffer.toString('utf8').split('\n').length);

  // 4) DOCX in-place edit (a tiny real docx built with JSZip)
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + '<w:p><w:r><w:t>VANSHAM SHARMA</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>SKILLS</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Python, SQL</w:t></w:r></w:p>'
    + '</w:body></w:document>');
  const docxBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const oldLines = ['VANSHAM SHARMA', 'SKILLS', 'Python, SQL'];
  const newLines = ['VANSHAM SHARMA', 'SKILLS', 'Python, SQL, PyTorch, Docker'];
  const edited = await resume.editDocxText(docxBuf, oldLines, newLines);
  const z2 = await JSZip.loadAsync(edited);
  const xml2 = await z2.file('word/document.xml').async('string');
  t('docx edited in-place keeps formatting xml', xml2.includes('w:p') && xml2.includes('w:r'));
  t('docx text updated', xml2.includes('Python, SQL, PyTorch, Docker'), xml2.slice(0, 400));
  t('docx original formatting (runs) preserved', /<w:r>/.test(xml2), xml2.slice(0, 200));

  ai.chatJSON = realChat;
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error('CRASH', e); process.exitCode = 2; });
// Measure AutoBuild prompts vs Groq free tier 8000 TPM limit
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'coding.js'), 'utf8');
const idx = src.indexOf('const designPrompt');
if (idx >= 0) {
  const start = src.indexOf('`', idx), end = src.indexOf('`', start + 1);
  const p = src.slice(start + 1, end);
  console.log('designPrompt chars:', p.length, '~tokens:', Math.ceil(p.length / 3.2));
} else console.log('designPrompt not found');

// user content size: topic + brief + readme 600 + code 800 + labels
const userSample = `Topic: image segmentation\nLanguage: Python\nExtra brief: (none)\nRepo name: image-segmentation-advanced\nReference (a/b) README excerpt:\n` + 'R'.repeat(600) + `\nCode excerpt:\n` + 'C'.repeat(800);
console.log('user content chars:', userSample.length, '~tokens:', Math.ceil(userSample.length / 3.2));

// estimate total: system + user + max_tokens
if (idx >= 0) {
  const start = src.indexOf('`', idx), end = src.indexOf('`', start + 1);
  const p = src.slice(start + 1, end);
  const inp = Math.ceil((p.length + userSample.length) / 3.2);
  console.log('est input tokens:', inp, '+ max_tokens 3000 =', inp + 3000, '(limit 8000)');
  console.log(inp + 3000 <= 8000 ? '✔ fits within Groq 8000 TPM' : '✘ still too big');
}
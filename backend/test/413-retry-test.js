// Verify the 413 "request too large / TPM limit" auto-retry in ai.chat():
// fake fetch returns 413 first, then 200 after the message is trimmed.
process.env.OPENAI_BASE_URL = 'https://api.groq.com/openai/v1';
process.env.OPENAI_API_KEY = 'test-key';
process.env.OPENAI_MODEL = 'openai/gpt-oss-120b';
process.env.OPENAI_SMART_MODEL = 'openai/gpt-oss-120b';
const ai = require('../src/ai');

const calls = [];
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body || '{}');
  const totalChars = (body.messages || []).reduce((s, m) => s + String(m.content).length, 0);
  calls.push({ chars: totalChars, maxTokens: body.max_tokens });
  if (calls.length === 1) {
    return { ok: false, status: 413, text: async () => JSON.stringify({ error: { message: "Request too large for model on tokens per minute (TPM): Limit 8000, Requested 10718, please reduce your message size and try again." } }) };
  }
  return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }) };
};

(async () => {
  const big = 'x'.repeat(40000);
  const out = await ai.chatJSON([{ role: 'system', content: 'sys' }, { role: 'user', content: big }], { maxTokens: 6000 });
  let pass = 0, fail = 0;
  const t = (n, c, ex) => { console.log((c ? '✔ ' : '✘ ') + n + (c ? '' : ' ' + JSON.stringify(ex))); c ? pass++ : fail++; };
  t('retried after 413', calls.length >= 2, calls.length);
  t('first request was big', calls[0].chars > 30000, calls[0].chars);
  t('retry request was smaller', calls[1] && calls[1].chars < calls[0].chars, calls.map(c => c.chars));
  t('retry maxTokens reduced', calls[1] && calls[1].maxTokens <= calls[0].maxTokens, calls.map(c => c.maxTokens));
  t('got the result', out.ok === true, out);
  console.log(`\n${pass} passed, ${fail} failed`);
  console.log('calls:', JSON.stringify(calls));
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error('CRASH', e); process.exitCode = 2; });
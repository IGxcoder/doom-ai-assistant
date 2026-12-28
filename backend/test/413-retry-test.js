// Verify the 413 "request too large / TPM limit" auto-retry in ai.chat():
// fake fetch returns 413 (Limit 8000, Requested 10718) first, then 200 when the next
// request is under the 8000-token budget.
process.env.OPENAI_BASE_URL = 'https://api.groq.com/openai/v1';
process.env.OPENAI_API_KEY = 'test-key';
process.env.OPENAI_MODEL = 'openai/gpt-oss-120b';
process.env.OPENAI_SMART_MODEL = 'openai/gpt-oss-120b';
const ai = require('../src/ai');

const calls = [];
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body || '{}');
  const chars = (body.messages || []).reduce((s, m) => s + String(m.content).length, 0);
  const est = Math.ceil(chars / 3.2) + (body.max_tokens || 0);
  calls.push({ chars, maxTokens: body.max_tokens, est });
  if (est > 8000) {
    return { ok: false, status: 413, text: async () => JSON.stringify({ error: { message: `Request too large for model openai/gpt-oss-120b in organization org_x service tier on_demand on tokens per minute (TPM): Limit 8000, Requested ${est}, please reduce your message size and try again.` } }) };
  }
  return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }) };
};

(async () => {
  // simulate the real AutoBuild design call: ~10.7K tokens requested
  const bigSys = 'S'.repeat(3000);
  const bigUser = 'U'.repeat(30000);
  const out = await ai.chatJSON([{ role: 'system', content: bigSys }, { role: 'user', content: bigUser }], { maxTokens: 6000 });
  let pass = 0, fail = 0;
  const t = (n, c, ex) => { console.log((c ? '✔ ' : '✘ ') + n + (c ? '' : ' ' + JSON.stringify(ex))); c ? pass++ : fail++; };
  t('first request was over 8000 TPM', calls[0] && calls[0].est > 8000, calls[0]);
  t('retried after 413', calls.length >= 2, calls.length);
  t('eventually succeeded', out.ok === true, out);
  t('final request under 8000 tokens', calls[calls.length - 1].est <= 8000, calls[calls.length - 1]);
  t('retry output max_tokens reduced', calls[calls.length - 1].maxTokens < calls[0].maxTokens, calls.map(c => c.maxTokens));
  console.log(`\n${pass} passed, ${fail} failed`);
  console.log('calls:', JSON.stringify(calls.map(c => ({ est: c.est, maxTokens: c.maxTokens }))));
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error('CRASH', e); process.exitCode = 2; });
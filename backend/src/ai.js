// Thin OpenAI wrapper. The API key lives ONLY here on the server (env OPENAI_API_KEY),
// never in the app or the web page. Also supports:
//  - openai-compatible gateways (OPENAI_BASE_URL, e.g. Groq/OpenRouter/Pollinations)
//  - a local Ollama fallback for chat (OLLAMA_BASE_URL) when the cloud AI is unavailable
const OPENAI_BASE = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const OLLAMA_BASE = process.env.OLLAMA_BASE_URL || ''; // e.g. http://127.0.0.1:11434
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';
// Audio (STT/TTS) may live on a different provider than chat: if you use a free chat
// gateway (Groq/OpenRouter) that has no audio API, set OPENAI_STT_API_KEY/BASE to real OpenAI.
const STT_BASE = (process.env.OPENAI_STT_BASE_URL || OPENAI_BASE).replace(/\/$/, '');
const STT_KEY = process.env.OPENAI_STT_API_KEY || process.env.OPENAI_API_KEY || '';
// TTS (speaking) is OpenAI-only in practice; a gateway like Groq has no /audio/speech,
// so if OPENAI_TTS_BASE_URL is empty and the main provider is not OpenAI, TTS is skipped
// (clients then fall back to the device's built-in voice).
const TTS_BASE = (process.env.OPENAI_TTS_BASE_URL || (/api\.openai\.com/i.test(OPENAI_BASE) ? OPENAI_BASE : '')).replace(/\/$/, '');
const TTS_KEY = process.env.OPENAI_TTS_API_KEY || (/api\.openai\.com/i.test(OPENAI_BASE) ? key() : '');

function key() { return process.env.OPENAI_API_KEY || ''; }
function isQuotaError(msg) { return /429|quota|credit|insufficient|billing|FREE_LIMIT|rate/i.test(String(msg || '')); }

async function ollamaChat(messages, { json = false, temperature = 0.7 } = {}) {
  const body = { model: OLLAMA_MODEL, messages, stream: false, options: { temperature }, ...(json ? { format: 'json' } : {}) };
  const r = await fetch(OLLAMA_BASE.replace(/\/$/, '') + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error('Ollama error ' + r.status + ': ' + text.slice(0, 200));
  const data = JSON.parse(text);
  return data.message?.content || '';
}
function chatModel() { return process.env.OPENAI_MODEL || 'gpt-4o-mini'; }
function smartModel() {
  const sm = process.env.OPENAI_SMART_MODEL || process.env.OPENAI_MODEL || 'gpt-4o';
  // Using a non-OpenAI gateway (Groq/OpenRouter/...) but the smart model is still an
  // OpenAI-only name like gpt-4o — that model doesn't exist there, so use the chat model.
  if (!/api\.openai\.com/i.test(OPENAI_BASE) && /^gpt-/i.test(sm)) return chatModel();
  return sm;
}
function transcribeModel() { return process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe'; }
function ttsModel() { return process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts'; }

async function api(pathname, { method = 'POST', headers = {}, body, timeout = 60000, base = OPENAI_BASE, apiKey = key() } = {}) {
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured on the server');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(base + pathname, {
      method, headers: { Authorization: `Bearer ${apiKey}`, ...headers }, body, signal: ctrl.signal
    });
    return r;
  } finally { clearTimeout(t); }
}

async function chat(messages, { model = chatModel(), json = false, temperature = 0.7, maxTokens } = {}) {
  const body = { model, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  if (maxTokens) body.max_tokens = maxTokens;
  try {
    let r = await api('/chat/completions', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000 });
    let text = await r.text();
    if (!r.ok && json && /response_format|json_object/i.test(text)) {
      // Some gateways (Groq/older models) reject response_format — retry without it.
      delete body.response_format;
      r = await api('/chat/completions', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000 });
      text = await r.text();
    }
    // 413 / "request too large" / TPM limit — TPM counts BOTH input and max_tokens (output).
    // Groq free tier = 8000 TPM. If the error message has "Limit 8000, Requested N", compute a
    // token budget and shrink input+output to fit (up to 4 attempts).
    if (!r.ok && /413|request too large|tokens per minute|TPM|message size/i.test(text)) {
      const lim = (/Limit\s+(\d+)/i.exec(text) || [])[1];
      const reqTok = (/Requested\s+(\d+)/i.exec(text) || [])[1];
      const limit = Number(lim) || 8000;
      const requested = Number(reqTok) || Math.ceil((JSON.stringify(body).length) / 3.2); // rough tokens
      // Safety factor: aim for 70% of the limit so we never hit it again.
      const budget = Math.max(1500, Math.floor(limit * 0.7));
      for (let attempt = 1; attempt <= 4; attempt++) {
        const ratio = requested > 0 ? (budget / requested) : (1 - attempt * 0.3);
        // Split budget: ~65% for input, ~35% for output (max_tokens).
        const inBudget = Math.floor(budget * 0.65);
        const outBudget = Math.max(600, Math.floor(budget * 0.35));
        // char→token approximation (1 token ≈ 3.2 chars)
        const inChars = Math.floor(inBudget * 3.2);
        const totalLen = messages.reduce((s, m) => s + String(m.content).length, 0) || 1;
        const perMsgChars = Math.max(300, Math.floor(inChars * (String(messages[0]?.content).length / totalLen)));
        body.messages = messages.map((m, i) => ({
          ...m,
          content: truncateContent(m.content, i === 0 ? Math.max(800, Math.floor(inChars * 0.35)) : Math.max(300, Math.floor(inChars * 0.65)))
        }));
        body.max_tokens = Math.min(body.max_tokens || outBudget, outBudget);
        r = await api('/chat/completions', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000 });
        text = await r.text();
        if (r.ok) break;
        if (!/413|request too large|tokens per minute|TPM|message size/i.test(text)) break;
        // next attempt: shrink more using the new "Requested N" if present
        const req2 = (/Requested\s+(\d+)/i.exec(text) || [])[1];
        if (req2) { const cur = Math.max(200, Math.floor(budget * (attempt === 1 ? 0.75 : attempt === 2 ? 0.55 : 0.4))); body.messages = body.messages.map(m => ({ ...m, content: truncateContent(m.content, Math.max(200, Math.floor(Number(req2) * 3.2 * (cur / (Number(req2) || 1)) * 0.5))) })); body.max_tokens = Math.min(body.max_tokens || 600, Math.max(400, Math.floor(cur * 0.3))); }
      }
    }
    if (!r.ok) throw new Error('OpenAI error ' + r.status + ': ' + text.slice(0, 300));
    const data = JSON.parse(text);
    return data.choices?.[0]?.message?.content || '';
  } catch (e) {
    if (OLLAMA_BASE && (isQuotaError(e.message) || /fetch failed|abort/i.test(e.message))) {
      console.warn('[ai] cloud AI unavailable (' + e.message.slice(0, 80) + ') -> local Ollama fallback');
      return ollamaChat(messages, { json, temperature });
    }
    throw e;
  }
}

/** Cut content to a max length — keeps the head (most important) + a short tail marker. */
function truncateContent(s, max) {
  const t = String(s || '');
  if (t.length <= max) return t;
  return t.slice(0, Math.max(0, max - 40)) + '\n…[trimmed]…';
}

async function chatJSON(messages, opts = {}) {
  const out = await chat(messages, { ...opts, json: true });
  try { return JSON.parse(out); } catch { return { raw: out }; }
}

// Speech-to-text from base64 audio (any format whisper/transcribe understands)
async function transcribe(audioBase64, filename = 'audio.m4a', language) {
  const buf = Buffer.from(audioBase64, 'base64');
  const fd = new FormData();
  fd.append('file', new Blob([buf]), filename);
  fd.append('model', transcribeModel());
  if (language) fd.append('language', language);
  const r = await api('/audio/transcriptions', { body: fd, timeout: 60000, base: STT_BASE, apiKey: STT_KEY });
  const text = await r.text();
  if (!r.ok) throw new Error('Transcribe error ' + r.status + ': ' + text.slice(0, 300));
  return JSON.parse(text).text || '';
}

const DOOM_VOICE = `Speak as DOOM — the sovereign, regal, deeply intelligent AI assistant of your Master. Dark, calm, commanding, with dry wit and absolute loyalty. Address him occasionally as "Master" or "my Master". Be concise and decisive.`;

// Text-to-speech -> returns mp3 Buffer. Style prompt makes the voice sound like DOOM.
async function tts(text, { voice, instructions } = {}) {
  if (!TTS_BASE || !TTS_KEY) { const e = new Error('TTS not available on this provider — use device voice'); e.code = 'NO_TTS'; throw e; }
  const body = {
    model: ttsModel(),
    input: String(text).slice(0, 4000),
    voice: voice || process.env.OPENAI_TTS_VOICE || 'onyx',
    response_format: 'mp3',
    instructions: instructions || `${DOOM_VOICE} Deep, gravely, echoing, metallic villain voice like Doctor Doom behind an iron mask. Slow, theatrical and menacing, yet understandable. If the text is Hindi or Hinglish, speak it naturally with an Indian accent and the same dark menacing tone.`
  };
  const r = await api('/audio/speech', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000, base: TTS_BASE, apiKey: TTS_KEY });
  if (!r.ok) throw new Error('TTS error ' + r.status + ': ' + (await r.text()).slice(0, 300));
  return Buffer.from(await r.arrayBuffer());
}

module.exports = { chat, chatJSON, transcribe, tts, chatModel, smartModel, key };

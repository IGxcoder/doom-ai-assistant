// Thin OpenAI wrapper. The API key lives ONLY here on the server (env OPENAI_API_KEY),
// never in the app or the web page. Also supports:
//  - openai-compatible gateways (OPENAI_BASE_URL, e.g. Groq/OpenRouter/Pollinations)
//  - a local Ollama fallback for chat (OLLAMA_BASE_URL) when the cloud AI is unavailable
const OPENAI_BASE = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OLLAMA_BASE = process.env.OLLAMA_BASE_URL || ''; // e.g. http://127.0.0.1:11434
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';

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
function smartModel() { return process.env.OPENAI_SMART_MODEL || process.env.OPENAI_MODEL || 'gpt-4o'; }
function transcribeModel() { return process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe'; }
function ttsModel() { return process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts'; }

async function api(pathname, { method = 'POST', headers = {}, body, timeout = 60000 } = {}) {
  if (!key()) throw new Error('OPENAI_API_KEY is not configured on the server');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(OPENAI_BASE + pathname, {
      method, headers: { Authorization: `Bearer ${key()}`, ...headers }, body, signal: ctrl.signal
    });
    return r;
  } finally { clearTimeout(t); }
}

async function chat(messages, { model = chatModel(), json = false, temperature = 0.7, maxTokens } = {}) {
  const body = { model, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  if (maxTokens) body.max_tokens = maxTokens;
  try {
    const r = await api('/chat/completions', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000 });
    const text = await r.text();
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
  const r = await api('/audio/transcriptions', { body: fd, timeout: 60000 });
  const text = await r.text();
  if (!r.ok) throw new Error('Transcribe error ' + r.status + ': ' + text.slice(0, 300));
  return JSON.parse(text).text || '';
}

const DOOM_VOICE = `Speak as DOOM — the sovereign, regal, deeply intelligent AI assistant of your Master. Dark, calm, commanding, with dry wit and absolute loyalty. Address him occasionally as "Master" or "my Master". Be concise and decisive.`;

// Text-to-speech -> returns mp3 Buffer. Style prompt makes the voice sound like DOOM.
async function tts(text, { voice, instructions } = {}) {
  const body = {
    model: ttsModel(),
    input: String(text).slice(0, 4000),
    voice: voice || process.env.OPENAI_TTS_VOICE || 'onyx',
    response_format: 'mp3',
    instructions: instructions || `${DOOM_VOICE} Deep, gravely, echoing, metallic villain voice like Doctor Doom behind an iron mask. Slow, theatrical and menacing, yet understandable. If the text is Hindi or Hinglish, speak it naturally with an Indian accent and the same dark menacing tone.`
  };
  const r = await api('/audio/speech', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 90000 });
  if (!r.ok) throw new Error('TTS error ' + r.status + ': ' + (await r.text()).slice(0, 300));
  return Buffer.from(await r.arrayBuffer());
}

module.exports = { chat, chatJSON, transcribe, tts, chatModel, smartModel, key };

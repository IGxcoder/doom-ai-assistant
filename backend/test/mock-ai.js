// Mock OpenAI-compatible AI for full-feature testing (no real key needed).
const http = require('http');

const RULES = [
  // ---- WhatsApp ----
  { re: /whatsapp.*?(?:pe|par|ko)\s+([^\s]+)\s+ko\s+(?:message|msg|text)\s+(?:bhej\w*|send\w*)?\s*(.*)$/i,
    map: m => ({ reply: 'WhatsApp ready, Master.', action: { tool: 'doom_phone', args: { action: 'whatsapp', contact: m[1].trim(), message: (m[2] || 'hello').trim() || 'hello' } } }) },
  // ---- Call phrases ----
  { re: /(.+?)\s*(?:number\s*laga\s*do|number\s*mila\s*do|ko\s*phone\s*karo)/i,
    map: m => ({ reply: `Calling ${m[1].trim()}, Master.`, action: { tool: 'doom_phone', args: { action: 'call', contact: m[1].trim() } } }) },
  { re: /(?:call|phone\s*karo)\s*(.+)/i,
    map: m => ({ reply: `Calling ${m[1].trim()}, Master.`, action: { tool: 'doom_phone', args: { action: 'call', contact: m[1].trim() } } }) },
  // ---- Open app ----
  { re: /(youtube|whatsapp|camera|instagram|chrome|spotify|play ?store|gmail|settings|facebook|telegram|maps|calculator|clock|flipkart|amazon|paytm)/i,
    map: m => {
      const nice = { youtube: 'YouTube', whatsapp: 'WhatsApp', camera: 'Camera', instagram: 'Instagram', chrome: 'Chrome', spotify: 'Spotify', 'play store': 'Play Store', playstore: 'Play Store', gmail: 'Gmail', settings: 'Settings', facebook: 'Facebook', telegram: 'Telegram', maps: 'Maps', calculator: 'Calculator', clock: 'Clock', flipkart: 'Flipkart', amazon: 'Amazon', paytm: 'Paytm' };
      const k = m[1].toLowerCase().replace(/\s+/g, ' ');
      return { reply: `Opening ${nice[k] || m[1]}, Master.`, action: { tool: 'doom_phone', args: { action: 'open_app', app: nice[k] || m[1] } } };
    } },
  // ---- Device controls ----
  { re: /torch\s*(on|off)|flashlight/i, map: m => ({ reply: 'Torch set, Master.', action: { tool: 'doom_phone', args: { action: 'torch', on: !/off/i.test(m[0]) } } }) },
  { re: /volume\s+(\d+)/i, map: m => ({ reply: 'Volume set, Master.', action: { tool: 'doom_phone', args: { action: 'volume', level: +m[1] } } }) },
  { re: /brightness\s+(\d+)/i, map: m => ({ reply: 'Brightness set, Master.', action: { tool: 'doom_phone', args: { action: 'brightness', level: +m[1] } } }) },
  { re: /battery/i, map: () => ({ reply: 'Checking battery, Master.', action: { tool: 'doom_phone', args: { action: 'battery' } } }) },
  { re: /screenshot/i, map: () => ({ reply: 'Screenshot taken, Master.', action: { tool: 'doom_phone', args: { action: 'screenshot' } } }) },
  { re: /wifi\s*(on|off)|wi-fi\s*(on|off)/i, map: m => ({ reply: 'WiFi set, Master.', action: { tool: 'doom_phone', args: { action: 'wifi', on: !/off/i.test(m[0]) } } }) },
  { re: /bluetooth\s*(on|off)/i, map: m => ({ reply: 'Bluetooth set, Master.', action: { tool: 'doom_phone', args: { action: 'bluetooth', on: !/off/i.test(m[0]) } } }) },
  { re: /music\s*(play)?|gaana\s*(chalao|play)|song\s*(play|chalao)/i, map: () => ({ reply: 'Playing music, Master.', action: { tool: 'doom_phone', args: { action: 'media', key: 'play' } } }) },
  { re: /lock\s*(karo|lagao)?/i, map: () => ({ reply: 'Locking, Master.', action: { tool: 'doom_phone', args: { action: 'lock' } } }) },
  { re: /scroll\s*(down|up)?/i, map: m => ({ reply: 'Scrolling, Master.', action: { tool: 'doom_phone', args: { action: 'scroll', direction: (m[1] || 'down') } } }) },
  { re: /(?:home|back|recents?)\s*(j\w*|karo|button)?/i, map: m => ({ reply: 'Done, Master.', action: { tool: 'doom_phone', args: { action: /back/i.test(m[0]) ? 'back' : /recents/i.test(m[0]) ? 'recents' : 'home' } } }) },
  { re: /open\s+(https?:\/\/\S+|www\.\S+)/i, map: m => ({ reply: 'Opening link, Master.', action: { tool: 'doom_phone', args: { action: 'open_url', url: m[1] } } }) },
  // ---- Email ----
  { re: /\b(email|mail|HR|job|apply|application)\b/i, map: () => ({ reply: 'Email task noted, Master.', action: null }) },
];

http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    try {
      const j = JSON.parse(body || '{}');
      const lastUser = [...(j.messages || [])].reverse().find(m => m.role === 'user');
      const text = lastUser ? String(lastUser.content || '') : '';
      let out = { reply: 'Understood, Master.', action: null };
      for (const r of RULES) { const m = text.match(r.re); if (m) { out = r.map(m); break; } }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(out) } }] }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message }));
    }
  });
}).listen(4010, () => console.log('mock-ai on :4010'));

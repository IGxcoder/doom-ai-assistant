// Mock OpenAI-compatible AI for full-feature testing (no real key needed).
const http = require('http');

const RULES = [
  // ---- Alarm / timer / reminder ----
  { re: /alarm.*?(\d{1,2})[:.](\d{2})|(\d{1,2})\s*(?:baje|am|pm).*alarm|alarm.*?(\d{1,2})\s*(?:baje|am|pm)/i,
    map: m => {
      let h = +(m[1] || m[3] || m[4] || 7), mi = +(m[2] || 0);
      if (/pm/i.test(m[0]) && h < 12) h += 12;
      if (/am/i.test(m[0]) && h === 12) h = 0;
      return { reply: 'Alarm set, Master.', action: { tool: 'doom_phone', args: { action: 'alarm', hour: h, minute: mi, label: 'DOOM Alarm' } } };
    } },
  { re: /timer.*?(\d+)\s*(minute|min|second|sec|ghante?|hour)/i,
    map: m => {
      const n = +m[1], u = m[2].toLowerCase();
      const secs = /sec/.test(u) ? n : /hour|ghant/.test(u) ? n * 3600 : n * 60;
      return { reply: 'Timer set, Master.', action: { tool: 'doom_phone', args: { action: 'timer', seconds: secs, label: 'DOOM Timer' } } };
    } },
  { re: /(?:remind me|reminder|yaad dilana).*?(?:to\s+)?(.+)/i,
    map: m => ({ reply: 'Reminder set, Master.', action: { tool: 'doom_phone', args: { action: 'reminder', whenMs: Date.now() + 60000, title: m[1].trim() } } }) },
  // ---- Payment / QR ----
  { re: /(?:pay|bhejo|send)\s*(?:\d+)?\s*(?:rupees?|rs|\u20b9)?\s*(?:to|ko)\s*(.+)|(?:pay|bhejo|send)\s+(\d+)\s+(?:rupees?|rs)?\s*(?:to|ko)\s*(.+)/i,
    map: m => {
      const contact = (m[3] || m[1] || '').trim();
      const amount = (m[2] || (/\d+/.exec(m[0] || '') || [])[0] || '').replace(/[^0-9.]/g, '');
      return { reply: 'Payment app khol raha hoon, Master.', action: { tool: 'doom_phone', args: { action: 'pay', contact, amount, note: 'DOOM payment' } } };
    } },
  { re: /(?:qr|payment qr|pay qr|mera qr|scan qr|receive qr)/i, map: () => ({ reply: 'Payment QR khol raha hoon, Master.', action: { tool: 'doom_phone', args: { action: 'qr', app: '' } } }) },
  // ---- Play song (only when there's a real query — not "Play Store" / "music play karo") ----
  { re: /^(?:doom,?\s*)?(?:play|chalao|bajao)\s+(?!store\b)(.+?)(?:\s+(?:on|pe|par)\s+(.+))?$/i,
    map: m => ({ reply: 'Playing, Master.', action: { tool: 'doom_phone', args: { action: 'play', query: (m[1] || '').trim(), app: (m[2] || '').trim() } } }) },
  // ---- Search / Download (must come BEFORE the generic open-app rule) ----
  { re: /(?:search|dhundo|dhoondho|dhundh\w*)\s*(?:for)?\s*(.+?)(?:\s+(?:on|pe|par|mein)\s+(.+))?$/i,
    map: m => ({ reply: 'Searching, Master.', action: { tool: 'doom_phone', args: { action: 'search', query: (m[1] || '').trim(), app: (m[2] || '').trim() } } }) },
  { re: /(?:download|daal do|daaldo)\s*(.+)/i,
    map: m => ({ reply: 'Downloading, Master.', action: { tool: 'doom_phone', args: { action: 'download', query: m[1].trim() } } }) },
  // ---- Unlock / lock ----
  { re: /(?:open\s+the\s+lock|unlock|lock\s+kholo|khol\s+do\s+lock|lock\s+open)/i, map: () => ({ reply: 'Unlocking, Master.', action: { tool: 'doom_phone', args: { action: 'unlock' } } }) },
  { re: /\block\s*(karo|lagao|kar|do)?\b/i, map: () => ({ reply: 'Locking, Master.', action: { tool: 'doom_phone', args: { action: 'lock' } } }) },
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

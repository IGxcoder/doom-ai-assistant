// Unit test for the Android-side "pure logic" (mirrors AppResolver.java + ContactHelper.java exactly).
// These functions can't run on Android here, so the same algorithm is exercised in Node.

// ---- AppResolver.packageFor (Java: AppResolver.java) ----
const MAP = {
  youtube: 'com.google.android.youtube', yt: 'com.google.android.youtube',
  whatsapp: 'com.whatsapp', wa: 'com.whatsapp',
  instagram: 'com.instagram.android', insta: 'com.instagram.android',
  facebook: 'com.facebook.katana', fb: 'com.facebook.katana',
  chrome: 'com.android.chrome', browser: 'com.android.chrome',
  gmail: 'com.google.android.gm', mail: 'com.google.android.gm',
  maps: 'com.google.android.apps.maps', 'google maps': 'com.google.android.apps.maps',
  spotify: 'com.spotify.music', 'play store': 'com.android.vending', playstore: 'com.android.vending',
  camera: 'com.android.camera2', phone: 'com.android.dialer', dialer: 'com.google.android.dialer',
  settings: 'com.android.settings', calculator: 'com.google.android.calculator',
  telegram: 'org.telegram.messenger', snapchat: 'com.snapchat.android',
  twitter: 'com.twitter.android', x: 'com.twitter.android',
  linkedin: 'com.linkedin.android', github: 'com.github.android',
  chatgpt: 'com.openai.chatgpt', netflix: 'com.netflix.mediaclient',
  paytm: 'net.one97.paytm', phonepe: 'com.phonepe.app', gpay: 'com.google.android.apps.nbu.paisa.user',
  'google pay': 'com.google.android.apps.nbu.paisa.user',
};
const GENERIC = new Set(['store', 'app', 'apps', 'app store', 'play store', 'market', 'google', 'vivo', 'oppo', 'samsung']);

function packageFor(name) {
  if (!name) return null;
  const k = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!k) return null;
  if (MAP[k]) return MAP[k];
  if (k.startsWith('com.') && k.includes('.')) return k;
  const cleaned = k.replace(/\b(open|kholo|khol|app|the|please|mera|mere|phone|on|my|launch|start|click)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (MAP[cleaned]) return MAP[cleaned];
  let best = null, bestLen = 0;
  for (const [key, val] of Object.entries(MAP)) {
    if (key.length < 3) continue;
    const wordMatch = (' ' + cleaned + ' ').includes(' ' + key + ' ');
    if (wordMatch && key.length > bestLen) { best = val; bestLen = key.length; }
  }
  return best;
}
function isGenericStore(q) { return q != null && GENERIC.has(q.trim().toLowerCase()); }
function isStorePackage(p) { return p != null && (p.toLowerCase() === 'com.android.vending' || /appstore|vivo\.clone|vivo\.app|oppo\.market|galaxystore|miui\.store|xiaomi\.market/.test(p.toLowerCase())); }

// ---- ContactHelper cleaning (mirrors Java: ContactHelper.variants) ----
const SIM_WORDS = ['jio', 'airtel', 'vodafone', 'vi', 'bsnl', 'idea', 'jiofiber', 'sim1', 'sim2', 'sim', 'number', 'no', 'phone', 'call', 'ka', 'ki', 'ke', 'wala', 'wali'];
function contactVariants(raw) {
  const out = [raw];
  const cleaned = raw.toLowerCase().split(/\s+/).filter(t => !SIM_WORDS.includes(t)).join(' ').trim();
  if (cleaned && !out.includes(cleaned)) out.push(cleaned);
  const parts = cleaned.split(/\s+/).filter(p => p.length >= 3).sort((a, b) => b.length - a.length);
  for (const p of parts) if (!out.includes(p)) out.push(p);
  return out;
}

// ---- Backend contact sanitizer (mirrors assistant.js) ----
function sanitizeContact(c) {
  return String(c)
    .replace(/\b(jio|airtel|vodafone|vi|bsnl|idea|jiofiber|sim|sim1|sim2|number|no|phone|call|dial|karo|kar|do|laga|lagao|mila|mile|ka|ki|ke|ko|doom|jarvis|please|master)\b/gi, ' ')
    .replace(/[,.!?;]+/g, ' ').replace(/\s+/g, ' ').trim();
}

let pass = 0, fail = 0;
function t(name, got, exp) {
  const ok = JSON.stringify(got) === JSON.stringify(exp);
  console.log((ok ? '✔' : '✘') + ' ' + name + (ok ? '' : `  got=${JSON.stringify(got)} exp=${JSON.stringify(exp)}`));
  ok ? pass++ : fail++;
}

console.log('=== AppResolver.packageFor ===');
t('YouTube', packageFor('YouTube'), 'com.google.android.youtube');
t('"youtube kholo"', packageFor('youtube kholo'), 'com.google.android.youtube');
t('"open the YouTube app"', packageFor('open the YouTube app'), 'com.google.android.youtube');
t('WhatsApp', packageFor('WhatsApp'), 'com.whatsapp');
t('Play Store (explicit)', packageFor('Play Store'), 'com.android.vending');
t('com.whatsapp (package)', packageFor('com.whatsapp'), 'com.whatsapp');
t('"app" → null', packageFor('app'), null);
t('"store" → null', packageFor('store'), null);
t('"vivo app store" → null', packageFor('vivo app store'), null);
t('"unknownxyz" → null', packageFor('unknownxyz'), null);
t('"Instagram"', packageFor('Instagram'), 'com.instagram.android');
t('"chrome khol do"', packageFor('chrome khol do'), 'com.android.chrome');

console.log('\n=== isGenericStore / isStorePackage ===');
t('isGenericStore("store")', isGenericStore('store'), true);
t('isGenericStore("app")', isGenericStore('app'), true);
t('isGenericStore("youtube")', isGenericStore('youtube'), false);
t('isStorePackage(play store)', isStorePackage('com.android.vending'), true);
t('isStorePackage(vivo store)', isStorePackage('com.vivo.appstore'), true);
t('isStorePackage(whatsapp)', isStorePackage('com.whatsapp'), false);

console.log('\n=== ContactHelper variants ===');
t('"Mummy"', contactVariants('Mummy'), ['Mummy', 'mummy']);
t('"High Court Jio"', contactVariants('High Court Jio'), ['High Court Jio', 'high court', 'court', 'high']);
t('"Supreme Court Airtel"', contactVariants('Supreme Court Airtel'), ['Supreme Court Airtel', 'supreme court', 'supreme', 'court']);

console.log('\n=== Backend sanitizeContact ===');
t('"High Court Jio number"', sanitizeContact('High Court Jio number'), 'High Court');
t('"Supreme Court Airtel number laga do"', sanitizeContact('Supreme Court Airtel number laga do'), 'Supreme Court');
t('"Doom, Supreme Court"', sanitizeContact('Doom, Supreme Court'), 'Supreme Court');
t('"Mummy"', sanitizeContact('Mummy'), 'Mummy');
t('"+91 98765 43210" is kept as number', sanitizeContact('+91 98765 43210').replace(/\s/g, ''), '+919876543210');

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

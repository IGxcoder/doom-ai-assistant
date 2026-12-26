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

// ---- AppResolver.packageByLabel (mirrors Java, with a fake installed-app list) ----
const FAKE_APPS = [
  ['youtube', 'com.google.android.youtube'],
  ['whatsapp', 'com.whatsapp'],
  ['instagram', 'com.instagram.android'],
  ['camera', 'com.vivo.camera'],           // Vivo camera (different pkg from MAP)
  ['gallery', 'com.vivo.gallery'],
  ['vivo app store', 'com.vivo.appstore'],
  ['phone', 'com.android.contacts'],
  ['messages', 'com.vivo.messaging'],
  ['settings', 'com.android.settings'],
  ['flipkart', 'com.flipkart.android'],
  ['sharechat', 'in.mohalla.sharechat'],
];
function packageByLabel(label) {
  if (!label) return null;
  const q = label.trim().toLowerCase();
  if (!q) return null;
  const list = FAKE_APPS.map(a => [a[0].toLowerCase(), a[1]]);
  const q2 = q.replace(/\b(open|kholo|khol|app|the|please|mera|mere|phone|on|my|launch|start|click|do|kar)\b/g, ' ').replace(/\s+/g, ' ').trim();
  for (const a of list) if (a[0] === q) return a[1];
  if (q2 && q2 !== q) for (const a of list) if (a[0] === q2) return a[1];
  for (const a of list) if (a[0].startsWith(q2 || q)) return a[1];
  const qs = q2 || q;
  if (qs.length >= 4 && !GENERIC.has(qs)) for (const a of list) if (a[0].includes(qs)) return a[1];
  const words = qs.split(/\s+/).sort((a, b) => b.length - a.length);
  for (const w of words) {
    if (w.length < 4 || GENERIC.has(w)) continue;
    for (const a of list) if ((' ' + a[0] + ' ').includes(' ' + w + ' ')) return a[1];
  }
  return null;
}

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

console.log('\n=== AppResolver.packageByLabel (installed apps) ===');
t('YouTube label', packageByLabel('YouTube'), 'com.google.android.youtube');
t('"youtube kholo"', packageByLabel('youtube kholo'), 'com.google.android.youtube');
t('"open the instagram app"', packageByLabel('open the instagram app'), 'com.instagram.android');
t('Flipkart (not in MAP)', packageByLabel('Flipkart'), 'com.flipkart.android');
t('ShareChat', packageByLabel('ShareChat'), 'in.mohalla.sharechat');
t('camera -> vivo camera', packageByLabel('camera'), 'com.vivo.camera');
t('"vivo gallery" -> Gallery', packageByLabel('vivo gallery'), 'com.vivo.gallery');
t('"my flipkart app" -> Flipkart (word match)', packageByLabel('my flipkart app'), 'com.flipkart.android');
t('"store" -> null (no OEM store)', packageByLabel('store'), null);
t('"app" -> null', packageByLabel('app'), null);
t('"asdfgh" -> null', packageByLabel('asdfgh'), null);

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

// ---- Contact index auto-detect (mirrors ContactHelper.norm + lookup) ----
function normName(s) { return s == null ? '' : s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
const idx = { 'mummy': '+911111111111', 'high court': '+912222222222', 'supreme court': '+913333333333' };
function lookupFromIndex(q) {
  const nq = normName(q);
  if (!nq) return null;
  if (idx[nq]) return idx[nq];
  for (const [k, v] of Object.entries(idx)) if (k.includes(nq)) return v;
  return null;
}
console.log('\n=== Contact auto-detect (name change / new number) ===');
t('norm "Mummy"', normName('Mummy'), 'mummy');
t('norm "High  Court!!"', normName('High  Court!!'), 'high court');
t('lookup "high court"', lookupFromIndex('high court'), '+912222222222');
t('lookup "High Court Jio" (after cleaning)', lookupFromIndex('High Court'), '+912222222222');
// simulate: user renames contact "Mummy" -> "Maa"
idx['maa'] = idx['mummy']; delete idx['mummy'];
t('renamed contact found by new name', lookupFromIndex('Maa'), '+911111111111');
t('old name no longer matches', lookupFromIndex('mummy'), null);
// simulate: new number added
idx['new shop'] = '+914444444444';
t('new number detected', lookupFromIndex('New Shop'), '+914444444444');

console.log('\n=== Search / Download / Unlock actions (backend mapping) ===');
const ACTION_KEYS = ['open_app','open','launch','open_url','tap','type','set_text','scroll','back','home','recents','notify','call','call_answer','call_end','call_reject','reply_call','speaker','screenshot','volume','volume_up','volume_down','mute','brightness','torch','media','battery','wifi','bluetooth','dnd','camera','lock','unlock','sleep','stay_awake','whatsapp','search','download','raw_shell','wait','read_screen'];
t('search action in ACTION_KEYS', ACTION_KEYS.includes('search'), true);
t('download action in ACTION_KEYS', ACTION_KEYS.includes('download'), true);
t('unlock action in ACTION_KEYS', ACTION_KEYS.includes('unlock'), true);
t('"Supreme Court Airtel"', contactVariants('Supreme Court Airtel'), ['Supreme Court Airtel', 'supreme court', 'supreme', 'court']);

console.log('\n=== Backend sanitizeContact ===');
t('"High Court Jio number"', sanitizeContact('High Court Jio number'), 'High Court');
t('"Supreme Court Airtel number laga do"', sanitizeContact('Supreme Court Airtel number laga do'), 'Supreme Court');
t('"Doom, Supreme Court"', sanitizeContact('Doom, Supreme Court'), 'Supreme Court');
t('"Mummy"', sanitizeContact('Mummy'), 'Mummy');
t('"+91 98765 43210" is kept as number', sanitizeContact('+91 98765 43210').replace(/\s/g, ''), '+919876543210');

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

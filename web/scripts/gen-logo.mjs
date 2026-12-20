// Generates the DOOM mask logo as PNG with zero dependencies (pure Node: canvas-free raster + zlib PNG encoder).
// Doctor Doom inspired: brushed-steel iron mask, heavy brow, narrow glowing green eyes, rivets, dark hooded frame.
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';

const S = 512;
const px = new Float32Array(S * S * 4); // r,g,b,a 0..1

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

function sdEllipse(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx, dy = (y - cy) / ry; const d = Math.sqrt(dx * dx + dy * dy);
  return (d - 1) * Math.min(rx, ry);
}
function sdBox(x, y, cx, cy, hx, hy, r = 0) {
  const dx = Math.abs(x - cx) - hx + r, dy = Math.abs(y - cy) - hy + r;
  return Math.sqrt(Math.max(dx, 0) ** 2 + Math.max(dy, 0) ** 2) + Math.min(Math.max(dx, dy), 0) - r;
}
function sdCircle(x, y, cx, cy, r) { return Math.hypot(x - cx, y - cy) - r; }
function sdSegment(x, y, ax, ay, bx, by, r) {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

// mask SDF in normalized coords (-1..1, y down), symmetric in x
function maskSDF(x, y) {
  const ax = Math.abs(x);
  // head/face silhouette: tall rounded shape, jaw narrower
  let d = sdEllipse(x, y, 0, -0.05, 0.62, 0.80);
  d = Math.max(d, -(sdEllipse(x, y, 0, -0.25, 0.78, 0.95))); // keep
  // forehead block
  d = Math.min(d, sdBox(ax, y, 0.0, -0.55, 0.56, 0.20, 0.12));
  // cheek plates
  d = Math.min(d, sdBox(ax, y, 0.30, 0.15, 0.26, 0.36, 0.14));
  // chin
  d = Math.min(d, sdEllipse(x, y, 0, 0.62, 0.30, 0.24));
  // brow ridge (angry V) protrusion
  d = Math.min(d, sdSegment(ax, y, 0.05, -0.28, 0.52, -0.42, 0.085));
  // nose bridge
  d = Math.min(d, sdBox(x, y, 0, 0.02, 0.065, 0.34, 0.05));
  return d;
}

function render() {
  const CX = S / 2, R = S * 0.47;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const x = (i - CX) / R, y = (j - CX) / R;
      const ax = Math.abs(x);
      let col = [0, 0, 0], a = 0;

      // background dark circle + hood ring
      const rim = Math.hypot(x, y) - 1.0;
      const ringD = Math.abs(Math.hypot(x, y) - 0.93) - 0.035;
      const bgA = smooth(0.01, -0.01, rim);
      // radial dark gradient
      const rg = mix([10, 14, 12], [2, 3, 3], clamp(Math.hypot(x, y)));
      col = rg; a = bgA;

      // cape/hood silhouette (dark green metal) behind mask
      const hood = sdEllipse(x, y, 0, 0.05, 0.74, 0.86);
      const hoodA = smooth(0.02, -0.02, hood);
      const hoodCol = mix([18, 42, 26], [8, 20, 12], clamp(y * 0.5 + 0.5));
      col = mix(col, hoodCol, hoodA);

      // glowing ring
      const ringA = smooth(0.012, -0.012, ringD);
      const ringGlow = smooth(0.09, 0.0, ringD) * 0.5;
      col = mix(col, [60, 255, 130], ringA * 0.95);
      col = mix(col, [20, 140, 70], ringGlow);

      // ===== MASK metal =====
      const d = maskSDF(x, y);
      const m = smooth(0.015, -0.015, d);
      if (m > 0) {
        // lighting: light from top-left
        const eps = 0.004;
        const dx = maskSDF(x + eps, y) - maskSDF(x - eps, y);
        const dy = maskSDF(x, y + eps) - maskSDF(x, y - eps);
        const nx = dx, ny = dy, nz = 0.55; const nl = Math.hypot(nx, ny, nz);
        const L = [-0.45, -0.65, 0.6]; const nzN = nz / nl;
        const diff = clamp((-dx / nl) * L[0] + (-dy / nl) * L[1] + (nz / nl) * L[2]) * 0.75 + 0.25;
        // brushed steel with green undertone
        const brush = (Math.sin((y + Math.sin(x * 9) * 0.03) * 220) * 0.5 + 0.5) * 0.05;
        let metal = mix([52, 78, 66], [168, 198, 182], clamp(diff + brush));
        // specular
        const spec = Math.pow(clamp(diff), 9) * 0.6;
        metal = mix(metal, [225, 255, 236], spec);

        // panel seam lines
        const seam1 = Math.abs(ax - 0.20) - 0.008;
        const seam2 = Math.abs(y - 0.14) - 0.007;
        const seam3 = Math.abs(y + 0.18 + ax * 0.28) - 0.007;
        const seamA = smooth(0.006, -0.006, Math.min(seam1, seam2, seam3)) * 0.55;
        metal = mix(metal, [12, 20, 16], seamA);

        // rivets
        const rivets = [[0.42, -0.5], [0.5, -0.1], [0.44, 0.36], [0.22, 0.66], [0.0, -0.62]];
        for (const [rx, ry] of rivets) {
          const rd = sdCircle(ax, y, rx, ry, 0.038);
          if (rd < 0.01) {
            const hi = smooth(0.02, -0.02, sdCircle(ax - 0.012, y - 0.012, rx, ry, 0.03));
            const base = smooth(0.008, -0.008, rd);
            metal = mix(metal, mix([60, 84, 70], [215, 245, 230], hi), base);
          }
        }
        // eye sockets: dark angry slits
        const eyeSlit = sdSegment(ax, y, 0.13, -0.15, 0.44, -0.27, 0.07);
        const eyeCut = sdBox(ax, y, 0.285, -0.21, 0.20, 0.075, 0.03);
        const eyeShape = Math.min(eyeSlit, eyeCut);
        // rotate the slit to angle up-out
        const eA = smooth(0.012, -0.01, eyeShape);
        metal = mix(metal, [4, 6, 5], eA * 0.96);
        // glowing green eyes (inner slit)
        const eyeGlowShape = sdSegment(ax, y, 0.17, -0.17, 0.40, -0.25, 0.032);
        const eG = smooth(0.012, -0.01, eyeGlowShape);
        const glowHalo = Math.exp(-Math.max(eyeGlowShape, 0) * 22) * 0.55;
        metal = mix(metal, [40, 255, 120], glowHalo);
        metal = mix(metal, [170, 255, 200], eG);

        // mouth grille: vertical vents on lower face
        const mouthY = 0.38;
        if (y > mouthY - 0.16 && y < mouthY + 0.16 && ax < 0.27) {
          const vent = Math.max(Math.abs(((ax + 0.0) % 0.085) - 0.0425) - 0.012, Math.abs(y - mouthY - 0.02) - 0.11);
          const vA = smooth(0.008, -0.008, vent) * smooth(0.27, 0.2, ax);
          metal = mix(metal, [6, 10, 8], vA * 0.9);
        }
        // central brow ridge shadow
        const browSh = smooth(0.06, -0.02, Math.abs(y + 0.34 + ax * 0.3) - 0.03) * 0.25;
        metal = mix(metal, [20, 30, 24], browSh);

        col = mix(col, metal, m);
        a = Math.max(a, m);
      }

      // outer bevel of mask
      const bevel = Math.exp(-Math.abs(d) * 90);
      col = mix(col, [180, 255, 210], bevel * 0.18);

      // subtle vignette
      const vg = 1 - 0.25 * Math.hypot(x, y);
      col = [col[0] * vg, col[1] * vg, col[2] * vg];

      const k = (j * S + i) * 4;
      px[k] = col[0] / 255; px[k + 1] = col[1] / 255; px[k + 2] = col[2] / 255; px[k + 3] = a;
    }
  }
}

function toPNG() {
  const raw = Buffer.alloc((S * 4 + 1) * S);
  for (let y = 0; y < S; y++) {
    raw[y * (S * 4 + 1)] = 0;
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, o = y * (S * 4 + 1) + 1 + x * 4;
      raw[o] = Math.round(clamp(px[i]) * 255); raw[o + 1] = Math.round(clamp(px[i + 1]) * 255); raw[o + 2] = Math.round(clamp(px[i + 2]) * 255); raw[o + 3] = Math.round(clamp(px[i + 3]) * 255);
    }
  }
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

render();
const out = path.resolve(process.argv[2] || 'public/doom-logo.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, toPNG());
console.log('logo written', out);

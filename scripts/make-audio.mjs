// Synthèse offline 100 % code : berceuse au piano feutré + nappe douce
// et bruitages synchronisés aux frames. Sortie : public/cactus_audio.wav (48 kHz, stéréo, 16 bits).
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = JSON.parse(readFileSync(join(root, 'src/timeline.json'), 'utf8'));
const SR = 48000;
const DUR = T.duration / T.fps;
const N = Math.ceil(DUR * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);
const send = new Float32Array(N); // bus réverbe
const fsec = (frame) => frame / T.fps;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const POP = fsec(T.p4.pop);

let seed = 4242;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

function add(i, v, pan = 0, rev = 0.3) {
  if (i < 0 || i >= N) return;
  const gl = Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = Math.sin(((pan + 1) * Math.PI) / 4);
  L[i] += v * gl;
  R[i] += v * gr;
  send[i] += v * rev;
}
// la musique s'arrête net au moment du POP (sauf ce qui est explicitement après)
const musicGate = (t) => (t < POP ? 1 : 0);

// --- Guitare nylon (Karplus-Strong, attaque adoucie)
function pluck(t, midi, vel = 0.2, pan = 0, len = 2.5, gated = true) {
  const f = mtof(midi);
  const P = Math.round(SR / f);
  const buf = new Float32Array(P);
  let lp = 0;
  for (let k = 0; k < P; k++) {
    lp += (rnd() - lp) * 0.35; // excitation filtrée : son rond, pas métallique
    buf[k] = lp;
  }
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  let idx = 0, prev = 0;
  for (let k = 0; k < n; k++) {
    const i = start + k;
    if (gated && i / SR >= POP) break;
    const cur = buf[idx];
    const nxt = 0.5 * (cur + prev) * 0.9975;
    prev = cur;
    buf[idx] = nxt;
    idx = (idx + 1) % P;
    const env = Math.min(1, k / 60) * (k > n - 4000 ? (n - k) / 4000 : 1);
    add(i, cur * vel * env, pan, 0.3);
  }
}
// --- Nappe chaude : sinus légèrement désaccordés, attaque lente
function pad(t, notes, len, vel = 0.03) {
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  for (let k = 0; k < n; k++) {
    const i = start + k;
    const tt = k / SR;
    const g = musicGate(i / SR);
    if (!g) break;
    const env = Math.min(1, tt / 1.2) * Math.min(1, (len - tt) / 1.0);
    let s = 0;
    for (const m of notes) {
      const f = mtof(m);
      s += Math.sin(2 * Math.PI * f * 0.998 * tt) + Math.sin(2 * Math.PI * f * 1.002 * tt + 1) + 0.2 * Math.sin(4 * Math.PI * f * tt);
    }
    add(i, (s / notes.length) * vel * env, 0, 0.5);
  }
}
// --- Mélodie feutrée (sinus + 2e harmonique, attaque douce, léger vibrato)
function soft(t, midi, dur, vel = 0.09, pan = 0.1, gated = true) {
  const f = mtof(midi);
  const start = Math.floor(t * SR);
  const n = Math.floor((dur + 0.6) * SR);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const i = start + k;
    if (gated && !musicGate(i / SR)) break;
    const tt = k / SR;
    const vib = 1 + 0.003 * Math.sin(2 * Math.PI * 5 * tt) * Math.min(1, tt / 0.4);
    ph += (2 * Math.PI * f * vib) / SR;
    const env = Math.min(1, tt / 0.05) * Math.exp(-tt / (dur * 0.9 + 0.3)) * (tt > dur ? Math.max(0, 1 - (tt - dur) / 0.6) : 1);
    add(i, (Math.sin(ph) + 0.18 * Math.sin(2 * ph) + 0.05 * Math.sin(3 * ph)) * vel * env, pan, 0.45);
  }
}

// --- Piano feutré : partiels doux, marteau étouffé, légère désaccordage, décroissance longue
function piano(t, midi, vel = 0.1, pan = 0, len = 5, gated = true) {
  const f = mtof(midi);
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  // plus la note est aiguë, plus elle est discrète et courte
  const hi = Math.max(0, (midi - 60) / 24);
  const v = vel * (1 - 0.35 * hi);
  const parts = [
    [1, 1, 3.2], [1.0015, 0.5, 3.0], [2.001, 0.22 * (1 - hi * 0.6), 1.4], [3.003, 0.06, 0.7], [4.006, 0.025, 0.4],
  ];
  let lp = 0;
  for (let k = 0; k < n; k++) {
    const i = start + k;
    if (gated && !musicGate(i / SR)) break;
    const tt = k / SR;
    const att = Math.min(1, tt / 0.012);
    const rel = k > n - 6000 ? (n - k) / 6000 : 1;
    let s = 0;
    for (const [m, a, tau] of parts) s += a * Math.sin(2 * Math.PI * f * m * tt) * Math.exp(-tt / (tau * (1 - hi * 0.4)));
    // feutre : petit bruit sourd au début
    lp += ((k < 400 ? rnd() * Math.exp(-k / 120) : 0) - lp) * 0.08;
    add(i, (s * att * rel + lp * 0.6) * v, pan, 0.55);
  }
}
// --- Nappe très douce (sinus purs, attaque et extinction lentes)
function warmPad(t, notes, len, vel = 0.018) {
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  for (let k = 0; k < n; k++) {
    const i = start + k;
    if (!musicGate(i / SR)) break;
    const tt = k / SR;
    const env = Math.min(1, tt / 2.0) * Math.min(1, (len - tt) / 1.8);
    let s = 0;
    for (const m of notes) {
      const f = mtof(m);
      s += Math.sin(2 * Math.PI * f * 0.999 * tt) + Math.sin(2 * Math.PI * f * 1.001 * tt + 2);
    }
    add(i, (s / notes.length) * vel * env, 0, 0.6);
  }
}

// ---------------- Partition : berceuse lente et libre (≈ 60 BPM), fa majeur, accords ouverts
// chaque accord dure 4 s, joué « roulé » de bas en haut, rien de répétitif ni d'aigu
const chordsP = [
  // [début (s), basse, voix (médium)]
  [0.2, 41, [57, 60, 64]], // Fmaj7
  [4.2, 40, [55, 60, 64]], // C/E
  [8.2, 38, [53, 57, 60, 64]], // Dm9
  [12.2, 46, [53, 57, 62]], // Bbmaj7
  [16.2, 41, [57, 60, 64]], // Fmaj7
  [20.2, 45, [52, 57, 60]], // Am7
  [23.2, 46, [53, 57, 62, 65]], // Bbmaj7 (le câlin)
  [26.0, 48, [55, 60, 65]], // Csus4 … coupé par le pop
];
chordsP.forEach(([t, b, v]) => {
  piano(t, b, 0.13, -0.25, 6);
  piano(t + 0.02, b + 12, 0.05, -0.2, 5);
  v.forEach((m, k) => piano(t + 0.18 + k * 0.16, m, 0.065, -0.1 + k * 0.12, 5));
  warmPad(t, [b + 12, ...v.slice(0, 2)], 4.6, 0.014);
});
// mélodie : quelques notes longues, comme une phrase chantée à mi-voix
const melP = [
  [2.2, 69], [3.4, 67],
  [6.2, 64], [7.4, 65],
  [10.2, 69], [11.0, 72], [12.6, 70],
  [14.6, 69], [15.4, 65],
  [18.2, 64], [19.2, 67], [20.6, 69],
  [22.0, 72], [24.0, 74], [25.2, 72], [26.4, 69],
];
melP.forEach(([t, m]) => piano(t, m, 0.075, 0.2, 4));
// reprise tendre et apaisée à la toute fin (« That's life »)
const E = T.p4.wailEnd / T.fps;
[[E + 0.6, 41, [57, 60, 64]], [E + 2.0, 46, [57, 62, 65]]].forEach(([t, b, v]) => {
  piano(t, b, 0.12, -0.25, 4.5, false);
  v.forEach((m, k) => piano(t + 0.2 + k * 0.18, m, 0.06, -0.1 + k * 0.12, 4, false));
});
piano(E + 1.2, 69, 0.07, 0.2, 3, false);
piano(E + 2.5, 67, 0.06, 0.2, 3, false);
piano(E + 3.4, 65, 0.065, 0.2, 3, false);

// ---------------- Bruitages
// Brise
{
  let b0 = 0, b1 = 0, b2 = 0, lp = 0;
  for (let i = 0; i < N; i++) {
    const w = rnd();
    b0 = 0.99765 * b0 + w * 0.099;
    b1 = 0.963 * b1 + w * 0.2965;
    b2 = 0.57 * b2 + w * 1.0527;
    const pink = (b0 + b1 + b2 + w * 0.1848) * 0.12;
    lp += (pink - lp) * 0.05;
    const t = i / SR;
    const env = 0.5 + 0.5 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1);
    const fade = Math.min(1, t / 1.5, (DUR - t) / 1.0);
    const v = lp * (0.03 + 0.03 * env) * fade;
    L[i] += v;
    R[i] += v * 0.9;
  }
}
function latex(frame, vel = 0.1, len = 0.35, f0 = 600, f1 = 1100) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(len * SR);
  let y1 = 0, y2 = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const f = f0 + (f1 - f0) * Math.sin(p * Math.PI);
    const q = 0.985;
    const w = (2 * Math.PI * f) / SR;
    const y = rnd() * 0.08 + 2 * q * Math.cos(w) * y1 - q * q * y2;
    y2 = y1; y1 = y;
    add(start + k, y * vel * Math.sin(p * Math.PI) ** 2 * 0.6, 0.35, 0.25);
  }
}
function pop(frame, vel = 0.2, pitch = 1) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(0.16 * SR);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const f = (300 + 600 * Math.exp(-tt / 0.012)) * pitch;
    ph += (2 * Math.PI * f) / SR;
    const env = Math.min(1, tt / 0.002) * Math.exp(-tt / 0.035);
    const click = k < 200 ? rnd() * Math.exp(-k / 40) * 0.25 : 0;
    add(start + k, (Math.sin(ph) * env + click) * vel, -0.1, 0.3);
  }
}
function tick(frame, vel = 0.08) {
  // petit "tic" boisé quand il arrache un pétale
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(0.06 * SR);
  let y1 = 0, y2 = 0;
  const w = (2 * Math.PI * 1800) / SR, q = 0.97;
  for (let k = 0; k < n; k++) {
    const x = k < 30 ? rnd() : 0;
    const y = x + 2 * q * Math.cos(w) * y1 - q * q * y2;
    y2 = y1; y1 = y;
    add(start + k, y * vel * 0.15 * Math.exp(-k / 600), 0.2, 0.2);
  }
}
function thud(frame, vel = 0.28) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(0.22 * SR);
  let ph = 0, lp = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const f = 70 + 110 * Math.exp(-tt / 0.03);
    ph += (2 * Math.PI * f) / SR;
    lp += (rnd() - lp) * 0.08;
    const env = Math.min(1, tt / 0.003) * Math.exp(-tt / 0.06);
    add(start + k, (Math.sin(ph) * 0.8 + lp * 0.5) * env * vel, -0.2, 0.15);
  }
}
function whoosh(frame, vel = 0.05, len = 0.2) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(len * SR);
  let hp = 0, prev = 0;
  for (let k = 0; k < n; k++) {
    const w = rnd();
    hp = 0.9 * (hp + w - prev); prev = w;
    add(start + k, hp * Math.sin((k / n) * Math.PI) * vel, -0.2, 0.2);
  }
}
function boing(frame, vel = 0.26, base = 170) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(1.0 * SR);
  let ph = 0, ph2 = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const f = base + Math.sin(2 * Math.PI * 8 * tt) * 70 * Math.exp(-tt / 0.25) + 60 * Math.exp(-tt / 0.05);
    ph += (2 * Math.PI * f) / SR;
    ph2 += (2 * Math.PI * f * 2.01) / SR;
    const env = Math.min(1, tt / 0.006) * Math.exp(-tt / 0.3);
    add(start + k, (Math.sin(ph) + 0.25 * Math.sin(ph2)) * env * vel, 0.1, 0.3);
  }
}
// petit "wouh" descendant (déception)
function wah(t, m0, m1, dur, vel = 0.1) {
  const start = Math.floor(t * SR);
  const n = Math.floor(dur * SR);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const f = mtof(m0 + (m1 - m0) * p) * (1 + 0.01 * Math.sin(k / SR * 2 * Math.PI * 6));
    ph += (2 * Math.PI * f) / SR;
    const env = Math.min(1, k / 1500) * (1 - p) ** 0.6;
    add(start + k, (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * env * vel, 0, 0.3);
  }
}
// grand POP
function bigPop(frame) {
  const start = Math.floor(fsec(frame) * SR);
  const n = Math.floor(0.9 * SR);
  let lp = 0, ph = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const w = rnd();
    lp += (w - lp) * (0.6 * Math.exp(-tt / 0.03) + 0.05);
    ph += (2 * Math.PI * (55 + 90 * Math.exp(-tt / 0.02))) / SR;
    const crack = w * Math.exp(-tt / 0.008);
    const body = lp * Math.exp(-tt / 0.09);
    const thump = Math.sin(ph) * Math.exp(-tt / 0.07);
    add(start + k, (crack * 0.9 + body * 1.1 + thump * 0.7) * 0.32, 0.15, 0.5);
  }
}

// Plan 1
latex(18, 0.07); latex(58, 0.05);
whoosh(T.p1.stepStart, 0.04); thud(T.p1.stepLand, 0.2);
latex(T.p1.freeze, 0.06, 0.25, 1000, 1500);
whoosh(T.p1.recoilStart, 0.05); thud(T.p1.recoilLand, 0.24);
// Effeuillage : tic à l'arrachage, pop doux à la plantation
T.petals.forEach((p, i) => {
  tick(p.pick + 5, 0.1);
  pop(p.plant, 0.18, 0.9 + (i % 4) * 0.05);
});
// « pas du tout » : petit wouh déçu
wah(fsec(T.dismay[0] + 4), 62, 57, 0.7, 0.07);
// « à la folie ! » : glissando de guitare qui monte + coeurs
[60, 64, 67, 72].forEach((m, k) => piano(fsec(T.hearts) + k * 0.09, m, 0.05, -0.3 + k * 0.15, 3));
// Sautillements
T.hops.forEach(([a, b]) => { whoosh(a, 0.045); thud(b, 0.24); });
// Plan 4 : câlin, boing, serrage, POP
latex(T.p4.contact - 2, 0.1, 0.4, 500, 900);
boing(T.p4.boing, 0.28, 165);
boing(T.p4.boing2, 0.11, 190);
latex(T.p4.squeeze, 0.13, 0.55, 700, 1600);
latex(T.p4.squeeze + 8, 0.15, 0.25, 1300, 2000);
bigPop(T.p4.pop);
// lambeaux qui retombent, noeud qui atterrit sur la tête
[6, 9, 11, 14, 17].forEach((d, k) => tick(T.p4.pop + d, 0.06 + 0.02 * (k % 2)));
pop(T.p4.pop + 16, 0.14, 0.7);
// clignements d'yeux : deux minuscules notes

// « oups » : deux notes descendantes, un peu penaudes


// --- Pleurs de dessin animé : « ouiiinnn » (dent de scie filtrée par deux formants de voyelle)
function wailCry(t, dur, f0a, f0b, vel = 0.12) {
  const start = Math.floor(t * SR);
  const n = Math.floor(dur * SR);
  let ph = 0;
  const bp = (fc, q) => ({ fc, q, y1: 0, y2: 0, x1: 0, x2: 0 });
  const F = [bp(820, 6), bp(1250, 7), bp(2600, 9)];
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const tt = k / SR;
    const f0 = (f0a + (f0b - f0a) * p) * (1 + 0.035 * Math.sin(2 * Math.PI * 6.5 * tt));
    ph = (ph + f0 / SR) % 1;
    const x = (2 * ph - 1) * 0.6;
    let y = 0;
    F.forEach((fl, i) => {
      // biquad passe-bande (RBJ)
      const w0 = (2 * Math.PI * fl.fc) / SR, al = Math.sin(w0) / (2 * fl.q);
      const b0 = al, b2 = -al, a0 = 1 + al, a1 = -2 * Math.cos(w0), a2 = 1 - al;
      const out = (b0 * x + b2 * fl.x2 - a1 * fl.y1 - a2 * fl.y2) / a0;
      fl.x2 = fl.x1; fl.x1 = x; fl.y2 = fl.y1; fl.y1 = out;
      y += out * [1, 0.7, 0.25][i];
    });
    const env = Math.min(1, tt / 0.08) * Math.min(1, (dur - tt) / 0.25) * (0.85 + 0.15 * Math.sin(2 * Math.PI * 3 * tt));
    add(start + k, y * env * vel * 4, 0, 0.35);
  }
}
const P = T.p4;
// lèvre qui tremble : petit gémissement
wah(fsec(P.quiver), 74, 76, 0.5, 0.035);
wah(fsec(P.quiver + 8), 75, 73, 0.4, 0.03);
// gros sanglots
wailCry(fsec(P.wail), 1.5, 560, 470, 0.13);
wailCry(fsec(P.wail + 40), 1.2, 600, 500, 0.12);
wailCry(fsec(P.wail + 72), 0.9, 540, 430, 0.1);
// hoquets entre les pleurs
[P.wail + 36, P.wail + 68, P.wailEnd + 2, P.wailEnd + 14].forEach((fr, k) => wah(fsec(fr), 70 - k, 66 - k, 0.12, 0.06));
// éjection des aiguilles : grand « tchouf » puis une pluie de « tic » qui se plantent dans le bois
whoosh(P.eject - 1, 0.18, 0.45);
pop(P.eject, 0.22, 0.6);
for (let k = 0; k < 46; k++) tick(P.eject + 6 + Math.floor((rnd() * 0.5 + 0.5) ** 1.6 * 24), 0.07 + 0.05 * (rnd() * 0.5 + 0.5));
// gouttes de larmes qui tombent
for (let fr = P.wail + 8; fr < P.wailEnd + 6; fr += 3 + Math.floor((rnd() * 0.5 + 0.5) * 3)) {
  soft(fsec(fr), 76 + Math.floor((rnd() * 0.5 + 0.5) * 5), 0.05, 0.008, rnd() * 0.6, false);
}

// ---------------- Réverbe (Freeverb simplifiée)
function reverb(input, combs, aps, damp = 0.35, fb = 0.8) {
  const out = new Float32Array(N);
  for (const d of combs) {
    const buf = new Float32Array(d);
    let idx = 0, filt = 0;
    for (let i = 0; i < N; i++) {
      const y = buf[idx];
      filt = y * (1 - damp) + filt * damp;
      buf[idx] = input[i] + filt * fb;
      idx = (idx + 1) % d;
      out[i] += y * 0.25;
    }
  }
  for (const d of aps) {
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < N; i++) {
      const b = buf[idx];
      const y = -out[i] + b;
      buf[idx] = out[i] + b * 0.5;
      idx = (idx + 1) % d;
      out[i] = y;
    }
  }
  return out;
}
const s = SR / 44100;
const rl = reverb(send, [1116, 1188, 1277, 1356].map((d) => Math.round(d * s)), [556, 441].map((d) => Math.round(d * s)));
const rr = reverb(send, [1139, 1211, 1300, 1379].map((d) => Math.round(d * s)), [579, 464].map((d) => Math.round(d * s)));
for (let i = 0; i < N; i++) { L[i] += rl[i] * 0.3; R[i] += rr[i] * 0.3; }

// ---------------- Normalisation + écriture WAV
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.9 / peak;
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
const sat = (x) => Math.tanh(x * 1.2) / Math.tanh(1.2);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.05, (DUR - t) / 0.5);
  buf.writeInt16LE(Math.round(sat(L[i] * g * fade) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(sat(R[i] * g * fade) * 32767), 46 + i * 4);
}
writeFileSync(join(root, 'public/cactus_audio.wav'), buf);
console.log(`public/cactus_audio.wav — ${DUR}s, pic ${peak.toFixed(3)}`);

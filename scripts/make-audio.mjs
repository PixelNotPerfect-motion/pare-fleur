// Synthèse offline 100 % code : valse boîte à musique + bruitages synchronisés.
// Sortie : public/cactus_audio.wav (48 kHz, stéréo, 16 bits).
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
const send = new Float32Array(N); // bus réverbe (mono)
const f2s = (f) => (f / T.fps) * SR;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

function add(i, v, pan = 0, rev = 0.3) {
  if (i < 0 || i >= N) return;
  const gl = Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = Math.sin(((pan + 1) * Math.PI) / 4);
  L[i] += v * gl;
  R[i] += v * gr;
  send[i] += v * rev;
}

// --- Célesta : partiels sinusoïdaux, attaque cristalline, décroissance exponentielle
function celesta(t, midi, vel = 0.2, pan = 0, len = 2.2) {
  const f = mtof(midi);
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  const parts = [
    [1, 1, 1.1],
    [2, 0.28, 0.55],
    [3, 0.06, 0.3],
    [4.07, 0.1, 0.18],
    [6.9, 0.03, 0.08],
  ];
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const att = Math.min(1, tt / 0.004);
    const rel = k > n - 2400 ? (n - k) / 2400 : 1;
    let s = 0;
    for (const [m, a, tau] of parts) s += a * Math.sin(2 * Math.PI * f * m * tt) * Math.exp(-tt / tau);
    add(start + k, s * vel * att * rel, pan, 0.45);
  }
}

// --- Basse douce (sinus + 2e harmonique légère)
function bass(t, midi, vel = 0.16, len = 1.9) {
  const f = mtof(midi);
  const start = Math.floor(t * SR);
  const n = Math.floor(len * SR);
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const env = Math.min(1, tt / 0.02) * Math.exp(-tt / 1.2) * (k > n - 3000 ? (n - k) / 3000 : 1);
    const s = Math.sin(2 * Math.PI * f * tt) + 0.15 * Math.sin(4 * Math.PI * f * tt);
    add(start + k, s * vel * env, -0.1, 0.2);
  }
}

// ---------------- Partition : valse 3/4, 90 BPM, mesure = 2 s, 12 mesures
const beat = 2 / 3;
const chords = [
  [45, [69, 72, 76]], // Am
  [38, [65, 69, 74]], // Dm
  [43, [67, 71, 74]], // G
  [36, [64, 67, 72]], // C
  [41, [65, 69, 72]], // F
  [38, [65, 69, 74]], // Dm
  [40, [64, 68, 71]], // E
  [40, [62, 68, 71]], // E7
  [45, [69, 72, 76]], // Am
  [41, [65, 69, 72, 77]], // F  (plan 4, chaleureux)
  [43, [67, 71, 74, 79]], // G
  [36, [64, 67, 72, 76]], // C
];
// [mesure, temps, midi, durée(temps)]
const melody = [
  [0, 0, 76, 1], [0, 1, 81, 1], [0, 2, 84, 1],
  [1, 0, 81, 1.5], [1, 1.5, 77, 0.5], [1, 2, 74, 1],
  [2, 0, 83, 1], [2, 1, 86, 1], [2, 2, 79, 1],
  [3, 0, 76, 2], [3, 2, 79, 1],
  [4, 0, 81, 1], [4, 1, 84, 1], [4, 2, 81, 1],
  [5, 0, 77, 1.5], [5, 1.5, 76, 0.5], [5, 2, 74, 1],
  [6, 0, 80, 1], [6, 1, 83, 1], [6, 2, 88, 1],
  [7, 0, 86, 2], [7, 2, 83, 1],
  [8, 0, 84, 1], [8, 1, 83, 0.5], [8, 1.5, 81, 0.5], [8, 2, 76, 1],
  [9, 0, 81, 1], [9, 1, 84, 1], [9, 2, 89, 1],
  [10, 0, 86, 1], [10, 1, 83, 1], [10, 2, 79, 1],
  [11, 0, 88, 3],
];
for (const [b, bt, m] of melody) {
  const t = b * 2 + bt * beat + 0.05;
  const warm = b >= 9;
  celesta(t, m, warm ? 0.2 : 0.17, 0.15, 2.4);
  if (warm) celesta(t + 0.004, m - 12, 0.08, -0.2, 2.4); // doublure à l'octave
}
chords.forEach(([b, notes], i) => {
  const t = i * 2 + 0.05;
  bass(t, b, i >= 9 ? 0.2 : 0.15);
  for (const bt of [1, 2]) {
    notes.slice(0, 3).forEach((n, j) => celesta(t + bt * beat + j * 0.012, n - 12, 0.045, -0.35 + j * 0.2, 1.4));
  }
  // arpèges : discrets aux plans 2-3, plus présents au plan 4
  if (i >= 3) {
    const arp = [...notes, notes[1] + 12];
    const vel = i >= 9 ? 0.07 : 0.035;
    for (let k = 0; k < 6; k++) celesta(t + k * (beat / 2), arp[k % arp.length] + 12, vel, 0.5 - (k % 3) * 0.3, 1.2);
  }
});
// dernier accord étincelant
[72, 76, 79, 84, 88, 91].forEach((n, k) => celesta(22.05 + k * 0.07, n, 0.07, -0.4 + k * 0.16, 1.9));
// petit glissando "frayeur" quand il recule (plan 1)
[88, 84, 81, 77].forEach((n, k) => celesta(T.p1.recoilStart / T.fps + k * 0.06, n, 0.06, -0.3, 0.8));

// ---------------- Bruitages
// Brise : bruit rose filtré, amplitude lentement modulée
{
  let b0 = 0, b1 = 0, b2 = 0, lp = 0;
  for (let i = 0; i < N; i++) {
    const w = rnd();
    b0 = 0.99765 * b0 + w * 0.099;
    b1 = 0.963 * b1 + w * 0.2965;
    b2 = 0.57 * b2 + w * 1.0527;
    const pink = (b0 + b1 + b2 + w * 0.1848) * 0.12;
    lp += (pink - lp) * 0.06;
    const t = i / SR;
    const env = 0.5 + 0.5 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1);
    const fade = Math.min(1, t / 1.5, (DUR - t) / 1.5);
    const v = lp * (0.035 + 0.035 * env) * fade;
    L[i] += v * (0.8 + 0.2 * Math.sin(t * 0.5));
    R[i] += v * (0.8 - 0.2 * Math.sin(t * 0.5));
  }
}
// Frottement de latex : bruit passe-bande résonant avec glissement de fréquence
function latex(frame, vel = 0.12, len = 0.35, f0 = 700, f1 = 1300) {
  const start = Math.floor(f2s(frame));
  const n = Math.floor(len * SR);
  let y1 = 0, y2 = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const f = f0 + (f1 - f0) * Math.sin(p * Math.PI);
    const q = 0.985;
    const w = (2 * Math.PI * f) / SR;
    const y = rnd() * 0.08 + 2 * q * Math.cos(w) * y1 - q * q * y2;
    y2 = y1; y1 = y;
    const env = Math.sin(p * Math.PI) ** 2;
    add(start + k, y * vel * env * 0.6, 0.35, 0.25);
  }
}
// Pop doux : sinus avec chute de hauteur + petit clic
function pop(frame, vel = 0.22, pitch = 1) {
  const start = Math.floor(f2s(frame));
  const n = Math.floor(0.16 * SR);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const f = (320 + 700 * Math.exp(-tt / 0.012)) * pitch;
    ph += (2 * Math.PI * f) / SR;
    const env = Math.min(1, tt / 0.002) * Math.exp(-tt / 0.035);
    const click = k < 200 ? rnd() * Math.exp(-k / 40) * 0.3 : 0;
    add(start + k, (Math.sin(ph) * env + click) * vel, -0.1, 0.35);
  }
}
// Petit pas / atterrissage : bruit sourd
function thud(frame, vel = 0.3) {
  const start = Math.floor(f2s(frame));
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
// Petit "hop" (souffle léger au décollage)
function hopWhoosh(frame, vel = 0.05) {
  const start = Math.floor(f2s(frame));
  const n = Math.floor(0.2 * SR);
  let hp = 0, prev = 0;
  for (let k = 0; k < n; k++) {
    const w = rnd();
    hp = 0.9 * (hp + w - prev); prev = w;
    const p = k / n;
    add(start + k, hp * Math.sin(p * Math.PI) * vel, -0.2, 0.2);
  }
}
// Boing tendre et amorti
function boing(frame, vel = 0.28, base = 170) {
  const start = Math.floor(f2s(frame));
  const n = Math.floor(1.1 * SR);
  let ph = 0, ph2 = 0;
  for (let k = 0; k < n; k++) {
    const tt = k / SR;
    const wob = Math.sin(2 * Math.PI * 8 * tt) * 70 * Math.exp(-tt / 0.25);
    const f = base + wob + 60 * Math.exp(-tt / 0.05);
    ph += (2 * Math.PI * f) / SR;
    ph2 += (2 * Math.PI * f * 2.01) / SR;
    const env = Math.min(1, tt / 0.006) * Math.exp(-tt / 0.32);
    add(start + k, (Math.sin(ph) + 0.25 * Math.sin(ph2)) * env * vel, 0.1, 0.3);
  }
}

// Plan 1 : balancement du ballon, pas, frayeur, recul
latex(18, 0.08); latex(58, 0.06);
thud(T.p1.stepLand, 0.22); hopWhoosh(T.p1.stepStart, 0.04);
latex(T.p1.freeze, 0.07, 0.25, 1200, 1700);
hopWhoosh(T.p1.recoilStart, 0.05); thud(T.p1.recoilLand, 0.25);
latex(124, 0.06);
// Plans 2-3 : cueillette (tic léger) + pop doux à chaque pétale planté
T.petals.forEach((p, i) => {
  celesta(p.pick / T.fps, 96 + (i % 3) * 2, 0.025, -0.2, 0.5);
  pop(p.plant, 0.2, 1 + i * 0.06);
});
// Sautillements
T.hops.forEach(([a, b]) => { hopWhoosh(a, 0.045); thud(b, 0.24); });
// Plan 4 : câlin, boing, bercement
latex(T.p4.contact - 2, 0.12, 0.4, 500, 1000);
boing(T.p4.boing, 0.3, 165);
boing(T.p4.boing2, 0.12, 190);
latex(530, 0.07, 0.5, 450, 800);
latex(556, 0.05, 0.5, 450, 800);

// ---------------- Réverbe (Freeverb simplifiée) sur le bus
function reverb(input, combs, aps, damp = 0.3, fb = 0.82) {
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
for (let i = 0; i < N; i++) { L[i] += rl[i] * 0.35; R[i] += rr[i] * 0.35; }

// ---------------- Normalisation douce + fondu final + écriture WAV
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.89 / peak;
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.05, (DUR - t) / 0.8);
  const tanh = (x) => Math.tanh(x * 1.1) / Math.tanh(1.1);
  buf.writeInt16LE(Math.round(tanh(L[i] * g * fade) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(tanh(R[i] * g * fade) * 32767), 46 + i * 4);
}
writeFileSync(join(root, 'public/cactus_audio.wav'), buf);
console.log(`public/cactus_audio.wav — ${DUR}s, pic avant normalisation ${peak.toFixed(3)}`);

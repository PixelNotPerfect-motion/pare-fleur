import React, { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import T from './timeline.json';

// ------------------------------------------------------------ utilitaires
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const seg = (f: number, a: number, b: number) => ease((f - a) / (b - a));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
let s0 = 7;
const rand = () => ((s0 = (s0 * 16807) % 2147483647) - 1) / 2147483646;

// ------------------------------------------------------------ anatomie du cactus (repère local, origine = base du pot)
const Y0 = 0.44;
const Y1 = 1.48;
const RIBS = 8;
const profileR = (u: number) => {
  u = clamp(u);
  if (u < 0.6) return 0.27 * (0.9 + 0.1 * Math.sin((u / 0.6) * Math.PI * 0.5));
  return 0.27 * Math.sqrt(Math.max(0, 1 - ((u - 0.6) / 0.4) ** 2));
};
const ribAmp = (u: number) => 0.075 * (1 - ease((u - 0.72) / 0.28));
const surf = (th: number, y: number) => {
  const u = (y - Y0) / (Y1 - Y0);
  const r = profileR(u) * (1 + ribAmp(u) * Math.cos(RIBS * th));
  return V(r * Math.sin(th), y, r * Math.cos(th));
};
const surfNormal = (th: number, y: number) => {
  const e = 0.002;
  const dth = surf(th + e, y).sub(surf(th - e, y));
  const dy = surf(th, y + e).sub(surf(th, y - e));
  return dth.cross(dy).normalize();
};
// épines principales (celles qui reçoivent un pétale) : [theta, y]
const MAIN: [number, number][] = [
  [-Math.PI / 4, 0.98],
  [Math.PI / 4, 0.98],
  [0, 0.72],
  [-Math.PI / 2, 0.74],
  [Math.PI / 2, 0.74],
  [-Math.PI / 4, 0.6],
  [Math.PI / 4, 0.6],
  [-Math.PI / 2, 1.26],
  [Math.PI / 2, 1.27],
];
const MAIN_LEN = 0.13;
const mainSpines = MAIN.map(([th, y]) => {
  const base = surf(th, y);
  const n = surfNormal(th, y);
  return { base, n, tip: base.clone().addScaledVector(n, MAIN_LEN) };
});
// fleur : 9 pétales (« il m'aime, un peu, beaucoup… »), slot -> angle
const FLOWER_C = V(0, Y1 - 0.005, 0);
const SLOT_ANG = Array.from({ length: 9 }, (_, i) => ((10 + 40 * i) * Math.PI) / 180);
// ordre de cueillette : slot de la fleur, épine cible, bras utilisé
const EVENTS = T.petals;
const P4 = T.p4;
const SHOULDER_Y = 1.08;
const shoulder = (side: number) => surf((side * Math.PI) / 2, SHOULDER_Y).multiplyScalar(0.93).setY(SHOULDER_Y);
const ARM_LEN = 0.4;

const basisQuat = (y: THREE.Vector3, zHint: THREE.Vector3) => {
  const Y = y.clone().normalize();
  let Z = zHint.clone().addScaledVector(Y, -zHint.dot(Y));
  if (Z.lengthSq() < 1e-6) Z = V(0, 0, 1).addScaledVector(Y, -Y.z);
  Z.normalize();
  const X = Y.clone().cross(Z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
};

// ------------------------------------------------------------ chorégraphie
type Hop = { a: number; b: number; dx: number; h: number };
const HOPS: Hop[] = [
  { a: T.p1.stepStart, b: T.p1.stepLand, dx: 0.2, h: 0.07 },
  { a: T.p1.recoilStart, b: T.p1.recoilLand, dx: -0.3, h: 0.1 },
  ...T.hops.map(([a, b]) => ({ a, b, dx: 0.38, h: 0.17 })),
];
function cactusState(f: number) {
  let x = -0.95;
  let y = 0;
  let sq = 0; // squash (+) / stretch (-) => scale y = 1 - sq
  for (const h of HOPS) {
    const p = (f - h.a) / (h.b - h.a);
    x += h.dx * ease(p);
    if (f >= h.a - 5 && f < h.a) sq += 0.12 * Math.sin(((f - (h.a - 5)) / 5) * Math.PI * 0.5);
    if (p >= 0 && p < 1) {
      y += 4 * h.h * p * (1 - p);
      sq += -0.13 * Math.sin(p * Math.PI) + 0.12 * Math.max(0, 1 - p * 4);
    }
    if (f >= h.b) {
      const t = f - h.b;
      sq += 0.17 * Math.exp(-t / 3.2) * Math.cos(t * 0.95);
    }
  }
  // orientation (vers le ballon), penchés, tremblements
  let rotY = lerp(0.35, 0.08, seg(f, T.p1.recoilStart, T.p1.recoilLand + 6));
  if (f >= 144) rotY = 0;
  if (f >= 384) rotY = lerp(0.15, 0.62, seg(f, 450, 525)) + 0.12 * Math.sin(seg(f, 396, 430) * Math.PI);
  if (f >= 552) rotY = lerp(0.62, 0.8, seg(f, 576, 592)) - 0.64 * seg(f, P4.quiver, P4.wail + 2);
  let rotZ = 0;
  if (f >= T.p1.freeze && f < T.p1.trembleEnd + 4) rotZ += 0.022 * Math.sin(f * 2.7) * (1 - seg(f, T.p1.trembleEnd - 4, T.p1.trembleEnd + 4));
  if (f < 144) rotZ += -0.05 * seg(f, 20, 45) * (1 - seg(f, T.p1.freeze, T.p1.freeze + 3)) + 0.04 * seg(f, T.p1.recoilStart, T.p1.recoilLand) * (1 - seg(f, 125, 143));
  // hésitation au plan 3 avant de sauter
  if (f >= 438 && f < 460) rotZ += 0.015 * Math.sin(f * 2.2) * Math.sin(((f - 438) / 22) * Math.PI);
  // « pas du tout » : consternation, petit tremblement
  if (f >= T.dismay[0] && f < T.dismay[1]) rotZ += 0.02 * Math.sin(f * 3.1) * Math.sin(((f - T.dismay[0]) / (T.dismay[1] - T.dismay[0])) * Math.PI);
  // plan 4 : se penche dans le câlin, berce, serre trop fort… POP
  let rock = 0;
  if (f >= 552 && f < P4.pop) {
    rotZ += -0.07 * seg(f, 586, 596) - 0.035 * seg(f, P4.squeeze, P4.pop - 1);
    rock = -0.055 * Math.sin(((f - 598) / 64) * Math.PI * 2) * seg(f, 598, 615) * (1 - seg(f, P4.squeeze - 4, P4.squeeze + 2));
    rotZ += rock;
    sq += 0.05 * Math.exp(-Math.max(0, f - P4.contact) / 4) * (f >= P4.contact ? 1 : 0);
    sq += 0.06 * seg(f, P4.squeeze, P4.pop - 1) + 0.01 * Math.sin(f * 2.9) * seg(f, P4.squeeze, P4.pop);
  }
  if (f >= P4.pop) {
    const t = f - P4.pop;
    rotZ = -0.14 * Math.exp(-t / 5) * Math.cos(t * 0.55);
    const p = t / 12;
    if (p < 1) {
      y += 0.13 * 4 * p * (1 - p);
      sq += -0.14 * Math.sin(p * Math.PI);
    } else sq += 0.15 * Math.exp(-(t - 12) / 3) * Math.cos((t - 12) * 0.95);
    // lèvre qui tremble
    if (f >= P4.quiver && f < P4.wail) rotZ += 0.012 * Math.sin(f * 3.3);
    // gros sanglots : tout le corps se secoue
    const wailK = seg(f, P4.wail, P4.wail + 4) * (1 - seg(f, P4.wailEnd - 6, P4.wailEnd + 6));
    rotZ += 0.05 * Math.sin((f - P4.wail) * 0.33) * wailK;
    sq += 0.04 * Math.abs(Math.sin((f - P4.wail) * 0.5)) * wailK;
    // il se ramasse… et TOUTES les aiguilles jaillissent
    if (f < P4.eject) sq += (0.17 * seg(f, P4.eject - 10, P4.eject - 1) + 0.015 * Math.sin(f * 4.1)) * (f >= P4.eject - 10 ? 1 : 0);
    else sq += -0.24 * Math.exp(-(f - P4.eject) / 3.5) * Math.cos((f - P4.eject) * 0.9);
    // reniflements à la fin
    if (f >= P4.wailEnd) sq += 0.03 * Math.max(0, Math.sin((f - P4.wailEnd) * 0.4)) * Math.exp(-(f - P4.wailEnd) / 20);
  }
  // respiration
  sq += 0.012 * Math.sin(f * 0.21);
  return { x, y, sq, rotY, rotZ, rock };
}

// matrice monde du corps du cactus (avec squash) à une frame donnée
function cactusMatrix(f: number) {
  const c = cactusState(f);
  return new THREE.Matrix4()
    .makeTranslation(c.x, c.y, 0)
    .multiply(new THREE.Matrix4().makeRotationY(c.rotY))
    .multiply(new THREE.Matrix4().makeRotationZ(c.rotZ))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0.46, 0))
    .multiply(new THREE.Matrix4().makeScale(1 + c.sq * 0.5, 1 - c.sq, 1 + c.sq * 0.5))
    .multiply(new THREE.Matrix4().makeTranslation(0, -0.46, 0));
}
const hash = (j: number, k: number) => {
  const x = Math.sin(j * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const SILL = { x0: -4.5, x1: 4.5, z0: -0.7, z1: 0.8 };
// vol balistique d'une aiguille éjectée : elle se plante dans le rebord si elle y retombe
function spineFlight(local: THREE.Matrix4, j: number, f: number) {
  const M = cactusMatrix(T.p4.eject).multiply(local);
  const p0 = V(), q0 = new THREE.Quaternion(), sc = V();
  M.decompose(p0, q0, sc);
  const len = 0.06 * sc.y;
  const d = UP.clone().applyQuaternion(q0);
  const v = d.multiplyScalar(0.85).add(V(hash(j, 1) - 0.5, 0.45 + hash(j, 2) * 0.5, hash(j, 3) - 0.5).multiplyScalar(0.7)).normalize().multiplyScalar(1.8 + 1.8 * hash(j, 4));
  const g = 6.5;
  const t = Math.max(0, (f - T.p4.eject) / 24);
  const tHit = (v.y + Math.sqrt(v.y * v.y + 2 * g * Math.max(0.001, p0.y))) / g;
  const hit = p0.clone().addScaledVector(V(v.x, 0, v.z), tHit).setY(0);
  const onSill = hit.x > SILL.x0 && hit.x < SILL.x1 && hit.z > SILL.z0 && hit.z < SILL.z1;
  const at = (tt: number) => p0.clone().addScaledVector(v, tt).add(V(0, -0.5 * g * tt * tt, 0));
  const dirAt = (tt: number) => v.clone().add(V(0, -g * tt, 0)).normalize();
  if (onSill && t >= tHit) {
    const dh = dirAt(tHit);
    return { pos: hit.addScaledVector(dh, -len * 0.2), quat: new THREE.Quaternion().setFromUnitVectors(UP, dh), len, landed: true, visible: true, scale: sc };
  }
  const pos = at(t);
  return { pos, quat: new THREE.Quaternion().setFromUnitVectors(UP, dirAt(t)), len, landed: false, visible: pos.y > -2.5, scale: sc };
}

function balloonState(f: number, c: ReturnType<typeof cactusState>) {
  const sway = V(
    0.9 + 0.07 * Math.sin((2 * Math.PI * f) / 70) + 0.025 * Math.sin((2 * Math.PI * f) / 31),
    1.62 + 0.03 * Math.sin((2 * Math.PI * f) / 53),
    -0.1 + 0.03 * Math.sin((2 * Math.PI * f) / 90)
  );
  // hors champ pendant les gros plans (évite un bout de ballon coupé au bord du cadre)
  sway.x += f >= 144 ? 0.4 * (1 - seg(f, 400, 450)) : 0;
  let pos = sway.clone();
  let tilt = -0.7 * (sway.x - 0.9);
  let comp = 0;
  if (f >= 552) {
    const rest = V(c.x + 0.76 - c.rock * 1.0, 1.24, -0.02);
    const k = seg(f, 556, P4.contact);
    pos.lerp(rest, k);
    tilt = lerp(tilt, 0.1 - c.rock * 1.2, k);
    if (f >= P4.contact) {
      const t = f - P4.contact;
      comp = 0.16 * Math.exp(-t / 6) * Math.cos(t * 0.62);
      pos.x += 0.07 * Math.exp(-t / 7) * Math.sin(t * 0.45);
    }
    if (f >= P4.boing2) {
      const t = f - P4.boing2;
      comp += 0.06 * Math.exp(-t / 5) * Math.cos(t * 0.7);
    }
    comp += 0.03 * seg(f, P4.contact, P4.contact + 8) + Math.max(0, c.rock) * 0.5;
    // il serre trop fort : le latex se tend et frémit
    const sqz = seg(f, P4.squeeze, P4.pop - 1);
    comp += 0.17 * sqz + 0.018 * Math.sin(f * 3.3) * sqz;
    pos.x -= 0.03 * sqz;
  }
  return { pos, tilt, comp, popped: f >= P4.pop };
}

function petalPose(slot: number, f: number) {
  const ev = EVENTS.find((e) => e.slot === slot)!;
  const sp = mainSpines[ev.spine];
  const a = SLOT_ANG[slot];
  const axis = V(Math.cos(a) * Math.cos(0.5), Math.sin(0.5), Math.sin(a) * Math.cos(0.5));
  const fPos = FLOWER_C.clone().addScaledVector(V(Math.cos(a), 0, Math.sin(a)), 0.035);
  const fQuat = basisQuat(axis, UP);
  const fScale = V(0.05, 0.112, 0.018);
  const cScale = V(0.05, 0.04, 0.05);
  const cPos = sp.tip.clone().addScaledVector(sp.n, -0.036 - 0.008);
  const cQuat = basisQuat(sp.n, V(0, 0, 1));
  const detach = ev.pick + 5;
  const showA = ev.pick + 11;
  const showB = ev.pick + 17;
  const showPos = V(ev.arm * 0.11, 1.38, 0.44);
  const showQuat = basisQuat(UP, V(0, 0.2, 1)).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -ev.arm * 0.25));
  const sScale = fScale.clone().multiplyScalar(1.2);
  if (f < detach) {
    // frisson quand la main l'attrape
    const w = f > ev.pick ? 0.12 * Math.sin(f * 3) : 0.02 * Math.sin(f * 0.3 + slot);
    const q = fQuat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), w));
    return { pos: fPos, quat: q, scale: fScale, held: f >= ev.pick - 2 };
  }
  const bez = (a: THREE.Vector3, k: THREE.Vector3, b: THREE.Vector3, u: number) =>
    a.clone().multiplyScalar((1 - u) ** 2).addScaledVector(k, 2 * u * (1 - u)).addScaledVector(b, u * u);
  if (f < showA) {
    // arrachée de la fleur (petit étirement) puis montrée devant les yeux
    const u = ease((f - detach) / (showA - detach));
    const ctrl = fPos.clone().lerp(showPos, 0.5).add(V(0, 0.14, 0));
    return { pos: bez(fPos, ctrl, showPos, u), quat: fQuat.clone().slerp(showQuat, u), scale: fScale.clone().lerp(sScale, u), held: true };
  }
  if (f < showB) {
    const w = Math.sin((f - showA) * 1.2) * 0.22;
    return { pos: showPos.clone().add(V(0, 0.01 * Math.sin((f - showA) * 0.8), 0)), quat: showQuat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), w)), scale: sScale, held: true };
  }
  if (f < ev.plant) {
    const u = ease((f - showB) / (ev.plant - showB));
    const ctrl = showPos.clone().lerp(cPos, 0.5).add(sp.n.clone().multiplyScalar(0.16)).add(V(0, 0.04, 0.1));
    const quat = showQuat.clone().slerp(cQuat, u);
    const sc = sScale.clone().lerp(cScale, ease(u * 1.2));
    return { pos: bez(showPos, ctrl, cPos, u), quat, scale: sc, held: true };
  }
  const t = f - ev.plant;
  const pulse = 1 + 0.45 * Math.exp(-t / 2.2) * Math.cos(t * 1.1);
  return { pos: cPos, quat: cQuat, scale: cScale.clone().multiply(V(pulse, 2 - pulse, pulse)), held: false };
}

// ------------------------------------------------------------ textures procédurales
function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const BG_W = 26;
const BG_H = 18;
const BG_CY = 2.6;
function makeBackground() {
  const W = 2048;
  const H = Math.round((W * BG_H) / BG_W);
  const k = W / BG_W;
  const X = (x: number) => (x + BG_W / 2) * k;
  const Y = (y: number) => (BG_CY + BG_H / 2 - y) * k;
  return canvasTex(W, H, (c) => {
    // mur pastel
    c.fillStyle = '#d89a8c';
    c.fillRect(0, 0, W, H);
    const wall = c.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, '#b97a73');
    wall.addColorStop(0.5, '#e2a996');
    wall.addColorStop(1, '#c98a7f');
    c.fillStyle = wall;
    c.fillRect(0, 0, W, H);
    c.filter = 'blur(18px)';
    // ouverture de la fenêtre : ciel d'heure dorée
    const wx0 = X(-6.5), wx1 = X(6.5), wy0 = Y(4.6), wy1 = Y(-4);
    const sky = c.createLinearGradient(0, wy0, 0, wy1);
    sky.addColorStop(0, '#9fb3d8');
    sky.addColorStop(0.28, '#f1c7a6');
    sky.addColorStop(0.5, '#ffd18a');
    sky.addColorStop(1, '#f6b36b');
    c.fillStyle = sky;
    c.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    // soleil bas derrière à gauche
    const sun = c.createRadialGradient(X(-2.1), Y(1.7), 0, X(-2.1), Y(1.7), 3.2 * k);
    sun.addColorStop(0, 'rgba(255,248,220,1)');
    sun.addColorStop(0.15, 'rgba(255,226,160,0.95)');
    sun.addColorStop(0.5, 'rgba(255,190,110,0.35)');
    sun.addColorStop(1, 'rgba(255,170,90,0)');
    c.fillStyle = sun;
    c.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    // feuillages lointains
    for (let i = 0; i < 70; i++) {
      const x = -6.4 + rand() * 12.8;
      const y = -1.2 + rand() * 2.6;
      const r = (0.3 + rand() * 0.6) * k;
      c.fillStyle = `rgba(${110 + rand() * 40},${120 + rand() * 30},${70 + rand() * 30},${0.35 + rand() * 0.3})`;
      c.beginPath();
      c.arc(X(x), Y(y), r, 0, Math.PI * 2);
      c.fill();
    }
    // bokeh lumineux
    c.filter = 'blur(3px)';
    for (let i = 0; i < 120; i++) {
      const x = -6.3 + rand() * 12.6;
      const y = 0.2 + rand() * 3.6;
      const r = (0.08 + rand() * 0.22) * k;
      const a = 0.12 + rand() * 0.3;
      const g = c.createRadialGradient(X(x), Y(y), r * 0.2, X(x), Y(y), r);
      g.addColorStop(0, `rgba(255,240,200,${a})`);
      g.addColorStop(0.85, `rgba(255,225,170,${a * 0.9})`);
      g.addColorStop(1, 'rgba(255,220,160,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(X(x), Y(y), r, 0, Math.PI * 2);
      c.fill();
    }
    // huisseries menthe (symétrie à la Wes Anderson)
    c.filter = 'blur(14px)';
    c.fillStyle = '#8fc3b0';
    const bar = 0.22 * k;
    c.fillRect(wx0 - bar, wy0 - bar, wx1 - wx0 + 2 * bar, bar * 1.2);
    c.fillRect(wx0 - bar, wy0 - bar, bar * 1.3, wy1 - wy0 + bar);
    c.fillRect(wx1 - bar * 0.3, wy0 - bar, bar * 1.3, wy1 - wy0 + bar);
    c.fillRect(X(0) - bar * 0.45, wy0, bar * 0.9, wy1 - wy0);
    c.fillRect(wx0, Y(3.0) - bar * 0.4, wx1 - wx0, bar * 0.8);
    c.filter = 'none';
  });
}
function noiseTex(size: number, base: [number, number, number], vari: number, speck = 0) {
  return canvasTex(size, size, (c) => {
    const img = c.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const n = (rand() - 0.5) * vari;
      const s = speck && rand() < speck ? -40 : 0;
      img.data[i * 4] = clamp(base[0] + n + s, 0, 255);
      img.data[i * 4 + 1] = clamp(base[1] + n * 0.8 + s, 0, 255);
      img.data[i * 4 + 2] = clamp(base[2] + n * 0.6 + s, 0, 255);
      img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.filter = 'blur(0.6px)';
    c.drawImage(c.canvas, 0, 0);
  });
}
function dotTex() {
  return canvasTex(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
}

// ------------------------------------------------------------ géométries
function bodyGeometry() {
  const pts: THREE.Vector2[] = [];
  const N = 80;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    pts.push(new THREE.Vector2(Math.max(profileR(u), i === N ? 0 : 0.002), Y0 + u * (Y1 - Y0)));
  }
  const g = new THREE.LatheGeometry(pts, 128, Math.PI, Math.PI * 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const th = Math.atan2(x, z);
    const u = (y - Y0) / (Y1 - Y0);
    const k = 1 + ribAmp(u) * Math.cos(RIBS * th);
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}
function armGeometry() {
  const g = new THREE.CapsuleGeometry(0.062, ARM_LEN - 0.124, 10, 24);
  g.translate(0, ARM_LEN / 2, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const th = Math.atan2(x, z);
    const k = (1 - 0.22 * clamp(y / ARM_LEN)) * (1 + 0.06 * Math.cos(6 * th));
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}
function potGeometry() {
  const pr: [number, number][] = [
    [0.0, 0.0], [0.2, 0.0], [0.225, 0.012], [0.235, 0.03], [0.29, 0.385], [0.338, 0.39], [0.35, 0.405],
    [0.352, 0.5], [0.343, 0.515], [0.322, 0.515], [0.31, 0.5], [0.305, 0.46], [0.0, 0.46],
  ];
  return new THREE.LatheGeometry(pr.map(([x, y]) => new THREE.Vector2(x, y)), 96);
}
function balloonGeometry() {
  const g = new THREE.SphereGeometry(0.38, 96, 64);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const t = -y / 0.38;
      y *= 1.18;
      const taper = 1 - 0.32 * t * t * t;
      x *= taper;
      z *= taper;
    } else y *= 1.04;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
function heartGeometry() {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.9);
  sh.bezierCurveTo(-0.15, -0.6, -1, -0.2, -1, 0.35);
  sh.bezierCurveTo(-1, 0.85, -0.45, 1.05, 0, 0.6);
  sh.bezierCurveTo(0.45, 1.05, 1, 0.85, 1, 0.35);
  sh.bezierCurveTo(1, -0.2, 0.15, -0.6, 0, -0.9);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.15, bevelSegments: 4, curveSegments: 16 });
  g.center();
  return g;
}
function petalGeometry() {
  const g = new THREE.SphereGeometry(1, 32, 20);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col: number[] = [];
  const base = new THREE.Color('#ffd23f');
  const tip = new THREE.Color('#ff7fae');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // forme de goutte + creux (cuillère)
    const w = 0.55 + 0.45 * Math.sin(((y + 1) / 2) * Math.PI * 0.85 + 0.25);
    p.setXYZ(i, x * w, y, z + 0.9 * x * x * w * w - 0.25 * (1 - y * y));
    const c = base.clone().lerp(tip, ease((y + 0.6) / 1.2));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------ composant scène
export const Scene: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { camera, gl, scene } = useThree();

  const assets = useMemo(() => {
    s0 = 7;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const terracottaMap = noiseTex(256, [196, 108, 70], 38, 0.03);
    terracottaMap.repeat.set(3, 1);
    const terracottaBump = noiseTex(256, [128, 128, 128], 120, 0.05);
    terracottaBump.colorSpace = THREE.NoColorSpace;
    terracottaBump.repeat.set(3, 1);
    const soilMap = noiseTex(128, [70, 46, 34], 60, 0.15);
    const woodMap = noiseTex(256, [226, 192, 172], 16);
    const mats = {
      pot: new THREE.MeshStandardMaterial({ map: terracottaMap, bumpMap: terracottaBump, bumpScale: 1.6, roughness: 0.96, metalness: 0 }),
      soil: new THREE.MeshStandardMaterial({ map: soilMap, bumpMap: soilMap, bumpScale: 3, roughness: 1 }),
      cactus: new THREE.MeshPhysicalMaterial({ color: '#5f9e4c', roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color('#d8ffb0'), sheenRoughness: 0.6, clearcoat: 0.08 }),
      spine: new THREE.MeshStandardMaterial({ color: '#fbf3dc', roughness: 0.4 }),
      eyeW: new THREE.MeshPhysicalMaterial({ color: '#fbfbf6', roughness: 0.2, clearcoat: 1 }),
      pupil: new THREE.MeshPhysicalMaterial({ color: '#1b1412', roughness: 0.15, clearcoat: 1 }),
      glint: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      lid: new THREE.MeshStandardMaterial({ color: '#2d3a20', roughness: 0.6 }),
      blush: new THREE.MeshStandardMaterial({ color: '#ff8fa3', roughness: 0.8, transparent: true, opacity: 0.55, depthWrite: false }),
      petal: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.75, sheen: 1, sheenColor: new THREE.Color('#ffe0ee'), sheenRoughness: 0.35, side: THREE.DoubleSide }),
      center: new THREE.MeshStandardMaterial({ color: '#f2b51d', roughness: 0.85 }),
      latex: new THREE.MeshPhysicalMaterial({ color: '#d4111f', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.3, sheenColor: new THREE.Color('#ff6070'), envMapIntensity: 1.4 }),
      string: new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.8 }),
      brass: new THREE.MeshStandardMaterial({ color: '#c9a04a', roughness: 0.35, metalness: 0.9 }),
      sill: new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.7 }),
      wall: new THREE.MeshStandardMaterial({ color: '#e7b1a3', roughness: 0.95 }),
      bg: new THREE.MeshBasicMaterial({ map: makeBackground(), toneMapped: false }),
      heart: new THREE.MeshPhysicalMaterial({ color: '#ff5f8f', emissive: '#ff2f6a', emissiveIntensity: 0.35, roughness: 0.35, clearcoat: 1, transparent: true }),
      flash: new THREE.MeshBasicMaterial({ color: '#fff3e0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      tear: new THREE.MeshPhysicalMaterial({ color: '#9fdcff', emissive: '#3c9cff', emissiveIntensity: 0.25, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.85 }),
      puddle: new THREE.MeshPhysicalMaterial({ color: '#a8e0ff', emissive: '#4aa8ff', emissiveIntensity: 0.15, roughness: 0.02, clearcoat: 1, transparent: true, opacity: 0.6, depthWrite: false }),
      shred: new THREE.MeshPhysicalMaterial({ color: '#d4111f', roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }),
      dust: new THREE.PointsMaterial({ map: dotTex(), color: '#ffe2a8', size: 0.022, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }),
    };
    // épines secondaires (instanciées)
    const minor: THREE.Matrix4[] = [];
    const tmpQ = new THREE.Quaternion();
    for (let k = 0; k < RIBS; k++) {
      const th = (k * 2 * Math.PI) / RIBS - (k > RIBS / 2 ? 2 * Math.PI : 0);
      for (let y = 0.55; y < 1.4; y += 0.085) {
        if (k === 0 && y > 0.93) continue; // visage dégagé
        if (Math.abs(Math.abs(th) - Math.PI / 2) < 0.01 && Math.abs(y - SHOULDER_Y) < 0.09) continue; // bras
        if (MAIN.some(([mt, my]) => Math.abs(mt - th) < 0.01 && Math.abs(my - y) < 0.07)) continue;
        const base = surf(th, y);
        const n = surfNormal(th, y);
        for (let j = 0; j < 3; j++) {
          const dir = n.clone().add(V((rand() - 0.5) * 0.9, (rand() - 0.3) * 0.9, (rand() - 0.5) * 0.9)).normalize();
          const len = 0.045 + rand() * 0.03;
          tmpQ.setFromUnitVectors(UP, dir);
          minor.push(new THREE.Matrix4().compose(base.clone().addScaledVector(dir, len * 0.5), tmpQ.clone(), V(1, len / 0.06, 1)));
        }
      }
    }
    const dust = Array.from({ length: 320 }, () => [rand() * 7 - 3.5, rand() * 3.4 - 0.1, rand() * 3 - 1.6, rand() * 6.28, 0.3 + rand()]);
    return {
      env,
      mats,
      geo: {
        body: bodyGeometry(),
        arm: armGeometry(),
        pot: potGeometry(),
        balloon: balloonGeometry(),
        petal: petalGeometry(),
        mainSpine: new THREE.ConeGeometry(0.011, MAIN_LEN, 10),
        minorSpine: new THREE.ConeGeometry(0.0045, 0.06, 6),
        sphere: new THREE.SphereGeometry(1, 32, 20),
        heart: heartGeometry(),
        shred: new THREE.CircleGeometry(1, 6),
        stroke: new THREE.CapsuleGeometry(0.0075, 0.04, 4, 8),
        cap: new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      },
      shreds: Array.from({ length: 18 }, () => {
        const d = V(rand() - 0.5, rand() - 0.25, rand() - 0.5).normalize();
        return { d, sp: 1.2 + rand() * 1.8, sx: 0.035 + rand() * 0.04, sy: 0.02 + rand() * 0.03, spin: V(rand() * 12 - 6, rand() * 12 - 6, rand() * 12 - 6) };
      }),
      hearts: Array.from({ length: 7 }, (_, i) => ({ x: (i - 3) * 0.09 + (rand() - 0.5) * 0.05, z: (rand() - 0.5) * 0.2, d: rand() * 6, s: 0.8 + rand() * 0.5 })),
      minor,
      dust,
    };
  }, [gl]);

  useLayoutEffect(() => {
    scene.environment = assets.env;
    scene.environmentIntensity = 0.38;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [assets, scene, gl]);

  const minorRef = React.useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = minorRef.current;
    if (!m) return;
    assets.minor.forEach((mat, i) => m.setMatrixAt(i, mat));
    m.instanceMatrix.needsUpdate = true;
  }, [assets]);

  const flyRef = React.useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = flyRef.current;
    if (!m) return;
    const tmp = new THREE.Matrix4();
    assets.minor.forEach((loc, i) => {
      const fl = spineFlight(loc, i + 20, f);
      tmp.compose(fl.pos, fl.quat, fl.visible ? fl.scale.clone().multiply(V(1.7, 1.15, 1.7)) : V(0.0001, 0.0001, 0.0001));
      m.setMatrixAt(i, tmp);
    });
    m.instanceMatrix.needsUpdate = true;
  });

  // ---------------- état de la frame
  const c = cactusState(f);
  const b = balloonState(f, c);

  // ---------------- caméra responsive (cadrage par boîte de sécurité)
  const aspect = width / height;
  const shot = f < 144 ? 0 : f < 384 ? 1 : f < 552 ? 2 : 3;
  let target: THREE.Vector3, boxW: number, boxH: number, dir: THREE.Vector3, vfov: number;
  if (shot === 0) {
    const k = seg(f, 0, 143);
    target = V(lerp(0.0, -0.05, k), 1.1, 0);
    boxW = lerp(3.15, 2.9, k);
    boxH = lerp(2.6, 2.45, k);
    dir = V(0.06, 0.2, 1);
    vfov = 28;
  } else if (shot === 1) {
    const k = seg(f, 144, 383);
    target = V(c.x - 0.1, lerp(0.93, 0.9, k), 0.12);
    boxW = lerp(1.5, 1.4, k);
    boxH = lerp(1.9, 1.85, k);
    dir = V(lerp(-0.12, 0.08, k), 0.14, 1);
    vfov = 24;
  } else if (shot === 2) {
    const k = seg(f, 448, 540);
    target = V(lerp(c.x - 0.05, 0.08, k), lerp(0.93, 1.08, k), 0.05);
    boxW = lerp(1.6, 2.85, k);
    boxH = lerp(1.9, 2.4, k);
    dir = V(lerp(0.22, 0.05, k), 0.15, 1);
    vfov = 26;
  } else {
    const k = seg(f, 552, 650);
    const k2 = seg(f, 684, 706);
    const k3 = seg(f, P4.eject - 6, P4.eject + 6);
    const k4 = seg(f, 790, 840);
    target = V(lerp(0.4, 0.45, k), 1.02, 0).lerp(V(c.x + 0.05, 1.08, 0), k2).lerp(V(c.x + 0.1, 0.72, 0.05), k3).lerp(V(c.x + 0.05, 0.9, 0), k4);
    boxW = lerp(lerp(lerp(lerp(2.4, 2.15, k), 1.4, k2), 3.0, k3), 1.65, k4);
    boxH = lerp(lerp(lerp(lerp(2.2, 2.05, k), 1.5, k2), 2.3, k3), 1.95, k4);
    dir = V(lerp(0.08, 0.3, k), lerp(0.14, 0.2, k), 1).lerp(V(0.1, 0.14, 1), k2).lerp(V(0.06, 0.36, 1), k3).lerp(V(0.05, 0.16, 1), k4);
    vfov = 30;
  }
  const tv = Math.tan(THREE.MathUtils.degToRad(vfov) / 2);
  const dist = Math.max(boxH / 2 / tv, boxW / 2 / (tv * aspect));
  const camPos = target.clone().addScaledVector(dir.normalize(), dist);

  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = vfov;
    cam.aspect = aspect;
    cam.near = 0.05;
    cam.far = 80;
    cam.position.copy(camPos);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
  });

  // ---------------- bras
  const toLocal = (w: THREE.Vector3) => w.clone().sub(V(c.x, c.y, 0)).applyAxisAngle(UP, -c.rotY);
  const armPose = (side: number) => {
    const S = shoulder(side);
    const restDir = V(side * 0.72, 0.66 + 0.04 * Math.sin(f * 0.15 + side), 0.18);
    let tgtDir = restDir.clone();
    let stretch = 1;
    let w = 0;
    // cueillette / plantation
    for (const ev of EVENTS) {
      if (ev.arm !== side) continue;
      if (f < ev.pick - 7 || f > ev.plant + 9) continue;
      const pp = petalPose(ev.slot, f);
      const ax = V(0, 1, 0).applyQuaternion(pp.quat);
      const hand = pp.pos.clone().addScaledVector(ax, pp.scale.y * 0.9);
      const d = hand.sub(S);
      tgtDir = d.clone().normalize();
      stretch = clamp(d.length() / ARM_LEN, 0.65, 1.85);
      w = f < ev.pick ? seg(f, ev.pick - 7, ev.pick) : f <= ev.plant ? 1 : 1 - seg(f, ev.plant + 1, ev.plant + 9);
    }
    // plan 1 : bras tendus vers le ballon puis repliés de peur
    if (f < 144) {
      const reach = seg(f, 38, 60) * (1 - seg(f, T.p1.freeze, T.p1.freeze + 4));
      const fear = seg(f, T.p1.freeze, T.p1.freeze + 4) * (1 - seg(f, 118, 140));
      tgtDir = V(side * 0.55 + 0.45, 0.5, 0.55).normalize().lerp(V(side * 0.25, 0.2, 0.9).normalize(), fear);
      w = Math.max(reach, fear);
      stretch = lerp(1, 1.15, reach);
    }
    // plan 4 : grands bras ouverts puis câlin
    if (f >= 552) {
      const open = seg(f, P4.armsOpen, P4.armsOpen + 16);
      const hug = seg(f, 582, 596);
      const wob = 0.06 * Math.sin(f * 0.9) * open * (1 - hug);
      const openDir = V(side * 0.95, 0.5 + wob, 0.3);
      const bc = f >= P4.pop ? balloonState(P4.pop - 1, cactusState(P4.pop - 1)).pos : b.pos;
      const sqz = seg(f, P4.squeeze, P4.pop - 1) * 0.08;
      const wTarget = bc.clone().add(side < 0 ? V(-0.28 + sqz, -0.4, 0.26 - sqz) : V(-0.25 + sqz, -0.25, -0.3 + sqz));
      const lt = toLocal(wTarget).sub(S);
      const hugDir = lt.clone().normalize();
      tgtDir = openDir.normalize().lerp(hugDir, hug);
      stretch = lerp(1.25, clamp(lt.length() / ARM_LEN, 0.7, 1.9), hug);
      w = open;
      // après l'éclatement : bras figés dans le vide… puis ils retombent, penauds
      const droop = seg(f, 684, 698);
      tgtDir = tgtDir.clone().lerp(V(side * 0.55, -0.35, 0.45).normalize(), droop);
      stretch = lerp(stretch, 1, droop);
      // il pleure à chaudes larmes : bras levés au ciel qui s'agitent
      const flail = seg(f, P4.wail, P4.wail + 6) * (1 - seg(f, P4.wailEnd - 6, P4.wailEnd + 8));
      tgtDir = tgtDir.clone().lerp(V(side * (0.45 + 0.18 * Math.sin(f * 1.3 + side * 2)), 0.9, 0.2 + 0.1 * Math.sin(f * 0.9)).normalize(), flail);
      stretch = lerp(stretch, 1.15, flail);
      w = Math.max(w, flail);
    }
    const dirN = restDir.normalize().lerp(tgtDir, w).normalize();
    const s = lerp(1, stretch, w);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dirN);
    return { S, q, s };
  };
  const arms = [-1, 1].map((side) => ({ side, ...armPose(side) }));

  // ---------------- visage
  const eyeL = surf(-0.33, 1.2);
  const eyeR = surf(0.33, 1.2);
  let lookW: THREE.Vector3 = b.pos.clone();
  if (f >= 144 && f < 440) {
    const ev = EVENTS.find((e) => f >= e.pick - 10 && f < e.plant + 4);
    lookW = ev ? V(c.x, c.y, 0).add(petalPose(ev.slot, Math.max(f, ev.pick)).pos.applyAxisAngle(UP, c.rotY)) : V(c.x, 1.0, 3);
    if (f >= T.dismay[0] && f < T.dismay[1]) lookW = V(c.x, 0.3, 2);
  } else if (f >= 100 && f < 144) lookW = V(c.x - 0.3, 0.6, 2);
  if (f >= P4.pop) lookW = f >= P4.lookCam ? camPos.clone() : f >= P4.lookDown ? V(c.x + 0.15, 0.4, 1.2) : V(c.x + 0.9, 1.25, 0.4);
  const lookL = toLocal(lookW);
  const blinkFrames = [30, 128, 199, 310, 392, 446, 530, ...P4.blink];
  const blink = blinkFrames.some((bf) => f >= bf && f < bf + 3) ? 0.12 : 1;
  const shock = f >= P4.pop && f < P4.lookDown;
  const quiver = f >= P4.lookDown && f < P4.wail;
  const wailing = f >= P4.wail && f < P4.wailEnd;
  const sniff = f >= P4.wailEnd;
  const teary = quiver || sniff;
  const dismay = f >= T.dismay[0] + 3 && f < T.dismay[1];
  const scared = (f >= T.p1.freeze && f < T.p1.recoilLand) || shock ? 1 : 0;
  const happy = f >= P4.boing + 4 && f < P4.pop;
  const eyeScale = shock ? 1.42 : teary ? 1.34 : scared ? 1.25 : f >= 556 && !happy ? 1.12 : 1;
  const mouth = wailing ? 'wail' : scared ? 'o' : dismay || teary ? 'frown' : happy ? 'big' : 'smile';

  const eye = (pos: THREE.Vector3) => {
    const fwd = V(pos.x, 0, pos.z).normalize();
    const look = lookL.clone().sub(pos).normalize();
    const pdir = fwd.clone().multiplyScalar(1.4).add(look).normalize();
    const pr = 0.058 * eyeScale;
    if (wailing) {
      // yeux plissés « > < »
      const side = pos.x < 0 ? 1 : -1;
      const strokes = [1, -1].map((s2) => {
        const vx = -side * 0.04, vy = s2 * 0.026;
        const tip = V(side * 0.02, 0, 0);
        const ctr = tip.clone().add(V(vx / 2, vy / 2, 0));
        return { ctr, rot: Math.atan2(-vx, vy) };
      });
      return (
        <group position={pos.clone().addScaledVector(fwd, 0.012)} quaternion={basisQuat(UP, fwd)}>
          {strokes.map((st, i) => (
            <mesh key={i} geometry={assets.geo.stroke} material={assets.mats.lid} position={st.ctr} rotation={[0, 0, st.rot]} />
          ))}
        </group>
      );
    }
    return (
      <group>
        {teary && (
          <mesh geometry={assets.geo.sphere} material={assets.mats.tear} position={pos.clone().addScaledVector(fwd, pr * 0.32).add(V(0, -pr * 0.55, 0))} scale={[pr * 0.92, pr * 0.42 * (1 + 0.08 * Math.sin(f * 0.9)), pr * 0.62]} />
        )}
        {!happy ? (
          <>
            <mesh geometry={assets.geo.sphere} material={assets.mats.eyeW} position={pos} scale={[pr, pr * blink * 1.12, pr * 0.75]} castShadow />
            {blink > 0.5 && (
              <>
                <mesh geometry={assets.geo.sphere} material={assets.mats.pupil} position={pos.clone().addScaledVector(pdir, pr * 0.62)} scale={pr * (shock ? 0.3 : teary ? 0.7 : scared ? 0.42 : 0.55)} />
                {teary && <mesh geometry={assets.geo.sphere} material={assets.mats.glint} position={pos.clone().addScaledVector(pdir, pr * 0.66).addScaledVector(fwd, pr * 0.55).add(V(-0.012, -0.01, 0))} scale={0.006} />}
                <mesh geometry={assets.geo.sphere} material={assets.mats.glint} position={pos.clone().addScaledVector(pdir, pr * 0.62).addScaledVector(fwd, pr * 0.5).add(V(0.012, 0.014, 0))} scale={0.009} />
              </>
            )}
          </>
        ) : (
          <mesh position={pos.clone().addScaledVector(fwd, 0.01)} quaternion={basisQuat(UP, fwd)}>
            <torusGeometry args={[0.032, 0.0075, 10, 24, Math.PI]} />
            <primitive object={assets.mats.lid} attach="material" />
          </mesh>
        )}
      </group>
    );
  };
  const mouthPos = surf(0, 1.095).add(V(0, 0, 0.004));
  const blushOp = happy || f >= P4.pop + 40 ? 0.95 : f >= 552 ? 0.8 : 0.65;

  // ---------------- ficelle du ballon
  const knotOf = (bs: { pos: THREE.Vector3; tilt: number }) => bs.pos.clone().add(V(0, -0.38 * 1.18 - 0.01, 0).applyAxisAngle(V(0, 0, 1), bs.tilt));
  const popB = balloonState(P4.pop - 1, cactusState(P4.pop - 1));
  let knot = knotOf(b);
  const weight = V(1.12, 0.03, 0.18);
  const slack = f >= 552 ? seg(f, 560, 590) : 0;
  let mid = knot.clone().lerp(weight, 0.5).add(V(0.12 * Math.sin(f * 0.07), -0.25 * slack, 0));
  if (b.popped) {
    // la ficelle retombe mollement sur le rebord
    const t = (f - P4.pop) / 24;
    const k0 = knotOf(popB);
    knot = V(k0.x + 0.1 * Math.min(t, 0.5), Math.max(0.012, k0.y - 0.5 * 9.8 * 0.35 * t * t), k0.z + 0.08 * Math.min(t, 0.5));
    mid = knot.clone().lerp(weight, 0.5);
    mid.y = Math.max(0.01, mid.y * (1 - ease(t * 2)) - 0.02);
  }
  const stringGeo = useMemo(() => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(knot, mid, weight), 48, 0.0035, 6, false), [f]);

  // ---------------- poussières
  const dustGeo = useMemo(() => {
    const arr = new Float32Array(assets.dust.length * 3);
    assets.dust.forEach(([x, y, z, ph, sp], i) => {
      arr[i * 3] = x + 0.08 * Math.sin(f * 0.02 * sp + ph);
      arr[i * 3 + 1] = -0.1 + ((y + 0.1 + f * 0.0018 * sp) % 3.4);
      arr[i * 3 + 2] = z + 0.06 * Math.cos(f * 0.017 * sp + ph);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return g;
  }, [f, assets]);

  const sq = c.sq;
  const bodyScale: [number, number, number] = [1 + sq * 0.5, 1 - sq, 1 + sq * 0.5];
  const comp = b.comp;

  return (
    <>
      {/* lumières : soleil rasant à contre-jour + remplissage chaud */}
      <hemisphereLight args={['#ffe2c4', '#b06a5c', 0.75]} />
      <directionalLight
        position={[-3.2, 2.9, -3.4]}
        intensity={4.4}
        color="#ffb46e"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={6}
        shadow-camera-left={-3}
        shadow-camera-right={3}
        shadow-camera-top={3}
        shadow-camera-bottom={-3}
        shadow-camera-near={0.5}
        shadow-camera-far={14}
      />
      <directionalLight position={[2.5, 2.8, 5]} intensity={0.95} color="#ffe9d2" />
      <pointLight position={[1.6, 1.6, 1.6]} intensity={0.9} distance={6} color="#ffd9c0" />

      {/* décor */}
      <mesh material={assets.mats.bg} position={[0, BG_CY, -3.2]}>
        <planeGeometry args={[BG_W, BG_H]} />
      </mesh>
      <mesh material={assets.mats.sill} position={[0, -0.06, 0.05]} receiveShadow castShadow>
        <boxGeometry args={[9, 0.12, 1.5]} />
      </mesh>
      <mesh material={assets.mats.sill} position={[0, -0.16, 0.86]} receiveShadow>
        <boxGeometry args={[9, 0.1, 0.12]} />
      </mesh>
      <mesh material={assets.mats.wall} position={[0, -4.2, 0.72]} receiveShadow>
        <planeGeometry args={[30, 8]} />
      </mesh>
      <points geometry={dustGeo} material={assets.mats.dust} />

      {/* ------------- cactus */}
      <group position={[c.x, c.y, 0]} rotation={[0, c.rotY, 0]}>
        <group rotation={[0, 0, c.rotZ]}>
          <mesh geometry={assets.geo.pot} material={assets.mats.pot} castShadow receiveShadow />
          <mesh material={assets.mats.soil} position={[0, 0.462, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[0.306, 48]} />
          </mesh>
          <group position={[0, 0.46, 0]} scale={bodyScale}>
            <group position={[0, -0.46, 0]}>
              <mesh geometry={assets.geo.body} material={assets.mats.cactus} castShadow receiveShadow />
              <instancedMesh ref={minorRef} args={[assets.geo.minorSpine, assets.mats.spine, assets.minor.length]} castShadow visible={f < P4.eject} />
              {f < P4.eject && mainSpines.map((s, i) => (
                <mesh key={i} geometry={assets.geo.mainSpine} material={assets.mats.spine} position={s.base.clone().addScaledVector(s.n, MAIN_LEN / 2)} quaternion={new THREE.Quaternion().setFromUnitVectors(UP, s.n)} castShadow />
              ))}
              {/* visage */}
              {eye(eyeL)}
              {eye(eyeR)}
              {mouth === 'o' ? (
                <mesh position={mouthPos}>
                  <torusGeometry args={[shock ? 0.024 : 0.017, 0.007, 10, 24]} />
                  <primitive object={assets.mats.lid} attach="material" />
                </mesh>
              ) : mouth === 'wail' ? (
                <group position={mouthPos.clone().add(V(0, -0.022, 0.006))}>
                  <mesh geometry={assets.geo.sphere} material={assets.mats.lid} scale={[0.05, 0.036 + 0.01 * Math.abs(Math.sin((f - P4.wail) * 0.5)), 0.018]} />
                  <mesh geometry={assets.geo.sphere} position={[0, -0.02, 0.006]} scale={[0.026, 0.012, 0.012]}>
                    <meshStandardMaterial color="#e86a7a" roughness={0.5} />
                  </mesh>
                </group>
              ) : mouth === 'frown' ? (
                <mesh position={mouthPos.clone().add(V(0, -0.012, 0))} rotation={[-0.1, 0, teary ? 0.12 * Math.sin(f * 2.6) : 0]}>
                  <torusGeometry args={[0.022, 0.0065, 10, 24, Math.PI]} />
                  <primitive object={assets.mats.lid} attach="material" />
                </mesh>
              ) : (
                <mesh position={mouthPos.clone().add(V(0, 0.012, 0))} rotation={[0.25, 0, Math.PI + (f >= P4.lookCam ? 0.25 : 0)]}>
                  <torusGeometry args={[mouth === 'big' ? 0.034 : 0.024, 0.0065, 10, 24, Math.PI]} />
                  <primitive object={assets.mats.lid} attach="material" />
                </mesh>
              )}
              {[-1, 1].map((s) => (
                <mesh key={s} geometry={assets.geo.sphere} position={surf(s * 0.62, 1.1).multiplyScalar(1.0)} scale={[0.04, 0.022, 0.012]} quaternion={basisQuat(UP, V(Math.sin(s * 0.62), 0, Math.cos(s * 0.62)))}>
                  <meshStandardMaterial color="#ff6f8e" emissive="#ff4f7a" emissiveIntensity={0.25} roughness={0.8} transparent opacity={blushOp} depthWrite={false} />
                </mesh>
              ))}
              {/* coeur de la fleur */}
              <mesh geometry={assets.geo.sphere} material={assets.mats.center} position={FLOWER_C.clone().add(V(0, 0.012, 0))} scale={[0.055, 0.032, 0.055]} castShadow />
              {/* pétales */}
              {f < P4.eject && SLOT_ANG.map((_, slot) => {
                const p = petalPose(slot, f);
                return (
                  <group key={slot} position={p.pos} quaternion={p.quat}>
                    <mesh geometry={assets.geo.petal} material={assets.mats.petal} scale={p.scale} position={[0, p.scale.y * 0.9, 0]} castShadow />
                  </group>
                );
              })}
              {/* bras */}
              {arms.map((a) => (
                <group key={a.side} position={a.S} quaternion={a.q}>
                  <mesh geometry={assets.geo.arm} material={assets.mats.cactus} scale={[1 / Math.sqrt(a.s), a.s, 1 / Math.sqrt(a.s)]} castShadow />
                </group>
              ))}
            </group>
          </group>
        </group>
      </group>

      {/* ------------- coeurs (« à la folie ! » et câlin) */}
      {[
        { start: T.hearts, n: 7, y: 1.55 },
        { start: 604, n: 4, y: 1.55 },
      ].map((burst, bi) =>
        assets.hearts.slice(0, burst.n).map((h, i) => {
          const t = f - burst.start - h.d;
          if (t < 0 || t > 34) return null;
          const sc = 0.05 * h.s * Math.min(1, t / 5) * (1 - seg(t, 24, 34)) * (1 + 0.12 * Math.sin(t * 0.8));
          return (
            <mesh key={`${bi}-${i}`} geometry={assets.geo.heart} material={assets.mats.heart} position={[c.x + h.x * (bi ? 1.5 : 1) + 0.03 * Math.sin(t * 0.3 + i), burst.y + t * 0.011, h.z + 0.1]} rotation={[0, 0.3 * Math.sin(t * 0.2 + i), 0.15 * Math.sin(t * 0.25 + i)]} scale={sc} castShadow />
          );
        })
      )}

      {/* ------------- POP : éclair, lambeaux de latex, chapeau */}
      {b.popped && f < P4.pop + 4 && (
        <mesh geometry={assets.geo.sphere} material={assets.mats.flash} position={popB.pos} scale={0.25 + 0.08 * (f - P4.pop)} material-opacity={0.55 * (1 - (f - P4.pop) / 4)} />
      )}
      {b.popped &&
        assets.shreds.map((sh, i) => {
          const t = (f - P4.pop) / 24;
          const k = 3.2;
          const h = (1 - Math.exp(-k * t)) / k;
          const p0 = popB.pos.clone().addScaledVector(sh.d, 0.3);
          const pos = p0.addScaledVector(sh.d, sh.sp * h);
          pos.y += sh.d.y * 0 - 0.5 * 2.2 * t * t;
          const landed = pos.y <= 0.008;
          if (landed) pos.y = 0.008;
          const rt = landed ? 0 : t;
          return (
            <mesh key={i} geometry={assets.geo.shred} material={assets.mats.shred} position={pos} rotation={landed ? [-Math.PI / 2, 0, i] : [sh.spin.x * rt, sh.spin.y * rt, sh.spin.z * rt]} scale={[sh.sx, sh.sy, 1]} castShadow />
          );
        })}
      {b.popped &&
        (() => {
          // le noeud du ballon atterrit sur la tête du cactus comme un petit béret
          const u = ease((f - P4.pop) / 16);
          const head = V(c.x - Math.sin(c.rotZ) * 1.5, c.y + 0.46 + (Y1 + 0.03 - 0.46) * (1 - c.sq), 0);
          const from = popB.pos.clone();
          const ctrl = from.clone().lerp(head, 0.5).add(V(0, 0.5, 0.1));
          const pos = from.clone().multiplyScalar((1 - u) ** 2).addScaledVector(ctrl, 2 * u * (1 - u)).addScaledVector(head, u * u);
          const land = f - P4.pop - 16;
          const squish = land >= 0 ? 1 + 0.35 * Math.exp(-land / 3) * Math.cos(land * 1.1) : 1;
          return (
            <group position={pos} rotation={[0.15 * (1 - u), (f - P4.pop) * 0.3 * (1 - u), c.rotZ - 0.25 * u]}>
              <mesh geometry={assets.geo.cap} material={assets.mats.shred} scale={[0.1 * squish, 0.05 / squish, 0.1 * squish]} castShadow />
              <mesh material={assets.mats.latex} position={[0.01, 0.06 / squish, 0]} rotation={[0, 0, -0.3]}>
                <coneGeometry args={[0.022, 0.04, 16]} />
              </mesh>
            </group>
          );
        })()}

      {/* ------------- toutes les aiguilles jaillissent et se plantent dans le rebord */}
      {f >= P4.eject && (
        <>
          <instancedMesh ref={flyRef} args={[assets.geo.minorSpine, assets.mats.spine, assets.minor.length]} castShadow />
          {mainSpines.map((sp, i) => {
            const loc = new THREE.Matrix4().compose(sp.base.clone().addScaledVector(sp.n, MAIN_LEN / 2), new THREE.Quaternion().setFromUnitVectors(UP, sp.n), V(1, MAIN_LEN / 0.06, 1));
            const fl = spineFlight(loc, i, f);
            if (!fl.visible) return null;
            return <mesh key={i} geometry={assets.geo.mainSpine} material={assets.mats.spine} position={fl.pos} quaternion={fl.quat} castShadow />;
          })}
          {/* les petits coussins-pétales s'envolent puis retombent en voletant */}
          {EVENTS.map((ev, i) => {
            const sp = mainSpines[ev.spine];
            const loc = new THREE.Matrix4().compose(sp.base.clone().addScaledVector(sp.n, MAIN_LEN / 2), new THREE.Quaternion().setFromUnitVectors(UP, sp.n), V(1, MAIN_LEN / 0.06, 1));
            const tSep = P4.eject + 3;
            const a = spineFlight(loc, ev.spine, Math.min(f, tSep));
            const tipOff = UP.clone().applyQuaternion(a.quat).multiplyScalar(MAIN_LEN * 0.45);
            const p0 = a.pos.clone().add(tipOff);
            const t = Math.max(0, (f - tSep) / 24);
            const fall = 0.32;
            const yLand = 0.012;
            const tLand = (p0.y - yLand) / fall;
            const tt = Math.min(t, tLand);
            const pos = V(p0.x + 0.12 * Math.sin(tt * 3 + i) + tipOff.x * 3 * (1 - Math.exp(-tt * 2)), Math.max(yLand, p0.y - fall * tt + 0.05 * Math.sin(tt * 5 + i)), p0.z + 0.08 * Math.cos(tt * 2.5 + i) + tipOff.z * 3 * (1 - Math.exp(-tt * 2)));
            const landed = t >= tLand;
            const rot: [number, number, number] = landed ? [0, i, 0] : [Math.sin(tt * 4 + i) * 1.2, tt * 3 + i, Math.cos(tt * 3.3 + i) * 0.9];
            return (
              <group key={i} position={pos} rotation={rot}>
                <mesh geometry={assets.geo.petal} material={assets.mats.petal} scale={[0.05, 0.04, 0.05]} position={[0, 0.03, 0]} castShadow />
              </group>
            );
          })}
        </>
      )}

      {/* ------------- larmes en fontaine + flaques */}
      {f >= P4.wail &&
        (() => {
          const out: React.ReactNode[] = [];
          const g = 5.5;
          const dropPos = (spawn: number, side: number, age: number) => {
            const cs = cactusState(spawn);
            const M = cactusMatrix(spawn);
            const eye = surf(side * 0.33, 1.2).add(V(side * 0.05, -0.035, 0.01)).applyMatrix4(M);
            const sp = 1.25 + 0.3 * Math.sin(spawn * 1.7 + side);
            const v = V(side * 0.95, 0.75 + 0.15 * Math.sin(spawn * 0.9), 0.5).normalize().multiplyScalar(sp).applyAxisAngle(UP, cs.rotY);
            const t = age / 24;
            return eye.addScaledVector(v, t).add(V(0, -0.5 * g * t * t, 0));
          };
          for (const side of [-1, 1]) {
            for (let age = 0; age < 22; age++) {
              const spawn = f - age;
              if (spawn < P4.wail || spawn >= P4.wailEnd - 4) continue;
              const p = dropPos(spawn, side, age);
              if (p.y < 0.01) continue;
              const r = 0.016 + 0.007 * hash(spawn, side + 3);
              out.push(<mesh key={`${side}-${age}`} geometry={assets.geo.sphere} material={assets.mats.tear} position={p} scale={[r, r * 1.35, r]} />);
            }
            // flaque là où retombe le jet
            let land = dropPos(P4.wail + 20, side, 0);
            for (let a = 1; a < 40; a++) {
              const pp = dropPos(P4.wail + 20, side, a);
              if (pp.y < 0.004) { land = pp; break; }
            }
            const pr = 0.17 * seg(f, P4.wail + 10, P4.wailEnd + 10);
            if (pr > 0.005) out.push(<mesh key={`pud${side}`} geometry={assets.geo.sphere} material={assets.mats.puddle} position={[land.x, 0.001, land.z]} scale={[pr, 0.004, pr * 0.8]} />);
          }
          return out;
        })()}

      {/* ------------- ballon */}
      <group position={b.pos} rotation={[0, 0, b.tilt]} visible={!b.popped}>
        <group scale={[1 - comp, 1 + comp * 0.55, 1 + comp * 0.55]}>
          <mesh geometry={assets.geo.balloon} material={assets.mats.latex} castShadow />
          <mesh material={assets.mats.latex} position={[0, -0.38 * 1.18 + 0.005, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.035, 0.05, 16]} />
          </mesh>
        </group>
      </group>
      <mesh geometry={stringGeo} material={assets.mats.string} castShadow />
      <mesh material={assets.mats.brass} position={weight} castShadow>
        <cylinderGeometry args={[0.05, 0.06, 0.06, 24]} />
      </mesh>
    </>
  );
};

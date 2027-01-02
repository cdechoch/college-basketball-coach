/** Paints jerseys and shorts: cut, trim, side panels, numbers, names and cloth folds. */
import * as THREE from 'three';
import { body } from './assets';
import { part } from './BodyModel';
import { clamp, smooth } from './math';
import { noise2, rasterise, startEdge } from './Skin';

export interface Kit { base: string; trim: string; text: string; dark: string; ref?: boolean; word?: string }
const luma = (h: string) => { const c = new THREE.Color(h); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; };
const shadeOf = (h: string, k: number) => `#${new THREE.Color(h).multiplyScalar(k).getHexString()}`;
export function kitFor(color: string, alt: string, home: boolean, word = ''): Kit { const dark = luma(color) < 0.55 ? color : shadeOf(color, 0.55); const acc = Math.abs(luma(alt) - luma(color)) > 0.12 ? alt : luma(color) < 0.45 ? '#ffffff' : '#17181b'; return home ? { base: '#f4f4f1', trim: color, text: luma(color) > 0.72 ? dark : color, dark, word } : { base: color, trim: acc, text: luma(color) > 0.55 ? '#17181b' : '#ffffff', dark, word }; }
export const REF_KIT: Kit = { base: '#e8e8e6', trim: '#17181b', text: '#17181b', dark: '#17181b', ref: true };
const SZ = 1024; interface Flat { reg: Uint8Array; x: Float32Array; y: Float32Array; z: Float32Array }
const flats = new Map<number, Flat>();
function flat(size: number): Flat { const had = flats.get(size); if (had) return had; const s = part('kit'), N = s.meta.n, n = size * size; const ch = [0, 1, 2].map((k) => { const a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = s.pos[i * 3 + k] / 10000; return a; }); const out = [0, 1, 2].map(() => new Float32Array(n)); const reg = new Uint8Array(n); const e = startEdge(n); const tri = s.tri.array as Uint16Array; rasterise(size, size, s.uv.array as Uint16Array, tri, s.meta.t, ch, out, reg, (t) => s.flag[tri[t * 3]]); for (let i = 0; i < n; i++) if (!reg[i]) reg[i] = e[i]; const f = { reg, x: out[0], y: out[1], z: out[2] }; flats.set(size, f); return f; }
/** Metres inside the jersey's neckline and armholes. The body builder uses the same curve to pick its faces. */
export function cut(px: number, y: number, z: number) {
  const { bones, joints } = body.meta; const a = joints[bones.indexOf('armL')], c = joints[bones.indexOf('clavL')]; const x = Math.abs(px); const cx = a[0] * 1.13, cy = a[1] - 0.012, rx = a[0] * 0.47, ry = 0.152; let arm = (Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) - 1) * 0.1; if (x > cx && y > cy - ry) arm = -Math.min(0.08, x - cx + 0.03); const front = smooth(-0.02, 0.05, z - c[2] + 0.02), dep = 0.105 * front + 0.03 * (1 - front), top = c[1] + 0.055; const neck = (Math.sqrt((x / 0.088) ** 2 + (Math.min(0, y - top) / dep) ** 2) - 1) * 0.08; return Math.min(arm, neck);
}
/** The team sheet without a number on it. Numbers are added on a copy for each player. */
export function teamSheet(k: Kit, size: number): HTMLCanvasElement {
  const f = flat(size); const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d')!; const im = g.createImageData(size, size), D = im.data; const hex = (c: string) => { const q = parseInt(c.slice(1), 16); return [q >> 16, (q >> 8) & 255, q & 255]; }; const base = hex(k.base), trim = hex(k.trim), dark = hex(k.ref ? '#17181b' : k.dark), white = hex('#f4f4f1'); const n = noise2('weave'); const [, jb] = body.meta.info.jersey; const [st, sb] = body.meta.info.shorts;
  for (let i = 0; i < size * size; i++) { const r = f.reg[i], x = f.x[i], y = f.y[i], z = f.z[i]; const o = i * 4; let c = base; let a = 255; let v = 1; const px = i % size, py = (i / size) | 0;
    if (r === 1) { const q = cut(x, y, z); a = q > 0 ? 255 : clamp((q + 0.002) / 0.002) * 255; if (k.ref) { c = (((x * 26 + 100) % 2) + 2) % 2 < 1 ? base : dark; if (q < 0.01) c = dark; } else { const sideP = smooth(0.034, 0.03, Math.abs(z - 0.004)) * (y < 1.47 && Math.abs(x) > 0.07 ? 1 : 0); if (sideP > 0.5) c = trim; if (q < 0.016) c = trim; if (q < 0.016 && q > 0.0115) c = k.base === '#f4f4f1' ? dark : white; } v = 0.965 + 0.05 * n(px * 0.9, py * 0.9); if (y < jb + 0.1) v *= 0.96; }
    else if (r === 2) { c = k.ref ? dark : base; if (!k.ref) { const d = Math.abs(z - 0.0) < 0.031 ? 1 : 0; if (d && Math.abs(x) > 0.1) c = trim; if (y < sb + 0.017) c = trim; if (y < sb + 0.017 && y > sb + 0.0125) c = k.base === '#f4f4f1' ? dark : white; if (y > st - 0.034) c = y > st - 0.029 ? trim : dark; } v = 0.96 + 0.05 * n(px * 0.9, py * 0.9 + 90); }
    D[o] = c[0] * v; D[o + 1] = c[1] * v; D[o + 2] = c[2] * v; D[o + 3] = a; }
  g.putImageData(im, 0, 0); return cv;
}
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
export function paintKit(k: Kit, sheet: HTMLCanvasElement, num: number, name: string): THREE.CanvasTexture {
  const size = sheet.width; const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d')!; g.drawImage(sheet, 0, 0); if (!k.ref) { const s = size / SZ; g.scale(s, s); const [top, bot] = body.meta.info.jersey; const ppm = 640 / (top - bot); const Y = (m: number) => (top - m) * ppm; const full = 1024 * body.meta.wrap, mid = full / 2; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const edge = k.base === '#f4f4f1' ? k.dark : k.trim; const put = (t: string, x: number, y: number, px: number, wide: number, weight = 800, out = 5) => { g.save(); g.translate(x, y); g.scale(0.9, 1); g.font = `${weight} ${px}px ${FONT}`; const w = g.measureText(t).width; if (w > wide) g.scale(wide / w, 1); if (out) { g.strokeStyle = edge === k.text ? '#ffffff' : edge; g.lineWidth = out; g.strokeText(t, 0, 0); } g.fillStyle = k.text; g.fillText(t, 0, 0); g.restore(); };
    const neck = body.meta.joints[body.meta.bones.indexOf('clavL')][1]; const word = (k.word ?? '').toUpperCase(); if (word) put(word, mid, Y(neck - 0.128), 52, 236, 800, 0); put(String(num), mid, Y(neck - 0.232), 142, 190, 800, 7); for (const x of [0, full]) { put(name.toUpperCase(), x, Y(neck - 0.045), 36, 210, 700, 0); put(String(num), x, Y(neck - 0.195), 208, 250, 800, 8); } g.save(); g.translate(330, 644 + 376 * 0.8); g.scale(-1, 1); put(String(num), 0, 0, 44, 64, 800, 0); g.restore(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t;
}
/** Loose cloth folds, shared by every uniform. */
export function foldMap(): THREE.CanvasTexture {
  const S = 512; const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!; const im = g.createImageData(S, S); const a = noise2('fold'), b = noise2('fold2'); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const shorts = y > S * 0.63; const t = shorts ? (y / S - 0.63) / 0.37 : y / S / 0.63; const warp = a(x * 0.02, y * 0.012) * 6; const v = shorts ? 0.5 + 0.5 * Math.sin(x * 0.11 + warp * 1.6 + y * 0.012) : 0.5 + 0.5 * Math.sin(x * 0.05 + y * 0.055 * Math.sin(x * 0.0245) + warp * 2.2); const amp = shorts ? 0.25 + t * 0.75 : smooth(0.15, 0.95, t); const fine = b(x * 0.16, y * 0.1) * 0.25; const h = clamp(0.5 + (v * v - 0.4) * 0.5 * amp + (fine - 0.12)); const o = (y * S + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = h * 255; im.data[o + 3] = 255; } g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv); t.flipY = false; return t;
}

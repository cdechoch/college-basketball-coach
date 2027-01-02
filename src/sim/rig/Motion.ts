/** The captured clips, unpacked, and a sampler that reads any moment of one. */
import { motion } from './assets';
import { qblend, type Arr } from './math';

export const NB = 22;
export interface Clip { name: string; n: number; loop: boolean; dur: number; /** Ground speed the loop was captured at, sideways and forward, for the 6'6" model. */ vx: number; vz: number; q: Float32Array; root: Float32Array; feet: Uint8Array; /** Take-off, release and landing, in clip seconds. */ ev: number[] }
/** A pose: local rotations for 22 bones, hip position relative to the player's spot on the floor, and how firmly each foot is planted. */
export interface Pose { q: Float32Array; root: Float32Array; feet: Float32Array }
export const newPose = (): Pose => { const q = new Float32Array(NB * 4); for (let i = 3; i < q.length; i += 4) q[i] = 1; return { q, root: new Float32Array(3), feet: new Float32Array(2) }; };
export const copyPose = (a: Pose, b: Pose) => { a.q.set(b.q); a.root.set(b.root); a.feet.set(b.feet); };
/** a moves toward b by t. */
export function mixPose(a: Pose, b: Pose, t: number, mask?: Float32Array) { if (t <= 0) return; for (let i = 0; i < NB; i++) { const w = mask ? t * mask[i] : t; if (w > 0) qblend(a.q, i * 4, b.q, i * 4, w); } const w = mask ? t * mask[0] : t; for (let i = 0; i < 3; i++) a.root[i] += (b.root[i] - a.root[i]) * w; const f = mask ? t * mask[10] : t; for (let i = 0; i < 2; i++) a.feet[i] += (b.feet[i] - a.feet[i]) * f; }
const swap = (i: number) => (i >= 6 && i < 14 ? i + 8 : i >= 14 ? i - 8 : i);
const store = new Map<string, Clip>();
export function clip(name: string): Clip {
  const had = store.get(name); if (had) return had; const flip = name.endsWith('~'); const key = flip ? name.slice(0, -1) : name; const m = motion.meta.clips[key]; if (!m) throw new Error(`No clip called ${name}`);
  const [n, loop, vx, vz, oq, or, oc, ev] = m; const at = motion.base; const q16 = new Int16Array(motion.buf.slice(at + oq, at + oq + n * NB * 8)); const r16 = new Int16Array(motion.buf.slice(at + or, at + or + n * 6)); const q = new Float32Array(n * NB * 4), root = new Float32Array(n * 3), feet = new Uint8Array(motion.buf.slice(at + oc, at + oc + n));
  for (let f = 0; f < n; f++) for (let b = 0; b < NB; b++) { const s = (f * NB + b) * 4, d = (f * NB + (flip ? swap(b) : b)) * 4; const k = 1 / 32767; q[d] = q16[s] * k; q[d + 1] = q16[s + 1] * k * (flip ? -1 : 1); q[d + 2] = q16[s + 2] * k * (flip ? -1 : 1); q[d + 3] = q16[s + 3] * k; }
  for (let i = 0; i < n * 3; i++) root[i] = (r16[i] / 10000) * (flip && i % 3 === 0 ? -1 : 1); if (flip) for (let f = 0; f < n; f++) feet[f] = ((feet[f] & 1) << 1) | (feet[f] >> 1);
  const c: Clip = { name, n, loop: !!loop, dur: loop ? n / motion.meta.fps : (n - 1) / motion.meta.fps, vx: flip ? -vx : vx, vz, q, root, feet, ev }; store.set(name, c); return c;
}
/** Reads the clip at `t` seconds into `o`. Loops wrap, one-shots hold their ends. */
export function sample(c: Clip, t: number, o: Pose) {
  const fps = motion.meta.fps; let f = t * fps; if (c.loop) { f %= c.n; if (f < 0) f += c.n; } else f = f < 0 ? 0 : f > c.n - 1 ? c.n - 1 : f; let a = Math.floor(f); const u = f - a; if (a >= c.n) a = c.loop ? 0 : c.n - 1; const b = c.loop ? (a + 1) % c.n : Math.min(c.n - 1, a + 1); const qa = a * NB * 4, qb = b * NB * 4; const q: Arr = o.q;
  for (let i = 0; i < NB * 4; i += 4) { const A = qa + i, D = qb + i; const C = c.q; let x = C[A], y = C[A + 1], z = C[A + 2], w = C[A + 3]; const bx = C[D], by = C[D + 1], bz = C[D + 2], bw = C[D + 3]; const s = x * bx + y * by + z * bz + w * bw < 0 ? -u : u, v = 1 - u; x = x * v + bx * s; y = y * v + by * s; z = z * v + bz * s; w = w * v + bw * s; const n = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1); q[i] = x * n; q[i + 1] = y * n; q[i + 2] = z * n; q[i + 3] = w * n; }
  for (let i = 0; i < 3; i++) o.root[i] = c.root[a * 3 + i] * (1 - u) + c.root[b * 3 + i] * u; for (let i = 0; i < 2; i++) o.feet[i] = ((c.feet[a] >> i) & 1) * (1 - u) + ((c.feet[b] >> i) & 1) * u;
}

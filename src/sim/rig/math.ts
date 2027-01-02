/** Small quaternion and vector helpers that work on flat arrays, so a frame makes no garbage. */
export type V3 = [number, number, number]; export type Q4 = [number, number, number, number]; export type Arr = Float32Array | number[];
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
/** Frame-rate independent easing toward a target. */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** o = a * b */
export function qmul(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number) { const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3]; o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz; }
/** o = conj(a) * b */
export function qimul(o: Arr, oi: number, a: Arr, ai: number, b: Arr, bi: number) { const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3]; o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz; }
/** o = q rotated v (o may be v) */
export function qrot(o: Arr, oi: number, q: Arr, qi: number, v: Arr, vi: number) { const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3], a = v[vi], b = v[vi + 1], c = v[vi + 2]; const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); o[oi] = a + w * tx + y * tz - z * ty; o[oi + 1] = b + w * ty + z * tx - x * tz; o[oi + 2] = c + w * tz + x * ty - y * tx; }
/** Shortest-way normalised blend, in place: o = o -> b by t. */
export function qblend(o: Arr, oi: number, b: Arr, bi: number, t: number) { const d = o[oi] * b[bi] + o[oi + 1] * b[bi + 1] + o[oi + 2] * b[bi + 2] + o[oi + 3] * b[bi + 3]; const s = d < 0 ? -t : t, u = 1 - t; const x = o[oi] * u + b[bi] * s, y = o[oi + 1] * u + b[bi + 1] * s, z = o[oi + 2] * u + b[bi + 2] * s, w = o[oi + 3] * u + b[bi + 3] * s; const n = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1); o[oi] = x * n; o[oi + 1] = y * n; o[oi + 2] = z * n; o[oi + 3] = w * n; }
export function qaxis(x: number, y: number, z: number, a: number): Q4 { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; }
/** Rotation that carries direction a to direction b the short way round. */
export function qbetween(a: V3, b: V3): Q4 { const la = Math.hypot(...a) || 1, lb = Math.hypot(...b) || 1; const ax = a[0] / la, ay = a[1] / la, az = a[2] / la, bx = b[0] / lb, by = b[1] / lb, bz = b[2] / lb; const w = 1 + ax * bx + ay * by + az * bz; if (w < 1e-5) { const q: Q4 = Math.abs(ax) < 0.8 ? [0, az, -ay, 0] : [-az, 0, ax, 0]; const n = Math.hypot(...q); return [q[0] / n, q[1] / n, q[2] / n, 0]; } const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const n = Math.sqrt(x * x + y * y + z * z + w * w); return [x / n, y / n, z / n, w / n]; }
export const qmul4 = (a: Q4, b: Q4): Q4 => { const o: Q4 = [0, 0, 0, 1]; qmul(o, 0, a, 0, b, 0); return o; };
export const qinv = (a: Q4): Q4 => [-a[0], -a[1], -a[2], a[3]];
export const rotv = (q: Q4, v: V3): V3 => { const o: V3 = [0, 0, 0]; qrot(o, 0, q, 0, v, 0); return o; };
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; export const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Seeded numbers for looks and styles, separate from the ones that decide the game. */
export function seeded(key: string) { let h = 2166136261; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619); let a = h >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

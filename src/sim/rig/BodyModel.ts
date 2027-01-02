/** One player's body: the shared mesh bent to his build and face, with the joints moved to match. */
import * as THREE from 'three';
import { body, type PartMeta } from './assets';
import { add, mul, qbetween, qinv, qmul4, rotv, sub, type Q4, type V3 } from './math';

export interface Build { /** Overall size against the 6'6" model. */ scale: number; m: Record<string, number> }
export type PartName = 'skin' | 'kit' | 'hair';
export const B = (n: string) => body.meta.bones.indexOf(n);
/** Joint positions, bind rotations and bone offsets for one build. */
export class Skeleton34 {
  readonly n: number; readonly joint: V3[] = []; readonly bind: Q4[] = []; /** Each joint from its parent, in the parent's T-pose axes. */ readonly off: Float32Array; readonly parent: number[];
  constructor(build: Build) {
    const { bones, parent, joints, jointMorph } = body.meta; this.n = bones.length; this.parent = parent; const at = (n: string) => this.joint[bones.indexOf(n)];
    joints.forEach((j, i) => { let p: V3 = [...j]; for (const k in build.m) { const d = jointMorph[k]?.[i], w = build.m[k]; if (d && w) p = add(p, mul(d, w)); } this.joint.push(mul(p, build.scale)); this.bind.push([0, 0, 0, 1]); });
    const set = (n: string, q: Q4) => { this.bind[bones.indexOf(n)] = q; }; const get = (n: string) => this.bind[bones.indexOf(n)];
    for (const [s, x] of [['L', 1], ['R', -1]] as const) { const u = sub(at('fore' + s), at('arm' + s)), f = sub(at('hand' + s), at('fore' + s)), h = sub(at('fin' + s), at('hand' + s)); set('arm' + s, qbetween([x, 0, 0], u)); set('fore' + s, qmul4(qbetween(u, f), get('arm' + s))); set('hand' + s, qmul4(qbetween(f, h), get('fore' + s))); for (const k of ['fin', 'tip', 'thumb']) set(k + s, get('hand' + s)); set('armT' + s, get('arm' + s)); set('foreT' + s, get('fore' + s)); const t = sub(at('shin' + s), at('thigh' + s)), c = sub(at('foot' + s), at('shin' + s)); set('thigh' + s, qbetween([0, -1, 0], t)); set('shin' + s, qmul4(qbetween(t, c), get('thigh' + s))); set('hem' + s, get('thigh' + s)); }
    this.off = new Float32Array(this.n * 3); for (let i = 0; i < this.n; i++) { const p = parent[i]; const o = p < 0 ? this.joint[i] : rotv(qinv(this.bind[p]), sub(this.joint[i], this.joint[p])); this.off.set(o, i * 3); }
  }
  len(a: string, b: string) { const p = this.joint[B(a)], q = this.joint[B(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
  inverses() { return this.joint.map((j, i) => { const m = new THREE.Matrix4(); const q = qinv(this.bind[i]); m.makeRotationFromQuaternion(new THREE.Quaternion(...q)); return m.multiply(new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2])); }); }
}
const view = {
  i16: (o: number, n: number) => new Int16Array(body.buf.slice(body.base + o, body.base + o + n * 2)), u16: (o: number, n: number) => new Uint16Array(body.buf.slice(body.base + o, body.base + o + n * 2)), i8: (o: number, n: number) => new Int8Array(body.buf, body.base + o, n), u8: (o: number, n: number) => new Uint8Array(body.buf, body.base + o, n),
};
interface Shared { meta: PartMeta; pos: Int16Array; nrm: Float32Array; uv: THREE.BufferAttribute; idx: THREE.BufferAttribute; wgt: THREE.BufferAttribute; tri: THREE.BufferAttribute; low: THREE.BufferAttribute; flag: Uint8Array; ao: Uint8Array; cav: Int8Array; normal: THREE.BufferAttribute }
const shared: Partial<Record<PartName, Shared>> = {};
export function part(name: PartName): Shared {
  const had = shared[name]; if (had) return had; const m = body.meta.parts[name]; const nb = view.i8(m.nrm, m.n * 3); const nrm = new Float32Array(m.n * 3); for (let i = 0; i < m.n; i++) { const x = nb[i * 3], y = nb[i * 3 + 1], z = nb[i * 3 + 2], l = Math.hypot(x, y, z) || 1; nrm[i * 3] = x / l; nrm[i * 3 + 1] = y / l; nrm[i * 3 + 2] = z / l; }
  return (shared[name] = { meta: m, pos: view.i16(m.pos, m.n * 3), nrm, normal: new THREE.BufferAttribute(nrm, 3), uv: new THREE.BufferAttribute(view.u16(m.uv, m.n * 2), 2, true), idx: new THREE.BufferAttribute(view.u8(m.idx, m.n * 4).slice(), 4), wgt: new THREE.BufferAttribute(view.u8(m.wgt, m.n * 4).slice(), 4, true), tri: new THREE.BufferAttribute(view.u16(m.tri, m.t * 3), 1), low: new THREE.BufferAttribute(view.u16(m.low, m.lowT * 3), 1), flag: view.u8(m.flag, m.n), ao: view.u8(m.ao, m.n), cav: view.i8(m.cav, m.n) });
}
/** Vertex positions of a part after the build's shape controls. */
export function shape(name: PartName, build: Build, out = new Float32Array(part(name).meta.n * 3)) {
  const s = part(name); const n = s.meta.n * 3; for (let i = 0; i < n; i++) out[i] = s.pos[i] / 10000;
  for (const k in build.m) { const w = build.m[k], d = s.meta.morph[k]; if (!w || !d) continue; const [a, b, sc, o] = d; const v = view.i8(o, (b - a) * 3); const f = sc * w; for (let i = 0, j = a * 3; i < v.length; i++, j++) out[j] += v[i] * f; }
  for (let i = 0; i < n; i++) out[i] *= build.scale; return out;
}
export function geometry(name: PartName, pos: Float32Array, light = false) { const s = part(name); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', s.normal); g.setAttribute('uv', s.uv); g.setAttribute('skinIndex', s.idx); g.setAttribute('skinWeight', s.wgt); g.setIndex(light ? s.low : s.tri); return g; }
/** Called when a game closes: GPU copies go with the renderer, so the shared buffers must be uploaded afresh next time. */
export function releaseShared() { for (const k of Object.keys(shared) as PartName[]) delete shared[k]; }

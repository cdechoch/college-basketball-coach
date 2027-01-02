/** One drawn player: skinned body, uniform and hair on a shared 34-bone skeleton. Poses come from Animator or a replay. */
import * as THREE from 'three';
import { body } from './assets';
import { B, Skeleton34, geometry, part, shape } from './BodyModel';
import { hairGeometry, setBandColor } from './Hair';
import { paintKit, teamSheet, type Kit } from './Kit';
import { qblend, qmul, qrot, type V3 } from './math';
import { NB } from './Motion';
import { paintSkin } from './Skin';
import type { Style } from './Style';

export interface Looks { kit: Kit; sheet: HTMLCanvasElement; tint: { team: string; alt: string; dark: string } }
export interface Shared { folds: THREE.Texture; quality: 'high' | 'low' }
export const makeLooks = (kit: Kit, quality: 'high' | 'low'): Looks => ({ kit, sheet: teamSheet(kit, quality === 'high' ? 1024 : 512), tint: { team: kit.ref ? '#17181b' : kit.base === '#f4f4f1' ? kit.trim : kit.base, alt: kit.trim, dark: kit.dark } });
/** Bones after the 22 captured ones are worked out here: twist helpers, fingers and the loose shorts. */
const X: { armT: [number, number]; foreT: [number, number]; fin: [number, number]; tip: [number, number]; thumb: [number, number]; hem: [number, number]; arm: [number, number]; fore: [number, number]; hand: [number, number]; thigh: [number, number]; clav: [number, number] } = {} as never;
const index = () => { for (const k of ['armT', 'foreT', 'fin', 'tip', 'thumb', 'hem', 'arm', 'fore', 'hand', 'thigh', 'clav'] as const) X[k] = [B(k + 'L'), B(k + 'R')]; };
export class Figure {
  readonly group = new THREE.Group(); skel!: Skeleton34; /** World rotations and positions of every bone. */ readonly G = new Float32Array(34 * 4); readonly P = new Float32Array(34 * 3);
  /** How closed each hand is, 0 open to 1 fist. */ readonly grip = new Float32Array([0.35, 0.35]);
  private bones: THREE.Bone[] = []; private skin: THREE.SkinnedMesh; private kit: THREE.SkinnedMesh; private hair: THREE.SkinnedMesh; private hemV = new Float32Array(6); private hemO = new Float32Array(6); private lastThigh = new Float32Array(6); style!: Style; key = '';
  constructor(private looks: Looks, private sh: Shared) {
    this.light = sh.quality === 'low'; index(); for (let i = 0; i < 34; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; this.bones.push(b); }
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o); const mk = (m: THREE.Material) => { const s = new THREE.SkinnedMesh(new THREE.BufferGeometry(), m); s.frustumCulled = false; s.castShadow = true; s.receiveShadow = true; s.matrixAutoUpdate = false; this.group.add(s); return s; };
    this.skin = mk(std({ roughness: 0.56, metalness: 0 })); this.kit = mk(std({ roughness: 0.82, alphaTest: 0.5, side: THREE.DoubleSide, bumpMap: sh.folds, bumpScale: 1.1 })); this.hair = mk(std({ roughness: 0.92, vertexColors: true })); this.kit.receiveShadow = true; this.group.matrixAutoUpdate = false;
  }
  /** Gives the figure a new man, for the opening five and for every substitution. */
  dress(st: Style, num: number, name: string) {
    const key = `${st.key}|${num}`; if (key === this.key) return false; this.key = key; this.style = st; this.skel = new Skeleton34(st.build); setBandColor(this.looks.tint.team); const q = this.sh.quality === 'high' ? 1 : 0.5;
    this.skin.geometry.dispose(); this.kit.geometry.dispose(); this.hair.geometry.dispose(); this.skin.geometry = geometry('skin', shape('skin', st.build), this.light); this.kit.geometry = geometry('kit', shape('kit', st.build), this.light); const h = hairGeometry(st); this.hair.visible = !!h; this.hair.geometry = h ?? new THREE.BufferGeometry();
    const a = this.skin.material as THREE.MeshStandardMaterial, b = this.kit.material as THREE.MeshStandardMaterial; a.map?.dispose(); b.map?.dispose(); a.map = paintSkin(st, this.looks.tint, q); b.map = paintKit(this.looks.kit, this.looks.sheet, num, name); a.needsUpdate = b.needsUpdate = true;
    const sk = new THREE.Skeleton(this.bones, this.skel.inverses()); const id = new THREE.Matrix4(); for (const m of [this.skin, this.kit, this.hair]) { m.skeleton?.dispose(); m.bind(sk, id); } return true;
  }
  private light = false;
  /** Swaps in the lighter mesh when a device is struggling. */
  lighten() { if (this.light) return; this.light = true; this.skin.geometry.setIndex(part('skin').low); this.kit.geometry.setIndex(part('kit').low); }
  /** Puts the body in a pose. `q` holds 22 local rotations, `root` the hips in the world, `yaw` the way he faces. */
  apply(q: ArrayLike<number>, root: V3, dt: number) {
    const { G, P, skel } = this; const par = skel.parent, off = skel.off; P[0] = root[0]; P[1] = root[1]; P[2] = root[2]; for (let k = 0; k < 4; k++) G[k] = q[k];
    for (let i = 1; i < NB; i++) { const p = par[i]; qmul(G, i * 4, G, p * 4, q as Float32Array, i * 4); qrot(P, i * 3, G, p * 4, off, i * 3); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
    this.extras(dt); this.upload();
  }
  /** World rotations were changed directly (by limb solving): finish the helper bones and send them to the GPU. */
  finish(dt: number) { this.extras(dt); this.upload(); }
  private place(i: number, p: number) { const { P, G } = this; qrot(P, i * 3, G, p * 4, this.skel.off, i * 3); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
  private extras(dt: number) {
    const { G, P } = this; const T = TMP; for (let s = 0; s < 2; s++) {
      // Deltoid takes the arm's swing but only part of its roll, and the wrist half of the forearm turns with the hand.
      const a = X.arm[s], f = X.fore[s], h = X.hand[s], t = X.armT[s], w = X.foreT[s]; swing(G, t * 4, G, X.clav[s] * 4, G, a * 4, s ? -1 : 1, 0.35); this.place(t, X.clav[s]); for (let k = 0; k < 3; k++) P[t * 3 + k] = P[a * 3 + k]; swing(G, w * 4, G, f * 4, G, h * 4, s ? -1 : 1, 0.6, true); this.place(w, f);
      const sg = s ? 1 : -1; const g = this.grip[s]; const curl = (d: number, src: number, k: number) => { const an = (k * (g - 0.3) * sg * Math.PI) / 2; T[0] = 0; T[1] = 0; T[2] = Math.sin(an / 2); T[3] = Math.cos(an / 2); qmul(G, d * 4, G, src * 4, T, 0); }; curl(X.fin[s], h, 0.95); this.place(X.fin[s], h); curl(X.tip[s], X.fin[s], 1.25); this.place(X.tip[s], X.fin[s]); const an = (g - 0.3) * 0.5 * sg; T[0] = Math.sin(an / 2) * 0.6; T[1] = -Math.sin(an / 2) * 0.8 * 1; T[2] = 0; T[3] = Math.cos(an / 2); qmul(G, X.thumb[s] * 4, G, h * 4, T, 0); this.place(X.thumb[s], h);
      // Shorts: the hem trails the thigh a little and hangs toward the floor.
      const th = X.thigh[s], m = X.hem[s]; for (let k = 0; k < 4; k++) G[m * 4 + k] = G[th * 4 + k]; for (let k = 0; k < 3; k++) P[m * 3 + k] = P[th * 3 + k]; V[0] = 0; V[1] = -1; V[2] = 0; qrot(D, 0, G, th * 4, V, 0); const o = s * 3; if (dt > 0) for (let k = 0; k < 3; k++) { const vel = (D[k] - this.lastThigh[o + k]) / dt; this.lastThigh[o + k] = D[k]; const want = -Math.max(-9, Math.min(9, vel)) * 0.022; this.hemV[o + k] += ((want - this.hemO[o + k]) * 260 - this.hemV[o + k] * 20) * Math.min(dt, 0.02); this.hemO[o + k] += this.hemV[o + k] * Math.min(dt, 0.02); }
      const dx = D[0] * 0.93 + this.hemO[o], dy = D[1] * 0.93 - 0.07 + this.hemO[o + 1], dz = D[2] * 0.93 + this.hemO[o + 2]; const L = Math.hypot(dx, dy, dz) || 1; const c = [dx / L, dy / L, dz / L]; const x = D[1] * c[2] - D[2] * c[1], y = D[2] * c[0] - D[0] * c[2], z = D[0] * c[1] - D[1] * c[0], ww = 1 + D[0] * c[0] + D[1] * c[1] + D[2] * c[2]; const n = Math.hypot(x, y, z, ww) || 1; T[0] = x / n; T[1] = y / n; T[2] = z / n; T[3] = ww / n; T[4] = G[m * 4]; T[5] = G[m * 4 + 1]; T[6] = G[m * 4 + 2]; T[7] = G[m * 4 + 3]; qmul(G, m * 4, T, 0, T, 4);
    }
  }
  private upload() { const { G, P, bones } = this; for (let i = 0; i < 34; i++) { const e = bones[i].matrixWorld.elements; const x = G[i * 4], y = G[i * 4 + 1], z = G[i * 4 + 2], w = G[i * 4 + 3]; e[0] = 1 - 2 * (y * y + z * z); e[1] = 2 * (x * y + z * w); e[2] = 2 * (x * z - y * w); e[4] = 2 * (x * y - z * w); e[5] = 1 - 2 * (x * x + z * z); e[6] = 2 * (y * z + x * w); e[8] = 2 * (x * z + y * w); e[9] = 2 * (y * z - x * w); e[10] = 1 - 2 * (x * x + y * y); e[12] = P[i * 3]; e[13] = P[i * 3 + 1]; e[14] = P[i * 3 + 2]; } }
  pos(n: number, o: V3 = [0, 0, 0]): V3 { o[0] = this.P[n * 3]; o[1] = this.P[n * 3 + 1]; o[2] = this.P[n * 3 + 2]; return o; }
  dispose() { for (const m of [this.skin, this.kit, this.hair]) { m.geometry.dispose(); const t = m.material as THREE.MeshStandardMaterial; t.map?.dispose(); t.dispose(); m.skeleton?.dispose(); } }
}
const TMP = new Float32Array(8), V = new Float32Array(3), D = new Float32Array(3), Q = new Float32Array(8);
/** o = the child's rotation with `keep` of its twist about the limb (x axis) relative to the parent. */
function swing(o: Float32Array, oi: number, p: Float32Array, pi: number, c: Float32Array, ci: number, _sg: number, keep: number, fromParent = false) {
  // relative = conj(p) * c, split into swing * twist about x
  const ax = -p[pi], ay = -p[pi + 1], az = -p[pi + 2], aw = p[pi + 3], bx = c[ci], by = c[ci + 1], bz = c[ci + 2], bw = c[ci + 3]; const rx = aw * bx + ax * bw + ay * bz - az * by; let rw = aw * bw - ax * bx - ay * by - az * bz; let tx = rx; if (rw < 0) { tx = -tx; rw = -rw; } const n = Math.hypot(tx, rw) || 1; const ang = 2 * Math.atan2(tx / n, rw / n); const d = (fromParent ? ang * keep : -ang * (1 - keep)) / 2; Q[0] = Math.sin(d); Q[1] = 0; Q[2] = 0; Q[3] = Math.cos(d); if (fromParent) qmul(o, oi, p, pi, Q, 0); else qmul(o, oi, c, ci, Q, 0); void qblend;
}
void body;

/** Procedural players: jointed limbs, jersey numbers, and poses driven by the simulation. */
import * as THREE from 'three';
import type { Slot } from './FullBasketballSim';

const G = (() => {
  const v = (a: number[][]) => a.map(([x, y]) => new THREE.Vector2(x, y));
  const torso = new THREE.LatheGeometry(v([[0.001, 0], [0.15, 0.005], [0.158, 0.1], [0.165, 0.22], [0.192, 0.36], [0.2, 0.44], [0.17, 0.515], [0.1, 0.55], [0.06, 0.565]]), 22, Math.PI); torso.scale(1.06, 1, 0.68);
  const limb = (r0: number, r1: number, len: number) => { const g = new THREE.CapsuleGeometry(1, len, 5, 10); g.translate(0, 0, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const t = Math.max(0, Math.min(1, (y + len / 2) / len)); const r = r1 + (r0 - r1) * t; const cap = Math.abs(y) > len / 2 ? Math.sign(y) * (len / 2 + (Math.abs(y) - len / 2) * r) : y; p.setXYZ(i, p.getX(i) * r, cap - len / 2, p.getZ(i) * r); } g.computeVertexNormals(); return g; };
  const shorts = new THREE.CylinderGeometry(0.108, 0.132, 0.36, 14, 1, true); shorts.translate(0, -0.16, 0); const shoe = new THREE.BoxGeometry(0.095, 0.075, 0.27, 1, 1, 3); { const p = shoe.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0.1 && p.getY(i) > 0) p.setY(i, p.getY(i) - 0.035); shoe.translate(0, -0.035, 0.055); shoe.computeVertexNormals(); }
  return { torso, shorts, shoe, thigh: limb(0.092, 0.066, 0.4), shin: limb(0.064, 0.042, 0.42), upper: limb(0.056, 0.046, 0.26), fore: limb(0.045, 0.033, 0.25), hand: new THREE.SphereGeometry(0.048, 10, 8), head: new THREE.SphereGeometry(0.108, 18, 14), hair: new THREE.SphereGeometry(0.113, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), neck: new THREE.CylinderGeometry(0.052, 0.062, 0.12, 10), hips: new THREE.SphereGeometry(0.15, 14, 10) };
})();
const SKIN = ['#8d5a3a', '#6f4329', '#a8714a', '#c98e65', '#5a3521', '#e0ac83', '#7c4d31', '#b57d55']; const HAIR = ['#14100d', '#1c1512', '#2b1d14', '#0e0c0b', '#4a3322'];
const lum = (c: THREE.Color) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;

export interface Kit { base: string; trim: string; ink: string; shorts: string; ref?: boolean }
/** Home wears white, away wears its color. */
export function kitFor(color: string, alt: string, home: boolean): Kit {
  const c = new THREE.Color(color), a = new THREE.Color(alt); if (home) { const ink = lum(c) > 0.72 ? (lum(a) < 0.6 ? alt : '#1b1d21') : color; return { base: '#f6f6f3', trim: ink, ink, shorts: '#f6f6f3' }; }
  const base = lum(c) > 0.86 ? (lum(a) < 0.8 ? alt : '#2a2d33') : color; const b = new THREE.Color(base); const ink = Math.abs(lum(a) - lum(b)) > 0.35 ? alt : lum(b) > 0.5 ? '#16181b' : '#ffffff'; return { base, trim: ink, ink, shorts: base };
}
export const REF_KIT: Kit = { base: '#f2f2f2', trim: '#141414', ink: '#141414', shorts: '#17181a', ref: true };

function jersey(kit: Kit, num: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d')!; g.fillStyle = kit.base; g.fillRect(0, 0, 512, 256);
  if (kit.ref) { g.fillStyle = kit.trim; for (let x = 0; x < 512; x += 40) g.fillRect(x, 0, 18, 256); } else {
    g.fillStyle = kit.trim; g.fillRect(118, 60, 16, 196); g.fillRect(378, 60, 16, 196); g.fillRect(0, 238, 512, 10); g.fillStyle = kit.ink; g.font = '800 104px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const t = String(num); const draw = (x: number, y: number) => { g.save(); g.translate(x, y); g.scale(0.92, 1); g.fillText(t, 0, 0); g.restore(); }; draw(256, 138); g.font = '800 124px "Helvetica Neue", Helvetica, Arial, sans-serif'; draw(0, 132); draw(512, 132);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
interface Arm { root: THREE.Group; elbow: THREE.Group } interface Leg { root: THREE.Group; knee: THREE.Group; ankle: THREE.Group }

export class HumanoidRig {
  readonly root = new THREE.Group(); private body = new THREE.Group(); private spine = new THREE.Group(); private head = new THREE.Group(); private arms: Arm[] = []; private legs: Leg[] = []; private phase = Math.random() * 6; private torso: THREE.Mesh; private skin: THREE.MeshStandardMaterial; private cur = -1; private mats: THREE.Material[] = []; private kit: Kit; private crouch = 0; private hairMat: THREE.MeshStandardMaterial;
  constructor(kit: Kit, id: number, num: number, inches: number) {
    this.kit = kit; const std = (color: string, roughness = 0.75) => { const m = new THREE.MeshStandardMaterial({ color, roughness }); this.mats.push(m); return m; }; this.skin = std(SKIN[0], 0.6); this.hairMat = std(HAIR[0], 0.95); const shorts = std(kit.shorts, 0.85); shorts.side = THREE.DoubleSide; const shoe = std(kit.ref ? '#111' : '#f4f4f4', 0.5), sock = std(kit.ref ? '#17181a' : '#ffffff', 0.9);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(g, m); q.position.set(x, y, z); q.castShadow = true; p.add(q); return q; };
    this.root.add(this.body); this.body.position.y = 0.97; mesh(G.hips, shorts, this.body, 0, 0.01, 0).scale.set(1.08, 0.72, 0.8); this.body.add(this.spine); this.spine.position.y = 0.05; const jm = new THREE.MeshStandardMaterial({ roughness: 0.82 }); this.mats.push(jm); this.torso = mesh(G.torso, jm, this.spine);
    mesh(G.neck, this.skin, this.spine, 0, 0.59, 0); this.head.position.set(0, 0.75, 0.012); this.spine.add(this.head); const h = mesh(G.head, this.skin, this.head); h.scale.set(0.9, 1.14, 1); const hr = mesh(G.hair, this.hairMat, this.head, 0, 0.022, -0.008); hr.scale.set(0.93, 1.12, 1.02);
    for (const s of [-1, 1]) {
      const a = new THREE.Group(); a.position.set(s * 0.212, 0.475, 0); this.spine.add(a); mesh(G.upper, this.skin, a); const e = new THREE.Group(); e.position.y = -0.285; a.add(e); mesh(G.fore, this.skin, e); mesh(G.hand, this.skin, e, 0, -0.29, 0).scale.set(0.8, 1.2, 0.6); this.arms.push({ root: a, elbow: e });
      const l = new THREE.Group(); l.position.set(s * 0.098, -0.02, 0); this.body.add(l); mesh(G.thigh, this.skin, l); mesh(kit.ref ? G.thigh : G.shorts, shorts, l, 0, 0.02, 0).scale.setScalar(kit.ref ? 1.12 : 1); const k = new THREE.Group(); k.position.y = -0.44; l.add(k); mesh(G.shin, kit.ref ? shorts : this.skin, k); const so = mesh(G.shin, sock, k, 0, -0.25, 0); so.scale.set(1.06, 0.42, 1.06); const f = new THREE.Group(); f.position.y = -0.45; k.add(f); mesh(G.shoe, shoe, f); this.legs.push({ root: l, knee: k, ankle: f });
    }
    this.dress(id, num, inches);
  }
  /** Re-skins the rig when a substitute takes the spot. */
  dress(id: number, num: number, inches: number) { if (this.cur === id) return; this.cur = id; const m = this.torso.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.map = jersey(this.kit, num); m.needsUpdate = true; const h = Math.imul(id + 11, 2654435761) >>> 0; this.skin.color.set(SKIN[h % SKIN.length]); this.hairMat.color.set(HAIR[(h >>> 5) % HAIR.length]); const k = (inches * 0.0254) / 1.93; this.root.scale.set(0.94 + (k - 1) * 0.6 + 0.04, k, 0.98 + (k - 1) * 0.6); }

  /** @param ball true while he is dribbling, @param beat dribble phase, @param guard on defense in the half court */
  pose(s: Slot, lift: number, dt: number, ball: boolean, beat: number, guard: boolean) {
    const sp = Math.hypot(s.vx, s.vz); this.phase += dt * (2.4 + sp * 2.05); const run = Math.min(1, sp / 4.6); const w = Math.sin(this.phase), q = Math.cos(this.phase); this.root.position.set(s.x, 0, s.z); this.root.rotation.y = s.face;
    const fx = Math.sin(s.face), fz = Math.cos(s.face); const fwd = sp > 0.3 ? (s.vx * fx + s.vz * fz) / sp : 1; const side = sp > 0.3 ? (s.vx * fz - s.vz * fx) / sp : 0; const want = s.pose === 'ftready' ? 0.18 : guard && sp < 3.4 ? 0.62 : ball ? 0.34 : 0.16; this.crouch += (want - this.crouch) * Math.min(1, dt * 7); const c = this.crouch; const t = Math.min(1, s.poseT / 0.45); let [La, Ra] = this.arms; void side;
    // Legs: stride when moving, wide stance when guarding
    this.legs.forEach((l, i) => { const sg = i ? 1 : -1; const a = i ? -w : w; const b = i ? -q : q; const hip = -c * 0.85 - a * 0.85 * run * fwd - run * 0.12, knee = c * 1.45 + Math.max(0, b * fwd + 0.25) * 1.45 * run; l.root.rotation.set(hip, 0, sg * (c * 0.32 + Math.abs(side) * run * 0.28 * (0.5 + 0.5 * Math.sin(this.phase + i * Math.PI)))); l.knee.rotation.x = knee; l.ankle.rotation.x = -(hip + knee) * 0.55; });
    const drop = c * 0.115 + run * 0.02; let y = 0.97 - drop + Math.abs(q) * 0.035 * run + lift; this.spine.rotation.set(c * 0.62 + run * 0.13 * fwd, -w * 0.12 * run, 0); this.head.rotation.x = -c * 0.5;
    const rest = (a: Arm, i: number) => { const sg = i ? 1 : -1; const sw = i ? w : -w; a.root.rotation.set(-sw * 0.85 * run * fwd - 0.12 - c * 0.25, 0, sg * (0.13 + c * 0.35)); a.elbow.rotation.set(-0.35 - run * 1.05, 0, 0); }; rest(La, 0); rest(Ra, 1);
    if (guard && sp < 4.4) { La.root.rotation.set(-0.95, 0, -0.95); Ra.root.rotation.set(-0.95, 0, 0.95); La.elbow.rotation.x = Ra.elbow.rotation.x = -0.75; }
    if (ball) { const d = Math.abs(Math.cos(beat)); La.root.rotation.set(-0.75, 0, -0.5); La.elbow.rotation.x = -1.1; Ra.root.rotation.set(-0.38 - d * 0.42, 0, 0.32); Ra.elbow.rotation.x = -0.5 - d * 0.75; }
    const up = (v: number, spread: number, bend: number) => { La.root.rotation.set(v, 0, -spread); Ra.root.rotation.set(v, 0, spread); La.elbow.rotation.x = Ra.elbow.rotation.x = bend; }; const legsAir = () => { for (const l of this.legs) { l.root.rotation.x = -0.25; l.knee.rotation.x = 0.55; l.ankle.rotation.x = 0.35; } };
    switch (s.pose) {
      case 'shoot': { const k = Math.min(1, t * 2.2); La.root.rotation.set(-2.2 * k - 0.4, 0.25, -0.12); La.elbow.rotation.x = -0.9 + 0.35 * k; Ra.root.rotation.set(-2.62 * k - 0.3, 0, 0.06); Ra.elbow.rotation.x = -1.5 + 1.38 * k; this.spine.rotation.x = 0.02; if (lift > 0.05) for (const l of this.legs) { l.root.rotation.x = -0.05; l.knee.rotation.x = 0.16; l.ankle.rotation.x = 0.55; } break; }
      case 'layup': La.root.rotation.set(-0.9, 0, -0.3); La.elbow.rotation.x = -1; Ra.root.rotation.set(-2.85, 0, 0.05); Ra.elbow.rotation.x = -0.2; if (lift > 0.04) { this.legs[1].root.rotation.x = -1.35; this.legs[1].knee.rotation.x = 1.6; this.legs[0].root.rotation.x = 0.12; this.legs[0].knee.rotation.x = 0.2; } break;
      case 'dunk': up(-2.75, 0.12, t < 0.5 ? -0.5 : 0.1); this.spine.rotation.x = -0.12; if (lift > 0.04) legsAir(); break;
      case 'contest': up(-2.75, 0.3, -0.12); if (lift > 0.04) legsAir(); break;
      case 'rebound': up(-2.8, 0.22, -0.25); if (lift > 0.04) legsAir(); break;
      case 'pass': { const k = Math.min(1, t * 2.6); up(-1.35, 0.1, -1.5 + 1.42 * k); break; }
      case 'ftready': up(-0.85, 0.05, -1.25); La.root.rotation.z = 0.1; Ra.root.rotation.z = -0.1; break;
    }
    [La, Ra] = this.arms; if (y < 0.7) y = 0.7; this.body.position.y = y;
  }
  dispose() { (this.torso.material as THREE.MeshStandardMaterial).map?.dispose(); this.mats.forEach((m) => m.dispose()); }
}

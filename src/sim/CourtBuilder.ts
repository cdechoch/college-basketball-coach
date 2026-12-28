/** Court physics (floor, glass, 16-sphere rims) and the matching Three.js scene. */
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ARC_R, BOARD, CORNER_X, FT_DIST, HALF_L, HALF_W, HOOP_Z, LANE_HALF } from './CourtGeometry';
import { RIM_HEIGHT, RIM_RADIUS } from './ShotMath';

export const RIM_SPHERES = 16; const TUBE = 0.0095;
/** Collision groups: ball 2, court 1, players 4. The ball meets players only when it is loose. */
export function buildCourtPhysics(R: typeof RAPIER_NS, world: RAPIER_NS.World) {
  const fixed = (x: number, y: number, z: number) => world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x, y, z));
  world.createCollider(R.ColliderDesc.cuboid(14, 0.1, 20).setRestitution(0.78).setFriction(0.6).setCollisionGroups(0x00010006), fixed(0, -0.1, 0));
  for (const s of [-1, 1]) {
    world.createCollider(R.ColliderDesc.cuboid(BOARD.w / 2, BOARD.h / 2, 0.02).setRestitution(0.62).setFriction(0.3).setCollisionGroups(0x00010002), fixed(0, BOARD.bottom + BOARD.h / 2, s * BOARD.z));
    const rim = fixed(0, RIM_HEIGHT, s * HOOP_Z); for (let i = 0; i < RIM_SPHERES; i++) { const a = (i / RIM_SPHERES) * Math.PI * 2; world.createCollider(R.ColliderDesc.ball(TUBE).setTranslation(Math.cos(a) * RIM_RADIUS, 0, Math.sin(a) * RIM_RADIUS).setRestitution(0.52).setFriction(0.4).setCollisionGroups(0x00010002), rim); }
  }
}

export interface CourtStyle { color: string; alt: string; name: string; mascot: string; conf: string; neutral?: string; /** An image from your own logo pack, painted at midcourt. */ logo?: string }
const lum = (h: string) => { const c = new THREE.Color(h); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; };
/** The whole floor is one painted canvas: planks, team-color lanes and aprons, lines and lettering. */
export function floorTexture(st: CourtStyle, size = 2048): THREE.CanvasTexture {
  const PAD = 2.1; const W = (HALF_W + PAD) * 2, L = (HALF_L + PAD) * 2; const k = size / L; const c = document.createElement('canvas'); c.width = size; c.height = Math.round(W * k); const g = c.getContext('2d')!; // canvas x runs along court length
  const X = (z: number) => (z + HALF_L + PAD) * k, Yy = (x: number) => (x + HALF_W + PAD) * k; const paint = st.color; const ink = lum(st.color) > 0.55 ? '#1a1a1a' : '#ffffff';
  g.fillStyle = '#c98f52'; g.fillRect(0, 0, c.width, c.height); const tones = ['#d39a5c', '#c98d50', '#d7a267', '#c48748', '#cf9556']; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); const ph = 0.075 * k;
  for (let y = 0; y < c.height; y += ph) { let x = -rnd() * 160; while (x < c.width) { const w = (0.9 + rnd() * 1.5) * k; g.fillStyle = tones[Math.floor(rnd() * tones.length)]; g.globalAlpha = 0.55 + rnd() * 0.4; g.fillRect(x, y, w - 1, ph - 0.6); x += w; } } g.globalAlpha = 1;
  g.fillStyle = paint; g.fillRect(0, 0, c.width, Yy(-HALF_W)); g.fillRect(0, Yy(HALF_W), c.width, c.height); g.fillRect(0, 0, X(-HALF_L), c.height); g.fillRect(X(HALF_L), 0, c.width, c.height);
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.055 * k; const line = (a: number, b: number, d: number, e: number) => { g.beginPath(); g.moveTo(X(a), Yy(b)); g.lineTo(X(d), Yy(e)); g.stroke(); }; const arc = (z: number, x: number, r: number, a0: number, a1: number, fill = false) => { g.beginPath(); g.arc(X(z), Yy(x), r * k, a0, a1); if (fill) g.fill(); else g.stroke(); };
  g.save(); g.globalAlpha = 0.92; g.fillStyle = paint; arc(0, 0, 1.83, 0, 7, true); g.restore();
  for (const s of [-1, 1]) {
    const base = s * HALF_L, hoop = s * HOOP_Z, ft = s * (HOOP_Z - FT_DIST); g.fillStyle = paint; g.globalAlpha = 0.94; g.fillRect(Math.min(X(base), X(ft)), Yy(-LANE_HALF), Math.abs(X(base) - X(ft)), LANE_HALF * 2 * k); g.globalAlpha = 1; g.strokeRect(Math.min(X(base), X(ft)), Yy(-LANE_HALF), Math.abs(X(base) - X(ft)), LANE_HALF * 2 * k);
    arc(ft, 0, 1.83, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); for (const o of [0.9, 1.75, 2.6, 3.45]) for (const q of [-1, 1]) line(hoop - s * (o - 0.4), q * LANE_HALF, hoop - s * (o - 0.4), q * (LANE_HALF + 0.22));
    const cz = Math.sqrt(ARC_R * ARC_R - CORNER_X * CORNER_X); line(base, -CORNER_X, hoop - s * cz, -CORNER_X); line(base, CORNER_X, hoop - s * cz, CORNER_X); const a = Math.atan2(CORNER_X, cz); if (s > 0) arc(hoop, 0, ARC_R, Math.PI - a, Math.PI + a); else arc(hoop, 0, ARC_R, -a, a); arc(hoop, 0, 1.22, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2);
    g.save(); g.translate(X(s * (HALF_L + 1.05)), Yy(0)); g.rotate(s > 0 ? Math.PI / 2 : -Math.PI / 2); g.fillStyle = ink; g.font = `700 ${1.35 * k}px "Helvetica Neue", Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const t = (s > 0 ? st.name : st.mascot).toUpperCase(); const w = g.measureText(t).width; const max = 12.5 * k; if (w > max) g.scale(max / w, 1); g.fillText(t, 0, 0.05 * k); g.restore();
    if (st.conf) { g.save(); g.translate(X(ft - s * 0) + s * 1.9 * k, Yy(0)); g.rotate(s > 0 ? Math.PI / 2 : -Math.PI / 2); g.fillStyle = ink; g.globalAlpha = 0.9; g.font = `700 ${0.62 * k}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const t2 = st.conf.toUpperCase(); const w2 = g.measureText(t2).width; if (w2 > 3 * k) g.scale((3 * k) / w2, 1); g.fillText(t2, 0, 0); g.restore(); }
  }
  g.strokeRect(X(-HALF_L), Yy(-HALF_W), (HALF_L * 2) * k, HALF_W * 2 * k); line(0, -HALF_W, 0, HALF_W); arc(0, 0, 1.83, 0, 7);
  g.save(); g.translate(X(0), Yy(0)); g.fillStyle = ink; g.font = `700 ${1.5 * k}px "Helvetica Neue", Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const m = (st.neutral ?? st.name).split(' ').map((x) => x[0]).join('').slice(0, 3).toUpperCase(); const mw = g.measureText(m).width; if (mw > 2.9 * k) g.scale((2.9 * k) / mw, 1); g.fillText(m, 0, 0.08 * k); g.restore();
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
  if (st.logo) { const im = new Image(); im.onload = () => { const r = 1.7 * k; g.save(); g.translate(X(0), Yy(0)); g.fillStyle = st.color; g.beginPath(); g.arc(0, 0, 1.8 * k, 0, 7); g.fill(); const f = (r * 1.62) / Math.max(im.width, im.height); g.drawImage(im, (-im.width * f) / 2, (-im.height * f) / 2, im.width * f, im.height * f); g.restore(); tx.needsUpdate = true; }; im.src = st.logo; }
  return tx;
}

export interface CourtScene { group: THREE.Group; nets: THREE.Mesh[]; /** Kicks a net when a ball drops through. */ ripple: (end: number) => void; tick: (dt: number) => void }
export function buildCourtScene(st: CourtStyle, quality: 'high' | 'low'): CourtScene {
  const group = new THREE.Group(); const PAD = 2.1; const tex = floorTexture(st, quality === 'high' ? 3072 : 2048); const floor = new THREE.Mesh(new THREE.PlaneGeometry((HALF_L + PAD) * 2, (HALF_W + PAD) * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.02 })); floor.rotation.x = -Math.PI / 2; floor.rotation.z = Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  const steel = new THREE.MeshStandardMaterial({ color: '#2a2d31', roughness: 0.5, metalness: 0.5 }), pad = new THREE.MeshStandardMaterial({ color: st.color, roughness: 0.8 }), orange = new THREE.MeshStandardMaterial({ color: '#e4521b', roughness: 0.4, metalness: 0.4, emissive: '#5a1a04' }), white = new THREE.MeshBasicMaterial({ color: '#ffffff' }); const nets: THREE.Mesh[] = []; const life = [0, 0]; const rest: Float32Array[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); const glass = new THREE.Mesh(new THREE.BoxGeometry(BOARD.w, BOARD.h, 0.03), new THREE.MeshPhysicalMaterial({ color: '#dfeaf0', transparent: true, opacity: 0.24, roughness: 0.06, depthWrite: false })); glass.position.set(0, BOARD.bottom + BOARD.h / 2, s * BOARD.z); e.add(glass);
    const bar = (w: number, h: number, x: number, y: number, m: THREE.Material = white, z = s * (BOARD.z - 0.02)) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), m); b.position.set(x, y, z); e.add(b); }; const T = BOARD.bottom + BOARD.h; bar(BOARD.w, 0.045, 0, T - 0.02); bar(BOARD.w, 0.06, 0, BOARD.bottom + 0.03, pad); for (const q of [-1, 1]) bar(0.045, BOARD.h, q * (BOARD.w / 2 - 0.02), BOARD.bottom + BOARD.h / 2);
    bar(0.61, 0.045, 0, RIM_HEIGHT + 0.46); bar(0.61, 0.045, 0, RIM_HEIGHT + 0.03); for (const q of [-1, 1]) bar(0.045, 0.45, q * 0.283, RIM_HEIGHT + 0.245);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_RADIUS, 0.014, 10, 40), orange); rim.rotation.x = Math.PI / 2; rim.position.set(0, RIM_HEIGHT, s * HOOP_Z); rim.castShadow = true; e.add(rim); const br = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.16), orange); br.position.set(0, RIM_HEIGHT - 0.01, s * (HOOP_Z + RIM_RADIUS + 0.07)); e.add(br);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.3), steel); arm.position.set(0, 3.1, s * (BOARD.z + 1.15)); arm.rotation.x = s * 0.18; e.add(arm); const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.1, 0.34), steel); post.position.set(0, 1.55, s * (BOARD.z + 2.3)); post.castShadow = true; e.add(post); const pd = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.95, 0.6), pad); pd.position.set(0, 1.0, s * (BOARD.z + 2.2)); pd.castShadow = true; e.add(pd); const foot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 1.7), pad); foot.position.set(0, 0.17, s * (BOARD.z + 3)); e.add(foot);
    const net = new THREE.Mesh(netGeometry(), new THREE.MeshBasicMaterial({ color: '#f7f7f4', side: THREE.DoubleSide, wireframe: false, vertexColors: false })); net.material = new THREE.LineBasicMaterial({ color: '#f7f7f4', transparent: true, opacity: 0.92 }) as unknown as THREE.MeshBasicMaterial; const lines = new THREE.LineSegments(net.geometry, net.material as unknown as THREE.LineBasicMaterial); lines.position.set(0, RIM_HEIGHT, s * HOOP_Z); e.add(lines); nets.push(lines as unknown as THREE.Mesh); rest.push((net.geometry.attributes.position.array as Float32Array).slice()); group.add(e);
  }
  return { group, nets, ripple: (end) => { life[end > 0 ? 1 : 0] = 1; }, tick: (dt) => nets.forEach((n, i) => { if (life[i] <= 0) return; life[i] = Math.max(0, life[i] - dt * 1.9); const p = n.geometry.attributes.position as THREE.BufferAttribute; const r = rest[i]; const l = life[i]; for (let q = 0; q < p.count; q++) { const y = r[q * 3 + 1]; const d = -y / 0.45; const w = 1 + Math.sin(l * 16 - d * 3) * 0.3 * d * l; p.setXYZ(q, r[q * 3] * w, y * (1 - Math.sin(l * 13) * 0.24 * l), r[q * 3 + 2] * w); } p.needsUpdate = true; }) };
}
/** Tapered diamond net drawn as line segments. */
function netGeometry(): THREE.BufferGeometry { const N = 12, R = 6; const at = (i: number, j: number) => { const t = j / R; const r = RIM_RADIUS * (1 - 0.46 * Math.pow(t, 0.75)); const a = ((i + (j % 2) * 0.5) / N) * Math.PI * 2; return [Math.cos(a) * r, -0.45 * t, Math.sin(a) * r]; }; const v: number[] = []; for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) { const p = at(i, j); v.push(...p, ...at(j % 2 ? i + 1 : i, j + 1), ...p, ...at(j % 2 ? i : i - 1, j + 1)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g; }

/** The people in the building: fans who sit, sway and jump up, and both benches. One draw call for each group. */
import * as THREE from 'three';
import fans from './assets/fans.json';

export interface Seat { x: number; y: number; z: number; /** Way he faces, in radians. */ r: number }
export interface Folk { shirt: string; skin: string; pants: string; hair: string; /** 0 never gets up, 1 first to his feet. */ keen: number }
const SKINS = ['#8d5a3a', '#c98e65', '#e0ac83', '#6f4329', '#f0c4a0', '#a8714a', '#573320']; const HAIRS = ['#17120f', '#241913', '#3a271b', '#6b4a2d', '#b08b55', '#8a8a86', '#17120f'];
export const anyone = (shirts: string[], rnd: () => number): Folk => ({ shirt: shirts[Math.floor(rnd() * shirts.length)], skin: SKINS[Math.floor(rnd() * SKINS.length)], pants: ['#1d2026', '#2a3242', '#3b3a38', '#5a5348'][Math.floor(rnd() * 4)], hair: HAIRS[Math.floor(rnd() * HAIRS.length)], keen: rnd() });
/** People on `seats`. `u.t` is time and `u.c` how loud the building is, 0 to 1. */
export function crowd(seats: Seat[], who: Folk[], detail: 'low' | 'high', light: number, u: { t: { value: number }; c: { value: number } }): THREE.InstancedMesh {
  const m = (fans as Record<string, { a: number[]; b: number[]; part: number[]; tri: number[] }>)[detail]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(m.a, (v) => v / 1000), 3)); g.setAttribute('aUp', new THREE.BufferAttribute(Float32Array.from(m.b, (v) => v / 1000), 3)); g.setAttribute('aPart', new THREE.BufferAttribute(Float32Array.from(m.part), 1)); g.setIndex(m.tri); g.computeVertexNormals();
  const n = seats.length; const col = (k: 'skin' | 'pants' | 'hair') => { const a = new Float32Array(n * 3); const c = new THREE.Color(); who.forEach((w, i) => { c.set(w[k]).multiplyScalar(light); a.set([c.r, c.g, c.b], i * 3); }); return new THREE.InstancedBufferAttribute(a, 3); }; g.setAttribute('iSkin', col('skin')); g.setAttribute('iPants', col('pants')); g.setAttribute('iHair', col('hair')); g.setAttribute('iKeen', new THREE.InstancedBufferAttribute(Float32Array.from(who, (w) => w.keen), 1));
  const mat = new THREE.MeshLambertMaterial(); mat.onBeforeCompile = (s) => {
    s.uniforms.uT = u.t; s.uniforms.uC = u.c; s.vertexShader = 'uniform float uT; uniform float uC; attribute vec3 aUp; attribute float aPart; attribute vec3 iSkin; attribute vec3 iPants; attribute vec3 iHair; attribute float iKeen;\n' + s.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb = aPart < 0.5 ? instanceColor.rgb : aPart < 1.5 ? iSkin : aPart < 2.5 ? iPants : aPart < 3.5 ? iHair : vec3(0.32);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n float ph = iKeen * 40.0; float up = smoothstep(0.0, 0.3, uC * 1.25 - (1.0 - iKeen) * 0.9); transformed = mix(position, aUp, up); transformed.y += up * max(0.0, sin(uT * 8.5 + ph)) * 0.13; float sway = (1.0 - up) * smoothstep(0.4, 1.3, position.y); transformed.x += sin(uT * 0.9 + ph) * 0.022 * sway; transformed.z += sin(uT * 0.6 + ph * 1.7) * 0.03 * sway;');
  };
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 1.5); const q = new THREE.InstancedMesh(g, mat, n); const M = new THREE.Matrix4(), S = new THREE.Matrix4(), c = new THREE.Color(); seats.forEach((s, i) => { const k = 0.92 + ((i * 7919) % 17) / 110; M.makeRotationY(s.r).setPosition(s.x, s.y, s.z).multiply(S.makeScale(k, k, k)); q.setMatrixAt(i, M); q.setColorAt(i, c.set(who[i].shirt).multiplyScalar(light)); }); q.computeBoundingSphere(); return q;
}
/** Folding chairs or arena seats behind and under everyone. */
export function chairs(seats: Seat[], color: string, back = 0.44): THREE.InstancedMesh {
  const g = new THREE.BufferGeometry(); const p: number[] = [], t: number[] = []; const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = p.length / 3; for (const [i, j, k] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) p.push(x + (i * w) / 2, y + (j * h) / 2, z + (k * d) / 2); for (const f of [0, 3, 2, 0, 2, 1, 4, 5, 6, 4, 6, 7, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]) t.push(b + f); }; box(0.46, 0.06, 0.42, 0, 0.42, 0.02); box(0.46, back, 0.05, 0, 0.44 + back / 2, -0.22); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(t); const flatG = g.toNonIndexed(); flatG.computeVertexNormals(); g.dispose();
  const q = new THREE.InstancedMesh(flatG, new THREE.MeshLambertMaterial({ color }), seats.length); const M = new THREE.Matrix4(); seats.forEach((s, i) => q.setMatrixAt(i, M.makeRotationY(s.r).setPosition(s.x, s.y, s.z))); q.computeBoundingSphere(); return q;
}

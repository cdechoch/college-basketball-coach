import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import rostersFile from '../src/data/rosters.json';
import { defaultTactics } from '../src/career/tactics';
import type { Pos } from '../src/data/types';
import { FullBasketballSim, initPhysics, type LiveTeam } from '../src/sim/FullBasketballSim';
import { compileTeam } from '../src/sim/HeadlessGame';
import { DUNKS, TIMING, airTime, ballPath, pickShot, type Read, type ShotKind } from '../src/sim/Moves';
import { ovrOf } from '../src/sim/ratings';
import { Animator, type Scene } from '../src/sim/rig/Animator';
import { body, motion, useRigAssets } from '../src/sim/rig/assets';
import { Skeleton34, part, shape } from '../src/sim/rig/BodyModel';
import type { Figure } from '../src/sim/rig/Figure';
import { NB, clip, newPose, sample } from '../src/sim/rig/Motion';
import { refStyle, styleOf } from '../src/sim/rig/Style';
import { HOOP_Z } from '../src/sim/CourtGeometry';

const file = (n: string) => { const b = readFileSync(new URL(`../src/sim/assets/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const live = (i: number): LiveTeam => { const ros = (rostersFile.rosters as any[][])[i]; return { name: `T${i}`, abbr: `T${i}`, color: '#112233', alt: '#ffffff', players: ros.map((p) => ({ name: p[0], num: p[2], ht: p[3], wt: p[4] })), team: compileTeam(ros.map((p) => { const r = (p[7] as string).match(/../g)!.map(Number); return { r, pos: p[1] as Pos, ovr: ovrOf(r, p[1]) }; }), defaultTactics()) }; };
/** A figure with a skeleton but nothing to draw. */
const bones = (who: LiveTeam['players'][number]) => { const style = styleOf(who); const f = { style, skel: new Skeleton34(style.build), G: new Float32Array(136), P: new Float32Array(102), grip: new Float32Array(2), finish() {}, pos(n: number) { return [f.P[n * 3], f.P[n * 3 + 1], f.P[n * 3 + 2]]; } }; return f as unknown as Figure; };
beforeAll(() => useRigAssets(file('body.bin'), file('motion.bin')));

describe('player bodies and motion', () => {
  it('has a complete body and clean captured clips', () => {
    expect(body.meta.bones.length).toBe(34); for (const k of ['skin', 'kit', 'hair'] as const) { const p = part(k); expect(Math.max(...p.tri.array)).toBeLessThan(p.meta.n); expect(Math.max(...p.low.array)).toBeLessThan(p.meta.n); expect(p.low.count).toBeLessThanOrEqual(p.tri.count); const w = p.wgt.array; for (let i = 0; i < p.meta.n; i++) expect(w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3]).toBe(255); }
    const P = newPose(); for (const n of Object.keys(motion.meta.clips)) for (const flip of ['', '~']) { const c = clip(n + flip); for (let t = 0; t <= c.dur + 0.2; t += 0.05) { sample(c, t, P); for (let i = 0; i < NB * 4; i += 4) expect(Math.hypot(P.q[i], P.q[i + 1], P.q[i + 2], P.q[i + 3])).toBeCloseTo(1, 3); expect(P.root[1]).toBeGreaterThan(0.05); expect(P.root[1]).toBeLessThan(1.35); } }
  });
  it('gives each player one look for life, and builds that fit his size', () => {
    const a = styleOf({ name: 'Marcus Hill', num: 3, ht: 74, wt: 185 }), b = styleOf({ name: 'Marcus Hill', num: 3, ht: 74, wt: 185 }); expect(a).toEqual(b); const big = styleOf({ name: 'Ty Stone', num: 50, ht: 84, wt: 270 }), slim = styleOf({ name: 'Ty Stone', num: 50, ht: 84, wt: 205 }); expect(big.build.m.bulk).toBeGreaterThan(0.3); expect(slim.build.m.lean).toBeGreaterThan(0.2);
    const top = (s: typeof a) => { const p = shape('skin', s.build); let y = 0; for (let i = 1; i < p.length; i += 3) y = Math.max(y, p[i]); return y; }; expect(top(a) / 0.0254).toBeGreaterThan(70); expect(top(a) / 0.0254).toBeLessThan(78); expect(top(big) / top(a)).toBeGreaterThan(1.1);
    const names = (rostersFile.rosters as any[][]).slice(0, 60).flat().map((p) => styleOf({ name: p[0], num: p[2], ht: p[3], wt: p[4] })); const share = (f: (s: typeof a) => boolean) => names.filter(f).length / names.length; expect(share((s) => s.ink.length > 0)).toBeGreaterThan(0.45); expect(share((s) => s.ink.length > 0)).toBeLessThan(0.7); expect(share((s) => s.sleeve[0] + s.sleeve[1] > 0)).toBeGreaterThan(0.2); expect(share((s) => s.band > 0)).toBeGreaterThan(0.08); expect(share((s) => s.lefty)).toBeLessThan(0.18); expect(refStyle(1).ink.length).toBe(0);
  });
  it('carries the ball from where it is to a real release point on every kind of shot', () => {
    for (const k of Object.keys(TIMING) as ShotKind[]) { const T = TIMING[k]; const from: [number, number, number] = [0.34, 0.5, 0.3]; const a = ballPath(k, T.take, T.rel, 0, from, [0, 0, 0]).slice(); a.forEach((v, i) => expect(v).toBeCloseTo(from[i], 2)); let prev = a; for (let t = 1 / 60; t <= T.rel; t += 1 / 60) { const p = ballPath(k, T.take, T.rel, t, from, [0, 0, 0]).slice(); expect(Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) * 60).toBeLessThan(16); expect(p[1]).toBeGreaterThan(0.3); prev = p; } expect(prev[1]).toBeGreaterThan(2); expect(prev[1]).toBeLessThan(2.6); }
    const r: Read = { dunk: false, d: 1.5, contest: 2, three: false, driving: true, speed: 4, big: false, ht: 76, x: 0.4, front: 1.5, hnd: 80, dnk: 90, cls: 80, thr: 80, roll: 0.5, roll2: 0.5 }; expect(DUNKS.has(pickShot({ ...r, dunk: true }))).toBe(true); expect(DUNKS.has(pickShot(r))).toBe(false); expect(['jumper', 'pullup', 'stepback']).toContain(pickShot({ ...r, d: 7.2, three: true }));
  });
  it('keeps hands on the ball, feet on the floor and joints moving at human speed', async () => {
    await initPhysics(); const sim = new FullBasketballSim(live(70), live(68), { seed: 5, neutral: false }); const men = sim.slots.map((s) => new Animator(bones(sim.teams[s.side].players[s.idx]), sim.teams[s.side].players[s.idx].name)); const who = sim.slots.map((s) => s.idx); const HAND = [9, 17]; let held = 0, far = 0, slams = 0, reach = 0, planted = 0, slid = 0, sunk = 0, n = 0; const prev: (Float32Array | null)[] = sim.slots.map(() => null); let fast = 0, steps = 0; const spots = new Map<object, number>();
    for (let f = 0; f < 60 * 420 && !sim.over; f++) {
      sim.step(); sim.events.length = sim.plays.length = 0; const b = sim.ballPos; sim.slots.forEach((s, i) => {
        if (who[i] !== s.idx) { who[i] = s.idx; const p = sim.teams[s.side].players[s.idx]; men[i] = new Animator(bones(p), p.name); prev[i] = null; } const an = men[i], fig = an.fig; const has = s === sim.hand && (sim.state === 'DRIBBLING' || sim.state === 'INBOUND' || sim.state === 'FREE_THROW') && sim.carried(s); const sc: Scene = { live: !['FREE_THROW', 'TIPOFF', 'DEAD', 'FINAL'].includes(sim.state), ball: [b.x, b.y, b.z], has, held: sim.state !== 'DRIBBLING' ? !sim.bouncing : sim.carrying === 'held', lift: FullBasketballSim.lift(s), defending: s.side !== sim.offense, foe: sim.slots[(1 - s.side) * 5 + s.spot], hoop: [0, 3.048, sim.dir(s.side) * HOOP_Z], state: sim.state, gone: !sim.loading(s), t: f / 60 }; an.update(s, sc, 1 / 60);
        for (let k = 0; k < NB * 4; k++) if (!Number.isFinite(an.q[k])) throw new Error(`Bad joint for ${s.pose} ${s.kind} ${s.move}`); const ankle = fig.skel.joint[12][1]; for (const j of [12, 20]) { n++; if (fig.P[j * 3 + 1] < ankle - 0.05 && s.move !== 'fall') sunk++; } const foot = (an as any).foot as { on: boolean; x: number; z: number }[]; foot.forEach((q, k) => { if (q.on) { planted++; const j = k ? 20 : 12; if (Math.hypot(fig.P[j * 3] - q.x, fig.P[j * 3 + 2] - q.z) > 0.04) slid++; } });
        const p = prev[i]; if (p) for (let j = 1; j < NB; j++) { const o = j * 4; const d = Math.abs(p[o] * an.q[o] + p[o + 1] * an.q[o + 1] + p[o + 2] * an.q[o + 2] + p[o + 3] * an.q[o + 3]); steps++; if (2 * Math.acos(Math.min(1, d)) * 60 > 27) fast++; } prev[i] = an.q.slice();
        const d = Math.min(...HAND.map((h) => Math.hypot(fig.P[h * 3] - an.ball[0], fig.P[h * 3 + 1] - an.ball[1], fig.P[h * 3 + 2] - an.ball[2]))); if ((has && sc.held && sim.state === 'DRIBBLING' && (sim as any).heldT > 0.3) || (sim.loading(s) && s.poseT > 0.15)) { held++; if (d > 0.3) far++; }
        if (sim.loading(s) && DUNKS.has(s.kind) && s.poseT > s.rel - 0.02) { slams++; if (d < 0.34) reach++; } });
      const w = (sim as any).wind; if (w?.gone && !spots.has(w)) spots.set(w, Math.hypot(w.h.x, w.h.z));
    }
    sim.dispose(); expect(held).toBeGreaterThan(300); expect(far / held).toBeLessThan(0.04); expect(sunk / n).toBeLessThan(0.01); expect(slid / planted).toBeLessThan(0.08); expect(fast / steps).toBeLessThan(0.001); if (slams) expect(reach / slams).toBeGreaterThan(0.6); console.log(`held ${held} far ${(far / held).toFixed(3)} sunk ${(sunk / n).toFixed(4)} slid ${(slid / planted).toFixed(3)} dunks ${slams} reached ${reach}`);
  }, 120000);
  it('jumps are as long as they are high', () => { expect(airTime(0.75)).toBeCloseTo(0.782, 2); expect(airTime(0.3)).toBeCloseTo(0.495, 2); });
});

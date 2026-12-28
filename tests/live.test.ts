import { describe, expect, it } from 'vitest';
import rostersFile from '../src/data/rosters.json';
import { FullBasketballSim, initPhysics, type LiveTeam } from '../src/sim/FullBasketballSim';
import { compileTeam } from '../src/sim/HeadlessGame';
import { ovrOf } from '../src/sim/ratings';
import { defaultTactics } from '../src/career/tactics';
import { STAT_N, type Pos } from '../src/data/types';

const live = (i: number, over = {}): LiveTeam => { const ros = (rostersFile.rosters as any[][])[i]; return { name: `T${i}`, abbr: `T${i}`, color: '#123', alt: '#fff', players: ros.map((p) => ({ name: p[0], num: p[2], ht: p[3] })), team: compileTeam(ros.map((p) => { const r = (p[7] as string).match(/../g)!.map(Number); return { r, pos: p[1] as Pos, ovr: ovrOf(r, p[1]) }; }), { ...defaultTactics(), ...over }) }; };
const N = Number(process.env.GAMES ?? 2);
describe('live 3D simulation', () => {
  it(`plays ${N} full games with believable numbers`, async () => {
    await initPhysics(); const tot = new Float64Array(STAT_N); let ms = 0, planned = 0, agree = 0, miss = 0, lucky = 0; const scores: string[] = []; const st: Record<string, number> = {}; const zone = { rim: [0, 0], mid: [0, 0], three: [0, 0] };
    for (let g = 0; g < N; g++) {
      const off = ['FIVE_OUT', 'HORNS', 'POST_UP', 'FOUR_OUT'][g % 4]; const sim = new FullBasketballSim(live((g * 37) % 365, { off }), live((g * 37 + 120) % 365, { def: ['MAN', 'ZONE_23', 'ZONE_32', 'MAN'][g % 4], press: g % 5 === 4 ? 3 : 1 }), { seed: g * 77 + 5, neutral: false }); const t = performance.now(); let n = 0;
      while (!sim.over && n++ < 400000) { sim.step(); if (n % 30 === 0) st[sim.state] = (st[sim.state] ?? 0) + 0.5; sim.events.length = 0; }
      ms += performance.now() - t; if (!sim.over) { const q = sim as any; console.log('STUCK', g, q.state, 'clock', q.clock, 'sc', q.shotClock, 'half', q.half, 'stateT', q.stateT, 'setT', q.setT, 'front', q.front, 'driving', q.driving, 'hand', q.hand && [q.hand.side, q.hand.spot, q.hand.x, q.hand.z, q.hand.tx, q.hand.tz], 'ball', q.ballPos, 'passT', q.passT, 'dead', !!q.dead, sim.feed.slice(0, 4)); } expect(sim.over).toBe(true); for (let i = 0; i < 30; i++) for (let k = 0; k < STAT_N; k++) tot[k] += sim.box[i * STAT_N + k]; let pts = [0, 0]; for (let i = 0; i < 30; i++) pts[i < 15 ? 0 : 1] += sim.box[i * STAT_N + 3]; expect(pts).toEqual(sim.score); scores.push(sim.score.join('-') + (sim.ot ? ' OT' : ''));
      for (const s of sim.shots) { const d = Math.hypot(s.x, s.z - 12.75); const z = s.three ? zone.three : d < 2.4 ? zone.rim : zone.mid; z[1]++; if (s.made) z[0]++; } planned += sim.aim.makes; agree += sim.aim.makesIn; miss += sim.aim.misses; lucky += sim.aim.missesIn; sim.dispose();
    }
    const per = (k: number) => tot[k] / (2 * N); const f = (v: number, d = 1) => v.toFixed(d);
    console.log(`${N} games, ${f(ms / N, 0)}ms each | ${scores.join(' ')}\nppg ${f(per(3))} poss ${f(per(5) - per(10) + per(15) + 0.44 * per(9))} fga ${f(per(5))} fg ${f(per(4) / per(5), 3)} 3pa ${f(per(7))} 3p ${f(per(6) / per(7), 3)} fta ${f(per(9))} ft ${f(per(8) / per(9), 3)} orb ${f(per(10))} drb ${f(per(11))} ast ${f(per(12))} stl ${f(per(13))} blk ${f(per(14))} tov ${f(per(15))} pf ${f(per(16))} min ${f(per(2) / 60, 0)}`);
    console.log(`aim: ${agree}/${planned} planned makes dropped, ${lucky}/${miss} planned misses rattled in`); expect(agree / planned).toBeGreaterThan(0.97); expect(lucky / miss).toBeLessThan(0.06);
    console.log('zones', Object.entries(zone).map(([k, v]) => `${k} ${v[1]} (${(v[0] / v[1]).toFixed(3)})`).join(', '), 'time in state', Object.entries(st).map(([k, v]) => `${k}:${(v / N).toFixed(0)}`).join(' '));
  }, 600000);
});

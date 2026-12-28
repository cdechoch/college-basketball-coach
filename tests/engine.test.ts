import { describe, expect, it } from 'vitest';
import teamsFile from '../src/data/teams365.json';
import rostersFile from '../src/data/rosters.json';
import seasonFile from '../src/data/season.json';
import { compileTeam, playGame, BOX, type SimTeam } from '../src/sim/HeadlessGame';
import { ovrOf } from '../src/sim/ratings';
import { randomTactics } from '../src/career/tactics';
import { Rng } from '../src/lib/rng';
import { STAT_N, type Pos } from '../src/data/types';

const teams = (rostersFile.rosters as any[][]).map((ros, i) => compileTeam(ros.map((p) => { const r = (p[7] as string).match(/../g)!.map(Number); return { r, pos: p[1] as Pos, ovr: ovrOf(r, p[1]) }; }), randomTactics(new Rng(i + 1))));
const T = teamsFile.teams as any[];

describe('headless engine', () => {
  it('produces realistic NCAA team averages', () => {
    const games = (seasonFile.games as number[][]).filter((g) => g[1] < 1000 && g[2] < 1000);
    const tot = new Float64Array(STAT_N); let n = 0, home = 0, ot = 0, hw = 0; const t0 = performance.now(); const marg = new Float64Array(365), cnt = new Float64Array(365);
    for (const g of games) { const r = playGame(teams[g[1]], teams[g[2]], n * 7919 + 13, !!(g[3] & 1)); for (let i = 0; i < 30; i++) for (let k = 0; k < STAT_N; k++) tot[k] += BOX[i * STAT_N + k]; if (!(g[3] & 1)) { home += r.hs - r.as; hw++; } marg[g[1]] += r.hs - r.as; marg[g[2]] -= r.hs - r.as; cnt[g[1]]++; cnt[g[2]]++; ot += r.ot ? 1 : 0; n++; }
    const ms = performance.now() - t0; const per = (k: number) => tot[k] / (2 * n);
    const poss = per(5) - per(10) + per(15) + 0.44 * per(9);
    console.log(`${n} games ${ms.toFixed(0)}ms`, { ppg: per(3).toFixed(1), poss: poss.toFixed(1), fg: (per(4) / per(5)).toFixed(3), tp: (per(6) / per(7)).toFixed(3), tpa: per(7).toFixed(1), fga: per(5).toFixed(1), two: ((per(4) - per(6)) / (per(5) - per(7))).toFixed(3), ft: (per(8) / per(9)).toFixed(3), fta: per(9).toFixed(1), orb: per(10).toFixed(1), drb: per(11).toFixed(1), ast: per(12).toFixed(1), stl: per(13).toFixed(1), blk: per(14).toFixed(1), tov: per(15).toFixed(1), pf: per(16).toFixed(1), hca: (home / hw).toFixed(1), ot: (ot / n).toFixed(3), min: (per(2) / 60).toFixed(0) });
    // Neutral round robin sample vs. the real-world rating
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < 365; i += 3) { let m = 0; const N = 40; for (let k = 0; k < N; k++) { const j = (i * 31 + k * 9 + 5) % 365; if (j === i) continue; const r = playGame(teams[i], teams[j], i * 1000 + k + 1, true); m += r.hs - r.as + T[j].rating; } xs.push(T[i].rating); ys.push(m / N); }
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length; let sxy = 0, sxx = 0, syy = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
    console.log('slope of sim margin on real rating', (sxy / sxx).toFixed(2), 'r', (sxy / Math.sqrt(sxx * syy)).toFixed(3));
    let sd = 0; const N = 600; for (let k = 0; k < N; k++) { const r = playGame(teams[100], teams[100 + 0] === teams[100] ? cloneTeam(100) : teams[100], k + 1, true); sd += (r.hs - r.as) ** 2; } console.log('margin sd, equal teams', Math.sqrt(sd / N).toFixed(1));
    expect(per(3)).toBeGreaterThan(68); expect(per(3)).toBeLessThan(82);
  });
  it('is deterministic for a seed', () => { const a = playGame(teams[0], teams[1], 42); const b = playGame(teams[0], teams[1], 42); expect(a).toEqual(b); });
});
function cloneTeam(i: number): SimTeam { const ros = (rostersFile.rosters as any[][])[i]; return compileTeam(ros.map((p) => { const r = (p[7] as string).match(/../g)!.map(Number); return { r, pos: p[1] as Pos, ovr: ovrOf(r, p[1]) }; }), randomTactics(new Rng(i + 1))); }

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONFS, TEAMS } from '../src/data/loader';
import { createGame } from '../src/career/newGame';
import { makeSchedule, nextPhase, playDay } from '../src/career/advance';
import { HARD_FLOOR, STAY, announceRealign, answerInvite, applyMembership, finishRealign, planRealign, playsFbs, sendAllHome, sendHome, standing, standingMoves, startRealign, stopper, strays, unknownNames, vetoAll, vetoMove } from '../src/career/realign';
import { CAP, POWER } from '../src/career/leagues';
import { pack, unpack } from '../src/career/save';
import { Rng } from '../src/lib/rng';
import type { GameState, Move } from '../src/career/types';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 }; const id = (n: string) => TEAMS.find((t) => t.name === n)!.id;
const make = (team = 'Holy Cross') => createGame({ path: 'open', start: 'today', name: 'Test Coach', age: 40, alma: '', attrs, tid: id(team), rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 }, seed: 1, now: new Date(2026, 11, 28) });
const count = (c: string) => TEAMS.filter((t) => t.conf === c).length;
let s: GameState; let start: number[]; const all: (Move & { seed: number; up2: number; gain: number })[] = []; const small: string[] = [];
const reset = (seed: number, uid = s.uid) => { s.uid = uid; s.seed = seed; s.season = 2027; s.conf = {}; s.moves = []; s.vetoes = {}; s.realign = null; s.mail = []; s.teams.forEach((t, i) => (t.prestige = start[i])); applyMembership(s); };
beforeAll(async () => {
  s = await make(); start = s.teams.map((t) => t.prestige);
  for (let seed = 1; seed <= 80; seed++) { reset(seed); const rng = new Rng(seed); for (let y = 0; y < 10; y++) { const last = new Map(s.moves!.map((v) => [v.tid, v.season] as const).reverse()); s.realign = planRealign(s); for (const v of s.realign.moves) all.push({ ...v, seed, up2: last.get(v.tid) ?? 0, gain: standing(s, v.to) - standing(s, v.from) }); finishRealign(s); for (const c of CONFS) if (count(c.id) < HARD_FLOOR || count(c.id) > CAP[c.id]) small.push(`${c.id} ${count(c.id)}`); s.season++; s.teams.forEach((t) => (t.prestige = Math.max(8, Math.min(95, t.prestige + rng.norm() * 3)))); } }
}, 240000); afterAll(() => applyMembership(null));

describe('realistic realignment over 80 careers of ten springs', () => {
  it('knows every school on its lists', () => expect(unknownNames()).toEqual([]));
  it('never moves a school down', () => { expect(all.length).toBeGreaterThan(800); expect(all.filter((v) => v.gain < 1)).toEqual([]); });
  it('keeps football where it belongs', () => { expect(all.filter((v) => POWER.has(v.to) && !playsFbs(v.tid))).toEqual([]); expect(all.filter((v) => v.to === 'BE' && playsFbs(v.tid))).toEqual([]); expect(all.filter((v) => v.to === 'P12' && !playsFbs(v.tid) && !['CA', 'AZ', 'NV', 'UT', 'OR', 'WA', 'ID', 'CO', 'NM'].includes(TEAMS[v.tid].state))).toEqual([]); });
  it('makes a school stay at least five seasons after it moves', () => expect(all.filter((v) => v.up2 && v.season - v.up2 < STAY)).toEqual([]));
  it('keeps every league at a workable size and leaves the Ivy League and the HBCU leagues alone', () => { expect(small).toEqual([]); expect(all.filter((v) => ['IVY', 'SWAC', 'MEAC'].includes(v.from) || ['IVY', 'SWAC', 'MEAC'].includes(v.to))).toEqual([]); });
  it('rules out the moves people complained about and favors the one they expected', () => {
    const to = (n: string) => new Set(all.filter((v) => v.tid === id(n)).map((v) => v.to)); expect([...to('Dayton')]).toEqual(['BE']); expect(to('Furman').has('P12')).toBe(false); expect([...to('North Carolina')].every((c) => c === 'SEC' || c === 'B1G')).toBe(true); expect(to('San Diego State').has('BE')).toBe(false); expect(to('Iona').has('AE')).toBe(false);
    const vcu = new Set(all.filter((v) => v.tid === id('VCU') && v.to === 'BE').map((v) => v.seed)).size; expect(vcu).toBeGreaterThan(40); expect(all.filter((v) => v.to === 'BE' && v.tid !== id('VCU')).length / 80).toBeLessThan(3);
  });
  it('has quiet springs, and waits for the television deals before the biggest leagues move', () => { const p = (a: number, b: number) => all.filter((v) => v.to === 'SEC' || v.to === 'B1G' || v.to === 'B12').filter((v) => v.season - 1 >= a && v.season - 1 <= b).length; expect(p(2027, 2028)).toBeLessThan(20); expect(p(2029, 2032)).toBeGreaterThan(80); expect(all.length / 800).toBeLessThan(3); });
});
describe('your veto', () => {
  const chain = () => { for (let seed = 1; seed < 400; seed++) { reset(seed); s.season = 2030; s.realign = planRealign(s); const r = s.realign; const kid = r.moves.find((v) => v.up != null); if (kid && r.moves.length > 2 && r.moves.some((v) => v.up == null && v.tid !== kid.up)) return { r, kid, root: r.moves.find((v) => v.tid === kid.up)! }; } throw new Error('no chain'); };
  it('stops a move and the replacements behind it, and can be taken back', () => {
    const { r, kid, root } = chain(); const n = standingMoves(r).length; vetoMove(s, root.tid); expect(stopper(r, root)).toBe(root.tid); expect(stopper(r, kid)).toBe(root.tid); expect(standingMoves(r).length).toBeLessThanOrEqual(n - 2); vetoMove(s, root.tid, false); expect(standingMoves(r).length).toBe(n);
    vetoMove(s, root.tid); const others = standingMoves(r).map((v) => v.tid); s.media!.news = []; announceRealign(s); expect(s.media!.news.flatMap((x) => x.tids)).not.toContain(root.tid); for (const v of standingMoves(r)) if (POWER.has(v.to) || v.to === 'BE') expect(s.media!.news.some((x) => x.tids.includes(v.tid))).toBe(true); finishRealign(s); expect(TEAMS[root.tid].conf).toBe(root.from); expect(TEAMS[kid.tid].conf).toBe(kid.from); for (const t of others) expect(s.moves!.some((v) => v.tid === t)).toBe(true); expect(s.moves!.some((v) => v.tid === root.tid)).toBe(false);
  });
  it('keeps a vetoed move off the table for five years', () => { reset(3); const v = id('VCU'); s.vetoes = { [`${v}>BE`]: 2027 }; let early = 0; for (let k = 0; k < 150; k++) { s.seed = k; s.season = 2027 + (k % 5); if (planRealign(s).moves.some((x) => x.tid === v && x.to === 'BE')) early++; } expect(early).toBe(0); s.season = 2032; let late = 0; for (let k = 0; k < 150; k++) { s.seed = k; if (planRealign(s).moves.some((x) => x.tid === v)) late++; } expect(late).toBeGreaterThan(5); });
  it('can block everything at once', () => { const { r } = chain(); vetoAll(s); expect(standingMoves(r)).toEqual([]); vetoAll(s, false); expect(standingMoves(r).length).toBe(r.moves.length); vetoAll(s); finishRealign(s); expect(TEAMS.every((t, i) => t.conf === (s.conf?.[i] ?? t.conf))).toBe(true); expect(s.moves).toEqual([]); });
  it('sends schools from old moves back to their real leagues', () => {
    reset(5); const put = (n: string, c: string) => { const t = id(n); s.moves!.unshift({ tid: t, from: TEAMS[t].conf, to: c, season: 2027, why: '' }); s.conf![t] = c; }; put('Dayton', 'B1G'); put('Furman', 'P12'); put('North Carolina', 'B12'); put('San Diego State', 'BE'); put('Iona', 'AE'); applyMembership(s); expect(TEAMS[id('Dayton')].conf).toBe('B1G'); s = unpack(pack(s)); applyMembership(s); startRealign(s); expect(strays(s).length).toBeGreaterThanOrEqual(4);
    expect(sendHome(s, id('Dayton'))).toBe(true); expect(strays(s)).not.toContain(id('Dayton')); sendAllHome(s); expect(strays(s)).toEqual([]); finishRealign(s); expect(TEAMS[id('Dayton')].conf).toBe('A10'); expect(TEAMS[id('Furman')].conf).toBe('SOC'); expect(TEAMS[id('North Carolina')].conf).toBe('ACC'); expect(TEAMS[id('San Diego State')].conf).toBe('P12'); expect(TEAMS[id('Iona')].conf).toBe('METRO'); expect([count('B1G'), count('AE'), count('ACC')]).toEqual([18, 9, 18]);
  });
});
describe('an invitation for your school', () => {
  it('comes to a strong program, and accepting or declining works', () => {
    let yes = 0, no = 0; for (let k = 1; k < 60; k++) { reset(k, id('VCU')); s.season = 2028; startRealign(s); const inv = s.realign!.invite; if (!inv) continue; expect(standing(s, inv.to)).toBeGreaterThan(standing(s, 'A10')); if (k % 2) { answerInvite(s, true); finishRealign(s); expect(TEAMS[s.uid].conf).toBe(inv.to); yes++; } else { answerInvite(s, false); finishRealign(s); expect(TEAMS[s.uid].conf).toBe('A10'); no++; } } expect(yes).toBeGreaterThan(3); expect(no).toBeGreaterThan(3); reset(1, id('Holy Cross'));
  });
});
describe('a season on a redrawn map', () => {
  it('schedules and finishes with leagues as small as seven and as large as twenty-two', async () => {
    const g = await make(); g.conf = {}; const to = (c: string, n: number, from: string[]) => { let k = TEAMS.filter((t) => (g.conf![t.id] ?? t.conf) === c).length; for (const t of TEAMS) { if (k >= n) break; if (t.id !== g.uid && from.includes(t.conf) && g.conf![t.id] == null) { g.conf![t.id] = c; k++; } } }; to('B1G', 22, ['BE']); to('SEC', 20, ['ACC']); to('CAA', 15, ['AE']); applyMembership(g); expect([count('BE'), count('AE'), count('B1G')]).toEqual([7, 7, 22]);
    while (g.phase === 'season') playDay(g); const { autoPortal } = await import('../src/career/offseason'); while ((g.phase as string) !== 'season') { if ((g.phase as string) === 'portal') autoPortal(g); nextPhase(g); applyMembership(g); } makeSchedule(g); for (const t of TEAMS) { const n = g.games.filter((x) => x.h === t.id || x.a === t.id).length; expect(n).toBeGreaterThan(24); expect(n).toBeLessThan(33); } while ((g.phase as string) === 'season') playDay(g); expect(g.ncaa!.champ).toBeGreaterThanOrEqual(0); expect(g.confT.every((c) => c.champ >= 0)).toBe(true); applyMembership(null);
  }, 240000);
});

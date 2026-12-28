import { beforeAll, describe, expect, it } from 'vitest';
import { TEAMS, importRecruits, importRosters } from '../src/data/loader';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { BASE_BUDGET, RETAIN, buildBudget, isPoached, recruitAsk, retentionAsk, stayChance, tierOf } from '../src/career/nil';
import { act, addToBoard, attendCamp, blocked, campField, classOf, recruit, setOffer, weeklyHours } from '../src/career/recruiting';
import { departures, enroll, setSupport } from '../src/career/offseason';
import { pack, unpack } from '../src/career/save';
import { isEligible } from '../src/career/league';
import { calculateShotProbability } from '../src/sim/ShotMath';
import { bonusState } from '../src/sim/GameRules';
import { Rng } from '../src/lib/rng';
import type { GameState, Player } from '../src/career/types';

const attrs = { training: 40, offense: 40, defense: 40, discipline: 40, scouting: 40, charisma: 40 }; const rules = { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 };
const id = (n: string) => TEAMS.find((t) => t.name === n)!.id; const make = (team: string, start: 'today' | 'next' | 'tipoff' = 'next') => createGame({ path: 'open', start, name: 'Test', age: 40, alma: '', attrs, tid: id(team), rules: { ...rules }, seed: 77, now: new Date(2026, 11, 27) });
let low: GameState, blue: GameState; beforeAll(async () => { low = await make('Jackson State'); blue = await make('Kansas'); }, 60000);
const man = (s: GameState, o: Partial<Player>): Player => ({ ...structuredClone(s.teams[s.uid].roster[0]), via: 'PORTAL', joined: s.season, floor: 0, rs: 0, st: new Array(17).fill(0), ...o });
const ppg = (n: number) => { const st = new Array(17).fill(0); st[0] = 30; st[2] = 30 * 1800; st[3] = 30 * n; return st; };

describe('NIL', () => {
  it('uses the tier budgets and retention table', () => {
    expect(BASE_BUDGET).toEqual([100, 200, 350, 500]); expect(RETAIN).toEqual([[15, 15, 10, 5], [30, 30, 25, 20], [55, 55, 50, 45], [85, 85, 80, 75]]); expect(tierOf(low, low.uid)).toBe(0); expect(tierOf(blue, blue.uid)).toBe(3);
    expect(retentionAsk(low, man(low, { ovr: 72 })).ask).toBe(15); expect(retentionAsk(blue, man(blue, { ovr: 86 })).ask).toBe(75); expect(retentionAsk(low, man(low, { ovr: 69 })).ask).toBe(0);
  });
  it('charges 1.5x for poaching targets and discounts loyalty and charisma', () => {
    const star = man(low, { ovr: 78, st: ppg(15) }); expect(isPoached(0, star)).toBe(true); expect(retentionAsk(low, star).ask).toBe(45); expect(isPoached(0, man(low, { ovr: 78, st: ppg(12) }))).toBe(false); expect(isPoached(3, man(low, { ovr: 95, st: ppg(25) }))).toBe(false);
    expect(retentionAsk(low, man(low, { ovr: 76, via: 'HS', joined: low.season - 1 })).ask).toBe(20); low.coach.attrs.charisma = 90; expect(retentionAsk(low, man(low, { ovr: 76 })).ask).toBe(25); low.coach.attrs.charisma = 40;
  });
  it('remembers the highest promise', () => { const p = man(low, { ovr: 72, floor: 28 }); expect(retentionAsk(low, p).ask).toBe(28); expect(stayChance(100, false)).toBe(1); expect(stayChance(80, true)).toBeLessThan(stayChance(80, false)); });
  it('prices recruits by stars, home state and early tracking', () => {
    const r = (o: object) => ({ ...recruit(low, low.season * 10000 + 400), kind: 'HS' as const, home: 'Reno, NV', ...o }); expect(recruitAsk(low, r({ stars: 2 }))).toBe(10); expect(recruitAsk(low, r({ stars: 1, home: 'Jackson, MS' }))).toBe(5); expect(recruitAsk(low, r({ stars: 3 }))).toBe(25); expect(recruitAsk(low, r({ stars: 3, cls: low.season }), low.uid, low.season - 1)).toBe(15); expect(recruitAsk(low, r({ stars: 4 }))).toBe(50); expect(recruitAsk(low, r({ stars: 5 }))).toBe(90); expect(recruitAsk(low, r({ stars: 3, kind: 'JUCO' }))).toBe(35); expect(recruitAsk(low, r({ stars: 4, kind: 'JUCO' }))).toBe(65);
  });
  it('adds performance bonuses', () => { const s = structuredClone(low); s.teams[s.uid].w = 20; s.teams[s.uid].l = 12; const b = buildBudget(s); expect(b.lines.find((l) => l[0] === 'Winning season')![1]).toBe(15); s.nil = b; expect(setSupport(s, 1)).toBe(true); expect(s.nil.total).toBe(b.total); });
});

describe('recruiting', () => {
  it('caps visits at two scout games and three home visits', () => {
    const s = structuredClone(low); s.hours = 999; const r = classOf(s, s.season).find((x) => x.stars === 2)!; addToBoard(s, r.id); act(s, r.id, 'scout'); act(s, r.id, 'scout'); for (let i = 0; i < 3; i++) act(s, r.id, 'home'); expect(blocked(s, r, 'scout')).toMatch(/limit/); expect(blocked(s, r, 'home')).toMatch(/limit/); expect(s.board[r.id].scout + s.board[r.id].home).toBe(5);
  });
  it('opens offers at 80% and punishes going back on a raise', () => { const s = structuredClone(low); s.hours = 999; const r = classOf(s, s.season).find((x) => x.stars === 1)!; const b = addToBoard(s, r.id); b.interest = 60; expect(blocked(s, r, 'offer')).toMatch(/80%/); b.interest = 85; expect(blocked(s, r, 'offer')).toBeNull(); setOffer(s, r.id, 180); const hi = b.interest; expect(b.floor).toBe(180); setOffer(s, r.id, 100); expect(b.interest).toBeLessThan(hi - 6); });
  it('keeps enrolled potential within one letter of the scouted grade', () => { const s = structuredClone(low); const rng = new Rng(4); let moved = 0; for (const r of classOf(s, s.season).slice(0, 400)) { const p = enroll(s, r, rng); expect(Math.abs(p.pot - r.pot)).toBeLessThanOrEqual(1); if (p.pot !== r.pot) moved++; } expect(moved).toBeGreaterThan(60); });
  it('reveals ten prospects at a camp', () => { const s = structuredClone(low); const f = campField(s, 'Advanced', s.campDays); expect(f.length).toBe(10); expect(new Set(f.map((x) => x.id)).size).toBe(10); attendCamp(s, f); expect(s.campDays).toBe(2); expect(f.every((r) => s.board[r.id].camp)).toBe(true); expect(weeklyHours(s)).toBeGreaterThan(60); });
});

describe('season rules', () => {
  it('tracks reclassifying programs', () => { expect(isEligible(id('West Georgia'), 2027)).toBe(false); expect(isEligible(id('West Georgia'), 2028)).toBe(true); expect(isEligible(id('Mercyhurst'), 2028)).toBe(false); expect(isEligible(id('Mercyhurst'), 2029)).toBe(true); expect(isEligible(id('New Haven'), 2029)).toBe(true); expect(isEligible(id('West Florida'), 2029)).toBe(false); expect(isEligible(id('West Florida'), 2030)).toBe(true); });
  it('sends stars to the draft and unhappy bench players to the portal only when those rules are on', () => {
    for (const on of [true, false]) { const s = structuredClone(low); s.rules.earlyDraft = s.rules.dealbreaker = on; const r = s.teams[s.uid].roster; Object.assign(r[0], { yr: 3, ovr: 85, st: ppg(19) }); const bench = ppg(3); bench[2] = 30 * 60 * 6; Object.assign(r[1], { yr: 2, ovr: 77, st: bench }); const names = [r[0].name, r[1].name]; departures(s); const left = s.off!.leaving.map((l) => l.name); expect(names.map((n) => left.includes(n))).toEqual([on, on]); }
  });
  it('uses college foul and shooting rules', () => { expect([bonusState(6), bonusState(7), bonusState(10)]).toEqual([0, 1, 2]); const f = (o: object) => calculateShotProbability({ rating: 75, distance: 7, contest: 2, ...o }); expect(f({})).toBeGreaterThan(f({ contest: 0.5 })); expect(f({})).toBeGreaterThan(f({ distance: 9 })); expect(f({})).toBeGreaterThan(f({ fatigue: 0.8 })); expect(f({})).toBeGreaterThan(f({ movement: 1 })); });
  it('round-trips a save, including mid-offseason', async () => {
    const s = await make('Kansas', 'today'); for (let i = 0; i < 5; i++) playDay(s); const back = unpack(pack(s)); expect(back.games).toEqual(s.games); expect(back.teams[3].roster.map((p) => p.ovr)).toEqual(s.teams[3].roster.map((p) => p.ovr)); playDay(s); playDay(back); expect(back.teams.map((t) => [t.w, t.l])).toEqual(s.teams.map((t) => [t.w, t.l]));
    let g = 0; while (s.phase === 'season' && g++ < 200) playDay(s); while (s.phase !== 'portal') nextPhase(s); const o = unpack(pack(s)); nextPhase(s); nextPhase(o); expect(o.teams[s.uid].roster.map((p) => p.name)).toEqual(s.teams[s.uid].roster.map((p) => p.name));
  }, 60000);
  it('rejects bad imports with a reason', () => { expect(importRosters({ nope: 1 }).ok).toBe(false); expect(importRosters([{ team: 'Nowhere Tech', name: 'A B' }]).message).toMatch(/Unknown teams/); expect(importRecruits([{ name: 'A' }]).ok).toBe(false); });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/loader';
import { STAT } from '../src/data/types';
import { createGame } from '../src/career/newGame';
import { awaitingSeed, bracketEntry, heldLive, holdLive, isPost, mySpot, nextPhase, playDay, playable, postLeft, postToday, simOne, userGame } from '../src/career/advance';
import { CAREER_ODDS, INJURIES, injure } from '../src/career/injuries';
import { DRAFT_LOCK, departures, draftOdds, maxYears } from '../src/career/offseason';
import { applyMembership } from '../src/career/realign';
import { recallBox } from '../src/career/league';
import { pack, unpack, upgrade } from '../src/career/save';
import { TEAM_STATS, leaders, rankLines, STAT_BY } from '../src/career/teamStats';
import { selectionDay } from '../src/career/calendar';
import { Rng } from '../src/lib/rng';
import type { GameState, Player, TourneyGame } from '../src/career/types';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 };
const make = (seed: number, team = 'Kansas') => createGame({ path: 'open', start: 'today', name: 'Test Coach', age: 40, alma: '', attrs, tid: TEAMS.find((t) => t.name === team)!.id, rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 }, seed, now: new Date(2026, 11, 28) });
const copy = (p: Player): Player => JSON.parse(JSON.stringify(p));
const brackets = (s: GameState): [1 | 2 | 3 | 5, string | undefined, TourneyGame[]][] => [...s.confT.map((c) => [1, c.conf, c.games] as [1, string, TourneyGame[]]), ...(s.ncaa ? [[2, undefined, s.ncaa.games] as [2, undefined, TourneyGame[]]] : []), ...(s.nit ? [[3, undefined, s.nit.games] as [3, undefined, TourneyGame[]]] : []), ...(s.crown ? [[5, undefined, s.crown.games] as [5, undefined, TourneyGame[]]] : [])];
const champs = (s: GameState) => ({ conf: s.confT.map((c) => [c.conf, c.champ]), ncaa: s.ncaa!.champ, nit: s.nit!.champ, crown: s.crown?.champ });
let day: GameState, one: GameState; const seen = { 1: 0, 2: 0, 3: 0, 5: 0 } as Record<number, number>; const missed: string[] = []; let early = '';
beforeAll(async () => {
  day = await make(21); one = await make(21); while (day.phase === 'season') playDay(day);
  // The second career plays every tournament game one at a time from the card.
  while (one.phase === 'season') {
    if (awaitingSeed(one) && !early) early = `${one.day}`;
    for (const [t, cf, games] of brackets(one)) for (const g of games) if (g.d === one.day && g.hs == null) { const e = bracketEntry(one, g, t, cf); if (!e || !playable(one, e) || !postToday(one).includes(e)) missed.push(`${t} ${cf} ${g.id} day ${g.d}`); }
    for (const g of postToday(one)) { seen[g.t]++; simOne(one, g); if (!heldLive(one, g) || playable(one, g)) missed.push('not held'); }
    playDay(one);
  }
}, 240000); afterAll(() => applyMembership(null));

describe('playing the postseason game by game', () => {
  it('puts every conference tournament, NCAA, NIT and Crown game on the card', () => {
    expect(missed).toEqual([]); const total = (t: number) => brackets(one).filter((b) => b[0] === t).reduce((a, b) => a + b[2].length, 0); for (const t of [1, 2, 3, 5]) { expect(total(t)).toBeGreaterThan(5); expect(seen[t]).toBe(total(t)); } expect(seen[2]).toBe(75); expect(seen[3]).toBe(23); expect(one.confT.length).toBe(32); expect(postLeft(one)).toBe(false);
  });
  it('gives the same season as playing whole days', () => { expect(champs(one)).toEqual(champs(day)); expect(one.teams.map((t) => [t.w, t.l])).toEqual(day.teams.map((t) => [t.w, t.l])); });
  it('keeps a box score for every tournament game', () => { const list = one.games.filter(isPost); expect(list.every((g) => recallBox(one, g))).toBe(true); });
  it('knows a conference tournament is coming before the bracket is drawn', () => expect(Number(early)).toBeGreaterThan(100));
  it('sends the winner of a watched game through, in all four events', async () => {
    const s = await make(22); const done = new Set<number>(); while (s.phase === 'season' && done.size < 4) {
      const g = postToday(s).find((x) => !done.has(x.t) && x.tg != null); if (!g) { playDay(s); continue; } const r = simOne(s, g); const homeWon = r.hs > r.as; const flip = { hs: r.as, as: r.hs, ot: r.ot, box: r.box.slice() }; holdLive(s, g, flip); const want = homeWon ? g.a : g.h; const src = brackets(s).find((b) => b[0] === g.t && b[1] === g.cf)![2]; const node = src.find((x) => x.id === g.tg)!; const spot = mySpot(s); void spot; playDay(s); expect(node.hs === flip.hs || node.hs === flip.as).toBe(true); const next = src.find((x) => x.from?.includes(node.id)); if (next) expect([next.a, next.b]).toContain(want); done.add(g.t);
    } expect([...done].sort()).toEqual([1, 2, 3, 5]);
  }, 240000);
  it('keeps early results through a refresh, and books them when the day is played', async () => {
    let s = await make(25); const reload = () => { s = unpack(JSON.parse(JSON.stringify(pack(s)))); applyMembership(s); }; let checked = 0;
    while (s.phase === 'season' && checked < 24) {
      const early = postToday(s).slice(0, 3); if (!early.length) { playDay(s); continue; } const want = early.map((g) => { const r = simOne(s, g); const flip = { hs: r.as, as: r.hs, ot: r.ot, box: r.box.slice() }; holdLive(s, g, flip); return { h: g.h, a: g.a, d: g.d, hs: flip.hs, as: flip.as }; });
      reload(); reload(); expect(s.held?.length).toBe(early.length); for (const w of want) { const g = postToday(s).find((x) => x.h === w.h && x.a === w.a && x.d === w.d)!; expect(heldLive(s, g)).toMatchObject({ hs: w.hs, as: w.as }); expect(playable(s, g)).toBe(false); }
      playDay(s); expect(s.held).toBeUndefined(); for (const w of want) { const g = s.games.find((x) => x.h === w.h && x.a === w.a && x.d === w.d)!; expect([g.hs, g.as]).toEqual([w.hs, w.as]); expect(recallBox(s, g)).toBeTruthy(); expect(heldLive(s, g)).toBeUndefined(); checked++; }
    } expect(checked).toBeGreaterThan(20);
  }, 240000);
  it('reaches your own conference tournament instead of skipping it', async () => { const s = await make(23, 'Duke'); let n = 0; while (s.phase === 'season' && s.day < selectionDay(s.season)) { const g = userGame(s); if (g?.t === 1) n++; playDay(s); } expect(n).toBeGreaterThan(0); }, 120000);
});
describe('the draft', () => {
  it('takes everyone rated 90 or better who has eligibility left', async () => {
    const s = await make(24); while (s.phase === 'season') playDay(s); while ((s.phase as string) !== 'staff') nextPhase(s);
    const T = s.teams; const mark: number[] = []; for (let i = 0; i < 40; i++) { const p = T[i * 9].roster[i % 8]; p.ovr = 90 + (i % 8); if (i % 5 === 0) p.sit = s.season; p.st[STAT.PTS] = i % 3 ? p.st[STAT.PTS] : 0; if (p.yr < maxYears(s)) mark.push(p.id); } T[s.uid].roster[0].ovr = 92; const mine = T[s.uid].roster[0]; mine.yr = 1; mark.push(mine.id); expect(mark.length).toBeGreaterThan(15); expect(draftOdds(mine, 0)).toBe(1); expect(DRAFT_LOCK).toBe(90);
    departures(s); const left = new Set(s.teams.flatMap((t) => t.roster).map((p) => p.id)); const portal = new Set(s.off!.portal.map((x) => x.p.id)); expect(mark.filter((id) => left.has(id) || portal.has(id))).toEqual([]); expect(s.off!.leaving.find((x) => x.pid === mine.id)!.why).toBe('draft'); expect(s.teams.flatMap((t) => t.roster).filter((p) => p.ovr >= 90)).toEqual([]);
  }, 120000);
});
describe('career-ending injuries', () => {
  it('are about one in four hundred of the worst injuries, and never come from the rest', () => {
    const base = day.teams[day.uid].roster[0]; let hit = 0, tries = 0; const rng = new Rng(77); INJURIES.forEach((x, k) => { const n = x.severe ? 2500 : 60; for (let i = 0; i < n; i++) { if (i % 50 === 0) { day.media = undefined; day.mail = []; } const p = copy(base); p.id = 9e6 + i; delete p.inj; injure(day, 5, p, k, rng, ''); if (x.severe) { tries++; if (p.inj!.career) hit++; } else expect(p.inj!.career).toBeUndefined(); } });
    expect(CAREER_ODDS).toBeLessThan(0.005); expect(hit / tries).toBeLessThan(0.004); expect(hit).toBeGreaterThan(0);
  }, 120000);
});
describe('team stats', () => {
  it('match the games played, and one team\'s points are another\'s points allowed', () => {
    for (const s of [day, one]) { s.teams.forEach((t, i) => { const g = s.games.filter((x) => x.hs != null && (x.h === i || x.a === i)); expect(t.bx!.o[0]).toBe(g.length); expect(t.bx!.n).toBe(g.length); expect(t.bx!.o[1]).toBe(g.reduce((a, x) => a + (x.h === i ? x.hs! : x.as!), 0)); expect(t.bx!.d[1]).toBe(g.reduce((a, x) => a + (x.h === i ? x.as! : x.hs!), 0)); }); }
  });
  it('ranks every team in every category, best first', () => {
    for (const d of TEAM_STATS) { const ids = leaders(day, d); expect(ids.length).toBe(365); const v = ids.map((i) => d.f(day.teams[i])); expect(v.every(Number.isFinite)).toBe(true); expect(d.low ? v[0] <= v[364] : v[0] >= v[364]).toBe(true); }
    const top = leaders(day, STAT_BY.get('oppg')!)[0]; const l = rankLines(day, top).find((x) => x.stat.id === 'oppg')!; expect([l.nat, l.of, l.conf]).toEqual([1, 365, 1]); const pace = STAT_BY.get('pace')!; const mean = day.teams.reduce((a, t) => a + pace.f(t), 0) / 365; expect(mean).toBeGreaterThan(62); expect(mean).toBeLessThan(76);
  });
  it('fill in for a career saved before they existed', () => {
    const s: GameState = { ...day, teams: day.teams.map((t) => ({ ...t, bx: undefined })) }; upgrade(s); const a = s.teams[s.uid].bx!, b = day.teams[day.uid].bx!; expect(a.o[0]).toBe(b.o[0]); expect(a.d[1]).toBe(b.d[1]); expect(a.n).toBe(0); expect(Math.abs(a.o[1] - b.o[1])).toBeLessThan(b.o[1] * 0.06); const l = rankLines(s, s.uid); expect(l.find((x) => x.stat.id === 'ppg')!.nat).toBeGreaterThan(0); expect(l.find((x) => x.stat.id === 'ofg')!.nat).toBe(0);
  });
  it('start over with the new season', async () => { const s = await make(25); while (s.phase === 'season') playDay(s); const { autoPortal } = await import('../src/career/offseason'); while ((s.phase as string) !== 'season') { if ((s.phase as string) === 'portal') autoPortal(s); nextPhase(s); } expect(s.teams.every((t) => t.bx!.o[0] === 0 && t.bx!.n === 0)).toBe(true); expect(rankLines(s, s.uid).find((l) => l.stat.id === 'ppg')!.nat).toBe(0); }, 180000);
});

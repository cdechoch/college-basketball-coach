import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import rostersFile from '../src/data/rosters.json';
import { existsSync, readFileSync } from 'node:fs';
import { CONFS, TEAMS } from '../src/data/loader';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { INJURIES, careFactor, durability, gamesLeftOn, injure, medicalRating, recover, sitting } from '../src/career/injuries';
import { landed, ruling } from '../src/career/transfers';
import { answerInvite, applyMembership, startRealign } from '../src/career/realign';
import { coachPost, canPost, isReal, media } from '../src/career/media';
import { pack, unpack } from '../src/career/save';
import { simTeam } from '../src/career/league';
import { defaultTactics } from '../src/career/tactics';
import { Rng } from '../src/lib/rng';
import { FullBasketballSim, initPhysics, type LiveTeam } from '../src/sim/FullBasketballSim';
import { compileTeam } from '../src/sim/HeadlessGame';
import { ovrOf } from '../src/sim/ratings';
import { compose } from '../src/broadcast/MusicDirector';
import type { Assistant, GameState, Player } from '../src/career/types';
import type { Pos } from '../src/data/types';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 };
const make = (seed: number) => createGame({ path: 'open', start: 'tipoff', name: 'Test Coach', age: 40, alma: '', attrs, tid: TEAMS.find((t) => t.name === 'Kansas')!.id, rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 }, seed, now: new Date(2026, 11, 28) });
let s: GameState; beforeAll(async () => { s = await make(3); }); afterAll(() => applyMembership(null));
const copy = (p: Player): Player => JSON.parse(JSON.stringify(p));

describe('medical staff', () => {
  it('heals faster and does less damage with a better staff', () => {
    expect(careFactor(95)).toBeLessThan(careFactor(20)); const keep = s.trainer; const staff = s.staff; const base = s.teams[s.uid].roster[0]; const run = (m: number) => { s.trainer = { id: 1, name: 'T', training: 0, scouting: 0, charisma: 0, medical: m, need: 0 } as Assistant; s.staff = []; let days = 0, lost = 0; for (let i = 0; i < 300; i++) { const p = copy(base); p.id = 9e6 + i; const o = p.ovr; injure(s, s.uid, p, 16, new Rng(i), ''); days += p.inj!.until - p.inj!.on; if (!p.inj!.career) recover(s, s.uid, p); lost += o - p.ovr; } return { days: days / 300, lost: lost / 300 }; };
    const good = run(95), bad = run(15); expect(medicalRating(s)).toBeLessThan(40); console.log({ good, bad }); expect(good.days).toBeLessThan(bad.days * 0.8); expect(good.lost).toBeLessThan(bad.lost); s.trainer = keep; s.staff = staff;
  });
  it('makes playing hurt cost more than resting, on average', () => {
    const base = s.teams[s.uid].roster[0]; const k = INJURIES.findIndex((x) => x.name === 'Knee tendinitis'); const run = (n: number) => { let r = 0, d = 0; for (let i = 0; i < 300; i++) { const p = copy(base); p.id = 9.1e6 + i; const o = p.ovr; const d0 = durability(p); injure(s, s.uid, p, k, new Rng(i), ''); p.inj!.games = n; if (n >= INJURIES[k].games) expect(gamesLeftOn(p)).toBe(0); recover(s, s.uid, p); r += o - p.ovr; d += d0 - durability(p); } return [r / 300, d / 300]; };
    const rest = run(0), play = run(12); console.log({ rest, play }); expect(rest).toEqual([0, 0]); expect(play[0]).toBeGreaterThan(0.3); expect(play[1]).toBeGreaterThan(1);
  });
  it('keeps a resting player off the floor and drops the rating of one who plays hurt', () => {
    const p = [...s.teams[s.uid].roster].sort((a, b) => b.ovr - a.ovr)[0]; injure(s, s.uid, p, 0, new Rng(1), ''); p.inj!.plan = 'rest'; expect(sitting(p)).toBe(true); p.inj!.plan = 'play'; expect(sitting(p)).toBe(false); expect(simTeam(s, s.uid)).toBeTruthy(); delete p.inj;
  });
});
describe('transfer rules', () => {
  const player = (yr: number, xf: number) => ({ ...copy(s.teams[5].roster[0]), id: 4242, yr, xf } as Player);
  it('gives one free move, then a year out', () => { s.teams[5].coachYears = 3; const p = player(2, 0); expect(ruling(s, p, 5).free).toBe(true); landed(s, p, 5); expect(p.xf).toBe(1); expect(p.sit).toBeUndefined(); p.yr = 3; const r = landed(s, p, 5); expect(r.free).toBe(false); expect(p.sit).toBe(s.season + 1); expect(sitting(p)).toBe(true); });
  it('waives the year for graduates and coaching changes', () => { expect(ruling(s, player(5, 2), 5).free).toBe(true); s.teams[5].coachYears = 0; expect(ruling(s, player(3, 1), 5).free).toBe(true); s.teams[5].coachYears = 3; });
  it('can be turned off', () => { s.rules.pcsa = false; expect(ruling(s, player(3, 3), 5).free).toBe(true); s.rules.pcsa = true; });
});
describe('realignment', () => {
  it('moves schools without breaking a league, and a save restores the map', async () => {
    const t = await make(8); let moved = 0; for (let y = 0; y < 3; y++) { while (t.phase === 'season') playDay(t); while ((t.phase as string) !== 'season') { if (t.phase === 'realign') { moved += t.realign!.moves.length; answerInvite(t, true); } if (t.phase === 'portal') (await import('../src/career/offseason')).autoPortal(t); nextPhase(t); } }
    const now = TEAMS.map((x) => x.conf); const text = pack(t); applyMembership(null); const back = unpack(text); applyMembership(back); expect(TEAMS.map((x) => x.conf)).toEqual(now); expect(back.moves?.length ?? 0).toBeGreaterThanOrEqual(moved); expect(new Set(now).size).toBe(CONFS.length); applyMembership(null); void startRealign;
  }, 120000);
});
describe('social', () => {
  it('lets the coach post once a day and never puts words in a real athlete\'s mouth', () => {
    if (canPost(s)) { coachPost(s, 'thank'); expect(canPost(s)).toBe(false); } const real = new Set(s.teams.flatMap((t) => t.roster).filter((p) => isReal(s, p)).map((p) => p.name)); expect(real.size).toBeGreaterThan(3000); for (let i = 0; i < 40; i++) playDay(s); const said = media(s).posts.filter((p) => p.kind === 'player'); expect(said.filter((p) => (p.pid ?? 0) < 9e6 && real.has(p.who)).map((p) => p.who)).toEqual([]);
  }, 60000);
});
const live = (i: number): LiveTeam => { const ros = (rostersFile.rosters as unknown[][][])[i]; return { name: `T${i}`, abbr: `T${i}`, color: '#123', alt: '#fff', players: ros.map((p) => ({ name: p[0] as string, num: p[2] as number, ht: p[3] as number })), team: compileTeam(ros.map((p) => { const r = (p[7] as string).match(/../g)!.map(Number); return { r, pos: p[1] as Pos, ovr: ovrOf(r, p[1] as Pos) }; }), defaultTactics()) }; };
describe('live substitutions', () => {
  it('puts the player you ask for on the floor at the next dead ball, and takes a hurt one off for good', async () => {
    await initPhysics(); const risks = [{ side: 1 as const, idx: 0, sec: 90, text: 'ankle' }]; const sim = new FullBasketballSim(live(3), live(40), { seed: 9, neutral: false, risks }); sim.autoSubs[0] = false; let n = 0; while (n++ < 3000) sim.step(); const on = () => sim.snapshot().on[0]; const start = [...on()]; const bench = sim.teams[0].players.findIndex((_, i) => !start.includes(i)); const out = start[2]; sim.queueSub(0, out, bench); n = 0; while (!on().includes(bench) && n++ < 60000) sim.step(); expect(on()).toContain(bench); expect(on()).not.toContain(out); const plays: string[] = []; n = 0; while (!sim.over && n++ < 400000) { sim.step(); for (const p of sim.plays.splice(0)) plays.push(p.type + (p.type === 'INJURY' ? p.player : '')); sim.events.length = 0; } expect(plays).toContain('INJURY0'); expect(plays).toContain('SUB'); expect(plays).toContain('TIMEOUT'); expect(plays).toContain('FINAL'); expect(sim.snapshot().on[1]).not.toContain(0); sim.dispose();
  }, 120000);
});
describe('music', () => {
  it.skipIf(!existsSync('public/audio/music/music.json'))('writes a different menu song each time', () => { const kits = JSON.parse(readFileSync('public/audio/music/music.json', 'utf8')).kits; const seen = new Set<string>(); let last = ''; const r = new Rng(5); for (let i = 0; i < 400; i++) { const song = compose(kits, 'menu', last, () => r.next()); last = song.kit; seen.add(JSON.stringify(song)); } expect(seen.size).toBeGreaterThan(395); });
});

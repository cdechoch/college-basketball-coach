import { describe, expect, it } from 'vitest';
import { TEAMS, loadRecruits, rosterNames } from '../src/data/loader';
import { CLASS_SIZE, generateClass } from '../src/data/generator';
import { autoPortal } from '../src/career/offseason';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { adoptProspects, realCount } from '../src/career/prospects';
import { act, addToBoard, classOf, suitors } from '../src/career/recruiting';
import { applyMembership } from '../src/career/realign';
import { pack, unpack } from '../src/career/save';
import type { GameState } from '../src/career/types';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 }; const at = (n: string) => TEAMS.find((t) => t.name === n)!.id;
const make = (seed: number, team = 'Kansas', start: 'today' | 'tipoff' = 'today', over: object = {}) => createGame({ path: 'open', start, name: 'Test Coach', age: 40, alma: '', attrs, tid: at(team), rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20, ...over }, seed, now: new Date(2027, 0, 2) });
const season = (s: GameState) => { while (s.phase === 'season') playDay(s); let g = 0; while ((s.phase as string) !== 'season' && g++ < 15) { if ((s.phase as string) === 'portal') autoPortal(s); nextPhase(s); } };

describe('real recruiting classes', () => {
  it('lists clean prospects with schools and fathers the game knows', async () => {
    const rows = await loadRecruits(); expect(rows.length).toBeGreaterThan(500); expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length); const names = new Set(TEAMS.map((t) => t.name));
    for (const r of rows) { expect(['PG', 'SG', 'SF', 'PF', 'C']).toContain(r.pos); expect(r.stars).toBeGreaterThanOrEqual(3); if (r.ht) expect(r.ht >= 66 && r.ht <= 90).toBe(true); if (r.wt) expect(r.wt >= 130 && r.wt <= 300).toBe(true); if (r.home) expect(r.home).toMatch(/^[A-Z].*, [A-Z]/); if (r.committed) expect(names.has(r.committed)).toBe(true); if (r.father) { expect(names.has(r.father.school)).toBe(true); expect(r.father.to).toBeGreaterThanOrEqual(r.father.from); } }
  });
  it('puts them in rank order, honors commitments and leaves the rest to be recruited', async () => {
    const s = await make(11); const c = classOf(s, 2027); expect(c[0]).toMatchObject({ name: 'Beckham Black', pos: 'PG', ht: 75, real: 1, stars: 5 }); expect(s.signed[c[0].id]).toBe(at('Texas')); expect(c.find((r) => r.name === 'Jalen Brown')).toBeUndefined();
    const real = c.filter((r) => r.real); expect(real.length).toBe(realCount(s, 2027)); expect(real.every((r) => r.to == null || s.signed[r.id] === r.to)).toBe(true); const open = real.filter((r) => r.to == null && s.signed[r.id] == null); expect(open.length).toBeGreaterThan(60); expect(open[0].name).toBe('Nasir Anderson');
    const mine = real.find((r) => r.to === s.uid)!; expect(s.commits.some((x) => x.id === mine.id)).toBe(true); expect(act(s, open[0].id, 'film')).toContain('Film is in'); expect(Math.max(...c.slice(0, 20).map((r) => r.ovr))).toBeLessThan(90); applyMembership(null);
  });
  it('makes a commitment hard to flip when you start on opening night', async () => {
    const s = await make(12, 'Kansas', 'tipoff'); const r = classOf(s, 2027)[0]; expect(s.signed[r.id]).toBeUndefined(); expect(suitors(s, r)[0]).toEqual({ tid: at('Texas'), v: 92 }); expect(s.commits.length).toBe(1); addToBoard(s, r.id); while (s.phase !== 'season') nextPhase(s); while (s.day < 30) playDay(s); expect(s.signed[r.id]).toBe(at('Texas')); applyMembership(null);
  });
  it('keeps true fathers for real prospects and invented ones for the rest', async () => {
    const s = await make(13); const jr = classOf(s, 2028).find((r) => r.name === 'Mateen Cleaves Jr.')!; expect(jr.kin).toEqual({ n: 'Mateen Cleaves', t: at('Michigan State'), r: 'player', y: [1997, 2000] }); expect(suitors(s, jr).length).toBe(4);
    for (const y of [2027, 2028, 2029, 2030, 2035]) expect(classOf(s, y).filter((r) => r.kin && !r.real).length).toBeGreaterThan(4); applyMembership(null);
  });
  it('generates every class after the real ones and never repeats a name in 120 years', async () => {
    const s = await make(14); const seen = new Set<string>([...(await rosterNames())]); const given = (await loadRecruits()).map((r) => r.name); for (const n of given) seen.add(n); const old = seen.size; let n = 0;
    for (let y = 2027; y < 2147; y++) { const c = classOf(s, y); expect(c.length).toBe(1000); expect(c.filter((r) => r.real).length).toBe(y < 2030 ? realCount(s, y) : 0); if (y > 2029) expect(c.some((r) => r.real)).toBe(false); for (const r of c) if (!r.real) { n++; seen.add(r.name); } } expect(seen.size).toBe(old + n); applyMembership(null);
  });
  it('plays on past the real classes with no name used twice', async () => {
    const s = await make(15, 'Duke'); const before = new Set(await rosterNames()); const ids = new Map<string, number>(); for (const r of await loadRecruits()) before.add(r.name); let real = 0;
    for (let y = 0; y < 5; y++) { season(s); for (const t of s.teams) for (const p of t.roster) { if (p.real) real++; if (before.has(p.name)) continue; expect(ids.get(p.name) ?? p.id, p.name).toBe(p.id); ids.set(p.name, p.id); } } expect(s.season).toBe(2032); expect(real).toBeGreaterThan(800); for (const m of s.mail) expect(given(s).has(m.from)).toBe(false); applyMembership(null);
  }, 120000);
  it('can be turned off', async () => { const s = await make(16, 'Kansas', 'today', { realRecruits: false }); expect(s.prospects).toEqual([]); expect(classOf(s, 2028).some((r) => r.real)).toBe(false); applyMembership(null); });
  it('joins a career saved before them without touching your board or anyone signed', async () => {
    const s = await make(17, 'Kansas', 'today', { realRecruits: false }); const j = JSON.parse(pack(s)); delete j.prospects; delete j.rules.realRecruits; const b = unpack(JSON.stringify(j)); const was = (y: number) => generateClass(y, b.seed, [], undefined).length; expect(was(2028)).toBe(1000);
    const keep = [classOf(b, 2028)[0], classOf(b, 2028)[3]]; keep.forEach((r) => addToBoard(b, r.id)); const signed = classOf(b, 2027).slice(0, 30).map((r) => r.name); await adoptProspects(b);
    expect(classOf(b, 2027).slice(0, 30).map((r) => r.name)).toEqual(signed); keep.forEach((r) => expect(classOf(b, 2028).find((x) => x.id === r.id)!.name).toBe(r.name)); expect(classOf(b, 2028)[1].name).toBe('Yann Kamagate'); expect(realCount(b, 2027)).toBe(0); expect(realCount(b, 2028)).toBe(244); expect(realCount(b, 2029)).toBe(25);
    for (const y of [2028, 2029, 2030, 2031]) { const c = classOf(b, y); expect(new Set(c.map((r) => r.name)).size).toBe(c.length); } const again = unpack(pack(b)); expect(classOf(again, 2028)[1].name).toBe('Yann Kamagate'); expect(CLASS_SIZE).toBe(820); applyMembership(null);
  });
});
const given = (s: GameState) => new Set((s.prospects ?? []).map((x) => x[2]));

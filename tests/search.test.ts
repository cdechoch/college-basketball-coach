import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEAMS } from '../src/data/loader';
import { createGame } from '../src/career/newGame';
import { applyMembership } from '../src/career/realign';
import { playDay } from '../src/career/advance';
import { findPlayers, near, plain, playerIndex, type Found, type Query } from '../src/career/playerSearch';
import { classOf, scouted } from '../src/career/recruiting';
import type { GameState } from '../src/career/types';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 }; let s: GameState; let index: Found[];
const find = (q: string, o: Partial<Query> = {}) => findPlayers(s, index, { q, group: 'all', pos: '', conf: '', sort: 'best', ...o });
beforeAll(async () => { s = await createGame({ path: 'open', start: 'today', name: 'T', age: 40, alma: '', attrs, tid: TEAMS.find((t) => t.name === 'Florida')!.id, rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 }, seed: 4, now: new Date(2026, 11, 28) }); playDay(s); index = playerIndex(s); }, 60000); afterAll(() => applyMembership(null));
describe('player search', () => {
  it('covers every roster player once and every recruiting class', () => { const n = s.teams.reduce((a, t) => a + t.roster.length, 0); expect(index.filter((x) => x.p && !x.portal).length).toBe(n); expect(new Set(index.filter((x) => x.p).map((x) => x.id)).size).toBe(n); expect(index.filter((x) => x.r).length).toBeGreaterThan(400); });
  it('puts a player first when you type his full name, in any order or style', () => {
    const count = new Map<string, number>(); for (const x of index) count.set(plain(x.name), (count.get(plain(x.name)) ?? 0) + 1);
    for (const x of index.filter((_, i) => i % 137 === 0)) { if (count.get(plain(x.name))! > 1) continue; const w = x.name.split(' '); for (const q of [x.name, x.name.toUpperCase(), plain(x.name), w.slice(1).concat(w[0]).join(' ')]) expect(find(q)[0].id).toBe(x.id); }
  });
  it('works from a few letters, a last name, or a name plus a school', () => { const p = s.teams[s.uid].roster[0]; const last = p.name.split(' ')[1]; expect(find(last).some((x) => x.id === p.id)).toBe(true); expect(find(p.name.slice(0, 4)).some((x) => x.id === p.id)).toBe(true); expect(find(`${last} florida`)[0].tid).toBe(s.uid); expect(find('florida', { group: 'college' }).slice(0, s.teams[s.uid].roster.length).filter((x) => x.tid === s.uid).length).toBeGreaterThan(9); });
  it('forgives one wrong letter only when nothing matches exactly', () => { expect(near('smith', 'smyth')).toBe(true); expect(near('smith', 'smiht')).toBe(true); expect(near('smith', 'smit')).toBe(true); expect(near('smith', 'smooth')).toBe(false); const p = index.find((x) => x.p && x.words[1]?.length > 7 && index.filter((y) => y.words.includes(x.words[1])).length === 1)!; const typo = `${p.words[0]} ${p.words[1].slice(0, 3)}q${p.words[1].slice(4)}`; expect(find(typo).some((x) => x.id === p.id)).toBe(true); expect(find('zzzzqqq')).toEqual([]); });
  it('filters and sorts', () => { expect(find('', { group: 'mine' }).length).toBe(s.teams[s.uid].roster.length); expect(find('', { pos: 'C', group: 'college' }).every((x) => x.p!.pos === 'C')).toBe(true); expect(find('', { conf: 'IVY', group: 'college' }).every((x) => TEAMS[x.tid].conf === 'IVY')).toBe(true); const o = find('', { sort: 'ovr', group: 'college' }).map((x) => x.p!.ovr); expect(o).toEqual([...o].sort((a, b) => b - a)); expect(find('', { group: 'recruits' }).every((x) => x.r)).toBe(true); });
  it('does not give away ratings you have not scouted', () => { const r = classOf(s, s.season)[0]; expect(scouted(s, r).ovr).toBeNull(); expect(index.find((x) => x.r?.id === r.id)!.ovr).toBeNull(); });
});

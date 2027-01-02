import { describe, expect, it } from 'vitest';
import { TEAMS, rosterNames } from '../src/data/loader';
import { STAT, STAT_N } from '../src/data/types';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { autoPortal } from '../src/career/offseason';
import { addUp, openTotals, packTotals, seasonLines, slash, teamAdvanced } from '../src/career/advanced';
import { REAL_COACH, careerRecord, coachHistory, fit, headOf, isRealCoach, schoolRecord, tree } from '../src/career/coaches';
import { classOf } from '../src/career/recruiting';
import { pack, unpack } from '../src/career/save';
import { lookOf } from '../src/career/look';
import { cells, matcher, readList } from '../src/components/photos';
import { applyMembership } from '../src/career/realign';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 }; const at = (n: string) => TEAMS.find((t) => t.name === n)!.id;
const make = (seed: number, team = 'Kansas') => createGame({ path: 'open', start: 'today', name: 'Test Coach', age: 40, alma: '', attrs, tid: at(team), rules: { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 }, seed, now: new Date(2026, 11, 31) });

describe('coaches', () => {
  it('knows the real head coach of every school', async () => {
    expect(Object.keys(REAL_COACH).length).toBe(365); const s = await make(3); for (const T of TEAMS) if (T.id !== s.uid) { const c = headOf(s, T.id)!; expect(c.name).toBe(REAL_COACH[T.espn].n); expect(isRealCoach(c)).toBe(true); expect(s.teams[T.id].coach).toBe(c.name); }
    const few = headOf(s, at('Gonzaga'))!; const d = REAL_COACH[TEAMS[at('Gonzaga')].espn]; const now = s.teams[at('Gonzaga')]; expect(careerRecord(s, few)).toMatchObject({ w: d.w + now.w, l: d.l + now.l, n: d.nc }); expect(schoolRecord(s, few).w).toBe(d.sw + now.w); expect((await coachHistory(few.k!))!.s.length).toBeGreaterThan(20);
  });
  it('favors a former player at the school he played for', async () => { const s = await make(4); const c = s.coaches!.find((x) => x.r === 'A')!; const base = fit({ ...c, alma: -1 }, 10); expect(fit({ ...c, alma: -1, pl: { t: 10, a: 2028, b: 2031, pos: 'PG', gp: 100, pts: 1000, ovr: 80 } }, 10) - base).toBeGreaterThanOrEqual(13); });
  it('fills benches with former players, keeps names unique and never repeats a storyline', async () => {
    const s = await make(8, 'Jackson State'); const real = new Set(await rosterNames()); const lines = new Set<string>(); let total = 0, shows = 0, kin = 0, id = 0, air = -1; const take = (t: string) => { total++; lines.add(t); expect(t).not.toMatch(/undefined|NaN|[{}[\]|]| \(\d+\)$/); };
    for (let y = 0; y < 8; y++) {
      while (s.phase === 'season') { playDay(s); const m = s.media!; for (const n of m.news) if (n.id > id && n.tag === 'feature') { take(n.head); take(n.body); } id = Math.max(id, ...m.news.map((n) => n.id)); const r = m.radio?.[0]; const k = r ? r.season * 1000 + r.day : -1; if (r && k > air) { air = k; shows++; for (const [who, t] of r.lines) if (who === 'Host') take(t); } }
      let g = 0; while ((s.phase as string) !== 'season' && g++ < 15) { if ((s.phase as string) === 'portal') autoPortal(s); nextPhase(s); }
      const seen = new Map<string, number>(); s.teams.forEach((t, i) => { if (i !== s.uid) { const c = headOf(s, i)!; expect(c.name).toBe(t.coach); if (c.pl) expect(s.season - 1 - c.born).toBeGreaterThanOrEqual(26); } for (const p of t.roster) { if (p.kin && !p.real) { kin++; expect(p.name).toMatch(/ (Jr\.|III|IV)$/); } if (!p.real && !real.has(p.name)) { expect(seen.has(p.name), p.name).toBe(false); seen.set(p.name, p.id); } } });
    }
    const ex = s.coaches!.filter((c) => c.pl); expect(ex.length).toBeGreaterThan(40); expect(ex.some((c) => c.r === 'H')).toBe(true); expect(ex.filter((c) => c.st.some((x) => x.t === c.pl!.t)).length / ex.length).toBeGreaterThan(0.2); expect(tree(s).every((c) => c.pl?.me || c.aide)).toBe(true); expect(kin).toBeGreaterThan(20); expect(shows).toBeGreaterThan(100); expect(total).toBeGreaterThan(1500); expect(lines.size).toBe(total);
    const names = new Set<string>(); let n = 0; for (let c = s.season; c < s.season + 3; c++) for (const r of classOf(s, c)) { n++; names.add(r.name); } expect(names.size).toBe(n); applyMembership(null);
  }, 120000);
  it('opens a career saved before coaches had pages', async () => {
    const s = await make(5); const old = JSON.parse(pack(s)); for (const k of ['coaches', 'names', 'sons', 'alum', 'arcs']) delete old[k]; const b = unpack(JSON.stringify(old)); expect(b.coaches!.length).toBeGreaterThan(700); b.teams.forEach((t, i) => { if (i !== b.uid) expect(headOf(b, i)!.name).toBe(t.coach); });
  });
});

describe('player numbers', () => {
  it('splits a team margin into box plus-minus and keeps totals', async () => {
    const s = await make(6); const t = s.teams[at('Duke')]; const a = teamAdvanced(s, at('Duke')); const mins = t.roster.reduce((x, p) => x + p.st[STAT.SEC], 0); const sum = t.roster.reduce((x, p) => x + (a.get(p.id)?.bpm ?? 0) * (p.st[STAT.SEC] / mins), 0) * 5; const weak = s.teams.reduce((lo, x, i) => (x.srs < s.teams[lo].srs ? i : lo), 0); const wa = teamAdvanced(s, weak); const wm = s.teams[weak].roster.reduce((x, p) => x + p.st[STAT.SEC], 0); const ws = s.teams[weak].roster.reduce((x, p) => x + (wa.get(p.id)?.bpm ?? 0) * (p.st[STAT.SEC] / wm), 0) * 5; expect(sum).toBeGreaterThan(10); expect(ws).toBeLessThan(-10);
    for (const v of a.values()) expect(v.bpm).toBeCloseTo(v.obpm + v.dbpm, 6);
    const line = Array.from({ length: STAT_N }, (_, i) => i * 7); line[STAT.SEC] = 61230; expect(openTotals(packTotals(line))![STAT.PTS]).toBe(line[STAT.PTS]); expect(Math.abs(openTotals(packTotals(line))![STAT.SEC] - 61230)).toBeLessThan(15); expect(openTotals('x')).toBeNull();
    const v = new Array(STAT_N).fill(0); v[STAT.FGM] = 5; v[STAT.FGA] = 10; v[STAT.TPM] = 2; v[STAT.TPA] = 5; expect(slash(v)).toBe('50.0/40.0/-'); expect(addUp([v, null, v])[STAT.FGA]).toBe(20); const p = t.roster.find((x) => x.st[0])!; expect(seasonLines(s, p, at('Duke'))[0].st).toBe(p.st);
  });
});

describe('portraits and photos', () => {
  it('gives a man one face for life and a son his father’s features', () => { const a = lookOf('Marcus Tillery', 'Tulsa, OK'); expect(lookOf('Marcus Tillery', 'Macon, GA')).toEqual(a); const son = lookOf('Marcus Tillery Jr.', '', { n: 'Marcus Tillery', t: 1, r: 'player', y: [2027, 2030] }); expect([son.jaw, son.nose, son.brow, son.eye]).toEqual([a.jaw, a.nose, a.brow, a.eye]); expect(Math.abs(son.tone - a.tone)).toBeLessThanOrEqual(1); });
  it('matches file names and lists to people', () => {
    const find = matcher([{ name: 'Tyran Stokes', tid: 1 }, { name: 'Nate Oats', tid: 2 }, { name: 'Caleb Williams', home: 'A', tid: 3 }, { name: 'Caleb Williams', home: 'B', tid: 4 }, { name: "Ja'Kobe Walter Jr.", tid: 5 }]);
    expect(find('Stokes_Tyran-2.jpg')[0].tid).toBe(1); expect(find('NateOats.jpg')[0].tid).toBe(2); expect(find('tyran-stokes.webp')[0].tid).toBe(1); expect(find('JaKobe Walter.png')[0].tid).toBe(5); expect(find('Caleb Williams.png').length).toBe(2); expect(find('somebody else.png')).toEqual([]);
    expect(cells('"Smith, Jr.",Duke,"a ""b"""')).toEqual(['Smith, Jr.', 'Duke', 'a "b"']); expect(readList('name,school,link\nTyran Stokes,Kansas,https://x.test/a.jpg\nNobody,,')).toEqual([{ name: 'Tyran Stokes', school: 'Kansas', link: 'https://x.test/a.jpg' }]); expect(readList('{"Nate Oats":"https://x.test/b.jpg"}')[0].name).toBe('Nate Oats');
  });
});

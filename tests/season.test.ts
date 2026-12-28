import { describe, expect, it } from 'vitest';
import { CONFS, TEAMS, loadRosters } from '../src/data/loader';
import { buildSchedule, runFullSeason } from '../src/sim/SeasonEngine';
import { compileTeam, playGame } from '../src/sim/HeadlessGame';
import { ovrOf } from '../src/sim/ratings';
import { buildBracket, buildConfTourney, selectField, simulateBracket } from '../src/sim/TournamentEngine';
import { ncaaDays } from '../src/career/calendar';
import { randomTactics } from '../src/career/tactics';
import { Rng } from '../src/lib/rng';

describe('season and tournament engines', async () => {
  const rosters = await loadRosters(true, 1);
  const mk = () => rosters.map((r, i) => compileTeam(r.map((p) => { const v = p[7].match(/../g)!.map(Number); return { r: v, pos: p[1], ovr: ovrOf(v, p[1]) }; }), randomTactics(new Rng(i + 5))));
  const teams = mk();
  it('has 365 teams in 32 conferences with the 2026-27 sizes', () => {
    expect(TEAMS.length).toBe(365); expect(CONFS.length).toBe(32); const n = (c: string) => TEAMS.filter((t) => t.conf === c).length;
    expect([n('B1G'), n('ACC'), n('B12'), n('SEC'), n('A10'), n('SBC'), n('MAC'), n('BE'), n('P12')]).toEqual([18, 18, 16, 16, 14, 14, 12, 11, 9]); expect(TEAMS.filter((t) => t.legacy).length).toBe(40);
  });
  it('schedules and plays a full season under 1.5 s', () => {
    const games = buildSchedule({ season: 2028, seed: 9, teams: TEAMS, confs: CONFS, prestige: TEAMS.map((t) => t.prestige) });
    const cnt = new Int16Array(365); for (const g of games) { cnt[g.h]++; cnt[g.a]++; } const perDay = new Set<string>(); let clash = 0; for (const g of games) for (const t of [g.h, g.a]) { const k = `${g.d}:${t}`; if (perDay.has(k)) clash++; perDay.add(k); }
    runFullSeason(teams, games.map((g) => ({ ...g })), 1); const run = runFullSeason(teams, games.map((g) => ({ ...g })), 2); const c2 = new Int16Array(365); for (const g of run.games) { c2[g.h]++; c2[g.a]++; }
    console.log(`${run.games.length} regular-season games in ${run.ms.toFixed(0)} ms; per team ${Math.min(...c2)}-${Math.max(...c2)}, clashes ${clash}`);
    expect(clash).toBe(0); expect(Math.max(...c2)).toBeLessThanOrEqual(32); expect(Math.min(...c2)).toBeGreaterThan(25); expect(run.ms).toBeLessThan(1500);
    // Postseason
    const cand = TEAMS.map((t) => ({ id: t.id, conf: t.conf, resume: run.margin[t.id] / c2[t.id] + t.prestige * 0.2, eligible: !t.eligibleFrom, wins: run.wins[t.id], losses: run.losses[t.id] })); let extra = 0; const champs = new Map<string, number>();
    const play = (a: number, b: number) => { extra++; return playGame(teams[a], teams[b], a * 999 + b * 7 + extra, true); };
    for (const c of CONFS) { const ids = cand.filter((x) => x.conf === c.id && x.eligible).sort((a, b) => b.resume - a.resume).map((x) => x.id); const t = buildConfTourney(c.id, c.id === 'IVY' ? ids.slice(0, 4) : ids, 120); expect(t.games.length).toBe(t.seeds.length - 1); champs.set(c.id, simulateBracket(t, play)); }
    const f = selectField(cand, champs); expect(f.autos.length).toBe(32); expect(f.atLarge.length).toBe(44); const b = buildBracket(f, ncaaDays(2028));
    expect(b.field.length).toBe(76); expect(new Set(b.field.map((x) => x.tid)).size).toBe(76); expect(b.games.length).toBe(75); expect(b.games.filter((g) => g.round === 0).length).toBe(12); expect(b.field.filter((x) => x.opening && x.auto).length).toBe(12); expect(b.field.filter((x) => x.opening && !x.auto).length).toBe(12);
    for (let r = 0; r < 4; r++) for (let s = 1; s <= 16; s++) expect(b.field.filter((x) => x.region === r && x.seed === s).length).toBeGreaterThan(0);
    simulateBracket(b, play); const top = b.field.filter((x) => x.seed === 1).map((x) => TEAMS[x.tid].name); console.log('1 seeds', top.join(', '), '| champion', TEAMS[b.champ].name, '| total games', run.games.length + extra);
  });
});

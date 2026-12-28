import { describe, expect, it } from 'vitest';
import { CONFS, TEAMS } from '../src/data/loader';
import { STAT } from '../src/data/types';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { runCheck } from './helpers';
import { act, classOf, recruit, addToBoard } from '../src/career/recruiting';
import { teamStrength, per } from '../src/career/league';
import { tierOf, retentionAsk } from '../src/career/nil';
import { label } from '../src/career/calendar';
import type { GameState } from '../src/career/types';
const attrs = { training: 40, offense: 40, defense: 40, discipline: 40, scouting: 40, charisma: 40 };
const rules = { earlyDraft: true, dealbreaker: true, fiveYear: false, realRosters: true, halfMin: 20 };
const tid = (n: string) => TEAMS.find((t) => t.name === n)!.id;
const snap = (s: GameState) => { const all = s.teams.flatMap((t) => t.roster.map((p) => p.ovr)); const by = [0, 1, 2, 3].map((k) => { const x = s.teams.map((t, i) => [tierOf(s, i), teamStrength(t)]).filter((q) => q[0] === k).map((q) => q[1]); return (x.reduce((a, b) => a + b, 0) / x.length).toFixed(1); }); return `n80 ${all.filter((o) => o >= 80).length} n85 ${all.filter((o) => o >= 85).length} n90 ${all.filter((o) => o >= 90).length} mean ${(all.reduce((a, b) => a + b, 0) / all.length).toFixed(1)} tiers ${by.join('/')}`; };

describe('career', () => {
  it('real-time start uses real records', async () => {
    const t0 = performance.now(); const s = await createGame({ path: 'open', start: 'today', name: 'Test Coach', age: 40, alma: 'Kansas', attrs, tid: tid('Miami'), rules, seed: 11, now: new Date(2026, 11, 27) }); const ms = performance.now() - t0;
    const m = s.teams[s.uid], il = s.teams[tid('Illinois')]; console.log(`start ${ms.toFixed(0)}ms day ${s.day} Miami ${m.w}-${m.l}, Illinois ${il.w}-${il.l} | AP ${s.ap.slice(0, 10).map((i) => TEAMS[i].name).join(', ')} | NET ${s.teams.map((t, i) => [t.net, i]).sort((a, b) => a[0] - b[0]).slice(0, 10).map((x) => TEAMS[x[1]].name).join(', ')}`);
    expect([il.w, il.l]).toEqual([11, 1]); expect([m.w, m.l]).toEqual([11, 3]); expect(s.day).toBe(56); expect(Object.keys(s.signed).length).toBeGreaterThan(300); runCheck(s);
    const t1 = performance.now(); let g = 0; while (s.phase === 'season' && g++ < 200) playDay(s); console.log(`rest of season ${(performance.now() - t1).toFixed(0)}ms`, TEAMS[s.ncaa!.champ].name, s.coach.hist, s.coach.goals.map((x) => `${x.text}:${x.done}`).join(' | '), 'xp', s.coach.xp);
    const lead = s.teams.flatMap((t, i) => t.roster.map((p) => [per(p, STAT.PTS), p.name, TEAMS[i].name, p.ovr] as const)).sort((a, b) => b[0] - a[0]).slice(0, 6); console.log(lead.map((x) => `${x[1]} (${x[2]}) ${x[0].toFixed(1)}`).join(', ')); expect(s.phase).toBe('review'); expect(s.ncaa!.field.length).toBe(76); runCheck(s);
  }, 60000);
  it('runs from 2027-28 for several seasons without drifting', async () => {
    const t0 = performance.now(); const s = await createGame({ path: 'career', start: 'next', name: 'Test Coach', age: 34, alma: 'Kansas', attrs, tid: tid('Jackson State'), rules, seed: 5, now: new Date(2026, 11, 27) }); console.log(`2027-28 start in ${(performance.now() - t0).toFixed(0)}ms`, label(s.season), s.phase, snap(s)); expect(s.season).toBe(2028); expect(s.phase).toBe('camps');
    for (let y = 0; y < Number(process.env.SEASONS ?? 4); y++) {
      runCheck(s); const srs = classOf(s, s.season).filter((r) => r.kind === 'HS' && r.stars >= 2 && r.stars <= 3).map((r) => { const b = addToBoard(s, r.id); return { id: r.id, i: b.interest }; }).sort((a, b) => b.i - a.i); srs.slice(14).forEach((x) => delete s.board[x.id]); for (const x of srs.slice(0, 5)) { s.board[x.id].pri = 3; act(s, x.id, 'home'); act(s, x.id, 'home'); act(s, x.id, 'campus'); }
      while (s.phase !== 'season') nextPhase(s); let g = 0; while (s.phase === 'season' && g++ < 200) { for (const [id, b] of Object.entries(s.board)) if (b.interest >= 80 && b.offer == null && s.signed[+id] == null) act(s, +id, 'offer', 100); playDay(s); }
      const h = s.coach.hist[s.coach.hist.length - 1]; const T = s.teams[s.uid]; const line = `${label(s.season)} ${TEAMS[s.uid].name} ${h.w}-${h.l} ${h.note} prestige ${T.prestige} str ${teamStrength(T).toFixed(1)} commits ${s.commits.map((c) => recruit(s, c.id).stars).join('')} sec ${s.coach.security.toFixed(0)} | champ ${TEAMS[s.ncaa!.champ].name} | ${snap(s)}`;
      while ((s.phase as string) !== 'camps') { nextPhase(s); if ((s.phase as string) === 'carousel') { const j = s.jobs.find((x) => x.rank === 1 && (s.fired || s.teams[x.tid].prestige > T.prestige + 8)); if (j) { const { takeJob } = await import('../src/career/coach'); takeJob(s, j.tid); } } if ((s.phase as string) === 'retention') { const x = s.teams[s.uid].roster.map((p) => retentionAsk(s, p).ask).reduce((a, b) => a + b, 0); console.log(line, `| NIL ${s.nil.total} ask ${x} jobs#1 ${s.jobs.filter((q) => q.rank === 1).length}/${s.jobs.length}`); } }
      expect(s.teams.every((t) => t.roster.length === 13)).toBe(true);
    }
    const n85 = s.teams.flatMap((t) => t.roster).filter((p) => p.ovr >= 85).length; expect(n85).toBeGreaterThan(3); expect(n85).toBeLessThan(110);
    console.log('json size', (JSON.stringify(s).length / 1e6).toFixed(2) + 'MB', CONFS.length); console.log('honors', s.honors.map((h) => TEAMS[h.champ].name).join(', '));
  }, 120000);
});

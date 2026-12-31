import { describe, expect, it } from 'vitest';
import { CONFS, TEAMS } from '../src/data/loader';
import { createGame } from '../src/career/newGame';
import { nextPhase, playDay } from '../src/career/advance';
import { autoPortal } from '../src/career/offseason';
import { answerInvite, applyMembership } from '../src/career/realign';
import { pack } from '../src/career/save';

const attrs = { training: 60, offense: 60, defense: 60, discipline: 60, scouting: 60, charisma: 60 };
const make = (seed: number, start: 'today' | 'tipoff' | 'next' = 'tipoff', over: object = {}) => createGame({ path: 'open', start, name: 'Test Coach', age: 40, alma: '', attrs, tid: TEAMS.find((t) => t.name === 'Kansas')!.id, rules: { earlyDraft: true, dealbreaker: true, fiveYear: true, realRosters: true, halfMin: 20, ...over }, seed, now: new Date(2026, 11, 28) });

describe('injuries, transfers, realignment, postseason and media over many seasons', () => {
  it('runs eight seasons with sane numbers and never repeats a line', async () => {
    const s = await make(11); const lines = new Set<string>(); let total = 0; let feed = 0; const seenPost = new Set<number>(); const seenNews = new Set<number>(); const rep: unknown[] = []; const t0 = performance.now();
    const sweep = () => { for (const p of s.media!.posts) { if (seenPost.has(p.id)) continue; seenPost.add(p.id); feed++; for (const x of [p.text, ...(p.replies ?? []).map((r) => r.text)]) { total++; lines.add(x); } } for (const n of s.media!.news) { if (seenNews.has(n.id)) continue; seenNews.add(n.id); total += 2; lines.add(n.head); lines.add(n.body); } };
    while (s.phase !== 'season') nextPhase(s);
    for (let y = 0; y < 8; y++) {
      let hurt = 0, missed = 0, careers = 0; const known = new Map<number, number>();
      while (s.phase === 'season') { playDay(s); sweep(); if (s.day % 3 === 0) s.teams.forEach((t) => t.roster.forEach((p) => { if (p.inj && known.get(p.id) !== p.inj.on) { known.set(p.id, p.inj.on); hurt++; missed += p.inj.until - p.inj.on; if (p.inj.career) careers++; } })); }
      expect(s.nit!.field.length).toBe(24); expect(s.crown!.field.length).toBe(8); expect(s.nit!.champ).toBeGreaterThanOrEqual(0); expect(s.crown!.champ).toBeGreaterThanOrEqual(0); expect(new Set([...s.nit!.field, ...s.crown!.field, ...s.ncaa!.field.map((f) => f.tid)]).size).toBe(108);
      let portal = 0, draft = 0, odd: Record<string, number> = {}, sit = 0, moves = 0; let g = 0;
      while (s.phase !== 'camps' && g++ < 14) { if (s.phase === 'portal') { portal = s.off!.portal.filter((x) => x.kind === 'PORTAL').length; autoPortal(s); } if (s.phase === 'realign') { moves = s.realign!.moves.length; answerInvite(s, true); } if (s.phase === 'training') for (const n of s.off!.national!) { odd[n.why] = (odd[n.why] ?? 0) + 1; if (n.why === 'draft') draft++; } nextPhase(s); sweep(); }
      sit = s.teams.reduce((a, t) => a + t.roster.filter((p) => p.sit != null).length, 0); const tops = s.teams.flatMap((t) => t.roster.map((p) => p.ovr)).sort((a, b) => b - a); const sizes = CONFS.map((c) => TEAMS.filter((t) => t.conf === c.id).length);
      rep.push({ y: s.season - 1, hurt, perTeam: +(hurt / 365).toFixed(1), avgDays: Math.round(missed / hurt), careers, portal, draft, odd, sit, moves, minConf: Math.min(...sizes), maxConf: Math.max(...sizes), top50: tops[49], median: tops[Math.floor(tops.length / 2)], teams13: s.teams.every((t) => t.roster.length === 13) });
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(6); expect(Math.max(...sizes)).toBeLessThanOrEqual(20); expect(s.teams.every((t) => t.roster.length === 13)).toBe(true);
      while (s.phase !== 'season') nextPhase(s);
    }
    console.log(rep.map((r) => JSON.stringify(r)).join('\n')); console.log({ total, unique: lines.size, feed, seenKB: s.media!.seen.length / 1024, saveKB: Math.round(pack(s).length / 1024), secs: Math.round((performance.now() - t0) / 1000) });
    const odd = [...lines].filter((x) => /undefined|NaN|null|[{}[\]|]|,,|\s[.,]|\(\)|, \.|(?<!the )\bNET[.,]|\s{2}| \(\d+\)$|\b(to|of|the|against|by|from|with|tell)[.!?]?$/.test(x)); console.log('odd lines', odd.length, odd.slice(0, 40)); expect(odd.length).toBeLessThan(total * 0.002);
    expect(lines.size).toBe(total); applyMembership(null);
  }, 240000);
});

/** Builds a full Division I schedule and plays it headlessly. */
import { Rng, hashSeed } from '../lib/rng';
import { selectionDay, tipDay } from '../career/calendar';
import type { ConferenceInfo, TeamInfo } from '../data/types';
import { playGame, type SimTeam } from './HeadlessGame';

export interface SchedGame { d: number; h: number; a: number; n: 0 | 1; c: 0 | 1; t: 0 | 1 | 2 | 3 | 4 | 5; ev?: string; hs?: number; as?: number; ot?: number }
export interface FixedGame { d: number; opp: number; site: 'H' | 'A' | 'N' }
export interface ScheduleOptions { season: number; seed: number; teams: TeamInfo[]; confs: ConferenceInfo[]; prestige: number[]; user?: number; fixed?: FixedGame[]; mte?: string | null }

/** Early-season neutral-site events. Eight teams, three days, bracket play. */
export const MTES: { name: string; where: string; tier: number }[] = [
  { name: 'Island Classic', where: 'Lahaina, HI', tier: 4 }, { name: 'Paradise Invitational', where: 'Nassau, Bahamas', tier: 4 }, { name: 'Desert Showcase', where: 'Las Vegas, NV', tier: 3 },
  { name: 'Gulf Coast Tip-Off', where: 'Fort Myers, FL', tier: 3 }, { name: 'Palmetto Classic', where: 'Charleston, SC', tier: 2 }, { name: 'River City Shootout', where: 'San Antonio, TX', tier: 2 },
  { name: 'Mountain Invitational', where: 'Boise, ID', tier: 1 }, { name: 'Peach State Classic', where: 'Savannah, GA', tier: 1 },
];
/** Dates open for non-conference games, as day numbers. Slots 7 to 9 are Thanksgiving week. */
export function nonconfSlots(season: number): number[] { const t = tipDay(season); return [0, 3, 5, 8, 12, 15, 18, 23, 24, 25, 30, 33, 37, 40, 44, 47].map((x) => x + t); }

/** Round-robin rounds by the circle method; the second lap flips home and away. */
export function confRounds(ids: number[], target: number, rng: Rng): [number, number][][] {
  const t = rng.shuffle(ids.slice()); if (t.length % 2) t.push(-1); const n = t.length; const laps: [number, number][][] = [];
  for (let r = 0; r < n - 1; r++) { const round: [number, number][] = []; for (let i = 0; i < n / 2; i++) { const a = t[i], b = t[n - 1 - i]; if (a >= 0 && b >= 0) round.push((r + i) % 2 ? [a, b] : [b, a]); } laps.push(round); t.splice(1, 0, t.pop()!); }
  const back = laps.map((r) => r.map(([a, b]) => [b, a] as [number, number])); const all = [...laps, ...rng.shuffle(back)];
  const per = ids.length % 2 ? Math.min(all.length, Math.round((target * ids.length) / (ids.length - 1))) : Math.min(all.length, target);
  return all.slice(0, per);
}
export const confTarget = (conf: string, tier: number, size: number) => (conf === 'IVY' ? 14 : Math.min(tier >= 2 ? 20 : 18, size === 18 ? 20 : 18, 2 * (size - 1)));

export function buildSchedule(o: ScheduleOptions): SchedGame[] {
  const rng = new Rng(hashSeed(o.seed, 'sched', o.season)); const games: SchedGame[] = []; const N = o.teams.length; const need = new Int16Array(N); const homes = new Int16Array(N); const met = new Set<number>(); const key = (a: number, b: number) => (a < b ? a * 1000 + b : b * 1000 + a);
  const ss = selectionDay(o.season);
  for (const c of o.confs) {
    const ids = o.teams.filter((t) => t.conf === c.id).map((t) => t.id); const target = confTarget(c.id, c.tier, ids.length); const rounds = confRounds(ids, target, rng); const last = c.tier >= 2 ? ss - 8 : ss - 15; const shift = rng.int(-1, 1);
    const slots: number[] = []; for (let k = 0; slots.length < rounds.length; k++) { slots.unshift(last - 7 * k); if (slots.length < rounds.length) slots.unshift(last - 7 * k - 3); }
    const cnt = new Map<number, number>();
    rounds.forEach((r, i) => r.forEach(([h, a]) => { const d = slots[i] + (i === rounds.length - 1 ? 0 : shift); games.push({ d, h, a, n: 0, c: 1, t: 0 }); cnt.set(h, (cnt.get(h) ?? 0) + 1); cnt.set(a, (cnt.get(a) ?? 0) + 1); met.add(key(h, a)); }));
    for (const id of ids) need[id] = Math.min(15, 32 - (cnt.get(id) ?? 0));
  }
  const slots = nonconfSlots(o.season); const busy = slots.map(() => new Uint8Array(N)); const conf = (i: number) => o.teams[i].conf;
  const put = (s: number, h: number, a: number, n: 0 | 1, t: 0 | 4 = 0, ev?: string) => { games.push({ d: slots[s], h, a, n, c: 0, t, ...(ev ? { ev } : {}) }); busy[s][h] = busy[s][a] = 1; need[h]--; need[a]--; if (!n) homes[h]++; met.add(key(h, a)); };
  for (const f of o.fixed ?? []) { const s = slots.indexOf(f.d); if (s < 0 || o.user == null || busy[s][f.opp]) continue; const u = o.user; if (f.site === 'A') put(s, f.opp, u, 0); else put(s, u, f.opp, f.site === 'N' ? 1 : 0); }
  // Multi-team events: day one is set here, later rounds follow the results.
  const taken = new Set<number>(); const u = o.user; const userEvent = u != null ? MTES.find((m) => m.name === o.mte) : undefined; if (u != null) { taken.add(u); for (const f of o.fixed ?? []) taken.add(f.opp); }
  for (const m of MTES) {
    const want = [0, 38, 54, 70, 84][m.tier]; const field: number[] = userEvent === m && u != null && !busy[7][u] ? [u] : []; const cs = new Set(field.map(conf));
    for (const t of o.teams.map((t) => t.id).sort((a, b) => Math.abs(o.prestige[a] - want) + hashSeed(o.seed, o.season, a) % 14 - (Math.abs(o.prestige[b] - want) + hashSeed(o.seed, o.season, b) % 14))) { if (field.length === 8) break; if (taken.has(t) || cs.has(conf(t)) || conf(t) === 'IVY') continue; field.push(t); cs.add(conf(t)); taken.add(t); }
    field.sort((a, b) => o.prestige[b] - o.prestige[a]); for (const [a, b] of [[0, 7], [3, 4], [2, 5], [1, 6]]) put(7, field[a], field[b], 1, 4, m.name);
    for (const t of field) { need[t] -= 2; busy[8][t] = busy[9][t] = 1; }
  }
  const order = o.teams.map((t) => t.id);
  for (const s of [0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 14, 15, 8]) {
    rng.shuffle(order); const queue = order.filter((t) => need[t] > 0 && !busy[s][t]).sort((a, b) => o.prestige[b] - o.prestige[a] + (rng.next() - 0.5) * 30);
    for (const h of queue) {
      if (busy[s][h] || need[h] <= 0 || (h !== u && need[h] < 13 - s && rng.chance(0.12))) continue; const p = o.prestige[h]; const style = rng.next(); let best = -1, bv = -1e9;
      for (const a of queue) { if (a === h || busy[s][a] || need[a] <= 0 || conf(a) === conf(h) || met.has(key(a, h))) continue; const gap = p - o.prestige[a]; const fit = style < 0.52 ? -Math.abs(gap - 32) : -Math.abs(gap) * 1.2; const v = fit + rng.next() * 26 + need[a] * 2; if (v > bv) { bv = v; best = a; } }
      if (best < 0) continue; const neutral = style > 0.52 && p > 55 && rng.chance(0.16); const gap = p - o.prestige[best]; const hostIsH = gap > 12 ? rng.chance(0.94) : gap < -12 ? rng.chance(0.06) : homes[h] <= homes[best];
      put(s, hostIsH ? h : best, hostIsH ? best : h, neutral ? 1 : 0);
    }
  }
  return games.sort((a, b) => a.d - b.d);
}

/** Adds the next day of each event once today's games are final. */
export function nextEventGames(today: SchedGame[], day: number): SchedGame[] {
  const out: SchedGame[] = []; const by = new Map<string, SchedGame[]>(); for (const g of today) if (g.t === 4 && g.ev && g.hs != null) { const k = g.ev.split(' · ')[0]; (by.get(k) ?? by.set(k, []).get(k)!).push(g); }
  const W = (g: SchedGame) => (g.hs! > g.as! ? g.h : g.a), L = (g: SchedGame) => (g.hs! > g.as! ? g.a : g.h);
  for (const [ev, gs] of by) {
    if (gs.length !== 4) continue; const stage = gs[0].ev!.includes('·') ? 2 : 1; const mk = (h: number, a: number, tag: string) => out.push({ d: day + 1, h, a, n: 1, c: 0, t: 4, ev: `${ev} · ${tag}` });
    if (stage === 1) { mk(W(gs[0]), W(gs[1]), 'Semifinal'); mk(W(gs[2]), W(gs[3]), 'Semifinal'); mk(L(gs[0]), L(gs[1]), 'Consolation'); mk(L(gs[2]), L(gs[3]), 'Consolation'); }
    else if (gs[0].ev!.endsWith('Semifinal')) { mk(W(gs[0]), W(gs[1]), 'Championship'); mk(L(gs[0]), L(gs[1]), 'Third place'); mk(W(gs[2]), W(gs[3]), 'Fifth place'); mk(L(gs[2]), L(gs[3]), 'Seventh place'); }
  }
  return out;
}

export interface SeasonRun { games: SchedGame[]; ms: number; wins: Int16Array; losses: Int16Array; margin: Float64Array }
/** Plays every scheduled game in one pass. About 6,000 games in well under 1.5 seconds. */
export function runFullSeason(teams: SimTeam[], games: SchedGame[], seed = 1): SeasonRun {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()); const t0 = now(); const wins = new Int16Array(teams.length), losses = new Int16Array(teams.length), margin = new Float64Array(teams.length); const all = games.slice();
  for (let i = 0; i < all.length; i++) {
    const g = all[i]; const r = playGame(teams[g.h], teams[g.a], hashSeed(seed, g.d, g.h, g.a) | 1, !!g.n); g.hs = r.hs; g.as = r.as; const hw = r.hs > r.as; wins[hw ? g.h : g.a]++; losses[hw ? g.a : g.h]++; margin[g.h] += r.hs - r.as; margin[g.a] -= r.hs - r.as;
    if (g.t === 4 && (i === all.length - 1 || all[i + 1].d !== g.d)) { const nx = nextEventGames(all.filter((x) => x.d === g.d), g.d); if (nx.length) { const at = all.findIndex((x) => x.d > g.d + 0 && x.d >= g.d + 1); all.splice(at < 0 ? all.length : at, 0, ...nx); } }
  }
  return { games: all, ms: now() - t0, wins, losses, margin };
}

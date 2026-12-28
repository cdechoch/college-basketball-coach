/** NIL economy: tiers, budgets, retention prices, recruit and portal prices. */
import { CONF, TEAMS } from '../data/loader';
import { STAT } from '../data/types';
import { closeness, stateOf } from '../data/names';
import type { Recruit } from '../data/generator';
import { clamp } from '../lib/rng';
import { per } from './league';
import type { GameState, NilState, Player } from './types';

export type Tier = 0 | 1 | 2 | 3;
export const TIER_NAMES = ['Low-major', 'Mid-major', 'High-major', 'Blue blood'];
export const BASE_BUDGET = [100, 200, 350, 500];
/** Rows: 70-74, 75-79, 80-84, 85+. Columns follow the tier order. */
export const RETAIN = [[15, 15, 10, 5], [30, 30, 25, 20], [55, 55, 50, 45], [85, 85, 80, 75]];
export const MAX_PORTAL = [2, 2, 3, 3];
export const BONUS = { winning: 15, title: 25, bid: 30, round: 15, allConf: 10 };
export const SUPPORT = [{ name: 'None', cost: 0, cut: 0 }, { name: 'Bronze', cost: 8, cut: 2 }, { name: 'Silver', cost: 16, cut: 4 }, { name: 'Gold', cost: 28, cut: 6 }, { name: 'Platinum', cost: 42, cut: 8 }];

let blue: Set<number> = new Set(); let blueKey = '';
/** Top ten in prestige are blue bloods; power leagues are never below high-major. */
export function tierOf(s: GameState, tid: number): Tier {
  const k = `${s.id}:${s.season}:${s.phase}`; if (blueKey !== k) { blueKey = k; blue = new Set(s.teams.map((t, i) => [t.prestige, i]).sort((a, b) => b[0] - a[0]).slice(0, 10).map((x) => x[1])); }
  if (blue.has(tid)) return 3; const p = s.teams[tid].prestige; const c = CONF.get(TEAMS[tid].conf)!.tier; return c === 3 || p >= 72 ? 2 : p >= 50 || (c === 2 && p >= 42) ? 1 : 0;
}
export const invalidateTiers = () => { blueKey = ''; };

export function isPoached(tier: Tier, p: Player): boolean {
  const ppg = per(p, STAT.PTS); if (tier === 0) return p.ovr >= 78 && ppg >= 14; if (tier === 1) return p.ovr >= 81 && ppg >= 16; if (tier === 2) return p.ovr >= 84; return false;
}
export interface Ask { base: number; notes: string[]; ask: number; poach: boolean }
/** What a returning player expects before you make an offer. */
export function retentionAsk(s: GameState, p: Player): Ask {
  const tier = tierOf(s, s.uid); const row = p.ovr >= 85 ? 3 : p.ovr >= 80 ? 2 : p.ovr >= 75 ? 1 : p.ovr >= 70 ? 0 : -1; const notes: string[] = [];
  if (row < 0) { const rs = p.rs > 0 && p.pot >= 3 && p.yr <= 2; if (rs) notes.push('Redshirt with upside'); return { base: 0, notes, ask: Math.max(rs ? 5 : 0, p.floor), poach: false }; }
  const base = RETAIN[row][tier]; let v = base; const poach = isPoached(tier, p); if (poach) { v *= 1.5; notes.push(tier === 2 ? 'NBA interest, 1.5x' : 'Poaching target, 1.5x'); }
  if (p.via === 'HS' && s.season - p.joined >= 1) { v -= 10; notes.push('Loyalty, -10'); }
  if (s.coach.attrs.charisma >= 86) { v -= 5; notes.push('Coach charisma, -5'); }
  const cut = SUPPORT[s.nil.support].cut; if (cut) { v -= cut; notes.push(`${SUPPORT[s.nil.support].name} support staff, -${cut}`); }
  v = Math.max(0, Math.round(v)); if (p.floor > v) { notes.push(`Promised ${p.floor} before`); v = p.floor; }
  return { base, notes, ask: v, poach };
}
/** Odds he stays at a given percent of his ask. */
export function stayChance(pct: number, floorTrap: boolean): number { const p = pct >= 100 ? 1 : pct >= 40 ? 0.05 + ((pct - 40) / 60) * 0.8 : 0; return clamp(p - (floorTrap && pct < 100 ? 0.25 : 0), 0, 1); }

export function recruitAsk(s: GameState, r: Recruit, tid = s.uid, since?: number): number {
  if (r.kind !== 'HS') return r.stars >= 4 ? 65 : 35; const home = closeness(stateOf(r.home), TEAMS[tid].state) === 2;
  if (r.stars <= 2) return home ? 5 : 10; if (r.stars === 3) return since != null && since < r.cls ? 15 : 25; return r.stars === 4 ? 50 : 90;
}
export const portalStars = (ovr: number) => (ovr >= 76 ? 4 : ovr >= 68 ? 3 : 2);
export const portalAsk = (stars: number) => (stars >= 4 ? 65 : 35);

/** Next year's pool as it stands, used to price promises made during the season. */
export function forwardPool(s: GameState): number { return Math.round((BASE_BUDGET[tierOf(s, s.uid)] * (100 - s.nil.split)) / 100) + Math.round(BASE_BUDGET[tierOf(s, s.uid)] * 0.12); }
export function promised(s: GameState): number {
  let v = s.commits.filter((c) => c.season === s.season).reduce((a, c) => a + c.cost, 0); const done = new Set(s.commits.map((c) => c.id));
  for (const [id, b] of Object.entries(s.board)) if (b.offer != null && !done.has(+id) && s.signed[+id] == null) v += Math.round((askFor(s, +id, b.since) * b.offer) / 100); return v;
}
let askFor: (s: GameState, id: number, since: number) => number = () => 0;
export const wireAsk = (f: typeof askFor) => { askFor = f; };

/** Offseason budget from tier plus last season's results. */
export function buildBudget(s: GameState): NilState {
  const t = s.teams[s.uid]; const tier = tierOf(s, s.uid); const lines: [string, number][] = [[`${TIER_NAMES[tier]} base`, BASE_BUDGET[tier]]];
  if (t.w >= t.l && t.w) lines.push(['Winning season', BONUS.winning]);
  const ct = s.confT.find((c) => c.champ === s.uid); if (ct || regSeasonChamp(s, s.uid)) lines.push([ct ? 'Conference tournament title' : 'Conference regular-season title', BONUS.title]);
  if (s.ncaa?.field.some((f) => f.tid === s.uid)) { const w = s.ncaa.games.filter((g) => g.hs != null && (g.hs > g.as! ? g.a : g.b) === s.uid).length; lines.push(['NCAA Tournament bid', BONUS.bid]); if (w) lines.push([`${w} NCAA Tournament win${w > 1 ? 's' : ''}`, w * BONUS.round]); }
  if (s.nit?.champ === s.uid) lines.push(['NIT title', 10]); if (s.crown) { const won = s.crown.games.filter((g) => g.hs != null && (g.hs > g.as! ? g.a : g.b) === s.uid).length; const pay = [0, 6, 12, 25][won]; if (pay) lines.push([won === 3 ? 'College Basketball Crown title' : 'College Basketball Crown prize money', pay]); }
  const ac = s.awards?.allConf[TEAMS[s.uid].conf]?.filter((id) => t.roster.some((p) => p.id === id)).length ?? 0; if (ac) lines.push([`${ac} all-conference player${ac > 1 ? 's' : ''}`, ac * BONUS.allConf]);
  const total = lines.reduce((a, l) => a + l[1], 0); const split = s.nil.split; const roster = Math.round((total * split) / 100);
  return { total, roster, recruiting: total - roster, spentRoster: 0, spentRecruiting: 0, lines, split, support: s.nil.support };
}
export function setSplit(s: GameState, split: number) { const n = s.nil; const min = n.total ? Math.ceil((n.spentRoster / n.total) * 100) : 0, max = n.total ? Math.floor(((n.total - n.spentRecruiting) / n.total) * 100) : 100; n.split = clamp(split, Math.min(min, 100), Math.max(max, 0)); n.roster = Math.round((n.total * n.split) / 100); n.recruiting = n.total - n.roster; }
export function regSeasonChamp(s: GameState, tid: number): boolean { const c = TEAMS[tid].conf; const me = s.teams[tid]; if (me.cw + me.cl < 6) return false; const p = (i: number) => s.teams[i].cw / (s.teams[i].cw + s.teams[i].cl || 1); return TEAMS.filter((t) => t.conf === c).every((t) => p(t.id) <= p(tid) + 1e-9); }

/** Team season totals, for and against, and the national rankings built from them. */
import { STAT, STAT_N } from '../data/types';
import { TEAMS } from '../data/loader';
import type { Game, GameState, TeamBox, TeamState } from './types';

/** Totals run in this order: games, then points through fouls as in STAT. */
export const BX_N = 15;
const G = 0, PTS = 1, FGM = 2, FGA = 3, TPM = 4, TPA = 5, FTM = 6, FTA = 7, ORB = 8, DRB = 9, AST = 10, STL = 11, BLK = 12, TOV = 13, PF = 14;
export const freshBox = (): TeamBox => ({ o: new Array(BX_N).fill(0), d: new Array(BX_N).fill(0), n: 0 });

/** Adds one finished game to both teams. */
export function bookTeams(s: GameState, g: Game, box: Int32Array) {
  const sum = (side: 0 | 1) => { const v = new Array(BX_N).fill(0); v[G] = 1; for (let i = 0; i < 15; i++) { const b = (side * 15 + i) * STAT_N; for (let k = STAT.PTS; k <= STAT.PF; k++) v[k - 2] += box[b + k]; } return v; };
  const H = sum(0), A = sum(1); const add = (id: number, own: number[], opp: number[]) => { const t = s.teams[id]; if (!t) return; const b = (t.bx ??= freshBox()); for (let k = 0; k < BX_N; k++) { b.o[k] += own[k]; b.d[k] += opp[k]; } b.n++; };
  add(g.h, H, A); add(g.a, A, H);
}
/** Real totals through the last day in the data feed. */
export function seedBoxes(teams: TeamState[], rows: (number[] | null)[]) { teams.forEach((t, i) => { const r = rows[i]; if (r?.length === BX_N * 2) t.bx = { o: r.slice(0, BX_N), d: r.slice(BX_N), n: r[BX_N] }; }); }
/** For careers saved before team stats existed: the roster's own totals, and points allowed from the scores. */
export function fillBoxes(s: GameState) {
  if (s.teams.every((t) => t.bx)) return; const pts = s.teams.map(() => [0, 0]);
  for (const g of s.games) { if (g.hs == null) continue; if (g.h < 1000) { pts[g.h][0]++; pts[g.h][1] += g.as!; } if (g.a < 1000) { pts[g.a][0]++; pts[g.a][1] += g.hs; } }
  s.teams.forEach((t, i) => { if (t.bx) return; const b = (t.bx = freshBox()); if (!pts[i][0] || !t.roster.some((p) => p.st[STAT.GP])) return; for (const p of t.roster) for (let k = STAT.PTS; k <= STAT.PF; k++) b.o[k - 2] += p.st[k]; b.o[G] = b.d[G] = pts[i][0]; b.d[PTS] = pts[i][1]; });
}

export type StatGroup = 'offense' | 'defense' | 'boards' | 'overall';
export const GROUP_NAME: Record<StatGroup, string> = { offense: 'Offense', defense: 'Defense', boards: 'Rebounds and turnovers', overall: 'Overall' };
export interface TeamStat { id: string; name: string; short: string; group: StatGroup; dp: number; pct?: 1; /** Lower is better. */ low?: 1; /** A style, not a strength, so it is ranked but not colored. */ style?: 1; f: (t: TeamState) => number }
const NONE = NaN; const own = (t: TeamState, k: number) => (t.bx?.o[G] ? t.bx.o[k] / t.bx.o[G] : NONE); const opp = (t: TeamState, k: number) => (t.bx?.n ? t.bx.d[k] / t.bx.n : NONE);
const rate = (v: number[] | undefined, a: number, b: number) => (v?.[b] ? (v[a] / v[b]) * 100 : NONE); const poss = (t: TeamState) => own(t, FGA) - own(t, ORB) + own(t, TOV) + 0.475 * own(t, FTA); const allowed = (t: TeamState) => (t.bx?.d[G] ? t.bx.d[PTS] / t.bx.d[G] : NONE);
export const TEAM_STATS: TeamStat[] = [
  { id: 'ppg', name: 'Points per game', short: 'Pts', group: 'offense', dp: 1, f: (t) => own(t, PTS) },
  { id: 'ortg', name: 'Points per 100 possessions', short: 'Off rtg', group: 'offense', dp: 1, f: (t) => (own(t, PTS) / poss(t)) * 100 },
  { id: 'fg', name: 'Field goal percentage', short: 'FG%', group: 'offense', dp: 1, pct: 1, f: (t) => rate(t.bx?.o, FGM, FGA) },
  { id: 'tp', name: 'Three-point percentage', short: '3P%', group: 'offense', dp: 1, pct: 1, f: (t) => rate(t.bx?.o, TPM, TPA) },
  { id: 'tpm', name: 'Threes per game', short: '3PM', group: 'offense', dp: 1, f: (t) => own(t, TPM) },
  { id: 'efg', name: 'Effective field goal percentage', short: 'eFG%', group: 'offense', dp: 1, pct: 1, f: (t) => (t.bx?.o[FGA] ? ((t.bx.o[FGM] + 0.5 * t.bx.o[TPM]) / t.bx.o[FGA]) * 100 : NONE) },
  { id: 'ft', name: 'Free throw percentage', short: 'FT%', group: 'offense', dp: 1, pct: 1, f: (t) => rate(t.bx?.o, FTM, FTA) },
  { id: 'ast', name: 'Assists per game', short: 'Ast', group: 'offense', dp: 1, f: (t) => own(t, AST) },
  { id: 'oppg', name: 'Points allowed per game', short: 'Opp pts', group: 'defense', dp: 1, low: 1, f: allowed },
  { id: 'drtg', name: 'Points allowed per 100 possessions', short: 'Def rtg', group: 'defense', dp: 1, low: 1, f: (t) => (allowed(t) / poss(t)) * 100 },
  { id: 'ofg', name: 'Opponent field goal percentage', short: 'Opp FG%', group: 'defense', dp: 1, pct: 1, low: 1, f: (t) => (t.bx?.n ? rate(t.bx.d, FGM, FGA) : NONE) },
  { id: 'otp', name: 'Opponent three-point percentage', short: 'Opp 3P%', group: 'defense', dp: 1, pct: 1, low: 1, f: (t) => (t.bx?.n ? rate(t.bx.d, TPM, TPA) : NONE) },
  { id: 'stl', name: 'Steals per game', short: 'Stl', group: 'defense', dp: 1, f: (t) => own(t, STL) },
  { id: 'blk', name: 'Blocks per game', short: 'Blk', group: 'defense', dp: 1, f: (t) => own(t, BLK) },
  { id: 'reb', name: 'Rebounds per game', short: 'Reb', group: 'boards', dp: 1, f: (t) => own(t, ORB) + own(t, DRB) },
  { id: 'orb', name: 'Offensive rebounds per game', short: 'Off reb', group: 'boards', dp: 1, f: (t) => own(t, ORB) },
  { id: 'rbm', name: 'Rebounding margin', short: 'Reb +/-', group: 'boards', dp: 1, f: (t) => own(t, ORB) + own(t, DRB) - opp(t, ORB) - opp(t, DRB) },
  { id: 'tov', name: 'Turnovers per game', short: 'TO', group: 'boards', dp: 1, low: 1, f: (t) => own(t, TOV) },
  { id: 'ftov', name: 'Turnovers forced per game', short: 'Forced', group: 'boards', dp: 1, f: (t) => opp(t, TOV) },
  { id: 'tom', name: 'Turnover margin', short: 'TO +/-', group: 'boards', dp: 1, f: (t) => opp(t, TOV) - own(t, TOV) },
  { id: 'pf', name: 'Fouls per game', short: 'Fouls', group: 'boards', dp: 1, low: 1, f: (t) => own(t, PF) },
  { id: 'mov', name: 'Scoring margin', short: 'Margin', group: 'overall', dp: 1, f: (t) => own(t, PTS) - allowed(t) },
  { id: 'nrtg', name: 'Net rating per 100 possessions', short: 'Net rtg', group: 'overall', dp: 1, f: (t) => ((own(t, PTS) - allowed(t)) / poss(t)) * 100 },
  { id: 'wp', name: 'Winning percentage', short: 'Win%', group: 'overall', dp: 1, pct: 1, f: (t) => (t.w + t.l ? (t.w / (t.w + t.l)) * 100 : NONE) },
  { id: 'sos', name: 'Strength of schedule', short: 'SOS', group: 'overall', dp: 1, f: (t) => (t.w + t.l ? t.sos : NONE) },
  { id: 'pace', name: 'Possessions per game', short: 'Pace', group: 'overall', dp: 1, style: 1, f: poss },
];
export const STAT_BY = new Map(TEAM_STATS.map((x) => [x.id, x]));
export const showStat = (d: TeamStat, v: number) => (Number.isFinite(v) ? `${(d.id === 'rbm' || d.id === 'tom' || d.id === 'mov' || d.id === 'nrtg') && v > 0 ? '+' : ''}${v.toFixed(d.dp)}` : '-');

/** Team ids from best to worst. Teams without a number for this stat are left out. */
export function leaders(s: GameState, d: TeamStat, ids: number[] = s.teams.map((_, i) => i)): number[] { const v = new Map(ids.map((i) => [i, d.f(s.teams[i])])); return ids.filter((i) => Number.isFinite(v.get(i)!)).sort((a, b) => (d.low ? v.get(a)! - v.get(b)! : v.get(b)! - v.get(a)!) || a - b); }
export interface RankLine { stat: TeamStat; value: number; nat: number; of: number; conf: number; confOf: number }
/** One team's place in every category. Equal values share a rank. Zero means no number yet. */
export function rankLines(s: GameState, tid: number): RankLine[] {
  const c = TEAMS[tid].conf; const all = s.teams.map((_, i) => i); const league = all.filter((i) => TEAMS[i].conf === c); const place = (d: TeamStat, ids: number[], v: number) => { let r = 1, n = 0; for (const i of ids) { const x = d.f(s.teams[i]); if (!Number.isFinite(x)) continue; n++; if (d.low ? x < v - 1e-9 : x > v + 1e-9) r++; } return [r, n] as const; };
  return TEAM_STATS.map((stat) => { const value = stat.f(s.teams[tid]); if (!Number.isFinite(value)) return { stat, value, nat: 0, of: 0, conf: 0, confOf: 0 }; const [nat, of] = place(stat, all, value), [conf, confOf] = place(stat, league, value); return { stat, value, nat, of, conf, confOf }; });
}

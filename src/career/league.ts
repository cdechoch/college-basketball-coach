/** League core: compiled teams, playing games, standings, rankings and polls. */
import { STAT, STAT_N } from '../data/types';
import { DATA_SEASON, TEAMS } from '../data/loader';
import { BOX, compileTeam, playGame, type CoachEdge, type SimTeam } from '../sim/HeadlessGame';
import { clamp, hashSeed } from '../lib/rng';
import { hurtRatings, sitting } from './injuries';
import { ovrOf } from '../sim/ratings';
import type { Game, GameState, Player, TeamState } from './types';

let cache: (SimTeam | null)[] = []; let cacheFor = '';
export function dirty(tid?: number) { if (tid == null) cache = []; else cache[tid] = null; }
export function edgeOf(s: GameState, tid: number): CoachEdge {
  if (tid === s.uid) { const a = s.coach.attrs; return { offense: a.offense, defense: a.defense, discipline: a.discipline }; }
  const r = s.teams[tid].coachRating; return { offense: r, defense: r, discipline: r };
}
export function simTeam(s: GameState, tid: number): SimTeam {
  if (cacheFor !== s.id) { cache = []; cacheFor = s.id; }
  let t = cache[tid]; if (t) return t; const T = s.teams[tid]; const mine = tid === s.uid;
  // With fewer than eight able bodies, the least hurt players dress anyway.
  const out = T.roster.map(sitting); let up = out.filter((x) => !x).length; if (up < 8) for (const i of T.roster.map((_, k) => k).filter((k) => out[k]).sort((a, b) => sev(T.roster[a]) - sev(T.roster[b]))) { if (up >= 8) break; out[i] = false; up++; }
  t = compileTeam(T.roster.map((p, i) => { const r = p.inj && !out[i] ? hurtRatings(p) : p.r; return { r, ovr: r === p.r ? p.ovr : ovrOf(r, p.pos), pos: p.pos, out: out[i], minutes: mine ? p.min : undefined, starter: mine ? p.spot : undefined }; }), T.tactics, edgeOf(s, tid));
  return (cache[tid] = t);
}
const sev = (p: Player) => (p.rs === 1 || p.sit != null ? 1e4 : p.inj?.career ? 1e6 : (p.inj?.until ?? 0) - (p.inj?.on ?? 0));
export const gameSeed = (s: GameState, g: { d: number; h: number; a: number }) => hashSeed(s.seed, s.season, g.d, g.h, g.a) | 1;

/** Adds one side of BOX to a roster's season totals. */
export function mergeBox(roster: Player[], side: 0 | 1, box: Int32Array = BOX) {
  const n = Math.min(15, roster.length);
  for (let i = 0; i < n; i++) { const b = (side * 15 + i) * STAT_N; if (!box[b + STAT.GP]) continue; const st = roster[i].st; for (let k = 0; k < STAT_N; k++) st[k] += box[b + k]; }
}
export function record(s: GameState, g: Game) {
  if (g.hs == null || g.as == null) return; const hw = g.hs > g.as; const upd = (id: number, win: boolean) => { const t = s.teams[id]; if (!t) return; if (win) { t.w++; t.streak = t.streak > 0 ? t.streak + 1 : 1; } else { t.l++; t.streak = t.streak < 0 ? t.streak - 1 : -1; } if (g.c && g.t === 0) { if (win) t.cw++; else t.cl++; } };
  upd(g.h, hw); upd(g.a, !hw);
}
/** Plays a scheduled game headlessly and books the result. */
export function simGame(s: GameState, g: Game): Game {
  const r = playGame(simTeam(s, g.h), simTeam(s, g.a), gameSeed(s, g), !!g.n);
  g.hs = r.hs; g.as = r.as; if (r.ot) g.ot = r.ot; mergeBox(s.teams[g.h].roster, 0); mergeBox(s.teams[g.a].roster, 1); record(s, g); return g;
}
/** Replays the stored seed to recover a full box score without saving 6,000 of them. */
export interface BoxLine { p: Player; s: number[] }
const boxCache = new Map<string, [BoxLine[], BoxLine[]]>();
export function rememberBox(s: GameState, g: Game, box: Int32Array = BOX) {
  const take = (side: 0 | 1, id: number) => s.teams[id].roster.slice(0, 15).map((p, i) => ({ p, s: Array.from(box.subarray((side * 15 + i) * STAT_N, (side * 15 + i + 1) * STAT_N)) })).filter((x) => x.s[0]);
  boxCache.set(`${s.id}:${s.season}:${g.d}:${g.h}:${g.a}`, [take(0, g.h), take(1, g.a)]); if (boxCache.size > 700) boxCache.delete(boxCache.keys().next().value!);
}
export const recallBox = (s: GameState, g: Game) => boxCache.get(`${s.id}:${s.season}:${g.d}:${g.h}:${g.a}`);

const isD1 = (id: number) => id < 1000;
/** NET-style ratings: capped margin, schedule strength, RPI, quadrants, then one resume score. */
export function rankTeams(s: GameState) {
  const n = s.teams.length; const gs = s.games.filter((g) => g.hs != null && isD1(g.h) && isD1(g.a) && g.t !== 2 && g.t !== 3 && g.t !== 5);
  const adj: number[][] = Array.from({ length: n }, () => []); const opp: number[][] = Array.from({ length: n }, () => []); const res: number[][] = Array.from({ length: n }, () => []);
  for (const g of gs) { let m = g.hs! - g.as! - (g.n ? 0 : 3.2); m = Math.abs(m) > 12 ? Math.sign(m) * (12 + (Math.abs(m) - 12) * 0.5) : m; adj[g.h].push(m); opp[g.h].push(g.a); adj[g.a].push(-m); opp[g.a].push(g.h); const hw = g.hs! > g.as! ? 1 : 0; res[g.h].push(hw * (g.n ? 1 : 0.8)); res[g.a].push((1 - hw) * (g.n ? 1 : 1.25)); }
  let x = new Float64Array(n); const prior = TEAMS.map((t, i) => (s.teams[i].prestige - 50) * 0.2 + (s.season === DATA_SEASON ? t.rating * 0.2 : 0));
  for (let it = 0; it < 14; it++) { const y = new Float64Array(n); for (let i = 0; i < n; i++) { let v = prior[i] * 2.5; const a = adj[i], o = opp[i]; for (let k = 0; k < a.length; k++) v += a[k] + x[o[k]]; y[i] = v / (a.length + 2.5); } x = y; }
  const wp = res.map((r, i) => { const w = r.reduce((a, b) => a + b, 0); const l = gs.length ? r.filter((v) => v === 0).length : 0; void i; return r.length ? w / (w + l) || 0 : 0.5; });
  const raw = res.map((r) => (r.length ? r.filter((v) => v > 0).length / r.length : 0.5));
  const owp = opp.map((o) => (o.length ? o.reduce((a, b) => a + raw[b], 0) / o.length : 0.5)); const oowp = opp.map((o) => (o.length ? o.reduce((a, b) => a + owp[b], 0) / o.length : 0.5));
  s.teams.forEach((t, i) => { t.srs = +x[i].toFixed(2); t.sos = opp[i].length ? +(opp[i].reduce((a, b) => a + x[b], 0) / opp[i].length).toFixed(2) : 0; t.rpi = +(0.25 * wp[i] + 0.5 * owp[i] + 0.25 * oowp[i]).toFixed(4); });
  const played = gs.length > 0; s.teams.forEach((t, i) => (t.resume = +(t.srs * 0.85 + (raw[i] - 0.5) * 16 + (t.rpi - 0.5) * 60 + t.sos * 0.25 + (played ? 0 : (t.prestige - 50) * 0.1)).toFixed(3)));
  s.teams.map((t, i) => [t.srs * 0.9 + (raw[i] - 0.5) * 9 + (t.rpi - 0.5) * 22, i]).sort((a, b) => b[0] - a[0]).forEach(([, i], k) => (s.teams[i].net = k + 1));
  for (const t of s.teams) t.quad = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const Q = { H: [30, 75, 160], N: [50, 100, 200], A: [75, 135, 240] };
  const q = (site: 'H' | 'N' | 'A', net: number) => { const c = Q[site]; return net <= c[0] ? 0 : net <= c[1] ? 1 : net <= c[2] ? 2 : 3; };
  for (const g of gs) { const hw = g.hs! > g.as!; s.teams[g.h].quad[q(g.n ? 'N' : 'H', s.teams[g.a].net)][hw ? 0 : 1]++; s.teams[g.a].quad[q(g.n ? 'N' : 'A', s.teams[g.h].net)][hw ? 1 : 0]++; }
  s.teams.forEach((t) => { t.resume += t.quad[0][0] * 1.15 + t.quad[1][0] * 0.45 - t.quad[2][1] * 0.7 - t.quad[3][1] * 1.5; });
}
/** Weekly top 25: mostly results, with some memory of last week. */
export function poll(s: GameState) {
  s.apPrev = s.ap; const last = new Map(s.ap.map((t, i) => [t, i]));
  s.ap = s.teams.map((t, i) => { const gp = t.w + t.l; const win = gp ? t.w / gp : 0.5; const prev = last.has(i) ? (25 - last.get(i)!) * 0.16 : 0; return [t.srs + win * 14 + (t.rpi - 0.5) * 24 + prev + (gp < 4 ? teamStrength(t) * 0.8 - 58 : 0) + clamp(t.streak, -4, 6) * 0.15, i]; }).sort((a, b) => b[0] - a[0]).slice(0, 25).map((x) => x[1]);
}
/** Minutes-weighted overall of the top nine. */
export function teamStrength(t: TeamState): number { const o = t.roster.filter((p) => !sitting(p)).map((p) => p.ovr).sort((a, b) => b - a); const w = [32, 31, 30, 28, 27, 18, 15, 12, 7]; let s = 0, k = 0; w.forEach((x, i) => { if (o[i]) { s += o[i] * x; k += x; } }); return k ? s / k : 50; }
export const confTeams = (conf: string) => TEAMS.filter((t) => t.conf === conf).map((t) => t.id);
export function standings(s: GameState, conf: string): number[] { return confTeams(conf).sort((a, b) => { const A = s.teams[a], B = s.teams[b]; const pa = A.cw + A.cl ? A.cw / (A.cw + A.cl) : 0, pb = B.cw + B.cl ? B.cw / (B.cw + B.cl) : 0; return pb - pa || B.cw - A.cw || B.w / (B.w + B.l || 1) - A.w / (A.w + A.l || 1) || B.srs - A.srs; }); }
export const teamGames = (s: GameState, tid: number) => s.games.filter((g) => g.h === tid || g.a === tid);
export const rankTag = (s: GameState, tid: number) => { const i = s.ap.indexOf(tid); return i >= 0 ? i + 1 : 0; };
export const isEligible = (tid: number, season: number) => !TEAMS[tid].eligibleFrom || season >= TEAMS[tid].eligibleFrom!;
export function per(p: Player, k: number) { const g = p.st[STAT.GP]; return g ? p.st[k] / g : 0; }
export const mpg = (p: Player) => per(p, STAT.SEC) / 60;
export const reb = (p: Player) => per(p, STAT.ORB) + per(p, STAT.DRB);
/** Neighbors in the same league, or two strong programs from one state. */
export const isRival = (a: number, b: number) => a < 1000 && b < 1000 && TEAMS[a].state === TEAMS[b].state && (TEAMS[a].conf === TEAMS[b].conf || (TEAMS[a].prestige > 60 && TEAMS[b].prestige > 60));

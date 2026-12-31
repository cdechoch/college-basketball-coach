/**
 * Box plus-minus and the shooting numbers behind the player tables. Box plus-minus follows Daniel
 * Myers' BPM 2.0 as published by Basketball Reference: points per 100 possessions a player adds over
 * an average one, read from his box score and scaled so a team's players add up to its margin.
 */
import { POSITIONS, STAT, STAT_N } from '../data/types';
import { clamp } from '../lib/rng';
import type { GameState, HistRow, Player } from './types';

export interface Adv { bpm: number; obpm: number; dbpm: number; usg: number }
type Pair = [number, number];
/** Weight at position 1 and position 5, or for shots at the creator and receiver ends of the role scale. */
const B: Record<string, Pair> = { pts: [0.86, 0.86], tpm: [0.389, 0.389], ast: [0.58, 1.034], tov: [-0.964, -0.964], orb: [0.613, 0.181], drb: [0.116, 0.181], stl: [1.369, 1.008], blk: [1.327, 0.703], pf: [-0.367, -0.367], fga: [-0.56, -0.78], fta: [-0.246, -0.343] };
const O: Record<string, Pair> = { pts: [0.605, 0.605], tpm: [0.477, 0.477], ast: [0.476, 0.476], tov: [-0.579, -0.882], orb: [0.606, 0.422], drb: [-0.112, 0.103], stl: [0.177, 0.294], blk: [0.725, 0.097], pf: [-0.439, -0.439], fga: [-0.33, -0.472], fta: [-0.145, -0.208] };
const at = (p: Pair, x: number) => p[0] + ((p[1] - p[0]) * (x - 1)) / 4;
/** Average points per 100 possessions across Division I this season, used to split a margin into its two ends. */
let rate = 108, rateFor = '';
function leagueRate(s: GameState): number { const k = `${s.id}:${s.season}:${s.day}`; if (k === rateFor) return rate; let pts = 0, poss = 0; for (const t of s.teams) { const o = t.bx?.o; if (!o) continue; pts += o[1]; poss += o[3] - o[8] + o[13] + 0.475 * o[7]; } rateFor = k; return (rate = poss > 1000 ? (pts / poss) * 100 : 108); }

/** Everyone on one team with minutes this season. */
export function teamAdvanced(s: GameState, tid: number): Map<number, Adv> {
  const out = new Map<number, Adv>(); const t = s.teams[tid]; const men = t.roster.filter((p) => p.st[STAT.SEC] > 0); if (!men.length) return out;
  const T = new Array(STAT_N).fill(0); for (const p of men) for (let k = 0; k < STAT_N; k++) T[k] += p.st[k]; const mins = T[STAT.SEC] / 60; const box = t.bx;
  const poss = (v: number[]) => v[STAT.FGA] - v[STAT.ORB] + v[STAT.TOV] + 0.475 * v[STAT.FTA]; const teamPoss = Math.max(1, poss(T)); const perGame = teamPoss / Math.max(1, mins / 200.5); const tsa = (v: number[]) => v[STAT.FGA] + 0.44 * v[STAT.FTA]; const own = T[STAT.PTS] / Math.max(1, mins / 200.5); const allowed = box?.d[0] ? box.d[1] / box.d[0] : own - t.srs;
  // Schedule-adjusted margin per 100 possessions. Teams with a big lead ease off, so half of that effect goes back in.
  const margin = ((own - allowed + (t.w + t.l ? t.sos : 0)) / perGame) * 100; const lead = (own - allowed) / 2; const rating = margin + (0.35 * lead) / 2; const off = (own / perGame) * 100 - leagueRate(s) + ((t.sos / perGame) * 100) / 2 + (0.35 * lead) / 4;
  const eff = T[STAT.PTS] / Math.max(1, tsa(T)); const share = (p: Player) => p.st[STAT.SEC] / 60 / (mins / 5);
  const rows = men.map((p) => {
    const v = p.st; const m = v[STAT.SEC] / 60; const sh = share(p); const on = teamPoss * sh; const c = (k: number) => (on ? (v[k] / on) * 100 : 0); const pct = (x: number, all: number) => (all && sh ? x / (all * sh) : 0); const listed = POSITIONS.indexOf(p.pos) + 1; const shots = tsa(v);
    const guess = 2.13 + 8.668 * pct(v[STAT.ORB] + v[STAT.DRB], T[STAT.ORB] + T[STAT.DRB]) - 2.486 * pct(v[STAT.STL], T[STAT.STL]) + 0.992 * pct(v[STAT.PF], T[STAT.PF]) - 3.536 * pct(v[STAT.AST], T[STAT.AST]) + 1.667 * pct(v[STAT.BLK], T[STAT.BLK]);
    const good = v[STAT.PTS] - shots * (eff - 0.33), goodAll = T[STAT.PTS] - tsa(T) * (eff - 0.33); const role = 6 - 6.642 * pct(v[STAT.AST], T[STAT.AST]) - 8.544 * pct(good, goodAll);
    return { p, m, sh, c, shots, pos: clamp((guess * m + listed * 50) / (m + 50), 1, 5), role: clamp((role * m + 4 * 50) / (m + 50), 1, 5), on };
  });
  const level = (k: 'pos' | 'role') => { for (let i = 0; i < 3; i++) { const avg = rows.reduce((a, r) => a + r[k] * r.sh, 0) / 5; for (const r of rows) r[k] = clamp(r[k] + 3 - avg, 1, 5); } }; level('pos'); level('role');
  const raw = (W: Record<string, Pair>, lowPos: number, slope: number) => rows.map((r) => {
    // Points are judged against a scorer of the same volume on an average-shooting team.
    const { c } = r; const pts = r.on ? ((r.p.st[STAT.PTS] + (1 - eff) * r.shots) / r.on) * 100 : 0;
    return at(W.pts, 1) * pts + at(W.tpm, 1) * c(STAT.TPM) + at(W.ast, r.pos) * c(STAT.AST) + at(W.tov, r.pos) * c(STAT.TOV) + at(W.orb, r.pos) * c(STAT.ORB) + at(W.drb, r.pos) * c(STAT.DRB) + at(W.stl, r.pos) * c(STAT.STL) + at(W.blk, r.pos) * c(STAT.BLK) + at(W.pf, 1) * c(STAT.PF) + at(W.fga, r.role) * c(STAT.FGA) + at(W.fta, r.role) * c(STAT.FTA) + (r.pos < 3 ? (lowPos * (3 - r.pos)) / 2 : 0) + slope * (r.role - 3);
  });
  const all = raw(B, -0.818, 1.387), front = raw(O, -1.698, 0.43); const fix = (x: number[], to: number) => (to - x.reduce((a, v, i) => a + v * rows[i].sh, 0)) / 5; const fa = fix(all, rating), fo = fix(front, off);
  rows.forEach((r, i) => { const bpm = all[i] + fa, obpm = front[i] + fo; out.set(r.p.id, { bpm, obpm, dbpm: bpm - obpm, usg: r.sh ? (100 * (r.shots + r.p.st[STAT.TOV])) / (r.sh * (tsa(T) + T[STAT.TOV])) : 0 }); }); return out;
}
/** Below this many minutes the number is mostly noise, so the tables leave it blank. */
export const ENOUGH = 60;
const memo = new Map<string, Map<number, Adv>>(); let memoFor = '';
export function advancedOf(s: GameState, tid: number): Map<number, Adv> { const k = `${s.id}:${s.season}:${s.day}:${s.phase}`; if (k !== memoFor) { memo.clear(); memoFor = k; } const id = `${tid}:${s.teams[tid].roster.length}:${s.teams[tid].w + s.teams[tid].l}`; let m = memo.get(id); if (!m) memo.set(id, (m = teamAdvanced(s, tid))); return m; }
export const bpmOf = (s: GameState, tid: number, p: Player): number => (tid >= 0 && p.st[STAT.SEC] / 60 >= ENOUGH ? advancedOf(s, tid).get(p.id)?.bpm ?? NaN : NaN);

// ------------------------------------------------------- totals and splits
export const signed = (v: number, d = 1) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${(Math.abs(v) < 0.05 ? 0 : v).toFixed(d)}` : '');
const share = (a: number, b: number) => (b ? (a / b) * 100 : NaN);
export const fgPct = (v: number[]) => share(v[STAT.FGM], v[STAT.FGA]); export const tpPct = (v: number[]) => share(v[STAT.TPM], v[STAT.TPA]); export const ftPct = (v: number[]) => share(v[STAT.FTM], v[STAT.FTA]);
export const twoPct = (v: number[]) => share(v[STAT.FGM] - v[STAT.TPM], v[STAT.FGA] - v[STAT.TPA]); export const efgPct = (v: number[]) => share(v[STAT.FGM] + 0.5 * v[STAT.TPM], v[STAT.FGA]); export const tsPct = (v: number[]) => share(v[STAT.PTS] / 2, v[STAT.FGA] + 0.44 * v[STAT.FTA]);
/** The slash line: field goals, threes, free throws. */
export const slash = (v: number[]) => [fgPct(v), tpPct(v), ftPct(v)].map((x) => (Number.isFinite(x) ? x.toFixed(1) : '-')).join('/');

const DIGIT = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+,-./:;<=>?@[]^_`{|}~'; const BASE = DIGIT.length;
/** A season line as 34 characters, two per number. Playing time is kept to the nearest quarter minute. */
export const packTotals = (v: number[]) => { let o = ''; for (let k = 0; k < STAT_N; k++) { const n = clamp(Math.round(k === STAT.SEC ? v[k] / 15 : v[k]), 0, BASE * BASE - 1); o += DIGIT[Math.floor(n / BASE)] + DIGIT[n % BASE]; } return o; };
export function openTotals(t: string | undefined): number[] | null { if (!t || t.length !== STAT_N * 2) return null; return Array.from({ length: STAT_N }, (_, k) => { const n = DIGIT.indexOf(t[k * 2]) * BASE + DIGIT.indexOf(t[k * 2 + 1]); return k === STAT.SEC ? n * 15 : n; }); }
export interface SeasonLine { season: number; tid: number; ovr: number; st: number[] | null; bpm: number; /** Averages, for seasons saved before totals were kept. */ old?: HistRow }
/** His seasons, newest first, with the one in progress on top. */
export function seasonLines(s: GameState, p: Player, tid: number): SeasonLine[] {
  const past = [...p.hist].reverse().map((h): SeasonLine => ({ season: h[0], tid: h[1], ovr: h[6], st: openTotals(h[7]), bpm: h[8] != null ? h[8] / 10 : NaN, old: h })); const now = p.st[STAT.GP] > 0 && !p.hist.some((h) => h[0] === s.season); return now ? [{ season: s.season, tid, ovr: p.ovr, st: p.st, bpm: bpmOf(s, tid, p) }, ...past] : past;
}
export const addUp = (rows: (number[] | null)[]) => { const v = new Array(STAT_N).fill(0); for (const r of rows) if (r) for (let k = 0; k < STAT_N; k++) v[k] += r[k]; return v as number[]; };
/** Career points for milestones. Older seasons without totals count games times average. */
export const careerPoints = (s: GameState, p: Player) => p.hist.reduce((a, h) => a + (openTotals(h[7])?.[STAT.PTS] ?? h[2] * h[3]), 0) + (p.hist.some((h) => h[0] === s.season) ? 0 : p.st[STAT.PTS]);

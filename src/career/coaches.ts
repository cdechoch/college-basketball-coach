/**
 * Everyone who coaches. A career opens with the real head coach at every school, one assistant on the
 * rise behind him, and room for players from this career to come back with a clipboard. Head jobs are
 * filled from this list, so every hire has a past and every move opens another seat.
 */
import coachesJson from '../data/coaches.json';
import { hometown, heir, personName, type Kin } from '../data/generator';
import { closeness, stateOf } from '../data/names';
import { DATA_SEASON, TEAMS } from '../data/loader';
import { A } from '../sim/ratings';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { freshName } from './names';
import type { Alum, Assistant, CoachRec, ExitWhy, GameState, LeaveWhy, PlayLine, Player, Stint } from './types';

/** Name, first season at the school, birth year (or an estimate in `e`), hometown, alma mater, then career and school records through 2025-26, NCAA bids, Final Fours and titles. */
export interface RealCoach { n: string; y: number; b: number; e?: number; h: string; a: string; ai?: number; w: number; l: number; sw: number; sl: number; nc: number; ff: number; t: number; i?: 1 }
const file = coachesJson as unknown as { season: number; asOf: string; source: string; coaches: Record<string, RealCoach> };
export const REAL_COACH = file.coaches; export const COACH_SOURCE = file.source; export const COACHES_AS_OF = file.asOf;
export const realCoachNames = () => Object.values(REAL_COACH).map((c) => c.n);
const byEspn = new Map(TEAMS.map((t) => [t.espn, t.id]));
export const teamOfEspn = (espn: number) => byEspn.get(espn) ?? -1;

/** Season-by-season history, loaded the first time a coach page opens. Years, school (ESPN id or a name) and role; then season rows: ending year, school, W, L, conference W and L (-1 if none), finish. */
export interface CoachHistory { j: [string, number | string, string][]; p: [string, number | string][]; s: [number, number | string, number, number, number, number, string][]; u: string; c?: string; w?: string }
let hist: Promise<Record<string, CoachHistory>> | null = null;
export const coachHistory = (k: number): Promise<CoachHistory | undefined> => (hist ??= import('../data/coach-history.json').then((m) => (m.default as unknown as { coaches: Record<string, CoachHistory> }).coaches)).then((h) => h[k]).catch(() => { hist = null; return undefined; });

// ---------------------------------------------------------------- lookups
const index = new WeakMap<CoachRec[], { n: number; m: Map<number, CoachRec> }>();
export function coachById(s: GameState, id: number | undefined): CoachRec | undefined { if (id == null || !s.coaches) return undefined; let x = index.get(s.coaches); if (!x || x.n !== s.coaches.length) { x = { n: s.coaches.length, m: new Map(s.coaches.map((c) => [c.id, c])) }; index.set(s.coaches, x); } return x.m.get(id); }
export const headOf = (s: GameState, tid: number) => coachById(s, s.teams[tid]?.cid);
export const aidesOf = (s: GameState, tid: number) => (s.coaches ?? []).filter((c) => c.r === 'A' && c.t === tid);
export const ageOf = (s: GameState, c: { born: number }) => s.season - 1 - c.born;
export const isRealCoach = (c: CoachRec | undefined) => c?.k != null || !!c?.pl?.real;
/** Real head coach at a school, by name, for lines that must not put words in his mouth. */
export const realHead = (s: GameState, tid: number) => isRealCoach(headOf(s, tid));
const openAt = (c: CoachRec): Stint | undefined => { const x = c.st[c.st.length - 1]; return x && !x.b ? x : undefined; };
const stint = (t: number, r: 'H' | 'A', a: number, b = 0): Stint => ({ t, r, a, b, w: 0, l: 0, n: 0, f: 0, c: 0 });

export interface Totals { w: number; l: number; n: number; f: number; c: number }
/** Games of the season in progress, before they are booked to his record. */
const live = (s: GameState, c: CoachRec): [number, number] => { if (c.r !== 'H') return [0, 0]; const t = s.teams[c.t]; return t.cid === c.id && t.hist[t.hist.length - 1]?.[0] !== s.season ? [t.w, t.l] : [0, 0]; };
export function careerRecord(s: GameState, c: CoachRec): Totals { const d = c.k != null ? REAL_COACH[c.k] : undefined; const p = d ? [d.w, d.l, d.nc, d.ff, d.t] : c.p0 ?? [0, 0, 0, 0, 0]; const [w, l] = live(s, c); return c.st.reduce((a, x) => ({ w: a.w + x.w, l: a.l + x.l, n: a.n + x.n, f: a.f + x.f, c: a.c + x.c }), { w: p[0] + w, l: p[1] + l, n: p[2], f: p[3], c: p[4] }); }
/** His record at the school he is at now, and his first season there. */
export function schoolRecord(s: GameState, c: CoachRec): { w: number; l: number; since: number } { const x = openAt(c); if (!x) return { w: 0, l: 0, since: 0 }; const d = c.k != null && x.a <= DATA_SEASON - 1 ? REAL_COACH[c.k] : undefined; const p = x.a <= DATA_SEASON - 1 && c.p0 ? c.p0 : undefined; const [w, l] = live(s, c); return { w: x.w + w + (d?.sw ?? p?.[5] ?? 0), l: x.l + l + (d?.sl ?? p?.[6] ?? 0), since: x.a }; }

// ------------------------------------------------------------------ setup
/** How far a real coach's record sits above or below what his school would expect, in standard deviations. */
const merit = (() => { const raw = Object.entries(REAL_COACH).map(([k, d]) => { const g = d.w + d.l; const share = Math.min(1, g / 120); return [Number(k), share * ((d.w / Math.max(1, g) - 0.54) * 60 + Math.min(9, d.nc * 0.45) + Math.min(9, d.ff * 1.8) + Math.min(9, d.t * 5))] as const; }); const m = raw.reduce((a, x) => a + x[1], 0) / raw.length; const sd = Math.sqrt(raw.reduce((a, x) => a + (x[1] - m) ** 2, 0) / raw.length); return new Map(raw.map(([k, v]) => [k, clamp((v - m) / sd, -1.8, 2)])); })();
export const realRating = (espn: number, prestige: number) => Math.round(clamp(24 + prestige * 0.66 + (merit.get(espn) ?? 0) * 6.5, 18, 96));

function someAlma(rng: Rng, tid: number): number { const T = TEAMS[tid]; const near = TEAMS.filter((t) => t.state === T.state); return (near.length > 1 && rng.chance(0.4) ? rng.pick(near) : rng.weighted(TEAMS, (t) => 20 + t.prestige)).id; }
/** An invented coach. His playing days are not on the books, only where he went to school. */
export function makeCoach(s: GameState, rng: Rng, tid: number, r: 'H' | 'A', rate: number, name = freshName(s)): CoachRec { const c: CoachRec = { id: s.nextId++, name, r, t: tid, born: s.season - 1 - rng.int(r === 'H' ? 38 : 27, r === 'H' ? 61 : 47), home: hometown(rng), alma: someAlma(rng, tid), rate: Math.round(clamp(rate, 14, 95)), st: [stint(tid, r, s.season - (r === 'A' ? rng.int(0, 4) : 0))] }; s.coaches!.push(c); return c; }
/** Some coaches have a boy coming up through high school. */
function maybeSon(s: GameState, rng: Rng, c: CoachRec, from: number) { if (isRealCoach(c) || ageOf(s, c) < 38 || !rng.chance(0.13)) return; const T = TEAMS[c.t]; const x = c.st[c.st.length - 1]; const kin: Kin = { n: c.name, t: c.t, r: 'coach', y: [x.a, s.season], id: c.id }; (s.sons ??= []).push({ cls: from + rng.int(0, 11), name: heir(c.name), kin, stars: rng.weighted([1, 2, 3, 4, 5], (k) => [0, 2, 4, 4, 2, 0.5][k]), home: `${T.city}, ${T.state}` }); }

/** Gives every seat a coach. Older careers keep anyone hired since they began; seats that never changed hands get the real man. */
export function initCoaches(s: GameState) {
  if (s.coaches) return; s.coaches = []; s.sons ??= []; s.alum ??= []; const rng = new Rng(hashSeed(s.seed, 'staffers')); const first = s.coach.hist[0]?.tid ?? s.uid; const elapsed = s.season - DATA_SEASON; const newClass = Math.max(s.names!.from, s.season + 1);
  const seasons = (tid: number, a: number, x: Stint) => { for (const h of s.teams[tid].hist) if (h[0] >= a) { x.w += h[1]; x.l += h[2]; if (h[5]) x.n++; if (/Final Four|National/.test(h[6])) x.f++; if (h[6] === 'National champion') x.c++; } };
  TEAMS.forEach((T, i) => {
    const t = s.teams[i]; const d = s.rules.realRosters ? REAL_COACH[T.espn] : undefined; const began = personName(new Rng(hashSeed(s.seed, 'coach', i))); const same = t.coach === began; const mine = i === s.uid;
    const real = (role: CoachRec['r'], b: number): CoachRec => ({ id: s.nextId++, name: d!.n, r: role, t: i, born: d!.b || d!.e || 1975, home: d!.h, alma: d!.ai != null ? teamOfEspn(d!.ai) : -1, rate: realRating(T.espn, t.prestige), st: [stint(i, 'H', d!.y, b)], k: T.espn, ...(d!.i ? { it: 1 as const } : {}) });
    if (d && i === first && (mine || !same)) { const c = real(elapsed > 2 ? 'R' : 'F', DATA_SEASON - 1); c.off = DATA_SEASON; delete c.it; s.coaches!.push(c); }
    if (mine) return;
    if (d && same) { const c = real('H', 0); if (!elapsed) t.coachRating = c.rate; else c.rate = t.coachRating; t.coach = c.name; t.coachYears = Math.max(0, s.season - d.y); seasons(i, DATA_SEASON, c.st[0]); s.coaches!.push(c); t.cid = c.id; }
    else {
      const c = makeCoach(s, rng, i, 'H', t.coachRating, same ? freshName(s) : t.coach); t.coach = c.name; const a = s.season - t.coachYears; c.st[0].a = same ? a : Math.max(DATA_SEASON + 1, a); seasons(i, c.st[0].a, c.st[0]); t.cid = c.id;
      const yrs = clamp(ageOf(s, c) - 34, 0, 22); const here = same ? Math.min(yrs, t.coachYears) : 0; const w = (n: number) => { let x = 0; for (let k = 0; k < n; k++) x += Math.round(clamp(11 + t.prestige * 0.1 + rng.norm() * 4, 3, 30)); return x; }; const h0 = w(here), o0 = w(yrs - here); const bids = Math.round(yrs * clamp((t.prestige - 38) * 0.012, 0.04, 0.75)); c.p0 = [h0 + o0, yrs * 32 - h0 - o0, bids, Math.floor(bids * 0.09), 0, h0, here * 32 - h0]; maybeSon(s, rng, c, newClass);
    }
    maybeSon(s, rng, makeCoach(s, rng, i, 'A', 20 + t.prestige * 0.5 + rng.norm() * 8), newClass);
  });
}
/** You take over: the man before you leaves with whatever he won this season. */
export function handOver(s: GameState, w: number, l: number) { const c = s.coaches?.find((x) => x.k === TEAMS[s.uid].espn && x.r === 'F'); if (!c || !(w + l)) return; const x = c.st[c.st.length - 1]; x.b = DATA_SEASON; x.w = w; x.l = l; x.x = 1; }

// ----------------------------------------------------------- season by season
export function bookSeason(s: GameState) { for (const [i, t] of s.teams.entries()) { const c = coachById(s, t.cid); const x = c && openAt(c); const h = t.hist[t.hist.length - 1]; if (!x || i === s.uid || h?.[0] !== s.season) continue; x.w += h[1]; x.l += h[2]; if (h[5]) x.n++; if (/Final Four|National/.test(h[6])) x.f++; if (h[6] === 'National champion') x.c++; } }

/** Odds that a player goes into coaching one day. A good basketball mind helps, and yours are more likely because you know them. */
export function maybeAlum(s: GameState, p: Player, tid: number, why: LeaveWhy, rng: Rng) {
  if (why === 'portal' || why === 'minutes' || why === 'service' || why === 'mission' || !s.coaches) return; const mine = tid === s.uid; const iq = p.r[A.IQ]; const gp = p.hist.reduce((a, h) => a + (h[1] === tid ? h[2] : 0), 0); const rows = p.hist.filter((h) => h[1] === tid); const from = rows[0]?.[0] ?? s.season;
  const odds = why === 'coaching' ? 1 : 0.013 * clamp(1 + (iq - 62) * 0.045, 0.3, 3) * (mine ? 12 : 1) * (p.ovr >= 82 ? 1.6 : 1);
  const pl: PlayLine = { t: tid, a: from, b: s.season, pos: p.pos, gp, pts: Math.round(rows.reduce((a, h) => a + h[3] * h[2], 0)), ovr: p.ovr, ...(p.real || (s.rules.realRosters && p.id < 90000) ? { real: 1 as const } : {}), ...(mine ? { me: 1 as const } : {}) }; const born = s.season - 18 - p.yr;
  if (rng.chance(odds)) (s.alum ??= []).push({ name: p.name, home: p.home, born, iq, on: s.season + (why === 'coaching' ? 1 : why === 'draft' || p.ovr >= 84 ? rng.int(6, 14) : why === 'overseas' || p.ovr >= 76 ? rng.int(3, 9) : rng.int(1, 3)), pl, ...(p.kin ? { kin: p.kin } : {}) });
  // Invented players have invented sons. Nobody makes up a family for a real one.
  if (!pl.real && rng.chance(mine ? 0.3 : p.ovr >= 82 ? 0.09 : 0.003)) (s.sons ??= []).push({ cls: s.season + rng.int(20, 31), name: heir(p.name), kin: { n: p.name, t: tid, r: 'player', y: [from, s.season] }, stars: rng.weighted([1, 2, 3, 4, 5], (k) => [0, 1, 2, 3, 2 + Math.max(0, p.ovr - 78) * 0.25, 0.6 + Math.max(0, p.ovr - 82) * 0.2][k]), home: p.home });
}

export interface Arrival { c: CoachRec; home: boolean }
/** Runs each spring before the carousel turns: everybody ages, and former players start as assistants. */
export function coachingYear(s: GameState): Arrival[] {
  const rng = new Rng(hashSeed(s.seed, 'coachyear', s.season)); const list = s.coaches!; const staff = new Set(s.staff.map((a) => a.cid)); const out: Arrival[] = [];
  for (const c of list) { const age = ageOf(s, c); if (c.r === 'H') { c.rate = s.teams[c.t].coachRating; continue; } if (c.r === 'A') { c.rate = Math.round(clamp(c.rate + (c.pl ? 2.7 : 0.9) + rng.norm() * 1.6, 14, c.pl ? 90 : 84)); if (!staff.has(c.id) && age > 62 && rng.chance((age - 61) * 0.14)) { close(s, c); c.r = 'R'; } } else if (c.r === 'F' && (s.season - (c.off ?? s.season) > 3 || age > 67)) c.r = 'R'; }
  const due = (s.alum ?? []).filter((a) => a.on <= s.season); s.alum = (s.alum ?? []).filter((a) => a.on > s.season);
  for (const a of due) {
    const home = rng.chance(0.55); const mine = a.pl.t === s.uid; const tid = home && !mine ? a.pl.t : pickSchool(s, rng, a); const rate = clamp(16 + a.iq * 0.32 + (a.pl.ovr - 62) * 0.22 + rng.norm() * 6, 20, 66);
    const c: CoachRec = { id: s.nextId++, name: a.name, r: 'A', t: tid, born: a.born, home: a.home, alma: a.pl.t, rate: Math.round(rate), st: [stint(tid, 'A', s.season + 1)], pl: a.pl, ...(a.kin ? { kin: a.kin } : {}) };
    if (mine && home) { c.r = 'F'; c.t = -1; c.st = []; c.off = s.season; } list.push(c); out.push({ c, home: c.t === a.pl.t || (mine && home) });
  }
  prune(s); return out;
}
function pickSchool(s: GameState, rng: Rng, a: Alum): number { const st = stateOf(a.home); const P = s.teams[a.pl.t].prestige; return rng.weighted(TEAMS, (t) => (t.id === s.uid ? 0 : Math.exp(-(((s.teams[t.id].prestige - P + 8) / 16) ** 2)) * (1 + closeness(st, t.state)))).id; }
/** Retired coaches stay on the books if they won a lot, played here or worked for you. */
function prune(s: GameState) { const keep = (c: CoachRec) => c.r !== 'R' || c.pl?.me || c.aide || careerRecord(s, c).w >= 250; if (s.coaches!.some((c) => !keep(c))) s.coaches = s.coaches!.filter(keep); }

function close(s: GameState, c: CoachRec) { const x = openAt(c); if (!x) return; if (x.a > s.season) c.st.pop(); else x.b = s.season; }
/** Takes a head coach off the bench he is on. */
export function release(s: GameState, tid: number, why: ExitWhy) { const t = s.teams[tid]; const c = coachById(s, t.cid); t.cid = undefined; if (!c) return; close(s, c); if (why !== 'left') { c.r = why === 'retired' ? 'R' : 'F'; c.off = s.season; c.t = -1; } }

// ----------------------------------------------------------------- hiring
/** What a school sees in him. A former player gets the benefit of the doubt, most of all where he played. */
export function fit(c: CoachRec, tid: number): number { return c.rate + (c.r === 'H' ? 4 : c.r === 'F' ? 1 : 0) + (c.pl?.t === tid ? 13 : c.alma === tid ? 7 : 0) + (c.pl ? 3 : 0) + (stateOf(c.home) === TEAMS[tid].state ? 2 : 0); }
/** Time on a bench before anyone hands him a program. Former players need less of it, and least of all at their own school. */
const seasoned = (s: GameState, c: CoachRec, tid: number) => { const first = c.st.find((x) => x.r === 'A')?.a ?? s.season; const yrs = s.season - first + 1; const home = c.pl?.t === tid; return c.pl ? yrs >= (home ? 3 : 4) && ageOf(s, c) >= (home ? 27 : 28) && (s.teams[tid].prestige < 74 || home || c.rate >= 66) : ageOf(s, c) >= 33 && yrs >= 1; };
function willing(s: GameState, c: CoachRec, tid: number): boolean { if (c.r === 'R' || ageOf(s, c) > 65) return false; if (c.r === 'F') return !(c.st[c.st.length - 1]?.t === tid && c.off === s.season); if (c.r === 'A') return seasoned(s, c, tid); const t = s.teams[c.t], P = s.teams[tid].prestige; return c.t !== tid && t.coachYears >= 2 && (P >= t.prestige + 7 || ((c.pl?.t === tid || c.alma === tid) && P >= t.prestige - 3)); }
/** Candidates around the level a job calls for, best first. Each comes with the grade the school gives him. */
export function shortlist(s: GameState, tid: number, rng: Rng, n: number, busy: Set<number> = new Set()): { c: CoachRec; grade: number }[] {
  const need = 27 + s.teams[tid].prestige * 0.64; const pool = s.coaches!.filter((c) => !busy.has(c.id) && willing(s, c, tid)); const out: { c: CoachRec; grade: number }[] = [];
  for (let k = 0; k < n && pool.length > out.length; k++) { const want = need + rng.norm() * 6; let best: CoachRec | null = null, bv = 1e9; for (const c of pool) { if (out.some((x) => x.c === c)) continue; const v = Math.abs(fit(c, tid) - want) - (c.pl?.t === tid ? 5 : 0) + rng.next() * 5; if (v < bv) { bv = v; best = c; } } if (best) out.push({ c: best, grade: Math.round(want) }); }
  return out.sort((a, b) => b.grade - a.grade);
}
/** Puts him on the bench. Returns the school whose head job he left open, or -1. */
export function seat(s: GameState, c: CoachRec, tid: number, grade: number): number {
  const from = c.r === 'H' ? c.t : -1; if (from >= 0) release(s, from, 'left'); else close(s, c); if (s.staff.some((a) => a.cid === c.id)) { s.staff = s.staff.filter((a) => a.cid !== c.id); c.aide = 1; }
  const t = s.teams[tid]; c.r = 'H'; c.t = tid; delete c.it; delete c.off; c.st.push(stint(tid, 'H', s.season + 1)); t.cid = c.id; t.coach = c.name; t.coachRating = clamp(Math.round(grade), 20, 96); t.coachYears = 0; c.rate = t.coachRating; return from;
}
/** Every bench keeps at least one assistant who might be next. */
export function restock(s: GameState) { const rng = new Rng(hashSeed(s.seed, 'restock', s.season)); const have = new Set(s.coaches!.filter((c) => c.r === 'A').map((c) => c.t)); for (const T of TEAMS) if (T.id !== s.uid && !have.has(T.id)) { const c = makeCoach(s, rng, T.id, 'A', 18 + s.teams[T.id].prestige * 0.48 + rng.norm() * 8); c.st[0].a = s.season + 1; maybeSon(s, rng, c, s.season + 5); } }
/** Assistants who came with the school you just took look for work, and your own come along. */
export function moveOffice(s: GameState, tid: number) { const mine = new Set(s.staff.map((a) => a.cid)); for (const c of s.coaches!) if (c.r === 'A') { if (mine.has(c.id)) { close(s, c); c.t = tid; c.st.push(stint(tid, 'A', s.season + 1)); } else if (c.t === tid) { close(s, c); c.r = 'F'; c.t = -1; c.off = s.season; } } }

// ------------------------------------------------------------- your bench
/** Former players of your school who would come and work for you. */
export function homecoming(s: GameState): Assistant[] {
  const mine = new Set(s.staff.map((a) => a.cid)); return (s.coaches ?? []).filter((c) => !mine.has(c.id) && (c.r === 'F' || c.r === 'A') && c.pl && (c.pl.t === s.uid || c.pl.me)).sort((a, b) => b.rate - a.rate).slice(0, 3).map((c) => { const v = (k: string, up: number) => Math.round(clamp(c.rate + up + ((hashSeed(c.id, k) % 200) / 100 - 1) * 11, 12, 96)); const a: Assistant = { id: c.id, name: c.name, training: v('t', 8), scouting: v('s', 5), charisma: v('c', 10), medical: v('m', -4), need: 0, cid: c.id }; a.need = Math.round(clamp((a.training + a.scouting + a.charisma) / 3 - 30, 0, 80)); return a; });
}
export function hireAide(s: GameState, a: Assistant) { s.pool = s.pool.filter((x) => x !== a); s.staff.push(a); const c = coachById(s, a.cid); if (!c) return; close(s, c); c.r = 'A'; c.t = s.uid; delete c.off; c.aide = 1; c.st.push(stint(s.uid, 'A', s.season + 1)); }
export function dropAide(s: GameState, a: Assistant) { s.staff = s.staff.filter((x) => x !== a); s.pool.unshift(a); const c = coachById(s, a.cid); if (!c) return; close(s, c); c.r = 'F'; c.t = -1; c.off = s.season; }
/** Everyone in coaching who played or worked for you. */
export const tree = (s: GameState) => (s.coaches ?? []).filter((c) => c.pl?.me || c.aide).sort((a, b) => 'HAFR'.indexOf(a.r) - 'HAFR'.indexOf(b.r) || careerRecord(s, b).w - careerRecord(s, a).w);

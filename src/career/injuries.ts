/** Injuries: what happens, how long it takes, playing through it, and what that costs later. */
import { TEAMS } from '../data/loader';
import { STAT, STAT_N } from '../data/types';
import { A, ovrOf } from '../sim/ratings';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { mail } from './mail';
import { lastName, playerPost, post, story } from './media';
import type { Assistant, Game, GameState, Injury, Player } from './types';

export interface InjuryType {
  name: string; part: string; w: number;
  /** Recovery window in days for an average medical staff. */
  days: [number, number];
  /** Most games he may play on it. Zero means he cannot. */
  games: number;
  /** Share of his ability he keeps while playing hurt. */
  form: number;
  /** Odds that each game played on it makes it worse. */
  risk: number;
  /** Lasting damage: ability and durability points at stake. */
  toll: number;
  /** Damage lands even with perfect care. */
  severe?: 1;
}
export const INJURIES: InjuryType[] = [
  { name: 'Sprained ankle', part: 'ankle', w: 20, days: [4, 11], games: 6, form: 0.93, risk: 0.09, toll: 1 },
  { name: 'High ankle sprain', part: 'ankle', w: 7, days: [18, 40], games: 3, form: 0.86, risk: 0.2, toll: 3 },
  { name: 'Knee tendinitis', part: 'knee', w: 8, days: [6, 20], games: 12, form: 0.94, risk: 0.07, toll: 3 },
  { name: 'Hamstring strain', part: 'hamstring', w: 9, days: [9, 27], games: 2, form: 0.87, risk: 0.26, toll: 2 },
  { name: 'Groin strain', part: 'groin', w: 6, days: [8, 24], games: 3, form: 0.89, risk: 0.2, toll: 2 },
  { name: 'Bruised thigh', part: 'thigh', w: 9, days: [3, 8], games: 4, form: 0.95, risk: 0.05, toll: 0 },
  { name: 'Back spasms', part: 'back', w: 7, days: [4, 14], games: 6, form: 0.91, risk: 0.11, toll: 2 },
  { name: 'Concussion', part: 'head', w: 6, days: [7, 20], games: 0, form: 0, risk: 0, toll: 0 },
  { name: 'Broken nose', part: 'face', w: 3, days: [5, 12], games: 20, form: 0.97, risk: 0.02, toll: 0 },
  { name: 'Dislocated finger', part: 'hand', w: 7, days: [6, 18], games: 10, form: 0.93, risk: 0.05, toll: 0 },
  { name: 'Broken hand', part: 'hand', w: 4, days: [28, 48], games: 0, form: 0, risk: 0, toll: 1 },
  { name: 'Sprained shoulder', part: 'shoulder', w: 5, days: [10, 30], games: 5, form: 0.9, risk: 0.13, toll: 2 },
  { name: 'Torn labrum', part: 'shoulder', w: 1.6, days: [95, 150], games: 10, form: 0.88, risk: 0.15, toll: 4 },
  { name: 'Sprained MCL', part: 'knee', w: 4, days: [16, 42], games: 3, form: 0.85, risk: 0.24, toll: 3 },
  { name: 'Torn meniscus', part: 'knee', w: 2.6, days: [30, 60], games: 3, form: 0.84, risk: 0.28, toll: 4 },
  { name: 'Stress fracture, foot', part: 'foot', w: 2.4, days: [45, 85], games: 2, form: 0.86, risk: 0.35, toll: 5, severe: 1 },
  { name: 'Torn ACL', part: 'knee', w: 1.7, days: [215, 310], games: 0, form: 0, risk: 0, toll: 6, severe: 1 },
  { name: 'Torn Achilles', part: 'leg', w: 0.5, days: [270, 370], games: 0, form: 0, risk: 0, toll: 9, severe: 1 },
  { name: 'Illness', part: 'body', w: 9, days: [2, 6], games: 2, form: 0.9, risk: 0.04, toll: 0 },
];
/** When a hurt player gets worse, this is where he lands. */
const WORSE: Record<string, number> = { ankle: 1, knee: 14, hamstring: 3, groin: 4, back: 6, hand: 10, shoulder: 12, foot: 15 };
const PRACTICE_SAFE = new Set([8, 16, 17]);

/** Days since year zero, so a February injury can run into next season. */
export function careerDay(s: GameState): number {
  const off = ['review', 'realign', 'carousel', 'staff', 'training', 'retention', 'portal', 'final'].indexOf(s.phase);
  return s.season * 365 + (off >= 0 ? 160 + off * 14 : s.phase === 'season' ? s.day : -20);
}
export const durability = (p: Player) => p.dur ?? (p.dur = 58 + (hashSeed(p.id, 'dur') % 39));
/** The bench doctor's grade: mostly the head athletic trainer, partly the assistants. */
export function medicalRating(s: GameState, tid = s.uid): number {
  if (tid !== s.uid) return clamp(28 + s.teams[tid].prestige * 0.55, 20, 92);
  const a = s.staff.length ? s.staff.reduce((x, y) => x + (y.medical ?? 45), 0) / s.staff.length : 35; return clamp((s.trainer?.medical ?? 40) * 0.72 + a * 0.28, 5, 99);
}
/** 1.0 for an average staff, 0.74 for the best, 1.26 for the worst. */
export const careFactor = (med: number) => 1.26 - med * 0.0053;
export function makeTrainer(rng: Rng, id: number, name: string, level: number): Assistant { return { id, name, training: 0, scouting: 0, charisma: 0, medical: Math.round(clamp(level + rng.norm() * 12, 10, 98)), need: Math.round(clamp(level - 14, 0, 90)) }; }

export const daysLeft = (s: GameState, p: Player) => (p.inj ? Math.max(0, p.inj.until - careerDay(s)) : 0);
export const sitting = (p: Player) => p.rs === 1 || p.sit != null || (!!p.inj && p.inj.plan === 'rest');
export const gamesLeftOn = (p: Player) => (p.inj ? Math.max(0, INJURIES[p.inj.k].games - p.inj.games) : 0);
/** Ratings while he plays hurt. */
export function hurtRatings(p: Player): number[] { const f = INJURIES[p.inj!.k].form || 0.8; return p.r.map((v, i) => (i === A.IQ || i === A.FTS || i === A.DIS ? v : Math.round(v * f))); }
export function windowText(s: GameState, p: Player): string {
  if (!p.inj) return ''; if (p.inj.career) return 'Career over'; const gone = careerDay(s) - p.inj.on; const [a, b] = p.inj.est; const lo = Math.max(1, a - gone), hi = Math.max(1, b - gone); const f = (d: number) => (d < 14 ? [d, 'day'] : d < 70 ? [Math.round(d / 7), 'week'] : [Math.round(d / 30), 'month']) as [number, string];
  const [x, u] = f(lo), [y, w] = f(hi); return u === w ? (x === y ? `about ${x} ${u}${x > 1 ? 's' : ''}` : `${x} to ${y} ${w}s`) : `${x} ${u}${x > 1 ? 's' : ''} to ${y} ${w}${y > 1 ? 's' : ''}`;
}

/** Share of the worst injuries that end a career: about one a decade across all of Division I. */
export const CAREER_ODDS = 0.0025;
/** Puts a player on the injury list. The staff's window is wider when the staff is weaker. */
export function injure(s: GameState, tid: number, p: Player, k: number, rng: Rng, how: string): Injury {
  const T = INJURIES[k]; const med = medicalRating(s, tid); const c = careFactor(med); const real = Math.max(2, Math.round((T.days[0] + (T.days[1] - T.days[0]) * rng.next()) * c)); const fog = 0.1 + (100 - med) * 0.0035;
  const now = careerDay(s); p.inj = { k, on: now, until: now + real, est: [Math.max(1, Math.round(real * (1 - fog * rng.range(0.5, 1)))), Math.round(real * (1 + fog * rng.range(0.5, 1))) + 1], plan: 'rest', games: 0 };
  if (T.severe && rng.chance(CAREER_ODDS)) p.inj.career = 1;
  const mine = tid === s.uid; if (!mine || s.medAuto) p.inj.plan = staffPlan(s, p);
  if (mine) {
    const w = windowText(s, p); const opt = p.inj.career ? 'The doctors have told him not to play again. He will stay on scholarship and leave the roster in the spring.' : T.games && real > 3 ? `He can play through it for up to ${T.games} ${T.games === 1 ? 'game' : 'games'}, at ${Math.round(T.form * 100)}% and with some risk. It is your call on the Medical page.` : T.games ? `He could play through it if you need him.` : 'He cannot play until he is cleared.';
    mail(s, s.trainer?.name ?? 'Athletic trainer', `${p.name}: ${T.name.toLowerCase()}`, `${how} ${p.inj.career ? '' : `We expect him back in ${w}. `}${opt}`, 'team', '/team/medical');
  }
  if (mine || p.ovr >= 78 || p.inj.career) story(s, p.inj.career ? 'careerInjury' : mine ? 'injuryMine' : 'injuryStar', { player: p.name, team: TEAMS[tid].name, injury: T.name.toLowerCase(), window: windowText(s, p), part: T.part }, [tid], 'injury', mine || p.ovr >= 84);
  if (mine) { const v = { p: lastName(p.name), part: T.part, w: windowText(s, p) }; post(s, 'team', 'team.injury', tid, v); post(s, 'fan', 'fan.injury', tid, v); if (!p.inj.career) playerPost(s, 'player.injury', tid, p, v); }
  return p.inj;
}
/** What a careful staff does without being asked. */
export function staffPlan(s: GameState, p: Player): 'rest' | 'play' { const i = p.inj!; const T = INJURIES[i.k]; if (i.career || !T.games || i.games >= T.games) return 'rest'; const left = daysLeft(s, p); return T.risk <= 0.09 && left <= 10 && T.form >= 0.91 && hashSeed(s.seed, p.id, i.on) % 100 < 55 ? 'play' : 'rest'; }

function pickType(rng: Rng, practice: boolean): number { return INJURIES.indexOf(rng.weighted(INJURIES, (t) => (practice && PRACTICE_SAFE.has(INJURIES.indexOf(t)) ? t.w * 0.5 : t.w))); }
/** Injury rate for a 30-minute night: a small everyday risk, plus the risk of whatever he is playing through. */
const nightly = (p: Player) => clamp(2.2 - durability(p) / 62, 0.4, 1.9) * (0.0075 + (p.inj ? -Math.log(1 - INJURIES[p.inj.k].risk) : 0));
/** Seconds on the floor before this player gets hurt tonight. The same seed gives the same answer live or simmed. */
export function hurtAt(s: GameState, g: { d: number; h: number; a: number }, p: Player): number { const u = Math.max(1e-9, (hashSeed(s.seed, s.season, g.d, g.h, p.id, 'inj') % 1e7) / 1e7); return (-Math.log(u) / nightly(p)) * 1800; }
export const injuriesOn = (s: GameState) => s.rules.injuries !== false;
/** Books injuries after a game from who played and how long. */
export function gameInjuries(s: GameState, g: Game, box: Int32Array): boolean {
  if (!injuriesOn(s)) return false; let any = false;
  for (const side of [0, 1] as const) {
    const tid = side ? g.a : g.h; const t = s.teams[tid]; if (!t) continue;
    t.roster.slice(0, 15).forEach((p, i) => {
      const sec = box[(side * 15 + i) * STAT_N + STAT.SEC]; if (!sec) return;
      if (p.inj) { p.inj.games++; p.inj.until += 1; if (gamesLeftOn(p) <= 0) p.inj.plan = 'rest'; any = true; }
      if (hurtAt(s, g, p) > sec + 1) return; const rng = new Rng(hashSeed(s.seed, s.season, g.d, p.id, 'type')); any = true;
      if (p.inj) { const T = INJURIES[p.inj.k]; const worse = WORSE[T.part] ?? p.inj.k; const was = p.inj.games; const inj = injure(s, tid, p, worse, rng, `He aggravated his ${T.part} tonight.`); inj.games = 0; p.dur = clamp(durability(p) - 2 - Math.min(4, was), 25, 99); }
      else injure(s, tid, p, pickType(rng, false), rng, `It happened tonight against ${g.h === tid ? (TEAMS[g.a]?.name ?? 'the visitors') : (TEAMS[g.h]?.name ?? 'the home team')}.`);
    });
  }
  return any;
}
/** Monday practice brings a few more. */
export function practiceInjuries(s: GameState, touched: (tid: number) => void) {
  if (!injuriesOn(s)) return; const rng = new Rng(hashSeed(s.seed, 'pinj', s.season, s.day));
  s.teams.forEach((t, tid) => { for (const p of t.roster) { if (p.inj) continue; if (!rng.chance(0.0042 * clamp(2.2 - durability(p) / 62, 0.4, 1.9))) continue; injure(s, tid, p, pickType(rng, true), rng, 'It happened in practice.'); touched(tid); } });
}
/** Clears anyone whose day has come and settles what playing hurt cost him. */
export function healUp(s: GameState, touched: (tid: number) => void) {
  const now = careerDay(s);
  s.teams.forEach((t, tid) => { for (const p of t.roster) { const i = p.inj; if (!i || i.career) continue; if (i.until <= now) { recover(s, tid, p); touched(tid); } else if (tid !== s.uid || s.medAuto) { const was = i.plan; i.plan = staffPlan(s, p); if (was !== i.plan) touched(tid); } } });
}
export function recover(s: GameState, tid: number, p: Player) {
  const i = p.inj!; const T = INJURIES[i.k]; delete p.inj; const rng = new Rng(hashSeed(s.seed, p.id, i.on, 'heal')); const med = medicalRating(s, tid);
  const stress = T.games ? i.games / T.games : 0; const base = T.severe ? T.toll * (1.25 - med * 0.008) : 0; const loss = base * rng.range(0.6, 1.2) + (rng.chance(stress * 0.85) ? T.toll * stress * rng.range(0.4, 1) : 0); const pts = Math.round(loss);
  if (pts > 0) { for (const k of [A.SPD, A.DNK, A.STA, A.PRD]) p.r[k] = Math.round(clamp(p.r[k] - pts * (k === A.SPD || k === A.DNK ? 1 : 0.6), 25, 99)); p.dur = clamp(durability(p) - Math.round(pts * 1.6 + stress * 3), 25, 99); p.ovr = ovrOf(p.r, p.pos); }
  if (tid !== s.uid) return; const wk = Math.max(1, Math.round((i.until - i.on) / 7)); const v = { p: lastName(p.name), w: wk === 1 ? 'week' : `${wk} weeks` }; if (T.days[1] > 14) { post(s, 'fan', 'fan.back', tid, v); playerPost(s, 'player.back', tid, p, v); }
  mail(s, s.trainer?.name ?? 'Athletic trainer', `${p.name} is cleared`, pts > 0 ? `The ${T.part} has healed, but he is not all the way back. He lost ${pts} ${pts === 1 ? 'point' : 'points'} of speed and lift${i.games ? `, and the ${i.games} ${i.games === 1 ? 'game' : 'games'} he played on it did not help` : ''}. Durability is now ${durability(p)}.` : `Full practice, no limits.${i.games ? ` Playing ${i.games} ${i.games === 1 ? 'game' : 'games'} on it did no lasting harm.` : ''}`, 'team', '/team/medical');
}
/** What the coach sees before deciding. */
export function outlook(s: GameState, p: Player): { worse: number; form: number; left: number; harm: string } { const T = INJURIES[p.inj!.k]; const perGame = 1 - Math.exp(-nightly(p)); void s; return { worse: clamp(perGame, 0, 0.9), form: T.form, left: gamesLeftOn(p), harm: T.toll === 0 ? 'No lasting effect' : T.toll <= 2 ? 'Small chance of losing speed' : T.toll <= 3 ? 'Could cost him speed and durability' : 'Likely to cost him speed and durability' }; }

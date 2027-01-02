/** Year-round recruiting: the board, weekly hours, scouting, interest, and signings. */
import { TEAMS } from '../data/loader';
import { closeness, stateOf } from '../data/names';
import { generateClass, type Recruit } from '../data/generator';
import { A, POT } from '../sim/ratings';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { earlySigning, fmt, weekOf } from './calendar';
import { forwardPool, promised, recruitAsk, wireAsk } from './nil';
import { mail } from './mail';
import { classBook } from './names';
import { kinStory } from './stories';
import { lastName, post, story } from './media';
import type { BoardEntry, GameState } from './types';

const memo = new Map<string, Recruit[]>();
export function classOf(s: GameState, cls: number): Recruit[] { const book = classBook(s, cls); const real = s.prospects ?? []; const k = `${s.seed}:${cls}:${real.length ? hashSeed(real.length, real[0][2], real[real.length - 1][2], real[0][1]) : ''}:${book ? `${s.names!.skip.length}.${book.sons.reduce((n, x) => n + (x.cls === cls ? 1 : 0), 0)}` : ''}`; let c = memo.get(k); if (!c) { c = generateClass(cls, s.seed, real, book); memo.set(k, c); if (memo.size > 14) memo.delete(memo.keys().next().value!); } return c; }
export function recruit(s: GameState, id: number): Recruit { const c = classOf(s, Math.floor(id / 10000)); const k = id % 10000; return c.find((r) => r.id === id) ?? c[k]; }
wireAsk((s, id, since) => recruitAsk(s, recruit(s, id), s.uid, since));

export const COST = { film: 4, email: 1, call: 3, scout: 14, home: 20, campus: 24, offer: 5 };
export type Action = keyof typeof COST;
export const ACTION_LABEL: Record<Action, string> = { film: 'Game film', email: 'E-mail', call: 'Phone call', scout: 'Scout game', home: 'Home visit', campus: 'Campus visit', offer: 'Scholarship offer' };
export const staffAvg = (s: GameState, k: 'training' | 'scouting' | 'charisma') => (s.staff.length ? s.staff.reduce((a, b) => a + b[k], 0) / s.staff.length : 30);
export const weeklyHours = (s: GameState) => Math.round(70 + s.coach.attrs.scouting * 0.35 + staffAvg(s, 'scouting') * 0.25 + s.staff.length * 8);
export const JUCO_OPENS = 92;
export const openTo = (s: GameState, r: Recruit) => r.kind === 'HS' || (r.cls === s.season && s.phase === 'season' && s.day >= JUCO_OPENS);
export const yearsOut = (s: GameState, r: Recruit) => r.cls - s.season;
export const GRADE = ['Senior', 'Junior', 'Sophomore', 'Freshman'];

const WANT = [0, 26, 40, 58, 74, 86];
/** How the program stacks up against what he expects. Zero is an even match. */
export function gap(s: GameState, r: Recruit, tid = s.uid): number { return s.teams[tid].prestige - (r.kind === 'JUCO' ? WANT[r.stars] - 8 : WANT[r.stars]) + (r.wants.prestige - 0.5) * -10; }
export function baseInterest(s: GameState, r: Recruit, tid = s.uid): number {
  const g = gap(s, r, tid); const near = closeness(stateOf(r.home), TEAMS[tid].state); const noise = (hashSeed(s.seed, r.id, tid) % 1000) / 1000 - 0.5;
  const need = s.teams[tid].roster.filter((p) => p.pos === r.pos && p.yr < 4 && p.ovr > r.ovr).length; const cha = tid === s.uid ? s.coach.attrs.charisma : s.teams[tid].coachRating;
  return clamp(46 + g * (g > 0 ? 0.75 : 1.15) + near * (3 + r.wants.home * 6) + noise * 18 + (cha - 50) * 0.14 + (r.kin?.t === tid ? 12 : 0) + (need ? -need * 2 * r.wants.minutes : 5 * r.wants.minutes) - yearsOut(s, r) * 3 - (r.to != null && r.to !== tid ? 14 : 0), 2, 82);
}
export function interestCap(s: GameState, r: Recruit): number { return clamp(100 + Math.min(0, gap(s, r) + 14) * 0.95 + closeness(stateOf(r.home), TEAMS[s.uid].state) * 3, 35, 100); }
export const interestOf = (s: GameState, r: Recruit) => s.board[r.id]?.interest ?? baseInterest(s, r);

/** Rival schools and how warm he is on each right now. A school he has already committed to is hard to catch. */
export function suitors(s: GameState, r: Recruit, n = 4): { tid: number; v: number }[] {
  const rng = new Rng(hashSeed(s.seed, 'suitors', r.id)); const st = stateOf(r.home); const want = WANT[r.stars]; const out: { tid: number; v: number }[] = []; const used = new Set([s.uid]); if (r.to != null && r.to !== s.uid) { used.add(r.to); out.push({ tid: r.to, v: 92 }); n--; }
  const w = TEAMS.map((t) => { const d = s.teams[t.id].prestige - want; return Math.exp(-(d * d) / 180) * (1 + closeness(st, t.state) * 0.8) * (s.teams[t.id].prestige / 50) * (r.kin?.t === t.id ? 6 : 1); });
  for (let k = 0; k < n; k++) { let sum = 0; for (let i = 0; i < w.length; i++) if (!used.has(i)) sum += w[i]; let x = rng.next() * sum, pick = 0; for (let i = 0; i < w.length; i++) { if (used.has(i)) continue; x -= w[i]; if (x <= 0) { pick = i; break; } } used.add(pick); const start = 48 + rng.next() * 18 - k * 5; const peak = 76 + rng.next() * 20 - k * 6; const yo = yearsOut(s, r); const prog = clamp(yo > 0 ? 0.25 - yo * 0.08 : s.phase === 'season' ? 0.45 + s.day / 45 : s.phase === 'camps' || s.phase === 'schedule' || s.phase === 'preseason' ? 0.42 : 1, 0, 1); out.push({ tid: pick, v: Math.round(start + (peak - start) * prog) }); }
  return out.sort((a, b) => b.v - a.v);
}

export function addToBoard(s: GameState, id: number) { if (!s.board[id]) s.board[id] = { interest: baseInterest(s, recruit(s, id)), film: 0, camp: 0, scout: 0, home: 0, campus: 0, offer: null, floor: 100, touched: weekOf(s.day), called: -99, auto: 1, pri: 2, since: s.season }; return s.board[id]; }
export const dropFromBoard = (s: GameState, id: number) => { delete s.board[id]; };

export function blocked(s: GameState, r: Recruit, a: Action): string | null {
  const b = s.board[r.id]; if (s.signed[r.id] != null) return 'Already signed'; if (!openTo(s, r)) return 'Opens February 1'; if (s.hours < COST[a]) return `Needs ${COST[a]} hours`;
  if (a === 'film' && b?.film) return 'Already watched'; if (a === 'scout' && (b?.scout ?? 0) >= 2) return 'Two scout games is the limit'; if (a === 'home' && (b?.home ?? 0) >= 3) return 'Three home visits is the limit';
  if ((a === 'home' || a === 'campus' || a === 'offer') && yearsOut(s, r) > 1) return 'Opens in his junior year'; if (a === 'campus' && b?.campus) return 'Already visited';
  if (a === 'offer') { if (yearsOut(s, r) > 0) return 'Offers go to seniors'; if (b?.offer != null) return 'Offer is out'; if ((b?.interest ?? 0) < 80) return 'Wait for 80% interest'; } return null;
}
/** Runs one action and returns what happened in a sentence. */
export function act(s: GameState, id: number, a: Action, pct = 100): string {
  const r = recruit(s, id); const no = blocked(s, r, a); if (no) return no; const b = addToBoard(s, id); s.hours -= COST[a]; b.touched = weekOf(s.day);
  const recept = clamp(1 + gap(s, r) * 0.011, 0.35, 1.25) * (1 + (s.coach.attrs.charisma * 0.7 + staffAvg(s, 'charisma') * 0.3 - 50) * 0.006); const cap = interestCap(s, r); const up = (v: number) => { const x = b.interest; b.interest = clamp(b.interest + v * recept, 0, cap); return b.interest - x; };
  switch (a) {
    case 'film': b.film = 1; return `Film is in on ${r.name}. First ratings are on his card.`;
    case 'email': return `Sent. ${r.name} stays warm this week.`;
    case 'call': { if (b.called === weekOf(s.day)) return `${r.name} picked up again. No extra movement this week.`; b.called = weekOf(s.day); const g = up(2.2); return `Good call with ${r.name}. Interest ${g >= 0.5 ? `up ${g.toFixed(0)}` : 'has topped out'}.`; }
    case 'scout': { b.scout = (b.scout + 1) as 1 | 2; b.film = 1; up(3); return b.scout === 2 ? `Second look done. You have ${r.name}'s exact ratings.` : `You saw ${r.name} live. Ratings are now within two points.`; }
    case 'home': { b.home = (b.home + 1) as 1 | 2 | 3; const g = up([13, 11, 9][b.home - 1]); return `Home visit with ${r.name}'s family. Interest up ${g.toFixed(0)}.`; }
    case 'campus': { b.campus = 1; const [e0] = earlySigning(s.season); const timing = s.phase === 'season' && s.day <= e0 + 7 && s.day >= e0 - 21 ? 1.3 : 1; const t = s.teams[s.uid]; const g = up(17 * timing * (t.w > t.l ? 1.08 : 1)); return `${r.name} toured campus. Interest up ${g.toFixed(0)}.`; }
    case 'offer': return setOffer(s, id, pct);
  }
}
/** Sets or changes an NIL offer. Going over 100% raises his floor for good; cutting it later costs trust. */
export function setOffer(s: GameState, id: number, pct: number): string {
  const r = recruit(s, id); const b = addToBoard(s, id); const before = b.offer; const cap = interestCap(s, r); const pull = (x: number) => (x >= 100 ? (x - 100) * 0.09 : (x - 100) * 0.16);
  if (before == null) b.interest = clamp(b.interest + 4 + pull(pct), 0, Math.min(100, cap + (pct > 100 ? 5 : 0)));
  else { if (pct < b.floor && b.floor > 100) { b.interest = clamp(b.interest - 6 - (b.floor - pct) * 0.15, 0, 100); } b.interest = clamp(b.interest + pull(pct) - pull(before), 0, Math.min(100, cap + (pct > 100 ? 5 : 0))); }
  b.offer = pct; if (pct > 100 && pct > b.floor) b.floor = pct;
  const pts = Math.round((recruitAsk(s, r, s.uid, b.since) * pct) / 100); return `Offer to ${r.name}: scholarship plus ${pts} NIL points (${pct}%).`;
}

export function openScholarships(s: GameState): number { const max = s.rules.fiveYear ? 5 : 4; const back = s.teams[s.uid].roster.filter((p) => p.yr < max || p.rs === 1).length; return 13 - back - s.commits.filter((c) => c.season === s.season).length; }

/** What the staff can see. `err` is the plus or minus on each number; null means unknown. */
export interface Scouted { ovr: number | null; ovrErr: number; attrs: (number | null)[]; err: number; pot: string }
export function scouted(s: GameState, r: Recruit): Scouted {
  const b = s.board[r.id]; const lvl = !b ? 0 : b.scout === 2 ? 4 : b.scout === 1 || b.camp ? 3 : b.film ? 2 : 0; const sk = s.coach.attrs.scouting; const err = lvl === 4 ? 0 : lvl === 3 ? 2 : lvl === 2 ? Math.round(6 - sk * 0.03) : 0;
  const yo = Math.max(0, yearsOut(s, r)); const n = (i: number) => ((hashSeed(s.seed, r.id, i, lvl) % 2001) / 1000 - 1) * err; const drop = yo * 4.5; const key = b?.film ? topAttrs(r, 6 + Math.round(sk / 14)) : null;
  return { ovr: lvl ? Math.round(r.ovr - drop + n(77)) : null, ovrErr: lvl === 2 ? Math.max(2, err - 1) : err, err, attrs: r.r.map((v, i) => (lvl >= 3 || (lvl === 2 && key!.includes(i)) ? Math.round(clamp(v - (i === A.FTS ? 0 : drop) + n(i), 25, 99)) : null)), pot: b && (b.film || b.camp || b.scout) ? POT[r.pot] : '?' };
}
const topAttrs = (r: Recruit, n: number) => r.r.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, n).map((x) => x[1]);

// -------------------------------------------------------------- weekly cycle
/** Scholarships each CPU program will fill from high school. */
function hsNeeds(s: GameState): Int16Array { const max = s.rules.fiveYear ? 5 : 4; const taken = new Int16Array(s.teams.length); for (const [id, t] of Object.entries(s.signed)) if (Math.floor(+id / 10000) === s.season) taken[t]++; return Int16Array.from(s.teams.map((t, i) => { const gone = t.roster.filter((p) => p.yr >= max && p.rs !== 1).length; return Math.max(0, Math.min(5, Math.ceil(gone * 0.62) + 1) - taken[i]); })); }

/** CPU programs sign seniors in rank order. `pull` scales how many decide today. */
export function nationalSignings(s: GameState, pull: number, atStart = false) {
  const rng = new Rng(hashSeed(s.seed, 'sign', s.season, s.day, s.phase)); const needs = hsNeeds(s); if (!atStart) needs[s.uid] = 0; const cls = classOf(s, s.season); const RATE = [0, 0.3, 0.6, 0.82, 0.93, 0.95];
  for (const r of cls) {
    if (r.kind !== 'HS' || s.signed[r.id] != null) continue; const b = s.board[r.id]; if (b && (b.offer != null || b.interest > 70)) continue;
    // A real commitment stands. A real prospect with none when his class was read is still there to be recruited.
    if (r.to != null && (atStart || r.to !== s.uid)) { if (atStart || rng.chance(Math.min(1, pull * 1.3))) { s.signed[r.id] = r.to; needs[r.to]--; if (!atStart) headline(s, r, r.to); } continue; }
    if (atStart && r.real) continue; if (!rng.chance(RATE[r.stars] * pull)) continue;
    signElsewhere(s, r, needs, rng);
  }
}
function signElsewhere(s: GameState, r: Recruit, needs: Int16Array, rng: Rng) {
  for (const x of suitors(s, r)) if (needs[x.tid] > 0 && rng.chance(0.7)) { s.signed[r.id] = x.tid; needs[x.tid]--; headline(s, r, x.tid); return x.tid; }
  const st = stateOf(r.home); const want = WANT[r.stars]; let best = -1, bv = -1e9; for (let k = 0; k < 24; k++) { const i = Math.floor(rng.next() * s.teams.length); if (needs[i] <= 0) continue; const v = -Math.abs(s.teams[i].prestige - want - 4) + closeness(st, TEAMS[i].state) * 5 + rng.next() * 8; if (v > bv) { bv = v; best = i; } }
  if (best >= 0) { s.signed[r.id] = best; needs[best]--; } return best;
}
export function commit(s: GameState, r: Recruit, cost: number) {
  s.signed[r.id] = s.uid; s.commits.push({ id: r.id, cost, season: s.season }); headline(s, r, s.uid); const v = { p: lastName(r.name), pos: r.pos, home: r.home || 'parts unknown', stars: r.stars, cls: r.cls };
  post(s, 'team', 'team.signing', s.uid, v); post(s, 'fan', 'fan.commit', s.uid, v); if (!r.real) { const x = post(s, 'player', 'player.commit', s.uid, v, { id: r.id, name: r.name, num: -1 } as never); delete x.pid; }
}
/** Real prospects who had already committed to your school are yours from the first day. */
export function inherit(s: GameState) { for (const r of classOf(s, s.season)) if (r.to === s.uid && s.signed[r.id] == null) { s.signed[r.id] = s.uid; s.commits.push({ id: r.id, cost: recruitAsk(s, r), season: s.season }); } }
/** Commitments worth a story: yours, and five-stars anywhere. */
function headline(s: GameState, r: Recruit, tid: number) { if (r.kin?.t === tid && (tid === s.uid || r.stars >= 4)) { kinStory(s, r, tid); if (tid !== s.uid) return; } if (r.kind !== 'HS' || (tid !== s.uid && r.rank > 12)) return; const o = suitors(s, r).find((x) => x.tid !== tid)?.tid ?? s.uid; story(s, r.real ? 'commitReal' : 'commit', { stars: r.stars, pos: r.pos, player: r.name, team: TEAMS[tid].name, rk: r.rank, cls: r.cls, o: TEAMS[o].name }, [tid], 'recruiting', tid === s.uid); }

/** Everything that happens Monday morning. */
export function recruitingWeek(s: GameState) {
  const rng = new Rng(hashSeed(s.seed, 'week', s.season, s.day)); const [e0, e1] = earlySigning(s.season); const early = s.day >= e0 && s.day < e1 + 7; const wk = weekOf(s.day);
  runAssistants(s);
  for (const [k, b] of Object.entries(s.board)) {
    const id = +k; const r = recruit(s, id); if (s.signed[id] != null) continue; const idle = wk - b.touched; const yo = yearsOut(s, r);
    if (idle >= 1) { b.interest = clamp(b.interest - (yo > 0 ? 1 : b.offer != null ? 3.5 : 2.2) * Math.min(3, idle), 0, 100); if (b.offer != null && idle === 2) { if (r.real) mail(s, 'Recruiting office', `${r.name} is cooling off`, `Nobody here has been in touch with ${r.name} for a couple of weeks, and his interest is slipping. Other schools are still calling.`, 'recruiting', '/recruiting'); else mail(s, r.name, 'Still interested?', `Haven't heard from you in a couple of weeks. Other schools are calling every day, coach.`, 'recruiting', '/recruiting'); } }
    if (yo > 0 || !openTo(s, r)) continue; const rival = suitors(s, r)[0]; const mine = b.interest + rng.norm() * 4;
    if (b.offer != null && b.interest >= 80 && mine > rival.v && rng.chance(early ? 0.85 : 0.28 + (b.interest - 80) * 0.02)) {
      if (openScholarships(s) <= -2) continue; const cost = Math.round((recruitAsk(s, r, s.uid, b.since) * b.offer) / 100); commit(s, r, cost);
      mail(s, r.real ? 'Recruiting office' : r.name, `${r.name} commits`, `${r.real ? '' : `I'm all in, coach. `}${r.stars}-star ${r.pos} ${r.name} of ${r.home || 'parts unknown'} signs with ${TEAMS[s.uid].name}. ${cost} NIL points are promised for next year.`, 'recruiting', '/recruiting');
    } else if (rng.chance(early ? (r.stars >= 3 ? 0.75 : 0.45) : r.kind === 'HS' ? 0.05 : 0.12) && (rival.v > b.interest - 4 || b.offer == null)) {
      s.signed[id] = rival.tid; if (b.offer != null || b.interest > 55 || b.pri === 3) mail(s, 'Recruiting office', `${r.name} picks ${TEAMS[rival.tid].name}`, `${r.stars}-star ${r.pos} ${r.name} signed with ${TEAMS[rival.tid].name}. You finished at ${Math.round(b.interest)}% interest; they had ${rival.v}%.`, 'recruiting', '/recruiting');
    }
  }
  if (early) nationalSignings(s, s.day < e0 + 7 ? 0.8 : 0.4); else if (s.day > e1) nationalSignings(s, 0.03);
  s.hours = weeklyHours(s); s.week = wk;
}
/** Assistants work every flagged target from the hours you left, highest priority first. */
export function runAssistants(s: GameState): number {
  if (!s.staff.length) return 0; let n = 0; const list = Object.entries(s.board).filter(([id, b]) => b.auto && s.signed[+id] == null).sort((a, b) => b[1].pri - a[1].pri || b[1].interest - a[1].interest); const wk = weekOf(s.day); const pass = (f: (id: number, b: BoardEntry, r: Recruit) => Action | null) => { for (const [k, b] of list) { const id = +k; const a = f(id, b, recruit(s, id)); if (a && !blocked(s, recruit(s, id), a)) { act(s, id, a); n++; } } };
  pass((_i, b) => (b.touched < wk ? 'email' : null)); pass((_i, b) => (b.called < wk ? 'call' : null)); pass((_i, b) => (!b.film ? 'film' : null));
  pass((_i, b, r) => (b.pri === 3 && b.home < 3 && yearsOut(s, r) <= 0 && b.interest < 92 ? 'home' : null));
  pass((_i, b, r) => (b.pri === 3 && b.offer == null && openScholarships(s) > 0 && recruitAsk(s, r, s.uid, b.since) <= offerRoom(s) ? 'offer' : null)); return n;
}

// -------------------------------------------------------------------- camps
export type CampTier = 'Intermediate' | 'Advanced' | 'Elite';
export const CAMP_TIERS: { tier: CampTier; text: string; stars: number[] }[] = [{ tier: 'Intermediate', text: 'One and two-star prospects. The best place to find a late bloomer.', stars: [1, 2] }, { tier: 'Advanced', text: 'Three-star prospects and a few on the rise.', stars: [3] }, { tier: 'Elite', text: 'Four and five-star prospects with every major program in the gym.', stars: [4, 5] }];
/** Ten players for a camp scrimmage: five spots a side, leaning toward your region. */
export function campField(s: GameState, tier: CampTier, day: number): Recruit[] {
  const rng = new Rng(hashSeed(s.seed, 'camp', s.season, tier, day)); const stars = CAMP_TIERS.find((c) => c.tier === tier)!.stars; const st = TEAMS[s.uid].state; const out: Recruit[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) { const pool = [s.season, s.season + 1].flatMap((c) => classOf(s, c)).filter((r) => r.kind === 'HS' && r.pos === pos && stars.includes(r.stars) && s.signed[r.id] == null); for (let k = 0; k < 2; k++) { const r = rng.weighted(pool.filter((x) => !out.includes(x)), (x) => 1 + closeness(stateOf(x.home), st) * 2.5 + (x.pot === 4 ? 0.8 : 0)); out.push(r); } }
  return out;
}
export function attendCamp(s: GameState, field: Recruit[]) { for (const r of field) { const b = s.board[r.id]; if (b) { b.camp = 1; b.interest = clamp(b.interest + 3, 0, interestCap(s, r)); } else { const n = addToBoard(s, r.id); n.camp = 1; n.auto = 0; n.pri = 1; n.interest = clamp(n.interest + 3, 0, 90); } } s.campDays = Math.max(0, s.campDays - 1); }
export const offerRoom = (s: GameState) => forwardPool(s) - promised(s);
export const signingNote = (s: GameState) => { const [a, b] = earlySigning(s.season); return s.day < a ? `Early signing opens ${fmt(s.season, a)}` : s.day <= b ? 'Early signing period is open' : s.day < JUCO_OPENS ? `JUCO and international board opens ${fmt(s.season, JUCO_OPENS)}` : 'JUCO and international board is open'; };

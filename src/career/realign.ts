/** Conference realignment: who leagues really want, a chain of replacements behind each move, your vetoes, and membership for the season. */
import { CONF, CONFS, TEAMS } from '../data/loader';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { story } from './media';
import { mail } from './mail';
import { ALIAS_FBS, CAP, CLIMB, FBS_LEAGUES, FLOOR, HBCU, JOINED, LIST_ONLY, NO_FBS, POWER, RADIUS, SOUTH, SOUTHERN, STANDING, TV_ERA, WISH, dealUp, miles } from './leagues';
import type { GameState, Move, RealignState } from './types';

const HOME = TEAMS.map((t) => t.conf); const START = TEAMS.map((t) => t.prestige); const ID = new Map(TEAMS.map((t) => [t.name, t.id]));
/** TEAMS carries this season's leagues, so a loaded career has to set them. */
export function applyMembership(s: GameState | null) { TEAMS.forEach((t, i) => (t.conf = s?.conf?.[i] ?? HOME[i])); }
export const homeLeague = (tid: number) => HOME[tid];
/** Schools that play top-level football. Football leagues want them; the Big East and the basketball leagues do not. */
const FBS = new Set(TEAMS.filter((t) => (FBS_LEAGUES.has(HOME[t.id]) && !NO_FBS.has(t.name)) || ALIAS_FBS[t.name]).map((t) => t.id));
export const playsFbs = (tid: number) => FBS.has(tid);
/** No league may be left with fewer members than this. */
export const HARD_FLOOR = 8;
/** Seasons a school stays put after changing leagues, and seasons a vetoed move stays off the table. */
export const STAY = 5, VETO_YEARS = 5;
type Map1 = string[];
const size = (m: Map1, c: string) => m.reduce((n, x) => n + (x === c ? 1 : 0), 0);
const mean = (m: Map1, c: string, v: (i: number) => number) => { let n = 0, a = 0; m.forEach((x, i) => { if (x === c) { n++; a += v(i); } }); return n ? a / n : 0; };
/** How good a league is right now: its place in the pecking order, nudged by how its members have done in this career. */
export const standing = (s: GameState, c: string, m: Map1 = TEAMS.map((t) => t.conf)) => STANDING[c] + clamp((mean(m, c, (i) => s.teams[i].prestige) - mean(HOME, c, (i) => START[i])) * 0.4, -5, 5);
/** Miles to the closest three members. */
export function reach(m: Map1, c: string, tid: number) { const d = m.flatMap((x, i) => (x === c && i !== tid ? [miles(TEAMS[i].state, TEAMS[tid].state)] : [])).sort((a, b) => a - b).slice(0, 3); return d.reduce((a, b) => a + b, 0) / (d.length || 1); }
const since = (s: GameState, tid: number) => s.moves?.find((v) => v.tid === tid)?.season ?? JOINED[TEAMS[tid].name] ?? 0;
/** A winning season makes your own school a hotter name. */
const heat = (s: GameState, tid: number) => (tid === s.uid ? clamp((s.teams[tid].w - 21) * 1.3, 0, 9) : 0);

/** How badly a league wants a school. Zero means it would never happen. */
export function appeal(s: GameState, m: Map1, to: string, tid: number): number {
  const t = TEAMS[tid], from = m[tid]; if (from === to || to === 'IVY' || from === 'IVY' || t.name === 'Army' || t.name === 'Navy') return 0;
  if (s.season + 1 - since(s, tid) < STAY) return 0; const no = s.vetoes?.[`${tid}>${to}`]; if (no != null && s.season - no < VETO_YEARS) return 0;
  if (s.season > TV_ERA && !dealUp(from, s.season)) return 0;
  const fbs = FBS.has(tid), ball = FBS_LEAGUES.has(to), wish = WISH[to]?.[t.name] ?? 0; const climb = fbs ? 0 : CLIMB[to]?.[t.name] ?? 0;
  // Nobody takes a step down.
  if (standing(s, to, m) - standing(s, from, m) < (climb ? 2 : 3)) return 0;
  const p = s.teams[tid].prestige + heat(s, tid); const avg = mean(m, to, (i) => s.teams[i].prestige); const far = reach(m, to, tid);
  // Football leagues add football schools. The rest leave them alone, apart from Connecticut.
  if (POWER.has(to) ? !fbs : ball ? !fbs && !climb && !wish : fbs) return 0;
  if (ALIAS_FBS[t.name] && !ALIAS_FBS[t.name].includes(to)) return 0;
  // The two HBCU leagues keep to themselves, and so do the members of the Southern leagues' map.
  if (HBCU.has(to) || HBCU.has(from) || (SOUTHERN.has(to) && !SOUTH.has(t.state))) return 0;
  if (from === 'BSKY' && !ball) return 0;
  const form = Math.exp(clamp((p - avg) / 12, -1.5, 1.5)); if (wish) return wish * (POWER.has(to) ? Math.pow(form, 0.3) : form); if (climb) return climb * Math.pow(form, 0.3) * 0.7; if (LIST_ONLY.has(to) && (tid !== s.uid || to === 'PAT' || (STANDING[to] === 100 && !POWER.has(from)))) return 0;
  // Power schools only leave for a league that truly wants them. Yours can also earn a call from the top two.
  if (POWER.has(from) && !(tid === s.uid && STANDING[to] === 100)) return 0;
  // Leagues with a short list only look past it for a school that has truly outgrown its own.
  const gate = POWER.has(to) ? 74 : to === 'BE' ? 70 : to === 'P12' ? 66 : to === 'A10' ? 58 : avg - 4; if (p < gate || (far > RADIUS[to] && !LIST_ONLY.has(to))) return 0;
  return (WISH[to] ? 1.5 : 1) * form * (LIST_ONLY.has(to) ? 1 : 1.6 - far / RADIUS[to]) * (from === 'PAT' ? 0.25 : 1);
}

const WHY: Record<string, string[]> = { power: ['a bigger television share', 'a national schedule', 'a richer revenue pool', 'a stronger recruiting footprint'], BE: ['a league built around basketball', 'bigger arenas and better television slots', 'more tournament bids'], ball: ['a new media deal', 'better bowl and bracket odds', 'more televised games', 'a stronger football home'], mid: ['a tougher league schedule', 'better bracket odds', 'more televised games', 'stronger opponents every week'], low: ['stronger opponents every week', 'shorter trips to better leagues', 'old regional rivals', 'a better seed for the league champion'] };
const reason = (to: string, rng: Rng) => rng.pick(WHY[POWER.has(to) ? 'power' : to === 'BE' ? 'BE' : FBS_LEAGUES.has(to) ? 'ball' : STANDING[to] >= 50 ? 'mid' : 'low']);

/** Adds one school to a league and fills the hole it leaves. Returns false, changing nothing, if no sensible move exists. */
function add(s: GameState, rng: Rng, m: Map1, st: RealignState, moved: Set<number>, to: string, up: number | undefined, depth = 0): boolean {
  if (depth > 6) return false; let pool = TEAMS.filter((t) => !moved.has(t.id)).map((t) => ({ id: t.id, w: appeal(s, m, to, t.id) })).filter((x) => x.w > 0);
  for (let tries = 0; tries < 8 && pool.length; tries++) {
    const pick = rng.weighted(pool, (x) => x.w)!.id; pool = pool.filter((x) => x.id !== pick); const from = m[pick]; const why = reason(to, rng);
    if (pick === s.uid) { if (st.invite) continue; moved.add(pick); st.invite = { to, why, up, fill: up != null }; return true; }
    const mark = st.moves.length, inv = st.invite, was = [...moved]; m[pick] = to; moved.add(pick); st.moves.push({ tid: pick, from, to, season: s.season + 1, why, up });
    if (size(m, from) < FLOOR[from]) add(s, rng, m, st, moved, from, pick, depth + 1);
    if (size(m, from) >= HARD_FLOOR) return true;
    for (const v of st.moves.splice(mark)) m[v.tid] = v.from; st.invite = inv; moved.clear(); was.forEach((x) => moved.add(x));
  }
  return false;
}
/** Chance that a power league expands this spring, up to 2034. After that the deals themselves decide. Television contracts end in 2030, 2031 and 2034, and leaving the ACC gets cheaper by 2030-31. */
export const powerOdds = (y: number) => (y < 2029 ? 0.04 : y <= 2032 ? 0.4 : y === 2033 ? 0.15 : y <= 2036 ? 0.3 : 0.12);
/** Decides the spring's moves. If your school is wanted, the offer waits for your answer. */
export function planRealign(s: GameState): RealignState {
  const st: RealignState = { moves: [], mood: 'quiet', invite: null, log: [], v: 2 }; if (s.rules.realign === false) return st;
  const rng = new Rng(hashSeed(s.seed, 'realign', s.season)); const m = TEAMS.map((t) => t.conf); const moved = new Set<number>(); const open = (l: string[]) => l.filter((c) => size(m, c) < CAP[c]); const go = (l: string[], w: (c: string) => number) => { const o = open(l); return o.length > 0 && add(s, rng, m, st, moved, rng.weighted(o, w)!, undefined); };
  for (const c of CONFS) if (c.id !== 'IVY' && size(m, c.id) < HARD_FLOOR) add(s, rng, m, st, moved, c.id, undefined);
  if (s.season > TV_ERA) { tvSpring(s, rng, m, st, moved); st.mood = moodOf(st); return st; }
  if (rng.chance(powerOdds(s.season))) { const to = rng.weighted(open(['SEC', 'B1G', 'B12']), (c) => (c === 'B12' ? 0.8 : 1)); const x = rng.next(); if (to) for (let k = 0; k < (x < 0.3 ? 1 : x < 0.85 || s.season < 2029 ? 2 : 4); k++) if (size(m, to) < CAP[to]) add(s, rng, m, st, moved, to, undefined); }
  if (rng.chance(size(m, 'BE') < 12 ? 0.35 : 0.1)) go(['BE'], () => 1);
  if (rng.chance(0.55)) go(['P12', 'A10', 'AMER', 'MW', 'MVC', 'WCC', 'CUSA', 'MAC', 'SBC'], (c) => (c === 'P12' && size(m, c) < 10 ? 3 : 1));
  const low = CONFS.filter((c) => STANDING[c.id] < 50 && c.id !== 'IVY').map((c) => c.id); if (rng.chance(0.7)) go(low, () => 1); if (rng.chance(0.25)) go(low, () => 1);
  st.mood = moodOf(st); return st;
}
const moodOf = (st: RealignState) => (!st.moves.length ? 'quiet' : st.moves.length > 5 || st.moves.filter((v) => POWER.has(v.to)).length > 1 ? 'wave' : 'ripple');
/** From 2035 on, only leagues whose television deal is running out can lose schools, so moves come in bunches around the big renewals. */
function tvSpring(s: GameState, rng: Rng, m: Map1, st: RealignState, moved: Set<number>) {
  const room = (c: string) => size(m, c) < CAP[c]; const pull = (to: string) => TEAMS.reduce((a, t) => a + (moved.has(t.id) ? 0 : appeal(s, m, to, t.id)), 0);
  const draw = (list: string[], n: number, w: (c: string) => number = () => 1) => { for (let k = 0; k < n; k++) { const o = list.filter((c) => room(c) && pull(c) > 0); const to = o.length ? rng.weighted(o, w)! : undefined; if (!to || !add(s, rng, m, st, moved, to, undefined)) return; } };
  // Leagues still short from an earlier spring look first, now that other schools are free to talk.
  for (const c of CONFS) if (c.id !== 'IVY' && size(m, c.id) < FLOOR[c.id] && rng.chance(0.7)) add(s, rng, m, st, moved, c.id, undefined);
  const big = [...POWER].filter((c) => dealUp(c, s.season)).length; if (rng.chance(big ? 0.85 : 0.3)) draw(['SEC', 'B1G', 'B12'], big ? rng.pick([1, 2, 2, 3]) : 1, (c) => (c === 'B12' ? 0.8 : 1));
  if (rng.chance(size(m, 'BE') < 12 ? 0.5 : 0.3)) draw(['BE'], 1);
  if (rng.chance(0.6)) draw(['P12', 'A10', 'AMER', 'MW', 'MVC', 'WCC', 'CUSA', 'MAC', 'SBC'], rng.chance(0.3) ? 2 : 1, (c) => (c === 'P12' && size(m, c) < 10 ? 3 : 1));
  if (rng.chance(0.7)) draw(CONFS.filter((c) => STANDING[c.id] < 50 && c.id !== 'IVY').map((c) => c.id), rng.chance(0.3) ? 2 : 1);
}
export function startRealign(s: GameState) {
  s.realign = planRealign(s); const r = s.realign;
  if (r.invite) mail(s, `${CONF.get(r.invite.to)!.name} commissioner`, `An invitation from the ${CONF.get(r.invite.to)!.name}`, `Our presidents voted this morning. We want ${TEAMS[s.uid].name}, and the pitch is ${r.invite.why}. Your athletic director wants your opinion before she answers.`, 'league', '/offseason');
}

// ------------------------------------------------- your say
/** The veto that stops this move: its own, or one on the move that opened the spot. Undefined while the move stands. */
export function stopper(r: RealignState, v: { up?: number; veto?: 1; tid?: number }): number | undefined { if (v.veto) return v.tid; if (v.up == null) return undefined; const p = r.moves.find((x) => x.tid === v.up); return p ? stopper(r, p) : undefined; }
export const standingMoves = (r: RealignState) => r.moves.filter((v) => stopper(r, v) == null);
/** Blocks a move, or lets it go ahead again. Replacements lined up behind it follow along. */
export function vetoMove(s: GameState, tid: number, on = true) { const v = s.realign?.moves.find((x) => x.tid === tid); if (!v || v.back || tid === s.uid) return; if (on) v.veto = 1; else delete v.veto; }
export function vetoAll(s: GameState, on = true) { for (const v of s.realign?.moves ?? []) if (v.up == null || !on) vetoMove(s, v.tid, on); }
const after = (s: GameState) => { const m = TEAMS.map((t) => t.conf); if (s.realign) for (const v of standingMoves(s.realign)) m[v.tid] = v.to; return m; };
/** Schools, other than yours, that moved earlier in this career and are not already on the list this spring. */
export function strays(s: GameState): number[] { const busy = new Set(s.realign?.moves.filter((v) => !v.veto).map((v) => v.tid)); return TEAMS.filter((t) => t.id !== s.uid && t.conf !== HOME[t.id] && !busy.has(t.id)).map((t) => t.id); }
/** Reverses an old move: the school returns to its real league next season. */
export function sendHome(s: GameState, tid: number): boolean { const r = s.realign; if (!r || !strays(s).includes(tid)) return false; const m = after(s); if (size(m, HOME[tid]) >= 22 || size(m, TEAMS[tid].conf) <= HARD_FLOOR) return false; r.moves = r.moves.filter((v) => v.tid !== tid); r.moves.push({ tid, from: TEAMS[tid].conf, to: HOME[tid], season: s.season + 1, why: 'a return to its old league', back: 1 }); return true; }
/** Puts every school that moved in this career back where it started. This spring's new moves are blocked too, so the map is the real one. */
export function sendAllHome(s: GameState) { vetoAll(s); const r = s.realign; if (!r) return; for (const tid of strays(s)) { r.moves = r.moves.filter((v) => v.tid !== tid); r.moves.push({ tid, from: TEAMS[tid].conf, to: HOME[tid], season: s.season + 1, why: 'a return to its old league', back: 1 }); } }
export function keepAway(s: GameState, tid: number) { const r = s.realign; if (r) r.moves = r.moves.filter((v) => !(v.tid === tid && v.back)); }
/** Your answer. Saying yes can open a hole behind you that another school fills; saying no can send the league to its next choice. */
export function answerInvite(s: GameState, yes: boolean) {
  const r = s.realign; const inv = r?.invite; if (!r || !inv || inv.answer || stopper(r, { up: inv.up }) != null) return; inv.answer = yes ? 'yes' : 'no'; const from = TEAMS[s.uid].conf; const m = after(s); const moved = new Set<number>(r.moves.map((v) => v.tid)); moved.add(s.uid); const rng = new Rng(hashSeed(s.seed, 'fill-behind', s.season));
  if (!yes) { r.log.push(`${TEAMS[s.uid].name} stayed put.`); if (inv.fill && size(m, inv.to) < FLOOR[inv.to]) add(s, rng, m, r, moved, inv.to, inv.up); return; }
  r.moves.push({ tid: s.uid, from, to: inv.to, season: s.season + 1, why: inv.why, up: inv.up }); m[s.uid] = inv.to; if (size(m, from) < FLOOR[from]) add(s, rng, m, r, moved, from, s.uid);
}

// ------------------------------------------------- making it official
function tell(s: GameState, v: Move) { const big = POWER.has(v.to) || v.to === 'BE'; const mine = TEAMS[s.uid].conf; if (big || v.from === mine || v.to === mine || v.tid === s.uid) story(s, 'realign', { team: TEAMS[v.tid].name, from: CONF.get(v.from)!.name, to: CONF.get(v.to)!.name, why: v.why }, [v.tid], 'league', big); }
/** News goes out once you leave the realignment page, so nothing you vetoed is ever reported. */
export function announceRealign(s: GameState) { const r = s.realign; if (r?.v !== 2) return; standingMoves(r).forEach((v) => tell(s, v)); }
/** Turns the page: new members play in their new league from the next schedule on. */
export function finishRealign(s: GameState) {
  const r = s.realign; if (!r) return; s.conf ??= {}; s.moves ??= []; s.vetoes ??= {}; for (const v of r.moves) if (v.veto) s.vetoes[`${v.tid}>${v.to}`] = s.season;
  for (const v of standingMoves(r)) { s.conf[v.tid] = v.to; s.moves.unshift({ tid: v.tid, from: v.from, to: v.to, season: v.season, why: v.why }); const d = CONF.get(v.to)!.tier - CONF.get(v.from)!.tier; if (d) s.teams[v.tid].prestige = clamp(s.teams[v.tid].prestige + d * 2.5, 5, 98); }
  s.moves.length = Math.min(s.moves.length, 120); s.realign = null; applyMembership(s);
}
/** For tests: names in the league tables that match no school. */
export const unknownNames = () => [...Object.values(WISH).flatMap((w) => Object.keys(w)), ...Object.values(CLIMB).flatMap((x) => Object.keys(x)), ...Object.keys(JOINED), ...NO_FBS, ...Object.keys(ALIAS_FBS)].filter((n) => !ID.has(n) && !CONF.has(n));

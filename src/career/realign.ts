/** Conference realignment: invitations every spring, a chain of replacements behind each one, and membership for the season. */
import { CONF, CONFS, TEAMS } from '../data/loader';
import { closeness } from '../data/names';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { story } from './media';
import { mail } from './mail';
import type { GameState, Move, RealignState } from './types';

const HOME = TEAMS.map((t) => t.conf);
/** TEAMS carries this season's leagues, so a loaded career has to set them. */
export function applyMembership(s: GameState | null) { TEAMS.forEach((t, i) => (t.conf = s?.conf?.[i] ?? HOME[i])); }
const MAX = { 3: 18, 2: 14, 1: 12 } as const; const MIN = { 3: 11, 2: 10, 1: 8 } as const;
/** The Ivy League does not poach and is not poached. */
const CLOSED = new Set(['IVY']);
type Map1 = string[];
const size = (m: Map1, c: string) => m.reduce((n, x) => n + (x === c ? 1 : 0), 0);
const near = (m: Map1, c: string, tid: number) => { let n = 0, v = 0; m.forEach((x, i) => { if (x === c && i !== tid) { n++; v += closeness(TEAMS[i].state, TEAMS[tid].state); } }); return n ? v / n : 0; };

const WHY: Record<3 | 2 | 1, string[]> = { 3: ['a bigger television share', 'a national schedule', 'a richer revenue pool', 'a stronger recruiting footprint'], 2: ['a tougher league schedule', 'better bracket odds', 'a new media deal', 'more televised games'], 1: ['shorter bus rides', 'a steadier league', 'old regional rivals', 'a clearer path to an automatic bid'] };

function target(s: GameState, rng: Rng, m: Map1, to: string, moved: Set<number>): number {
  const T = CONF.get(to)!.tier; const mean = TEAMS.reduce((a, t) => (m[t.id] === to ? [a[0] + s.teams[t.id].prestige, a[1] + 1] : a), [0, 0]); const avg = mean[0] / (mean[1] || 1); let best = -1, bv = -1e9;
  for (const t of TEAMS) {
    const c = m[t.id]; if (c === to || CLOSED.has(c) || moved.has(t.id)) continue; const F = CONF.get(c)!.tier; if (F > T) continue; if (F === T && (T !== 3 ? !rng.chance(0.25) : !rng.chance(0.12))) continue; if (F === T && size(m, c) <= MIN[F]) continue; if (to === 'BE' && F === 3) continue;
    const p = s.teams[t.id].prestige; const hot = t.id === s.uid ? Math.max(0, Math.min(9, (s.teams[t.id].w - 21) * 1.3)) : 0; if (T === 3 && F < 3 && p + hot < 62) continue; if (p + hot < avg - (T === 3 ? (F < T ? 13 : 16) : 15)) continue; const v = p + hot + near(m, to, t.id) * (to === 'BE' || to === 'B12' ? 16 : 26) + rng.norm() * 9 - (F === T ? 10 : 0); if (v > bv) { bv = v; best = t.id; }
  }
  return best;
}
/** Decides the spring's moves. If your school is wanted, the offer waits for your answer. */
export function planRealign(s: GameState): RealignState {
  const rng = new Rng(hashSeed(s.seed, 'realign', s.season)); const x = rng.next(); const mood: RealignState['mood'] = s.rules.realign === false ? 'quiet' : x < 0.3 ? 'quiet' : x < 0.84 ? 'ripple' : 'wave';
  const st: RealignState = { moves: [], mood, invite: null, log: [] }; if (mood === 'quiet') return st;
  const m = TEAMS.map((t) => t.conf); const moved = new Set<number>(); const primary = mood === 'wave' ? rng.int(3, 5) : rng.int(1, 2);
  for (let k = 0; k < primary; k++) { const u = rng.next(); const lvl = u < 0.42 ? 3 : u < 0.8 ? 2 : 1; const pool = CONFS.filter((c) => !CLOSED.has(c.id) && c.tier === lvl && size(m, c.id) < MAX[c.tier] + (c.tier === 3 ? 2 : 0)); if (!pool.length) break; chain(s, rng, m, moved, st, rng.weighted(pool, (c) => 1 + Math.max(0, MAX[c.tier] - size(m, c.id)))!.id); }
  return st;
}
function chain(s: GameState, rng: Rng, m: Map1, moved: Set<number>, st: RealignState, to: string) {
  let open: string | null = to;
  for (let i = 0; i < 6 && open && st.moves.length < 14; i++) {
    const tid = target(s, rng, m, open, moved); if (tid < 0) return; const from = m[tid]; const T = CONF.get(open)!.tier; const why = rng.pick(WHY[T]); moved.add(tid);
    if (tid === s.uid) { st.invite = { to: open, why }; return; }
    m[tid] = open; st.moves.push({ tid, from, to: open, season: s.season + 1, why }); const tier = CONF.get(from)!.tier; open = size(m, from) < MIN[tier] ? from : null;
  }
}
export function startRealign(s: GameState) {
  s.realign = planRealign(s); const r = s.realign;
  for (const v of r.moves) tell(s, v);
  if (r.invite) mail(s, `${CONF.get(r.invite.to)!.name} commissioner`, `An invitation from the ${CONF.get(r.invite.to)!.name}`, `Our presidents voted this morning. We want ${TEAMS[s.uid].name}, and the pitch is ${r.invite.why}. Your athletic director wants your opinion before she answers.`, 'league', '/offseason');
}
function tell(s: GameState, v: Move) { const big = CONF.get(v.to)!.tier === 3; if (big || CONF.get(v.from)!.id === TEAMS[s.uid].conf || CONF.get(v.to)!.id === TEAMS[s.uid].conf || v.tid === s.uid) story(s, 'realign', { team: TEAMS[v.tid].name, from: CONF.get(v.from)!.name, to: CONF.get(v.to)!.name, why: v.why }, [v.tid], 'league', big); }
/** Your answer. Saying yes can open a hole behind you that another school fills. */
export function answerInvite(s: GameState, yes: boolean) {
  const r = s.realign; if (!r?.invite || r.invite.answer) return; r.invite.answer = yes ? 'yes' : 'no'; if (!yes) { r.log.push(`${TEAMS[s.uid].name} stayed put.`); return; }
  const from = TEAMS[s.uid].conf; const mv: Move = { tid: s.uid, from, to: r.invite.to, season: s.season + 1, why: r.invite.why }; r.moves.push(mv); tell(s, mv); const m = TEAMS.map((t) => t.conf); const moved = new Set<number>(); for (const x of r.moves) { m[x.tid] = x.to; moved.add(x.tid); }
  if (size(m, from) < MIN[CONF.get(from)!.tier]) { const n = r.moves.length; chain(s, new Rng(hashSeed(s.seed, 'fill-behind', s.season)), m, moved, r, from); r.moves.slice(n).forEach((v) => tell(s, v)); }
}
/** Turns the page: new members play in their new league from the next schedule on. */
export function finishRealign(s: GameState) { const r = s.realign; if (!r) return; s.conf ??= {}; s.moves ??= []; for (const v of r.moves) { s.conf[v.tid] = v.to; s.moves.unshift(v); const d = CONF.get(v.to)!.tier - CONF.get(v.from)!.tier; if (d) s.teams[v.tid].prestige = clamp(s.teams[v.tid].prestige + d * 2.5, 5, 98); } s.moves.length = Math.min(s.moves.length, 120); s.realign = null; applyMembership(s); }

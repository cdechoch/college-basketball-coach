/** Gathers what the booth needs to know about tonight's teams. */
import { TEAMS } from '../data/loader';
import { STAT } from '../data/types';
import { weekday } from '../career/calendar';
import { INJURIES } from '../career/injuries';
import { isRival, per, rankTag } from '../career/league';
import { lastName, media, seenIn } from '../career/media';
import { arenaCapacity, toughness } from '../career/arenas';
import type { Game, GameState } from '../career/types';
import type { Cast, CastTeam } from './BroadcastDirector';
import { networkFor } from './booths';
import { audioJson } from './AudioHub';

let lex: Promise<Record<string, string> | null> | null = null; let table: Record<string, string> = {};
export const loadLexicon = () => (lex ??= audioJson<Record<string, string>>('lexicon.json').then((x) => (table = x ?? {})));
const YEAR = ['', 'freshman', 'sophomore', 'junior', 'senior', 'fifth-year senior']; const feet = (h: number) => `${Math.floor(h / 12)}-foot-${h % 12}`;
function side(s: GameState, id: number): CastTeam { const T = TEAMS[id], t = s.teams[id]; return { id, name: T.name, mascot: T.mascot, record: `${t.w}-${t.l}`, rank: rankTag(s, id), seed: s.ncaa?.field.find((f) => f.tid === id)?.seed ?? 0, coach: lastName(t.coach), players: t.roster.slice(0, 15).map((p) => { const last = lastName(p.name); return { id: p.id, name: p.name, last, say: table[last] ?? last, yr: YEAR[p.yr] ?? 'senior', pos: p.pos, home: p.home, ht: feet(p.ht), ppg: per(p, STAT.PTS), portal: p.via === 'PORTAL', part: p.inj ? INJURIES[p.inj.k].part : '' }; }) }; }
export function castFor(s: GameState, g: Game, seed: number): Cast {
  const m = media(s); const T = TEAMS[g.h]; const mine = g.h === s.uid ? 0 : g.a === s.uid ? 1 : -1; const neutral = !!g.n; const day = weekday(s.season, g.d); const home = side(s, g.h);
  return { home, away: side(s, g.a), network: networkFor(day, g.t), tournament: g.t === 1 || g.t === 2 || g.t === 3 || g.t === 5, round: g.t ? (g.ev ?? '') : '', neutral, toughness: neutral ? 40 : toughness(s, g.h), capacity: neutral ? 18000 : arenaCapacity(g.h, s.teams[g.h].prestige), arena: neutral ? '' : T.arena.replace(/\s*\([^)]*\)/, ''), city: neutral ? '' : T.city, user: mine, hotSeat: s.coach.security < 30, fans: m.fans, rivalry: isRival(g.h, g.a), said: m.said, seen: seenIn(m), seed };
}
/** The booth writes into the same list of used lines as the feeds. Call after a game. */
export function keepLines(s: GameState, c: Cast) { media(s).seen = c.seen.log; }

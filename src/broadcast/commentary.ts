/** Picks what to say. Recorded clips for the call, fresh sentences for everything between whistles. */
import { TEAMS } from '../data/loader';
import { Phrasebook, type Seen, type Vars } from '../lib/phrase';
import { hashSeed } from '../lib/rng';
import { BOOTH, type BoothKey } from './lines';
import type { Emotion, Role } from './booths';
import type { PackGroup, VoicePack } from './VoicePack';
import type { DraftLine } from './schema';

export const boothBook = new Phrasebook(BOOTH as Record<BoothKey, string[]>);
export interface Ledger { said: Record<string, number>; seen: Seen; seed: number }
/** Several clips that air as one sentence. */
export interface Call { text: string; clips: [group: string, id: string][]; emotion: Emotion }
export const roleOf = (k: BoothKey): Role => (k.startsWith('pbp') ? 'pbp' : k.startsWith('side') ? 'sideline' : 'color');
const MOOD: Partial<Record<BoothKey, Emotion>> = { 'pbp.intro': 'CALM', 'color.dunk': 'HYPE', 'color.run': 'HYPE', 'color.close': 'HYPE', 'color.upset': 'UPSET_SHOCK', 'color.injury': 'HUSHED', 'side.injury': 'HUSHED' };
export function sentence(l: Ledger, k: BoothKey, v: Vars): DraftLine { return { speaker: roleOf(k), emotion: MOOD[k] ?? (k.startsWith('color') ? 'ANALYTICAL' : 'CALM'), line: boothBook.next(l.said, l.seen, k, v, l.seed) }; }

/** Least recently aired clip in a group, so the whole pool plays before anything comes back. */
export class Rotation2 { private readonly last = new Map<string, number>(); private n = 0; constructor(saved?: [string, number][], private readonly keep?: (x: [string, number][]) => void) { for (const [k, v] of saved ?? []) { this.last.set(k, v); this.n = Math.max(this.n, v); } }
  pick(group: string, g: PackGroup, salt: number): string { let best = '', bv = Infinity; for (const id in g) { const v = (this.last.get(`${group}:${id}`) ?? -1e6) + (hashSeed(salt, group, id) % 1000) / 1000; if (v < bv) { bv = v; best = id; } } this.last.set(`${group}:${best}`, ++this.n); if (this.n % 25 === 0) this.keep?.([...this.last].slice(-600)); return best; }
}

export interface CallFacts { key: string; name?: string; school?: number; points?: number; from?: string; scoreline?: { school: number; hi: number; lo: number; tied: boolean }; tail?: 'points' | 'score' | 'from' | ''; emotion?: Emotion }
/** Builds a call like "Blyden, buries the triple. 14, points for him now." and refuses one that has aired before. */
export function buildCall(pack: VoicePack, rot: Rotation2, l: Ledger, f: CallFacts): Call | null {
  const g = pack.groups(); for (let tries = 0; tries < 10; tries++) {
    const clips: Call['clips'] = []; const text: string[] = []; const add = (group: string, id?: string) => { const G = g[group]; if (!G) return false; const x = id ?? rot.pick(group, G, l.seed + tries); if (!G[x]) return false; clips.push([group, x]); text.push(G[x][3] ?? x); return true; };
    const named = `pbp.N_${f.key}`, plain = `pbp.${f.key}`; const useName = !!f.name && pack.hasName(f.name) && !!g[named] && !(g[plain] && tries % 3 === 2);
    if (useName) { clips.push(['name', f.name!]); text.push(f.name!); if (!add(named)) return null; } else if (!add(plain) && !add(named)) return null;
    if (f.tail === 'points' && f.points && g.num?.[f.points] && g['pbp.PTS_TAIL']) { add('num', String(f.points)); text[text.length - 1] = `${f.points}`; add('pbp.PTS_TAIL'); }
    else if (f.tail === 'from' && f.from && pack.hasName(f.from) && g['pbp.A_FROM']) { add('pbp.A_FROM'); clips.push(['name', f.from]); text.push(`${f.from}.`); }
    else if (f.tail === 'score' && f.scoreline) { const s = f.scoreline; if (s.tied) { if (add('pbp.TIED_AT')) { add('num', String(s.hi)); text[text.length - 1] = `${s.hi}.`; } } else if (g.school?.[s.school] && g.num?.[s.hi] && g.to?.[s.lo]) { add('school', String(s.school)); text[text.length - 1] = TEAMS[s.school]?.name ?? ''; add('pbp.T_LEADS'); add('num', String(s.hi)); text[text.length - 1] = `${s.hi}`; add('to', String(s.lo)); text[text.length - 1] = `to ${s.lo}.`; } }
    const t = text.join(' ').replace(/([.!?]) ([a-z])/g, (_, a: string, b: string) => `${a} ${b.toUpperCase()}`); if (l.seen.take(t) || tries === 9) return { text: t[0].toUpperCase() + t.slice(1), clips, emotion: f.emotion ?? 'LIVE' };
  } return null;
}
/** One recorded line from a named group, for crowds of generic remarks when no live voice is running. */
export function stock(pack: VoicePack, rot: Rotation2, l: Ledger, group: string): Call | null { const g = pack.groups()[group]; if (!g) return null; const id = rot.pick(group, g, l.seed); return { text: g[id][3] ?? '', clips: [[group, id]], emotion: 'ANALYTICAL' }; }

/** Saves live in localStorage: three slots, compact rows, and LZ compression only when space runs short. */
import LZ from 'lz-string';
import { STAT_N, type Pos } from '../data/types';
import { ovrOf } from '../sim/ratings';
import { label } from './calendar';
import type { Game, GameState, HistRow, Injury, Player } from './types';
import { TEAMS } from '../data/loader';
import { generateClass } from '../data/generator';
import { initCoaches, realCoachNames } from './coaches';
import { extendNames, freshName, intlTaken, skipList } from './names';
import type { Kin } from '../data/generator';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { makeTrainer } from './injuries';
import { media } from './media';
import { fillBoxes } from './teamStats';

const PRE = 'cbb.save.'; const IDX = 'cbb.saves';
export interface SaveMeta { slot: number; id: string; name: string; team: string; tid: number; season: string; record: string; saved: string; kb: number }
type PRow = [number, string, Pos, number, number, number, number, number, string, string, number, number, number, string, number, number[] | 0, HistRow[] | 0, (number | null)?, (number | null)?, (number | null)?, Extra?];
/** Rare fields, written only when a player has them. */
interface Extra { i?: Injury; d?: number; x?: number; s?: number; r?: 1; k?: Kin }

const packP = (p: Player): PRow => { const r: PRow = [p.id, p.name, p.pos, p.num, p.ht, p.wt, p.yr, p.rs, p.home, p.r.map((v) => String(Math.min(99, v)).padStart(2, '0')).join(''), p.pot, p.stars, p.joined, p.via, p.floor, p.st[0] ? p.st : 0, p.hist.length ? p.hist : 0]; if (p.min != null) r.push(p.spot ?? -1, p.min, p.drill ?? 0); const e: Extra = {}; if (p.inj) e.i = p.inj; if (p.dur != null) e.d = p.dur; if (p.xf) e.x = p.xf; if (p.sit != null) e.s = p.sit; if (p.real) e.r = 1; if (p.kin) e.k = p.kin; if (Object.keys(e).length) { while (r.length < 20) r.push(null); r.push(e); } return r; };
const openP = (r: PRow): Player => { const v = r[9].match(/../g)!.map(Number); const p: Player = { id: r[0], name: r[1], pos: r[2], num: r[3], ht: r[4], wt: r[5], yr: r[6], rs: r[7] as 0, home: r[8], r: v, ovr: ovrOf(v, r[2]), pot: r[10], stars: r[11], joined: r[12], via: r[13] as 'HS', floor: r[14], st: r[15] || new Array(STAT_N).fill(0), hist: r[16] || [], drill: r[19] ?? 0 }; if (r[18] != null) { p.spot = r[17] ?? -1; p.min = r[18]; } const e = r[20]; if (e) { if (e.i) p.inj = e.i; if (e.d != null) p.dur = e.d; if (e.x) p.xf = e.x; if (e.s != null) p.sit = e.s; if (e.r) p.real = 1; if (e.k) p.kin = e.k; } return p; };
const packG = (g: Game) => [g.d, g.h, g.a, g.n | (g.c << 1) | (g.t << 2) | ((g.real ?? 0) << 5), g.hs ?? -1, g.as ?? -1, g.ot ?? 0, ...(g.ev || g.tg != null || g.cf ? [g.ev ?? 0, g.tg ?? -1, g.cf ?? 0] : [])];
const openG = (r: (number | string)[]): Game => { const f = r[3] as number; const g: Game = { d: r[0] as number, h: r[1] as number, a: r[2] as number, n: (f & 1) as 0, c: ((f >> 1) & 1) as 0, t: ((f >> 2) & 7) as 0 }; if (f >> 5) g.real = 1; if ((r[4] as number) >= 0) { g.hs = r[4] as number; g.as = r[5] as number; } if (r[6]) g.ot = r[6] as number; if (r[7]) g.ev = r[7] as string; if (r[8] != null && r[8] !== -1) g.tg = r[8] as number; if (r[9]) g.cf = r[9] as string; return g; };

export function pack(s: GameState): string { return JSON.stringify({ ...s, saved: new Date().toISOString(), teams: s.teams.map((t) => ({ ...t, roster: t.roster.map(packP) })), games: s.games.map(packG), off: s.off ? { ...s.off, portal: s.off.portal.map((x) => ({ ...x, p: packP(x.p) })) } : null }); }
export function unpack(text: string): GameState {
  const j = JSON.parse(text); if (j?.v !== 1 || !Array.isArray(j.teams) || j.teams.length !== TEAMS.length) throw new Error('This file is not a College Basketball Coach save.');
  j.teams.forEach((t: { roster: unknown[] }) => (t.roster = t.roster.map((r) => openP(r as PRow)))); j.games = j.games.map(openG); if (j.off) j.off.portal.forEach((x: { p: unknown }) => (x.p = openP(x.p as PRow))); return upgrade(j as GameState);
}
/** Fills in anything an older save does not have. */
export function upgrade(s: GameState): GameState {
  s.rules = { ...s.rules, injuries: s.rules.injuries ?? true, pcsa: s.rules.pcsa ?? true, realign: s.rules.realign ?? true }; media(s); s.media!.seen ??= ''; s.crown ??= null; s.conf ??= {}; s.moves ??= []; s.realign ??= null; fillBoxes(s);
  if (!s.names) { const taken = [...known(s)]; s.names = { from: s.season + 4, n: 0, skip: skipList(taken), intl: intlTaken(taken), world: s.season + 4 }; } extendNames(s); initCoaches(s);
  const rng = new Rng(hashSeed(s.seed, 'trainer')); s.trainer ??= makeTrainer(rng, 89999, freshName(s), 26 + s.teams[s.uid].prestige * 0.45); for (const a of [...s.staff, ...s.pool]) a.medical ??= Math.round(clamp(30 + s.teams[s.uid].prestige * 0.3 + rng.norm() * 12, 10, 95)); return s;
}
/** Everybody an older career has already met, so the name book does not repeat them. */
function known(s: GameState): string[] { const out = [s.coach.name, ...realCoachNames(), ...[...s.staff, ...s.pool].map((a) => a.name), ...(s.off?.portal.map((x) => x.p.name) ?? [])]; for (const t of s.teams) { out.push(t.coach); for (const p of t.roster) out.push(p.name); } for (let c = s.season; c < s.season + 4; c++) for (const r of generateClass(c, s.seed)) out.push(r.name); return out; }
const store = () => { try { return window.localStorage; } catch { return null; } };
export function listSaves(): SaveMeta[] { try { return JSON.parse(store()?.getItem(IDX) ?? '[]'); } catch { return []; } }
export function writeSave(s: GameState, slot: number): { ok: boolean; message: string } {
  const ls = store(); if (!ls) return { ok: false, message: 'This browser blocks saved data. Export your career to keep it.' }; const text = pack(s); const t = s.teams[s.uid]; let kb = text.length / 1024;
  const put = (v: string) => { ls.setItem(PRE + slot, v); kb = v.length / 1024; };
  try { put(text); } catch { try { put('~' + LZ.compressToUTF16(text)); } catch { return { ok: false, message: 'Storage is full. Export your career or delete an old one.' }; } }
  const meta: SaveMeta = { slot, id: s.id, name: s.coach.name, team: TEAMS[s.uid].name, tid: s.uid, season: label(s.season), record: `${t.w}-${t.l}`, saved: new Date().toISOString(), kb: Math.round(kb) };
  try { ls.setItem(IDX, JSON.stringify([...listSaves().filter((x) => x.slot !== slot), meta].sort((a, b) => a.slot - b.slot))); } catch { /* index is rebuilt on the next save */ } return { ok: true, message: 'Saved' };
}
export function readSave(slot: number): GameState { const v = store()?.getItem(PRE + slot); if (!v) throw new Error('That slot is empty.'); return unpack(v[0] === '~' ? LZ.decompressFromUTF16(v.slice(1))! : v); }
export function deleteSave(slot: number) { const ls = store(); ls?.removeItem(PRE + slot); ls?.setItem(IDX, JSON.stringify(listSaves().filter((x) => x.slot !== slot))); }
export function freeSlot(): number { const used = listSaves(); for (const i of [1, 2, 3]) if (!used.some((u) => u.slot === i)) return i; return 0; }
export function exportSave(s: GameState) { const b = new Blob([pack(s)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${TEAMS[s.uid].short.replace(/[^A-Za-z0-9]+/g, '-')}-${label(s.season)}-${s.teams[s.uid].w}-${s.teams[s.uid].l}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

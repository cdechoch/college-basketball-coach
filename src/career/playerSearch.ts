/** The search behind "Find a player": plain name matching that forgives accents, punctuation, word order and one wrong letter. */
import { TEAMS } from '../data/loader';
import { STAT, type Pos } from '../data/types';
import type { Recruit } from '../data/generator';
import { per, reb } from './league';
import { JUCO_OPENS, classOf, scouted } from './recruiting';
import type { GameState, Player } from './types';

export type Group = 'all' | 'college' | 'mine' | 'portal' | 'recruits';
export type SortKey = 'best' | 'ovr' | 'pts' | 'reb' | 'ast' | 'name';
export const SORTS: [SortKey, string][] = [['best', 'Best match'], ['ovr', 'Overall'], ['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['name', 'Name']];
/** One searchable person. `tid` is his school, the school that signed him, or -1. */
export interface Found { id: number; name: string; tid: number; p?: Player; r?: Recruit; portal?: boolean; ovr: number | null; where: string; words: string[]; school: string[] }
export interface Query { q: string; group: Group; pos: Pos | ''; conf: string; sort: SortKey }

/** "Dajuan Ogunde-Smith Jr." and "A.J." become plain lower-case words. */
export const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'\u2019`]/g, '').replace(/[^a-z0-9&]+/g, ' ').trim();
const split = (t: string) => plain(t).split(' ').filter(Boolean);
const GRADE = ['senior', 'junior', 'sophomore', 'freshman'];
export function playerIndex(s: GameState): Found[] {
  const out: Found[] = []; const schools = TEAMS.map((t) => [...new Set([...split(t.name), ...split(t.short), ...split(t.abbr), ...split(t.mascot)])]);
  s.teams.forEach((t, tid) => { for (const p of t.roster) out.push({ id: p.id, name: p.name, tid, p, ovr: p.ovr, where: TEAMS[tid].name, words: split(p.name), school: schools[tid] }); });
  for (const x of s.off?.portal ?? []) out.push({ id: x.p.id, name: x.p.name, tid: x.from, p: x.p, portal: true, ovr: x.p.ovr, where: x.from >= 0 ? `In the portal from ${TEAMS[x.from].name}` : 'In the portal', words: split(x.p.name), school: x.from >= 0 ? schools[x.from] : [] });
  const others = s.phase === 'season' && s.day >= JUCO_OPENS;
  for (let k = 0; k < 4; k++) for (const r of classOf(s, s.season + k)) { if (r.kind !== 'HS' && (k > 0 || !others)) continue; const at = s.signed[r.id]; const kind = r.kind === 'HS' ? `High school ${GRADE[k]}` : r.kind === 'JUCO' ? 'Junior college' : 'International'; out.push({ id: r.id, name: r.name, tid: at ?? -1, r, ovr: scouted(s, r).ovr, where: at != null ? `Signed with ${TEAMS[at].name}` : `${kind}${r.home ? ` from ${r.home}` : ''}`, words: split(r.name), school: at != null ? schools[at] : [] }); }
  return out;
}
/** True when two words differ by one letter added, dropped, changed or swapped with its neighbor. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)); return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
/** Points for how well a person fits the typed words, 0 for no match. Every word has to land on his name or his school. */
function score(x: Found, words: string[], loose: boolean): number {
  let v = 0; let named = 0;
  for (const w of words) { let best = 0; x.words.forEach((n, i) => { const last = i === x.words.length - 1 || i === 1; const hit = n === w ? 100 : n.startsWith(w) ? 70 : w.length > 2 && n.includes(w) ? 25 : loose && w.length > 3 && near(w, n) ? 40 : 0; best = Math.max(best, hit && hit + (last ? 4 : 0)); }); if (best) named++; else if (x.school.some((n) => n === w || (w.length > 2 && n.startsWith(w)))) best = plain(TEAMS[x.tid].name) === words.join(' ') ? 30 : 20; if (!best) return 0; v += best; }
  return v / words.length + (named ? 30 : 0);
}
/** Recruits do not have college numbers, so any stat sort lists them last. */
export function findPlayers(s: GameState, index: Found[], o: Query): Found[] {
  const pool = index.filter((x) => (o.group === 'all' || (o.group === 'recruits' ? !!x.r : o.group === 'portal' ? !!x.portal : o.group === 'mine' ? !x.r && !x.portal && x.tid === s.uid : !x.r && !x.portal)) && (!o.pos || (x.p ?? x.r)!.pos === o.pos) && (!o.conf || o.group === 'recruits' || o.group === 'mine' || (x.tid >= 0 && TEAMS[x.tid].conf === o.conf)));
  const words = split(o.q); const fit = new Map<Found, number>(); const joined = words.join('');
  const run = (loose: boolean) => pool.filter((x) => { const v = Math.max(score(x, words, loose), joined.length > 2 && x.words.join('').startsWith(joined) ? 90 : 0); if (v) fit.set(x, v); return v > 0; });
  let hits = words.length ? run(false) : pool; if (words.length && !hits.length) hits = run(true);
  const rate = (x: Found) => (x.p ? x.p.ovr : x.r!.stars * 6 + 44 - x.r!.rank / 1000); const num = (x: Found, k: 'pts' | 'reb' | 'ast') => (x.p && x.p.st[STAT.GP] > 0 ? (k === 'reb' ? reb(x.p) : per(x.p, k === 'pts' ? STAT.PTS : STAT.AST)) : -1);
  const byRate = (a: Found, b: Found) => rate(b) - rate(a) || a.name.localeCompare(b.name);
  return [...hits].sort((a, b) => (o.sort === 'name' ? a.name.localeCompare(b.name) : o.sort === 'best' ? (fit.get(b) ?? 0) - (fit.get(a) ?? 0) || byRate(a, b) : o.sort === 'ovr' ? byRate(a, b) : num(b, o.sort) - num(a, o.sort) || byRate(a, b)));
}

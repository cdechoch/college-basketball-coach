import { Rng, clamp, hashSeed } from '../lib/rng';
import { BASE, HEIGHT, WEIGHT, fitOvr } from '../sim/ratings';
import { CITIES, FIRST, INTL, LAST, TAKEN } from './names';
import { POSITIONS, type Pos, type RosterRow, type TeamInfo } from './types';

/** The original short-list name maker. New careers use the no-repeat book in career/names.ts; this keeps older careers' recruits as they were. */
export function personName(rng: Rng): string { let n = ''; do n = `${rng.pick(FIRST)} ${rng.pick(LAST)}`; while (TAKEN.has(n)); return `${n}${rng.chance(0.045) ? rng.pick([' Jr.', ' III', ' II']) : ''}`; }
export function hometown(rng: Rng): string { const c = rng.weighted(CITIES, (x) => x[2]); return `${c[0]}, ${c[1]}`; }

/** Archetypes push two or three skills up and others down, so equal overalls play differently. */
const TYPES: Record<Pos, [string, number[], number[]][]> = {
  PG: [['Floor general', [5, 6, 17], [3]], ['Scoring guard', [2, 3, 0], [6]], ['Pest', [9, 11, 14], [3, 2]], ['Slasher', [0, 1, 14], [3]]],
  SG: [['Sniper', [3, 4, 2], [9, 1]], ['Two-way wing', [9, 11, 13], [5]], ['Slasher', [0, 1, 14], [3, 4]], ['Shot creator', [2, 5, 0], [9]]],
  SF: [['3-and-D', [3, 9], [5, 7]], ['Slasher', [0, 1, 14], [3]], ['Point forward', [5, 6, 17], [10]], ['Glue forward', [13, 9, 18], [2]]],
  PF: [['Stretch four', [3, 2, 4], [7, 12]], ['Post scorer', [7, 0, 15], [3]], ['Energy big', [12, 13, 1], [3, 4]], ['Point big', [6, 5, 17], [10]]],
  C: [['Rim protector', [10, 8, 13], [4, 7]], ['Post scorer', [7, 0, 4], [10]], ['Stretch five', [3, 2, 4], [12, 8]], ['Glass cleaner', [12, 13, 15], [2, 4]]],
};
export interface Made { name: string; pos: Pos; ht: number; wt: number; home: string; r: number[]; type: string }
export function makePlayer(rng: Rng, pos: Pos, ovr: number, intl = false, body?: { ht: number; wt: number }): Made {
  let ht = Math.round(clamp(HEIGHT[pos] + rng.norm() * 1.4, 69, 88)); if (body?.ht) ht = body.ht; let wt = Math.round(WEIGHT[pos] + (ht - HEIGHT[pos]) * 5 + rng.norm() * 11); if (body?.wt) wt = body.wt;
  const [type, up, down] = rng.pick(TYPES[pos]);
  const raw = BASE[pos].map((b, i) => b + rng.norm() * 4.2 + (up.includes(i) ? rng.range(5, 11) : 0) - (down.includes(i) ? rng.range(5, 11) : 0));
  raw[14] -= (ht - HEIGHT[pos]) * 1.4; raw[15] += (wt - WEIGHT[pos]) * 0.2; raw[4] = clamp(raw[4] + (raw[3] - BASE[pos][3]) * 0.4, 42, 94);
  let name: string, home: string;
  if (intl) { const c = rng.pick(INTL); name = `${rng.pick(c.first)} ${rng.pick(c.last)}`; home = `${rng.pick(c.cities)}, ${c.country}`; } else { name = personName(rng); home = hometown(rng); }
  return { name, pos, ht, wt, home, r: fitOvr(raw, pos, ovr), type };
}
export function rollPot(rng: Rng, lean = 0): number { const x = rng.next() * 100 - lean * 8; return x < 7 ? 4 : x < 30 ? 3 : x < 68 ? 2 : x < 91 ? 1 : 0; }

const SHAPE: Pos[] = ['PG', 'PG', 'SG', 'SG', 'SG', 'SF', 'SF', 'SF', 'PF', 'PF', 'PF', 'C', 'C'];
/** Deterministic 13-man roster scaled to the program's strength rating. Same seed, same players. */
export function generateRoster(team: TeamInfo, seed: number, name?: (i: number) => string): RosterRow[] {
  const rng = new Rng(hashSeed(seed, 'roster', team.id)); const mean = 67.5 + (team.rating * 0.6 + (team.prestige - 50) * 0.16) * 0.55; const nums = new Set<number>();
  const slots = rng.shuffle([5.5, 4, 3, 2, 1, 0, -1, -2.5, -4, -5.5, -7, -8, -9]);
  return SHAPE.map((pos, i) => {
    const p = makePlayer(rng, pos, clamp(mean + slots[i] + rng.norm() * 1.5, 44, 93)); const senior = slots[i] > 0 ? 0.35 : 0.15; const yr = rng.chance(senior) ? 4 : rng.int(1, 3 + (rng.chance(0.4) ? 1 : 0));
    let n = 0; do n = rng.int(0, 55); while (nums.has(n) || n % 10 > 5); nums.add(n);
    return [name?.(i) ?? p.name, pos, n, p.ht, p.wt, yr, p.home, p.r.map((x) => String(Math.min(99, x)).padStart(2, '0')).join(''), rollPot(rng), 0];
  });
}

export type RecruitKind = 'HS' | 'JUCO' | 'INT';
export interface Recruit {
  id: number; cls: number; kind: RecruitKind; name: string; pos: Pos; ht: number; wt: number; home: string; stars: number; rank: number;
  /** Ratings on the day he enrolls. */
  r: number[]; ovr: number;
  /** Potential as scouts see it, 0 to 4. The enrolled grade can land one letter either side. */
  pot: number; type: string; yr: number;
  /** What moves him, 0 to 1 each. */
  wants: { prestige: number; home: number; minutes: number };
  real?: 1;
  /** The school he had committed to in real life when his class was read. */
  to?: number;
  /** His father, when the father played or coached. */
  kin?: Kin;
}
/** A family tie. `t` is the father's school, `r` what he did there, `y` the seasons (ending years). `id` points at a coach in this career. */
export interface Kin { n: string; t: number; r: 'player' | 'coach'; y: [number, number]; id?: number }
/** A real prospect's place in a class: year, slot (rank less one), name, position, stars, hometown, height, weight, committed school or -1, overall or 0, potential or -1, father or 0. */
export type Seat = [number, number, string, Pos, number, string, number, number, number, number, number, Kin | 0];
/** A child born to someone in this career, waiting for his recruiting class. */
export interface Son { cls: number; name: string; kin: Kin; stars: number; home: string }
/** What a career hands the class generator so no name comes up twice. */
export interface ClassBook { at(i: number): string; world(i: number): { name: string; home: string }; sons: Son[]; school(rng: Rng, state: string): number }
const base = (n: string) => n.replace(/\s+(Jr\.|Sr\.|II|III|IV|V)$/, '');
/** John Hale, John Hale Jr., John Hale III, John Hale IV. */
export function heir(father: string): string { const s = father.slice(base(father).length).trim(); return `${base(father)} ${({ '': 'Jr.', 'Sr.': 'Jr.', II: 'III', 'Jr.': 'III', III: 'IV', IV: 'V' } as Record<string, string>)[s] ?? 'Jr.'}`; }
/** Numbers in the name book kept for that. */
const SPARE = 104750;
export const CLASS_SIZE = 820; export const JUCO_SIZE = 110; export const INTL_SIZE = 70;
const POS_W: [Pos, number][] = [['PG', 20], ['SG', 24], ['SF', 22], ['PF', 19], ['C', 15]];

/** One graduating class: high school seniors, plus the JUCO and international pools that open late. Real prospects sit in their own slots; everyone else is generated. */
export function generateClass(cls: number, seed: number, real: Seat[] = [], book?: ClassBook): Recruit[] {
  const rng = new Rng(hashSeed(seed, 'class', cls)); const out: Recruit[] = [];
  const wants = () => ({ prestige: rng.next(), home: rng.next(), minutes: rng.next() });
  for (let i = 0; i < CLASS_SIZE; i++) {
    const stars = i < 26 ? 5 : i < 120 ? 4 : i < 340 ? 3 : i < 640 ? 2 : 1; const pos = rng.weighted(POS_W, (x) => x[1])[0];
    const span: Record<number, [number, number, number, number]> = { 5: [0, 26, 82, 76], 4: [26, 120, 76, 70.5], 3: [120, 340, 70.5, 64.5], 2: [340, 640, 64.5, 58.5], 1: [640, CLASS_SIZE, 58.5, 53.5] };
    const [a, b, hi, lo] = span[stars]; const ovr = hi + ((lo - hi) * (i - a)) / (b - a) + rng.norm() * (stars === 5 ? 1.5 : 2.4);
    const p = makePlayer(rng, pos, ovr); const id = cls * 10000 + i;
    out.push({ id, cls, kind: 'HS', ...p, stars, rank: i + 1, ovr: Math.round(ovr), pot: rollPot(rng, stars > 3 ? 0.8 : 0), yr: 1, wants: wants() });
  }
  for (let i = 0; i < JUCO_SIZE; i++) { const stars = i < 14 ? 4 : i < 60 ? 3 : 2; const ovr = (stars === 4 ? 75 : stars === 3 ? 69 : 63) + rng.norm() * 2; const p = makePlayer(rng, rng.weighted(POS_W, (x) => x[1])[0], ovr); out.push({ id: cls * 10000 + 2000 + i, cls, kind: 'JUCO', ...p, stars, rank: i + 1, ovr: Math.round(ovr), pot: Math.max(0, rollPot(rng) - 1), yr: rng.chance(0.55) ? 3 : 2, wants: wants() }); }
  for (let i = 0; i < INTL_SIZE; i++) { const stars = i < 6 ? 5 : i < 22 ? 4 : i < 48 ? 3 : 2; const ovr = [0, 0, 62, 68, 74, 79][stars] + rng.norm() * 2.5; const p = makePlayer(rng, rng.weighted(POS_W, (x) => (x[0] === 'C' || x[0] === 'PF' ? x[1] * 1.6 : x[1]))[0], ovr, true); out.push({ id: cls * 10000 + 3000 + i, cls, kind: 'INT', ...p, stars, rank: i + 1, ovr: Math.round(ovr), pot: rollPot(rng, 0.4), yr: rng.chance(0.6) ? 1 : 2, wants: wants() }); }
  for (const [c, slot, name, pos, stars, home, ht, wt, to, ovr, pot, kin] of real) {
    if (c !== cls) continue; const o = out[slot]; if (ovr) o.ovr = ovr; const m = makePlayer(new Rng(hashSeed(seed, 'real', cls, slot)), pos, o.ovr, false, { ht, wt });
    Object.assign(o, m, { name, home, stars, real: 1 }); if (pot >= 0) o.pot = pot; if (to >= 0) o.to = to; if (kin) o.kin = kin;
  }
  if (book) nameClass(out, cls, seed, book);
  // A career from before the real classes named its own recruits first, so anyone who shares a name with a real one gets another.
  const taken = new Set(real.map((x) => x[2])); let n = 0; for (const r of out) if (!r.real && !r.kin && taken.has(r.name)) r.name = book ? book.at(SPARE + ((cls * 11 + n++) % 250)) : personName(new Rng(hashSeed(seed, 'spare', r.id)));
  return out;
}
/** Unique names for everyone in the class, then a handful of sons: first the children of people from this career, then of players and coaches from before it. */
function nameClass(out: Recruit[], cls: number, seed: number, book: ClassBook) {
  const at = (cls - 2026) * 1000 + (cls < 2126 ? 0 : 300000); out.forEach((r, i) => { if (r.real) return; if (r.kind === 'INT') Object.assign(r, book.world((cls - 2026) * INTL_SIZE + (r.id % 10000) - 3000)); else r.name = book.at(at + i); });
  const rng = new Rng(hashSeed(seed, 'kin', cls)); const from = [0, 640, 340, 120, 26, 0], to = [0, CLASS_SIZE, 640, 340, 120, 26]; const free = (stars: number) => { for (let q = stars; q > 0; q--) for (let k = 0; k < 40; k++) { const r = out[rng.int(from[q], to[q] - 1)]; if (!r.kin && !r.real) return r; } return undefined; };
  const born = book.sons.filter((x) => x.cls === cls); for (const x of born) { const r = free(x.stars); if (r) { r.name = x.name; r.kin = x.kin; r.home = x.home || r.home; } }
  // Fathers from before the career are invented people, so there are fewer of them as the career's own players grow old enough to have sons.
  for (let n = Math.max(2, rng.int(7, 11) - born.length); n > 0; n--) {
    const r = free(rng.weighted([1, 2, 3, 4, 5], (k) => [0, 3, 4, 4, 2.2, 0.8][k])); if (!r) continue; const st = r.home.slice(r.home.lastIndexOf(', ') + 2); const u = rng.next(); const [dad, son] = u < 0.62 ? ['', 'Jr.'] : u < 0.9 ? [' Jr.', 'III'] : [' III', 'IV'];
    const role = rng.chance(0.78) ? 'player' : 'coach'; const end = role === 'player' ? cls - 18 - rng.int(2, 12) : cls - rng.int(0, 9); const kin: Kin = { n: r.name + dad, t: book.school(rng, st), r: role, y: [end - (role === 'player' ? rng.int(1, 3) : rng.int(3, 14)), end] }; r.name = `${r.name} ${son}`; r.kin = kin;
  }
}
export const posIndex = (p: Pos) => POSITIONS.indexOf(p);

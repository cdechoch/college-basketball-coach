/**
 * The name book. A career numbers every generated person and turns the number into a name through a
 * seeded shuffle of all first and last name pairs, so no pair can come up twice. Names of the real
 * players and coaches the career started with, and of famous people, are left out of the shuffle.
 */
import { TAKEN } from '../data/names';
import { FAMOUS, FIRSTS, LASTS, WORLD } from '../data/namePools';
import { TEAMS } from '../data/loader';
import { INTL_SIZE, type ClassBook } from '../data/generator';
import { Rng, hashSeed } from '../lib/rng';
import type { GameState } from './types';

/** `from` is the first recruiting class named by the book, `n` the people named outside a class, `skip` the pairs left out, `intl` the overseas names already in use, `world` the first class whose overseas names come from the full list, `was` the overseas names in use before that. */
export interface NameState { from: number; n: number; skip: string; intl?: string[]; world?: number; was?: string[] }
const L = LASTS.length; const ALL = FIRSTS.length * L; const BITS = 10; const HALF = 1 << BITS;
/** Numbers 0 to 99,999 belong to the first hundred recruiting classes (later ones start at 400,000), then fictional opening rosters, then trainers, then everyone else in order. */
const ROSTERS = 100000, TRAINERS = 105000, OTHERS = 107000;

const firstAt = new Map(FIRSTS.map((x, i) => [x.toLowerCase(), i])); const lastAt = new Map(LASTS.map((x, i) => [x.toLowerCase(), i]));
const pairOf = (name: string) => { const w = name.replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, '').trim().toLowerCase().split(/\s+/); if (w.length < 2) return -1; const f = firstAt.get(w[0]), l = lastAt.get(w.slice(1).join(' ')); return f == null || l == null ? -1 : f * L + l; };
/** Packs the pairs to leave out as gaps between sorted numbers. */
export function skipList(names: Iterable<string>): string { const ids = [...new Set([...names, ...TAKEN, ...FAMOUS].map(pairOf))].filter((x) => x >= 0).sort((a, b) => a - b); let was = 0; return ids.map((x) => { const d = x - was; was = x; return d.toString(36); }).join(' '); }

const WORLD_NAMES = new Set(WORLD.flatMap((w) => w.first.flatMap((f) => w.last.map((l) => `${f} ${l}`))));
/** Overseas names that somebody in this career already has. */
export const intlTaken = (names: Iterable<string>) => [...new Set(names)].filter((n) => WORLD_NAMES.has(n));

const mix = (a: number, b: number) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return (h ^ (h >>> 13)) >>> 0; };
const banned = new Set([...TAKEN, ...FAMOUS]);
class Book {
  private readonly skip: number[]; private readonly size: number; private readonly keys: number[];
  constructor(private readonly seed: number, packed: string) { let was = 0; this.skip = packed ? packed.split(' ').map((x) => (was += parseInt(x, 36))) : []; this.size = ALL - this.skip.length; this.keys = [1, 2, 3, 4].map((k) => hashSeed(seed, 'names', k)); }
  /** The same number always gives the same name, and two numbers never give one name. */
  at(i: number): string {
    // A four-round shuffle of 0..2^20-1, repeated until it lands inside the list.
    let x = i % this.size; do { let a = x >>> BITS, b = x & (HALF - 1); for (const k of this.keys) { const t = a ^ (mix(b, k) & (HALF - 1)); a = b; b = t; } x = (a << BITS) | b; } while (x >= this.size);
    // Step over the pairs that are left out.
    let lo = 0, hi = this.skip.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.skip[m] - m <= x) lo = m + 1; else hi = m; } x += lo; return `${FIRSTS[Math.floor(x / L)]} ${LASTS[x % L]}`;
  }
  private readonly lines = new Map<string, string[]>();
  /** Every overseas name a country can give, in this career's order, without any that the American list, the real players or `used` already have. */
  private line(c: number, used: string[]): string[] {
    const W = WORLD[c]; const k = `${c}:${used.length}:${used.length ? hashSeed(used[0], used[used.length - 1]) : 0}`; let l = this.lines.get(k); if (l) return l; const gone = new Set(used); const n = W.first.length * W.last.length; const off = hashSeed(this.seed, W.country) % n; let step = 187; while (gcd(step, n) > 1) step++;
    l = Array.from({ length: n }, (_, i) => (off + i * step) % n).map((x) => `${W.first[Math.floor(x / W.last.length)]} ${W.last[x % W.last.length]}`).filter((x) => !banned.has(x) && !gone.has(x) && pairOf(x) < 0); this.lines.set(k, l); return l;
  }
  /** Overseas names that never come up twice: each class takes the next few from every country. Past the end of a list, about 90 years in, a name comes back as the second. */
  abroad(i: number, used: string[] = []): { name: string; home: string } {
    const k = WORLD.length; const b = Math.floor(i / k); const c = new Rng(hashSeed(this.seed, 'world', b)).shuffle(WORLD.map((_, n) => n))[i % k]; const W = WORLD[c]; const l = this.line(c, used); return { name: `${l[b % l.length]}${['', ' II', ' III', ' IV'][Math.min(3, Math.floor(b / l.length))]}`, home: `${W.cities[hashSeed(this.seed, i, 'city') % W.cities.length]}, ${W.country}` };
  }
  /** How overseas names were picked in careers from before version 2.7. Kept so their players do not change. */
  world(i: number, used: string[] = []): { name: string; home: string } {
    const k = WORLD.length; const b = Math.floor(i / k); const c = new Rng(hashSeed(this.seed, 'world', b)).shuffle(WORLD.map((_, n) => n))[i % k]; const W = WORLD[c]; const off = hashSeed(this.seed, W.country) % 500; const pick = (n: number) => { const x = (off + n * 187) % 500; return `${W.first[Math.floor(x / 25)]} ${W.last[x % 25]}`; };
    const no = (n: string) => banned.has(n) || used.includes(n) || pairOf(n) >= 0; let name = pick(b % 250); if (no(name)) name = pick(250 + (b % 250)); return { name, home: `${W.cities[hashSeed(this.seed, i, 'city') % W.cities.length]}, ${W.country}` };
  }
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const books = new Map<string, Book>();
export function bookFor(seed: number, skip: string): Book { const k = `${seed}:${skip.length}:${hashSeed(skip)}`; let b = books.get(k); if (!b) { b = new Book(seed, skip); if (books.size > 4) books.clear(); books.set(k, b); } return b; }
const cache = new WeakMap<NameState, Book>();
const bookOf = (s: GameState) => { const n = s.names!; let b = cache.get(n); if (!b) cache.set(n, (b = bookFor(s.seed, n.skip))); return b; };

/** A name nobody in this career has had. */
export const freshName = (s: GameState): string => bookOf(s).at(OTHERS + s.names!.n++);
export const rosterName = (seed: number, skip: string) => (tid: number, i: number) => bookFor(seed, skip).at(ROSTERS + tid * 13 + i);
/** The trainer list is rebuilt every time the page draws, so its names come from the season instead of the running count. */
export const trainerName = (s: GameState, season: number, i: number) => bookOf(s).at(TRAINERS + (((season - 2026) * 4 + i) % 2000));
/** What the class generator needs, or nothing for a class that an older career had already seen. */
export function classBook(s: GameState, cls: number): ClassBook | undefined {
  if (!s.names || cls < s.names.from) return undefined; const b = bookOf(s);
  return { at: (i) => b.at(i), world: (i) => (cls >= (s.names!.world ?? Infinity) ? b.abroad(i, s.names!.intl) : b.world(i, s.names!.was ?? s.names!.intl)), sons: s.sons ?? [], school: (rng, st) => { const near = TEAMS.filter((t) => t.state === st); return (near.length && rng.chance(0.55) ? rng.pick(near) : rng.weighted(TEAMS, (t) => t.prestige)).id; } };
}
/** Moves an older career to overseas names that never repeat, starting with the first class nobody has seen yet. */
export function extendNames(s: GameState) {
  const n = s.names!; if (n.world != null) return; const b = bookOf(s); const first = s.season + 4; const used = new Set(n.intl); for (let c = Math.max(n.from, 2027); c < first; c++) for (let i = 0; i < INTL_SIZE; i++) used.add(b.world((c - 2026) * INTL_SIZE + i, n.intl).name); n.was = n.intl; n.intl = [...used]; n.world = first;
}

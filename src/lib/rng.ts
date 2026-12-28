/** Small seeded generator (mulberry32). Same seed, same league. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  chance(p: number) { return this.next() < p; }
  pick<T>(a: readonly T[]): T { return a[Math.floor(this.next() * a.length)]; }
  /** Roughly normal, mean 0, sd 1. */
  norm() { return (this.next() + this.next() + this.next() + this.next() + this.next() + this.next() - 3) * 1.414; }
  weighted<T>(items: readonly T[], w: (t: T) => number): T {
    let s = 0; for (const i of items) s += Math.max(0, w(i));
    let x = this.next() * s; for (const i of items) { x -= Math.max(0, w(i)); if (x <= 0) return i; }
    return items[items.length - 1];
  }
  shuffle<T>(a: T[]): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
}
export function hashSeed(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const p of parts) for (const c of String(p) + '|') { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

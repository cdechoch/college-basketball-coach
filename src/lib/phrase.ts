/**
 * Text that never repeats. A template holds [choice|groups] and {variables}. Each template walks its
 * whole space of combinations in a scrambled order, and every finished line is checked against all the
 * lines this career has already published.
 */
import { hashSeed } from './rng';

export type Vars = Record<string, string | number>;
export type Ledger = Record<string, number>;
interface Template { id: string; parts: (string | string[])[]; n: number; step: number }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
function compile(src: string): Template {
  const parts: Template['parts'] = []; let n = 1; let at = 0;
  for (const m of src.matchAll(/\[([^\]]+)\]/g)) { if (m.index > at) parts.push(src.slice(at, m.index)); const g = [...new Set(m[1].split('|'))]; parts.push(g); n *= g.length; at = m.index + m[0].length; }
  if (at < src.length) parts.push(src.slice(at));
  // A step near the golden ratio of n, nudged until every group lands on a new choice from one use to the next.
  const sizes = parts.filter((p) => typeof p !== 'string').map((p) => p.length); const moves = (st: number) => { let x = st % n; return sizes.every((z) => { const d = x % z; x = Math.floor(x / z); return z < 3 || (d > 0 && d < z - 1); }); };
  const from = Math.max(1, Math.floor(n * 0.6180339)); let step = from; for (let i = 0; i < Math.min(n, 5000); i++) { const st = (from + i) % n || 1; if (gcd(st, n) === 1 && moves(st)) { step = st; break; } } while (gcd(step, n) !== 1) step++;
  return { id: hashSeed(src).toString(36), parts, n, step };
}
const fill = (s: string, v: Vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? '')).replace(/\s+([.,!?])/g, '$1').replace(/([!?])\.(?!\.)/g, '$1').replace(/([!?])\1*,/g, '$1').replace(/\b[Tt]he Conference USA\b/g, 'Conference USA').replace(/\b(Jr|Sr)\.\./g, '$1.').replace(/\s{2,}/g, ' ').replace(/([!?]) ([a-z])/g, (_, a: string, b: string) => `${a} ${b.toUpperCase()}`).trim();
const upper = (s: string) => s.replace(/^([^A-Za-z0-9]*)([a-z])/, (_, a, b) => a + b.toUpperCase());

/** Remembers every published line as four characters, so a career's worth fits in a save. */
export class Seen {
  private readonly set = new Set<string>();
  constructor(public log = '') { for (let i = 0; i + 4 <= log.length; i += 4) this.set.add(log.slice(i, i + 4)); }
  static key(text: string) { let h = hashSeed(text); let k = ''; for (let i = 0; i < 4; i++) { k += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[h & 63]; h >>>= 6; } return k; }
  /** True the first time a line is offered. */
  take(text: string): boolean { const k = Seen.key(text); if (this.set.has(k)) return false; this.set.add(k); this.log += k; return true; }
  get size() { return this.set.size; }
}

export class Phrasebook<K extends string> {
  private readonly b = new Map<string, Template[]>();
  /** `around` gives some buckets an opener and a tag, chosen apart from the words in between so those never sit still. */
  constructor(src: Record<K, string[]>, private readonly around?: { test: (k: string) => boolean; pre: string[]; post: string[] }) { for (const k in src) this.b.set(k, src[k].map(compile)); }
  /** Versions a bucket can produce before variables are filled in. */
  size(k: K) { return this.b.get(k)!.reduce((a, t) => a + t.n, 0) * (this.around?.test(k) ? new Set(this.around.pre).size * new Set(this.around.post).size : 1); }
  keys() { return [...this.b.keys()] as K[]; }
  has(k: string): k is K { return this.b.has(k); }
  /**
   * The next line from a bucket that this career has never published. Each template steps through its
   * combinations in a scrambled order; anything already in `seen` is passed over.
   */
  next(said: Ledger, seen: Seen, k: K, vars: Vars = {}, seed = 1): string {
    const list = this.b.get(k)!; const off = hashSeed(seed, k) % list.length; let out = '';
    for (let tries = 0; tries < 400; tries++) {
      const turn = said[k] ?? 0; said[k] = turn + 1; const t = list[(off + turn) % list.length]; const used = said[t.id] ?? 0; said[t.id] = used + 1;
      let x = (hashSeed(seed, t.id) + (used % t.n) * t.step + Math.floor(used / t.n) * 7) % t.n; out = '';
      for (const p of t.parts) { if (typeof p === 'string') out += p; else { out += p[x % p.length]; x = Math.floor(x / p.length); } }
      if (this.around?.test(k)) { const a = this.around; const h = hashSeed(seed, t.id, used, 'around'); out = a.pre[h % a.pre.length] + out + a.post[(h >>> 8) % a.post.length]; }
      out = upper(fill(out, vars)); if (seen.take(out)) return out;
    }
    let n = 2; while (!seen.take(`${out} (${n})`)) n++; return `${out} (${n})`;
  }
}

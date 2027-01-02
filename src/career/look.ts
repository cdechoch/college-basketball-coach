/**
 * What an invented person looks like. Everything comes from his name, so he has the same face as a
 * recruit, as a player and years later as a coach. Sons take after their fathers. Real people never
 * get a drawn face.
 */
import type { Kin } from '../data/generator';
import { Rng, hashSeed } from '../lib/rng';
import { customOf } from './custom';

export const CUTS = ['bald', 'buzz', 'fade', 'waves', 'curls', 'afro', 'twists', 'locs', 'braids', 'crew', 'part', 'swept', 'messy', 'long', 'knot'] as const;
export type Cut = (typeof CUTS)[number];
export const BEARDS = ['none', 'stubble', 'goatee', 'mustache', 'chinstrap', 'full'] as const;
export type Beard = (typeof BEARDS)[number];
export interface Look { /** 0 lightest to 9 darkest. */ tone: number; /** Tightness of the hair, 0 straight to 2 coiled. */ tex: 0 | 1 | 2; hue: number; cut: Cut; beard: Beard; jaw: number; cheek: number; chin: number; eye: number; gap: number; brow: number; nose: number; lip: number; smile: number; ear: number; band: 0 | 1; glasses: 0 | 1; wear: number }
export const SKIN = ['#f3d3bd', '#eac3a6', '#e0b08d', '#d29d76', '#bf8760', '#a8714b', '#8d5b3a', '#74482d', '#5c3823', '#482b1b'];
export const HAIR = ['#17120f', '#241913', '#3a271b', '#573a24', '#7a5533', '#a57b48', '#c9a467', '#8f4326'];

/** Overseas players look like they are from where they are from. Everyone else is drawn from the full range. */
const DARK = /Nigeria|Senegal|Cameroon|Mali|Congo|Ghana|Angola|Sudan|Ivory|Rwanda|Bahamas|Jamaica|Haiti/; const LIGHT = /Serbia|Lithuania|Croatia|Slovenia|Germany|Latvia|Estonia|Italy|Spain|Greece|Poland|Ukraine|Finland|Sweden|Denmark|Georgia$|Bosnia|Montenegro|Czech|Russia|Iceland|Netherlands|Belgium/;
const country = (home: string) => { const w = home.split(', ').pop() ?? ''; return w.length > 2 ? w : ''; };
const memo = new Map<string, Look>();
/** His look, with anything the person changed by hand on top. */
export function lookOf(name: string, home = '', kin?: Kin): Look { const l = drawn(name, home, kin); const c = customOf(name, home); if (!c) return l; const o = { ...l }; if (c.tone != null) o.tone = c.tone; if (c.cut) { o.cut = c.cut; o.tex = ['twists', 'locs', 'braids', 'afro', 'waves'].includes(c.cut) ? 2 : ['part', 'swept', 'crew', 'long', 'knot'].includes(c.cut) ? 0 : o.tex; } if (c.hue != null) o.hue = c.hue; if (c.beard) o.beard = c.beard; if (c.band != null) o.band = c.band ? 1 : 0; return o; }
function drawn(name: string, home = '', kin?: Kin): Look {
  const key = `${name}|${country(home)}|${kin?.n ?? ''}`; const had = memo.get(key); if (had) return had; const r = new Rng(hashSeed(name, 'face')); const c = country(home);
  const tone = c && DARK.test(c) ? r.int(6, 9) : c && LIGHT.test(c) ? r.int(0, 3) : r.weighted([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], (i) => [6, 9, 9, 8, 9, 13, 15, 14, 11, 6][i]);
  const tex = (tone >= 6 ? 2 : tone >= 4 ? (r.chance(0.65) ? 2 : 1) : tone >= 2 ? (r.chance(0.25) ? 1 : 0) : r.chance(0.12) ? 1 : 0) as 0 | 1 | 2; const hue = tone >= 5 ? (r.chance(0.8) ? 0 : 1) : tone >= 3 ? r.int(0, 2) : r.weighted([0, 1, 2, 3, 4, 5, 6, 7], (i) => [1, 3, 6, 7, 5, 3, 2, 1][i]);
  const cut = r.weighted([...CUTS], (x) => (tex === 2 ? { bald: 0.4, buzz: 2, fade: 3, waves: 2.6, curls: 2.6, afro: 1.6, twists: 2.6, locs: 2.4, braids: 2 } : tex === 1 ? { bald: 0.2, buzz: 1.5, fade: 2, curls: 4, afro: 0.6, messy: 1.5, crew: 1.5, long: 0.7, knot: 0.6 } : { bald: 0.2, buzz: 1.4, crew: 3, part: 2.6, swept: 2.4, messy: 2.4, long: 0.8, knot: 0.6 } as Partial<Record<Cut, number>>)[x] ?? 0);
  const l: Look = { tone, tex, hue, cut, beard: r.weighted([...BEARDS], (x) => ({ none: 5, stubble: 3, goatee: 1.6, mustache: 0.7, chinstrap: 1.2, full: 1.6 })[x]), jaw: r.int(0, 4), cheek: r.int(0, 3), chin: r.int(0, 3), eye: r.int(0, 3), gap: r.int(0, 2), brow: r.int(0, 3), nose: r.int(0, 4), lip: r.int(0, 3), smile: r.int(0, 3), ear: r.int(0, 2), band: r.chance(0.1) ? 1 : 0, glasses: r.chance(0.2) ? 1 : 0, wear: r.int(0, 5) };
  if (kin) { const f = drawn(kin.n); l.tone = Math.max(0, Math.min(9, f.tone + r.int(-1, 1))); l.jaw = f.jaw; l.nose = f.nose; l.brow = f.brow; l.eye = f.eye; if (l.tex !== f.tex || Math.abs(l.tone - tone) > 2) { l.tex = f.tex; l.hue = f.hue; l.cut = f.cut === l.cut || f.cut === 'bald' ? (f.tex === 2 ? 'fade' : f.tex === 1 ? 'curls' : 'crew') : f.cut; } }
  if (memo.size > 9000) memo.clear(); memo.set(key, l); return l;
}

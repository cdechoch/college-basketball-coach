/** Home courts: how hard each one is to win in, and facts and photos from Wikipedia and Wikidata with credit. */
import { TEAMS } from '../data/loader';
import { teamGames } from './league';
import type { GameState } from './types';

export interface ArenaFacts { title: string; url: string; text: string; capacity?: number; opened?: string; surface?: string; image?: { src: string; w: number; h: number; credit: string; license: string; page: string } }
const KEY = 'cbb.arena.'; const mem = new Map<number, ArenaFacts | null>();
const cleanName = (n: string) => n.replace(/\s*\(([^)]*)\)/, '').trim();
const strip = (h: string) => { const d = new DOMParser().parseFromString(h, 'text/html'); return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim(); };
const api = async (host: string, q: Record<string, string>) => { const r = await fetch(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...q })}`); if (!r.ok) throw new Error('lookup failed'); return r.json(); };
export function cachedArena(id: number): ArenaFacts | null { if (mem.has(id)) return mem.get(id)!; try { const v = JSON.parse(localStorage.getItem(KEY + id) ?? 'null') as ArenaFacts | null; if (v) mem.set(id, v); return v; } catch { return null; } }
/** Looks an arena up once and remembers it. Only freely licensed photos are requested. */
export async function loadArena(id: number): Promise<ArenaFacts | null> {
  const old = cachedArena(id); if (old) return old; const T = TEAMS[id]; const name = cleanName(T.arena); if (!name) return null;
  try {
    const s = await api('en.wikipedia.org', { action: 'query', generator: 'search', gsrsearch: `${name} ${T.city} ${T.name} basketball arena`, gsrlimit: '6', prop: 'extracts|pageimages|pageprops|info', exintro: '1', explaintext: '1', exsentences: '3', exlimit: 'max', piprop: 'thumbnail|name', pilicense: 'free', pithumbsize: '960', pilimit: 'max', inprop: 'url' });
    type Page = { title: string; index: number; extract?: string; fullurl: string; pageimage?: string; thumbnail?: { source: string; width: number; height: number }; pageprops?: { wikibase_item?: string } }; const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(the|arena|center|centre|gym|gymnasium|coliseum|fieldhouse|field|house|hall)$/.test(w));
    const score = (p: Page) => { const t = p.title.toLowerCase(); const hit = words.filter((w) => t.includes(w)).length / Math.max(1, words.length); return hit * 10 + (/(arena|center|gym|coliseum|fieldhouse|field house|hall|pavilion|stadium|forum|garden|dome)/i.test(p.title) ? 3 : 0) + (/arena|gymnasium|basketball|multi-purpose/i.test(p.extract ?? '') ? 2 : 0) - (/basketball$|men's basketball|season/i.test(p.title) ? 20 : 0) - p.index * 0.2; };
    const best = ((s.query?.pages ?? []) as Page[]).map((p) => ({ p, v: score(p) })).sort((a, b) => b.v - a.v)[0]; if (!best || best.v < 7) { mem.set(id, null); return null; } const p = best.p; const out: ArenaFacts = { title: p.title, url: p.fullurl, text: p.extract ?? '' };
    const [img, wd] = await Promise.all([p.pageimage && p.thumbnail ? api('en.wikipedia.org', { action: 'query', titles: `File:${p.pageimage}`, prop: 'imageinfo', iiprop: 'extmetadata|url' }).catch(() => null) : null, p.pageprops?.wikibase_item ? api('www.wikidata.org', { action: 'wbgetentities', ids: p.pageprops.wikibase_item, props: 'claims' }).catch(() => null) : null]);
    const info = img?.query?.pages?.[0]?.imageinfo?.[0]; if (info && p.thumbnail) out.image = { src: p.thumbnail.source, w: p.thumbnail.width, h: p.thumbnail.height, credit: strip(info.extmetadata?.Artist?.value ?? 'Wikimedia Commons').slice(0, 90), license: info.extmetadata?.LicenseShortName?.value ?? 'See file page', page: info.descriptionurl };
    const claims = (wd?.entities ? (Object.values(wd.entities)[0] as { claims?: Record<string, { rank: string; mainsnak: { datavalue?: { value: { amount?: string; time?: string } } } }[]> }).claims : null) ?? {}; const val = (k: string) => (claims[k]?.find((c) => c.rank === 'preferred') ?? claims[k]?.[claims[k].length - 1])?.mainsnak.datavalue?.value; const cap = Number(val('P1083')?.amount); if (cap > 300) out.capacity = cap; const open = (val('P1619') ?? val('P571'))?.time; if (open) out.opened = open.slice(1, 5);
    if (!out.capacity) { const m = out.text.match(/([\d]{1,2},\d{3}|\d{4,5})[- ](?:seat|capacity)|(?:capacity|seats|seating)[^.]{0,40}?(\d{1,2},\d{3})/i); if (m) out.capacity = Number((m[1] ?? m[2]).replace(',', '')); }
    mem.set(id, out); try { localStorage.setItem(KEY + id, JSON.stringify(out)); } catch { /* looked up again next visit */ } return out;
  } catch { return null; }
}
/** Real capacity once it is known, otherwise a fair guess from the size of the program. */
export const arenaCapacity = (id: number, prestige: number) => cachedArena(id)?.capacity ?? Math.round((1500 + Math.max(0, prestige - 15) ** 1.9 * 4.2) / 100) * 100;
/** National rank of home courts by program strength and how the team has done at home this year. */
export function toughness(s: GameState, tid: number): number { const v = s.teams.map((t, i) => t.prestige + (i === tid ? homeEdge(s, i) : 0)); return v.reduce((n, x) => n + (x > v[tid] ? 1 : 0), 1); }
export function homeRecord(s: GameState, tid: number): [number, number] { let w = 0, l = 0; for (const g of teamGames(s, tid)) if (g.h === tid && !g.n && g.hs != null) { if (g.hs > g.as!) w++; else l++; } return [w, l]; }
const homeEdge = (s: GameState, i: number) => { const [w, l] = homeRecord(s, i); return w + l > 3 ? (w / (w + l) - 0.62) * 22 : 0; };

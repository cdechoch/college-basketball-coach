/** Home courts: how hard each one is to win in, and facts and photos from Wikipedia and Wikidata with credit. */
import { ARENAS, TEAMS } from '../data/loader';
import { teamGames } from './league';
import type { GameState } from './types';

export interface ArenaFacts { title: string; url: string; text: string; capacity?: number; opened?: string; source?: string; image?: { src: string; credit: string; license: string; page: string } }
/** Bumped when the lookup changes, so a wrong photo saved by an older version is dropped. */
const KEY = 'cbb.arena4.'; try { for (const k of Object.keys(localStorage)) if (/^cbb\.arena\d*\./.test(k) && !k.startsWith(KEY)) localStorage.removeItem(k); } catch { /* storage is off */ }
const mem = new Map<number, ArenaFacts | null>();
const cleanName = (n: string) => n.replace(/\s*\(([^)]*)\)/, '').trim();
const strip = (h: string) => { const d = new DOMParser().parseFromString(h, 'text/html'); return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim(); };
const api = async (host: string, q: Record<string, string>) => { const r = await fetch(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...q })}`); if (!r.ok) throw new Error('lookup failed'); return r.json(); };
export function cachedArena(id: number): ArenaFacts | null { if (mem.has(id)) return mem.get(id)!; try { const v = JSON.parse(localStorage.getItem(KEY + id) ?? 'null') as ArenaFacts | null; if (v) mem.set(id, v); return v; } catch { return null; } }
export interface ArenaPage { title: string; index?: number; missing?: boolean; extract?: string; fullurl: string; pageimage?: string; thumbnail?: { source: string; width: number; height: number }; pageprops?: { wikibase_item?: string; disambiguation?: string } }
/** True for a page about an indoor court: not a football or baseball stadium, a team, a season or a company. */
export const isCourt = (p: ArenaPage) => { const x = p.extract ?? ''; return p.pageprops?.disambiguation == null && !/basketball$|football|baseball|softball|soccer|season$|\bteam$/i.test(p.title) && !(/\bstadium\b/i.test(p.title) && !/indoor/i.test(p.title)) && !/\b(football|baseball|softball|soccer)[- ](specific )?(stadium|field|park)\b/i.test(x) && /\barena|gymnasium|\bgym\b|basketball|coliseum|fieldhouse|field house|multi-?purpose|indoor/i.test(x); };
/** The seat count an article gives for its own building, or 0. Skips a number that belongs to the gym it replaced. */
export function seatsIn(text: string): number {
  for (const m of text.matchAll(/(\d{1,2},\d{3}|\d{4,5})[- ](?:seat|capacity)|(?:capacity|seats|seating)[^.]{0,40}?(\d{1,2},\d{3})/gi)) if (!/\breplac[^.]*$/i.test(text.slice(0, m.index))) return Number((m[1] ?? m[2]).replace(',', '')); return 0;
}
/** Best search result for an arena name, for a building renamed since the list was checked. The name itself has to match. */
export function pickArena(pages: ArenaPage[], name: string): ArenaPage | undefined {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(the|arena|center|centre|gym|gymnasium|coliseum|fieldhouse|field|house|hall)$/.test(w));
  const score = (p: ArenaPage) => { const t = `${p.title} ${p.extract ?? ''}`.toLowerCase(); const hit = words.filter((w) => new RegExp(`\\b${w}\\b`).test(t)).length / Math.max(1, words.length); return hit < 0.99 ? 0 : 10 + (words.some((w) => p.title.toLowerCase().includes(w)) ? 3 : 0) - (p.index ?? 0) * 0.2; };
  return pages.filter(isCourt).map((p) => ({ p, v: score(p) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)[0]?.p;
}
/** Looks an arena up once and remembers it. Only freely licensed photos are requested. */
export async function loadArena(id: number): Promise<ArenaFacts | null> {
  const old = cachedArena(id); if (old) return old; const T = TEAMS[id]; const name = cleanName(T.arena); if (!name) return null;
  try {
    const A = ARENAS[T.espn] ?? {}; const page = A.page;
    const want = { action: 'query', prop: 'extracts|pageimages|pageprops|info', exintro: '1', explaintext: '1', exsentences: '3', exlimit: 'max', piprop: 'thumbnail|name', pilicense: 'free', pithumbsize: '960', pilimit: 'max', inprop: 'url' };
    // The arena's own page first: every school was checked by hand, and data/arenas.json holds the ones whose page has another name, or none.
    const own = A.text ? [] : ((await api('en.wikipedia.org', { ...want, redirects: '1', titles: page || name })).query?.pages ?? []) as ArenaPage[];
    let p = own.find((x) => !x.missing && (page || isCourt(x)));
    if (!p && !A.text) { const s = await api('en.wikipedia.org', { ...want, generator: 'search', gsrsearch: `${name} ${T.city} ${T.name} basketball arena`, gsrlimit: '6' }); p = pickArena((s.query?.pages ?? []) as ArenaPage[], name); }
    if (!p && !A.text) { mem.set(id, null); return null; } const out: ArenaFacts = p && !A.text ? { title: p.title, url: p.fullurl, text: p.extract ?? '' } : { title: name, url: A.url!, text: A.text!, source: A.source };
    const file = A.photo?.file ?? (!A.photo && p?.pageimage && p.thumbnail && !/logo|seal|\.svg|ice_arena/i.test(p.pageimage) ? p.pageimage : '');
    const [img, wd] = await Promise.all([file ? api('en.wikipedia.org', { action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'extmetadata|url', iiurlwidth: '960' }).catch(() => null) : null, p?.pageprops?.wikibase_item ? api('www.wikidata.org', { action: 'wbgetentities', ids: p.pageprops.wikibase_item, props: 'claims' }).catch(() => null) : null]);
    const info = img?.query?.pages?.[0]?.imageinfo?.[0]; if (info && (info.thumburl || p?.thumbnail)) out.image = { src: info.thumburl ?? p!.thumbnail!.source, credit: strip(info.extmetadata?.Artist?.value ?? 'Wikimedia Commons').slice(0, 90), license: info.extmetadata?.LicenseShortName?.value ?? 'See file page', page: info.descriptionurl };
    else if (A.photo?.src) out.image = { src: A.photo.src, credit: A.photo.by!, license: 'source', page: A.photo.link! };
    const claims = (wd?.entities ? (Object.values(wd.entities)[0] as { claims?: Record<string, { rank: string; mainsnak: { datavalue?: { value: { amount?: string; time?: string } } } }[]> }).claims : null) ?? {}; const val = (k: string) => (claims[k]?.find((c) => c.rank === 'preferred') ?? claims[k]?.[claims[k].length - 1])?.mainsnak.datavalue?.value; const cap = seatsIn(out.text) || Number(val('P1083')?.amount); if (cap > 300) out.capacity = cap; const open = (val('P1619') ?? val('P571'))?.time; if (open) out.opened = open.slice(1, 5);
    if (A.capacity) out.capacity = A.capacity; if (A.opened) out.opened = A.opened;
    mem.set(id, out); try { localStorage.setItem(KEY + id, JSON.stringify(out)); } catch { /* looked up again next visit */ } return out;
  } catch { return null; }
}
/** Real capacity once it is known, otherwise a fair guess from the size of the program. */
export const arenaCapacity = (id: number, prestige: number) => cachedArena(id)?.capacity ?? Math.round((1500 + Math.max(0, prestige - 15) ** 1.9 * 4.2) / 100) * 100;
/** National rank of home courts by program strength and how the team has done at home this year. */
export function toughness(s: GameState, tid: number): number { const v = s.teams.map((t, i) => t.prestige + (i === tid ? homeEdge(s, i) : 0)); return v.reduce((n, x) => n + (x > v[tid] ? 1 : 0), 1); }
export function homeRecord(s: GameState, tid: number): [number, number] { let w = 0, l = 0; for (const g of teamGames(s, tid)) if (g.h === tid && !g.n && g.hs != null) { if (g.hs > g.as!) w++; else l++; } return [w, l]; }
const homeEdge = (s: GameState, i: number) => { const [w, l] = homeRecord(s, i); return w + l > 3 ? (w / (w + l) - 0.62) * 22 : 0; };

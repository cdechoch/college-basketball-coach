/**
 * Photos the person adds. They live in this browser's IndexedDB as shrunken files or as links, and are
 * never uploaded or published. One picture belongs to a name, or to a name and hometown when two
 * people in the career share a name.
 */
import { useSyncExternalStore } from 'react';
import { TEAMS, findTeam } from '../data/loader';

const DB = 'cbb-photos', ST = 'img'; const urls = new Map<string, string>(); const subs = new Set<() => void>(); let ver = 0; let opened: Promise<IDBDatabase | null> | null = null;
const ping = () => { ver++; subs.forEach((f) => f()); }; export const usePhotos = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => ver);
const db = () => (opened ??= new Promise<IDBDatabase | null>((done) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => done(r.result); r.onerror = () => done(null); } catch { done(null); } }));
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').toLowerCase();
const words = (t: string) => plain(t).split(/[^a-z]+/).filter(Boolean);
export const nameKey = (name: string) => words(name).join('-'); const homeKey = (home = '') => words(home).join('-');
export const photoCount = () => urls.size;
export const photoOf = (name: string, home?: string): string | undefined => (urls.size ? urls.get(`${nameKey(name)}|${homeKey(home)}`) ?? urls.get(nameKey(name)) : undefined);
export async function openPhotos() { const d = await db(); if (!d) return; await new Promise<void>((done) => { const c = d.transaction(ST).objectStore(ST).openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return done(); urls.set(String(x.key), typeof x.value === 'string' ? x.value : URL.createObjectURL(x.value as Blob)); x.continue(); }; c.onerror = () => done(); }); if (urls.size) ping(); }

/** Someone a photo can belong to. */
export interface Person { name: string; home?: string; tid: number }
export type Shared = (p: Person) => boolean;
const drop = (k: string) => { const old = urls.get(k); if (old?.startsWith('blob:')) URL.revokeObjectURL(old); urls.delete(k); };
async function put(k: string, v: Blob | string) { drop(k); urls.set(k, typeof v === 'string' ? v : URL.createObjectURL(v)); const d = await db(); d?.transaction(ST, 'readwrite').objectStore(ST).put(v, k); }
/** Shrinks a picture to at most 400 pixels tall so a full league of them stays small. */
async function shrink(f: Blob): Promise<Blob> { try { const b = await createImageBitmap(f); const k = Math.min(1, 400 / b.height, 400 / b.width); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); b.close(); return (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.86))) ?? f; } catch { return f; } }
export const goodLink = (u: string) => { try { const x = new URL(u.trim()); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
const slot = (p: Person, shared: boolean) => (shared ? `${nameKey(p.name)}|${homeKey(p.home)}` : nameKey(p.name));
export async function setPhoto(p: Person, v: File | string, shared: boolean): Promise<string | null> {
  if (typeof v === 'string') { const u = goodLink(v); if (!u) return 'That is not a web link.'; await put(slot(p, shared), u); ping(); return null; }
  if (!/^image\//.test(v.type)) return 'That file is not a picture.'; await put(slot(p, shared), await shrink(v)); ping(); return null;
}
export async function removePhoto(p: Person) { const d = await db(); for (const k of [`${nameKey(p.name)}|${homeKey(p.home)}`, nameKey(p.name)]) if (urls.has(k)) { drop(k); d?.transaction(ST, 'readwrite').objectStore(ST).delete(k); break; } ping(); }
export async function clearPhotos() { const d = await db(); d?.transaction(ST, 'readwrite').objectStore(ST).clear(); [...urls.keys()].forEach(drop); ping(); }

/** Finds people from file names such as Stokes_Tyran-2.jpg, NateOats.png or "Tyran Stokes.webp". */
export function matcher(people: Person[]) {
  const m = new Map<string, Person[]>(); const add = (k: string, p: Person) => { const l = m.get(k); if (!l) m.set(k, [p]); else if (!l.includes(p)) l.push(p); };
  for (const p of people) { const w = words(p.name); add(w.join(''), p); add([...w].sort().join('-'), p); const bare = w.filter((x) => !/^(jr|sr|ii|iii|iv|v)$/.test(x)); if (bare.length < w.length) { add(bare.join(''), p); add([...bare].sort().join('-'), p); } if (bare.length > 1) add([...bare.slice(1), bare[0]].join(''), p); }
  return (text: string): Person[] => { const t = text.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b(headshot|photo|roster|web|copy|small|large|\d+x\d+)\b/gi, ' '); const w = words(t); return m.get([...w].sort().join('-')) ?? m.get(w.join('')) ?? []; };
}
export interface Report { set: number; missed: string[]; twins: string[] }
type Row = { name: string; school?: string; link?: string; file?: File };
async function place(rows: Row[], people: Person[]): Promise<Report> {
  const find = matcher(people); const out: Report = { set: 0, missed: [], twins: [] }; const same = new Map<string, number>(); for (const p of people) same.set(nameKey(p.name), (same.get(nameKey(p.name)) ?? 0) + 1);
  for (const r of rows) { let hit = find(r.name); const t = r.school ? findTeam(r.school) ?? TEAMS.find((x) => [x.name, x.short, x.abbr].some((v) => plain(v) === plain(r.school!))) : undefined; if (t && hit.length > 1) hit = hit.filter((p) => p.tid === t.id); if (!hit.length) { out.missed.push(r.name.replace(/^.*[\\/]/, '')); continue; } if (hit.length > 1) { out.twins.push(hit[0].name); continue; } const k = slot(hit[0], (same.get(nameKey(hit[0].name)) ?? 0) > 1); if (r.link) { const u = goodLink(r.link); if (!u) { out.missed.push(`${r.name} (not a web link)`); continue; } await put(k, u); } else if (r.file) await put(k, await shrink(r.file)); out.set++; }
  if (out.set) ping(); return out;
}
/** Pictures from a folder. A folder named for a school settles players who share a name. */
export const importFolder = (files: File[], people: Person[]) => place(files.filter((f) => /^image\//.test(f.type)).map((f) => ({ name: f.name, file: f, school: f.webkitRelativePath?.split('/').slice(-2, -1)[0] })), people);
/** Splits a line of CSV, minding quotes. */
export const cells = (line: string) => { const out: string[] = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',' || c === '\t') { out.push(cur.trim()); cur = ''; } else cur += c; } out.push(cur.trim()); return out; };
/** Reads a list of names and links: CSV with a header, or JSON as {"Name": "link"} or [{name, school, link}]. */
export function readList(text: string): Row[] {
  const t = text.trim(); if (t.startsWith('{') || t.startsWith('[')) { const j = JSON.parse(t) as unknown; const rows = Array.isArray(j) ? (j as Record<string, string>[]).map((x) => ({ name: String(x.name ?? x.player ?? x.coach ?? ''), school: x.school ?? x.team, link: x.link ?? x.url ?? x.photo ?? x.headshot })) : Object.entries(j as Record<string, string>).map(([name, link]) => ({ name, link })); return rows.filter((r) => r.name && r.link); }
  const lines = t.split(/\r?\n/).filter((l) => l.trim()).map(cells); if (!lines.length) return []; const head = lines[0].map((x) => x.toLowerCase()); const at = (...k: string[]) => head.findIndex((h) => k.includes(h)); const hasHead = at('name', 'player', 'coach') >= 0; const n = hasHead ? at('name', 'player', 'coach') : 0; const u = hasHead ? at('link', 'url', 'photo', 'headshot', 'image') : -1; const c = hasHead ? at('school', 'team') : -1;
  return lines.slice(hasHead ? 1 : 0).map((l) => { const li = u >= 0 ? u : l.findIndex((x) => /^https?:/i.test(x)); return { name: l[n] ?? '', link: li >= 0 ? l[li] : '', school: c >= 0 ? l[c] : l.length > 2 ? l.find((_, i) => i !== n && i !== li) : undefined }; }).filter((r) => r.name && r.link);
}
export const importList = (text: string, people: Person[]) => place(readList(text), people);
if (typeof indexedDB !== 'undefined') void openPhotos();

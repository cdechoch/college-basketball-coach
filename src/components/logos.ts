/** Your own logo pack. Images live in this browser's IndexedDB and are never uploaded or published. */
import { useSyncExternalStore } from 'react';
import { CONFS, TEAMS, findTeam } from '../data/loader';
import { BOOTHS } from '../broadcast/booths';
const DB = 'cbb-logos', ST = 'img'; const urls = new Map<string, string>(); const subs = new Set<() => void>(); let ver = 0; let opened: Promise<IDBDatabase | null> | null = null;
const ping = () => { ver++; subs.forEach((f) => f()); }; export const usePack = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => ver);
const db = () => (opened ??= new Promise<IDBDatabase | null>((done) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => done(r.result); r.onerror = () => done(null); } catch { done(null); } }));
/** Keys: t:<team id>, c:<conference id>, n:<network>. */
export const packImage = (k: string) => urls.get(k); export const packSize = () => urls.size;
export async function openPack() { const d = await db(); if (!d) return; await new Promise<void>((done) => { const c = d.transaction(ST).objectStore(ST).openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return done(); urls.set(String(x.key), URL.createObjectURL(x.value as Blob)); x.continue(); }; c.onerror = () => done(); }); if (urls.size) ping(); }
const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
export function keyFor(file: string): string | null {
  const n = file.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_ ]?(logo|primary|mark|icon|\d{3,4}px)$/gi, ''); const x = norm(n); if (!x) return null; for (const b of Object.values(BOOTHS)) if (x === norm(b.id) || x === norm(b.name)) return `n:${b.id}`; for (const c of CONFS) if (x === norm(c.id) || x === norm(c.name) || x === `${norm(c.name)}conference`) return `c:${c.id}`;
  const t = findTeam(n) ?? TEAMS.find((q) => [q.name, q.short, q.abbr, `${q.name}${q.mascot}`, String(q.espn)].some((v) => norm(v) === x)); return t ? `t:${t.id}` : null;
}
export async function importLogos(files: File[]): Promise<{ matched: number; missed: string[] }> {
  const d = await db(); const missed: string[] = []; let matched = 0; for (const f of files) { if (!/^image\//.test(f.type) || f.size > 3e6) { missed.push(f.name); continue; } const k = keyFor(f.name); if (!k) { missed.push(f.name); continue; } const blob = new Blob([await f.arrayBuffer()], { type: f.type }); const old = urls.get(k); if (old) URL.revokeObjectURL(old); urls.set(k, URL.createObjectURL(blob)); matched++; if (d) d.transaction(ST, 'readwrite').objectStore(ST).put(blob, k); } if (matched) ping(); return { matched, missed };
}
export async function clearLogos() { const d = await db(); d?.transaction(ST, 'readwrite').objectStore(ST).clear(); urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); ping(); }
if (typeof indexedDB !== 'undefined') void openPack();

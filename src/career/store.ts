/** One mutable game state, one version counter. Engine code mutates, then `commit` repaints and autosaves. */
import { useSyncExternalStore } from 'react';
import { loadRecruits } from '../data/loader';
import { dirty } from './league';
import { invalidateTiers } from './nil';
import { applyMembership } from './realign';
import { setRealRecruits } from './recruiting';
import { exportSave, listSaves, readSave, writeSave } from './save';
import type { GameState } from './types';

let state: GameState | null = null; let slot = 0; let version = 0; let timer: ReturnType<typeof setTimeout> | undefined; let note = ''; const subs = new Set<() => void>();
const ping = () => { version++; subs.forEach((f) => f()); };
export const getGame = () => state;
export function useGame(): GameState { useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => version); return state!; }
export function useStoreVersion(): number { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => version); }
export const saveNote = () => note; export const currentSlot = () => slot;
export function saveNow(): { ok: boolean; message: string } { if (!state || !slot) return { ok: false, message: 'No save slot in use.' }; const r = writeSave(state, slot); note = r.ok ? '' : r.message; return r; }
export function commit() { ping(); clearTimeout(timer); timer = setTimeout(() => { const before = note; saveNow(); if (note !== before) ping(); }, 900); }
export function startGame(s: GameState, inSlot: number) { state = s; slot = inSlot; applyMembership(s); dirty(); invalidateTiers(); ping(); saveNow(); }
export async function openSave(n: number) { setRealRecruits(await loadRecruits()); state = readSave(n); slot = n; applyMembership(state); dirty(); invalidateTiers(); ping(); }
export function closeGame() { if (state) saveNow(); clearTimeout(timer); state = null; slot = 0; applyMembership(null); ping(); }
export const exportNow = () => { if (state) exportSave(state); };
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (state) saveNow(); });
export { listSaves };

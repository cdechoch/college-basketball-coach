/**
 * Looks the person has set by hand for a player. Real players start with an invented look, so this is how
 * they are put right. Kept on this device beside the photos, and used everywhere he is drawn.
 */
import type { Look } from './look';

export type Sides = 0 | 1 | 2 | 3;
/** Anything left out keeps its usual value. Sleeves and tights: 0 none, 1 left, 2 right, 3 both. Ink: 0 none to 4 both arms covered. */
export interface Custom { tone?: number; cut?: Look['cut']; hue?: number; beard?: Look['beard']; band?: 0 | 1 | 2; arms?: Sides; legs?: Sides; ink?: 0 | 1 | 2 | 3 | 4; lefty?: boolean }
const KEY = 'cbb.looks'; let all: Record<string, Custom> = {}; try { all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Custom>; } catch { /* starts empty */ }
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/gi, ' ').trim().toLowerCase();
const keyOf = (name: string, home = '') => `${plain(name)}|${plain(home)}`;
const subs = new Set<() => void>(); let ver = 0; export const customVersion = () => ver; export const onCustom = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const customOf = (name: string, home = ''): Custom | undefined => all[keyOf(name, home)];
export function setCustom(name: string, home: string, c: Custom | null) { const k = keyOf(name, home); if (c && Object.keys(c).length) all[k] = c; else delete all[k]; ver++; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* kept for this visit */ } subs.forEach((f) => f()); }

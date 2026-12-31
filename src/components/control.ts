/** Screen routing, theme choice, toasts and the long-running "advance" job. */
import { useSyncExternalStore } from 'react';
import { commit, getGame } from '../career/store';
import { isPost, playDay, postToday, simOne, userGame } from '../career/advance';
import { selectionDay } from '../career/calendar';
import type { Game } from '../career/types';

export type Route = 'office' | 'team' | 'recruiting' | 'schedule' | 'news' | 'social' | 'national' | 'bracket' | 'program' | 'offseason' | 'settings';
interface Ui { route: Route; sub: string; busy: string; toast: string; theme: 'auto' | 'light' | 'dark'; result: Game | null; show: 'pre' | 'mid' | 'selection' | null; live: Game | 'camp' | null; player: number | null; recruit: number | null; coach: number | null; team: number | null; find: boolean; box: Game | null; ask: { text: string; yes: string; done: (v: boolean) => void } | null }
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
let ui: Ui = { route: 'office', sub: '', busy: '', toast: '', theme: (read('cbb.theme') as Ui['theme']) ?? 'auto', result: null, show: null, live: null, player: null, recruit: null, coach: null, team: null, find: false, box: null, ask: null };
const subs = new Set<() => void>(); export const setUi = (p: Partial<Ui>) => { ui = { ...ui, ...p }; subs.forEach((f) => f()); };
export const useUi = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ui); export const getUi = () => ui;
export function go(route: Route, sub = '') { setUi({ route, sub, player: null, recruit: null, coach: null, team: null, find: false, box: null }); window.scrollTo({ top: 0 }); }
/** In-app confirmation. Browser dialogs are blocked in some embeds. */
export const confirmIt = (text: string, yes: string) => new Promise<boolean>((done) => setUi({ ask: { text, yes, done: (v) => { setUi({ ask: null }); done(v); } } }));
let tt: ReturnType<typeof setTimeout>; export function toast(t: string) { setUi({ toast: t }); clearTimeout(tt); tt = setTimeout(() => setUi({ toast: '' }), 3600); }
export function setTheme(t: Ui['theme']) { try { localStorage.setItem('cbb.theme', t); } catch { /* theme lasts for this visit */ } setUi({ theme: t }); }
const dark = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null; dark?.addEventListener('change', () => setUi({}));
export const isDark = () => ui.theme === 'dark' || (ui.theme === 'auto' && !!dark?.matches);

const tick = () => new Promise<void>((r) => setTimeout(r, 0)); let stop = false; export const cancelRun = () => { stop = true; };
/** Runs days until `until` says stop, painting between chunks so the page stays alive. */
export async function run(label: string, until: () => boolean, playMine: boolean) {
  const s = getGame(); if (!s || ui.busy) return; stop = false; setUi({ busy: label }); await tick(); let t = performance.now(); let last: Game | null = null;
  while (s.phase === 'season' && !stop && !until()) { const g = userGame(s); if (g && !playMine) break; const before = !!s.ncaa; playDay(s); if (g) last = g; if (!before && s.ncaa) { setUi({ show: 'selection' }); break; } if (performance.now() - t > 45) { commit(); await tick(); t = performance.now(); } }
  commit(); if ((s.phase as string) === 'review') go('offseason'); setUi({ busy: '', ...(last && playMine && label === 'game' ? { result: last } : {}) });
}
export const advance = {
  day: () => run('Playing the day', once(), true), toGame: () => run('Moving to your next game', () => false, false),
  week: () => { const s = getGame()!; const d = s.day + 7; return run('Playing the week', () => s.day >= d, true); },
  toSelection: () => { const s = getGame()!; const d = selectionDay(s.season); return run('Playing to Selection Sunday', () => s.day > d, true); }, toEnd: () => run('Playing out the season', () => false, true), mine: () => run('game', once(), true),
  /** Finishes today and stops on the next day with tournament games, or at your own game. */
  nextPost: async () => { const s = getGame()!; if (userGame(s)) { toast('Your game is today. Play it or sim it first.'); return; } const d = s.day; return run('Playing the day', () => s.day > d && s.games.some((g) => g.d === s.day && isPost(g)), false); },
  /** Sims one game on today's card and leaves the others for you. */
  one: async (g: Game) => { const s = getGame(); if (!s || ui.busy) return; if (g.h === s.uid || g.a === s.uid) { await advance.mine(); return; } simOne(s, g); commit(); },
};
/** Runs a tournament round, but never plays your own game for you. */
export async function runRound(label: string, until: () => boolean) { const s = getGame()!; const had = userGame(s); await run(label, until, false); const g = userGame(s); if (g) toast(had ? 'Your game is today. Play it or sim it first.' : 'Stopped at your game.'); }
export { postToday };
function once() { let n = 0; return () => n++ > 0; }

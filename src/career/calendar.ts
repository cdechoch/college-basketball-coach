/** Every date in the game is a day count from November 1 of the season's first year. */
export const dateOf = (season: number, day: number) => new Date(Date.UTC(season - 1, 10, 1 + day));
export function dayOf(season: number, d: Date): number { return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(season - 1, 10, 1)) / 864e5); }
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; const W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function fmt(season: number, day: number, mode: 'short' | 'long' = 'short'): string { const d = dateOf(season, day); return mode === 'short' ? `${M[d.getUTCMonth()]} ${d.getUTCDate()}` : `${W[d.getUTCDay()]}, ${M[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; }
export const weekday = (season: number, day: number) => dateOf(season, day).getUTCDay();
export const label = (season: number) => `${season - 1}-${String(season).slice(2)}`;
/** Championship night is the first Monday in April; Selection Sunday is 22 days before it. */
export function titleDay(season: number): number { const apr1 = Math.round((Date.UTC(season, 3, 1) - Date.UTC(season - 1, 10, 1)) / 864e5); let d = apr1; while (weekday(season, d) !== 1) d++; return d; }
export const selectionDay = (season: number) => titleDay(season) - 22;
/** First Monday of November (the 2026-27 feed starts on the 1st). */
export function tipDay(season: number): number { let d = 0; while (weekday(season, d) !== 1) d++; return d; }
/** November signing window opens on the second Wednesday and lasts a week. */
export function earlySigning(season: number): [number, number] { let d = 7; while (weekday(season, d) !== 3) d++; return [d, d + 7]; }
/** Days for NCAA rounds 0 to 6: opening, 64, 32, 16, 8, 4, final. Each round but the last two spans two days. */
export function ncaaDays(season: number): number[] { const s = selectionDay(season); return [s + 2, s + 4, s + 6, s + 11, s + 13, s + 20, s + 22]; }
export const weekOf = (day: number) => Math.floor(day / 7);

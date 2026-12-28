/**
 * Transfer rules under the Protect College Sports Act, as reported in late December 2026: one free
 * transfer, then a year in residence for each one after it unless he has graduated or his head coach
 * has left. Transfers made before 2026-27 do not count. Moves made in 2026-27 always count as the one.
 * The Act's other two exceptions (sport discontinued, and safety cases) are not simulated.
 */
import { stateOf } from '../data/names';
import { hashSeed } from '../lib/rng';
import { dateOf, titleDay } from './calendar';
import type { GameState, Player } from './types';

export const pcsaOn = (s: GameState) => s.rules.pcsa !== false;
/** Finished a degree: everyone after four years, and a few who did it in three. `yr` is next season's class. */
export const graduated = (p: Player) => p.yr >= 5 || (p.yr === 4 && hashSeed(p.id, 'degree') % 100 < 16);
export const coachLeft = (s: GameState, tid: number) => tid >= 0 && s.teams[tid].coachYears === 0;
export interface Ruling { free: boolean; uses: boolean; why: string }
/** What happens if he moves this spring. */
export function ruling(s: GameState, p: Player, from: number): Ruling {
  if (!pcsaOn(s)) return { free: true, uses: false, why: 'Eligible right away' }; const used = p.xf ?? 0; const grad = graduated(p); const gone = coachLeft(s, from);
  if (!used) { const exempt = (grad || gone) && s.season > 2027; return { free: true, uses: !exempt, why: exempt ? (grad ? 'Graduate transfer, eligible now' : 'Coach left, eligible now') : 'First transfer, eligible now' }; }
  if (grad) return { free: true, uses: false, why: 'Graduate transfer, eligible now' }; if (gone) return { free: true, uses: false, why: 'Coach left, eligible now' };
  return { free: false, uses: true, why: 'Second transfer, sits out next season' };
}
/** Applies the ruling when he signs somewhere new. The sit-out season still counts against his clock. */
export function landed(s: GameState, p: Player, from: number) { const r = ruling(s, p, from); if (r.uses) p.xf = (p.xf ?? 0) + 1; if (!r.free) p.sit = s.season + 1; else delete p.sit; return r; }
/** The men's basketball portal opens the day after the title game and stays open 15 days, inside the Act's two to five weeks. */
export const PORTAL_DAYS = 15;
export function portalWindow(s: GameState): [Date, Date] { const t = titleDay(s.season); return [dateOf(s.season, t + 1), dateOf(s.season, t + PORTAL_DAYS)]; }

/** From July 1, 2029 at most 20% of a roster may be international: two players out of 13. */
export const INTL_CAP = 2; export const isIntl = (p: { home: string; via?: string }) => p.via === 'INT' || (!!p.home && stateOf(p.home).length > 2);
export const intlRule = (s: GameState) => pcsaOn(s) && s.season + 1 >= 2030;
export const intlFull = (s: GameState, tid: number) => intlRule(s) && s.teams[tid].roster.filter(isIntl).length >= INTL_CAP;

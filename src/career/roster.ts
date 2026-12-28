import { defaultMinutes } from '../sim/GameRules';
import { POSITIONS } from '../data/types';
import { sitting } from './injuries';
import type { Player } from './types';
/** Fills starters and minutes from overall ratings. */
export function autoDepth(roster: Player[]) {
  const d = defaultMinutes(roster.map((p) => p.ovr), roster.map((p) => POSITIONS.indexOf(p.pos)), roster.map(sitting));
  roster.forEach((p, i) => { p.min = Math.round(d.share[i] * 40); p.spot = d.starters.indexOf(i); }); balance(roster);
}
/** Keeps the minutes total at 200 without touching anyone's order. */
export function balance(roster: Player[]) { let sum = roster.reduce((a, p) => a + (p.min ?? 0), 0); if (!sum) return; let guard = 0; const order = [...roster].sort((a, b) => (b.min ?? 0) - (a.min ?? 0)); while (sum !== 200 && guard++ < 400) { const p = order[guard % Math.min(9, order.length)]; const m = p.min ?? 0; if (sum < 200 && m > 0 && m < 38) { p.min = m + 1; sum++; } else if (sum > 200 && m > 1) { p.min = m - 1; sum--; } } }

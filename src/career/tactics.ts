import type { DefSet, OffSet, Tactics } from '../data/types';
import { Rng } from '../lib/rng';

export const defaultTactics = (): Tactics => ({ off: 'FIVE_OUT', off2: 'HORNS', def: 'MAN', def2: 'ZONE_23', plays: ['FIVE_OUT', 'HORNS', 'POST_UP', 'FOUR_OUT'], press: 1, tempo: 50, fastBreak: 50, crash: 50, pressure: 50 });
const OFF: OffSet[] = ['FIVE_OUT', 'FOUR_OUT', 'HORNS', 'POST_UP']; const DEF: DefSet[] = ['MAN', 'MAN', 'MAN', 'MAN', 'ZONE_23', 'ZONE_32'];
/** A CPU coach's house style. */
export function randomTactics(rng: Rng): Tactics {
  const off = rng.weighted(OFF, (o) => (o === 'FIVE_OUT' ? 4 : o === 'FOUR_OUT' ? 3 : 2)); const off2 = rng.pick(OFF.filter((o) => o !== off)); const def = rng.pick(DEF); const s = () => Math.round(Math.max(10, Math.min(90, 50 + rng.norm() * 15)));
  const rest = OFF.filter((o) => o !== off && o !== off2);
  return { off, off2, def, def2: def === 'MAN' ? rng.pick(['ZONE_23', 'ZONE_32'] as DefSet[]) : 'MAN', plays: [off, off2, rest[0], rest[1]], press: rng.chance(0.06) ? 3 : rng.chance(0.15) ? 2 : 1, tempo: s(), fastBreak: s(), crash: s(), pressure: s() };
}

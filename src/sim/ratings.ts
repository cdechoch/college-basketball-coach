import model from '../data/rating-model.json';
import type { Pos } from '../data/types';

/** Attribute indexes into a player's 19-number rating array. */
export const A = { CLS: 0, DNK: 1, MID: 2, THR: 3, FTS: 4, HND: 5, PAS: 6, PSO: 7, PSD: 8, PRD: 9, BLK: 10, STL: 11, ORB: 12, DRB: 13, SPD: 14, STR: 15, STA: 16, IQ: 17, DIS: 18 } as const;
export const ATTR_N = 19;
export const ATTR_LABELS: string[] = model.labels;
export const WEIGHTS = model.weights as Record<Pos, number[]>;
export const BASE = model.base as Record<Pos, number[]>;
export const HEIGHT = model.height as Record<Pos, number>;
export const WEIGHT = model.weight as Record<Pos, number>;

export function ovrRaw(r: ArrayLike<number>, pos: Pos): number {
  const w = WEIGHTS[pos]; let s = 0;
  for (let i = 0; i < ATTR_N; i++) s += w[i] * r[i];
  return s;
}
export const ovrOf = (r: ArrayLike<number>, pos: Pos) => Math.round(ovrRaw(r, pos));

/** Shift a rating array until its overall matches the target. Free throws stay put. */
export function fitOvr(r: number[], pos: Pos, target: number, cap = 99): number[] {
  let out = r.slice();
  for (let k = 0; k < 7; k++) {
    const gap = target - ovrRaw(out, pos);
    if (Math.abs(gap) < 0.15) break;
    out = out.map((x, i) => (i === A.FTS ? x : Math.max(25, Math.min(cap, x + gap * (i >= A.STA ? 0.5 : 1.03)))));
  }
  return out.map((x) => Math.round(x));
}
export const POT = ['F', 'D', 'C', 'B', 'A'];
export function letter(v: number): string {
  if (v >= 93) return 'A+'; if (v >= 86) return 'A'; if (v >= 80) return 'A-'; if (v >= 74) return 'B+'; if (v >= 67) return 'B'; if (v >= 60) return 'B-';
  if (v >= 53) return 'C+'; if (v >= 46) return 'C'; if (v >= 39) return 'C-'; if (v >= 32) return 'D+'; if (v >= 25) return 'D'; if (v >= 18) return 'D-'; return 'F';
}

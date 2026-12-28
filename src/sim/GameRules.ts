/**
 * Rules and curves shared by the live 3D game and the headless season engine:
 * clocks, stamina, foul limits, bonus, and the substitution planner.
 */
export const RULES = {
  halfSec: 1200, otSec: 300, shotClock: 30, orbClock: 20,
  foulLimit: 5, oneAndOne: 7, doubleBonus: 10,
  subStamina: 0.55, restedStamina: 0.72,
} as const;

/** Stamina lost per second on the floor. A 75-rated player reaches 55% after about nine minutes. */
export function staminaDrain(sta: number, load: number): number { return (0.00152 - sta * 0.0000094) * load; }
/** Stamina gained per second on the bench. */
export const benchRecovery = 0.0024;
/** Extra load from tempo and pressure sliders and from a full-court press. */
export function effortLoad(tempo: number, pressure: number, pressing: boolean): number {
  return 1 + (tempo - 50) * 0.003 + (pressure - 50) * 0.002 + (pressing ? 0.3 : 0);
}
export const fatigueOf = (stamina: number) => (stamina >= 0.85 ? 0 : (0.85 - stamina) / 0.85);
/** Speed multiplier for tired legs, down to 82%. */
export const fatigueSpeed = (stamina: number) => 1 - fatigueOf(stamina) * 0.24;

/** 0 none, 1 one-and-one, 2 two shots. */
export function bonusState(teamFouls: number): 0 | 1 | 2 { return teamFouls >= RULES.doubleBonus ? 2 : teamFouls >= RULES.oneAndOne ? 1 : 0; }
/** Odds a contested shot draws a whistle. `near` is 1 at the rim and 0 outside. */
export function shootingFoulChance(near: number, contest: number, discipline: number, pressure: number): number {
  const c = contest < 1.5 ? 1 - contest / 1.5 : 0;
  const p = (0.03 + near * 0.72) * (0.35 + c * 1.05) * (1 + (68 - discipline) * 0.016) * (1 + (pressure - 50) * 0.004);
  return p < 0.004 ? 0.004 : p;
}
export function freeThrowChance(ft: number, fatigue: number): number { const p = ft * 0.0098 + 0.02 - fatigue * 0.05; return p < 0.3 ? 0.3 : p > 0.96 ? 0.96 : p; }

/** Rotation state for one team. Indexes run over the roster (up to 13). */
export interface Rotation {
  n: number;
  /** Roster index at each floor spot, PG to C. */
  on: Int32Array;
  isOn: Uint8Array; out: Uint8Array;
  stamina: Float64Array; sec: Float64Array; pf: Int32Array;
  /** Share of the game each player should play, 0 to 1. */
  target: Float64Array; ovr: Float64Array;
  /** 0 PG to 4 C. */
  pos: Uint8Array;
  /** Preferred starter at each spot. */
  starters: Int32Array;
  /** Game second until which the coach's own substitution stands. */
  hold?: Float64Array;
}

/**
 * Dead-ball substitutions. Returns how many changes were made.
 * A player leaves when he is out, in foul trouble, under 55% stamina, or well past his minutes.
 * @param elapsed seconds played, @param left seconds left in regulation or overtime, @param margin this team's lead
 */
export function planSubs(t: Rotation, elapsed: number, left: number, margin: number, firstHalf: boolean, onSwap?: (spot: number, out: number, inn: number) => void, forcedOnly = false): number {
  const closing = !firstHalf && left < 270 && margin > -14 && margin < 14;
  const garbage = !firstHalf && left < 330 && (margin > 21 || margin < -24);
  let swaps = 0;
  for (let s = 0; s < 5; s++) {
    const p = t.on[s]; let need = 0; if (!t.out[p] && (forcedOnly || (t.hold && t.hold[p] > elapsed && t.stamina[p] > 0.32))) continue;
    if (t.out[p]) need = 9;
    else if (closing) {
      const st = t.starters[s];
      if (st !== p && !t.isOn[st] && !t.out[st] && !(t.hold && t.hold[st] > elapsed) && t.stamina[st] > 0.4) { swap(t, s, st, onSwap); swaps++; continue; }
      if (t.stamina[p] < 0.3) need = 2;
    } else {
      const pf = t.pf[p];
      if (firstHalf ? pf >= 3 || (pf === 2 && left > RULES.halfSec + 240) : pf === 4 && left > 420) need = 3;
      else if (t.stamina[p] < RULES.subStamina) need = 2;
      else if (garbage && t.target[p] > 0.35) need = 2;
      else if (t.sec[p] > t.target[p] * elapsed + 130) need = 1;
    }
    if (!need) continue;
    let best = -1, bs = -1e9;
    for (let j = 0; j < t.n; j++) {
      if (t.isOn[j] || t.out[j]) continue;
      if (need < 9 && t.hold && t.hold[j] > elapsed) continue;
      if (t.target[j] <= 0 && need < 9 && !garbage) continue;
      if (need < 9 && t.stamina[j] < RULES.restedStamina) continue;
      if (need < 9 && (firstHalf ? t.pf[j] >= 3 : t.pf[j] >= 4 && left > 420)) continue;
      let gap = t.pos[j] - s; if (gap < 0) gap = -gap;
      let sc = (t.target[j] * elapsed - t.sec[j]) * 0.022 + t.ovr[j] * 0.16 + t.stamina[j] * 2 - gap * gap * 1.1;
      if (garbage) sc -= t.target[j] * 14;
      if (sc > bs) { bs = sc; best = j; }
    }
    if (best < 0) continue;
    if (need === 1 && t.target[best] * elapsed - t.sec[best] < -20) continue;
    swap(t, s, best, onSwap); swaps++;
  }
  return swaps;
}
export function swap(t: Rotation, s: number, inn: number, cb?: (spot: number, out: number, inn: number) => void) {
  const out = t.on[s]; t.on[s] = inn; t.isOn[out] = 0; t.isOn[inn] = 1; cb?.(s, out, inn);
}

/**
 * Default minutes: an eight or nine man rotation built from overall ratings.
 * Returns shares that sum to 5 (five spots, 40 minutes each).
 */
export function defaultMinutes(ovr: number[], pos: number[], redshirt: boolean[]): { share: number[]; starters: number[] } {
  const n = ovr.length; const starters: number[] = []; const used = new Set<number>();
  for (let s = 0; s < 5; s++) starters.push(-1);
  // Fill spots by best fit: strongest player first, into the closest open spot.
  const order = [...Array(n).keys()].filter((i) => !redshirt[i]).sort((a, b) => ovr[b] - ovr[a]);
  for (const maxGap of [0, 1, 2, 4]) for (const i of order) {
    if (used.has(i)) continue; let best = -1, bg = 99;
    for (let s = 0; s < 5; s++) if (starters[s] < 0) { const g = Math.abs(pos[i] - s); if (g <= maxGap && g < bg) { bg = g; best = s; } }
    if (best >= 0 && (maxGap > 0 || rankOf(order, i) < 9)) { starters[best] = i; used.add(i); }
  }
  const share = new Array(n).fill(0); const bench = order.filter((i) => !used.has(i)).slice(0, 4);
  const top = starters.filter((i) => i >= 0).map((i) => ovr[i]); const mean = top.reduce((a, b) => a + b, 0) / (top.length || 1);
  let sum = 0;
  for (const i of starters) if (i >= 0) { share[i] = Math.max(0.58, Math.min(0.88, 0.74 + (ovr[i] - mean) * 0.014)); sum += share[i]; }
  const w = [0.5, 0.42, 0.3, 0.14]; let bs = 0; bench.forEach((_, k) => (bs += w[k])); const left = 5 - sum;
  bench.forEach((i, k) => { share[i] = Math.min(0.62, (w[k] / (bs || 1)) * left); });
  return { share, starters };
}
const rankOf = (o: number[], i: number) => o.indexOf(i);

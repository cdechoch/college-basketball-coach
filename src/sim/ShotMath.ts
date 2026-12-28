/**
 * Shot probability and launch solver. Both engines call `shotProbability`, so a
 * 6.9 m jumper with a hand in the face is worth the same live and headless.
 */
export const GRAVITY = 9.81;
/** NCAA men's three-point line, metres from the centre of the rim. */
export const THREE_M = 6.75;
export const RIM_HEIGHT = 3.048;
export const RIM_RADIUS = 0.2286;
export const BALL_RADIUS = 0.121;

// Open, set look by a 70-rated shooter: [distance m, make rate]
const D = [0, 1.2, 2.4, 4.2, 6.2, 6.75, 7.6, 8.8, 10.5, 14, 30];
const P = [0.83, 0.765, 0.56, 0.485, 0.43, 0.405, 0.38, 0.31, 0.18, 0.05, 0.01];

/** Distance decay with straight segments between calibrated points. */
export function distanceBase(d: number): number {
  let i = 1; while (i < 10 && d > D[i]) i++;
  const t = (d - D[i - 1]) / (D[i] - D[i - 1]);
  return P[i - 1] + (P[i] - P[i - 1]) * (t > 1 ? 1 : t);
}

/**
 * @param rating   shooter's rating for that zone, 25 to 99
 * @param dist     metres from the rim centre
 * @param contest  metres to the nearest defender (or his closing hand)
 * @param defense  that defender's rating for the zone
 * @param move     0 set, 1 full sprint
 * @param fatigue  0 fresh, 1 spent
 */
export function shotProbability(rating: number, dist: number, contest: number, defense: number, move: number, fatigue: number): number {
  const near = dist < 2.4 ? 1 - dist / 2.4 : 0;
  let p = distanceBase(dist) + (rating - 70) * (0.0052 + near * 0.0012);
  if (contest < 1.9) {
    const c = 1 - contest / 1.9;
    p -= c * (0.15 + near * 0.2 + (defense - 70) * 0.0042);
  }
  p -= move * 0.055 + fatigue * 0.11;
  return p < 0.03 ? 0.03 : p > 0.97 ? 0.97 : p;
}

export interface ShotInput {
  rating: number; distance: number; contest: number;
  defense?: number; movement?: number; fatigue?: number;
}
/** Named-argument form for tools, tests and UI. */
export function calculateShotProbability(s: ShotInput): number {
  return shotProbability(s.rating, s.distance, s.contest, s.defense ?? 70, s.movement ?? 0, s.fatigue ?? 0);
}

export interface Vec3 { x: number; y: number; z: number }
export interface Trajectory { velocity: Vec3; target: Vec3; flightTime: number }

/** Launch velocity that carries a body from `from` to `to`, peaking `arc` above the higher point. */
export function solveLaunch(from: Vec3, to: Vec3, arc: number, step = 0): { velocity: Vec3; flightTime: number } {
  const apex = Math.max(from.y, to.y) + arc;
  const vy = Math.sqrt(2 * GRAVITY * (apex - from.y));
  const t = vy / GRAVITY + Math.sqrt((2 * (apex - to.y)) / GRAVITY);
  // Semi-implicit Euler falls a hair faster than the parabola; add back half a substep of gravity.
  return { velocity: { x: (to.x - from.x) / t, y: vy + (GRAVITY * step) / 2, z: (to.z - from.z) / t }, flightTime: t };
}

/**
 * Makes aim at the middle of the cylinder with a few millimetres of jitter.
 * Misses aim at the iron, so the physics engine produces a live rebound.
 */
export function solveShotTrajectory(from: Vec3, hoop: Vec3, made: boolean, rand: () => number, step = 0): Trajectory {
  const dx = hoop.x - from.x, dz = hoop.z - from.z; const dist = Math.hypot(dx, dz) || 0.001;
  const ux = dx / dist, uz = dz / dist; let ox = 0, oz = 0, oy = 0;
  if (made) {
    const a = rand() * Math.PI * 2, r = rand() * 0.022; ox = Math.cos(a) * r; oz = Math.sin(a) * r;
  } else {
    // Long and short are the common misses; left and right the rest.
    const roll = rand(); const off = RIM_RADIUS + (dist < 2.4 ? 0.02 + rand() * 0.06 : (rand() - 0.42) * 0.09);
    if (roll < 0.42) { ox = ux * off; oz = uz * off; }
    else if (roll < 0.74) { ox = -ux * off; oz = -uz * off; }
    else { const s = roll < 0.87 ? 1 : -1; ox = -uz * off * s; oz = ux * off * s; }
    oy = 0.06;
  }
  const target = { x: hoop.x + ox, y: hoop.y + oy, z: hoop.z + oz };
  const arc = dist < 1.6 ? 0.55 : 0.75 + Math.min(1.15, dist * 0.13);
  const s = solveLaunch(from, target, arc, step);
  return { velocity: s.velocity, target, flightTime: s.flightTime };
}

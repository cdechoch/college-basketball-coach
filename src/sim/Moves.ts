/**
 * The catalogue of finishes, jumpers and dribble moves. The game picks one from who has the ball, how he
 * got there and who is in the way. None of this changes whether a shot goes in: that is settled by ShotMath
 * before the move is chosen.
 */
export type ShotKind = 'jumper' | 'pullup' | 'stepback' | 'fade' | 'set' | 'hook' | 'floater' | 'layup' | 'scoop' | 'reverse' | 'clutch' | 'euro' | 'power' | 'dunk1' | 'dunk2' | 'tomahawk' | 'windmill' | 'reverseDunk' | 'ft';
export type MoveKind = '' | 'cross' | 'legs' | 'back' | 'inout' | 'hesi' | 'spin' | 'jab' | 'pump' | 'shaken' | 'stumble' | 'fall';
export const DUNKS: ReadonlySet<ShotKind> = new Set(['dunk1', 'dunk2', 'tomahawk', 'windmill', 'reverseDunk'] as ShotKind[]);
export const RIM_SHOTS: ReadonlySet<ShotKind> = new Set(['layup', 'scoop', 'reverse', 'clutch', 'euro', 'power', ...DUNKS] as ShotKind[]);
/** When he leaves the floor, when the ball leaves his hand, and how high he goes (metres). Dunks work their height out from his reach. */
export const TIMING: Record<ShotKind, { take: number; rel: number; h: number }> = {
  jumper: { take: 0.25, rel: 0.44, h: 0.34 }, pullup: { take: 0.24, rel: 0.42, h: 0.4 }, stepback: { take: 0.42, rel: 0.6, h: 0.34 }, fade: { take: 0.26, rel: 0.47, h: 0.38 }, set: { take: 0.3, rel: 0.42, h: 0.07 }, hook: { take: 0.2, rel: 0.42, h: 0.3 }, floater: { take: 0.13, rel: 0.34, h: 0.36 },
  layup: { take: 0.14, rel: 0.45, h: 0.52 }, scoop: { take: 0.14, rel: 0.46, h: 0.48 }, reverse: { take: 0.16, rel: 0.52, h: 0.52 }, clutch: { take: 0.14, rel: 0.55, h: 0.6 }, euro: { take: 0.4, rel: 0.68, h: 0.46 }, power: { take: 0.24, rel: 0.48, h: 0.44 },
  dunk1: { take: 0.16, rel: 0.5, h: 0 }, dunk2: { take: 0.18, rel: 0.52, h: 0 }, tomahawk: { take: 0.16, rel: 0.52, h: 0 }, windmill: { take: 0.16, rel: 0.54, h: 0 }, reverseDunk: { take: 0.17, rel: 0.52, h: 0 }, ft: { take: 9, rel: 0.62, h: 0 },
};
/** Ball path in the shooter's own frame: seconds, metres in front, metres up, metres toward the shooting hand. Measured for a 6'6" man, without his jump. */
type Key = [number, number, number, number];
const shots: Record<string, (a: number, r: number) => Key[]> = {
  jumper: (a, r) => [[0.1, 0.34, 1.05, 0.09], [a, 0.37, 1.42, 0.11], [(a + r) / 2 + 0.01, 0.24, 1.98, 0.13], [r, 0.36, 2.26, 0.1]], hook: (a, r) => [[0.1, 0.32, 1.15, 0.1], [a, 0.28, 1.4, 0.34], [(a + r) / 2, 0.06, 1.9, 0.56], [r, 0.18, 2.34, 0.22]], floater: (a, r) => [[0.08, 0.34, 1.1, 0.14], [a, 0.38, 1.5, 0.14], [r, 0.4, 2.2, 0.12]],
  layup: (a, r) => [[0.07, 0.3, 0.98, 0.16], [a, 0.38, 1.2, 0.17], [(a + r) / 2, 0.42, 1.78, 0.17], [r, 0.42, 2.34, 0.1]], scoop: (a, r) => [[0.07, 0.3, 0.95, 0.18], [a, 0.36, 1.02, 0.2], [(a + r) / 2, 0.48, 1.4, 0.2], [r, 0.52, 2.16, 0.12]], clutch: (a, r) => [[0.07, 0.3, 1, 0.16], [a, 0.38, 1.45, 0.16], [a + 0.12, 0.42, 1.8, 0.12], [a + 0.25, 0.44, 1.35, -0.18], [r, 0.42, 2.24, -0.16]], euro: (a, r) => [[0.1, 0.3, 1.0, 0.3], [0.24, 0.3, 1.15, -0.28], [a, 0.34, 1.2, -0.16], [r, 0.4, 2.3, 0.05]], power: (a, r) => [[0.1, 0.34, 1.2, 0.05], [a, 0.36, 1.5, 0.06], [r, 0.34, 2.32, 0.08]],
  dunk1: (a, r) => [[0.07, 0.34, 1, 0.14], [a, 0.38, 1.25, 0.2], [a + 0.17, 0.06, 2.2, 0.24], [r, 0.42, 2.36, 0.08]], dunk2: (a, r) => [[0.08, 0.32, 0.95, 0.02], [a, 0.38, 1.12, 0], [a + 0.1, 0.34, 1.75, 0], [a + 0.2, 0.06, 2.2, 0], [r, 0.4, 2.34, 0]], tomahawk: (a, r) => [[0.07, 0.34, 1, 0.14], [a, 0.36, 1.35, 0.22], [a + 0.18, -0.24, 2.12, 0.16], [r - 0.05, 0.2, 2.5, 0.12], [r, 0.42, 2.36, 0.08]], windmill: (a, r) => [[0.07, 0.3, 1, 0.16], [a, 0.34, 1.0, 0.26], [a + 0.1, 0.1, 0.82, 0.46], [a + 0.19, -0.34, 1.35, 0.46], [a + 0.27, -0.16, 2.2, 0.3], [r, 0.42, 2.38, 0.08]], ft: () => [[0.16, 0.34, 0.92, 0.08], [0.34, 0.37, 1.36, 0.1], [0.47, 0.25, 1.94, 0.12], [0.62, 0.38, 2.26, 0.1]],
};
for (const [a, b] of [['pullup', 'jumper'], ['stepback', 'jumper'], ['fade', 'jumper'], ['set', 'jumper'], ['reverse', 'scoop'], ['reverseDunk', 'dunk2']]) shots[a] = shots[b];
/** Where the ball is `t` seconds into a shot, smoothly joined through the key points. */
export function ballPath(kind: ShotKind, take: number, rel: number, t: number, from: [number, number, number], o: [number, number, number]) {
  const ks = shots[kind](Math.min(take, rel - 0.08), rel); let p0: Key = [0, ...from], p = p0, q = ks[0], n = ks[1] ?? q; for (let i = 0; i < ks.length; i++) { if (t <= ks[i][0] || i === ks.length - 1) { q = ks[i]; n = ks[i + 1] ?? q; p = i ? ks[i - 1] : [0, ...from]; p0 = i > 1 ? ks[i - 2] : i === 1 ? [0, ...from] : p; break; } } const d = q[0] - p[0] || 1e-3; const u = Math.max(0, Math.min(1, (t - p[0]) / d)); const u2 = u * u, u3 = u2 * u; for (let k = 1; k < 4; k++) { const m0 = p === p0 ? 0 : ((q[k] - p0[k]) / (q[0] - p0[0] || 1)) * d, m1 = n === q ? (q[k] - p[k]) * 0.8 : ((n[k] - p[k]) / (n[0] - p[0] || 1)) * d; o[k - 1] = (2 * u3 - 3 * u2 + 1) * p[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * q[k] + (u3 - u2) * m1; } return o;
}
/** About one player in nine is left-handed. Always the same answer for the same name. */
export const leftHanded = (name: string) => { let h = 7; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return h % 9 === 4; };
/** Time in the air for a jump of `h` metres. */
export const airTime = (h: number) => 2 * Math.sqrt((2 * Math.max(0.01, h)) / 9.81);
export interface Read { dunk: boolean; d: number; contest: number; three: boolean; driving: boolean; speed: number; big: boolean; ht: number; x: number; /** Metres from the baseline side of the rim, positive toward half court. */ front: number; hnd: number; dnk: number; cls: number; thr: number; roll: number; roll2: number }
/** Picks the finish. `roll` numbers come from a generator that never touches results. */
export function pickShot(r: Read): ShotKind {
  if (r.dunk) { if (!r.driving) return 'dunk2'; if (r.dnk > 84 && r.contest > 1.3 && r.roll < 0.24) return r.roll2 < 0.5 ? 'windmill' : 'reverseDunk'; if (r.dnk > 76 && r.roll < 0.44) return 'tomahawk'; return r.ht >= 80 ? (r.roll2 < 0.62 ? 'dunk2' : 'dunk1') : r.roll2 < 0.3 ? 'dunk2' : 'dunk1'; }
  if (r.d < 2.4) { if (!r.driving) return r.d > 1.3 && r.contest < 1.4 && r.roll < 0.55 ? 'hook' : 'power'; if (r.front < 0.5 && Math.abs(r.x) > 0.8 && r.roll < 0.55) return 'reverse'; if (r.contest < 1 && r.cls > 66 && r.roll < 0.42) return 'clutch'; if (r.contest < 1.5 && r.hnd > 66 && r.roll2 < 0.24) return 'euro'; return r.roll < 0.68 ? 'layup' : 'scoop'; }
  if (r.three) return r.hnd > 72 && r.contest < 1.35 && r.roll < 0.17 ? 'stepback' : r.speed > 1.9 ? 'pullup' : r.big && r.thr < 62 ? 'set' : 'jumper';
  if (r.d < 3.7 && r.speed > 1.8 && !r.big) return 'floater'; if (r.contest < 1.35 && r.roll < (r.big ? 0.5 : 0.3)) return 'fade'; if (r.hnd > 74 && r.contest < 1.4 && r.roll2 < 0.18) return 'stepback'; return r.speed > 1.6 ? 'pullup' : 'jumper';
}
/** Which dribble move he tries. Better handles, more choices. */
export function pickMove(hnd: number, roll: number): MoveKind { const list: MoveKind[] = hnd > 78 ? ['cross', 'legs', 'back', 'spin', 'inout', 'hesi'] : hnd > 68 ? ['cross', 'legs', 'hesi', 'inout', 'spin'] : hnd > 56 ? ['cross', 'hesi', 'inout'] : ['hesi', 'cross']; return list[Math.min(list.length - 1, Math.floor(roll * list.length))]; }

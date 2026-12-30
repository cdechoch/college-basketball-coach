/**
 * Possession-by-possession engine with no rendering and no allocation in the hot path.
 * Shares ShotMath and GameRules with the live 3D game.
 */
import { A, ATTR_N } from './ratings';
import { shotProbability } from './ShotMath';
import { RULES, benchRecovery, bonusState, defaultMinutes, effortLoad, fatigueOf, freeThrowChance, planSubs, shootingFoulChance, staminaDrain, type Rotation } from './GameRules';
import { POSITIONS, STAT_N, type Pos, type Tactics } from '../data/types';

export interface SimPlayer { r: number[]; ovr: number; pos: Pos; minutes?: number; starter?: number; out?: boolean }
export interface CoachEdge { offense: number; defense: number; discipline: number }
export const NEUTRAL_EDGE: CoachEdge = { offense: 50, defense: 50, discipline: 50 };

/** A roster flattened into typed arrays. Compile once, reuse all season. */
export interface SimTeam extends Rotation {
  r: Float64Array;
  drain: Float64Array; use: Float64Array;
  /** Per player: cumulative odds of rim, post, mid; the rest are threes. */
  mix: Float64Array;
  /** Per player event weights: steal, offensive board, defensive board, assist. */
  ev: Float64Array;
  tac: Tactics; edge: CoachEdge; load: number;
  baseStarters: Int32Array; dnp: Uint8Array;
  // Lineup aggregates, refreshed after substitutions.
  agUse: Float64Array; agStl: Float64Array; agOrb: Float64Array; agDrb: Float64Array; agAst: Float64Array;
  handle: number; pass: number; steal: number; perim: number; rim: number; space: number; orb: number; drb: number; iq: number; blk: number; blkBy: number;
}

const MIX: Record<Pos, number[]> = { PG: [0.35, 0.02, 0.24, 0.39], SG: [0.31, 0.02, 0.22, 0.45], SF: [0.35, 0.05, 0.21, 0.39], PF: [0.42, 0.14, 0.17, 0.27], C: [0.52, 0.22, 0.13, 0.13] };

export function compileTeam(players: SimPlayer[], tac: Tactics, edge: CoachEdge = NEUTRAL_EDGE): SimTeam {
  const n = Math.min(15, players.length);
  const t: SimTeam = {
    n, on: new Int32Array(5), isOn: new Uint8Array(n), out: new Uint8Array(n), stamina: new Float64Array(n), sec: new Float64Array(n), pf: new Int32Array(n),
    target: new Float64Array(n), ovr: new Float64Array(n), pos: new Uint8Array(n), starters: new Int32Array(5), baseStarters: new Int32Array(5), dnp: new Uint8Array(n),
    r: new Float64Array(n * ATTR_N), drain: new Float64Array(n), use: new Float64Array(n), mix: new Float64Array(n * 3), ev: new Float64Array(n * 4), tac, edge, load: 1,
    agUse: new Float64Array(5), agStl: new Float64Array(5), agOrb: new Float64Array(5), agDrb: new Float64Array(5), agAst: new Float64Array(5),
    handle: 0, pass: 0, steal: 0, perim: 0, rim: 0, space: 0, orb: 0, drb: 0, iq: 0, blk: 0, blkBy: 0,
  };
  const pressing = tac.press === 3; t.load = effortLoad(tac.tempo, tac.pressure, pressing);
  let custom = false;
  players.slice(0, n).forEach((p, i) => {
    for (let k = 0; k < ATTR_N; k++) t.r[i * ATTR_N + k] = p.r[k];
    t.ovr[i] = p.ovr; t.pos[i] = POSITIONS.indexOf(p.pos); t.drain[i] = staminaDrain(p.r[A.STA], t.load); t.dnp[i] = p.out ? 1 : 0;
    const r = p.r; const score = Math.max(r[A.CLS], r[A.THR]) * 0.5 + r[A.MID] * 0.2 + r[A.HND] * 0.12 + r[A.PSO] * (t.pos[i] > 2 ? 0.18 : 0) + (t.pos[i] > 2 ? 0 : r[A.THR] * 0.18);
    t.use[i] = Math.pow(Math.max(6, score - 36) / 32, 2.1);
    const b = MIX[p.pos]; const z = [b[0] * Math.exp((r[A.CLS] - p.ovr) * 0.025), b[1] * Math.exp((r[A.PSO] - p.ovr) * 0.04), b[2] * Math.exp((r[A.MID] - p.ovr) * 0.03), b[3] * Math.exp((r[A.THR] - 68) * 0.04)];
    const set = tac.off; if (set === 'FIVE_OUT') { z[3] *= 1.18; z[1] *= 0.6; } else if (set === 'POST_UP') { z[1] *= 1.9; z[0] *= 1.05; z[3] *= 0.85; } else if (set === 'HORNS') { z[2] *= 1.12; } else z[3] *= 1.06;
    const s = z[0] + z[1] + z[2] + z[3]; t.mix[i * 3] = z[0] / s; t.mix[i * 3 + 1] = (z[0] + z[1]) / s; t.mix[i * 3 + 2] = (z[0] + z[1] + z[2]) / s;
    t.ev[i * 4] = Math.pow(r[A.STL] / 68, 3); t.ev[i * 4 + 1] = Math.pow(r[A.ORB] / 60, 4); t.ev[i * 4 + 2] = Math.pow(r[A.DRB] / 66, 3); t.ev[i * 4 + 3] = Math.pow(r[A.PAS] / 66, 5);
    if (p.minutes != null) custom = true;
  });
  const d = defaultMinutes(players.slice(0, n).map((p) => p.ovr), Array.from(t.pos), players.slice(0, n).map((p) => !!p.out));
  if (custom) {
    let sum = 0; players.slice(0, n).forEach((p, i) => { t.target[i] = p.out ? 0 : Math.min(1, (p.minutes ?? 0) / 40); sum += t.target[i]; });
    if (sum > 0.5) for (let i = 0; i < n; i++) t.target[i] = Math.min(0.97, (t.target[i] * 5) / sum); else custom = false;
  }
  if (!custom) for (let i = 0; i < n; i++) t.target[i] = d.share[i];
  for (let s = 0; s < 5; s++) { const u = players.findIndex((p, i) => i < n && p.starter === s && !p.out); t.baseStarters[s] = u >= 0 ? u : d.starters[s]; }
  // A spot can be left empty by injuries or redshirts; plug it with anyone.
  const seen = new Set<number>();
  for (let s = 0; s < 5; s++) { if (t.baseStarters[s] < 0 || seen.has(t.baseStarters[s])) { for (let i = 0; i < n; i++) if (!seen.has(i) && !t.baseStarters.includes(i) && !t.dnp[i]) { t.baseStarters[s] = i; break; } } seen.add(t.baseStarters[s]); }
  return t;
}

export function resetTeam(t: SimTeam) {
  t.isOn.fill(0); t.hold = undefined; t.stamina.fill(1); t.sec.fill(0); t.pf.fill(0); t.out.set(t.dnp);
  for (let s = 0; s < 5; s++) { t.on[s] = t.starters[s] = t.baseStarters[s]; t.isOn[t.on[s]] = 1; }
  refreshLineup(t);
}

export function refreshLineup(t: SimTeam) {
  const r = t.r; let h = 0, pa = 0, st = 0, pe = 0, sp = 0, o = 0, d = 0, iq = 0, rim = 0, bk = 0, by = 0;
  for (let s = 0; s < 5; s++) {
    const b = t.on[s] * ATTR_N; const big = s > 2 ? 1 : 0;
    t.agUse[s] = t.use[t.on[s]];
    const e = t.on[s] * 4; t.agStl[s] = t.ev[e]; st += r[b + A.STL];
    t.agOrb[s] = t.ev[e + 1] * (big ? 1.25 : 1); t.agDrb[s] = t.ev[e + 2] * (big ? 1.15 : 1); o += r[b + A.ORB] * (big ? 1.5 : 0.8); d += r[b + A.DRB] * (big ? 1.4 : 0.87);
    t.agAst[s] = t.ev[e + 3];
    h += r[b + A.HND] * (s === 0 ? 0.4 : s === 1 ? 0.25 : s === 2 ? 0.17 : 0.09); pa += r[b + A.PAS] * (s === 0 ? 0.4 : 0.15); pe += r[b + A.PRD] * (s < 3 ? 0.27 : s === 3 ? 0.12 : 0.07); sp += r[b + A.THR]; iq += r[b + A.IQ];
    const rp = r[b + A.BLK] * 0.55 + r[b + A.PSD] * 0.45; if (rp > rim) rim = rp; if (r[b + A.BLK] > bk) { bk = r[b + A.BLK]; by = s; }
  }
  t.handle = h; t.pass = pa; t.steal = st / 5; t.perim = pe; t.space = sp / 5; t.orb = o / 5.4; t.drb = d / 5.41; t.iq = iq / 5; t.rim = rim; t.blk = bk; t.blkBy = by;
}

export interface HeadlessResult { hs: number; as: number; ot: number }
/** Box score of the last game: [team * 15 + player] * STAT_N. Copy it before the next call. */
export const BOX = new Int32Array(2 * 15 * STAT_N);
const B = BOX; const SIDE = 15 * STAT_N;

let S = 1;
/** xorshift32, inlined by V8. */
function rnd(): number { S ^= S << 13; S ^= S >>> 17; S ^= S << 5; return (S >>> 0) * 2.3283064365386963e-10; }

function pickSpot(w: Float64Array, t: SimTeam, tired: number): number {
  const a = w[0] * (tired ? 0.55 + 0.45 * t.stamina[t.on[0]] : 1), b = w[1] * (tired ? 0.55 + 0.45 * t.stamina[t.on[1]] : 1), c = w[2] * (tired ? 0.55 + 0.45 * t.stamina[t.on[2]] : 1), d = w[3] * (tired ? 0.55 + 0.45 * t.stamina[t.on[3]] : 1), e = w[4] * (tired ? 0.55 + 0.45 * t.stamina[t.on[4]] : 1);
  let x = rnd() * (a + b + c + d + e); if ((x -= a) < 0) return 0; if ((x -= b) < 0) return 1; if ((x -= c) < 0) return 2; return (x -= d) < 0 ? 3 : 4;
}
/** Pull a spot's weight down for one draw, for example the shooter cannot assist himself. */
function pickOther(w: Float64Array, skip: number): number {
  let s = 0; for (let i = 0; i < 5; i++) if (i !== skip) s += w[i]; let x = rnd() * s;
  for (let i = 0; i < 5; i++) if (i !== skip) { x -= w[i]; if (x < 0) return i; } return skip === 4 ? 3 : 4;
}

/** Mid-game state, so a live 3D game can be finished headlessly from where it stands. */
export interface ResumeState { half: number; clock: number; score: [number, number]; fouls: [number, number]; offense: 0 | 1; /** Stop at halftime. */ toHalf?: boolean }

/**
 * Plays one game. `home` gets a small shooting and whistle edge unless `neutral`.
 * Teams must be compiled; stamina, fouls and minutes are reset unless `resume` is given.
 */
export function playGame(home: SimTeam, away: SimTeam, seed: number, neutral = false, resume?: ResumeState): HeadlessResult {
  S = seed | 0 || 7; rnd(); rnd();
  const T = [home, away]; const score = resume ? [resume.score[0], resume.score[1]] : [0, 0]; const tf = resume ? [resume.fouls[0], resume.fouls[1]] : [0, 0];
  if (!resume) { resetTeam(home); resetTeam(away); B.fill(0); } else { refreshLineup(home); refreshLineup(away); }
  let o: number = resume ? resume.offense : rnd() < 0.5 + (home.ovr[home.on[4]] - away.ovr[away.on[4]]) * 0.01 ? 0 : 1; const first = o; let ot = 0; let half = resume ? resume.half : 1; let clock: number = resume ? resume.clock : RULES.halfSec;
  const pace = 1 - ((home.tac.tempo + away.tac.tempo) / 2 - 50) * 0.0042;
  const hca = neutral ? 0 : 0.0062;
  let elapsed = resume ? (half > 2 ? 2400 + (half - 3) * 300 + (300 - clock) : (half - 1) * 1200 + (1200 - clock)) : 0; let lastSync = elapsed; let tv = elapsed;

  for (;;) {
    let fast = 0;
    while (clock > 0) {
      const off = T[o], def = T[1 - o]; const ob = o * SIDE, db = (1 - o) * SIDE; const lead = score[o] - score[1 - o];
      const late = half >= 2 && clock < 120; let dead = false; let orbs = 0; const press = def.tac.press === 3 || (def.tac.press === 2 && rnd() < 0.4) || (def.tac.press === 1 && half >= 2 && clock < 240 && lead > 0) || def.tac.def === 'PRESS_1211' && rnd() < 0.5 ? 1 : 0;
      // Trailing teams foul in the final minute.
      if (half >= 2 && clock < 45 && lead > 0 && lead < 10 && clock > 2) {
        const t = Math.min(clock, 3 + rnd() * 5); clock -= t; elapsed += t; const s = pickSpot(off.agAst, off, 0); const f = pickOther(def.agStl, 4); const p = def.on[f];
        def.pf[p]++; B[db + p * STAT_N + 16]++; tf[1 - o]++; if (def.pf[p] >= 5) def.out[p] = 1;
        const bs = bonusState(tf[1 - o]);
        if (bs) { const last = shootFT(off, o, s, bs === 1 ? -2 : 2, score, hca); dead = true; if (last || rnd() > 0.1) o = 1 - o; subs(); fast = 0; continue; }
        subs(); continue;
      }
      let t: number;
      if (fast) t = 3 + rnd() * 4.5; else { t = (9.1 + rnd() * rnd() * 7 + rnd() * 12.4) * pace * (off === home ? 1 - (off.tac.tempo - def.tac.tempo) * 0.0012 : 1 - (off.tac.tempo - def.tac.tempo) * 0.0012); if (t > 30) t = 30; }
      if (late && lead > 0 && !fast) t = Math.min(29, t + 6); else if (late && lead < -3) t *= 0.55;
      if (t > clock) t = clock; clock -= t; elapsed += t;

      for (;;) { // one trip, extended by offensive rebounds
        // Turnovers
        let tov = 0.162 + (def.steal - off.handle) * 0.0028 + (def.perim - off.pass) * 0.0013 + press * 0.026 + (def.tac.pressure - 50) * 0.0007 + (off.tac.tempo - 50) * 0.0004 + (50 - off.edge.discipline) * 0.0003;
        if (fast) tov *= 0.75; if (orbs) tov *= 0.45; if (tov < 0.05) tov = 0.05;
        if (rnd() < tov) {
          const s = pickSpot(off.agUse, off, 0); const p = off.on[rnd() < 0.35 ? 0 : s]; B[ob + p * STAT_N + 15]++;
          if (rnd() < 0.53) { const q = def.on[pickOther(def.agStl, -1)]; B[db + q * STAT_N + 13]++; fast = rnd() < 0.45 + (def.tac.fastBreak - 50) * 0.005 ? 1 : 0; }
          else { dead = true; fast = 0; }
          o = 1 - o; break;
        }
        // Off-ball and reach-in fouls
        if (rnd() < (0.14 + (def.tac.pressure - 50) * 0.0008 + press * 0.02) * (1 + (50 - def.edge.discipline) * 0.004) * (orbs ? 0.5 : 1)) {
          const f = pickOther(def.agStl, -1); const p = def.on[f]; def.pf[p]++; B[db + p * STAT_N + 16]++; tf[1 - o]++; if (def.pf[p] >= RULES.foulLimit) def.out[p] = 1; dead = true;
          const bs = bonusState(tf[1 - o]);
          if (bs) { const s = pickSpot(off.agUse, off, 0); const good = shootFT(off, o, s, bs === 1 ? -2 : 2, score, hca); if (!good && rnd() < 0.13) { orbs++; rebound(off, ob, true); if (orbs < 5) continue; } else if (!good) rebound(def, db, false); fast = 0; o = 1 - o; break; }
          const x = Math.min(clock, 4 + rnd() * 8); clock -= x; elapsed += x; if (clock <= 0) break;
          subs(); dead = false;
        }
        // Shot selection
        const s = pickSpot(off.agUse, off, 1); const p = off.on[s]; const pb = p * ATTR_N; const d = def.on[s]; const dbR = d * ATTR_N; const R = off.r, Q = def.r;
        const x = rnd(); const m = p * 3; const st = B[ob + p * STAT_N + 5]; B[ob + p * STAT_N + 5] = st + 1;
        const fat = fatigueOf(off.stamina[p]); const dfat = fatigueOf(def.stamina[d]);
        let zone: number, rating: number, dist: number, contest: number, dr: number; const move = rnd() * 0.7; const zoneD = def.tac.def === 'ZONE_23' ? 1 : def.tac.def === 'ZONE_32' ? 2 : 0;
        const shift = (zoneD === 1 ? 0.05 : zoneD === 2 ? -0.05 : 0) + (lead < -8 && late ? 0.25 : 0);
        const quality = (off.pass - 68) * 0.007 + (off.iq - 66) * 0.004 + (off.edge.offense - def.edge.defense) * 0.0022 + dfat * 0.35 - (def.tac.pressure - 50) * 0.003 + press * 0.1;
        if (fast) { zone = x < 0.72 ? 0 : 3; }
        else zone = x + shift < off.mix[m] ? 0 : x + shift < off.mix[m + 1] ? 1 : x + shift * 0.6 < off.mix[m + 2] ? 2 : 3;
        if (zone === 0) { rating = Math.max(R[pb], R[pb] * 0.6 + R[pb + A.DNK] * 0.4); dist = 0.5 + rnd() * 1.3; dr = def.rim * 0.5 + Q[dbR + A.PSD] * 0.25 + Q[dbR + A.PRD] * 0.25; contest = 0.4 + rnd() * 1.25 + quality + (R[pb + A.HND] - Q[dbR + A.PRD]) * 0.005 + (off.space - 66) * 0.006 + (fast ? 0.8 : 0) - (zoneD === 1 ? 0.1 : 0); }
        else if (zone === 1) { rating = R[pb + A.PSO]; dist = 1 + rnd() * 2; dr = Q[dbR + A.PSD]; contest = 0.45 + rnd() * 1.0 + quality * 0.6 - (zoneD ? 0.12 : 0); }
        else if (zone === 2) { rating = R[pb + A.MID]; dist = 2.6 + rnd() * 3.7; dr = Q[dbR + A.PRD]; contest = 0.55 + rnd() * 1.15 + quality * 0.7 + (R[pb + A.HND] - dr) * 0.004; }
        else { rating = R[pb + A.THR]; dist = 6.8 + rnd() * rnd() * 1.9; dr = Q[dbR + A.PRD]; contest = 0.75 + rnd() * 1.5 + quality + (off.space - 66) * 0.006 + (zoneD === 1 ? 0.18 : zoneD === 2 ? -0.15 : 0) + (R[pb + A.HND] - dr) * 0.003; }
        if (clock <= 0 && t < 5) contest -= 0.3; if (contest < 0.1) contest = 0.1;
        let make = shotProbability(rating, dist, contest, dr, move, fat) + (o === 0 ? hca : -hca * 0.55);
        const near = dist < 2.4 ? 1 - dist / 2.4 : 0; const three = zone === 3 ? 1 : 0;
        // Blocks
        const bp = zone === 3 ? 0.008 : (zone < 2 ? 0.125 : 0.05) + (def.blk - 72) * (zone < 2 ? 0.0032 : 0.001); const blocked = contest < 1.5 && rnd() < bp;
        if (!blocked && rnd() < shootingFoulChance(near + (zone === 1 ? 0.3 : 0), contest, Q[dbR + A.DIS] * 0.8 + def.edge.discipline * 0.27, def.tac.pressure) * (o === 0 ? 1 + hca * 2 : 1 - hca)) {
          const fp = zone < 2 && rnd() < 0.4 ? def.on[4] : d; def.pf[fp]++; B[db + fp * STAT_N + 16]++; tf[1 - o]++; if (def.pf[fp] >= RULES.foulLimit) def.out[fp] = 1; dead = true;
          const and1 = rnd() < make * 0.42; let good: boolean;
          if (and1) { bucket(off, ob, p, s, three, off.pass); score[o] += 2 + three; good = shootFT(off, o, s, 1, score, hca); }
          else { B[ob + p * STAT_N + 5]--; good = shootFT(off, o, s, 2 + three, score, hca); }
          if (!good) { if (rnd() < 0.13) { orbs++; rebound(off, ob, true); if (orbs < 5) { const q = Math.min(clock, 4 + rnd() * 9); clock -= q; elapsed += q; if (clock > 0) { subs(); dead = false; continue; } } } else rebound(def, db, false); }
          fast = 0; o = 1 - o; break;
        }
        if (three) B[ob + p * STAT_N + 7]++;
        if (blocked) { make = 0; B[db + def.on[rnd() < 0.55 ? def.blkBy : s] * STAT_N + 14]++; }
        if (rnd() < make) {
          bucket(off, ob, p, s, three, off.pass, zone); score[o] += 2 + three; fast = 0; o = 1 - o; if (late || rnd() < 0.12) dead = true; break;
        }
        // Rebound
        const op = 0.283 + (off.orb - def.drb + 12) * 0.0042 + (off.tac.crash - 50) * 0.0011 + (zoneD ? 0.018 : 0) - (three ? 0.015 : 0);
        if (clock > 0 && orbs < 6 && rnd() < op) {
          orbs++; rebound(off, ob, true); const q = Math.min(clock, 2.5 + rnd() * 10); clock -= q; elapsed += q; fast = 0; if (clock > 0) continue; o = 1 - o; break;
        }
        rebound(def, db, false); fast = rnd() < 0.17 + (def.tac.fastBreak - 50) * 0.004 + (off.tac.crash - 50) * 0.0015 ? 1 : 0; o = 1 - o; break;
      }
      sync();
      if (elapsed - tv > 235) { dead = true; tv = elapsed; for (let k = 0; k < 2; k++) for (let i = 0; i < T[k].n; i++) T[k].stamina[i] = Math.min(1, T[k].stamina[i] + 0.09); }
      if (dead || T[0].stamina[T[0].on[0]] < 0.4) subs();
    }
    if (half === 1 && resume?.toHalf) break;
    if (half === 1) { half = 2; clock = RULES.halfSec; tf[0] = tf[1] = 0; o = 1 - first; for (let k = 0; k < 2; k++) for (let i = 0; i < T[k].n; i++) T[k].stamina[i] = Math.min(1, T[k].stamina[i] + 0.5); subs(); }
    else if (score[0] === score[1]) { half++; ot++; clock = RULES.otSec; o = rnd() < 0.5 ? 0 : 1; }
    else break;
  }
  sync(0.001);
  for (let k = 0; k < 2; k++) for (let i = 0; i < T[k].n; i++) { const b = k * SIDE + i * STAT_N; B[b + 2] = Math.round(T[k].sec[i]); if (B[b + 2] > 0) B[b] = 1; }
  if (!resume) for (let k = 0; k < 2; k++) for (let s = 0; s < 5; s++) B[k * SIDE + T[k].baseStarters[s] * STAT_N + 1] = 1;
  return { hs: score[0], as: score[1], ot };

  /** Charge elapsed time to stamina and minutes, in batches of at least `step` seconds. */
  function sync(step = 34) {
    const dt = elapsed - lastSync; if (dt < step) return; lastSync = elapsed; const rec = dt * benchRecovery;
    for (let k = 0; k < 2; k++) { const t = T[k]; for (let i = 0; i < t.n; i++) { if (t.isOn[i]) { t.sec[i] += dt; const v = t.stamina[i] - t.drain[i] * dt; t.stamina[i] = v < 0.15 ? 0.15 : v; } else { const v = t.stamina[i] + rec; t.stamina[i] = v > 1 ? 1 : v; } } }
  }
  function subs() {
    sync(0.001);
    const left = half === 1 ? clock + 1200 : clock; const m = score[0] - score[1];
    if (planSubs(home, elapsed, left, m, half === 1)) refreshLineup(home);
    if (planSubs(away, elapsed, left, -m, half === 1)) refreshLineup(away);
  }
}

function bucket(off: SimTeam, ob: number, p: number, s: number, three: number, pass: number, zone = 0) {
  const b = ob + p * STAT_N; B[b + 4]++; B[b + 3] += 2 + three; if (three) { B[b + 6]++; }
  if (rnd() < (three ? 0.8 : zone === 2 ? 0.34 : 0.45) + (pass - 68) * 0.006) B[ob + off.on[pickOther(off.agAst, s)] * STAT_N + 12]++;
}
function rebound(t: SimTeam, base: number, offensive: boolean) { B[base + t.on[pickOther(offensive ? t.agOrb : t.agDrb, -1)] * STAT_N + (offensive ? 10 : 11)]++; }
/** shots > 0: that many attempts. -2: one-and-one. Returns whether the last attempt went in. */
function shootFT(off: SimTeam, o: number, s: number, shots: number, score: number[], hca: number): boolean {
  const p = off.on[s]; const b = o * SIDE + p * STAT_N; const pr = freeThrowChance(off.r[p * ATTR_N + A.FTS], fatigueOf(off.stamina[p])) + (o === 0 ? hca * 0.4 : 0);
  const n = shots < 0 ? 2 : shots; let good = false;
  for (let i = 0; i < n; i++) { B[b + 9]++; good = rnd() < pr; if (good) { B[b + 8]++; B[b + 3]++; score[o]++; } else if (shots < 0) return false; }
  return good;
}

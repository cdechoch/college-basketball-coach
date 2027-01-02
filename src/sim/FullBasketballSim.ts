/**
 * Live 5-on-5 game. Tactics steer Rapier capsules; ShotMath decides makes at release and
 * launches a real ball that has to go through (or off) a 16-sphere rim. No DOM and no
 * Three.js in here, so the same class runs in tests and at 10x speed.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { Kin } from '../data/generator';
import { STAT, STAT_N, type DefSet, type OffSet } from '../data/types';
import { buildCourtPhysics } from './CourtBuilder';
import { ARC_R, FT_DIST, HALF_L, HALF_W, HOOP_Z } from './CourtGeometry';
import { RULES, benchRecovery, bonusState, effortLoad, fatigueOf, fatigueSpeed, freeThrowChance, planSubs, shootingFoulChance, swap } from './GameRules';
import { BOX, playGame, refreshLineup, resetTeam, type SimTeam } from './HeadlessGame';
import { A, ATTR_N } from './ratings';
import { DUNKS, RIM_SHOTS, TIMING, airTime, ballPath, leftHanded, pickMove, pickShot, type MoveKind, type ShotKind } from './Moves';
import { BALL_RADIUS, RIM_HEIGHT, RIM_RADIUS, shotProbability, solveLaunch, solveShotTrajectory } from './ShotMath';

export type BallState = 'TIPOFF' | 'INBOUND' | 'DRIBBLING' | 'PASSING' | 'SHOT_IN_FLIGHT' | 'LOOSE_REBOUND' | 'FREE_THROW' | 'DEAD' | 'FINAL';
export type Pose = 'run' | 'shoot' | 'layup' | 'dunk' | 'pass' | 'contest' | 'rebound' | 'ftready';
const last = (n: string) => { const x = n.replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/, '').split(' '); return x.slice(1).join(' ') || x[0]; };
export type SimEvent = 'sub' | 'shotclock' | 'timeout' | 'dribble' | 'swish' | 'clank' | 'board' | 'squeak' | 'whistle' | 'buzzer' | 'cheer' | 'groan';
export type Side = 0 | 1;
/** What just happened, in enough detail for a broadcast to call it. */
export type PlayType = 'TIP' | 'MADE' | 'MISSED' | 'BLOCK' | 'STEAL' | 'TURNOVER' | 'FOUL' | 'FREE_THROW' | 'OFF_REBOUND' | 'SHOT_CLOCK' | 'TIMEOUT' | 'SUB' | 'INJURY' | 'HALF' | 'SECOND_HALF' | 'OVERTIME' | 'FINAL';
export interface SimPlay { id: number; type: PlayType; side: Side; player: number; other?: number; points?: 1 | 2 | 3; shot?: 'dunk' | 'layup' | 'jumper' | 'three'; feet?: number; made?: boolean; fouls?: number; teamFouls?: number; half: number; clock: number; score: [number, number]; media?: boolean; x: number; z: number; lead?: 'tie' | 'change' | '' }
/** Someone who will get hurt once he has played this many seconds. */
export interface Risk { side: Side; idx: number; sec: number; text: string }
export interface ShotEvent { x: number; z: number; made: boolean; team: Side; player: number; three: boolean }
export interface LiveTeam { name: string; abbr: string; color: string; alt: string; rank?: number; players: { name: string; num: number; ht: number; wt?: number; home?: string; kin?: Kin; lefty?: boolean }[]; team: SimTeam }
export interface SimHudSnapshot {
  state: BallState; half: number; clock: number; shotClock: number; score: [number, number]; fouls: [number, number]; bonus: [0 | 1 | 2, 0 | 1 | 2]; timeouts: [number, number];
  offense: Side; feed: { t: string; text: string; team: Side | -1 }[]; shots: ShotEvent[]; box: Int32Array; on: [number[], number[]]; stamina: [number[], number[]]; over: boolean;
  set: [OffSet, OffSet]; def: [DefSet, DefSet]; press: [boolean, boolean];
  queued: { side: Side; out: number; inn: number }[]; auto: [boolean, boolean]; hurt: [number[], number[]]; pf: [number[], number[]];
}
export interface Slot {
  side: Side; spot: number; idx: number; body: RAPIER.RigidBody; x: number; z: number; vx: number; vz: number; tx: number; tz: number; face: number; sprint: number;
  pose: Pose; poseT: number; jump: number; jumpT: number; stun: number;
  /** Seconds in the air, seconds held on the rim, and seconds until a planned take-off. */ air: number; hang: number; wait: number;
  /** The shot he is taking, with its take-off and release measured from the gather. */ kind: ShotKind; take: number; rel: number;
  /** Dribble move or stumble under way, its clock and which way it goes. */ move: MoveKind; moveT: number; moveS: number; moveLen: number;
  /** How fast he is turning, radians a second. */ turn: number; /** Which hand the ball is in: 1 right, -1 left. */ hs: number; lefty: boolean;
  /** The last body contact: how hard (0 to 1) and from where. `lean` is steady pushing. */ hit: number; hitX: number; hitZ: number; lean: number; screen: boolean; col: RAPIER.Collider;
}

/** How a player holds the ball while nobody is shooting or passing it. */
export type Carry = 'held' | 'dribble';
const DT = 1 / 60; const SUB = DT / 4; const Y = 0.95;
/** Floor spots as [x, metres out from the rim]. Point guard to center. */
const SETS: Record<OffSet, [number, number][]> = {
  FIVE_OUT: [[0, 8.1], [6.95, 0.8], [-5.5, 4.9], [-6.95, 0.8], [5.1, 5.3]],
  FOUR_OUT: [[0.4, 8.0], [5.9, 4.3], [-5.9, 4.3], [-6.95, 0.6], [1.9, 1.5]],
  HORNS: [[0, 8.6], [6.95, 0.7], [-6.95, 0.7], [-2.4, 4.9], [2.4, 4.9]],
  POST_UP: [[-2.6, 7.5], [5.7, 4.7], [-6.3, 3.6], [3.2, 5.0], [-2.1, 1.5]],
};
const Z23: [number, number][] = [[-1.9, 6.2], [1.9, 6.2], [-4.4, 2.3], [4.4, 2.3], [0, 1.5]]; const Z32: [number, number][] = [[0, 6.9], [-4.3, 5.4], [4.3, 5.4], [-2.2, 1.9], [2.2, 1.9]];
const clampN = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
let ready: Promise<void> | null = null;
/** Loads the physics module once. Safe to call from several places. */
export const initPhysics = () => (ready ??= RAPIER.init());

export class FullBasketballSim {
  readonly world: RAPIER.World; readonly ball: RAPIER.RigidBody; readonly slots: Slot[] = []; readonly teams: [LiveTeam, LiveTeam];
  private readonly ballCol: RAPIER.Collider; readonly box = new Int32Array(2 * 15 * STAT_N); readonly events: SimEvent[] = []; readonly plays: SimPlay[] = []; private playId = 0; private prevLead = 0;
  /** Substitutions you asked for, made at the next dead ball. */
  queued: { side: Side; out: number; inn: number }[] = []; autoSubs: [boolean, boolean] = [true, true]; readonly hurt: [Set<number>, Set<number>] = [new Set(), new Set()];
  state: BallState = 'TIPOFF'; half = 1; clock: number; shotClock: number = RULES.shotClock; score: [number, number] = [0, 0]; fouls: [number, number] = [0, 0]; timeouts: [number, number] = [4, 4];
  offense: Side = 0; hand: Slot | null = null; over = false; shots: ShotEvent[] = []; feed: SimHudSnapshot['feed'] = []; pressing: [boolean, boolean] = [false, false];
  ballPos = { x: 0, y: 1, z: 0 }; dribble = 0; private low = false;
  private t = 0; private stateT = 0; private think = 0; private setT = 0; private flip = 1; private front = false; private driving = 0; private lastPasser: Slot | null = null; private passTo: Slot | null = null; private passT = 0; private first: Side = 0; private arrow: Side = 0;
  private shot: { by: Slot; three: boolean; hoop: { x: number; y: number; z: number }; prevY: number; touched: boolean; foul: number; done: boolean; lob: number; rolled: boolean; dunk: boolean; x: number; z: number } | null = null;
  private ft: { by: Slot; left: number; oneAnd: boolean; wait: number; flying: boolean; good: boolean; made: boolean } | null = null;
  private dead: { until: number; then: () => void } | null = null; private inb: { x: number; z: number; by: Slot } | null = null;
  private staT = 0; private ballBig = false; private looseT = 0; private readonly rnd: () => number; private curSet: OffSet = 'FIVE_OUT'; private cutter: { s: Slot; until: number } | null = null; private lastOff: Side = 0; private tv = 0;

  constructor(home: LiveTeam, away: LiveTeam, readonly opts: { seed: number; neutral: boolean; halfSec?: number; risks?: Risk[]; you?: Side | -1 }) {
    this.teams = [home, away]; let s = opts.seed >>> 0 || 1; this.rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    this.clock = opts.halfSec ?? RULES.halfSec; this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); this.world.timestep = DT; buildCourtPhysics(RAPIER, this.world);
    this.ball = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1.5, 0).setCcdEnabled(true).setAngularDamping(0.4));
    this.ballCol = this.world.createCollider(RAPIER.ColliderDesc.ball(BALL_RADIUS).setRestitution(0.74).setFriction(0.5).setDensity(80).setCollisionGroups(0x00020001), this.ball);
    for (const side of [0, 1] as Side[]) { resetTeam(this.teams[side].team); for (let k = 0; k < 5; k++) { const x = (k - 2) * 2.1, z = side ? 2.4 : -2.4; const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, Y, z).lockRotations().enabledTranslations(true, false, true).setLinearDamping(0)); const col = this.world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.3).setFriction(0).setRestitution(0).setDensity(120).setCollisionGroups(0x00040007), body); const idx = this.teams[side].team.on[k]; this.slots.push({ side, spot: k, idx, body, x, z, vx: 0, vz: 0, tx: x, tz: z, face: side ? Math.PI : 0, sprint: 0, pose: 'run', poseT: 9, jump: 0, jumpT: -1, stun: 0, air: 0.6, hang: 0, wait: 0, kind: 'jumper', take: 0, rel: 0, move: '', moveT: 0, moveS: 1, moveLen: 0.4, turn: 0, hs: 1, lefty: false, hit: 0, hitX: 0, hitZ: 0, lean: 0, screen: false, col }); this.stat({ side, idx } as Slot, STAT.GS); } }
    this.weigh(); this.say(-1, `${home.name} and ${away.name} are set for the tip`); this.setupTip();
  }

  // ------------------------------------------------------------- helpers
  private sim(side: Side) { return this.teams[side].team; }
  private r(s: Slot, a: number) { return this.sim(s.side).r[s.idx * ATTR_N + a]; }
  private stat(s: Slot, k: number, v = 1) { this.box[(s.side * 15 + s.idx) * STAT_N + k] += v; }
  private name(s: Slot) { const n = this.teams[s.side].players[s.idx].name.split(' '); return n.slice(1).join(' ') || n[0]; }
  /** Attack direction: teams switch baskets at halftime. */
  dir(side: Side): number { return (side === 0 ? -1 : 1) * (this.half >= 2 ? -1 : 1); }
  hoop(side: Side) { return { x: 0, y: RIM_HEIGHT, z: this.dir(side) * HOOP_Z }; }
  private at(side: Side, x: number, out: number) { return { x, z: this.dir(side) * (HOOP_Z - out) }; }
  private toHoop(s: Slot, side = s.side) { return Math.hypot(s.x, s.z - this.dir(side) * HOOP_Z); }
  private five(side: Side) { return side ? this.slots.slice(5) : this.slots.slice(0, 5); }
  private clockText() { const c = Math.max(0, Math.ceil(this.clock)); return `${this.half > 2 ? `OT${this.half > 3 ? this.half - 2 : ''}` : this.half === 1 ? '1st' : '2nd'} ${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`; }
  private say(team: Side | -1, text: string) { this.feed.unshift({ t: this.clockText(), text, team }); if (this.feed.length > 60) this.feed.length = 60; }
  /** A loose ball caroms off bodies; a shot, pass or dribble does not. */
  private go(s: BallState) { this.state = s; this.stateT = 0; this.weigh(); if (s === 'FREE_THROW' || s === 'INBOUND' || s === 'TIPOFF' || s === 'FINAL') this.wind = null; this.ballCol.setCollisionGroups(s === 'LOOSE_REBOUND' ? 0x00020005 : 0x00020001); }
  private jumpUp(s: Slot, h: number, pose: Pose, wait = 0) { if (s.jumpT >= 0 && s.pose === pose) return; s.jump = h; s.air = airTime(h); s.hang = 0; s.pose = pose; s.poseT = 0; if (wait > 0) { s.wait = wait; s.jumpT = -1; } else { s.wait = 0; s.jumpT = 0; } }
  /** Chooses looks and styles only. Results never read from it, so the numbers stay as calibrated. */
  private vs = 1; private vr() { this.vs = (this.vs + 0x6d2b79f5) >>> 0; let t = Math.imul(this.vs ^ (this.vs >>> 15), this.vs | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  private worn: number[] = [];
  /** Gives each body its own weight and dominant hand. Runs again after substitutions. */
  private weigh() { this.slots.forEach((s, i) => { const key = s.idx + 1; if (this.worn[i] === key) return; this.worn[i] = key; const p = this.teams[s.side].players[s.idx]; const wt = p?.wt ?? ((p?.ht ?? 78) - 40) * 5.6; s.col.setDensity(120 * (wt / 208)); s.lefty = p?.lefty ?? leftHanded(p?.name ?? ''); s.hs = s.lefty ? -1 : 1; }); }
  private scale(s: Slot) { return (this.teams[s.side].players[s.idx]?.ht ?? 78) / 78; }
  /** Moves the ball in a player's hands. A new holder gathers it in over a moment instead of having it jump to him. */
  private grab: { s: Slot | null; x: number; y: number; z: number; t: number; len: number } = { s: null, x: 0, y: 0, z: 0, t: 0, len: 0.2 };
  private carry(s: Slot, x: number, y: number, z: number) { const g = this.grab; if (g.s !== s) { g.s = s; g.x = this.ballPos.x - x; g.y = this.ballPos.y - y; g.z = this.ballPos.z - z; g.t = 0; g.len = Math.min(0.5, 0.14 + Math.hypot(g.x, g.y, g.z) * 0.16); } g.t += DT; const u = Math.min(1, g.t / g.len); const k = 1 - u * u * (3 - 2 * u); this.hold(x + g.x * k, y + g.y * k, z + g.z * k); }
  /** A point in the player's own frame: metres ahead, up, and toward his strong side. */
  private around(s: Slot, fwd: number, up: number, side: number, o: { x: number; y: number; z: number }) { const sa = Math.sin(s.face), ca = Math.cos(s.face); o.x = s.x + sa * fwd - ca * side; o.y = up; o.z = s.z + ca * fwd + sa * side; return o; }
  /** Starts a dribble move, stumble or fall. */
  private act(s: Slot, k: MoveKind, side: number, len: number) { s.move = k; s.moveT = 0; s.moveS = side; s.moveLen = len; }
  private place(s: Slot, x: number, z: number) { s.x = s.tx = x; s.z = s.tz = z; s.vx = s.vz = 0; s.body.setTranslation({ x, y: Y, z }, true); s.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
  /** Seconds since he caught the ball without putting it on the floor; 0 once he is dribbling. */
  private heldT = 0; private holdFor = 0.5; private swap: { at: number; kind: MoveKind } | null = null; private sizeT = 1;
  /** The man in the middle of a shot, until the ball has left his hand. */
  get shooter() { return this.wind && !this.wind.gone ? this.wind.h : this.toss?.from ?? null; }
  loading(s: Slot) { return !!this.wind && !this.wind.gone && this.wind.h === s; }
  /** True once a dead-ball handler has actually picked the ball up. */
  carried(s: Slot) { return this.state === 'DRIBBLING' || this.grab.s === s; }
  /** Free throw shooter's routine bounce. */
  get bouncing() { const f = this.ft; return !!f && !f.flying && !this.wind && f.wait > 0.1 && f.wait < 0.82; }
  get carrying(): Carry { return this.heldT > 0 ? 'held' : 'dribble'; }
  private hold(x: number, y: number, z: number) { if (this.ballBig) { this.ball.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); this.ballBig = false; } this.ball.setTranslation({ x, y, z }, true); this.ballPos.x = x; this.ballPos.y = y; this.ballPos.z = z; }
  private free(v: { x: number; y: number; z: number }) { this.grab.s = null; if (!this.ballBig) { this.ball.setBodyType(RAPIER.RigidBodyType.Dynamic, true); this.ballBig = true; } this.ball.setTranslation(this.ballPos, true); this.ball.setLinvel(v, true); this.ball.setAngvel({ x: v.z * 1.5, y: 0, z: -v.x * 1.5 }, true); }
  private nearest(side: Side, x: number, z: number, not?: Slot) { let b: Slot | null = null, bd = 1e9; for (const s of this.five(side)) { if (s === not) continue; const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = s; } } return { s: b!, d: bd }; }
  private lead(side: Side) { return this.score[side] - this.score[1 - side]; }
  private whistle() { this.events.push('whistle'); }
  private play(type: PlayType, side: Side, player = -1, more: Partial<SimPlay> = {}) { this.plays.push({ id: ++this.playId, type, side, player, half: this.half, clock: this.clock, score: [...this.score], x: this.ballPos.x, z: this.ballPos.z, ...more }); if (this.plays.length > 40) this.plays.shift(); }
  private get k() { return RULES.halfSec / (this.opts.halfSec ?? RULES.halfSec); }
  private elapsed() { const H = this.opts.halfSec ?? RULES.halfSec; return (this.half > 2 ? 2400 : ((this.half - 1) * H + (H - this.clock)) * this.k); }
  /** Swap two of your players at the next whistle. The staff leaves your choice alone for about four minutes. */
  queueSub(side: Side, out: number, inn: number): string | null {
    const t = this.sim(side); if (this.over) return 'The game is over'; if (t.out[inn]) return this.hurt[side].has(inn) ? 'He is hurt' : 'He cannot come back in'; if (!t.isOn[out] || t.isOn[inn]) return 'Pick one player on the floor and one on the bench';
    this.queued = this.queued.filter((q) => q.side !== side || (q.out !== out && q.inn !== inn)); this.queued.push({ side, out, inn }); if (this.state === 'DEAD' || this.state === 'INBOUND' || this.state === 'TIPOFF') this.takeQueued(); return null;
  }
  cancelSub(side: Side, out: number) { this.queued = this.queued.filter((q) => q.side !== side || q.out !== out); }
  private takeQueued() {
    const done = this.queued.splice(0); for (const { side, out, inn } of done) { const t = this.sim(side); if (!t.isOn[out] || t.isOn[inn] || t.out[inn]) continue; const spot = Array.from(t.on).indexOf(out); this.change(side, spot, out, inn); const el = this.elapsed(); t.hold ??= new Float64Array(t.n); t.hold[out] = t.hold[inn] = el + 240; }
  }
  private change(side: Side, spot: number, out: number, inn: number) { const t = this.sim(side); swap(t, spot, inn); this.slots[side * 5 + spot].idx = inn; refreshLineup(t); const n = this.teams[side].players; this.say(side, `${last(n[inn].name)} in for ${last(n[out].name)}`); this.play('SUB', side, inn, { other: out }); this.events.push('sub'); }
  /** Checks whether anyone's night is about to end early. */
  private checkRisks() {
    for (const r of this.opts.risks ?? []) { if (this.hurt[r.side].has(r.idx)) continue; const t = this.sim(r.side); if (!t.isOn[r.idx] || t.sec[r.idx] * this.k < r.sec) continue; this.hurt[r.side].add(r.idx); t.out[r.idx] = 1; this.say(r.side, `${last(this.teams[r.side].players[r.idx].name)} is hurt (${r.text}) and heads to the locker room`); this.play('INJURY', r.side, r.idx); this.whistle(); }
  }

  // --------------------------------------------------------------- setup
  private setupTip() { for (const s of this.slots) { const c = s.spot === 4; const a = (s.spot / 4) * Math.PI * 1.2 + (s.side ? 0.5 : Math.PI + 0.5); this.place(s, c ? 0 : Math.cos(a) * 2.6, c ? (s.side ? 0.55 : -0.55) : Math.sin(a) * 2.6); } this.hold(0, 1.4, 0); this.go('TIPOFF'); }
  private tip() { const [a, b] = [this.slots[4], this.slots[9]]; const w: Side = this.rnd() < 0.5 + (this.teams[0].players[a.idx].ht - this.teams[1].players[b.idx].ht) * 0.03 ? 0 : 1; this.first = this.offense = w; this.arrow = (1 - w) as Side; const g = this.slots[w * 5]; this.say(w, `${this.teams[w].name} controls the tip`); this.play('TIP', w, g.idx); this.ballPos.y = 2.9; this.startPass(null, g, 1.1); this.newPossession(w); }
  private newPossession(side: Side) { this.offense = side; this.shotClock = RULES.shotClock; this.setT = 0; this.front = false; this.driving = 0; this.cutter = null; this.lastPasser = null; this.flip = this.rnd() < 0.5 ? 1 : -1; const t = this.sim(side).tac; const x = this.rnd(); this.curSet = this.called[side] ?? (x < 0.5 ? t.off : x < 0.72 ? t.off2 : t.plays[Math.floor(this.rnd() * 4)]); this.called[side] = null; const d = (1 - side) as Side; const dt = this.sim(d).tac; this.pressing[side] = false; this.pressing[d] = dt.press === 3 || (dt.press === 2 && this.lastOff === d && this.rnd() < 0.5) || (dt.press === 1 && this.half >= 2 && this.clock < 240 && this.lead(d) < 0) || (dt.def === 'PRESS_1211' && this.rnd() < 0.5); this.lastOff = side; }

  /** Advances the game by one 60th of a second. */
  step() {
    if (this.over) return; this.t += DT; this.stateT += DT; const live = this.state === 'DRIBBLING' || this.state === 'PASSING' || this.state === 'SHOT_IN_FLIGHT' || this.state === 'LOOSE_REBOUND' || (this.state === 'INBOUND' && !(this.half >= 2 && this.clock < 60) && !this.dead);
    if (live && this.clock > 0) { this.clock -= DT; if (this.state === 'DRIBBLING' || this.state === 'PASSING') this.shotClock -= DT; this.staT += DT; if (this.staT >= 0.5) { this.tire(this.staT); this.staT = 0; if (this.opts.risks?.length) this.checkRisks(); } if (this.clock <= 0) { this.clock = 0; this.events.push('buzzer'); if (this.state !== 'SHOT_IN_FLIGHT') { this.endHalf(); return; } } }
    switch (this.state) { case 'TIPOFF': if (this.stateT > 1.05) { const u = (this.stateT - 1.05) / 0.55; this.hold(0, 1.4 + 1.5 * (2 * u - u * u), 0); if (this.stateT > 1.34 && this.slots[4].jumpT < 0) for (const q of [this.slots[4], this.slots[9]]) this.jumpUp(q, 0.55, 'rebound'); } if (this.stateT > 1.6) this.tip(); break; case 'INBOUND': this.tickInbound(); break; case 'DRIBBLING': this.tickDribble(); break; case 'PASSING': this.tickPass(); break; case 'FREE_THROW': this.tickFT(); break; case 'DEAD': if (this.dead && this.stateT >= this.dead.until) { const f = this.dead.then; this.dead = null; f(); } break; }
    if (this.over) return; this.targets(); this.steer(); this.world.step();
    for (const s of this.slots) {
      const p = s.body.translation(), v = s.body.linvel(); const ex = v.x - s.vx, ez = v.z - s.vz; s.x = p.x; s.z = p.z; s.vx = v.x; s.vz = v.z; s.poseT += DT; if (s.stun > 0) s.stun -= DT; if (s.move) { s.moveT += DT; if (s.moveT > s.moveLen) s.move = ''; }
      // steer() left the speed he asked for in vx and vz, so the difference is what the other body did to him.
      const e = Math.hypot(ex, ez); s.hit *= 0.93; s.lean += (Math.min(1, e * 0.9) - s.lean) * 0.12; if (e > 0.55 && e * 0.24 > s.hit) { s.hit = Math.min(1, e * 0.24); s.hitX = ex / e; s.hitZ = ez / e; }
      if (s.wait > 0) { s.wait -= DT; if (s.wait <= 0) { s.wait = 0; s.jumpT = 0; } } else if (s.jumpT >= 0) { s.jumpT += DT; if (s.jumpT > s.air + s.hang) { s.jumpT = -1; if (s.pose !== 'run' && s.pose !== 'ftready') s.pose = 'run'; } } else if (s.pose !== 'run' && s.pose !== 'ftready' && s.poseT > Math.max(0.55, s.pose === 'shoot' ? s.rel + 0.5 : 0)) s.pose = 'run';
    }
    if (this.wind) this.tickWind();
    if (this.ballBig) { const b = this.ball.translation(); this.ballPos.x = b.x; this.ballPos.y = b.y; this.ballPos.z = b.z; if (this.state === 'SHOT_IN_FLIGHT' || (this.state === 'FREE_THROW' && this.ft?.flying)) this.tickShot(); else if (this.state === 'LOOSE_REBOUND') this.tickLoose(); }
  }
  private tire(dt: number) { for (const side of [0, 1] as Side[]) { const t = this.sim(side); const load = effortLoad(t.tac.tempo, t.tac.pressure, this.pressing[side]) / effortLoad(t.tac.tempo, t.tac.pressure, t.tac.press === 3); const k = (RULES.halfSec / (this.opts.halfSec ?? RULES.halfSec)); for (let i = 0; i < t.n; i++) { if (t.isOn[i]) { t.sec[i] += dt; t.stamina[i] = Math.max(0.15, t.stamina[i] - t.drain[i] * dt * load * k); } else t.stamina[i] = Math.min(1, t.stamina[i] + benchRecovery * dt * k); } } }

  // ------------------------------------------------------------ dead balls
  private pause(sec: number, then: () => void) { this.go('DEAD'); this.dead = { until: sec, then }; }
  private subs() {
    const H = this.opts.halfSec ?? RULES.halfSec; const k = RULES.halfSec / H; const el = this.half > 2 ? 2400 : ((this.half - 1) * H + (H - this.clock)) * k; const left = (this.half === 1 ? this.clock + H : this.clock) * k;
    this.takeQueued(); for (const side of [0, 1] as Side[]) { const t = this.sim(side); if (k !== 1) for (let i = 0; i < t.n; i++) t.sec[i] *= k; let first = -1, off = -1; const n = planSubs(t, el, left, this.lead(side), this.half === 1, (spot, out, inn) => { const s = this.slots[side * 5 + spot]; s.idx = inn; first = inn; off = out; }, !this.autoSubs[side]); if (n) this.play('SUB', side, first, { other: off }); if (k !== 1) for (let i = 0; i < t.n; i++) t.sec[i] /= k; this.seat(side); if (n) { refreshLineup(t); if (n < 3) this.say(side, `${this.teams[side].abbr} goes to the bench`); } }
  }
  /** Puts the five on the floor in their natural spots after a change, so a guard never ends up at center next to one. */
  private seat(side: Side) { const t = this.sim(side); const want = Array.from(t.on, (idx, spot) => ({ idx, spot })).sort((a, b) => t.pos[a.idx] - t.pos[b.idx] || this.teams[side].players[a.idx].ht - this.teams[side].players[b.idx].ht || a.spot - b.spot).map((x) => x.idx); if (want.every((x, i) => x === t.on[i])) return; want.forEach((idx, i) => { t.on[i] = idx; this.slots[side * 5 + i].idx = idx; }); refreshLineup(t); }
  private mark = 0; private run: [number, number] = [0, 0]; private rested: [number, number] = [99, 99];
  /** Media timeouts come at the first whistle under 16, 12, 8 and 4 minutes. */
  private media(side: Side): boolean { if (this.half > 2 || this.over) return false; const m = (this.clock / (this.opts.halfSec ?? RULES.halfSec)) * 20; const due = m <= 0.4 ? 0 : m < 4 ? 4 : m < 8 ? 3 : m < 12 ? 2 : m < 16 ? 1 : 0; const key = (this.half - 1) * 5 + due; if (!due || key <= this.mark) return false; this.mark = key; this.huddle(side, true); return true; }
  private huddle(side: Side, media: boolean) { for (const k of [0, 1] as Side[]) { const t = this.sim(k); for (let i = 0; i < t.n; i++) t.stamina[i] = Math.min(1, t.stamina[i] + 0.12); } this.run = [0, 0]; this.events.push('timeout'); this.play('TIMEOUT', side, -1, media ? { media: true } : {}); this.say(media ? -1 : side, media ? 'Media timeout' : `Timeout, ${this.teams[side].name}`); }
  /** The other bench stops a run on its own. */
  private benchTimeout(side: Side): boolean { if (this.opts.you === side || this.over || this.timeouts[side] <= 1 || this.run[1 - side] < 9 || this.clock < 20 || Math.abs(this.rested[side] - this.clock) < 90) return false; this.rested[side] = this.clock; this.timeouts[side]--; this.whistle(); this.huddle(side, false); return true; }
  private sideOut(side: Side, x: number, z: number, wait = 1.4) { if (this.media(side)) wait = this.breakSec; this.newKeepClock(side); this.subs(); this.pause(wait, () => this.inbound(side, clampN(x, -HALF_W + 0.4, HALF_W - 0.4) < 0 ? -HALF_W - 0.25 : HALF_W + 0.25, clampN(z, -HALF_L + 2.5, HALF_L - 2.5))); }
  private newKeepClock(side: Side) { if (side !== this.offense) this.newPossession(side); else { this.shotClock = Math.max(this.shotClock, RULES.orbClock); this.setT = 0; this.driving = 0; } this.hand = null; }
  private inbound(side: Side, x: number, z: number) { this.offense = side; const five = this.five(side); let by = five[3]; if (Math.abs(z) > HALF_L) by = five.slice(3).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]; else by = five[2]; this.inb = { x, z, by }; this.hand = by; this.go('INBOUND'); }
  private tickInbound() {
    const n = this.inb!; const g = this.slots[n.by.side * 5]; const d = Math.hypot(n.by.x - n.x, n.by.z - n.z);
    if (d > 0.9 && this.stateT < 3) { const gap = Math.hypot(n.by.x - this.ballPos.x, n.by.z - this.ballPos.z); if (this.grab.s !== n.by && gap > 0.9 && this.stateT < 1.1) this.hold(this.ballPos.x, Math.max(BALL_RADIUS, this.ballPos.y - 0.045), this.ballPos.z); else { const o = this.around(n.by, 0.28, 1.1, 0.06, this.spot); this.carry(n.by, o.x, o.y, o.z); } return; }
    if (d > 2) this.place(n.by, n.x, n.z); { const o = this.around(n.by, 0.28, this.stateT > 1.1 ? 1.75 : 1.2, 0.02, this.spot); this.carry(n.by, o.x, o.y, o.z); } if (this.stateT > 1.5) { const press = this.pressing[1 - n.by.side]; const to = g === n.by ? this.slots[n.by.side * 5 + 1] : g; this.startPass(n.by, to, press ? 0.35 : 0.5, true); this.inb = null; }
  }
  private endHalf() {
    this.hand = null; this.shot = null; if (this.half === 1) { this.say(-1, `Halftime: ${this.teams[0].abbr} ${this.score[0]}, ${this.teams[1].abbr} ${this.score[1]}`); this.play('HALF', 0); this.pause(this.halfBreak, () => { this.half = 2; this.clock = this.opts.halfSec ?? RULES.halfSec; this.fouls = [0, 0]; for (const side of [0, 1] as Side[]) { const t = this.sim(side); for (let i = 0; i < t.n; i++) t.stamina[i] = Math.min(1, t.stamina[i] + 0.5); } this.subs(); this.play('SECOND_HALF', 0); const s = (1 - this.first) as Side; this.newPossession(s); this.inbound(s, HALF_W + 0.25, 0); }); return; }
    if (this.score[0] === this.score[1]) { this.say(-1, 'Tied. Overtime'); this.play('OVERTIME', 0); this.pause(2.5, () => { this.half++; this.clock = RULES.otSec * ((this.opts.halfSec ?? RULES.halfSec) / RULES.halfSec); this.subs(); const s = this.arrow; this.arrow = (1 - s) as Side; this.newPossession(s); this.inbound(s, HALF_W + 0.25, 0); }); return; }
    this.finish();
  }
  private finish() { this.over = true; this.state = 'FINAL'; for (const side of [0, 1] as Side[]) { const t = this.sim(side); for (let i = 0; i < t.n; i++) { const b = (side * 15 + i) * STAT_N; this.box[b + STAT.SEC] = Math.round(t.sec[i] * (RULES.halfSec / (this.opts.halfSec ?? RULES.halfSec))); if (this.box[b + STAT.SEC] > 0) this.box[b] = 1; } } const w = this.score[0] > this.score[1] ? 0 : 1; this.play('FINAL', w); this.say(w, `Final: ${this.teams[w].name} ${Math.max(...this.score)}, ${this.teams[1 - w].name} ${Math.min(...this.score)}`); }
  /** Plays the rest of the game with the possession engine and folds the box scores together. */
  finishFast() { if (this.over) return; BOX.set(this.box); const k = RULES.halfSec / (this.opts.halfSec ?? RULES.halfSec); for (const side of [0, 1] as Side[]) { const t = this.sim(side); for (let i = 0; i < t.n; i++) t.sec[i] *= k; } const r = playGame(this.sim(0), this.sim(1), (this.opts.seed ^ Math.floor(this.clock * 97)) | 1, this.opts.neutral, { half: this.half, clock: Math.max(1, this.clock * k), score: [...this.score], fouls: [...this.fouls], offense: this.offense }); this.box.set(BOX); this.score = [r.hs, r.as]; this.half = Math.max(2, 2 + r.ot); this.clock = 0; this.over = true; this.state = 'FINAL'; const w = r.hs > r.as ? 0 : 1; this.play('FINAL', w); this.say(w, `Final: ${this.teams[w].name} ${Math.max(r.hs, r.as)}, ${this.teams[1 - w].name} ${Math.min(r.hs, r.as)}`); }
  /** Plays the rest of the first half at once, then breaks for halftime as usual. */
  halfFast(): boolean {
    if (this.over || this.half !== 1 || this.clock <= 0) return false; if (this.state === 'TIPOFF') { this.first = this.offense = this.rnd() < 0.5 ? 0 : 1; this.arrow = (1 - this.first) as Side; }
    BOX.set(this.box); const k = this.k; const scale = (f: number) => { for (const side of [0, 1] as Side[]) { const t = this.sim(side); for (let i = 0; i < t.n; i++) t.sec[i] *= f; } }; scale(k); const r = playGame(this.sim(0), this.sim(1), (this.opts.seed ^ Math.floor(this.clock * 97)) | 1, this.opts.neutral, { half: 1, clock: Math.max(1, this.clock * k), score: [...this.score], fouls: [...this.fouls], offense: this.offense, toHalf: true }); scale(1 / k);
    this.box.set(BOX); this.score = [r.hs, r.as]; this.clock = 0; this.shotClock = 0; this.mark = Math.max(this.mark, 5); this.run = [0, 0]; for (const side of [0, 1] as Side[]) this.sim(side).on.forEach((idx, i) => { this.slots[side * 5 + i].idx = idx; });
    this.shot = null; this.ft = null; this.inb = null; this.passTo = null; this.cutter = null; this.dead = null; this.hold(0, BALL_RADIUS, 0); this.events.push('buzzer'); this.endHalf(); return true;
  }
  /** Seconds of real time a timeout and halftime last. The broadcast stretches these to fit a replay. */
  breakSec = 1.6; halfBreak = 2.5;
  private called: [OffSet | null, OffSet | null] = [null, null];
  /** Runs a set now if this side has the ball, or on its next trip. */
  callSet(side: Side, set: OffSet) { if (this.offense === side && this.state === 'DRIBBLING') { this.curSet = set; this.setT = Math.min(this.setT, 0.8); this.driving = 0; } else this.called[side] = set; this.say(side, `${this.teams[side].abbr} bench calls a play`); }
  get running() { return this.curSet; }
  get ot() { return Math.max(0, this.half - 2); }
  timeout(side: Side): boolean { if (this.timeouts[side] <= 0 || this.over || this.state === 'SHOT_IN_FLIGHT' || this.state === 'LOOSE_REBOUND' || this.state === 'FREE_THROW' || this.offense !== side) return false; this.timeouts[side]--; this.whistle(); this.huddle(side, false); const z = this.ballPos.z; this.subs(); this.pause(this.breakSec, () => this.inbound(side, HALF_W + 0.25, clampN(z, -HALF_L + 3, HALF_L - 3))); return true; }

  // -------------------------------------------------------------- offense
  private look(s: Slot) {
    const d = this.toHoop(s); const three = d >= ARC_R || (Math.abs(s.x) >= 6.55 && d > 6.5); const n = this.nearest((1 - s.side) as Side, s.x, s.z); const front = n.s; const rate = d < 2.4 ? Math.max(this.r(s, A.CLS), this.r(s, A.CLS) * 0.6 + this.r(s, A.DNK) * 0.4) : three ? this.r(s, A.THR) : d < 3.4 && s.spot > 2 ? this.r(s, A.PSO) : this.r(s, A.MID);
    const dr = d < 2.4 ? this.sim((1 - s.side) as Side).rim * 0.5 + this.r(front, A.PSD) * 0.5 : this.r(front, A.PRD); const speed = Math.min(1, Math.hypot(s.vx, s.vz) / 6); const contest = Math.max(0.1, n.d - (d < 2.4 ? 0.5 : three ? 0.9 : 1.0) + (front.stun > 0 ? 0.3 : 0));
    const hca = this.opts.neutral ? 0 : s.side === 0 ? 0.0062 : -0.0034; const p = shotProbability(rate, d, contest, dr, speed * (d < 2.4 ? 0.4 : 0.8), fatigueOf(this.sim(s.side).stamina[s.idx])) + hca; return { d, three, contest, p, ev: p * (three ? 3 : 2) + (d < 2.4 ? 0.12 : three ? 0.016 : -0.02), front };
  }
  private give(s: Slot) { const live = this.state === 'DRIBBLING' && this.hand !== s; this.hand = s; this.go('DRIBBLING'); this.heldT = live ? 0 : DT; this.swap = null; this.holdFor = 0.35 + this.vr() * 0.9; this.sizeT = 0.5 + this.vr(); if (live) this.dribble = 0; this.think = 0.17 + this.rnd() * 0.36; this.driving = 0; this.passTo = null; if (this.dir(s.side) * s.z > 1) this.front = true; }
  private tickDribble() {
    const h = this.hand!; const dir = this.dir(h.side); const sp = Math.hypot(h.vx, h.vz); this.dribble += DT * (6.4 + sp * 0.9); const bounce = Math.abs(Math.cos(this.dribble)); this.handle(h, sp, bounce);
    if (!this.front && dir * h.z > 0.6) { this.front = true; this.setT = 0; } if (this.front) this.setT += DT; this.think -= DT; if (this.driving) this.driving += DT;
    if (this.shotClock <= 0) { this.whistle(); this.say(h.side, `Shot clock violation, ${this.teams[h.side].name}`); this.stat(h, STAT.TOV); this.events.push('shotclock'); this.play('SHOT_CLOCK', h.side, h.idx); this.sideOut((1 - h.side) as Side, h.x, h.z); return; }
    const d = this.toHoop(h); const D = (1 - h.side) as Side; const dt = this.sim(D).tac;
    // Late clock: trailing defense fouls on purpose.
    if (this.half >= 2 && this.clock < 40 && this.lead(D) < 0 && this.lead(D) > -10 && this.clock > 2 && this.think <= 0) { const n = this.nearest(D, h.x, h.z); if (n.d < 1.9) { this.commonFoul(n.s, h, true); return; } }
    if (this.clock < 1.3 && this.clock > 0 && d < 14) { this.shoot(h); return; }
    if (this.driving && d < (sp > 2.6 ? Math.min(2.7, 1.5 + sp * 0.2) : 1.75)) { this.shoot(h, true); return; }
    if (this.think > 0) return; this.think = this.driving ? 0.16 : 0.3 + this.rnd() * 0.35; if (!this.front) { if (this.pressing[D] && this.rnd() < 0.5) this.beatPress(h); return; }
    const me = this.look(h); const sc = Math.min(this.shotClock, this.clock); const near = this.nearest(D, h.x, h.z);
    // Strips and reach-ins
    if (near.d < 1.25) { const x = this.rnd(); const st = Math.max(0.0008, 0.003 + (this.r(near.s, A.STL) - this.r(h, A.HND)) * 0.00009 + (dt.pressure - 50) * 0.00003 + (this.driving ? 0.003 : 0)); if (x < st) { this.steal(near.s, h, 'strips'); return; } if (x < st + 0.0096 + (dt.pressure - 50) * 0.0001 + (68 - this.r(near.s, A.DIS)) * 0.00012) { this.commonFoul(near.s, h, false); return; } }
    if (this.driving) { const help = this.five(D).filter((q) => Math.hypot(q.x - h.x, q.z - h.z) < 1.5).length; if (help >= 2 || this.driving > 1.7) { const o = this.bestPass(h, 1.0); if (o && (o.v > me.ev + 0.05 || help >= 2)) { this.startPass(h, o.s, 0.55); return; } if (this.driving > 1.7) { if (me.ev > 0.78 || d < 3.2) { this.shoot(h); return; } this.driving = 0; } } return; }
    const use = clampN(this.sim(h.side).use[h.idx] / (this.sim(h.side).agUse.reduce((a, b) => a + b, 0) / 5 || 1), 0.4, 1.9); const tempo = (this.sim(h.side).tac.tempo - 50) * 0.0022; const sq = sc - 1.7; /* the gather takes about half a second, so he makes up his mind that much sooner */ const need = sc < 2.2 ? 0 : sq < 6 ? 0.8 : sq < 11 ? 0.96 : sq < 17 ? 1.1 - tempo : sq < 22 ? 1.25 - tempo : 1.4 - tempo; const mine = me.ev * (0.9 + use * 0.1) + (this.rnd() - 0.5) * 0.1; const milk = this.half >= 2 && this.clock < 75 && this.lead(h.side) > 0 && sc > 7;
    if (!milk && this.setT > 0.7 && mine > need) { this.shoot(h); return; }
    if (this.setT < 1.1 && !(this.driving === 0 && d < 8 && this.rnd() < 0.1)) return;
    const post = h.spot > 2 && d < 4.2; const lane = this.five(D).filter((q) => this.toHoop(q, h.side) < 3).length; const edge = (this.r(h, A.HND) * 0.6 + this.r(h, A.SPD) * 0.4 - this.r(near.s, A.PRD) * 0.7 - this.r(near.s, A.SPD) * 0.3) * 0.006;
    if (!milk && this.rnd() < (post ? 0.13 : h.spot > 3 ? 0.016 : 0.041 + edge * 0.35) - lane * 0.006 + (sc < 10 ? 0.07 : 0) + (sc > 24 ? -0.02 : 0)) { this.driving = 0.01; near.s.stun = this.rnd() < 0.47 + edge * 2 ? 0.34 + this.rnd() * 0.34 : 0; this.think = 0.2; this.burst(h, near.s); return; }
    const o = this.bestPass(h, 0); if (o && ((o.v > mine + 0.12 && this.rnd() < 0.5) || this.rnd() < 0.13)) this.startPass(h, o.s, 0.45);
  }
  private readonly spot = { x: 0, y: 0, z: 0 };
  /** Keeps the ball in his hands or on the floor: catches, live dribbles, crossovers and size-ups. */
  private handle(h: Slot, sp: number, bounce: number) {
    const k = this.scale(h); const o = this.spot; const near = this.nearest((1 - h.side) as Side, h.x, h.z);
    if (this.heldT > 0) { // caught it and has not put it down yet
      this.heldT += DT; const up = h.pose === 'rebound' && h.jumpT >= 0; if (up) this.around(h, 0.16, 2.3 * k + FullBasketballSim.lift(h), 0.02, o); else this.around(h, 0.3 * k, (h.spot % 2 ? 1.18 : 1.02) * k, 0.1, o); this.carry(h, o.x, o.y, o.z); if (!up && this.heldT > 0.16 && (this.driving > 0 || (sp > 1.5 && this.heldT > 0.22) || this.heldT > this.holdFor)) { this.heldT = 0; this.dribble = 0; this.grab.s = null; } return; }
    const tight = near.d < 1.9 || this.driving > 0 || h.move !== ''; const top = (tight ? 0.66 : 0.9) * k - Math.min(0.1, sp * 0.012); let side = 0.3 * h.hs, fwd = 0.34 + Math.min(0.24, sp * 0.045); let b = bounce;
    if (this.swap) { const u = (this.dribble - this.swap.at) / Math.PI; if (u >= 1) { this.swap = null; h.hs = -h.hs; side = 0.3 * h.hs; } else { const e = u * u * (3 - 2 * u); side = 0.3 * h.hs * (1 - 2 * e); const mid = Math.sin(u * Math.PI); if (this.swap.kind === 'legs') fwd = fwd * (1 - mid) + 0.02 * mid; else if (this.swap.kind === 'back' || this.swap.kind === 'spin') fwd = fwd * (1 - mid) - 0.3 * mid; else fwd += 0.1 * mid; b = bounce * (1 - mid * 0.22); } }
    const low = b < 0.16; if (low && !this.low) this.events.push('dribble'); this.low = low; this.around(h, fwd * k, BALL_RADIUS + b * (top - BALL_RADIUS), side, o); this.carry(h, o.x, o.y, o.z);
    // Size-ups while he waits for something to open.
    if (this.front && !this.driving && !this.swap && !h.move && h.spot < 4 && sp < 2.4) { this.sizeT -= DT; if (this.sizeT <= 0) { const hnd = this.r(h, A.HND); this.sizeT = 0.7 + this.vr() * (hnd > 74 ? 1.3 : 2.6); if (this.vr() < 0.2 + (hnd - 50) * 0.016) { const m = pickMove(hnd, this.vr()); const kind = m === 'spin' ? 'legs' : m; this.act(h, kind, h.hs, 0.46); if (kind === 'cross' || kind === 'legs' || kind === 'back') this.cross(kind); } } }
  }
  /** Sends the ball to the other hand on the next bounce. */
  private cross(kind: MoveKind) { this.dribble = Math.ceil(this.dribble / Math.PI - 0.35) * Math.PI; this.swap = { at: this.dribble, kind }; }
  /** The burst that starts a drive, and what it does to the man in front of him. */
  private burst(h: Slot, d: Slot) {
    const hnd = this.r(h, A.HND); const k = pickMove(hnd, this.vr()); this.act(h, k, h.hs, k === 'spin' ? 0.62 : 0.44); if (this.heldT > 0) { this.heldT = 0; this.dribble = 0; this.grab.s = null; } if (k === 'cross' || k === 'legs' || k === 'back' || k === 'spin') this.cross(k);
    const after = this.swap ? -h.hs : h.hs; this.lane = after; if (d.stun > 0) { const big = d.stun > 0.52 && hnd > 68 && this.vr() < 0.3 + (hnd - 68) * 0.012; if (big && this.vr() < 0.14) { d.stun = 2.5; this.act(d, 'fall', after, 2.6); } else if (big) { d.stun += 0.35; this.act(d, 'stumble', after, 1.1); } else this.act(d, 'shaken', after, d.stun + 0.12); this.bite = { s: d, x: -Math.cos(h.face) * -after, z: Math.sin(h.face) * -after, t: 0.2 }; }
  }
  private lane = 1; private bite: { s: Slot; x: number; z: number; t: number } | null = null;
  private beatPress(h: Slot) { const o = this.five(h.side).filter((s) => s !== h && this.dir(h.side) * (s.z - h.z) > 1.5 && this.nearest((1 - h.side) as Side, s.x, s.z).d > 1.6)[0]; if (o) this.startPass(h, o, 0.6); }
  private risk(a: Slot, b: Slot) { const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1; let r = 0; for (const q of this.five((1 - a.side) as Side)) { const t = clampN(((q.x - a.x) * dx + (q.z - a.z) * dz) / (L * L), 0, 1); if (t < 0.12 || t > 0.97) continue; const d = Math.hypot(a.x + dx * t - q.x, a.z + dz * t - q.z); if (d < 1.05) r += (1.05 - d) * (0.6 + this.r(q, A.STL) * 0.007); } return r + (L > 11 ? (L - 11) * 0.05 : 0); }
  private bestPass(h: Slot, min: number) { let best: Slot | null = null, bv = -9; const five = this.five(h.side); const avg = this.sim(h.side).agUse.reduce((a, b) => a + b, 0) / 5 || 1; for (const s of five) { if (s === h || this.dir(s.side) * s.z < 0.8) continue; const k = this.look(s); const v = k.ev * (0.88 + clampN(this.sim(s.side).use[s.idx] / avg, 0.4, 1.8) * 0.12) - this.risk(h, s) * 0.55 + (this.rnd() - 0.5) * 0.22 * (1.6 - this.r(h, A.PAS) / 100) + (this.curSet === 'POST_UP' && s.spot === 4 && this.setT < 6 ? 0.22 : 0) - (s === this.lastPasser ? 0.07 : 0); if (v > bv) { bv = v; best = s; } } return best && bv > min ? { s: best, v: bv } : null; }
  /** Seconds the ball spends in the passer's hands before it leaves, and the throw waiting to happen. */
  private toss: { from: Slot; t: number; len: number; start: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; v: { x: number; y: number; z: number } } | null = null;
  private startPass(from: Slot | null, to: Slot, arc: number, safe = false) {
    const W = from ? 0.1 : 0; const k = from ? this.scale(from) : 1; const ex = to.x - (from?.x ?? 0), ez = to.z - (from?.z ?? 0), eL = Math.hypot(ex, ez) || 1; const f = from ? { x: from.x + from.vx * W + (ex / eL) * 0.48, y: (this.inb || eL > 9 ? 1.95 : 1.4) * k, z: from.z + from.vz * W + (ez / eL) * 0.48 } : { ...this.ballPos }; const lead = 0.32 + W; const T = { x: to.x + to.vx * lead, y: 1.3 * this.scale(to), z: to.z + to.vz * lead }; const L = Math.hypot(T.x - f.x, T.z - f.z); const s = solveLaunch(f, T, from ? 0.05 + L * 0.026 + (arc - 0.45) * 0.2 : 0.3, SUB);
    if (from) { this.toss = { from, t: 0, len: W, start: { ...this.ballPos }, to: f, v: s.velocity }; } else { this.ballPos = { ...f }; this.free(s.velocity); } this.passTo = to; this.passT = s.flightTime; this.heldT = 0; this.swap = null; if (from) { from.pose = 'pass'; from.poseT = 0; this.lastPasser = from; } this.hand = null; this.go('PASSING'); this.stateT = -W; this.driving = 0;
    if (from && !safe) { let risk = this.risk(from, to); risk = 0.0125 + risk * 0.034 + (this.pressing[1 - from.side] ? 0.012 : 0) + (66 - this.r(from, A.PAS)) * 0.0003; if (this.rnd() < risk) { const q = this.five((1 - from.side) as Side).sort((a, b) => this.lineGap(from, to, a) - this.lineGap(from, to, b))[0]; this.passTo = q; this.passT *= 0.62; if (this.rnd() < 0.42) { this.passTo = null; } } }
  }
  private lineGap(a: Slot, b: Slot, q: Slot) { const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1; const t = clampN(((q.x - a.x) * dx + (q.z - a.z) * dz) / L2, 0.15, 0.95); return Math.hypot(a.x + dx * t - q.x, a.z + dz * t - q.z); }
  private tickPass() {
    const w = this.toss; if (w) { w.t += DT; const u = Math.min(1, w.t / w.len), e = u * u * (3 - 2 * u); this.hold(w.start.x + (w.to.x - w.start.x) * e, w.start.y + (w.to.y - w.start.y) * e + Math.sin(u * Math.PI) * 0.06, w.start.z + (w.to.z - w.start.z) * e); if (u >= 1) { this.toss = null; this.ballPos = { ...w.to }; this.free(w.v); } return; }
    const to = this.passTo; if (!to) { if (this.stateT > this.passT + 0.25) { const p = this.lastPasser!; this.stat(p, STAT.TOV); this.whistle(); this.say(p.side, `${this.name(p)} throws it away`); this.play('TURNOVER', p.side, p.idx); this.sideOut((1 - p.side) as Side, this.ballPos.x, this.ballPos.z); } return; }
    const d = Math.hypot(to.x - this.ballPos.x, to.z - this.ballPos.z); if ((d < 0.75 && this.ballPos.y < 2.5) || this.stateT > this.passT + 0.12) { if (this.lastPasser && to.side !== this.lastPasser.side) { this.steal(to, this.lastPasser, 'picks off'); return; } this.give(to); }
  }
  private steal(q: Slot, h: Slot, how: string) { this.stat(h, STAT.TOV); this.stat(q, STAT.STL); this.say(q.side, how === 'strips' ? `${this.name(q)} strips ${this.name(h)}` : `${this.name(q)} picks off ${this.name(h)}'s pass`); this.events.push(q.side === 0 ? 'cheer' : 'groan'); this.play('STEAL', q.side, q.idx, { other: h.idx }); this.newPossession(q.side); this.give(q); this.setT = 0.8; }
  private commonFoul(q: Slot, h: Slot, onPurpose: boolean) {
    this.charge(q); this.whistle(); const b = bonusState(this.fouls[q.side]); this.say(q.side, `${onPurpose ? 'Foul on' : 'Reach-in on'} ${this.name(q)} (${this.sim(q.side).pf[q.idx]})${b ? (b === 1 ? ', one-and-one' : ', two shots') : ''}`);
    if (b) this.setupFT(h, 2, b === 1); else this.sideOut(h.side, h.x, h.z, 1.1);
  }
  private charge(q: Slot) { const t = this.sim(q.side); t.pf[q.idx]++; this.stat(q, STAT.PF); this.fouls[q.side]++; this.play('FOUL', q.side, q.idx, { fouls: t.pf[q.idx], teamFouls: this.fouls[q.side] }); if (t.pf[q.idx] >= RULES.foulLimit) { t.out[q.idx] = 1; this.say(q.side, `${this.name(q)} has fouled out`); } }

  // -------------------------------------------------------------- shooting
  /** A shot from the gather to the landing. The result is already decided; this is the body carrying it out. */
  private wind: { h: Slot; kind: ShotKind; t: number; rel: number; land: number; from: [number, number, number]; vx: number; vz: number; tx: number; tz: number; front: Slot; gone: boolean; aim: { x: number; y: number; z: number } | null; go: (at: { x: number; y: number; z: number }) => void; fx: number; fz: number } | null = null;
  private shoot(h: Slot, early = false) {
    const hoop = this.hoop(h.side); const ox = h.x, oz = h.z; if (early) { const dx = h.x - hoop.x, dz = h.z - hoop.z, L = Math.hypot(dx, dz) || 1; if (L > 1.72) { h.x = hoop.x + (dx / L) * 1.72; h.z = hoop.z + (dz / L) * 1.72; } } const k = this.look(h); h.x = ox; h.z = oz; this.shotDist = k.d; const D = (1 - h.side) as Side; const near = k.d < 2.4 ? 1 - k.d / 2.4 : 0; const dunk = k.d < 1.75 && this.driving > 0 && this.r(h, A.DNK) > 66 && k.contest > 0.55 && this.rnd() < (this.r(h, A.DNK) - 50) / 62; h.face = Math.atan2(hoop.x - h.x, hoop.z - h.z); this.stat(h, STAT.FGA); if (k.three) this.stat(h, STAT.TPA);
    const front = k.front; const foul = this.rnd() < shootingFoulChance(near + (h.spot > 2 && k.d < 3.4 ? 0.15 : 0), k.contest, this.r(front, A.DIS) * 0.8 + this.sim(D).edge.discipline * 0.27, this.sim(D).tac.pressure) * 0.6;
    const blk = !foul && !dunk && k.contest < 1.25 && this.rnd() < (k.d < 2.6 ? 0.135 : k.three ? 0.012 : 0.05) + (this.r(front, A.BLK) - 66) * (k.d < 2.6 ? 0.0036 : 0.001); const q = this.sim(h.side).edge.offense - this.sim(D).edge.defense; const make = !blk && this.rnd() < (k.p + (dunk ? 0.22 : 0) + q * 0.0006) * (foul ? 0.5 : 1);
    const ht = this.teams[h.side].players[h.idx].ht, sc = ht / 78; /* A finish at the rim that is going in anyway becomes a slam when he has the legs and the room for it. */ const dnk = this.r(h, A.DNK); const slam = dunk || (make && k.d < 1.75 && dnk > (ht < 76 ? 76 : ht < 79 ? 66 : 58) && this.vr() < (dnk - 50) * 0.016 * (k.contest > 0.9 ? 1.2 : 0.75) * (this.driving > 0 ? 1 : 0.7)); const dir = this.dir(h.side); const kind = pickShot({ dunk: slam, d: k.d, contest: k.contest, three: k.three, driving: this.driving > 0, speed: Math.hypot(h.vx, h.vz), big: h.spot > 2, ht, x: h.x, front: -dir * (h.z - hoop.z), hnd: this.r(h, A.HND), dnk: this.r(h, A.DNK), cls: this.r(h, A.CLS), thr: this.r(h, A.THR), roll: this.vr(), roll2: this.vr() });
    const T = TIMING[kind]; const quick = DUNKS.has(kind) ? 1 : 1.08 - (this.r(h, A.THR) - 50) * 0.003; let take = T.take * quick, rel = T.rel * quick; const up = DUNKS.has(kind) ? clampN(3.24 - 2.36 * sc, 0.34, 1.0) : T.h * (0.85 + this.r(h, A.SPD) * 0.0025); if (DUNKS.has(kind)) rel = take + airTime(up) * 0.46; if (this.clock > 0 && this.clock < rel + 0.05) { const f = Math.max(0.3, (this.clock - 0.05) / rel); take *= f; rel *= f; }
    h.kind = kind; h.take = take; h.rel = rel; this.jumpUp(h, up, slam ? 'dunk' : k.d < 2.4 ? 'layup' : 'shoot', take); h.move = ''; if (slam && make && (sc > 1.01 || this.vr() < 0.3) && this.vr() < 0.6) h.hang = 0.28 + this.vr() * 0.35; if (kind === 'clutch') h.hs = -h.hs;
    if (k.contest < 1.7) this.jumpUp(front, 0.42 + this.r(front, A.BLK) * 0.002, 'contest', Math.max(0, rel - 0.3 + (blk ? 0.02 : 0.05 + this.vr() * 0.1))); this.hand = null; this.toss = null; this.swap = null; this.heldT = 0; this.go('SHOT_IN_FLIGHT'); this.grab.s = null;
    // Where his body is going: under control to the rim, or squaring up and fading.
    const u = Math.hypot(h.x - hoop.x, h.z - hoop.z) || 1; const ax = (h.x - hoop.x) / u, az = (h.z - hoop.z) / u; let tx = h.x, tz = h.z; const side = Math.sign(h.x || this.lane); if (DUNKS.has(kind)) { const w = kind === 'reverseDunk' ? 0.5 : 0.46; const c = Math.max(-dir * az, 0.25); const m = Math.hypot(ax, c) || 1; tx = hoop.x + (ax / m) * w * sc; tz = hoop.z - dir * (c / m) * w * sc; } else if (kind === 'reverse') { tx = -side * 0.72; tz = hoop.z - dir * 0.12; } else if (RIM_SHOTS.has(kind) && kind !== 'power') { tx = hoop.x + side * 0.52; tz = hoop.z - dir * 0.62; } else if (kind === 'power') { const c = Math.max(-dir * az, 0.3), m = Math.hypot(ax, c) || 1, q = Math.max(0.8, u - 0.35); tx = hoop.x + (ax / m) * q; tz = hoop.z - dir * (c / m) * q; }
    const fade = kind === 'fade' ? 1.5 : kind === 'stepback' ? 2.4 : 0; const sa = Math.sin(h.face), ca = Math.cos(h.face); const px = this.ballPos.x - h.x, pz = this.ballPos.z - h.z; const from: [number, number, number] = [px * sa + pz * ca, this.ballPos.y / sc, (-px * ca + pz * sa) * h.hs];
    const sx = early ? hoop.x + (h.x - hoop.x) * Math.min(1, 1.72 / (Math.hypot(h.x - hoop.x, h.z - hoop.z) || 1)) : h.x, sz = early ? hoop.z + (h.z - hoop.z) * Math.min(1, 1.72 / (Math.hypot(h.x - hoop.x, h.z - hoop.z) || 1)) : h.z; const launch = (rel: { x: number; y: number; z: number }) => {
      if (this.wind) this.wind.gone = true; this.stateT = 0; this.ballPos = { ...rel }; this.shot = { by: h, three: k.three, hoop, prevY: rel.y, touched: false, foul: foul ? 1 : 0, done: false, lob: 0, rolled: false, dunk: slam, x: sx, z: sz }; if (foul) { this.charge(front); this.whistle(); this.say(front.side, `Shooting foul on ${this.name(front)} (${this.sim(front.side).pf[front.idx]})`); }
      if (blk) { this.stat(front, STAT.BLK); this.say(front.side, `${this.name(front)} blocks ${this.name(h)}`); this.events.push(front.side === 0 ? 'cheer' : 'groan'); this.play('BLOCK', front.side, front.idx, { other: h.idx }); const a = h.face + Math.PI + (this.rnd() - 0.5) * 2; this.free({ x: Math.sin(a) * 3, y: 1.6, z: Math.cos(a) * 3 }); this.shot.touched = true; this.miss(); this.go('LOOSE_REBOUND'); this.looseT = 0; return; }
      if (slam && make) { this.ballPos = { x: hoop.x, y: hoop.y + 0.16, z: hoop.z - dir * 0.02 }; this.shot.prevY = this.ballPos.y; this.free({ x: 0, y: -5.5, z: 0 }); return; }
      this.shot.rolled = make; if (make) this.aim.makes++; else this.aim.misses++; this.free(solveShotTrajectory(rel, hoop, make, this.rnd, SUB).velocity);
    };
    this.wind = { h, kind, t: 0, rel, land: take + h.air + h.hang, from, vx: h.vx, vz: h.vz, tx, tz, front, gone: false, aim: slam && make ? { x: hoop.x, y: hoop.y + 0.16, z: hoop.z - dir * 0.02 } : null, go: launch, fx: ax * fade, fz: az * fade };
  }
  private readonly pathOut: [number, number, number] = [0, 0, 0];
  /** Carries the ball from the gather to the release, then lets it go. */
  private tickWind() {
    const w = this.wind!; w.t += DT; if (w.gone) { if (w.t > w.land + 0.22) this.wind = null; return; } const h = w.h; const sc = this.scale(h); const [fwd, up, side] = ballPath(w.kind, h.take, w.rel, w.t, w.from, this.pathOut); const o = this.around(h, fwd * sc, up * sc + FullBasketballSim.lift(h), side * h.hs, this.spot);
    let gx = o.x, gy = o.y, gz = o.z; if (w.aim) { gx = w.aim.x; gy = w.aim.y; gz = w.aim.z; } else if (this.toHoop(h) < 2.6 && w.kind !== 'ft') { const hoop = this.hoop(h.side); const d = this.dir(h.side); const rx = gx - hoop.x, rz = gz - hoop.z; if (Math.hypot(rx, rz) < 0.62 || Math.sign(rz) === d) { const a = Math.atan2(rx, -d * Math.max(0.2, Math.abs(rz))); const q = clampN(Math.hypot(rx, rz), 0.62, 1.2); gx = hoop.x + Math.sin(a) * q; gz = hoop.z - d * Math.abs(Math.cos(a)) * q; } gy = Math.max(gy, 2.5); }
    const u = clampN((w.t - w.rel + 0.17) / 0.17, 0, 1); const e = u * u * (3 - 2 * u); this.hold(o.x + (gx - o.x) * e, o.y + (gy - o.y) * e, o.z + (gz - o.z) * e); if (w.t >= w.rel) w.go({ x: gx, y: gy, z: gz });
  }
  private tickShot() {
    const b = this.ballPos; const v = this.ball.linvel(); const s = this.shot; const ft = this.ft; const hoop = s ? s.hoop : this.hoop(ft!.by.side); const prev = s ? s.prevY : this.ftPrev; const d = Math.hypot(b.x - hoop.x, b.z - hoop.z);
    if (d < 0.5 && Math.abs(b.y - hoop.y) < 0.22 && (s ? !s.touched : !this.ftTouch) && this.stateT > 0.1 && !s?.dunk) { const spd = Math.hypot(v.x, v.z); if (d > RIM_RADIUS - 0.07 || spd > 6) { if (s) s.touched = true; else this.ftTouch = true; if (d > 0.12) this.events.push('clank'); } }
    if (prev > hoop.y && b.y <= hoop.y && d < RIM_RADIUS && v.y < 0) { // through the cylinder
      this.ball.setLinvel({ x: v.x * 0.15, y: Math.max(v.y, -3.2), z: v.z * 0.15 }, true); this.events.push('swish'); if (s) { this.basket(); return; } ft!.made = true; }
    if (s) s.prevY = b.y; else this.ftPrev = b.y;
    // A ball can settle between rim and glass; tip it back onto the floor.
    if (this.stateT > 2.2 && Math.hypot(v.x, v.y, v.z) < 0.6) this.ball.setLinvel({ x: (this.rnd() - 0.5) * 1.6, y: 1.1, z: -Math.sign(hoop.z) * 1.3 }, true);
    if (s && b.y < 2.55 && v.y < 0 && this.stateT > 0.35) { this.events.push(s.touched ? 'clank' : 'board'); const f = s.foul; this.miss(); if (f) return; if (this.clock <= 0) { this.endHalf(); return; } this.go('LOOSE_REBOUND'); this.looseT = 0; }
    if (!s && ft && b.y < 2.5 && v.y < 0) this.afterFT();
  }
  private ftPrev = 0; private ftTouch = false;
  private basket() {
    const s = this.shot!; const h = s.by; if (!s.dunk || !s.touched) { if (s.rolled) this.aim.makesIn++; else if (this.aim.misses) this.aim.missesIn += s.dunk ? 0 : 1; } const pts = s.three ? 3 : 2; this.shot = null; this.stat(h, STAT.FGM); this.stat(h, STAT.PTS, pts); if (s.three) this.stat(h, STAT.TPM); this.score[h.side] += pts; this.run[h.side] += pts; this.run[1 - h.side] = 0; this.shots.push({ x: s.x, z: s.z * this.dir(h.side), made: true, team: h.side, player: h.idx, three: s.three }); this.events.push(h.side === 0 ? 'cheer' : 'groan'); const p = this.lastPasser; const ast = p && p !== h && p.side === h.side && this.setAst; if (ast) this.stat(p, STAT.AST); const ld = Math.sign(this.score[0] - this.score[1]); this.play('MADE', h.side, h.idx, { points: pts, made: true, shot: s.three ? 'three' : s.dunk ? 'dunk' : this.shotDist < 2.4 ? 'layup' : 'jumper', feet: Math.round(this.shotDist * 3.281), lead: ld === 0 ? 'tie' : this.prevLead && ld !== this.prevLead ? 'change' : '', ...(ast ? { other: p.idx } : {}) }); if (ld) this.prevLead = ld;
    this.say(h.side, `${this.name(h)} ${s.three ? 'hits a three' : s.dunk ? 'throws it down' : this.shotDist < 2.4 ? 'scores inside' : 'knocks down the jumper'}${ast ? `, ${this.name(p)} with the assist` : ''}. ${this.teams[0].abbr} ${this.score[0]}, ${this.teams[1].abbr} ${this.score[1]}`);
    if (s.foul) { this.andOne(h, 1); return; } if (this.clock <= 0) { this.endHalf(); return; }
    const o = (1 - h.side) as Side; const z = this.dir(h.side) * (HALF_L + 0.28); this.newPossession(o); this.tv += 1; if (this.tv % 9 === 0 || (this.half >= 2 && this.clock < 60)) this.subs(); const stop = this.benchTimeout(o); if (stop) this.subs(); this.go('DEAD'); this.dead = { until: stop ? this.breakSec : 0.55, then: () => this.inbound(o, -1.6, z) };
  }
  private shotDist = 0;
  /** How often the ball did what the formula decided at release. */
  readonly aim = { makes: 0, makesIn: 0, misses: 0, missesIn: 0 };
  private get setAst() { const p = this.lastPasser; return !!p && this.rnd() < (this.shotDist < 2.4 ? 0.5 : this.shotDist > 6.5 ? 0.82 : 0.44); }
  private miss() { const s = this.shot!; const h = s.by; this.shot = null; if (!s.foul && this.state === 'SHOT_IN_FLIGHT' && s.prevY) this.play('MISSED', h.side, h.idx, { shot: s.three ? 'three' : 'jumper', feet: Math.round(this.shotDist * 3.281) }); if (s.foul) { this.stat(h, STAT.FGA, -1); if (s.three) this.stat(h, STAT.TPA, -1); this.andOne(h, s.three ? 3 : 2); return; } this.shots.push({ x: s.x, z: s.z * this.dir(h.side), made: false, team: h.side, player: h.idx, three: s.three }); }

  // ---------------------------------------------------------- free throws
  /** Lets a fouled shooter come down before everyone lines up. */
  private andOne(h: Slot, n: number) { const w = this.wind; const left = w && w.h === h ? Math.max(0, w.land - w.t) : 0; this.pause(left + 0.9, () => this.setupFT(h, n, false)); }
  private setupFT(by: Slot, n: number, oneAnd: boolean) {
    const shooter = by.idx; this.subs(); const s = this.slots.find((q) => q.side === by.side && q.idx === shooter) ?? by; this.ft = { by: s, left: n, oneAnd, wait: 0, flying: false, good: false, made: false }; this.shot = null; this.hand = s; this.offense = by.side; this.go('FREE_THROW'); const dir = this.dir(by.side); const D = this.five((1 - by.side) as Side), O = this.five(by.side).filter((q) => q !== s);
    s.tx = 0; s.tz = dir * (HOOP_Z - FT_DIST - 0.12); s.pose = 'ftready'; const L = 2.25; const spots: [Slot, number, number][] = [[D[4], -L, 1.0], [D[3], L, 1.0], [O[3] ?? O[2], -L, 2.0], [O[2], L, 2.0], [D[2], -L, 3.0], [D[1], 3.4, 7.4], [D[0], -3.4, 7.4], [O[0], 1.6, 9.2], [O[1], -1.6, 9.2]]; for (const [q, x, out] of spots) { const w = this.at(by.side, x, out); q.tx = w.x; q.tz = w.z; }
  }
  private tickFT() {
    const f = this.ft!; if (f.flying) { if (this.stateT > 4) { f.made = false; this.afterFT(); } return; } f.wait += DT; const s = f.by; s.face = Math.atan2(-s.x, this.hoop(s.side).z - s.z); const near = Math.hypot(s.x - s.tx, s.z - s.tz) < 0.35; if (this.wind) return; const sc = this.scale(s); if (near && f.wait > 0.1 && f.wait < 0.82) { const b = Math.abs(Math.cos((f.wait - 0.1) * 8.7)); if (b < 0.16 && !this.low) this.events.push('dribble'); this.low = b < 0.16; const o = this.around(s, 0.36, BALL_RADIUS + b * 0.68 * sc, 0.2 * s.hs, this.spot); this.carry(s, o.x, o.y, o.z); } else { const o = this.around(s, 0.34, 0.95 * sc, 0.06 * s.hs, this.spot); this.carry(s, o.x, o.y, o.z); }
    if ((near && f.wait > 1.35) || f.wait > 3.4) { if (!near) this.place(s, s.tx, s.tz); const p = freeThrowChance(this.r(s, A.FTS), fatigueOf(this.sim(s.side).stamina[s.idx])); f.good = this.rnd() < p; f.made = false; this.stat(s, STAT.FTA); s.pose = 'shoot'; s.poseT = 0; s.kind = 'ft'; s.take = 9; s.rel = TIMING.ft.rel; const sa = Math.sin(s.face), ca = Math.cos(s.face), px = this.ballPos.x - s.x, pz = this.ballPos.z - s.z; this.wind = { h: s, kind: 'ft', t: 0, rel: s.rel, land: 1.1, from: [px * sa + pz * ca, this.ballPos.y / sc, (-px * ca + pz * sa) * s.hs], vx: 0, vz: 0, tx: s.x, tz: s.z, front: s, gone: false, aim: null, fx: 0, fz: 0, go: (at) => { if (this.wind) this.wind.gone = true; this.ballPos = { ...at }; this.ftPrev = at.y; this.ftTouch = false; this.free(solveShotTrajectory(at, this.hoop(s.side), f.good, this.rnd, SUB).velocity); f.flying = true; this.stateT = 0; } }; }
  }
  private afterFT() {
    const f = this.ft!; const s = f.by; f.left--; if (f.made) { this.stat(s, STAT.FTM); this.stat(s, STAT.PTS); this.score[s.side]++; } this.play('FREE_THROW', s.side, s.idx, { made: f.made, points: 1 }); const more = f.left > 0 && (f.made || !f.oneAnd); this.say(s.side, `${this.name(s)} ${f.made ? 'makes' : 'misses'} the free throw${more ? '' : `. ${this.teams[0].abbr} ${this.score[0]}, ${this.teams[1].abbr} ${this.score[1]}`}`);
    if (more) { f.oneAnd = false; f.flying = false; f.wait = 0; s.pose = 'ftready'; this.wind = null; this.grab.s = null; return; } this.ft = null; this.hand = null; if (this.clock <= 0) { this.endHalf(); return; }
    if (f.made) { const o = (1 - s.side) as Side; const z = this.dir(s.side) * (HALF_L + 0.28); this.newPossession(o); this.pause(0.6, () => this.inbound(o, 1.6, z)); } else { this.go('LOOSE_REBOUND'); this.looseT = 0; }
  }

  // ------------------------------------------------------------- rebounds
  private tickLoose() {
    this.looseT += DT; const b = this.ballPos; const v = this.ball.linvel(); if (v.y < 0.5 && b.y > 2.5 && b.y < 3.5) for (const s of this.slots) if (s.jumpT < 0 && !s.wait && s.pose === 'run' && s.stun <= 0 && Math.hypot(s.x - b.x, s.z - b.z) < 1.05) this.jumpUp(s, 0.3 + this.r(s, A.SPD) * 0.0035, 'rebound'); if (Math.abs(b.x) > HALF_W + 0.1 || Math.abs(b.z) > HALF_L + 0.1 || this.looseT > 5) { const last = this.offense; const to = (this.rnd() < 0.72 ? 1 - last : last) as Side; this.whistle(); this.say(to, `Out of bounds, ${this.teams[to].name} ball`); this.sideOut(to, b.x, b.z); return; }
    if (this.looseT < 0.12 || b.y > 2.95) return; const c: { s: Slot; w: number }[] = [];
    for (const s of this.slots) { const reach = 2.2 + (this.teams[s.side].players[s.idx].ht - 77) * 0.028 + 0.55; const d = Math.hypot(s.x - b.x, s.z - b.z); if (d < 0.95 && b.y < reach) { const o = s.side === this.offense; const rt = this.r(s, o ? A.ORB : A.DRB); c.push({ s, w: Math.pow(rt / 60, 3) * (1.35 - d) * (o ? 1.72 + (this.sim(s.side).tac.crash - 50) * 0.006 : 1) }); } }
    if (!c.length || this.rnd() > 0.16 + (b.y < 1.6 ? 0.3 : 0)) return; let sum = 0; for (const x of c) sum += x.w; let x = this.rnd() * sum; let win = c[0].s; for (const q of c) { x -= q.w; if (x <= 0) { win = q.s; break; } } void v;
    if (b.y > 1.7) this.jumpUp(win, 0.5, 'rebound'); const off = win.side === this.offense; this.stat(win, off ? STAT.ORB : STAT.DRB); if (off) { this.shotClock = RULES.orbClock; this.say(win.side, `${this.name(win)} keeps it alive`); this.play('OFF_REBOUND', win.side, win.idx); this.lastPasser = null; this.give(win); this.front = true; this.setT = 1.2; if (this.toHoop(win) < 2.2 && this.rnd() < 0.5) this.think = 0.12; } else { this.newPossession(win.side); this.give(win); const g = this.slots[win.side * 5]; if (win.spot > 0 && this.nearest((1 - win.side) as Side, g.x, g.z).d > 1.2) this.think = 0.4; this.outlet = win.spot > 0 ? 0.5 : 0; }
  }
  private outlet = 0;

  // -------------------------------------------------------- where to stand
  private targets() {
    if (this.state === 'FREE_THROW' || this.state === 'TIPOFF' || this.state === 'FINAL') return; const O = this.offense; const D = (1 - O) as Side; const dir = this.dir(O); const off = this.five(O), def = this.five(D); const set = SETS[this.curSet]; const h = this.hand; const b = this.ballPos;
    if (this.outlet > 0 && this.state === 'DRIBBLING' && h) { this.outlet -= DT; if (this.outlet <= 0 && !this.front && h.spot > 0) { this.startPass(h, this.slots[O * 5], 0.5); return; } }
    if (this.state === 'LOOSE_REBOUND' || this.state === 'SHOT_IN_FLIGHT') { // crash or get back
      const v = this.ballBig ? this.ball.linvel() : { x: 0, y: 0, z: 0 }; const hz = dir * HOOP_Z; const lx = this.state === 'LOOSE_REBOUND' ? b.x + v.x * 0.35 : 0, lz = this.state === 'LOOSE_REBOUND' ? b.z + v.z * 0.35 : hz - dir * 1.1; const crash = this.sim(O).tac.crash; const order = [...this.slots].sort((p, q) => Math.hypot(p.x - lx, p.z - lz) - Math.hypot(q.x - lx, q.z - lz)); let co = 0, cd = 0; const maxO = crash > 66 ? 4 : crash < 34 ? 2 : 3;
      for (const s of order) { const o = s.side === O; const k = o ? co++ : cd++; const chase = this.state === 'LOOSE_REBOUND' && k < (o ? 2 : 3); if (chase) { s.tx = lx; s.tz = lz; s.sprint = 1; } else if (o && (s.spot === 0 || k >= maxO)) { s.tx = s.x * 0.5; s.tz = dir * (HOOP_Z - 9.5); s.sprint = 0.6; } else { const a = (s.spot - 2) * 0.62 + (o ? 0.25 : 0); const rad = o ? 1.95 : 1.7; s.tx = Math.sin(a) * rad * 1.15; s.tz = hz - dir * Math.cos(a) * rad; s.sprint = 0.7; } }
      const w = this.wind; if (w) { const q = w.front; if (!w.gone && w.kind !== 'ft') { const dx = -w.h.x, dz = this.hoop(w.h.side).z - w.h.z, L = Math.hypot(dx, dz) || 1; q.tx = w.h.x + (dx / L) * 0.72; q.tz = w.h.z + (dz / L) * 0.72; q.sprint = 0.9; } if (w.t < w.land + 0.35 && !RIM_SHOTS.has(w.kind)) { w.h.tx = w.h.x; w.h.tz = w.h.z; } } return;
    }
    for (const s of this.slots) s.screen = false;
    // Offense
    const act = this.front && this.state !== 'INBOUND'; for (const s of off) {
      let [x, out] = set[s.spot]; x *= this.flip; if (this.curSet === 'POST_UP' && s.spot === 4 && act) out = 1.5; const w = this.at(O, x, out); s.sprint = this.front ? 0.25 : 0.72; s.tx = w.x; s.tz = w.z;
      if (this.cutter?.s === s) { if (this.t > this.cutter.until || this.toHoop(s) < 1) this.cutter = null; else { s.tx = s.x * 0.25; s.tz = dir * (HOOP_Z - 0.8); s.sprint = 0.9; } }
    }
    if (this.state === 'INBOUND' && this.inb) { const n = this.inb; n.by.tx = n.x; n.by.tz = n.z; n.by.sprint = 0.9; const g = off[0] === n.by ? off[1] : off[0]; g.tx = clampN(n.x * 0.35 + (n.x < 0 ? 1.8 : -1.8), -5.5, 5.5); g.tz = clampN(n.z - Math.sign(n.z || 1) * (Math.abs(n.z) > HALF_L ? 3.6 : 1.6), -12, 12); g.sprint = 0.7; for (const s of off) if (s !== n.by && s !== g && Math.abs(n.z) > HALF_L) { s.tz = clampN(s.tz, -13, 13); } }
    if (this.passTo && this.state === 'PASSING') { this.passTo.tx = b.x; this.passTo.tz = b.z; const v = this.ball.linvel(); const left = Math.max(0, this.passT - this.stateT); this.passTo.tx = b.x + v.x * left; this.passTo.tz = b.z + v.z * left; this.passTo.sprint = 0.6; }
    if (h && this.state === 'DRIBBLING') {
      if (this.driving) {
        h.tx = Math.sign(h.x || this.flip) * 0.35; h.tz = dir * (HOOP_Z - 0.55); h.sprint = 1; const hx = -h.x, hz2 = dir * HOOP_Z - h.z, hl = Math.hypot(hx, hz2) || 1; const fx = hx / hl, fz = hz2 / hl, rx = -fz * this.lane, rz = fx * this.lane; // toward the rim, and to the side he is taking
        if (this.driving < 0.24 && h.move && h.move !== 'hesi') { h.tx = h.x - rx * 0.5 + fx * 0.15; h.tz = h.z - rz * 0.5 + fz * 0.15; h.sprint = 0.35; } else if (this.driving < 0.2 && h.move === 'hesi') { h.tx = h.x + fx * 0.3; h.tz = h.z + fz * 0.3; h.sprint = 0.1; }
        else if (hl > 2.2) { let bn: Slot | null = null, bd = 1.7; for (const q of def) { const ax = q.x - h.x, az = q.z - h.z, al = ax * fx + az * fz; if (al > -0.1 && al < bd && Math.abs(ax * rx + az * rz) < 0.75) { bd = al; bn = q; } } if (bn) { h.tx = bn.x + rx * 0.95 + fx * 0.9; h.tz = bn.z + rz * 0.95 + fz * 0.9; } }
      } else if (!this.front) { h.tx = clampN(h.x * 0.6, -4, 4); h.tz = dir * (HOOP_Z - 8.4); h.sprint = this.setT ? 0.5 : 0.62 + (this.sim(O).tac.fastBreak - 50) * 0.004; }
      else {
        const t = this.setT; const big = off[4]; const home = this.at(O, set[h.spot][0] * this.flip, set[h.spot][1]); const sway = Math.sin(this.t * 0.9 + h.spot) * 1.1; h.tx = home.x + sway; h.tz = home.z; h.sprint = 0.2; if (h.spot > 2 && this.toHoop(h) < 4.5) { h.tx = h.x * 0.92; h.tz = h.z + dir * 0.25; }
        if ((this.curSet === 'FIVE_OUT' || this.curSet === 'HORNS') && h !== big) { const cyc = t % 7.5; const side = this.flip; if (cyc > 1 && cyc < 3) { big.tx = h.x + side * 0.95; big.tz = h.z + dir * 0.75; big.sprint = 0.6; big.screen = Math.hypot(big.vx, big.vz) < 1; } else if (cyc >= 3 && cyc < 5.4) { big.tx = side * 0.8; big.tz = dir * (HOOP_Z - 0.9); big.sprint = 0.85; if (cyc < 4.2) { h.tx = h.x + side * 2; h.tz = h.z + dir * 1.2; h.sprint = 0.6; } if (this.curSet === 'HORNS') { const pf = off[3]; pf.tx = -side * 1.2; pf.tz = dir * (HOOP_Z - 7.3); } } }
        if (!this.cutter && t > 2 && this.rnd() < 0.0065) { const c = off.filter((s) => s !== h && s.spot > 0 && s.spot < 4 && this.toHoop(s) > 4); if (c.length) this.cutter = { s: c[Math.floor(this.rnd() * c.length)], until: this.t + 1.7 }; }
      }
    }
    // Defense
    const bh = h && h.side === O ? h : this.passTo && this.passTo.side === O ? this.passTo : off[0]; const hz = dir * HOOP_Z; const tac = this.sim(D).tac; const press = this.pressing[D]; const zone = tac.def === 'ZONE_23' ? Z23 : tac.def === 'ZONE_32' ? Z32 : null; const cushion = 1.12 - (tac.pressure - 50) * 0.006;
    let helper: Slot | null = null; if (this.driving && h) { let bd = 1e9; for (const q of def) { if (q.spot === h.spot && !zone) continue; const d = Math.hypot(q.x - h.x * 0.4, q.z - (hz * 0.72 + h.z * 0.28)) - (q.spot > 2 ? 0.9 : 0); if (d < bd) { bd = d; helper = q; } } }
    for (const s of def) {
      const m = off[s.spot]; s.sprint = 0.35; if (s.stun > 0) { s.tx = s.x; s.tz = s.z; continue; }
      const back = !this.front && !press && this.state !== 'PASSING'; if (zone && (this.front || back)) { const [zx, zo] = zone[s.spot]; const w = this.at(O, zx, zo); const bx = clampN(b.x, -6, 6); s.tx = w.x + bx * (zo > 4 ? 0.34 : 0.3); s.tz = w.z; const dB = Math.hypot(w.x - b.x, w.z - b.z); if (this.front && dB < 4.4 && this.closestZone(def, zone, O, b) === s) { const dx = s.x === 0 && b.x === 0 ? 0 : -b.x, dz = hz - b.z; const L = Math.hypot(dx, dz) || 1; s.tx = b.x + (dx / L) * cushion; s.tz = b.z + (dz / L) * cushion; s.sprint = 0.8; } if (back) s.sprint = 0.75; }
      else {
        const mz = back ? dir * Math.max(dir * m.z, HOOP_Z - 9.4) : m.z; const mx = m.x; const dx = -mx, dz = hz - mz; const L = Math.hypot(dx, dz) || 1; if (m === bh) { const c = press && !this.front ? 0.95 : cushion; s.tx = mx + (dx / L) * c; s.tz = mz + (dz / L) * c; s.sprint = 0.62; if (this.driving) s.sprint = 0.95; }
        else { const far = Math.hypot(mx - b.x, mz - b.z); const sag = press && !this.front ? 0.1 : clampN(0.13 + (far - 4.5) * 0.035, 0.12, 0.4); const gapx = mx + dx * 0.16, gapz = mz + dz * 0.16; const helpX = b.x * 0.3, helpZ = hz - dir * 2.4; s.tx = gapx + (helpX - gapx) * sag; s.tz = gapz + (helpZ - gapz) * sag; s.sprint = far < 5 ? 0.5 : 0.4; } if (back) s.sprint = 0.8;
      }
      if (s === helper && h) { s.tx = h.x * 0.45; s.tz = hz * 0.62 + h.z * 0.38; if (this.toHoop(h) < 3.6) { s.tx = h.x * 0.3; s.tz = hz - dir * 0.7; } s.sprint = 0.95; }
    }
  }
  private closestZone(def: Slot[], zone: [number, number][], O: Side, b: { x: number; z: number }) { let best = def[0], bd = 1e9; for (const s of def) { const w = this.at(O, zone[s.spot][0], zone[s.spot][1]); const d = Math.hypot(w.x - b.x, w.z - b.z); if (d < bd) { bd = d; best = s; } } return best; }

  // --------------------------------------------------------------- motion
  private steer() {
    const still = this.state === 'FREE_THROW' && this.ft?.flying; const w = this.wind; const bite = this.bite; if (bite) { bite.t -= DT; if (bite.t <= 0) this.bite = null; } for (const s of this.slots) {
      const dx = s.tx - s.x, dz = s.tz - s.z; const d = Math.hypot(dx, dz); const top = (3.5 + this.r(s, A.SPD) * 0.0335) * fatigueSpeed(this.sim(s.side).stamina[s.idx]) * (s === this.hand && this.state === 'DRIBBLING' ? 0.93 : 1); const pace = top * (0.42 + 0.58 * (d > 3.2 ? Math.max(0.55, s.sprint) : s.sprint)); let v = Math.min(pace, d * 3.4); if (still) v = 0; if (d < 0.12) v = 0;
      let wx = d > 1e-4 ? (dx / d) * v : 0, wz = d > 1e-4 ? (dz / d) * v : 0; let lim = 17 * DT;
      if (w && w.h === s && w.kind !== 'ft' && w.t < w.land) { // the shooter follows his shot, not the play
        const left = w.rel - w.t; if (RIM_SHOTS.has(w.kind)) { if (left > 0) { const k = 1 / Math.max(0.1, left); wx = (w.tx - s.x) * k; wz = (w.tz - s.z) * k; if (w.kind === 'euro' && w.t < s.take) { const q = Math.cos((w.t / s.take) * Math.PI) * 2.1 * s.hs; wx -= Math.cos(s.face) * q; wz += Math.sin(s.face) * q; } const m = Math.hypot(wx, wz); if (m > 5.6) { wx *= 5.6 / m; wz *= 5.6 / m; } lim = 34 * DT; } else { const k = DUNKS.has(w.kind) ? 0.86 : 0.96; wx = s.vx * k; wz = s.vz * k; } }
        else { const k = Math.exp(-w.t * 9); const go = w.kind === 'stepback' ? (w.t < s.take ? 1 : 0.15) : w.t > s.take ? 1 : 0.25; wx = w.vx * k + w.fx * go; wz = w.vz * k + w.fz * go; }
      } else if (bite && bite.s === s) { wx = bite.x * 2.3; wz = bite.z * 2.3; } else if (s.jumpT > 0.03) { wx = s.vx * 0.985; wz = s.vz * 0.985; }
      if (s.move === 'stumble' || s.move === 'fall') lim = 9 * DT;
      const ax = wx - s.vx, az = wz - s.vz; const am = Math.hypot(ax, az); const f = am > lim ? lim / am : 1; const nx = s.vx + ax * f, nz = s.vz + az * f; if (s.vx * wx + s.vz * wz < -2 && Math.hypot(s.vx, s.vz) > 3 && this.rnd() < 0.05) this.events.push('squeak'); s.body.setLinvel({ x: nx, y: 0, z: nz }, true); s.vx = nx; s.vz = nz;
      const sp = Math.hypot(nx, nz); let want = s.face; const b = this.ballPos; if (s.pose === 'shoot' || s.pose === 'layup' || s.pose === 'dunk' || s.pose === 'ftready') want = Math.atan2(-s.x, this.hoop(s.side).z - s.z); else if (s.stun > 0 && s.move) want = s.face; else if (s === this.hand && this.driving && this.driving < 0.3) want = Math.atan2(-s.x, this.hoop(s.side).z - s.z); else if (sp > 2.2 && (s.side === this.offense || sp > 4)) want = Math.atan2(nx, nz); else if (s === this.hand) want = Math.atan2(-s.x, this.hoop(s.side).z - s.z); else want = Math.atan2(b.x - s.x, b.z - s.z); let e = want - s.face; while (e > Math.PI) e -= Math.PI * 2; while (e < -Math.PI) e += Math.PI * 2; const q = clampN(e * (s.jumpT >= 0 ? 5 : 11), -8.5, 8.5); s.turn += (q - s.turn) * 0.22; s.face += s.turn * DT;
    }
  }
  /** Current jump height for drawing. */
  static lift(s: Slot) { if (s.jumpT < 0) return 0; const half = s.air / 2; const t = s.jumpT < half ? s.jumpT : Math.max(half, s.jumpT - s.hang); const u = Math.min(1, t / s.air); return 4 * s.jump * u * (1 - u); }

  snapshot(): SimHudSnapshot { const on = (k: Side) => Array.from(this.sim(k).on); const st = (k: Side) => Array.from(this.sim(k).stamina, (v) => Math.round(v * 100)); return { state: this.state, half: this.half, clock: this.clock, shotClock: this.shotClock, score: [...this.score], fouls: [...this.fouls], bonus: [bonusState(this.fouls[1]), bonusState(this.fouls[0])], timeouts: [...this.timeouts], offense: this.offense, feed: this.feed.slice(0, 40), shots: this.shots, box: this.box, on: [on(0), on(1)], stamina: [st(0), st(1)], over: this.over, set: [this.sim(0).tac.off, this.sim(1).tac.off], def: [this.sim(0).tac.def, this.sim(1).tac.def], press: [...this.pressing], queued: [...this.queued], auto: [...this.autoSubs], hurt: [[...this.hurt[0]], [...this.hurt[1]]], pf: [Array.from(this.sim(0).pf), Array.from(this.sim(1).pf)] }; }
  dispose() { this.world.free(); }
}

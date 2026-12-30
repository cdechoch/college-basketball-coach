/**
 * Live 5-on-5 game. Tactics steer Rapier capsules; ShotMath decides makes at release and
 * launches a real ball that has to go through (or off) a 16-sphere rim. No DOM and no
 * Three.js in here, so the same class runs in tests and at 10x speed.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { STAT, STAT_N, type DefSet, type OffSet } from '../data/types';
import { buildCourtPhysics } from './CourtBuilder';
import { ARC_R, FT_DIST, HALF_L, HALF_W, HOOP_Z } from './CourtGeometry';
import { RULES, benchRecovery, bonusState, effortLoad, fatigueOf, fatigueSpeed, freeThrowChance, planSubs, shootingFoulChance, swap } from './GameRules';
import { BOX, playGame, refreshLineup, resetTeam, type SimTeam } from './HeadlessGame';
import { A, ATTR_N } from './ratings';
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
export interface LiveTeam { name: string; abbr: string; color: string; alt: string; rank?: number; players: { name: string; num: number; ht: number }[]; team: SimTeam }
export interface SimHudSnapshot {
  state: BallState; half: number; clock: number; shotClock: number; score: [number, number]; fouls: [number, number]; bonus: [0 | 1 | 2, 0 | 1 | 2]; timeouts: [number, number];
  offense: Side; feed: { t: string; text: string; team: Side | -1 }[]; shots: ShotEvent[]; box: Int32Array; on: [number[], number[]]; stamina: [number[], number[]]; over: boolean;
  set: [OffSet, OffSet]; def: [DefSet, DefSet]; press: [boolean, boolean];
  queued: { side: Side; out: number; inn: number }[]; auto: [boolean, boolean]; hurt: [number[], number[]]; pf: [number[], number[]];
}
export interface Slot {
  side: Side; spot: number; idx: number; body: RAPIER.RigidBody; x: number; z: number; vx: number; vz: number; tx: number; tz: number; face: number; sprint: number;
  pose: Pose; poseT: number; jump: number; jumpT: number; stun: number;
}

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
  private shot: { by: Slot; three: boolean; hoop: { x: number; y: number; z: number }; prevY: number; touched: boolean; foul: number; done: boolean; lob: number; rolled: boolean } | null = null;
  private ft: { by: Slot; left: number; oneAnd: boolean; wait: number; flying: boolean; good: boolean; made: boolean } | null = null;
  private dead: { until: number; then: () => void } | null = null; private inb: { x: number; z: number; by: Slot } | null = null;
  private staT = 0; private ballBig = false; private looseT = 0; private readonly rnd: () => number; private curSet: OffSet = 'FIVE_OUT'; private cutter: { s: Slot; until: number } | null = null; private lastOff: Side = 0; private tv = 0;

  constructor(home: LiveTeam, away: LiveTeam, readonly opts: { seed: number; neutral: boolean; halfSec?: number; risks?: Risk[]; you?: Side | -1 }) {
    this.teams = [home, away]; let s = opts.seed >>> 0 || 1; this.rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    this.clock = opts.halfSec ?? RULES.halfSec; this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); this.world.timestep = DT; buildCourtPhysics(RAPIER, this.world);
    this.ball = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1.5, 0).setCcdEnabled(true).setAngularDamping(0.4));
    this.ballCol = this.world.createCollider(RAPIER.ColliderDesc.ball(BALL_RADIUS).setRestitution(0.74).setFriction(0.5).setDensity(80).setCollisionGroups(0x00020001), this.ball);
    for (const side of [0, 1] as Side[]) { resetTeam(this.teams[side].team); for (let k = 0; k < 5; k++) { const x = (k - 2) * 2.1, z = side ? 2.4 : -2.4; const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, Y, z).lockRotations().enabledTranslations(true, false, true).setLinearDamping(0)); this.world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.3).setFriction(0).setRestitution(0).setDensity(120).setCollisionGroups(0x00040007), body); const idx = this.teams[side].team.on[k]; this.slots.push({ side, spot: k, idx, body, x, z, vx: 0, vz: 0, tx: x, tz: z, face: side ? Math.PI : 0, sprint: 0, pose: 'run', poseT: 0, jump: 0, jumpT: -1, stun: 0 }); this.stat({ side, idx } as Slot, STAT.GS); } }
    this.say(-1, `${home.name} and ${away.name} are set for the tip`); this.setupTip();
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
  private go(s: BallState) { this.state = s; this.stateT = 0; this.ballCol.setCollisionGroups(s === 'LOOSE_REBOUND' ? 0x00020005 : 0x00020001); }
  private jumpUp(s: Slot, h: number, pose: Pose) { s.jump = h; s.jumpT = 0; s.pose = pose; s.poseT = 0; }
  private place(s: Slot, x: number, z: number) { s.x = s.tx = x; s.z = s.tz = z; s.vx = s.vz = 0; s.body.setTranslation({ x, y: Y, z }, true); s.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
  private hold(x: number, y: number, z: number) { if (this.ballBig) { this.ball.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); this.ballBig = false; } this.ball.setTranslation({ x, y, z }, true); this.ballPos.x = x; this.ballPos.y = y; this.ballPos.z = z; }
  private free(v: { x: number; y: number; z: number }) { if (!this.ballBig) { this.ball.setBodyType(RAPIER.RigidBodyType.Dynamic, true); this.ballBig = true; } this.ball.setTranslation(this.ballPos, true); this.ball.setLinvel(v, true); this.ball.setAngvel({ x: v.z * 1.5, y: 0, z: -v.x * 1.5 }, true); }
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
  private tip() { const [a, b] = [this.slots[4], this.slots[9]]; const w: Side = this.rnd() < 0.5 + (this.teams[0].players[a.idx].ht - this.teams[1].players[b.idx].ht) * 0.03 ? 0 : 1; this.first = this.offense = w; this.arrow = (1 - w) as Side; this.jumpUp(a, 0.6, 'rebound'); this.jumpUp(b, 0.6, 'rebound'); const g = this.slots[w * 5]; this.say(w, `${this.teams[w].name} controls the tip`); this.play('TIP', w, g.idx); this.ballPos.y = 2.9; this.startPass(null, g, 1.1); this.newPossession(w); }
  private newPossession(side: Side) { this.offense = side; this.shotClock = RULES.shotClock; this.setT = 0; this.front = false; this.driving = 0; this.cutter = null; this.lastPasser = null; this.flip = this.rnd() < 0.5 ? 1 : -1; const t = this.sim(side).tac; const x = this.rnd(); this.curSet = this.called[side] ?? (x < 0.5 ? t.off : x < 0.72 ? t.off2 : t.plays[Math.floor(this.rnd() * 4)]); this.called[side] = null; const d = (1 - side) as Side; const dt = this.sim(d).tac; this.pressing[side] = false; this.pressing[d] = dt.press === 3 || (dt.press === 2 && this.lastOff === d && this.rnd() < 0.5) || (dt.press === 1 && this.half >= 2 && this.clock < 240 && this.lead(d) < 0) || (dt.def === 'PRESS_1211' && this.rnd() < 0.5); this.lastOff = side; }

  /** Advances the game by one 60th of a second. */
  step() {
    if (this.over) return; this.t += DT; this.stateT += DT; const live = this.state === 'DRIBBLING' || this.state === 'PASSING' || this.state === 'SHOT_IN_FLIGHT' || this.state === 'LOOSE_REBOUND' || (this.state === 'INBOUND' && !(this.half >= 2 && this.clock < 60) && !this.dead);
    if (live && this.clock > 0) { this.clock -= DT; if (this.state === 'DRIBBLING' || this.state === 'PASSING') this.shotClock -= DT; this.staT += DT; if (this.staT >= 0.5) { this.tire(this.staT); this.staT = 0; if (this.opts.risks?.length) this.checkRisks(); } if (this.clock <= 0) { this.clock = 0; this.events.push('buzzer'); if (this.state !== 'SHOT_IN_FLIGHT') { this.endHalf(); return; } } }
    switch (this.state) { case 'TIPOFF': if (this.stateT > 1.6) this.tip(); break; case 'INBOUND': this.tickInbound(); break; case 'DRIBBLING': this.tickDribble(); break; case 'PASSING': this.tickPass(); break; case 'FREE_THROW': this.tickFT(); break; case 'DEAD': if (this.dead && this.stateT >= this.dead.until) { const f = this.dead.then; this.dead = null; f(); } break; }
    if (this.over) return; this.targets(); this.steer(); this.world.step();
    for (const s of this.slots) { const p = s.body.translation(), v = s.body.linvel(); s.x = p.x; s.z = p.z; s.vx = v.x; s.vz = v.z; s.poseT += DT; if (s.stun > 0) s.stun -= DT; if (s.jumpT >= 0) { s.jumpT += DT; if (s.jumpT > 0.62) { s.jumpT = -1; if (s.pose !== 'run' && s.pose !== 'ftready') s.pose = 'run'; } } else if (s.pose !== 'run' && s.pose !== 'ftready' && s.poseT > 0.55) s.pose = 'run'; }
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
    if (d > 0.9 && this.stateT < 3) { if (this.stateT < 0.6) this.hold(this.ballPos.x, Math.max(BALL_RADIUS, this.ballPos.y - 0.04), this.ballPos.z); else this.hold(n.by.x, 1.3, n.by.z); return; }
    if (d > 2) this.place(n.by, n.x, n.z); this.hold(n.by.x, 1.45, n.by.z); if (this.stateT > 1.5) { const press = this.pressing[1 - n.by.side]; this.inb = null; const to = g === n.by ? this.slots[n.by.side * 5 + 1] : g; this.startPass(n.by, to, press ? 0.35 : 0.5, true); }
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
    const hca = this.opts.neutral ? 0 : s.side === 0 ? 0.0062 : -0.0034; const p = shotProbability(rate, d, contest, dr, speed * (d < 2.4 ? 0.4 : 0.8), fatigueOf(this.sim(s.side).stamina[s.idx])) + hca; return { d, three, contest, p, ev: p * (three ? 3 : 2) + (d < 2.4 ? 0.12 : three ? 0.02 : -0.02), front };
  }
  private give(s: Slot) { this.hand = s; this.go('DRIBBLING'); this.think = 0.28 + this.rnd() * 0.4; this.driving = 0; this.passTo = null; if (this.dir(s.side) * s.z > 1) this.front = true; }
  private tickDribble() {
    const h = this.hand!; const dir = this.dir(h.side); const sp = Math.hypot(h.vx, h.vz); this.dribble += DT * (6.4 + sp * 0.9); const bounce = Math.abs(Math.cos(this.dribble)); const low = bounce < 0.16; if (low && !this.low) this.events.push('dribble'); this.low = low; const sa = Math.sin(h.face), ca = Math.cos(h.face); this.hold(h.x + sa * 0.34 + ca * 0.3, 0.13 + bounce * 0.86, h.z + ca * 0.34 - sa * 0.3);
    if (!this.front && dir * h.z > 0.6) { this.front = true; this.setT = 0; } if (this.front) this.setT += DT; this.think -= DT; if (this.driving) this.driving += DT;
    if (this.shotClock <= 0) { this.whistle(); this.say(h.side, `Shot clock violation, ${this.teams[h.side].name}`); this.stat(h, STAT.TOV); this.events.push('shotclock'); this.play('SHOT_CLOCK', h.side, h.idx); this.sideOut((1 - h.side) as Side, h.x, h.z); return; }
    const d = this.toHoop(h); const D = (1 - h.side) as Side; const dt = this.sim(D).tac;
    // Late clock: trailing defense fouls on purpose.
    if (this.half >= 2 && this.clock < 40 && this.lead(D) < 0 && this.lead(D) > -10 && this.clock > 2 && this.think <= 0) { const n = this.nearest(D, h.x, h.z); if (n.d < 1.9) { this.commonFoul(n.s, h, true); return; } }
    if (this.clock < 1.3 && this.clock > 0 && d < 14) { this.shoot(h); return; }
    if (this.driving && d < 1.75) { this.shoot(h); return; }
    if (this.think > 0) return; this.think = this.driving ? 0.16 : 0.3 + this.rnd() * 0.35; if (!this.front) { if (this.pressing[D] && this.rnd() < 0.5) this.beatPress(h); return; }
    const me = this.look(h); const sc = Math.min(this.shotClock, this.clock); const near = this.nearest(D, h.x, h.z);
    // Strips and reach-ins
    if (near.d < 1.25) { const x = this.rnd(); const st = Math.max(0.0008, 0.0026 + (this.r(near.s, A.STL) - this.r(h, A.HND)) * 0.00009 + (dt.pressure - 50) * 0.00003 + (this.driving ? 0.003 : 0)); if (x < st) { this.steal(near.s, h, 'strips'); return; } if (x < st + 0.0078 + (dt.pressure - 50) * 0.0001 + (68 - this.r(near.s, A.DIS)) * 0.00012) { this.commonFoul(near.s, h, false); return; } }
    if (this.driving) { const help = this.five(D).filter((q) => Math.hypot(q.x - h.x, q.z - h.z) < 1.5).length; if (help >= 2 || this.driving > 1.7) { const o = this.bestPass(h, 1.0); if (o && (o.v > me.ev + 0.05 || help >= 2)) { this.startPass(h, o.s, 0.55); return; } if (this.driving > 1.7) { if (me.ev > 0.78 || d < 3.2) { this.shoot(h); return; } this.driving = 0; } } return; }
    const use = clampN(this.sim(h.side).use[h.idx] / (this.sim(h.side).agUse.reduce((a, b) => a + b, 0) / 5 || 1), 0.4, 1.9); const tempo = (this.sim(h.side).tac.tempo - 50) * 0.0022; const need = sc < 2.2 ? 0 : sc < 6 ? 0.8 : sc < 11 ? 0.96 : sc < 17 ? 1.1 - tempo : sc < 22 ? 1.25 - tempo : 1.4 - tempo; const mine = me.ev * (0.9 + use * 0.1) + (this.rnd() - 0.5) * 0.1; const milk = this.half >= 2 && this.clock < 75 && this.lead(h.side) > 0 && sc > 7;
    if (!milk && this.setT > 0.7 && mine > need) { this.shoot(h); return; }
    if (this.setT < 1.1 && !(this.driving === 0 && d < 8 && this.rnd() < 0.1)) return;
    const post = h.spot > 2 && d < 4.2; const lane = this.five(D).filter((q) => this.toHoop(q, h.side) < 3).length; const edge = (this.r(h, A.HND) * 0.6 + this.r(h, A.SPD) * 0.4 - this.r(near.s, A.PRD) * 0.7 - this.r(near.s, A.SPD) * 0.3) * 0.006;
    if (!milk && this.rnd() < (post ? 0.13 : h.spot > 3 ? 0.015 : 0.036 + edge * 0.35) - lane * 0.006 + (sc < 10 ? 0.07 : 0) + (sc > 24 ? -0.02 : 0)) { this.driving = 0.01; near.s.stun = this.rnd() < 0.47 + edge * 2 ? 0.34 + this.rnd() * 0.34 : 0; this.think = 0.2; return; }
    const o = this.bestPass(h, 0); if (o && ((o.v > mine + 0.12 && this.rnd() < 0.5) || this.rnd() < 0.13)) this.startPass(h, o.s, 0.45);
  }
  private beatPress(h: Slot) { const o = this.five(h.side).filter((s) => s !== h && this.dir(h.side) * (s.z - h.z) > 1.5 && this.nearest((1 - h.side) as Side, s.x, s.z).d > 1.6)[0]; if (o) this.startPass(h, o, 0.6); }
  private risk(a: Slot, b: Slot) { const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1; let r = 0; for (const q of this.five((1 - a.side) as Side)) { const t = clampN(((q.x - a.x) * dx + (q.z - a.z) * dz) / (L * L), 0, 1); if (t < 0.12 || t > 0.97) continue; const d = Math.hypot(a.x + dx * t - q.x, a.z + dz * t - q.z); if (d < 1.05) r += (1.05 - d) * (0.6 + this.r(q, A.STL) * 0.007); } return r + (L > 11 ? (L - 11) * 0.05 : 0); }
  private bestPass(h: Slot, min: number) { let best: Slot | null = null, bv = -9; const five = this.five(h.side); const avg = this.sim(h.side).agUse.reduce((a, b) => a + b, 0) / 5 || 1; for (const s of five) { if (s === h || this.dir(s.side) * s.z < 0.8) continue; const k = this.look(s); const v = k.ev * (0.88 + clampN(this.sim(s.side).use[s.idx] / avg, 0.4, 1.8) * 0.12) - this.risk(h, s) * 0.55 + (this.rnd() - 0.5) * 0.22 * (1.6 - this.r(h, A.PAS) / 100) + (this.curSet === 'POST_UP' && s.spot === 4 && this.setT < 6 ? 0.22 : 0) - (s === this.lastPasser ? 0.07 : 0); if (v > bv) { bv = v; best = s; } } return best && bv > min ? { s: best, v: bv } : null; }
  private startPass(from: Slot | null, to: Slot, arc: number, safe = false) {
    const f = from ? { x: from.x, y: 1.45, z: from.z } : { ...this.ballPos }; const lead = 0.32; const T = { x: to.x + to.vx * lead, y: 1.35, z: to.z + to.vz * lead }; const L = Math.hypot(T.x - f.x, T.z - f.z); this.ballPos = { ...f }; const s = solveLaunch(f, T, from ? 0.05 + L * 0.026 + (arc - 0.45) * 0.2 : 0.3, SUB); this.free(s.velocity); this.passTo = to; this.passT = s.flightTime; if (from) { from.pose = 'pass'; from.poseT = 0; this.lastPasser = from; } this.hand = null; this.go('PASSING'); this.driving = 0;
    if (from && !safe) { let risk = this.risk(from, to); risk = 0.0125 + risk * 0.034 + (this.pressing[1 - from.side] ? 0.012 : 0) + (66 - this.r(from, A.PAS)) * 0.0003; if (this.rnd() < risk) { const q = this.five((1 - from.side) as Side).sort((a, b) => this.lineGap(from, to, a) - this.lineGap(from, to, b))[0]; this.passTo = q; this.passT *= 0.62; if (this.rnd() < 0.42) { this.passTo = null; } } }
  }
  private lineGap(a: Slot, b: Slot, q: Slot) { const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1; const t = clampN(((q.x - a.x) * dx + (q.z - a.z) * dz) / L2, 0.15, 0.95); return Math.hypot(a.x + dx * t - q.x, a.z + dz * t - q.z); }
  private tickPass() {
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
  private shoot(h: Slot) {
    const k = this.look(h); this.shotDist = k.d; const hoop = this.hoop(h.side); const D = (1 - h.side) as Side; const near = k.d < 2.4 ? 1 - k.d / 2.4 : 0; const dunk = k.d < 1.75 && this.driving > 0 && this.r(h, A.DNK) > 66 && k.contest > 0.55 && this.rnd() < (this.r(h, A.DNK) - 50) / 62; h.face = Math.atan2(hoop.x - h.x, hoop.z - h.z); this.stat(h, STAT.FGA); if (k.three) this.stat(h, STAT.TPA);
    const front = k.front; if (k.contest < 1.7) this.jumpUp(front, 0.42 + this.r(front, A.BLK) * 0.002, 'contest'); this.jumpUp(h, dunk ? 0.75 : k.d < 2.4 ? 0.55 : 0.42, dunk ? 'dunk' : k.d < 2.4 ? 'layup' : 'shoot'); const foul = this.rnd() < shootingFoulChance(near + (h.spot > 2 && k.d < 3.4 ? 0.15 : 0), k.contest, this.r(front, A.DIS) * 0.8 + this.sim(D).edge.discipline * 0.27, this.sim(D).tac.pressure) * 0.6;
    const blk = !foul && !dunk && k.contest < 1.25 && this.rnd() < (k.d < 2.6 ? 0.135 : k.three ? 0.012 : 0.05) + (this.r(front, A.BLK) - 66) * (k.d < 2.6 ? 0.0036 : 0.001); const q = this.sim(h.side).edge.offense - this.sim(D).edge.defense; const make = !blk && this.rnd() < (k.p + (dunk ? 0.22 : 0) + q * 0.0006) * (foul ? 0.5 : 1);
    const rel = { x: h.x + Math.sin(h.face) * 0.3, y: 2.05 + (this.teams[h.side].players[h.idx].ht - 77) * 0.022 + (k.d < 2.4 ? 0.62 : 0.4), z: h.z + Math.cos(h.face) * 0.3 }; // From under the rim, release on the court side so the ball can clear the iron.
    const rx = rel.x - hoop.x, rz = rel.z - hoop.z; if (Math.hypot(rx, rz) < 0.62 || Math.sign(rz) === this.dir(h.side)) { const a = Math.atan2(rx, -this.dir(h.side) * Math.max(0.2, Math.abs(rz))); const q = Math.max(0.62, Math.min(1.2, Math.hypot(rx, rz))); rel.x = hoop.x + Math.sin(a) * q; rel.z = hoop.z + Math.cos(a) * q; }
    this.ballPos = rel; this.hand = null; this.go('SHOT_IN_FLIGHT');
    this.shot = { by: h, three: k.three, hoop, prevY: rel.y, touched: false, foul: foul ? 1 : 0, done: false, lob: 0, rolled: false }; if (foul) { this.charge(front); this.whistle(); this.say(front.side, `Shooting foul on ${this.name(front)} (${this.sim(front.side).pf[front.idx]})`); }
    if (blk) { this.stat(front, STAT.BLK); this.say(front.side, `${this.name(front)} blocks ${this.name(h)}`); this.events.push(front.side === 0 ? 'cheer' : 'groan'); this.play('BLOCK', front.side, front.idx, { other: h.idx }); const a = h.face + Math.PI + (this.rnd() - 0.5) * 2; this.free({ x: Math.sin(a) * 3, y: 1.6, z: Math.cos(a) * 3 }); this.shot.touched = true; this.miss(); this.go('LOOSE_REBOUND'); this.looseT = 0; return; }
    if (dunk && make) { this.ballPos = { x: hoop.x, y: hoop.y + 0.32, z: hoop.z - this.dir(h.side) * 0.02 }; this.shot.prevY = this.ballPos.y; this.free({ x: 0, y: -5.5, z: 0 }); return; }
    this.shot.rolled = make; if (make) this.aim.makes++; else this.aim.misses++; const tr = solveShotTrajectory(rel, hoop, make, this.rnd, SUB); this.free(tr.velocity);
  }
  private tickShot() {
    const b = this.ballPos; const v = this.ball.linvel(); const s = this.shot; const ft = this.ft; const hoop = s ? s.hoop : this.hoop(ft!.by.side); const prev = s ? s.prevY : this.ftPrev; const d = Math.hypot(b.x - hoop.x, b.z - hoop.z);
    if (d < 0.5 && Math.abs(b.y - hoop.y) < 0.22 && (s ? !s.touched : !this.ftTouch) && this.stateT > 0.1) { const spd = Math.hypot(v.x, v.z); if (d > RIM_RADIUS - 0.07 || spd > 6) { if (s) s.touched = true; else this.ftTouch = true; if (d > 0.12) this.events.push('clank'); } }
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
    const s = this.shot!; const h = s.by; if (h.pose !== 'dunk' || !s.touched) { if (s.rolled) this.aim.makesIn++; else if (this.aim.misses) this.aim.missesIn += h.pose === 'dunk' ? 0 : 1; } const pts = s.three ? 3 : 2; this.shot = null; this.stat(h, STAT.FGM); this.stat(h, STAT.PTS, pts); if (s.three) this.stat(h, STAT.TPM); this.score[h.side] += pts; this.run[h.side] += pts; this.run[1 - h.side] = 0; this.shots.push({ x: h.x, z: h.z * this.dir(h.side), made: true, team: h.side, player: h.idx, three: s.three }); this.events.push(h.side === 0 ? 'cheer' : 'groan'); const p = this.lastPasser; const ast = p && p !== h && p.side === h.side && this.setAst; if (ast) this.stat(p, STAT.AST); const ld = Math.sign(this.score[0] - this.score[1]); this.play('MADE', h.side, h.idx, { points: pts, made: true, shot: s.three ? 'three' : h.pose === 'dunk' ? 'dunk' : this.toHoop(h) < 2.6 ? 'layup' : 'jumper', feet: Math.round(this.shotDist * 3.281), lead: ld === 0 ? 'tie' : this.prevLead && ld !== this.prevLead ? 'change' : '', ...(ast ? { other: p.idx } : {}) }); if (ld) this.prevLead = ld;
    this.say(h.side, `${this.name(h)} ${s.three ? 'hits a three' : h.pose === 'dunk' ? 'throws it down' : this.toHoop(h) < 2.6 ? 'scores inside' : 'knocks down the jumper'}${ast ? `, ${this.name(p)} with the assist` : ''}. ${this.teams[0].abbr} ${this.score[0]}, ${this.teams[1].abbr} ${this.score[1]}`);
    if (s.foul) { this.setupFT(h, 1, false); return; } if (this.clock <= 0) { this.endHalf(); return; }
    const o = (1 - h.side) as Side; const z = this.dir(h.side) * (HALF_L + 0.28); this.newPossession(o); this.tv += 1; if (this.tv % 9 === 0 || (this.half >= 2 && this.clock < 60)) this.subs(); const stop = this.benchTimeout(o); if (stop) this.subs(); this.go('DEAD'); this.dead = { until: stop ? this.breakSec : 0.55, then: () => this.inbound(o, -1.6, z) };
  }
  private shotDist = 0;
  /** How often the ball did what the formula decided at release. */
  readonly aim = { makes: 0, makesIn: 0, misses: 0, missesIn: 0 };
  private get setAst() { const p = this.lastPasser; return !!p && this.rnd() < (this.shotDist < 2.4 ? 0.5 : this.shotDist > 6.5 ? 0.82 : 0.44); }
  private miss() { const s = this.shot!; const h = s.by; this.shot = null; if (!s.foul && this.state === 'SHOT_IN_FLIGHT' && s.prevY) this.play('MISSED', h.side, h.idx, { shot: s.three ? 'three' : 'jumper', feet: Math.round(this.shotDist * 3.281) }); if (s.foul) { this.stat(h, STAT.FGA, -1); if (s.three) this.stat(h, STAT.TPA, -1); this.setupFT(h, s.three ? 3 : 2, false); return; } this.shots.push({ x: h.x, z: h.z * this.dir(h.side), made: false, team: h.side, player: h.idx, three: s.three }); }

  // ---------------------------------------------------------- free throws
  private setupFT(by: Slot, n: number, oneAnd: boolean) {
    const shooter = by.idx; this.subs(); const s = this.slots.find((q) => q.side === by.side && q.idx === shooter) ?? by; this.ft = { by: s, left: n, oneAnd, wait: 0, flying: false, good: false, made: false }; this.shot = null; this.hand = s; this.offense = by.side; this.go('FREE_THROW'); const dir = this.dir(by.side); const D = this.five((1 - by.side) as Side), O = this.five(by.side).filter((q) => q !== s);
    s.tx = 0; s.tz = dir * (HOOP_Z - FT_DIST - 0.12); s.pose = 'ftready'; const L = 2.25; const spots: [Slot, number, number][] = [[D[4], -L, 1.0], [D[3], L, 1.0], [O[3] ?? O[2], -L, 2.0], [O[2], L, 2.0], [D[2], -L, 3.0], [D[1], 3.4, 7.4], [D[0], -3.4, 7.4], [O[0], 1.6, 9.2], [O[1], -1.6, 9.2]]; for (const [q, x, out] of spots) { const w = this.at(by.side, x, out); q.tx = w.x; q.tz = w.z; }
  }
  private tickFT() {
    const f = this.ft!; if (f.flying) { if (this.stateT > 4) { f.made = false; this.afterFT(); } return; } f.wait += DT; const s = f.by; s.face = Math.atan2(-s.x, this.hoop(s.side).z - s.z); const near = Math.hypot(s.x - s.tx, s.z - s.tz) < 0.35; this.hold(s.x + Math.sin(s.face) * 0.35, 1.25, s.z + Math.cos(s.face) * 0.35);
    if ((near && f.wait > 1.5) || f.wait > 3.4) { if (!near) this.place(s, s.tx, s.tz); const p = freeThrowChance(this.r(s, A.FTS), fatigueOf(this.sim(s.side).stamina[s.idx])); f.good = this.rnd() < p; f.made = false; this.stat(s, STAT.FTA); s.pose = 'shoot'; s.poseT = 0; this.ballPos = { x: s.x, y: 2.25, z: s.z + this.dir(s.side) * 0.25 }; this.ftPrev = this.ballPos.y; this.ftTouch = false; this.free(solveShotTrajectory(this.ballPos, this.hoop(s.side), f.good, this.rnd, SUB).velocity); f.flying = true; this.stateT = 0; }
  }
  private afterFT() {
    const f = this.ft!; const s = f.by; f.left--; if (f.made) { this.stat(s, STAT.FTM); this.stat(s, STAT.PTS); this.score[s.side]++; } this.play('FREE_THROW', s.side, s.idx, { made: f.made, points: 1 }); const more = f.left > 0 && (f.made || !f.oneAnd); this.say(s.side, `${this.name(s)} ${f.made ? 'makes' : 'misses'} the free throw${more ? '' : `. ${this.teams[0].abbr} ${this.score[0]}, ${this.teams[1].abbr} ${this.score[1]}`}`);
    if (more) { f.oneAnd = false; f.flying = false; f.wait = 0.35; s.pose = 'ftready'; return; } this.ft = null; this.hand = null; if (this.clock <= 0) { this.endHalf(); return; }
    if (f.made) { const o = (1 - s.side) as Side; const z = this.dir(s.side) * (HALF_L + 0.28); this.newPossession(o); this.pause(0.6, () => this.inbound(o, 1.6, z)); } else { this.go('LOOSE_REBOUND'); this.looseT = 0; }
  }

  // ------------------------------------------------------------- rebounds
  private tickLoose() {
    this.looseT += DT; const b = this.ballPos; const v = this.ball.linvel(); if (Math.abs(b.x) > HALF_W + 0.1 || Math.abs(b.z) > HALF_L + 0.1 || this.looseT > 5) { const last = this.offense; const to = (this.rnd() < 0.72 ? 1 - last : last) as Side; this.whistle(); this.say(to, `Out of bounds, ${this.teams[to].name} ball`); this.sideOut(to, b.x, b.z); return; }
    if (this.looseT < 0.12 || b.y > 2.95) return; const c: { s: Slot; w: number }[] = [];
    for (const s of this.slots) { const reach = 2.2 + (this.teams[s.side].players[s.idx].ht - 77) * 0.028 + 0.55; const d = Math.hypot(s.x - b.x, s.z - b.z); if (d < 0.95 && b.y < reach) { const o = s.side === this.offense; const rt = this.r(s, o ? A.ORB : A.DRB); c.push({ s, w: Math.pow(rt / 60, 3) * (1.35 - d) * (o ? 1.5 + (this.sim(s.side).tac.crash - 50) * 0.006 : 1) }); } }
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
      for (const s of order) { const o = s.side === O; const k = o ? co++ : cd++; const chase = this.state === 'LOOSE_REBOUND' && k < (o ? 2 : 3); if (chase) { s.tx = lx; s.tz = lz; s.sprint = 1; } else if (o && (s.spot === 0 || k >= maxO)) { s.tx = s.x * 0.5; s.tz = dir * (HOOP_Z - 9.5); s.sprint = 0.6; } else { const a = (s.spot - 2) * 0.62 + (o ? 0.25 : 0); const rad = o ? 1.95 : 1.7; s.tx = Math.sin(a) * rad * 1.15; s.tz = hz - dir * Math.cos(a) * rad; s.sprint = 0.7; } } return;
    }
    // Offense
    const act = this.front && this.state !== 'INBOUND'; for (const s of off) {
      let [x, out] = set[s.spot]; x *= this.flip; if (this.curSet === 'POST_UP' && s.spot === 4 && act) out = 1.5; const w = this.at(O, x, out); s.sprint = this.front ? 0.25 : 0.72; s.tx = w.x; s.tz = w.z;
      if (this.cutter?.s === s) { if (this.t > this.cutter.until || this.toHoop(s) < 1) this.cutter = null; else { s.tx = s.x * 0.25; s.tz = dir * (HOOP_Z - 0.8); s.sprint = 0.9; } }
    }
    if (this.state === 'INBOUND' && this.inb) { const n = this.inb; n.by.tx = n.x; n.by.tz = n.z; n.by.sprint = 0.9; const g = off[0] === n.by ? off[1] : off[0]; g.tx = clampN(n.x * 0.35 + (n.x < 0 ? 1.8 : -1.8), -5.5, 5.5); g.tz = clampN(n.z - Math.sign(n.z || 1) * (Math.abs(n.z) > HALF_L ? 3.6 : 1.6), -12, 12); g.sprint = 0.7; for (const s of off) if (s !== n.by && s !== g && Math.abs(n.z) > HALF_L) { s.tz = clampN(s.tz, -13, 13); } }
    if (this.passTo && this.state === 'PASSING') { this.passTo.tx = b.x; this.passTo.tz = b.z; const v = this.ball.linvel(); const left = Math.max(0, this.passT - this.stateT); this.passTo.tx = b.x + v.x * left; this.passTo.tz = b.z + v.z * left; this.passTo.sprint = 0.6; }
    if (h && this.state === 'DRIBBLING') {
      if (this.driving) { h.tx = Math.sign(h.x || this.flip) * 0.35; h.tz = dir * (HOOP_Z - 0.55); h.sprint = 1; } else if (!this.front) { h.tx = clampN(h.x * 0.6, -4, 4); h.tz = dir * (HOOP_Z - 8.4); h.sprint = this.setT ? 0.5 : 0.62 + (this.sim(O).tac.fastBreak - 50) * 0.004; }
      else {
        const t = this.setT; const big = off[4]; const home = this.at(O, set[h.spot][0] * this.flip, set[h.spot][1]); const sway = Math.sin(this.t * 0.9 + h.spot) * 1.1; h.tx = home.x + sway; h.tz = home.z; h.sprint = 0.2; if (h.spot > 2 && this.toHoop(h) < 4.5) { h.tx = h.x * 0.92; h.tz = h.z + dir * 0.25; }
        if ((this.curSet === 'FIVE_OUT' || this.curSet === 'HORNS') && h !== big) { const cyc = t % 7.5; const side = this.flip; if (cyc > 1 && cyc < 3) { big.tx = h.x + side * 0.95; big.tz = h.z + dir * 0.75; big.sprint = 0.6; } else if (cyc >= 3 && cyc < 5.4) { big.tx = side * 0.8; big.tz = dir * (HOOP_Z - 0.9); big.sprint = 0.85; if (cyc < 4.2) { h.tx = h.x + side * 2; h.tz = h.z + dir * 1.2; h.sprint = 0.6; } if (this.curSet === 'HORNS') { const pf = off[3]; pf.tx = -side * 1.2; pf.tz = dir * (HOOP_Z - 7.3); } } }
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
    const still = this.state === 'FREE_THROW' && this.ft?.flying; for (const s of this.slots) {
      const dx = s.tx - s.x, dz = s.tz - s.z; const d = Math.hypot(dx, dz); const top = (3.5 + this.r(s, A.SPD) * 0.0335) * fatigueSpeed(this.sim(s.side).stamina[s.idx]) * (s === this.hand && this.state === 'DRIBBLING' ? 0.93 : 1); const pace = top * (0.42 + 0.58 * (d > 3.2 ? Math.max(0.55, s.sprint) : s.sprint)); let v = Math.min(pace, d * 3.4); if (still) v = 0; if (d < 0.12) v = 0;
      const wx = d > 1e-4 ? (dx / d) * v : 0, wz = d > 1e-4 ? (dz / d) * v : 0; const ax = wx - s.vx, az = wz - s.vz; const am = Math.hypot(ax, az); const lim = 17 * DT; const f = am > lim ? lim / am : 1; const nx = s.vx + ax * f, nz = s.vz + az * f; if (s.vx * wx + s.vz * wz < -2 && Math.hypot(s.vx, s.vz) > 3 && this.rnd() < 0.05) this.events.push('squeak'); s.body.setLinvel({ x: nx, y: 0, z: nz }, true);
      const sp = Math.hypot(nx, nz); let want = s.face; const b = this.ballPos; if (s.pose === 'shoot' || s.pose === 'layup' || s.pose === 'dunk' || s.pose === 'ftready') want = Math.atan2(-s.x, this.hoop(s.side).z - s.z); else if (sp > 2.2 && (s.side === this.offense || sp > 4)) want = Math.atan2(nx, nz); else if (s === this.hand) want = Math.atan2(-s.x, this.hoop(s.side).z - s.z); else want = Math.atan2(b.x - s.x, b.z - s.z); let e = want - s.face; while (e > Math.PI) e -= Math.PI * 2; while (e < -Math.PI) e += Math.PI * 2; s.face += e * 0.16;
    }
  }
  /** Current jump height for drawing. */
  static lift(s: Slot) { if (s.jumpT < 0) return 0; const u = Math.min(1, s.jumpT / 0.62); return 4 * s.jump * u * (1 - u); }

  snapshot(): SimHudSnapshot { const on = (k: Side) => Array.from(this.sim(k).on); const st = (k: Side) => Array.from(this.sim(k).stamina, (v) => Math.round(v * 100)); return { state: this.state, half: this.half, clock: this.clock, shotClock: this.shotClock, score: [...this.score], fouls: [...this.fouls], bonus: [bonusState(this.fouls[1]), bonusState(this.fouls[0])], timeouts: [...this.timeouts], offense: this.offense, feed: this.feed.slice(0, 40), shots: this.shots, box: this.box, on: [on(0), on(1)], stamina: [st(0), st(1)], over: this.over, set: [this.sim(0).tac.off, this.sim(1).tac.off], def: [this.sim(0).tac.def, this.sim(1).tac.def], press: [...this.pressing], queued: [...this.queued], auto: [...this.autoSubs], hurt: [[...this.hurt[0]], [...this.hurt[1]]], pf: [Array.from(this.sim(0).pf), Array.from(this.sim(1).pf)] }; }
  dispose() { this.world.free(); }
}

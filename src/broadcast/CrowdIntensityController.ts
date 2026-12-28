/** The building. Louder, brighter and higher as the home team rolls; bigger homes echo longer. */
import { hub, sound } from './AudioHub';
export class CrowdIntensityController {
  private src: AudioBufferSourceNode | null = null; private readonly gain: GainNode; private readonly tone: BiquadFilterNode; private readonly verb: ConvolverNode; private readonly wet: GainNode; private n = 0; private chantAt = -99; private last = ''; private dead = false; private readonly ctx: AudioContext;
  /** How much of the building shows up. */
  private fill = 0.7;
  constructor() {
    const c = (this.ctx = hub.ctx!); this.gain = c.createGain(); this.tone = c.createBiquadFilter(); this.verb = c.createConvolver(); this.wet = c.createGain(); this.tone.type = 'lowpass'; this.tone.frequency.value = 1500; this.gain.gain.value = 0; this.wet.gain.value = 0.28; this.verb.buffer = hub.ir ?? hub.arenaIR(1.6); this.tone.connect(this.gain).connect(hub.bus('crowd')); this.gain.connect(this.verb).connect(this.wet).connect(hub.bus('crowd'));
  }
  setArenaProfile(rank: number, capacity: number, neutral = false) { this.fill = Math.min(1, 0.55 + Math.max(0, 130 - rank) / 260 + (neutral ? 0.12 : 0)); this.verb.buffer = hub.arenaIR(capacity > 15000 ? 2.3 : capacity > 8000 ? 1.8 : 1.3); }
  /** Returns false when the crowd recordings are missing, so the caller can keep its synthetic murmur. */
  async start(): Promise<boolean> { const b = await sound('crowd/murmur.ogg'); if (!b || this.dead) return false; this.src = this.ctx.createBufferSource(); this.src.buffer = b; this.src.loop = true; this.src.connect(this.tone); this.src.start(0, Math.random() * b.duration); this.updateMomentum(0, false); return true; }
  /** momentum runs from -1 (visitors on a run) to 1 (home team on a run). */
  updateMomentum(m: number, clutch: boolean) { const now = this.ctx.currentTime; const hot = Math.max(0, m); const g = Math.min(1, (0.34 + hot * 0.4 + (clutch ? 0.18 : 0)) * (0.6 + this.fill * 0.6)); this.gain.gain.setTargetAtTime(g, now, 0.7); this.tone.frequency.setTargetAtTime(1300 + hot * 2600 + (clutch ? 900 : 0), now, 0.7); this.src?.playbackRate.setTargetAtTime(0.98 + m * 0.045 + (clutch ? 0.03 : 0), now, 0.7); }
  private async one(name: string, level: number, rate = 1) { const b = await sound(`crowd/${name}.ogg`); if (!b || this.dead) return; const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; const g = this.ctx.createGain(); g.gain.value = level; s.connect(g).connect(hub.bus('crowd')); g.connect(this.verb); s.start(); }
  /** A deep three or a dunk brings more of the building out of its seats. */
  cheer(feet: number, home: boolean, big: boolean) { const lift = feet > 23.75 ? Math.min(0.35, (feet - 23.75) * 0.05) : 0; const v = (0.42 + lift + (big ? 0.32 : 0)) * (home ? 0.6 + this.fill * 0.6 : 0.26); void this.one(`cheer${home ? (big ? 2 + (this.n++ % 2) : this.n++ % 3) : 0}`, v, 0.94 + Math.random() * 0.12); }
  groan(level = 0.5) { void this.one(`groan${this.n++ % 3}`, level * this.fill, 0.95 + Math.random() * 0.1); } boo() { void this.one('boo0', 0.5 * this.fill, 0.96 + Math.random() * 0.08); }
  /** Chants need a reason and some rest between them. */
  chant(kind: 'defense' | 'letsgo' | 'clap', gameSec: number) { if (Math.abs(gameSec - this.chantAt) < 45 || (kind === this.last && Math.random() < 0.7)) return; this.chantAt = gameSec; this.last = kind; void this.one(`chant_${kind}`, 0.55 * this.fill, 0.97 + Math.random() * 0.06); }
  stop() { this.dead = true; const now = this.ctx.currentTime; this.gain.gain.setTargetAtTime(0, now, 0.25); try { this.src?.stop(now + 1.2); } catch { /* not started */ } }
}

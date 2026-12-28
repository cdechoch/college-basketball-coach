/** The announcers' mouth: a priority queue that stitches clips, ducks the building, and cuts chatter when a play breaks out. */
import { hub } from './AudioHub';
import { VoicePack } from './VoicePack';
import type { Call } from './commentary';
import type { Emotion, Network, Role } from './booths';
export interface Caption { role: Role | 'pa' | 'studio' | 'host' | 'caller' | 'coach'; text: string }
export interface Line { role: Caption['role']; text: string; emotion: Emotion; parts: Promise<AudioBuffer | null>[]; /** 3 calls a play, 2 follows it, 1 is analysis, 0 is filler. */ prio: 0 | 1 | 2 | 3; ttl: number; at?: () => void }
interface Queued extends Line { born: number }
export class BroadcastAudioManager {
  readonly pack: VoicePack; readonly shared: VoicePack; private readonly q: Queued[] = []; private playing: { prio: number; stop: () => void } | null = null; private readonly ctx: AudioContext; private closed = false; private readonly gain: GainNode; muted = false; onCaption: (c: Caption | null) => void = () => {}; private quietSince = performance.now();
  constructor(network: Network) { this.ctx = hub.ctx!; this.pack = new VoicePack(this.ctx, network.toLowerCase()); this.shared = new VoicePack(this.ctx, 'shared'); this.gain = this.ctx.createGain(); this.gain.connect(hub.bus('voice')); }
  async init(names: string[]) { const [a] = await Promise.all([this.pack.load(), this.shared.load(false)]); if (a) await this.pack.warm(names); return a; }
  /** Seconds since anyone last spoke. */
  get quiet() { return this.playing || this.q.length ? 0 : (performance.now() - this.quietSince) / 1000; } get speaking() { return !!this.playing; }
  /** Turns a stitched call into audio. */
  call(c: Call, prio: Line['prio'], ttl = 2.2, from: VoicePack = this.pack, role: Caption['role'] = 'pbp') { this.say({ role, text: c.text, emotion: c.emotion, prio, ttl, parts: c.clips.map(([g, id]) => from.get(g, id)) }); }
  say(l: Line) {
    if (this.closed || this.muted) return; const now = performance.now(); this.q.push({ ...l, born: now }); if (l.prio === 3) { for (let i = this.q.length - 1; i >= 0; i--) if (this.q[i].prio < 1) this.q.splice(i, 1); if (this.playing && this.playing.prio < 2) this.playing.stop(); }
    if (this.q.length > 5) this.q.sort((a, b) => b.prio - a.prio).length = 5; if (!this.playing) void this.pump();
  }
  private async pump() {
    if (this.playing || this.closed) return; let stopped = false; let cut: (() => void) | null = null; const now = performance.now(); for (let i = this.q.length - 1; i >= 0; i--) if (now - this.q[i].born > this.q[i].ttl * 1000) this.q.splice(i, 1);
    if (!this.q.length) { hub.duck(false); this.quietSince = now; this.onCaption(null); return; } const best = this.q.reduce((a, b) => (b.prio > a.prio || (b.prio === a.prio && b.born < a.born) ? b : a)); this.q.splice(this.q.indexOf(best), 1);
    this.playing = { prio: best.prio, stop: () => { stopped = true; cut?.(); } }; const bufs = (await Promise.all(best.parts)).filter((b): b is AudioBuffer => !!b);
    if (bufs.length && !stopped && !this.closed) { hub.duck(true); best.at?.(); this.onCaption({ role: best.role, text: best.text }); for (const b of bufs) { if (stopped || this.closed) break; await new Promise<void>((done) => { const s = this.ctx.createBufferSource(); const g = this.ctx.createGain(); s.buffer = b; s.connect(g).connect(this.gain); s.onended = () => done(); cut = () => { g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); try { s.stop(this.ctx.currentTime + 0.09); } catch { done(); } }; s.start(); setTimeout(done, b.duration * 1000 + 400); }); } }
    this.playing = null; if (!stopped && this.q.length) await new Promise((r) => setTimeout(r, best.prio === 3 ? 60 : 170)); void this.pump();
  }
  /** Drops everything waiting and anything mid-sentence. */
  hush() { this.q.length = 0; this.playing?.stop(); }
  close() { this.closed = true; this.hush(); hub.duck(false); this.onCaption(null); this.gain.disconnect(); }
}

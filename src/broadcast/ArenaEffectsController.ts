/** Horns are synthesized; the PA announcer is recorded and played through the ceiling. */
import { hub } from './AudioHub';
export class ArenaEffectsController {
  private readonly pa: GainNode; private readonly ctx: AudioContext;
  constructor() { const c = (this.ctx = hub.ctx!); this.pa = c.createGain(); const verb = c.createConvolver(); verb.buffer = hub.ir ?? hub.arenaIR(1.8); const dry = c.createGain(), wet = c.createGain(); dry.gain.value = 0.5; wet.gain.value = 0.75; this.pa.connect(dry).connect(hub.bus('pa')); this.pa.connect(verb).connect(wet).connect(hub.bus('pa')); }
  horn(kind: 'GAME' | 'SHOT_CLOCK' | 'SUB') {
    const c = this.ctx, now = c.currentTime; const len = kind === 'GAME' ? 1.5 : kind === 'SHOT_CLOCK' ? 0.9 : 0.5; const f = kind === 'SHOT_CLOCK' ? [340, 344.5, 510] : kind === 'SUB' ? [262, 330] : [138.6, 174.6, 207.7, 139.6]; const g = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'SHOT_CLOCK' ? 1900 : 1250;
    g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(kind === 'SUB' ? 0.09 : 0.16, now + 0.025); g.gain.setValueAtTime(kind === 'SUB' ? 0.09 : 0.16, now + len - 0.07); g.gain.exponentialRampToValueAtTime(0.0001, now + len); for (const x of f) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = x; o.connect(lp); o.start(now); o.stop(now + len); } lp.connect(g).connect(this.pa);
  }
  announce(b: AudioBuffer | null) { if (!b) return; const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = 0.96; s.connect(this.pa); s.start(); }
}

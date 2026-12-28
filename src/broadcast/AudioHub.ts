/** One audio context for the whole app, with a volume for each kind of sound. */
export type Bus = 'voice' | 'music' | 'crowd' | 'fx' | 'pa';
export interface Mix { master: number; voice: number; music: number; crowd: number; fx: number; menuMusic: boolean; commentary: boolean; captions: boolean; replays: boolean }
const KEY = 'cbb.audio'; const DEFAULT: Mix = { master: 0.8, voice: 1, music: 0.6, crowd: 0.7, fx: 0.7, menuMusic: true, commentary: true, captions: true, replays: true };
const LEVEL: Record<Bus, number> = { voice: 1.05, music: 0.5, crowd: 0.55, fx: 0.55, pa: 0.75 };
class AudioHub {
  ctx: AudioContext | null = null; mix: Mix = DEFAULT; private master!: GainNode; private buses = {} as Record<Bus, GainNode>; private ducks = {} as Record<Bus, GainNode>; private readonly subs = new Set<() => void>(); private readonly waiting: (() => void)[] = []; ir: AudioBuffer | null = null;
  constructor() { try { this.mix = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { /* defaults */ } }
  /** Browsers only allow sound after a click or key press. */
  unlock(): AudioContext | null {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return this.ctx; } if (typeof window === 'undefined') return null; const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!C) return null; const c = (this.ctx = new C({ latencyHint: 'interactive' }));
    this.master = c.createGain(); const lim = c.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.18; this.master.connect(lim).connect(c.destination);
    for (const b of Object.keys(LEVEL) as Bus[]) { this.buses[b] = c.createGain(); this.ducks[b] = c.createGain(); this.buses[b].connect(this.ducks[b]).connect(this.master); } this.apply(0); this.waiting.splice(0).forEach((f) => f()); return c;
  }
  onReady(f: () => void) { if (this.ctx) f(); else this.waiting.push(f); }
  bus(b: Bus): GainNode { return this.buses[b]; }
  private apply(t = 0.08) { if (!this.ctx) return; const now = this.ctx.currentTime; const set = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, now, Math.max(0.001, t)); set(this.master, this.mix.master); for (const b of Object.keys(LEVEL) as Bus[]) set(this.buses[b], LEVEL[b] * (b === 'pa' ? this.mix.fx : this.mix[b])); }
  set(p: Partial<Mix>) { this.mix = { ...this.mix, ...p }; this.apply(); try { localStorage.setItem(KEY, JSON.stringify(this.mix)); } catch { /* lasts for this visit */ } this.subs.forEach((f) => f()); }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  /** Pulls the building and the band down while someone is talking. */
  duck(on: boolean) { if (!this.ctx) return; const now = this.ctx.currentTime; const to = { crowd: on ? 0.42 : 1, music: on ? 0.34 : 1, pa: on ? 0.6 : 1 }; for (const b of ['crowd', 'music', 'pa'] as const) { const g = this.ducks[b].gain; g.cancelScheduledValues(now); g.setTargetAtTime(to[b], now, on ? 0.09 : 0.35); } }
  /** A synthetic arena: bigger buildings ring longer. */
  arenaIR(seconds: number): AudioBuffer { const c = this.ctx!; const n = Math.floor(c.sampleRate * seconds); const b = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const u = i / n; const k = 0.55 - u * 0.4; lp += ((Math.random() * 2 - 1) - lp) * k; d[i] = lp * Math.pow(1 - u, 2.6) * (i < 700 ? i / 700 : 1); } } return (this.ir = b); }
}
export const hub = new AudioHub();
const files = new Map<string, Promise<AudioBuffer | null>>();
/** Loads a file under public/audio once. Missing files resolve to null so the game plays on without them. */
export function sound(path: string): Promise<AudioBuffer | null> { let p = files.get(path); if (!p) { p = fetch(`${import.meta.env?.BASE_URL ?? './'}audio/${path}`).then(async (r) => (r.ok && !/html/.test(r.headers.get('content-type') ?? '') ? hub.ctx!.decodeAudioData(await r.arrayBuffer()) : null)).catch(() => null); files.set(path, p); if (files.size > 70) files.delete(files.keys().next().value!); } return p; }
export const audioJson = <T,>(path: string): Promise<T | null> => fetch(`${import.meta.env?.BASE_URL ?? './'}audio/${path}`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<T>) : null)).catch(() => null);

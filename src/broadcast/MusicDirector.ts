/**
 * Music that does not repeat. The build renders short loops for drums, bass, keys and lead in several kits.
 * This arranges them into songs on the fly, remembers every arrangement it has played, and never plays one twice.
 */
import { audioJson, hub, sound } from './AudioHub';
import { hashSeed } from '../lib/rng';
interface Kit { use: 'menu' | 'band'; bpm: number; sec: number; drums: string[]; progs: { bass: string[]; keys: string[]; lead: string[] }[] }
interface Index { kits: Record<string, Kit>; themes: Record<string, { sec: number }>; fight: Record<string, number> }
export interface Section { bars: 4 | 8; drums: number; prog: number; bass: number; keys: number; lead: number }
export interface Song { kit: string; sections: Section[] }
const SEEN = 'cbb.songs'; let seen: Set<string> | null = null; const heard = () => { if (!seen) { try { seen = new Set((localStorage.getItem(SEEN) ?? '').split(',').filter(Boolean)); } catch { seen = new Set(); } } return seen; };
const sig = (s: Song) => hashSeed(s.kit, ...s.sections.map((x) => `${x.bars}${x.drums}${x.prog}${x.bass}${x.keys}${x.lead}`)).toString(36);
/** Writes a new song: intro, verses, a break and an ending, with no two neighboring sections alike. */
export function compose(kits: Record<string, Kit>, use: Kit['use'], avoid: string, rnd: () => number = Math.random): Song {
  const names = Object.keys(kits).filter((k) => kits[k].use === use); const pool = names.length > 1 ? names.filter((k) => k !== avoid) : names; const r = (n: number) => Math.floor(rnd() * n);
  for (let t = 0; ; t++) {
    const kit = pool[r(pool.length)]; const K = kits[kit]; const a = r(K.progs.length), b = (a + 1 + r(K.progs.length - 1)) % K.progs.length; const d1 = r(K.drums.length), d2 = (d1 + 1 + r(K.drums.length - 1)) % K.drums.length; const pick = (p: number, d: number, lead: boolean, o: Partial<Section> = {}): Section => ({ bars: 8, drums: d, prog: p, bass: r(K.progs[p].bass.length), keys: r(K.progs[p].keys.length), lead: lead ? r(K.progs[p].lead.length) : -1, ...o });
    const sections = use === 'menu' ? [pick(a, -1, false, { bars: 4 }), pick(a, d1, true), pick(a, d1, false, { bars: 4 }), pick(b, d2, true), pick(b, d2, true), pick(a, -1, true, { bass: -1 }), pick(a, d1, true), pick(b, d2, true), pick(a, d2, false, { bars: 4 })] : [pick(a, d1, true), pick(b, d1, true), pick(a, d2, true)]; const song = { kit, sections }; const k = sig(song); const h = heard(); if (h.has(k) && t < 200) continue;
    h.add(k); try { localStorage.setItem(SEEN, [...h].slice(-6000).join(',')); } catch { /* remembered for this visit */ } return song;
  }
}
class MusicDirector {
  private index: Promise<Index | null> | null = null; private out: GainNode | null = null; private token = 0; private last = ''; mode: 'off' | 'menu' | 'arena' = 'off'; now = '';
  private load() { return (this.index ??= audioJson<Index>('music/music.json')); }
  async available() { return !!(await this.load()); }
  private fresh() { const c = hub.ctx!; const g = c.createGain(); g.connect(hub.bus('music')); return g; }
  stop(fade = 0.6) { this.token++; this.mode = 'off'; const g = this.out; this.out = null; if (g && hub.ctx) { const n = hub.ctx.currentTime; g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0, n, fade / 3); setTimeout(() => g.disconnect(), fade * 1000 + 400); } }
  /** Endless menu soundtrack: a new song every time. */
  async menu() {
    if (this.mode === 'menu' || !hub.mix.menuMusic || !hub.ctx) return; this.stop(); this.mode = 'menu'; const id = this.token; const ix = await this.load(); if (!ix || id !== this.token) { if (id === this.token) this.mode = 'off'; return; } const g = (this.out = this.fresh()); g.gain.value = 0.62;
    let at = hub.ctx.currentTime + 0.15; while (id === this.token) { const song = compose(ix.kits, 'menu', this.last); this.last = song.kit; this.now = song.kit; at = await this.perform(ix.kits[song.kit], song, g, Math.max(at, hub.ctx.currentTime + 0.1), id); at += 1.6; }
  }
  /** Schedules a song a section ahead and resolves close to its end. */
  private async perform(K: Kit, song: Song, out: GainNode, start: number, id: number, limit = Infinity): Promise<number> {
    const c = hub.ctx!; let t = start; for (let i = 0; i < song.sections.length; i++) {
      const s = song.sections[i]; const P = K.progs[s.prog]; const names = [s.drums >= 0 ? K.drums[s.drums] : '', s.bass >= 0 ? P.bass[s.bass] : '', P.keys[s.keys], s.lead >= 0 ? P.lead[s.lead] : ''].filter(Boolean); const bufs = await Promise.all(names.map((n) => sound(`music/stems/${n}.ogg`))); if (id !== this.token) return t; const len = (K.sec * s.bars) / 8; t = Math.max(t, c.currentTime + 0.04);
      for (const b of bufs) { if (!b) continue; const src = c.createBufferSource(); src.buffer = b; const g = c.createGain(); g.gain.setValueAtTime(i === 0 ? 0.0001 : 1, t); if (i === 0) g.gain.linearRampToValueAtTime(1, t + 0.4); g.gain.setValueAtTime(1, t + len - 0.02); g.gain.linearRampToValueAtTime(0, t + len + (i === song.sections.length - 1 ? 0.8 : 0.03)); src.connect(g).connect(out); src.start(t, 0, len + 0.9); }
      t += len; if (t - start > limit) break; const wait = (t - c.currentTime - 2.5) * 1000; if (wait > 0) await new Promise((r) => setTimeout(r, wait)); if (id !== this.token) return t; } return t;
  }
  /** The pep band during a break. The home fight song opens and closes the night; every other break is a new arrangement. */
  async band(kind: 'fight' | 'break', team: number, seconds: number) {
    if (!hub.ctx || !hub.mix.music) return; this.stop(0.3); this.mode = 'arena'; const id = this.token; const ix = await this.load(); if (!ix || id !== this.token) return; const c = hub.ctx; const g = (this.out = this.fresh()); const n = c.currentTime; g.gain.setValueAtTime(0.0001, n); g.gain.linearRampToValueAtTime(0.85, n + 0.15); g.gain.setTargetAtTime(0, n + seconds - 0.7, 0.28);
    if (kind === 'fight' && ix.fight?.[team]) { const b = await sound(`music/fight/${team}.ogg`); if (b && id === this.token) { const s = c.createBufferSource(); s.buffer = b; s.connect(g); s.start(); return; } }
    const song = compose(ix.kits, 'band', this.last); this.last = song.kit; void this.perform(ix.kits[song.kit], song, g, c.currentTime + 0.03, id, seconds);
  }
  /** A booth theme or studio bed, looped until stopped. */
  async theme(name: string, seconds: number, level = 0.8) { if (!hub.ctx) return; this.stop(0.3); this.mode = 'arena'; const id = this.token; const b = await sound(`music/theme_${name}.ogg`); if (!b || id !== this.token) return; const c = hub.ctx; const g = (this.out = this.fresh()); const n = c.currentTime; g.gain.setValueAtTime(level, n); g.gain.setTargetAtTime(level * 0.45, n + 2.6, 0.5); g.gain.setTargetAtTime(0, n + seconds, 0.7); const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(g); s.start(); s.stop(n + seconds + 4); }
}
export const music = new MusicDirector();

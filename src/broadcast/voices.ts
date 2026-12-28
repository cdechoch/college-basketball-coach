/** Two ways to speak a brand-new sentence: your own Python server, or the voice model running in this browser. */
import { hub } from './AudioHub';
import type { CommentaryEvent, ServerReply } from './schema';
import type { Emotion } from './booths';
/** speed, pitch, loudness, seconds of silence for "..." */
export const PROSODY: Record<Emotion, [number, number, number, number]> = { CALM: [1, 1, 0.92, 0.24], ANALYTICAL: [1.05, 0.99, 0.95, 0.2], LIVE: [1.12, 1.02, 1, 0.16], HYPE: [1.18, 1.05, 1.1, 0.2], BUZZER_BEATER: [1.22, 1.09, 1.2, 0.34], UPSET_SHOCK: [1.17, 1.08, 1.15, 0.3], HUSHED: [0.95, 0.98, 0.82, 0.3] };

export type LocalState = 'off' | 'loading' | 'ready' | 'failed'; const WANT = 'cbb.localvoice'; export const MODEL_MB = 92;
class LocalVoice {
  state: LocalState = 'off'; bytes = 0; message = ''; private w: Worker | null = null; private id = 0; private readonly jobs = new Map<number, (b: AudioBuffer | null) => void>(); private readonly subs = new Set<() => void>(); private busy = 0;
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; }; private ping() { this.subs.forEach((f) => f()); } get version() { return `${this.state}${this.bytes}`; }
  get wanted() { try { return localStorage.getItem(WANT) === '1'; } catch { return false; } }
  async load() {
    if (this.state === 'loading' || this.state === 'ready') return; this.state = 'loading'; this.ping();
    try { const { default: W } = await import('./localVoice.worker.ts?worker'); this.w = new W(); this.w.onmessage = (e) => this.got(e.data); this.w.onerror = (e) => this.got({ type: 'failed', message: e.message }); this.w.postMessage({ type: 'load' }); } catch (e) { this.got({ type: 'failed', message: (e as Error).message }); }
  }
  private got(m: { type: string; bytes?: number; message?: string; id?: number; pcm?: Float32Array<ArrayBuffer>; rate?: number }) {
    if (m.type === 'progress') { const b = Math.round(m.bytes! / 1e6); if (b === this.bytes) return; this.bytes = b; } else if (m.type === 'ready') { this.state = 'ready'; try { localStorage.setItem(WANT, '1'); } catch { /* asks again next visit */ } } else if (m.type === 'failed') { this.state = 'failed'; this.message = m.message ?? ''; } else if (m.type === 'audio') { this.busy--; const f = this.jobs.get(m.id!); this.jobs.delete(m.id!); if (!f) return; if (!m.pcm || !hub.ctx) return f(null); const b = hub.ctx.createBuffer(1, m.pcm.length, m.rate!); b.copyToChannel(m.pcm, 0); return f(b); } this.ping();
  }
  off() { this.w?.terminate(); this.w = null; this.state = 'off'; this.jobs.forEach((f) => f(null)); this.jobs.clear(); this.busy = 0; try { localStorage.removeItem(WANT); } catch { /* nothing stored */ } this.ping(); }
  /** Refuses work while two sentences are already waiting, so talk never falls far behind play. */
  get free() { return this.state === 'ready' && this.busy < 2; }
  say(text: string, voice: string, emotion: Emotion): Promise<AudioBuffer | null> { if (!this.w || this.state !== 'ready') return Promise.resolve(null); const id = ++this.id; this.busy++; const [speed, pitch] = PROSODY[emotion]; this.w.postMessage({ type: 'say', id, text: text.replace(/\b[A-Z]{2,}\b/g, (w) => w[0] + w.slice(1).toLowerCase()), voice, speed: speed / pitch }); return new Promise((r) => this.jobs.set(id, r)); }
}
export const localVoice = new LocalVoice();

const URL_KEY = 'cbb.live.url'; export type LinkState = 'off' | 'connecting' | 'live' | 'down';
/** Socket to server/app.py. Drops back to recorded lines whenever it is not there. */
class LiveLink {
  state: LinkState = 'off'; engine = ''; private ws: WebSocket | null = null; private tries = 0; private timer = 0; private readonly wait = new Map<number, (r: ServerReply | null) => void>(); private readonly subs = new Set<() => void>();
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; }; private set(s: LinkState) { this.state = s; this.subs.forEach((f) => f()); }
  get url() { try { return localStorage.getItem(URL_KEY) ?? ''; } catch { return ''; } }
  get http() { return this.url.replace(/^ws/, 'http').replace(/\/ws\/commentary$/, ''); }
  connect(url = this.url) {
    clearTimeout(this.timer); if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; } try { if (url) localStorage.setItem(URL_KEY, url); else localStorage.removeItem(URL_KEY); } catch { /* lasts for this visit */ } if (!url) { this.set('off'); return; } this.set('connecting');
    try { const ws = (this.ws = new WebSocket(url)); ws.onopen = () => { this.tries = 0; }; ws.onmessage = (e) => { const m = JSON.parse(e.data as string) as ServerReply & { hello?: string }; if (m.hello) { this.engine = m.hello; this.set('live'); return; } this.wait.get(m.event_id)?.(m); this.wait.delete(m.event_id); }; ws.onclose = () => { this.ws = null; this.wait.forEach((f) => f(null)); this.wait.clear(); this.set('down'); if (this.tries++ < 5) this.timer = window.setTimeout(() => this.connect(url), 1500 * 2 ** this.tries); }; ws.onerror = () => ws.close(); } catch { this.set('down'); }
  }
  ask(ev: CommentaryEvent, ms = 9000): Promise<ServerReply | null> { if (this.state !== 'live' || !this.ws) return Promise.resolve(null); this.ws.send(JSON.stringify(ev)); return new Promise((r) => { this.wait.set(ev.event_id, r); setTimeout(() => { if (this.wait.delete(ev.event_id)) r(null); }, ms); }); }
  async post<T>(path: string, body: unknown): Promise<T | null> { if (this.state !== 'live') return null; try { const c = new AbortController(); const t = setTimeout(() => c.abort(), 45000); const r = await fetch(this.http + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }); clearTimeout(t); return r.ok ? ((await r.json()) as T) : null; } catch { return null; } }
}
export const liveLink = new LiveLink();
export async function fromBase64(b: string): Promise<AudioBuffer | null> { try { const s = atob(b); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return await hub.ctx!.decodeAudioData(a.buffer); } catch { return null; } }

/**
 * Recorded lines. Each pack is one download holding many small Ogg files end to end, with a byte index.
 * Player surnames come from a much larger pack that is read a few kilobytes at a time.
 */
/** offset, bytes, seconds, transcript */
export type Row = [number, number, number, string?]; export type PackGroup = Record<string, Row>;
interface Manifest { version: number; packs: Record<string, { bytes: number; clips: Record<string, PackGroup> }> }
const root = () => `${import.meta.env?.BASE_URL ?? './'}audio/voice/`;
let manifest: Promise<Manifest | null> | null = null;
export const loadManifest = () => (manifest ??= fetch(`${root()}manifest.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<Manifest>) : null)).catch(() => null));

export class VoicePack {
  private raw: ArrayBuffer | null = null; private clips: Record<string, PackGroup> = {}; private names: PackGroup = {}; private readonly buf = new Map<string, Promise<AudioBuffer | null>>();
  constructor(private readonly ctx: BaseAudioContext, readonly id: string) {}
  get ready() { return !!this.raw; } groups() { return this.clips; } hasName(n: string) { return !!this.names[n]; }
  async load(withNames = true): Promise<boolean> {
    const m = await loadManifest(); const p = m?.packs[this.id]; if (!p) return false; const [r, n] = await Promise.all([fetch(`${root()}${this.id}.pack`), withNames ? fetch(`${root()}names_${this.id}.json`).then((x) => (x.ok ? x.json() : {})).catch(() => ({})) : {}]); if (!r.ok) return false; this.raw = await r.arrayBuffer(); this.clips = p.clips; this.names = n as PackGroup; return true;
  }
  /** Fetches and decodes tonight's surnames before the tip. */
  async warm(names: string[]) { await Promise.all(names.filter((n) => this.names[n]).map((n) => this.get('name', n))); }
  get(group: string, id: string): Promise<AudioBuffer | null> {
    const k = `${group}:${id}`; let b = this.buf.get(k); if (!b) { b = this.decode(group, id).catch(() => null); this.buf.set(k, b); if (this.buf.size > 500) this.buf.delete(this.buf.keys().next().value!); } return b;
  }
  private async decode(group: string, id: string): Promise<AudioBuffer | null> {
    if (group === 'name') { const r = this.names[id]; if (!r) return null; const x = await fetch(`${root()}names_${this.id}.pack`, { headers: { Range: `bytes=${r[0]}-${r[0] + r[1] - 1}` } }); if (!x.ok) return null; const a = await x.arrayBuffer(); return this.ctx.decodeAudioData(x.status === 206 ? a : a.slice(r[0], r[0] + r[1])); }
    const r = this.clips[group]?.[id]; if (!r || !this.raw) return null; return this.ctx.decodeAudioData(this.raw.slice(r[0], r[0] + r[1]));
  }
}

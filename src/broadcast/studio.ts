/** Studio segments: halftime and postgame reports, the Selection Sunday reveal and the late-night call-in show. */
import { TEAMS } from '../data/loader';
import { hub } from './AudioHub';
import { music } from './MusicDirector';
import { VoicePack } from './VoicePack';
import { fromBase64, liveLink, localVoice } from './voices';
export interface Step { key: string; text: string; parts?: [string, string][]; audio?: Promise<AudioBuffer | null>; hold?: number; who?: string; /** Speaks a line written during this career. */ voice?: string }
let pack: VoicePack | null = null; let loading: Promise<boolean> | null = null;
export async function studioPack(): Promise<VoicePack | null> { if (!hub.unlock()) return null; if (!pack) { pack = new VoicePack(hub.ctx!, 'shared'); loading = pack.load(false); } return (await loading) ? pack : null; }
const count: Record<string, number> = {};
/** One recorded studio line. Walks through a group before using any line again. */
export async function clip(group: string, key: string, who?: string): Promise<Step> { const p = await studioPack(); const g = p?.groups()[group]; if (!g) return { key, text: '', who }; const ids = Object.keys(g); const id = ids[(count[group] = (count[group] ?? Math.floor(Math.random() * ids.length)) + 1) % ids.length]; return { key, text: g[id][3] ?? '', parts: [[group, id]], who }; }
export async function withSchool(s: Step, tid: number): Promise<Step> { return { ...s, text: `${s.text} ${TEAMS[tid].name}.`, parts: [...(s.parts ?? []), ['school', String(tid)]] }; }

const WOMEN = new Set('Rhonda,Marlene,Carla,Denise,Yvonne,Lorraine,Tammy,Bev,Jo Ann,Farrah,Patrice,Dottie,Geri,Iris,Shanice,Nadine,Roz,Trina,Paulette,Hazel,Lucille,Annette,Mimi,Winnie'.split(',')); const sum = (t: string) => [...t].reduce((a, c) => a + c.charCodeAt(0), 0);
/** Turns lines written by the game into steps with a voice for each speaker. */
export const talkSteps = (lines: [string, string][]): Step[] => lines.map(([who, text], i) => ({ key: `talk:${i}`, who, text, hold: 0.25, voice: who === 'Host' ? 'am_michael' : WOMEN.has(who) ? ['af_heart', 'af_bella'][sum(who) % 2] : ['am_puck', 'am_fenrir'][sum(who) % 2] }));
/** The voice built into the phone or computer, for people who have not loaded the better one. */
function deviceSay(text: string, who: string): Promise<boolean> {
  if (typeof speechSynthesis === 'undefined' || !hub.mix.master || !hub.mix.voice) return Promise.resolve(false); const all = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)); if (!all.length) return Promise.resolve(false);
  return new Promise((done) => { const u = new SpeechSynthesisUtterance(text); const h = sum(who); const us = all.filter((v) => /US/i.test(v.lang)); const list = us.length ? us : all; u.voice = list[who === 'Host' ? 0 : h % list.length]; u.pitch = who === 'Host' ? 0.9 : WOMEN.has(who) ? 1.15 + (h % 3) * 0.08 : 0.75 + (h % 4) * 0.08; u.rate = 1 + (h % 3) * 0.05; u.volume = Math.min(1, hub.mix.master * hub.mix.voice); let over = false; const end = (ok: boolean) => { if (!over) { over = true; clearTimeout(t); done(ok); } }; const t = setTimeout(() => { speechSynthesis.cancel(); end(true); }, 4000 + text.length * 110); u.onend = () => end(true); u.onerror = () => end(false); speechSynthesis.speak(u); });
}

/** Plays steps in order over a soft bed. Every step fires even with no audio, so shows also work silently. */
export class StudioPlayer {
  private id = 0; private src: AudioBufferSourceNode | null = null; playing = false;
  async run(steps: Step[], o: { onStep: (s: Step, i: number) => void; onDone: () => void; bed?: string; wait?: (s: Step) => Promise<void> }) {
    const me = ++this.id; this.playing = true; const ahead = new Map<number, Promise<AudioBuffer | null>>(); const p = await studioPack(); if (o.bed && hub.ctx) void music.theme(o.bed, 600, 0.55);
    for (let i = 0; i < steps.length && me === this.id; i++) { const s = steps[i]; o.onStep(s, i); const bufs = await Promise.all([...(s.parts ?? []).map(([g, k]) => p?.get(g, k) ?? null), ...(s.audio ? [s.audio] : [])]); const w = o.wait?.(s); let spoke = false; hub.duck(true); if (s.voice && me === this.id) { const b = await (ahead.get(i) ?? localVoice.say(s.text, s.voice, 'ANALYTICAL')); if (b) bufs.push(b); const nx = steps[i + 1]; if (nx?.voice && localVoice.state === 'ready') ahead.set(i + 1, localVoice.say(nx.text, nx.voice, 'ANALYTICAL')); } for (const b of bufs) if (b && me === this.id) { spoke = true; await this.play(b); } if (!spoke && s.voice && me === this.id) spoke = await deviceSay(s.text, s.who ?? ''); if (me !== this.id) break; if (!spoke) await new Promise((r) => setTimeout(r, Math.min(6000, 1200 + s.text.length * 45))); hub.duck(false); await w; if (me === this.id) await new Promise((r) => setTimeout(r, (s.hold ?? 0.35) * 1000)); }
    if (me === this.id) { this.playing = false; if (o.bed) music.stop(1); o.onDone(); }
  }
  private play(b: AudioBuffer) { return new Promise<void>((done) => { const c = hub.ctx!; const s = (this.src = c.createBufferSource()); s.buffer = b; s.connect(hub.bus('voice')); s.onended = () => done(); s.start(); setTimeout(done, b.duration * 1000 + 500); }); }
  stop() { this.id++; this.playing = false; if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); try { this.src?.stop(); } catch { /* already done */ } hub.duck(false); music.stop(0.5); }
}

// ------------------------------------------------------------------ reports
export interface ReportFacts { kind: 'HALFTIME_REPORT' | 'POSTGAME_RECAP'; network: string; home: { name: string; score: number }; away: { name: string; score: number }; upset: boolean; plays: { play_id: string; clock: string; desc: string; player: string; stat_line: string }[] }
export interface LiveCue { play_id: string; start_sec: number; duration_sec: number; narration: string; lower_third_title: string; lower_third_stat: string }
/** Asks the server for a voiced recap; null means use the recorded one. */
export async function liveRecap(f: ReportFacts): Promise<{ audio: AudioBuffer; cues: LiveCue[]; headline: string } | null> { const r = await liveLink.post<{ intro_headline: string; audio_base64: string; cues: LiveCue[] }>('/api/recap', { segment_type: f.kind, network: f.network, home_team: f.home, away_team: f.away, top_plays: f.plays }); if (!r?.audio_base64) return null; const a = await fromBase64(r.audio_base64); return a ? { audio: a, cues: r.cues, headline: r.intro_headline } : null; }
export async function recordedRecap(f: ReportFacts): Promise<Step[]> {
  const gap = Math.abs(f.home.score - f.away.score); const half = f.kind === 'HALFTIME_REPORT'; const intro = half ? (gap >= 14 ? 'HT_INTRO_BLOWOUT' : gap <= 6 ? 'HT_INTRO_CLOSE' : 'HT_INTRO_MID') : f.upset ? 'PG_INTRO_UPSET' : gap <= 7 ? 'PG_INTRO_CLOSE' : 'PG_INTRO_EASY'; const out: Step[] = [await clip(`studio.${intro}`, 'intro')]; const fresh = freshLine(f); if (fresh) out.push(fresh); for (const p of f.plays) out.push({ ...(await clip('studio.HT_PLAY', `play:${p.play_id}`)), hold: 0.2 }); if (!half) out.push(await clip('studio.PG_STAR', 'star')); out.push(await clip(half ? 'studio.HT_OUTRO' : 'studio.PG_OUTRO', 'outro')); return out;
}

// ------------------------------------------------------------ call-in radio
export type Lang = 'en' | 'es' | 'fr' | 'pt'; export const LANGS: [Lang, string][] = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['pt', 'Português']];
export interface RadioFacts { language: Lang; school: string; record: string; tournament_result: string; recruiting_class_rank: number; hot_seat_level: 'LOW' | 'MEDIUM' | 'HIGH'; mood: 'GREAT' | 'GOOD' | 'MID' | 'BAD'; topic?: 'RECRUIT' | 'PORTAL' }
export async function radioShow(f: RadioFacts): Promise<{ steps: Step[]; banner: string; delta: number }> {
  const live = await liveLink.post<{ show_banner: string; fan_approval_delta: number; turns: { role: string; speaker_label: string; line: string }[]; audio_base64: string }>('/api/dynasty-radio', f); const delta = { GREAT: 4, GOOD: 2, MID: 0, BAD: -3 }[f.mood];
  if (live?.audio_base64) { const a = fromBase64(live.audio_base64); return { banner: live.show_banner, delta: Math.max(-5, Math.min(5, live.fan_approval_delta)), steps: [{ key: 'live', text: live.turns.map((t) => `${t.speaker_label}: ${t.line}`).join('\n'), audio: a }] }; }
  const show = f.language === 'en' ? 'radio' : `radio_${f.language}`; const calls = f.language === 'en' && f.topic ? [f.mood, f.topic] : [f.mood]; const steps: Step[] = [await clip(`${show}.host.OPEN`, 'host', 'Host')]; for (const c of calls) steps.push(await clip(`${show}.caller.${c}`, 'caller', 'Caller')); steps.push(await clip(f.language === 'en' ? `radio.host.${f.mood === 'GREAT' ? 'GOOD' : f.mood}` : `${show}.host.ANY`, 'host', 'Host'), await clip(`${show}.coach.${f.mood}`, 'coach', 'Coach'), await clip(`${show}.host.CLOSE`, 'host', 'Host')); return { steps, banner: 'The Late Shift, call-in', delta };
}

// -------------------------------------------------------- Selection Sunday
export interface SelectionFacts { school: string; regions: { region: string; team: string; tid: number; record: string }[]; lastIn: { team: string; tid: number } | null; firstOut: { team: string; tid: number } | null; upset: { team: string; tid: number; seed: number; opponent: string } | null; you: { in: boolean; seed: number | null; region: string | null; nit: boolean } }
interface SelCue { cue: string; region: string | null; start_sec: number; duration_sec: number; narration: string }
/** Step keys: intro, region:<name>, bubble, you, outro. The page turns with them. */
export async function selectionShow(f: SelectionFacts): Promise<Step[]> {
  const live = await liveLink.post<{ audio_base64: string; cues: SelCue[] }>('/api/selection-sunday', { user_school: f.school, regions: f.regions.map(({ region, team, record }) => ({ region, one_seed: team, record })), last_team_in: f.lastIn?.team ?? null, first_team_out: f.firstOut?.team ?? null, upset_watch: f.upset ? { team: f.upset.team, seed: f.upset.seed, opponent: f.upset.opponent } : null, user_result: { in_field: f.you.in, seed: f.you.seed, region: f.you.region, nit: f.you.nit } });
  if (live?.audio_base64 && hub.ctx) { const all = await fromBase64(live.audio_base64); if (all) return live.cues.map((c) => ({ key: c.region ? `region:${c.region}` : c.cue.toLowerCase(), text: c.narration, audio: Promise.resolve(slice(all, c.start_sec, c.duration_sec)), hold: 0.3 })); }
  const g = (k: string, key: string) => clip(`studio.SEL_${k}`, key); const out: Step[] = [{ ...(await g('INTRO', 'intro')), hold: 0.8 }];
  for (const r of f.regions) { out.push({ ...(await withSchool(await g(r.region.toUpperCase(), `region:${r.region}`), r.tid)), hold: 0.9 }); out.push({ ...(await g('LOOK', `region:${r.region}`)), hold: 2.4 }); }
  if (f.lastIn) out.push(await withSchool(await g('LASTIN', 'bubble'), f.lastIn.tid)); if (f.firstOut) out.push(await withSchool(await g('FIRSTOUT', 'bubble'), f.firstOut.tid)); if (f.upset) out.push(await withSchool(await g('CINDERELLA', 'bubble'), f.upset.tid));
  out.push({ ...(await g(f.you.in ? 'YOU_IN' : 'YOU_OUT', 'you')), hold: 0.8 }, await g('NIT', 'you'), await g('CROWN', 'you'), await g('OUTRO', 'outro')); return out;
}
function slice(b: AudioBuffer, at: number, len: number): AudioBuffer { const a = Math.min(b.length - 1, Math.floor(at * b.sampleRate)); const n = Math.max(1, Math.min(b.length - a, Math.floor(len * b.sampleRate))); const o = hub.ctx!.createBuffer(b.numberOfChannels, n, b.sampleRate); for (let c = 0; c < b.numberOfChannels; c++) o.copyToChannel(b.getChannelData(c).subarray(a, a + n), c); return o; }

const FACT = { lead: ['{w} has it, {a} to {b}', '{a} to {b}, {w} in front', 'The number is {a} to {b}, and it belongs to {w}', '{w} leads {l}, {a} to {b}'], final: ['{w} beats {l}, {a} to {b}', 'Your final is {w} {a}, {l} {b}', '{a} to {b}, and {w} walks off with it', '{l} goes home with {b}. {w} goes home with {a}'], star: ['{p} has been the best player on the floor, {s}', 'Nobody has had an answer for {p}, {s}', 'The stat line belongs to {p}, {s}', 'Keep an eye on {p}, {s}', 'It starts with {p}, {s}'] };
/** With the in-browser voice on, one line read from tonight's actual numbers. */
export function freshLine(f: ReportFacts): Step | null {
  if (localVoice.state !== 'ready') return null; const w = f.home.score >= f.away.score ? f.home : f.away; const l = w === f.home ? f.away : f.home; const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]; const star = f.plays.find((p) => p.stat_line); const fill = (t: string) => t.replace('{w}', w.name).replace('{l}', l.name).replace('{a}', String(w.score)).replace('{b}', String(l.score)).replace('{p}', star?.player ?? '').replace('{s}', star?.stat_line ?? ''); const text = `${fill(pick(f.kind === 'HALFTIME_REPORT' ? FACT.lead : FACT.final))}.${star ? ` ${fill(pick(FACT.star))}.` : ''}`; return { key: 'facts', text, audio: localVoice.say(text, 'af_heart', 'CALM') };
}

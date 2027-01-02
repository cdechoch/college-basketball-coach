/** Bundled data plus user imports. Everything that enters the game passes a check here first. */
import teamsJson from './teams365.json';
import arenasJson from './arenas.json';
import { POSITIONS, type ConferenceInfo, type Pos, type RecruitRow, type RecruitsFile, type RosterRow, type RostersFile, type SeasonFile, type TeamInfo, type TeamsFile } from './types';
import { generateRoster } from './generator';
import { BASE, HEIGHT, WEIGHT, fitOvr } from '../sim/ratings';
import { Rng, hashSeed } from '../lib/rng';

const file = teamsJson as unknown as TeamsFile;
/** What arenas.json can say about a home court: a better name, its Wikipedia page, a photo (a Commons file, or a link to the school's own), or facts when there is no page. */
export interface ArenaEntry { name?: string; page?: string; photo?: { file?: string; src?: string; by?: string; link?: string }; text?: string; url?: string; source?: string; capacity?: number; opened?: string }
export const ARENAS: Record<string, ArenaEntry> = Object.fromEntries(Object.entries(arenasJson as Record<string, string | ArenaEntry>).map(([k, v]) => [k, typeof v === 'string' ? { page: v } : v]));
export const TEAMS: TeamInfo[] = file.teams.map((t) => (ARENAS[t.espn]?.name ? { ...t, arena: ARENAS[t.espn].name! } : t));
export const CONFS: ConferenceInfo[] = file.conferences.filter((c) => file.teams.some((t) => t.conf === c.id));
export const CONF = new Map(CONFS.map((c) => [c.id, c]));
export const DATA_SEASON = file.season;
export const SOURCE = file.source;
export const AS_OF = file.asOf;

const KEY_R = 'cbb.import.rosters', KEY_P = 'cbb.import.recruits';
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/** Names of everyone on the rosters a new career would use. */
export async function rosterNames(): Promise<string[]> { const base = ((await import('./rosters.json')).default as unknown as RostersFile).rosters; const mine = read(KEY_R) as Record<string, RosterRow[]> | null; return TEAMS.flatMap((t) => (mine?.[t.id] ?? base[t.id] ?? []).map((r) => r[0])); }
/** `name` gives invented players a name by school and roster spot. */
export async function loadRosters(real: boolean, seed: number, name?: (tid: number, i: number) => string): Promise<RosterRow[][]> {
  const made = (t: TeamInfo) => generateRoster(t, seed, name && ((i) => name(t.id, i))); if (!real) return TEAMS.map(made);
  const base = ((await import('./rosters.json')).default as unknown as RostersFile).rosters; const mine = read(KEY_R) as Record<string, RosterRow[]> | null;
  return TEAMS.map((t) => { const r = mine?.[t.id] ?? base[t.id] ?? []; return r.length >= 8 ? r : [...r, ...made(t).slice(0, 13 - r.length)]; });
}
export async function loadSeason(): Promise<SeasonFile> { return (await import('./season.json')).default as unknown as SeasonFile; }
/** First and last bundled recruiting class, and where they came from. */
export const REAL_CLASSES = [2027, 2029]; export const RECRUIT_NOTE = 'Recruit rankings from ESPN, January 2, 2027.';
/** Your imported prospects if there are any, otherwise the bundled classes in rank order. */
export async function loadRecruits(): Promise<RecruitRow[]> {
  const mine = read(KEY_P) as RecruitRow[] | null; if (mine) return mine; const f = (await import('./recruits.json')).default as unknown as RecruitsFile; const school = new Map(TEAMS.map((t) => [t.espn, t.name]));
  return Object.entries(f.classes).flatMap(([c, rows]) => rows.map(([name, pos, home, ht, wt, stars, to, dad], i): RecruitRow => ({ class: Number(c), name, pos, stars: stars as 3, home, rank: i + 1, ...(ht ? { ht } : {}), ...(wt ? { wt } : {}), ...(school.has(to) ? { committed: school.get(to)! } : {}), ...(dad && school.has(dad[1]) ? { father: { name: dad[0], school: school.get(dad[1])!, from: dad[2], to: dad[3] } } : {}) })));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = new Map<string, TeamInfo>(); for (const t of TEAMS) for (const k of [t.name, t.short, t.abbr, `${t.name} ${t.mascot}`]) if (!byName.has(norm(k))) byName.set(norm(k), t);
export const findTeam = (s: string) => byName.get(norm(s));

export interface ImportReport { ok: boolean; message: string }
interface LooseRow { team?: string; name?: string; pos?: string; num?: number; ht?: number | string; wt?: number; yr?: number | string; home?: string; rating?: number; ratings?: number[]; pot?: string; stats?: number[] }
const YR: Record<string, number> = { fr: 1, so: 2, jr: 3, sr: 4, gr: 4, freshman: 1, sophomore: 2, junior: 3, senior: 4 };
const inches = (v: unknown) => { const m = String(v ?? '').match(/(\d)\D+(\d{1,2})/); return m ? Number(m[1]) * 12 + Number(m[2]) : Number(v) || 0; };

/** Accepts the bundled rosters.json shape, or a flat list of {team, name, pos, ht, wt, yr, home, rating}. */
export function importRosters(json: unknown): ImportReport {
  const out: Record<string, RosterRow[]> = {}; let n = 0; const missed = new Set<string>();
  const j = json as { rosters?: RosterRow[][]; players?: LooseRow[] } | LooseRow[];
  if (!Array.isArray(j) && Array.isArray(j?.rosters)) { j.rosters.forEach((r, i) => { const good = (r ?? []).filter((p) => Array.isArray(p) && typeof p[0] === 'string' && POSITIONS.includes(p[1]) && /^\d{38}$/.test(p[7])); if (good.length && TEAMS[i]) { out[i] = good.slice(0, 13); n += out[i].length; } }); }
  else {
    const rows = Array.isArray(j) ? j : j?.players; if (!Array.isArray(rows)) return { ok: false, message: 'Expected a "rosters" table or a list of players.' };
    for (const p of rows) {
      const t = p.team && findTeam(p.team); if (!t) { if (p.team) missed.add(p.team); continue; } if (!p.name) continue;
      const raw = String(p.pos ?? 'SG').toUpperCase(); const pos = (POSITIONS.includes(raw as Pos) ? raw : raw === 'G' ? 'SG' : raw === 'F' ? 'PF' : 'SG') as Pos; const rng = new Rng(hashSeed(t.id, p.name));
      const r = p.ratings?.length === 19 ? p.ratings : fitOvr(BASE[pos].map((b) => b + rng.norm() * 5), pos, Math.max(40, Math.min(97, p.rating ?? 67.5 + t.rating * 0.52)));
      const list = (out[t.id] ??= []); if (list.length >= 13) continue;
      list.push([p.name, pos, p.num ?? rng.int(0, 55), inches(p.ht) || Math.round(HEIGHT[pos]), Number(p.wt) || WEIGHT[pos], typeof p.yr === 'string' ? YR[p.yr.toLowerCase()] ?? 1 : p.yr ?? 1, p.home ?? '', r.map((x) => String(Math.min(99, Math.round(x))).padStart(2, '0')).join(''), p.pot ? Math.max(0, 'FDCBA'.indexOf(p.pot)) : 2, p.stats?.length === 17 ? p.stats : 0]); n++;
    }
  }
  if (!n) return { ok: false, message: `No players matched a Division I team.${missed.size ? ` Unknown teams: ${[...missed].slice(0, 5).join(', ')}` : ''}` };
  if (!write(KEY_R, out)) return { ok: false, message: 'This browser has no storage room for the file.' };
  return { ok: true, message: `${n} players loaded for ${Object.keys(out).length} teams. New careers will use them.${missed.size ? ` Skipped ${missed.size} unknown team names.` : ''}` };
}
export function importRecruits(json: unknown): ImportReport {
  const rows = (Array.isArray(json) ? json : (json as { recruits?: unknown[] })?.recruits) as RecruitRow[] | undefined; if (!Array.isArray(rows)) return { ok: false, message: 'Expected a list of recruits.' };
  const good = rows.filter((r) => r && r.name && r.class > 2026 && POSITIONS.includes(r.pos) && r.stars >= 1 && r.stars <= 5).map((r) => ({ ...r, home: r.home ?? '' }));
  if (!good.length) return { ok: false, message: 'No valid rows. Each needs class, name, pos and stars.' };
  if (!write(KEY_P, good)) return { ok: false, message: 'This browser has no storage room for the file.' };
  return { ok: true, message: `${good.length} recruits loaded. New careers will use them.` };
}
export const clearImports = () => { write(KEY_R, null); write(KEY_P, null); };
export const importStatus = () => ({ rosters: Object.keys(read(KEY_R) ?? {}).length, recruits: (read(KEY_P) ?? []).length });

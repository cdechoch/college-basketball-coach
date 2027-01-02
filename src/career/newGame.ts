import { DATA_SEASON, TEAMS, loadRecruits, loadRosters, loadSeason, rosterNames } from '../data/loader';
import { personName } from '../data/generator';
import { STAT_N, type GameRow, type RosterRow } from '../data/types';
import { ovrOf } from '../sim/ratings';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { dayOf, earlySigning, label, titleDay, weekOf } from './calendar';
import { freshCoach, makeAssistant, setGoals } from './coach';
import { handOver, realCoachNames } from './coaches';
import { freshName, intlTaken, rosterName, skipList } from './names';
import { nextPhase, playDay } from './advance';
import { dirty, poll, rankTeams, record } from './league';
import { mail } from './mail';
import { media } from './media';
import { autoPortal } from './offseason';
import { upgrade } from './save';
import { applyMembership } from './realign';
import { fillBoxes, freshBox, seedBoxes } from './teamStats';
import { notYetHere, seat } from './prospects';
import { inherit, nationalSignings, weeklyHours } from './recruiting';
import { recruitAsk } from './nil';
import { recruit } from './recruiting';
import { autoDepth } from './roster';
import { randomTactics } from './tactics';
import type { AttrKey, GameState, Player, Rules, TeamState } from './types';

export interface NewGameOptions { path: 'career' | 'open'; start: 'today' | 'tipoff' | 'next'; name: string; age: number; alma: string; attrs: Record<AttrKey, number>; tid: number; rules: Rules; seed?: number; now?: Date }
const splitRatings = (s: string) => s.match(/../g)!.map(Number);
export function toPlayer(row: RosterRow, id: number, season: number, stats: boolean): Player { const r = splitRatings(row[7]); const st = new Array(STAT_N).fill(0); if (stats && Array.isArray(row[9])) row[9].forEach((v, i) => (st[i] = i === 2 ? v * 60 : v)); const ovr = ovrOf(r, row[1]); return { id, name: row[0], pos: row[1], num: row[2], ht: Math.round(row[3]), wt: Math.round(row[4]), yr: row[5], rs: 0, home: row[6], r, ovr, pot: row[8], stars: ovr >= 80 ? 4 : ovr >= 71 ? 3 : 2, joined: row[10] ? season : season - row[5] + 1, via: row[10] ? 'PORTAL' : 'HS', floor: 0, st, hist: [], drill: 0 }; }

export async function createGame(o: NewGameOptions, progress?: (msg: string, pct: number) => void | Promise<void>): Promise<GameState> {
  const say = async (m: string, p: number) => { await progress?.(m, p); }; const seed = o.seed ?? (Date.now() ^ (Math.random() * 1e9)) >>> 0; await say('Loading 365 rosters', 0.05);
  const recruits = o.rules.realRecruits ?? o.rules.realRosters ? await loadRecruits() : []; const real = [o.name, ...realCoachNames(), ...recruits.map((r) => r.name), ...(o.rules.realRosters ? await rosterNames() : [])]; const names = { from: 1, n: 0, skip: skipList(real), intl: intlTaken(real), world: 1 }; const nameOf = { seed, names } as GameState;
  const rosters = await loadRosters(o.rules.realRosters, seed, rosterName(seed, names.skip)); const file = await loadSeason(); const season = DATA_SEASON; const live = o.start !== 'tipoff'; let id = 1;
  const teams: TeamState[] = TEAMS.map((t, i) => { const rng = new Rng(hashSeed(seed, 'coach', i)); return { prestige: t.prestige, coach: personName(rng), coachRating: Math.round(clamp(24 + t.prestige * 0.66 + rng.norm() * 7, 18, 96)), coachYears: rng.int(0, 9), tactics: randomTactics(rng), roster: rosters[i].slice(0, 13).map((r) => toPlayer(r, id++, season, live && o.rules.realRosters)), w: 0, l: 0, cw: 0, cl: 0, streak: 0, srs: 0, sos: 0, rpi: 0.5, net: 0, resume: 0, quad: [[0, 0], [0, 0], [0, 0], [0, 0]], hist: [] }; });
  for (const t of teams) while (t.roster.length < 13) { const src = t.roster[t.roster.length - 1]; t.roster.push({ ...src, id: id++, name: freshName(nameOf), r: src.r.map((v) => Math.max(30, v - 5)), ovr: src.ovr - 5, st: new Array(STAT_N).fill(0), hist: [], num: 40 + (id % 10) }); }
  const srng = new Rng(hashSeed(seed, 'myStaff')); const lvl = 26 + TEAMS[o.tid].prestige * 0.45;
  const s: GameState = { v: 1, id: `${Date.now().toString(36)}${(seed % 1679616).toString(36)}`, seed, created: new Date().toISOString(), saved: '', path: o.path, start: o.start, rules: o.rules, season, day: 0, phase: 'season', uid: o.tid, nextId: 100000, coach: freshCoach(o.name.trim() || 'Coach', o.age, o.alma, { ...o.attrs }), staff: [0, 1, 2].map((k) => makeAssistant(srng, 90000 + k, lvl, freshName(nameOf))), pool: [], teams, games: [], others: file.others, hours: 0, week: 0, board: {}, commits: [], signed: {}, campDays: 3, nil: { total: 0, roster: 0, recruiting: 0, spentRoster: 0, spentRecruiting: 0, lines: [], split: 55, support: 0 }, off: null, jobs: [], fired: false, ap: [], apPrev: [], mail: [], confT: [], ncaa: null, nit: null, nonconf: [], mte: null, focus: 0, honors: [], awards: null, shows: [], dataThrough: -1, names, prospects: seat(o.rules.realRosters ? notYetHere(recruits, teams.flatMap((t) => t.roster.filter((p) => p.yr === 1))) : recruits) };
  applyMembership(null); upgrade(s); teams[o.tid].coach = o.name; dirty();
  const asOf = dayOf(season, new Date(`${file.asOf}T12:00:00`)); s.dataThrough = live ? asOf : -1;
  s.games = (file.games as GameRow[]).filter((g) => live || (g[1] < 1000 && g[2] < 1000)).map((g) => ({ d: g[0], h: g[1], a: g[2], n: (g[3] & 1) as 0 | 1, c: ((g[3] >> 1) & 1) as 0 | 1, t: 0 as const, ...(live && g.length > 5 ? { hs: g[4], as: g[5], real: 1 as const } : {}) }));
  if (o.start === 'tipoff') {
    inherit(s); autoDepth(teams[o.tid].roster); s.phase = 'preseason'; s.hours = weeklyHours(s) * 2; rankTeams(s); poll(s); setGoals(s); welcome(s); await say('Ready', 1); return s;
  }
  await say(`Booking real results through ${file.asOf}`, 0.2); for (const g of s.games) if (g.hs != null) record(s, g); if (file.stats) seedBoxes(teams, file.stats); else { for (const t of teams) delete t.bx; fillBoxes(s); } for (const t of teams) t.bx ??= freshBox(); const h = s.coach; s.day = asOf + 1;
  // Early signing already happened for everyone, including the staff you inherit.
  s.day = Math.max(s.day, 0); if (s.day > earlySigning(season)[1]) { nationalSignings(s, 0.92, true); for (const [rid, t] of Object.entries(s.signed)) if (t === o.tid) s.commits.push({ id: +rid, cost: recruitAsk(s, recruit(s, +rid)), season }); }
  rankTeams(s); poll(s); s.hours = weeklyHours(s); s.week = weekOf(s.day);
  const today = o.start === 'today' ? dayOf(season, o.now ?? new Date()) : titleDay(season) + 1; let k = 0;
  while (s.phase === 'season' && s.day < today && k++ < 400) { playDay(s); if (k % 12 === 0) await say(o.start === 'next' ? `Playing out ${label(season)}` : 'Catching up to today', 0.25 + Math.min(0.5, (s.day / 160) * 0.5)); }
  if (o.start === 'today' && s.phase === 'season') { handOver(s, teams[o.tid].w, teams[o.tid].l); Object.assign(h, { w: 0, l: 0, xp: 0, security: 60, bids: 0, tourneyWins: 0, finalFours: 0, titles: 0, confTitles: 0, hist: [] }); s.mail = []; s.media = undefined; media(s); autoDepth(teams[o.tid].roster); setGoals(s); s.board = {}; welcome(s); await say('Ready', 1); return s; }
  const mine = teams[o.tid].hist[teams[o.tid].hist.length - 1]; if (mine) handOver(s, mine[1], mine[2]);
  if (o.start === 'next') {
    await say('Running the offseason', 0.8); s.fired = false; let g = 0; while (s.phase !== 'camps' && g++ < 12) { if (s.phase === 'portal') autoPortal(s); nextPhase(s); }
  }
  Object.assign(h, { w: 0, l: 0, xp: 0, security: 60, bids: 0, tourneyWins: 0, finalFours: 0, titles: 0, confTitles: 0, hist: [], attrs: { ...o.attrs }, age: o.age }); s.fired = false; s.mail = []; s.media!.posts = []; s.honors.forEach((x) => delete x.you); s.hours = weeklyHours(s) * 2; autoDepth(s.teams[o.tid].roster); welcome(s); await say('Ready', 1); return s;
}
function welcome(s: GameState) {
  const T = TEAMS[s.uid]; const t = s.teams[s.uid];
  mail(s, 'Compliance', 'One page, please read it', `Rosters hold 13 scholarships. NIL is points, not dollars: one pool, split between keeping your players and signing new ones, and it empties at tipoff. You get five in-person visits per recruit, two scouting games and three home visits.`, 'fun');
  mail(s, 'Athletic director', `Welcome to ${T.name}`, s.start === 'today' ? `You take over at ${t.w}-${t.l} (${t.cw}-${t.cl} in the league), NET ${t.net}. The roster, the results and the schedule are what they are today. What happens next is yours.` : `The ${T.mascot} open ${label(s.season)} with you in charge. ${s.phase === 'camps' ? 'High school camps are first. Start there.' : 'Tipoff is close. Set your rotation and go.'}`, 'ad');
}

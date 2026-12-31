/** Head coach growth, athletic director goals, assistants and the coaching carousel. */
import { CONF, TEAMS } from '../data/loader';
import { personName } from '../data/generator';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { confTeams, dirty, isEligible, standings, teamStrength } from './league';
import { mail } from './mail';
import { makeTrainer } from './injuries';
import { story, teamVars } from './media';
import { invalidateTiers, tierOf } from './nil';
import { autoDepth } from './roster';
import { baseInterest, recruit } from './recruiting';
import { randomTactics } from './tactics';
import { label } from './calendar';
import { ageOf, coachById, coachingYear, headOf, homecoming, isRealCoach, moveOffice, release, restock, seat, shortlist } from './coaches';
import { freshName, trainerName } from './names';
import { ATTR_KEYS, type Assistant, type AttrKey, type Coach, type CoachRec, type ExitWhy, type GameState, type Goal, type JobOpening } from './types';

export const ATTR_INFO: Record<AttrKey, [string, string]> = { training: ['Training', 'Bigger offseason jumps for every player'], offense: ['Offense', 'Cleaner looks in every set'], defense: ['Defense', 'Tighter contests and fewer open threes'], discipline: ['Discipline', 'Fewer fouls and turnovers'], scouting: ['Scouting', 'More weekly hours and sharper film'], charisma: ['Charisma', 'Recruits warm up faster. At A, returning players ask for 5 fewer points'] };
export const upgradeCost = (v: number) => (v < 45 ? 1 : v < 60 ? 2 : v < 74 ? 3 : v < 86 ? 4 : 6);
export function upgrade(c: Coach, k: AttrKey): boolean { const cost = upgradeCost(c.attrs[k]); if (c.xp < cost || c.attrs[k] >= 99) return false; c.xp -= cost; c.attrs[k]++; return true; }
export const coachOverall = (c: Coach) => ATTR_KEYS.reduce((a, k) => a + c.attrs[k], 0) / 6;
export const freshCoach = (name: string, age: number, alma: string, attrs: Record<AttrKey, number>): Coach => ({ name, age, alma, attrs, xp: 0, w: 0, l: 0, bids: 0, tourneyWins: 0, finalFours: 0, titles: 0, confTitles: 0, security: 60, goals: [], hist: [] });

export function makeAssistant(rng: Rng, id: number, level: number, name: string): Assistant { const v = () => Math.round(clamp(level + rng.norm() * 13, 12, 98)); void personName(rng); const a = { id, name, training: v(), scouting: v(), charisma: v(), medical: v(), need: 0 }; a.need = Math.round(clamp((a.training + a.scouting + a.charisma) / 3 - 14, 5, 90)); return a; }
export function hirePool(s: GameState): Assistant[] { const rng = new Rng(hashSeed(s.seed, 'staff', s.season, s.uid)); const base = 24 + s.teams[s.uid].prestige * 0.5; return [...homecoming(s), ...Array.from({ length: 10 }, (_, i) => makeAssistant(rng, s.nextId++, base + (i < 3 ? 16 : i < 6 ? 4 : -6), freshName(s)))]; }

/** Head athletic trainers you can hire each spring. */
export function trainerPool(s: GameState): Assistant[] { const rng = new Rng(hashSeed(s.seed, 'trainers', s.season, s.uid)); const base = 26 + s.teams[s.uid].prestige * 0.5; return Array.from({ length: 4 }, (_, i) => makeTrainer(rng, s.season * 100 + 80000000 + i, (void personName(rng), trainerName(s, s.season, i)), base + [18, 6, -2, -14][i])); }

export function setGoals(s: GameState) {
  const t = s.teams[s.uid]; const conf = TEAMS[s.uid].conf; const ids = confTeams(conf); const rank = ids.map((i) => [teamStrength(s.teams[i]), i]).sort((a, b) => b[0] - a[0]).findIndex((x) => x[1] === s.uid) + 1; const pct = 1 - (rank - 1) / Math.max(1, ids.length - 1); const wins = Math.round(9 + pct * 11 + Math.max(0, t.prestige - 60) * 0.06); const tier = tierOf(s, s.uid);
  const g: Goal[] = [{ id: 'wins', text: `Win ${wins} games`, done: false, xp: 6 }, { id: 'conf', text: `Finish in the top ${Math.min(ids.length - 1, rank + 1)} of the ${CONF.get(conf)!.name}`, done: false, xp: 6 }];
  if (tier === 3) g.push({ id: 'sweet', text: 'Reach the Sweet 16', done: false, xp: 10 }); else if (t.prestige >= 68 && isEligible(s.uid, s.season)) g.push({ id: 'bid', text: 'Make the NCAA Tournament', done: false, xp: 10 }); else if (t.prestige >= 54 && isEligible(s.uid, s.season)) g.push({ id: 'post', text: 'Earn an NCAA, NIT or Crown bid', done: false, xp: 9 }); else g.push({ id: 'ctwin', text: 'Win a conference tournament game', done: false, xp: 7 });
  const st = tier === 3 ? 4 : tier === 2 ? 3 : 2; g.push({ id: `sign${st}`, text: `Sign a ${st}-star recruit or better`, done: false, xp: 6 }); s.coach.goals = g;
}
/** Marks goals at season's end and moves the AD's patience. Returns XP earned. */
export function gradeGoals(s: GameState): number {
  const t = s.teams[s.uid]; const place = standings(s, TEAMS[s.uid].conf).indexOf(s.uid) + 1; let xp = 0; const won = (r: number) => s.ncaa?.games.some((g) => g.round === r && g.hs != null && (g.hs > g.as! ? g.a : g.b) === s.uid); const bid = !!s.ncaa?.field.some((f) => f.tid === s.uid);
  for (const g of s.coach.goals) {
    const n = Number(g.text.match(/\d+/)?.[0] ?? 0); g.done = g.id === 'wins' ? t.w >= n : g.id === 'conf' ? place <= n : g.id === 'sweet' ? !!won(2) : g.id === 'bid' ? bid : g.id === 'post' ? bid || !!s.nit?.field.includes(s.uid) || !!s.crown?.field.includes(s.uid) : g.id === 'ctwin' ? s.games.some((x) => x.t === 1 && x.hs != null && (x.hs > x.as! ? x.h : x.a) === s.uid) : g.id.startsWith('sign') ? s.commits.some((c) => c.season === s.season && recruit(s, c.id).stars >= Number(g.id.slice(4))) : g.done;
    g.failed = !g.done; if (g.done) xp += g.xp;
  }
  const hit = s.coach.goals.filter((g) => g.done).length; s.coach.security = clamp(s.coach.security + (hit - 1.7) * 13 + (won(6) ? 40 : won(4) ? 20 : 0), 0, 100); return xp;
}

/** Openings around the country. You can only take a job that ranks you first. */
export function buildCarousel(s: GameState) {
  const rng = new Rng(hashSeed(s.seed, 'jobs', s.season)); const you = coachOverall(s.coach); const last = s.coach.hist[s.coach.hist.length - 1]; const heat = last ? (last.w / Math.max(1, last.w + last.l) - 0.5) * 22 + (/champion/i.test(last.note) ? 12 : /Final Four|Elite/.test(last.note) ? 9 : /Sweet/.test(last.note) ? 6 : /NCAA/.test(last.note) ? 4 : 0) : 0; const jobs: JobOpening[] = [];
  newFaces(s); const field = (tid: number, n: number): JobOpening['list'] => shortlist(s, tid, rng, n).map(({ c, grade }) => ({ name: c.name, grade, cid: c.id }));
  s.teams.forEach((t, tid) => {
    if (tid === s.uid) return; t.coachYears++; const h = t.hist[t.hist.length - 1]; const exp = 0.42 + (t.prestige - 40) * 0.0035; const win = h ? h[1] / Math.max(1, h[1] + h[2]) : 0.5; const c = headOf(s, tid); const age = c ? ageOf(s, c) : 50;
    // Winning coaches with years left mostly stay put; past 66 the odds of a goodbye climb every spring.
    const old = Math.max(0, age - 66) * 0.045; const calm = win > exp + 0.12 && age < 63 ? 0.45 : 1; const odds = (0.05 + Math.max(0, exp - win) * 0.7 + (t.coachYears > 14 ? 0.08 : 0)) * calm; const settled = t.coachYears < 2 && win > 0.25; if (!rng.chance((settled ? 0 : odds) + old)) return; const good = win > exp + 0.04; if (good && age < 58) return;
    const why: ExitWhy = good || age > 65 && (settled || rng.chance(0.8)) ? 'retired' : 'change'; const list = field(tid, 4); list.push({ name: s.coach.name, grade: Math.round(you + heat), you: true }); list.sort((a, b) => b.grade - a.grade); jobs.push({ tid, rank: list.findIndex((x) => x.you) + 1, list, why });
  });
  if (s.fired) { const pool = rng.shuffle(TEAMS.filter((t) => t.id !== s.uid && s.teams[t.id].prestige < Math.max(38, s.teams[s.uid].prestige - 8)).map((t) => t.id)); for (const tid of pool) { if (jobs.filter((j) => j.rank === 1).length >= 4) break; if (jobs.some((j) => j.tid === tid)) continue; jobs.push({ tid, rank: 1, list: [{ name: s.coach.name, grade: Math.round(you + heat), you: true }, ...field(tid, 1).map((x) => ({ ...x, grade: Math.round(you + heat - 3) }))], why: 'change' }); } }
  s.jobs = jobs.sort((a, b) => s.teams[b.tid].prestige - s.teams[a.tid].prestige);
}
/** Former players who start coaching this spring. */
function newFaces(s: GameState) {
  for (const { c, home } of coachingYear(s)) { const pl = c.pl!; const v = { player: c.name, team: TEAMS[pl.t].name, t: c.t >= 0 ? TEAMS[c.t].name : TEAMS[pl.t].name, m: TEAMS[pl.t].mascot, pos: POS_WORD[pl.pos], y: label(pl.b), n: pl.gp ? (pl.pts / pl.gp).toFixed(1) : '0.0' };
    if (c.r === 'F') mail(s, c.name, 'Looking for a way in', `Coach, I want to do what you do. I would start at the bottom and I would rather start there with you. I will be on your list when you set the staff.`, 'team', '/offseason'); else if (pl.me) mail(s, 'Coaching office', `${c.name} is a coach now`, `Your old ${v.pos} has joined the bench at ${v.t}. He starts next season.`, 'fun');
    if (pl.me || pl.ovr >= 86 || (home && s.teams[pl.t].prestige >= 78)) story(s, home ? 'comeHome' : 'newCoach', v, [c.t >= 0 ? c.t : pl.t], 'coaches', !!pl.me); }
}
export const POS_WORD: Record<string, string> = { PG: 'point guard', SG: 'guard', SF: 'wing', PF: 'forward', C: 'center' };
const near = (s: GameState, tid: number) => s.teams[tid].prestige >= 66 || TEAMS[tid].conf === TEAMS[s.uid].conf;
function sayGone(s: GameState, tid: number, why: ExitWhy) {
  const c = headOf(s, tid); const t = s.teams[tid]; const mine = c?.pl?.me || c?.aide; if (why === 'left' || !(near(s, tid) || mine)) return; const h = t.hist[t.hist.length - 1]; const v = { ...teamVars(s, tid), r: h ? `${h[1]}-${h[2]}` : 'the season', coach: t.coach, yrs: Math.max(1, t.coachYears), seasons: t.coachYears > 1 ? `${t.coachYears} seasons` : 'one season' };
  const lost = h && h[1] < h[2]; story(s, why === 'retired' ? 'retires' : lost && !isRealCoach(c) ? 'fired' : 'change', v, [tid], 'coaches', t.prestige >= 82 || !!mine);
}
function sayHired(s: GameState, tid: number, c: CoachRec, from: number, was: CoachRec['r']) {
  const mine = c.pl?.me || c.aide; const t = s.teams[tid]; if (!(near(s, tid) || mine)) return; const h = t.hist[t.hist.length - 1]; const v = { ...teamVars(s, tid), r: h ? `${h[1]}-${h[2]}` : 'nobody knows what', coach: c.name, o: from >= 0 ? TEAMS[from].name : 'his last job', pos: c.pl ? POS_WORD[c.pl.pos] : 'player', y: c.pl ? label(c.pl.b) : '', age: ageOf(s, c) };
  const k = c.pl?.t === tid ? 'homeHire' : c.alma === tid ? 'almaHire' : from >= 0 ? 'poached' : isRealCoach(c) ? 'hiredReal' : was === 'A' ? 'promoted' : 'hired'; story(s, k, v, from >= 0 ? [tid, from] : [tid], 'coaches', t.prestige >= 82 || !!mine);
  if (mine) mail(s, 'Coaching office', `${c.name} gets the ${TEAMS[tid].short} job`, `${c.pl?.me ? `Your former ${POS_WORD[c.pl.pos]}` : 'Your former assistant'} is the new head coach at ${TEAMS[tid].name}. Your coaching tree is on the Program page.`, 'fun', '/program');
}
/** Seats a coach in each open chair. A sitting coach who moves up leaves a chair of his own, so the line keeps going until an assistant or a man between jobs takes the last one. */
function runMarket(s: GameState, open: { tid: number; list: JobOpening['list'] }[], rng: Rng) {
  const moved = new Set<number>(); const line = [...open]; let guard = 0;
  while (line.length && guard++ < 1500) {
    const j = line.shift()!; const pick = j.list.map((x) => ({ c: coachById(s, x.cid), grade: x.grade })).find((x) => x.c && !moved.has(x.c.id) && x.c.r !== 'R'); const got = (pick as { c: CoachRec; grade: number } | undefined) ?? shortlist(s, j.tid, rng, 1, moved)[0]; if (!got) continue;
    const was = got.c.r; const from = seat(s, got.c, j.tid, got.grade); moved.add(got.c.id); s.teams[j.tid].tactics = randomTactics(rng); dirty(j.tid); sayHired(s, j.tid, got.c, from, was); if (from >= 0) line.push({ tid: from, list: [] });
  }
}
export function fillOpenings(s: GameState) {
  const rng = new Rng(hashSeed(s.seed, 'fill', s.season)); const jobs = s.jobs.filter((j) => j.tid !== s.uid); for (const j of jobs) { const why = j.why ?? 'change'; sayGone(s, j.tid, why); release(s, j.tid, why); }
  runMarket(s, jobs.map((j) => ({ tid: j.tid, list: j.list.filter((x) => !x.you) })), rng); restock(s);
}
export function takeJob(s: GameState, tid: number) {
  const rng = new Rng(hashSeed(s.seed, 'move', s.season)); const old = s.uid; const o = s.teams[old]; const keep = o.tactics; const why = s.jobs.find((j) => j.tid === tid)?.why ?? 'change'; release(s, tid, why); for (const p of o.roster) { delete p.spot; delete p.min; }
  s.uid = tid; s.jobs = s.jobs.filter((j) => j.tid !== tid); s.teams[tid].coach = s.coach.name; s.teams[tid].tactics = keep; s.commits = []; s.fired = false; moveOffice(s, tid); runMarket(s, [{ tid: old, list: [] }], rng); s.coach.security = 65; s.trainer = makeTrainer(rng, s.nextId++, freshName(s), 26 + s.teams[tid].prestige * 0.45); if (s.media) s.media.fans = 58;
  for (const [id, sg] of Object.entries(s.signed)) if (sg === tid && Math.floor(+id / 10000) === s.season) s.commits.push({ id: +id, cost: 0, season: s.season });
  for (const [id, b] of Object.entries(s.board)) { const r = recruit(s, +id); b.interest = clamp(baseInterest(s, r) * 0.6 + b.interest * 0.4, 0, 90); b.offer = null; b.floor = 100; }
  dirty(); invalidateTiers(); autoDepth(s.teams[tid].roster); mail(s, 'Athletic director', `Welcome to ${TEAMS[tid].name}`, `Glad to have you. The keys to ${TEAMS[tid].arena || 'the gym'} are on your desk, along with a list of people who want a word. ${label(s.season + 1)} starts now.`, 'job');
}

/** The clock: daily games, postseason bookkeeping and phase changes. */
import { CONF, CONFS, TEAMS } from '../data/loader';
import { STAT } from '../data/types';
import { BOX, playGame } from '../sim/HeadlessGame';
import { MTES, buildSchedule, nextEventGames, type SchedGame } from '../sim/SeasonEngine';
import { ROUNDS, buildBracket, buildConfTourney, buildCrown, buildNit, finalFourSite, selectField, selectPost, settle } from '../sim/TournamentEngine';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { ncaaDays, selectionDay, titleDay, weekday, weekOf, dayOf, label } from './calendar';
import { bookSeason } from './coaches';
import { buildCarousel, fillOpenings, gradeGoals, hirePool, setGoals } from './coach';
import { confTeams, dirty, gameSeed, isEligible, mergeBox, per, poll, rankTeams, reb, record, rememberBox, simGame, simTeam, standings, teamGames } from './league';
import { funMail, mail } from './mail';
import { gameInjuries, healUp, practiceInjuries } from './injuries';
import { dailyMedia, media, pollMedia, post as tweet, story, teamVars } from './media';
import { closeSeason, noteGame, radioWeek, storyDay } from './stories';
import { announceRealign, finishRealign, startRealign } from './realign';
import { pcsaOn } from './transfers';
import { autoPortal, departures, fitOffers, lateSignings, openBudget, resolveRetention, rollover, runTraining } from './offseason';
import { invalidateTiers } from './nil';
import { recruit, recruitingWeek, weeklyHours } from './recruiting';
import { bookTeams } from './teamStats';
import { ATTR_KEYS, type Game, type GameState, type HeldGame, type Phase, type TourneyGame } from './types';
import { ovrOf, A } from '../sim/ratings';

export interface LiveResult { hs: number; as: number; ot: number; box: Int32Array }
export const userGame = (s: GameState): Game | undefined => (s.phase === 'season' ? s.games.find((g) => g.d === s.day && g.hs == null && (g.h === s.uid || g.a === s.uid)) : undefined);
export const nextUserGame = (s: GameState): Game | undefined => s.games.find((g) => g.hs == null && g.d >= s.day && (g.h === s.uid || g.a === s.uid));

type Tourney = 1 | 2 | 3 | 5;
function post(s: GameState, tg: TourneyGame, t: Tourney, cf?: string, home = false) { if (tg.a < 0 || tg.b < 0) return; const swap = home && tg.sb < tg.sa; s.games.push({ d: tg.d, h: swap ? tg.b : tg.a, a: swap ? tg.a : tg.b, n: home ? 0 : 1, c: 0, t, ev: tg.label, tg: tg.id, ...(cf ? { cf } : {}) }); }

/** Results of games you watched or simmed early. They save with the career, so a refresh keeps them, and are booked when their day is played. */
export const holdLive = (s: GameState, g: Game, r: LiveResult) => { s.held = [...(s.held ?? []).filter((x) => x.d === g.d && (x.h !== g.h || x.a !== g.a)), { d: g.d, h: g.h, a: g.a, hs: r.hs, as: r.as, ot: r.ot, box: Array.from(r.box) }]; };
export const heldLive = (s: GameState, g: Game): HeldGame | undefined => (g.hs == null ? s.held?.find((x) => x.d === g.d && x.h === g.h && x.a === g.a) : undefined);

// ------------------------------------------------- playing tournament games
/** Conference tournaments, the NCAA Tournament, the NIT and the Crown. Early-season events are not on this list. */
export const isPost = (g: { t: number }) => g.t === 1 || g.t === 2 || g.t === 3 || g.t === 5;
/** Tournament games on today's card, yours first, then the ones with the most at stake. */
export function postToday(s: GameState): Game[] {
  if (s.phase !== 'season') return []; const tier = (g: Game) => (g.t === 2 ? 40 : g.t === 1 ? CONF.get(g.cf!)!.tier * 8 : g.t === 5 ? 14 : 10); const round = (g: Game) => (/final|championship|elite|four/i.test(g.ev ?? '') ? 6 : 0); const pull = (g: Game) => tier(g) + round(g) + (s.teams[g.h].prestige + s.teams[g.a].prestige) / 20 + (g.cf === TEAMS[s.uid].conf ? 60 : 0) + (g.h === s.uid || g.a === s.uid ? 1000 : 0);
  return s.games.filter((g) => g.d === s.day && isPost(g)).sort((a, b) => pull(b) - pull(a));
}
/** The schedule entry behind a bracket line, once both teams are known. */
export const bracketEntry = (s: GameState, tg: TourneyGame, t: 1 | 2 | 3 | 5, cf?: string): Game | undefined => (tg.a < 0 || tg.b < 0 ? undefined : s.games.find((g) => g.t === t && g.tg === tg.id && g.cf === cf));
/** Can this game be watched or simmed on its own right now? */
export const playable = (s: GameState, g: Game) => s.phase === 'season' && g.d === s.day && g.hs == null && !heldLive(s, g) && g.h < 1000 && g.a < 1000;
/** Sims one game without touching the rest of the day. It gives the same result the day would have. */
export function simOne(s: GameState, g: Game): LiveResult { const r = playGame(simTeam(s, g.h), simTeam(s, g.a), gameSeed(s, g), !!g.n); const out = { hs: r.hs, as: r.as, ot: r.ot, box: BOX.slice() }; holdLive(s, g, out); return out; }
/** A bracket spot your team already holds, even when the opponent is not known. */
export const mySpot = (s: GameState): (TourneyGame & { t: 1 | 2 | 3 | 5 }) | undefined => {
  const all = [...s.confT.flatMap((c) => c.games.map((g) => ({ ...g, t: 1 as const }))), ...(s.ncaa?.games ?? []).map((g) => ({ ...g, t: 2 as const })), ...(s.nit?.games ?? []).map((g) => ({ ...g, t: 3 as const })), ...(s.crown?.games ?? []).map((g) => ({ ...g, t: 5 as const }))];
  return all.filter((x) => x.hs == null && x.d >= s.day && (x.a === s.uid || x.b === s.uid)).sort((a, b) => a.d - b.d)[0];
};
/** The regular season is done and your league's bracket is about to be drawn with you in it. */
export function awaitingSeed(s: GameState): boolean { const c = TEAMS[s.uid].conf; if (s.phase !== 'season' || s.day >= selectionDay(s.season) || nextUserGame(s) || s.confT.some((t) => t.conf === c)) return false; return c !== 'IVY' || standings(s, c).indexOf(s.uid) < 4; }
/** True while any tournament still has games to play. */
export const postLeft = (s: GameState) => s.phase === 'season' && (s.confT.some((c) => !c.done) || [s.ncaa, s.nit, s.crown].some((b) => b && b.champ < 0));

/** January 4, 2027, when the Act was expected to be signed. */
const PCSA_DAY = 64;
/** Plays one calendar day, using any result you already watched. */
export function playDay(s: GameState): Game[] {
  healUp(s, dirty); const today = s.games.filter((g) => g.d === s.day && g.hs == null); let mineBox: Int32Array | undefined;
  for (const g of today) {
    const mine = g.h === s.uid || g.a === s.uid; const kept = heldLive(s, g); const live = kept && { ...kept, box: Int32Array.from(kept.box) };
    if (live) { g.hs = live.hs; g.as = live.as; if (live.ot) g.ot = live.ot; mergeBox(s.teams[g.h].roster, 0, live.box); mergeBox(s.teams[g.a].roster, 1, live.box); record(s, g); rememberBox(s, g, live.box); }
    else { simGame(s, g); if (mine) rememberBox(s, g, BOX); }
    const box = live?.box ?? BOX; if (mine) mineBox = box.slice(); if (gameInjuries(s, g, box)) { dirty(g.h); dirty(g.a); }
    noteGame(s, g, box); bookTeams(s, g, box); if (isPost(g) && !mine) rememberBox(s, g, box); if (mine) afterUserGame(s, g);
  }
  s.held = undefined;
  for (const n of nextEventGames(today as SchedGame[], s.day)) s.games.push(n as Game);
  for (const g of today) if (g.tg != null) advanceTourney(s, g);
  dailyMedia(s, today, () => mineBox); storyDay(s, today); if (s.season === 2027 && s.day === PCSA_DAY && pcsaOn(s)) { story(s, 'pcsa', {}, [], 'rules', true); mail(s, 'Compliance', 'New transfer rules', 'The Protect College Sports Act is now law. Every player gets one free transfer from here on, and the slate is clean for anyone who moved before this season. A second transfer means a year on the bench unless he has his degree or his head coach has left. You also cannot take away a scholarship for performance or injury.', 'league'); }
  confTourneys(s); if (s.day === selectionDay(s.season)) selectionSunday(s);
  if (s.day >= titleDay(s.season)) { s.day++; endSeason(s); return today; }
  // Players due back are cleared before the new day opens, so a game played on its own uses the same lineups.
  s.day++; if (weekday(s.season, s.day) === 1) monday(s); healUp(s, dirty); return today;
}
function monday(s: GameState) {
  if (!s.ncaa) { rankTeams(s); poll(s); pollMedia(s); } recruitingWeek(s); practice(s); practiceInjuries(s, dirty); funMail(s); radioWeek(s);
  const m = Math.round((Date.UTC(s.season, 0, 11) - Date.UTC(s.season - 1, 10, 1)) / 864e5); if (s.day >= m && !s.shows.includes('mid') && s.day < m + 21) { s.shows.push('mid'); const t = s.teams[s.uid]; const need = s.coach.goals.find((g) => g.id === 'wins'); mail(s, 'Athletic director', 'Midseason check-in', `We are ${t.w}-${t.l} and NET ${t.net}. ${need ? `The board still expects us to ${need.text.toLowerCase()}.` : ''} The midseason show is ready in your office.`, 'ad'); }
}
/** Weekly practice nudges a few ratings toward the chosen focus. */
export const FOCUS: { name: string; at: number[] }[] = [{ name: 'Balanced', at: [] }, { name: 'Shooting', at: [A.THR, A.MID, A.FTS] }, { name: 'Defense', at: [A.PRD, A.PSD, A.STL] }, { name: 'Rebounding', at: [A.ORB, A.DRB] }, { name: 'Ball security', at: [A.HND, A.PAS, A.IQ] }, { name: 'Conditioning', at: [A.STA, A.SPD] }];
function practice(s: GameState) { const f = FOCUS[s.focus] ?? FOCUS[0]; const rng = new Rng(hashSeed(s.seed, 'prac', s.season, s.day)); const odds = 0.05 + s.coach.attrs.training * 0.0012; for (const p of s.teams[s.uid].roster) { if (!rng.chance(odds + p.pot * 0.02)) continue; const k = f.at.length ? rng.pick(f.at) : rng.int(0, 18); if (p.r[k] < 92) { p.r[k]++; p.ovr = ovrOf(p.r, p.pos); } } dirty(s.uid); }

function afterUserGame(s: GameState, g: Game) {
  const home = g.h === s.uid; const won = (g.hs! > g.as!) === home; const opp = home ? g.a : g.h; const T = s.teams[opp]; if (won) s.coach.w++; else s.coach.l++; if (!T) return;
  const rk = s.ap.indexOf(opp); if (won) { s.coach.xp += 1 + (rk >= 0 ? 1 : 0) + (T.prestige > s.teams[s.uid].prestige + 15 ? 1 : 0); s.coach.security = clamp(s.coach.security + 0.7, 0, 100); } else s.coach.security = clamp(s.coach.security - 0.9, 0, 100);
  if (won && rk >= 0 && rk < 10) mail(s, 'Athletic director', `What a win`, `Beating No. ${rk + 1} ${TEAMS[opp].name} got every donor on the phone this morning. Enjoy it for a day.`, 'ad');
  if (g.t === 2 && won) s.coach.tourneyWins++;
}

// -------------------------------------------------------------- postseason
export const roundsFor = (n: number) => Math.ceil(Math.log2(n));
function confTourneys(s: GameState) {
  const ss = selectionDay(s.season); if (s.day < ss - 14 || s.day >= ss) return;
  for (const c of CONFS) {
    if (s.confT.some((t) => t.conf === c.id)) continue; const last = s.games.reduce((m, g) => (g.c && g.t === 0 && TEAMS[g.h]?.conf === c.id && g.d > m ? g.d : m), 0); if (s.day < last) continue;
    const ids = standings(s, c.id); const field = c.id === 'IVY' ? ids.slice(0, 4) : ids; const rounds = roundsFor(field.length); const latest = ss - rounds + 1 - (c.tier >= 2 ? 0 : 1); const start = Math.min(latest, Math.max(last + 2, c.tier >= 2 ? latest : ss - 11)); if (s.day < start - 1) continue;
    const t = buildConfTourney(c.id, field, Math.max(start, s.day + 1)); s.confT.push(t); for (const g of t.games) post(s, g, 1, c.id); if (field.includes(s.uid)) mail(s, `${c.name} office`, 'Tournament seeding', `${TEAMS[s.uid].name} is the No. ${field.indexOf(s.uid) + 1} seed. The bracket is on the Bracket page, and you can play or watch every game from there.`, 'league', '/bracket/conf');
  }
}
function advanceTourney(s: GameState, g: Game) {
  const vs = (n: { hs?: number; as?: number }) => `${Math.max(n.hs!, n.as!)}-${Math.min(n.hs!, n.as!)}`; const loser = g.hs! > g.as! ? g.a : g.h;
  const set = (games: TourneyGame[], t: Tourney, home = false) => { const x = games.find((q) => q.id === g.tg)!; const aHome = x.a === g.h; const w = settle(games, x.id, aHome ? g.hs! : g.as!, aHome ? g.as! : g.hs!, g.ot); for (const n of games) if (n.from && n.from.includes(x.id) && n.a >= 0 && n.b >= 0 && n.hs == null) post(s, n, t, g.cf, home && n.round < 5); return { w, last: x.round }; };
  if (g.t === 1) {
    const t = s.confT.find((c) => c.conf === g.cf)!; const { w, last } = set(t.games, 1); t.round = last; if (last !== t.rounds) return; t.champ = w; t.done = true; if (CONF.get(t.conf)!.tier === 3 || TEAMS[w].conf === TEAMS[s.uid].conf) story(s, 'confChamp', { ...teamVars(s, w), o: TEAMS[loser].name, s: vs(g), c: CONF.get(t.conf)!.name }, [w], 'postseason', w === s.uid);
    if (w === s.uid) { s.coach.confTitles++; s.coach.xp += 14; mail(s, 'Athletic director', 'Cut the nets down', `${TEAMS[w].name} wins the ${CONF.get(t.conf)!.name} tournament.${isEligible(w, s.season) ? ' See you on Selection Sunday.' : ' The program is still reclassifying, so the bid passes to the next team in line.'}`, 'ad'); }
  } else if (g.t === 2 && s.ncaa) { const { w, last } = set(s.ncaa.games, 2); if (last === 6) { s.ncaa.champ = w; story(s, 'champ', { ...teamVars(s, w), o: TEAMS[loser].name, s: vs(g) }, [w, loser], 'postseason', true); if (w === s.uid) { for (let i = 0; i < 6; i++) tweet(s, 'fan', 'fan.champ', w, { s: vs(g) }); media(s).fans = 99; } } if (w === s.uid) { s.coach.xp += 6; if (last === 4) { s.coach.finalFours++; mail(s, 'Athletic director', 'Final Four', `Pack for ${finalFourSite(s.season)}. The whole town is coming.`, 'ad'); } if (last === 6) { s.coach.titles++; s.coach.xp += 30; mail(s, 'Athletic director', 'National champions', 'There is no email for this. Come to my office. Bring the net.', 'ad'); } } }
  else if (g.t === 3 && s.nit) { const { w, last } = set(s.nit.games, 3, true); if (last === 5) { s.nit.champ = w; story(s, 'nit', { ...teamVars(s, w), o: TEAMS[loser].name, s: vs(g) }, [w], 'postseason', w === s.uid); if (w === s.uid) s.coach.xp += 6; } if (w === s.uid) s.coach.xp += 2; }
  else if (g.t === 5 && s.crown) { const { w, last } = set(s.crown.games, 5); if (last === 3) { s.crown.champ = w; story(s, 'crown', { ...teamVars(s, w), o: TEAMS[loser].name, s: vs(g) }, [w], 'postseason', w === s.uid); if (w === s.uid) s.coach.xp += 6; } if (w === s.uid) s.coach.xp += 2; }
}
function selectionSunday(s: GameState) {
  rankTeams(s); poll(s); const champs = new Map<string, number>();
  for (const t of s.confT) { let id = t.champ; if (!isEligible(id, s.season)) { const fin = t.games[t.games.length - 1]; const other = fin.a === id ? fin.b : fin.a; id = isEligible(other, s.season) ? other : t.seeds.find((x) => isEligible(x, s.season)) ?? other; } champs.set(t.conf, id); }
  const f = selectField(s.teams.map((t, id) => ({ id, conf: TEAMS[id].conf, resume: t.resume, eligible: isEligible(id, s.season), wins: t.w, losses: t.l })), champs); s.ncaa = buildBracket(f, ncaaDays(s.season)); for (const g of s.ncaa.games) post(s, g, 2);
  const inn = new Set(s.ncaa.field.map((x) => x.tid)); const lg = new Map<string, [number, number]>(); s.teams.forEach((t, id) => { const c = TEAMS[id].conf; const v = lg.get(c) ?? [0, 0]; lg.set(c, [v[0] + t.srs, v[1] + 1]); }); const leagues = [...lg].sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]).map((x) => x[0]);
  const { nit, crown } = selectPost(s.teams.map((t, id) => ({ id, conf: TEAMS[id].conf, resume: t.resume, wins: t.w, losses: t.l })).filter((x) => !inn.has(x.id) && isEligible(x.id, s.season)), leagues);
  s.nit = buildNit(nit, s.day); for (const g of s.nit.games) post(s, g, 3, undefined, true); s.crown = buildCrown(crown, s.day); for (const g of s.crown.games) post(s, g, 5);
  const one = s.ncaa.field.find((x) => x.overall === 1)!; const lastIn = f.atLarge[f.atLarge.length - 1]; story(s, 'field', { t: TEAMS[one.tid].name, o: TEAMS[lastIn.id].name, x: f.firstOut[0] ? TEAMS[f.firstOut[0].id].name : 'nobody' }, [one.tid], 'postseason', true);
  const me = s.ncaa.field.find((x) => x.tid === s.uid); if (me) { s.coach.bids++; s.coach.xp += 10; } const alt = nit.includes(s.uid) ? 'NIT' : crown.includes(s.uid) ? 'Crown' : ''; for (let i = 0; i < 3; i++) tweet(s, 'fan', me ? 'fan.in' : 'fan.out', s.uid, { seed: me?.seed ?? '', alt: alt || 'offseason', o: 'Everybody' });
  mail(s, 'Selection committee', 'Selection Sunday', me ? `${TEAMS[s.uid].name} is in the field. Watch the reveal in your office.` : nit.includes(s.uid) ? `${TEAMS[s.uid].name} missed the 76-team field and will play in the NIT.` : crown.includes(s.uid) ? `${TEAMS[s.uid].name} missed the 76-team field and is headed to Las Vegas for the College Basketball Crown, April 1 to 4. There is NIL money on the line.` : `${TEAMS[s.uid].name} was not selected this year.`, 'league', '/bracket');
}
/** How far a team got, in words. */
export function finishOf(s: GameState, tid: number): string {
  const f = s.ncaa?.field.find((x) => x.tid === tid); if (f) { const gs = s.ncaa!.games.filter((g) => g.hs != null && (g.a === tid || g.b === tid)); if (s.ncaa!.champ === tid) return 'National champion'; const last = gs.reduce((m, g) => Math.max(m, g.round), 0); return last === 6 ? 'National runner-up' : last <= 1 ? `NCAA ${ROUNDS[last]}` : ROUNDS[last]; }
  if (s.nit?.champ === tid) return 'NIT champion'; if (s.nit?.field.includes(tid)) return 'NIT'; if (s.crown?.champ === tid) return 'Crown champion'; if (s.crown?.field.includes(tid)) return 'College Basketball Crown'; return '';
}

// ----------------------------------------------------------- end of season
function endSeason(s: GameState) {
  const won = (g: TourneyGame) => (g.hs! > g.as! ? g.a : g.b); const all = s.teams.flatMap((t, tid) => t.roster.map((p) => ({ p, tid, v: (per(p, STAT.PTS) + reb(p) * 0.9 + per(p, STAT.AST) * 1.2 + per(p, STAT.STL) + per(p, STAT.BLK)) * 0.6 + p.ovr * 0.35 + t.srs * 0.35 }))).filter((x) => x.p.st[STAT.GP] >= 12).sort((a, b) => b.v - a.v);
  s.awards = { season: s.season, poy: all[0]?.p.id ?? -1, allAmerica: all.slice(0, 10).map((x) => x.p.id), allConf: Object.fromEntries(CONFS.map((c) => [c.id, all.filter((x) => TEAMS[x.tid].conf === c.id).slice(0, 10).map((x) => x.p.id)])) };
  const final = s.ncaa!.games.find((g) => g.round === 6)!; const champ = won(final); const me = s.teams[s.uid];
  s.teams.forEach((t, tid) => { const fin = finishOf(s, tid); t.hist.push([s.season, t.w, t.l, t.cw, t.cl, s.ncaa!.field.find((f) => f.tid === tid)?.seed ?? 0, fin]); if (t.hist.length > 40) t.hist.shift(); }); bookSeason(s);
  const note = finishOf(s, s.uid); s.coach.hist.push({ season: s.season, tid: s.uid, w: me.w, l: me.l, note: note || (standings(s, TEAMS[s.uid].conf)[0] === s.uid ? 'Conference regular-season champion' : '') });
  s.honors.push({ season: s.season, champ, runner: champ === final.a ? final.b : final.a, nit: s.nit!.champ, crown: s.crown?.champ ?? -1, poy: all[0] ? `${all[0].p.name}, ${TEAMS[all[0].tid].name}` : '', you: note });
  if (all[0]) story(s, 'poy', { ...teamVars(s, all[0].tid), player: all[0].p.name, team: TEAMS[all[0].tid].name, n: per(all[0].p, STAT.PTS).toFixed(1) }, [all[0].tid], 'league', all[0].tid === s.uid);
  prestige(s); s.coach.xp += gradeGoals(s); s.fired = s.coach.security < 14 && s.coach.hist.filter((h) => h.tid === s.uid).length > 1;
  mail(s, 'Athletic director', `${label(s.season)} in review`, s.fired ? `This was a hard call. We are going in a different direction. Thank you for what you gave this place.` : `${me.w}-${me.l}${note ? `, ${note}` : ''}. You met ${s.coach.goals.filter((g) => g.done).length} of ${s.coach.goals.length} goals.`, 'ad'); s.phase = 'review'; lateSignings(s);
}
function prestige(s: GameState) {
  const ord = s.teams.map((t, i) => [t.srs, i]).sort((a, b) => b[0] - a[0]); ord.forEach(([, i], k) => {
    const t = s.teams[i]; const pct = 1 - k / (ord.length - 1); const f = t.hist[t.hist.length - 1][6]; const bonus = f === 'National champion' ? 12 : f === 'National runner-up' ? 9 : f === 'Final Four' ? 7 : f === 'Elite Eight' ? 5 : f === 'Sweet 16' ? 3.5 : f === 'Round of 32' ? 2 : f.startsWith('NCAA') ? 1 : 0; const target = 18 + pct * 66 + bonus; const rate = i === s.uid ? 0.24 : 0.1; const floor = CONF.get(TEAMS[i].conf)!.tier === 3 ? 52 : 8; t.prestige = Math.round(clamp(t.prestige + (target - t.prestige) * rate, floor, 98) * 10) / 10;
  }); invalidateTiers();
}

// ------------------------------------------------------------------ phases
const NEXT: Record<Phase, Phase> = { camps: 'schedule', schedule: 'preseason', preseason: 'season', season: 'review', review: 'realign', realign: 'carousel', carousel: 'staff', staff: 'training', training: 'retention', retention: 'portal', portal: 'final', final: 'camps' };
export function makeSchedule(s: GameState) { s.games = buildSchedule({ season: s.season, seed: s.seed, teams: TEAMS, confs: CONFS, prestige: s.teams.map((t) => t.prestige), user: s.uid, fixed: s.nonconf, mte: s.mte }) as Game[]; }
/** Leaves the current phase (running anything you skipped) and enters the next one. */
export function nextPhase(s: GameState) {
  const from = s.phase; if (from === 'season') return; const to = NEXT[from];
  if (from === 'schedule') makeSchedule(s); if (from === 'realign') announceRealign(s); if (from === 'carousel') fillOpenings(s); if (from === 'training' && !s.off?.trained) runTraining(s); if (from === 'retention' && !s.off?.resolved) resolveRetention(s); if (from === 'portal') autoPortalIfIdle(s); if (from === 'final') { finishRealign(s); closeSeason(s); rollover(s); }
  s.phase = to;
  if (to === 'camps') { s.hours = weeklyHours(s) * 2; s.campDays = 3; s.nil = { ...s.nil, spentRoster: s.nil.spentRoster }; }
  if (to === 'schedule') { const p = s.teams[s.uid].prestige; const ev = MTES.filter((m) => Math.abs(p - [0, 38, 54, 70, 84][m.tier]) < 17); if (ev.length) mail(s, 'Event directors', `${ev.length} tournament ${ev.length > 1 ? 'invitations' : 'invitation'}`, `${ev.map((m) => `${m.name} (${m.where})`).join(', ')}. Three neutral-site games over Thanksgiving week. You can accept one while you build the schedule.`, 'league', '/schedule'); }
  if (to === 'preseason') { rankTeams(s); poll(s); setGoals(s); mail(s, 'Athletic director', `Expectations for ${label(s.season)}`, s.coach.goals.map((g) => g.text).join('. ') + '.', 'ad'); }
  if (to === 'season') { s.day = s.games.reduce((m, g) => Math.min(m, g.d), 99); s.week = weekOf(s.day); s.hours = weeklyHours(s); s.nil.total = s.nil.roster = s.nil.recruiting = s.nil.spentRoster = s.nil.spentRecruiting = 0; s.nil.lines = []; }
  if (to === 'realign') startRealign(s); if (to === 'carousel') buildCarousel(s); if (to === 'staff') { s.pool = hirePool(s); openBudget(s); }
  healUp(s, dirty); if (to === 'training') { departures(s); } if (to === 'retention') fitOffers(s);
}
function autoPortalIfIdle(s: GameState) { if (s.off && s.off.round < 3) autoPortal(s); }

/** Moves the season forward to a target day, simming your games on the way. */
export function simTo(s: GameState, day: number) { let guard = 0; while (s.phase === 'season' && s.day < day && guard++ < 400) playDay(s); }
export const todayDay = (season: number, now = new Date()) => dayOf(season, now);
export const teamName = (s: GameState, id: number) => (id >= 1000 ? s.others[id - 1000] ?? 'Non-Division I' : TEAMS[id].short);
export { confTeams, teamGames, recruit, ATTR_KEYS, gameSeed };

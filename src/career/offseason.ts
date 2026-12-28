/** The spring: departures, training, retention, the portal, and turning the page to a new season. */
import { TEAMS } from '../data/loader';
import { makePlayer, rollPot, type Recruit } from '../data/generator';
import { POSITIONS, STAT, STAT_N } from '../data/types';
import { closeness, stateOf } from '../data/names';
import { A, ovrOf } from '../sim/ratings';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { dirty, mpg, per, reb, teamStrength } from './league';
import { MAX_PORTAL, buildBudget, invalidateTiers, isPoached, portalAsk, portalStars, retentionAsk, setSplit, stayChance, tierOf, SUPPORT } from './nil';
import { classOf, nationalSignings, recruit, staffAvg } from './recruiting';
import { mail } from './mail';
import { autoDepth } from './roster';
import type { GameState, OffState, Player, PortalPlayer } from './types';

export const DRILLS: { name: string; text: string; at: number[] }[] = [
  { name: 'Balanced', text: 'Even work on everything', at: [] }, { name: 'Outside shooting', text: 'Threes, mid-range and free throws', at: [A.THR, A.MID, A.FTS] }, { name: 'Post offense', text: 'Back-to-basket moves and finishing', at: [A.PSO, A.CLS, A.STR] },
  { name: 'Perimeter defense', text: 'On-ball defense and steals', at: [A.PRD, A.STL, A.SPD] }, { name: 'Rebounding', text: 'Both backboards', at: [A.ORB, A.DRB, A.STR] }, { name: 'Conditioning', text: 'Stamina, speed and discipline', at: [A.STA, A.SPD, A.DIS] }, { name: 'Ball skills', text: 'Handle, passing and feel', at: [A.HND, A.PAS, A.IQ] }, { name: 'Rim protection', text: 'Blocks and post defense', at: [A.BLK, A.PSD, A.STR] },
];
export const maxYears = (s: GameState) => (s.rules.fiveYear ? 5 : 4);
export const emptyOff = (): OffState => ({ leaving: [], offers: {}, resolved: false, trained: false, gains: {}, portal: [], round: 0, added: 0, news: [] });
const FLAVOR_NBA = (p: Player) => `${p.name} (${p.ovr}) enters the NBA Draft`;

/** Seniors leave, stars declare, and unhappy bench players walk. */
export function departures(s: GameState) {
  const off = (s.off = emptyOff()); const max = maxYears(s); const rng = new Rng(hashSeed(s.seed, 'leave', s.season));
  s.teams.forEach((t, tid) => {
    const mine = tid === s.uid; const keep: Player[] = [];
    for (const p of t.roster) {
      const gp = p.st[STAT.GP]; if (gp) p.hist.push([s.season, tid, gp, +per(p, STAT.PTS).toFixed(1), +reb(p).toFixed(1), +per(p, STAT.AST).toFixed(1), p.ovr]);
      const out = (why: OffState['leaving'][number]['why']) => { if (mine) off.leaving.push({ pid: p.id, name: p.name, ovr: p.ovr, why }); };
      if (p.yr >= max && p.rs !== 1) { out('graduated'); continue; }
      if (s.rules.earlyDraft && p.yr >= 3 && p.ovr >= 84 && per(p, STAT.PTS) >= 18) { out('draft'); off.news.push(FLAVOR_NBA(p)); continue; }
      const promised = p.stars >= 4 || p.ovr >= 75; if (s.rules.dealbreaker && promised && p.rs !== 1 && gp >= 8 && mpg(p) < 12) { out('minutes'); toPortal(s, p, tid, rng); continue; }
      keep.push(p);
    }
    t.roster = keep;
  }); dirty();
}
function toPortal(s: GameState, p: Player, from: number, rng: Rng) { delete p.spot; delete p.min; const stars = portalStars(p.ovr); s.off!.portal.push({ p, from, stars, ask: portalAsk(stars), interest: portalInterest(s, p, rng, from), offer: null, kind: 'PORTAL' }); }
/** Where a player of this caliber expects to play. */
const wantFor = (ovr: number) => clamp(50 + (ovr - 69) * 3, 15, 88);
function portalInterest(s: GameState, p: { ovr: number; home: string; pos: string }, rng: Rng, from = -1): number { const t = s.teams[s.uid]; const better = t.roster.filter((x) => x.pos === p.pos && x.ovr >= p.ovr).length; return Math.round(clamp(58 + (t.prestige - wantFor(p.ovr)) * 0.9 + closeness(stateOf(p.home), TEAMS[s.uid].state) * 6 + (better === 0 ? 9 : -5 * better) + (s.coach.attrs.charisma - 50) * 0.15 + rng.norm() * 9 - (from === s.uid ? 60 : 0), 2, 97)); }

const GROW = [0.2, 1.1, 2.3, 3.6, 5.0]; const YEAR = [0, 1.25, 1.0, 0.72, 0.45, 0.3];
/** One summer of work. Potential sets the ceiling, staff training scales it, minutes help a little. */
export function trainPlayer(p: Player, train: number, drill: number, rng: Rng) {
  const red = p.rs === 1; const m = red ? 14 : mpg(p); const top = p.ovr >= 88 ? 0.12 : p.ovr >= 84 ? 0.3 : p.ovr >= 80 ? 0.48 : p.ovr >= 76 ? 0.7 : 1;
  let g = GROW[p.pot] * YEAR[Math.min(5, p.yr)] * (0.62 + train * 0.0076) * (0.86 + Math.min(30, m) * 0.008) * (red ? 1.12 : 1) * top + rng.norm() * 1.05; g = clamp(g, -1.5, 9);
  const d = DRILLS[drill] ?? DRILLS[0]; const extra = d.at.length ? 2.2 + Math.max(0, g) * 0.9 : 0;
  p.r = p.r.map((v, i) => { const cap = v > 90 ? 0.35 : v > 82 ? 0.7 : 1; const x = v + (g * (d.at.length ? 0.86 : 1.02) * (0.75 + rng.next() * 0.5) + (d.at.includes(i) ? extra : 0)) * cap; return Math.round(clamp(x, 25, 99)); });
  p.ovr = ovrOf(p.r, p.pos);
}
export function runTraining(s: GameState) {
  const rng = new Rng(hashSeed(s.seed, 'train', s.season)); const off = s.off!; if (off.trained) return;
  s.teams.forEach((t, tid) => {
    const mine = tid === s.uid; const tr = mine ? s.coach.attrs.training * 0.62 + staffAvg(s, 'training') * 0.38 : t.coachRating * 0.75 + 12;
    for (const p of t.roster) { const was = p.ovr; trainPlayer(p, tr, mine ? p.drill ?? 0 : rng.int(0, 7), rng); if (mine) off.gains[p.id] = [was, p.ovr, DRILLS[p.drill ?? 0].name]; if (p.rs === 1) p.rs = 2; else p.yr++; }
  });
  for (const x of off.portal) { trainPlayer(x.p, 50, 0, rng); if (x.p.rs === 1) x.p.rs = 2; else x.p.yr++; x.stars = portalStars(x.p.ovr); x.ask = portalAsk(x.stars); } off.trained = true; dirty();
  for (const p of s.teams[s.uid].roster) off.offers[p.id] = 100; fitOffers(s);
}
/** Starting offers: pay the best players in full until the pool runs dry. */
export function fitOffers(s: GameState) { let left = s.nil.roster; for (const p of [...s.teams[s.uid].roster].sort((a, b) => b.ovr + b.pot * 1.5 - a.ovr - a.pot * 1.5)) { const a = retentionAsk(s, p).ask; if (a <= left) { s.off!.offers[p.id] = 100; left -= a; } else s.off!.offers[p.id] = 0; } }
export const offerPoints = (s: GameState, p: Player) => Math.round((retentionAsk(s, p).ask * (s.off!.offers[p.id] ?? 100)) / 100);
export const rosterSpend = (s: GameState) => s.teams[s.uid].roster.reduce((a, p) => a + offerPoints(s, p), 0);

/** Your offers land, then every CPU program settles with its own players. */
export function resolveRetention(s: GameState) {
  const off = s.off!; if (off.resolved) return; const rng = new Rng(hashSeed(s.seed, 'retain', s.season)); const me = s.teams[s.uid]; const keep: Player[] = []; let spent = 0;
  for (const p of me.roster) {
    const a = retentionAsk(s, p); const pct = off.offers[p.id] ?? 100; const pts = offerPoints(s, p); const stay = a.ask === 0 ? 0.99 : stayChance(pct, p.floor > 0 && pts < p.floor);
    if (rng.chance(stay)) { keep.push(p); spent += pts; if (pct > 100 && pts > p.floor) p.floor = pts; } else { off.leaving.push({ pid: p.id, name: p.name, ovr: p.ovr, why: 'portal' }); toPortal(s, p, s.uid, rng); mail(s, p.name, 'Thank you, coach', `I'm putting my name in the portal. ${a.ask ? `Other places are offering what we talked about and more.` : 'I want a bigger role.'} I'll always appreciate what you did for me.`, 'team'); }
  }
  me.roster = keep; s.nil.spentRoster = spent; off.resolved = true;
  s.teams.forEach((t, tid) => {
    if (tid === s.uid) return; const tier = tierOf(s, tid); const ovr = t.roster.map((p) => p.ovr).sort((a, b) => b - a); const stay: Player[] = [];
    for (const p of t.roster) { const rank = ovr.indexOf(p.ovr); let out = 0.055; if (rank >= 8 && p.ovr >= 62) out += 0.17; if (tier === 0 && p.ovr >= 71) out += 0.2 + (p.ovr - 71) * 0.035; if (tier === 1 && p.ovr >= 76) out += 0.14 + (p.ovr - 76) * 0.035; if (isPoached(tier, p)) out += 0.15; if (t.w + t.l && t.w / (t.w + t.l) < 0.35) out += 0.06; if (rng.chance(Math.min(0.75, out))) toPortal(s, p, tid, rng); else stay.push(p); }
    t.roster = stay;
  });
  dirty(); openPortal(s, rng);
}
/** Adds unsigned JUCO, international and high school prospects to the spring board. */
function openPortal(s: GameState, rng: Rng) {
  const off = s.off!; for (const r of classOf(s, s.season)) { if (s.signed[r.id] != null || (r.kind === 'HS' && r.stars < 2)) continue; const p = enroll(s, r, rng); const b = s.board[r.id]; const stars = r.kind === 'HS' ? r.stars : r.stars >= 4 ? 4 : r.stars; off.portal.push({ p, from: -1, stars, ask: r.kind === 'HS' ? (r.stars <= 2 ? 10 : r.stars === 3 ? 25 : r.stars === 4 ? 50 : 90) : portalAsk(stars), interest: Math.round(b ? b.interest : portalInterest(s, p, rng)), offer: null, kind: r.kind, rid: r.id }); }
  off.portal.sort((a, b) => b.p.ovr - a.p.ovr);
}
/** Turns a signed recruit into a roster player. The real potential grade can miss by one letter. */
export function enroll(s: GameState, r: Recruit, rng: Rng): Player {
  const roll = rng.next(); const pot = clamp(r.pot + (roll < 0.2 ? -1 : roll > 0.82 ? 1 : 0), 0, 4); return { id: s.nextId++, name: r.name, pos: r.pos, num: -1, ht: r.ht, wt: r.wt, yr: r.yr, rs: 0, home: r.home, r: r.r.slice(), ovr: ovrOf(r.r, r.pos), pot, stars: r.stars, joined: s.season + 1, via: r.kind, floor: 0, st: new Array(STAT_N).fill(0), hist: [], drill: 0 };
}
export const scholarshipsUsed = (s: GameState) => s.teams[s.uid].roster.length + s.commits.filter((c) => c.season === s.season).length;
export const portalSpend = (s: GameState) => s.off!.portal.filter((x) => x.offer != null && x.to == null).reduce((a, x) => a + Math.round((x.ask * x.offer!) / 100), 0);
export const portalLimit = (s: GameState) => MAX_PORTAL[tierOf(s, s.uid)];
export function portalOdds(x: PortalPlayer): number { const pct = x.offer ?? 100; return clamp((x.interest - 22) / 62 + (pct >= 100 ? (pct - 100) * 0.0028 : (pct - 100) * 0.009), 0.01, 0.96); }

/** One of three signing rounds. Your offers resolve first at each player's odds, then the field moves. */
export function portalRound(s: GameState): string[] {
  const off = s.off!; const rng = new Rng(hashSeed(s.seed, 'portal', s.season, off.round)); const news: string[] = []; const cap = portalLimit(s); const me = s.teams[s.uid];
  for (const x of off.portal) {
    if (x.to != null || x.offer == null) continue; const cost = Math.round((x.ask * x.offer) / 100); const counts = x.kind !== 'HS';
    if (scholarshipsUsed(s) >= 13 || (counts && off.added >= cap) || s.nil.spentRecruiting + cost > s.nil.recruiting) { x.offer = null; continue; }
    if (rng.chance(portalOdds(x))) { x.to = s.uid; x.p.joined = s.season + 1; if (x.kind === 'PORTAL') x.p.via = 'PORTAL'; x.p.floor = x.offer > 100 ? cost : 0; me.roster.push(x.p); s.nil.spentRecruiting += cost; if (counts) off.added++; if (x.rid != null) s.signed[x.rid] = s.uid; news.push(`${x.p.name} signs with you for ${cost} points`); }
    else if (rng.chance(0.55)) { const to = placeAway(s, x, rng); news.push(`${x.p.name} ${to >= 0 ? `chose ${TEAMS[to].name}` : 'said no'}`); } else { news.push(`${x.p.name} is still thinking`); x.interest = clamp(x.interest - 3, 1, 99); }
  }
  const share = [0.5, 0.75, 1][Math.min(2, off.round)]; for (const x of off.portal) if (x.to == null && x.offer == null && rng.chance(share)) placeAway(s, x, rng); off.round++; for (const x of off.portal) if (x.to != null) x.offer = null; off.news = [...news, ...off.news].slice(0, 40); dirty(); return news;
}
function incoming(s: GameState): Int16Array { const n = new Int16Array(s.teams.length); for (const [id, t] of Object.entries(s.signed)) if (Math.floor(+id / 10000) === s.season && !s.off!.portal.some((x) => x.rid === +id)) n[t]++; return n; }
let inc: Int16Array | null = null; let incKey = '';
function placeAway(s: GameState, x: PortalPlayer, rng: Rng): number {
  const k = `${s.id}:${s.season}`; if (incKey !== k || !inc) { inc = incoming(s); incKey = k; } const want = wantFor(x.p.ovr); let best = -1, bv = -1e9;
  for (let i = 0; i < 40; i++) { const tid = Math.floor(rng.next() * s.teams.length); if (tid === s.uid || tid === x.from) continue; const t = s.teams[tid]; if (t.roster.length + inc[tid] >= 13) continue; const same = t.roster.filter((p) => p.pos === x.p.pos).length; const v = -Math.abs(t.prestige - want) - same * 3 + rng.next() * 7; if (v > bv) { bv = v; best = tid; } }
  if (best < 0 || bv < -34) return -1; x.to = best; if (x.kind === 'PORTAL') x.p.via = 'PORTAL'; x.p.joined = s.season + 1; s.teams[best].roster.push(x.p); if (x.rid != null) s.signed[x.rid] = best; return best;
}

/** Enrolls signees, fills benches with walk-ons, wipes stats and opens the next season's camps. */
export function rollover(s: GameState) {
  const rng = new Rng(hashSeed(s.seed, 'roll', s.season)); const done = new Set(s.off!.portal.filter((x) => x.rid != null && x.to != null).map((x) => x.rid)); const byTeam = new Map<number, Recruit[]>();
  for (const [id, t] of Object.entries(s.signed)) { if (Math.floor(+id / 10000) !== s.season || done.has(+id)) continue; (byTeam.get(t) ?? byTeam.set(t, []).get(t)!).push(recruit(s, +id)); }
  s.teams.forEach((t, tid) => {
    for (const r of byTeam.get(tid) ?? []) { const p = enroll(s, r, rng); const b = s.board[r.id]; if (tid === s.uid && b?.offer != null && b.offer > 100) p.floor = s.commits.find((c) => c.id === r.id)?.cost ?? 0; t.roster.push(p); }
    if (t.roster.length > 13) { t.roster.sort((a, b) => b.ovr + b.pot * 1.5 - (a.ovr + a.pot * 1.5)); t.roster.length = 13; }
    const mean = t.roster.length ? teamStrength(t) : 40 + t.prestige * 0.3;
    while (t.roster.length < 13) { const counts = POSITIONS.map((p) => t.roster.filter((x) => x.pos === p).length); const pos = POSITIONS[counts.indexOf(Math.min(...counts))]; const m = makePlayer(rng, pos, clamp(Math.min(mean - 9, 44 + t.prestige * 0.22) + rng.norm() * 2, 42, 66)); t.roster.push({ id: s.nextId++, name: m.name, pos, num: -1, ht: m.ht, wt: m.wt, yr: rng.int(1, 2), rs: 0, home: m.home, r: m.r, ovr: ovrOf(m.r, pos), pot: rollPot(rng), stars: 1, joined: s.season + 1, via: 'WALK', floor: 0, st: new Array(STAT_N).fill(0), hist: [], drill: 0 }); }
    const used = new Set(t.roster.filter((p) => p.num >= 0).map((p) => p.num)); for (const p of t.roster) { p.st = new Array(STAT_N).fill(0); p.drill = 0; if (p.num < 0) { let n = 0; do n = rng.int(0, 55); while (used.has(n) || n % 10 > 5); p.num = n; used.add(n); } if (tid !== s.uid) { delete p.spot; delete p.min; } }
    Object.assign(t, { w: 0, l: 0, cw: 0, cl: 0, streak: 0, quad: [[0, 0], [0, 0], [0, 0], [0, 0]] });
  });
  autoDepth(s.teams[s.uid].roster); s.season++; s.day = 0; s.week = 0; s.games = []; s.confT = []; s.ncaa = null; s.nit = null; s.off = null; s.jobs = []; s.nonconf = []; s.mte = null; s.campDays = 3; s.ap = []; s.apPrev = []; s.awards = null; s.shows = [];
  for (const id of Object.keys(s.signed)) if (Math.floor(+id / 10000) < s.season) delete s.signed[+id]; for (const [id, b] of Object.entries(s.board)) { if (Math.floor(+id / 10000) < s.season) delete s.board[+id]; else { b.touched = 0; b.called = -99; b.interest = clamp(b.interest + 3, 0, 95); } }
  s.commits = s.commits.filter((c) => c.season >= s.season); s.coach.age++; dirty(); invalidateTiers();
}

/** Lets your staff run any offseason step you skip. */
export function autoPortal(s: GameState) {
  const off = s.off!; for (let k = off.round; k < 3; k++) {
    const need = 13 - scholarshipsUsed(s); const room = portalLimit(s) - off.added; let left = s.nil.recruiting - s.nil.spentRecruiting; let n = 0; const mean = teamStrength(s.teams[s.uid]);
    if (need > 0) for (const x of [...off.portal].filter((x) => x.to == null && x.from !== s.uid && x.interest > 45 && x.p.ovr > mean - 5).sort((a, b) => b.p.ovr + b.interest * 0.12 - a.p.ovr - a.interest * 0.12)) { if (n >= need + 1) break; if (x.kind !== 'HS' && off.added + n >= room + off.added) continue; if (x.ask <= left) { x.offer = 100; left -= x.ask; n++; } }
    portalRound(s);
  }
}
/** Opens the spring budget. Signed freshmen are charged first. */
export function openBudget(s: GameState) { s.nil.support = 0; s.nil = buildBudget(s); s.nil.spentRecruiting = s.commits.filter((c) => c.season === s.season).reduce((a, c) => a + c.cost, 0); setSplit(s, s.nil.split); }
/** Support staff are paid from the same pool, one year at a time. */
export function setSupport(s: GameState, tier: 0 | 1 | 2 | 3 | 4): boolean {
  const n = s.nil; const diff = SUPPORT[tier].cost - SUPPORT[n.support].cost; if (n.total - diff < n.spentRecruiting + n.spentRoster) return false;
  n.lines = n.lines.filter((l) => l[1] >= 0); if (tier) n.lines.push([`${SUPPORT[tier].name} support staff`, -SUPPORT[tier].cost]); n.total -= diff; n.support = tier; setSplit(s, n.split); return true;
}
export function lateSignings(s: GameState) { nationalSignings(s, 0.75); }

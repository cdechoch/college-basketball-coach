/** The news desk and the social feed. Turns results and roster moves into posts, one day at a time. */
import { CONF, TEAMS } from '../data/loader';
import { STAT, STAT_N } from '../data/types';
import { Phrasebook, Seen, type Vars } from '../lib/phrase';
import { Rng, clamp, hashSeed } from '../lib/rng';
import { fmt, selectionDay } from './calendar';
import { FIRST, HANDLE_A, HANDLE_B, NEWS, REPORTERS, SOCIAL, type NewsKey, type SocialKey } from './lines';
import type { Game, GameState, Media, NewsItem, Player, Post } from './types';

/** Openers and tags multiply the fan voices so no two accounts sound alike. */
export const PRE = '|||||lol |man, |ok |bro |y\'all, |listen, |not gonna lie, |I\'m sorry but |seriously, '.split('|'); export const POST = '||||| 🏀| 😤| 🔥| 😭| 💯| 🙌| smh| fr| fr fr| !!'.split('|'); const loud = (k: string) => /^(fan|rival|reply)/.test(k);
/** Lowercases the first word so an opener can sit in front of it. Shouted words, "I" and names keep their capitals. */
const low = (x: string) => (/^(?:I(?:'|\s|$)|No\.|(?:March|Coach|Section|Thursday|Friday|Las|June|November)\b)/.test(x) ? x : x.replace(/^([A-Z])(?=[a-z' ])/, (c) => c.toLowerCase()));
export const soften = (t: string) => (t[0] === '[' ? t.replace(/^\[([^\]]+)\]/, (_, g: string) => `[${g.split('|').map(low).join('|')}]`) : low(t));
const wrapped = Object.fromEntries(Object.entries(SOCIAL).map(([k, v]) => [k, loud(k) ? v.map(soften) : v])) as Record<SocialKey, string[]>;
export const newsBook = new Phrasebook(NEWS as Record<string, string[]>); export const socialBook = new Phrasebook(wrapped, { test: loud, pre: PRE, post: POST });

const cache = new WeakMap<Media, Seen>();
export const media = (s: GameState): Media => (s.media ??= { posts: [], news: [], said: {}, seen: '', fans: 55 });
/** The list of published lines, shared by the feeds and the broadcast booth. */
export function seenIn(m: Media): Seen { let x = cache.get(m); if (!x || x.log !== m.seen) { x = new Seen(m.seen); cache.set(m, x); } return x; }
export function sayIn<K extends string>(s: GameState, book: Phrasebook<K>, k: K, v: Vars): string { const m = media(s); const x = seenIn(m); const t = book.next(m.said, x, k, v, s.seed); m.seen = x.log; return t; }

/** The game never puts invented words in a real athlete's mouth. Teams, fans and reporters talk about him instead. */
export const isReal = (s: GameState, p: Player) => !!p.real || (s.rules.realRosters && p.id < 90000);
export const lastName = (n: string) => { const x = n.replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/, '').split(' '); return x.slice(1).join(' ') || x[0]; };
const tag = (tid: number) => TEAMS[tid].mascot.replace(/[^A-Za-z]/g, ''); const one = (m: string) => (/s$/.test(m) && !/ss$/.test(m) ? m.replace(/s$/, '') : m);
const base = (s: GameState, tid: number): Vars => { const T = TEAMS[tid], t = s.teams[tid]; return { t: T.name, m: T.mascot, h: tag(tid), one: one(T.mascot), r: `${t.w}-${t.l}`, c: CONF.get(T.conf)!.name, coach: `Coach ${lastName(t.coach)}`, place: T.arena.replace(/\s*\([^)]*\)/, '') || 'home', net: t.net || 'n/a', q1: `${t.quad[0][0]}-${t.quad[0][1]}` }; };

export function story(s: GameState, k: string, v: Vars, tids: number[], tagName: NewsItem['tag'], big = false) {
  const m = media(s); if (!newsBook.has(`${k}.h`)) return; const head = sayIn(s, newsBook, `${k}.h`, v), body = sayIn(s, newsBook, `${k}.b`, v);
  m.news.unshift({ id: s.nextId++, season: s.season, day: s.day, tag: tagName, head, body, tids, ...(big ? { big: 1 as const } : {}) }); if (m.news.length > 150) m.news.length = 150;
}
export const storyKeys = [...new Set(Object.keys(NEWS).map((k) => k.slice(0, -2)))] as NewsKey[];

function handle(rng: Rng, tid: number): [string, string] {
  const T = TEAMS[tid]; const a = rng.pick(HANDLE_A), b = rng.pick(HANDLE_B); const n = rng.int(1, 99); const st = [`${a}${b}${n}`, `${T.abbr.toLowerCase()}${b}${n}`, `${a}_${T.abbr.toLowerCase()}`, `${b}.${tag(tid).toLowerCase()}`, `${b}_in_sec${rng.int(101, 330)}`][rng.int(0, 4)];
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1); const f = cap(rng.pick(FIRST)); return [[`${f} ${'ABCDEGHJKLMNPRSTVW'[rng.int(0, 17)]}.`, `${f} (${T.abbr})`, f, `${cap(a)} ${one(T.mascot)}`, `${f} from Section ${rng.int(101, 330)}`][rng.int(0, 4)], st];
}
const accountOf = (p: Player) => p.name.toLowerCase().replace(/[^a-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).join('') + (p.num >= 0 ? p.num : '');
export function post(s: GameState, kind: Post['kind'], k: SocialKey, tid: number, v: Vars, p?: Player): Post {
  const m = media(s); const rng = new Rng(hashSeed(s.seed, 'post', m.said[k] ?? 0, s.season, s.day, k)); const T = TEAMS[tid]; let who: string, at: string;
  if (kind === 'player' && p) { who = p.name; at = accountOf(p); } else if (kind === 'team') { who = `${T.name} Basketball`; at = `${T.short.toLowerCase().replace(/[^a-z]/g, '')}.team`; } else if (kind === 'reporter') [who, at] = REPORTERS[rng.int(0, REPORTERS.length - 1)]; else if (kind === 'coach') { who = s.coach.name; at = `coach${lastName(s.coach.name).toLowerCase().replace(/[^a-z]/g, '')}`; } else [who, at] = handle(rng, tid);
  const reach = { fan: 18, rival: 22, player: 420, team: 380, reporter: 260, coach: 520 }[kind] * (0.3 + s.teams[tid].prestige / 45); const x: Post = { id: s.nextId++, season: s.season, day: s.day, who, at, kind, tid, text: sayIn(s, socialBook, k, { ...base(s, tid), ...v }), likes: Math.max(0, Math.round(reach * Math.exp(rng.norm() * 0.9))), ...(p ? { pid: p.id } : {}) };
  if (kind === 'player' || kind === 'coach') { const mood = /injury/.test(k) ? 'reply.love' : media(s).fans > rng.int(20, 80) ? 'reply.good' : 'reply.bad'; x.replies = Array.from({ length: rng.int(1, 3) }, () => { const [w, a] = handle(rng, tid); return { who: w, at: a, text: sayIn(s, socialBook, mood, { ...base(s, tid), d: nextDay(s) }), likes: rng.int(0, 60) }; }); }
  m.posts.unshift(x); if (m.posts.length > 130) m.posts.length = 130; return x;
}
/** A post with its text already written, for the storylines. */
export function sayPost(s: GameState, kind: 'fan' | 'reporter', tid: number, text: string) { const m = media(s); const rng = new Rng(hashSeed(s.seed, 'say', s.nextId, s.day)); const [who, at] = kind === 'reporter' ? REPORTERS[rng.int(0, REPORTERS.length - 1)] : handle(rng, tid); m.posts.unshift({ id: s.nextId++, season: s.season, day: s.day, who, at, kind, tid, text, likes: Math.max(0, Math.round((kind === 'fan' ? 18 : 260) * (0.3 + s.teams[tid].prestige / 45) * Math.exp(rng.norm() * 0.9))) }); if (m.posts.length > 130) m.posts.length = 130; }
/** A player speaks for himself only if the game invented him. */
export function playerPost(s: GameState, k: SocialKey, tid: number, p: Player, v: Vars = {}) { if (!isReal(s, p)) post(s, 'player', k, tid, { p: lastName(p.name), ...v }, p); }

export const nextOf = (s: GameState) => s.games.find((g) => g.hs == null && g.d >= s.day && (g.h === s.uid || g.a === s.uid));
export const oppName = (s: GameState, id: number) => (id >= 1000 ? (s.others[id - 1000] ?? 'the visitors') : TEAMS[id].name);
function nextDay(s: GameState) { const g = s.phase === 'season' ? nextOf(s) : undefined; return g ? fmt(s.season, g.d, 'long').split(',')[0].replace(/^(\w+)$/, (d) => ({ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' })[d] ?? d) : 'next season'; }

/** Runs after each day's games. */
export function dailyMedia(s: GameState, games: Game[], boxes: (g: Game) => Int32Array | undefined) {
  const rng = new Rng(hashSeed(s.seed, 'media', s.season, s.day)); const m = media(s); const mine = games.find((g) => g.h === s.uid || g.a === s.uid);
  if (mine) userGame(s, mine, boxes(mine), rng, m); else if (s.phase === 'season') quietDay(s, rng);
  // Around the country: the best upset, and one good ranked game.
  const rank = new Map(s.ap.map((t, i) => [t, i + 1])); let ups: [number, Game] | null = null, top: [number, Game] | null = null;
  for (const g of games) { if (g === mine || g.h >= 1000 || g.a >= 1000 || g.hs == null) continue; const w = g.hs > g.as! ? g.h : g.a, l = w === g.h ? g.a : g.h; const rw = rank.get(w), rl = rank.get(l); if (rl && !rw && s.teams[w].net > 60) { const v = 60 - rl + s.teams[w].net * 0.1; if (!ups || v > ups[0]) ups = [v, g]; } else if (rl && rw) { const v = 60 - rl - rw; if (!top || v > top[0]) top = [v, g]; } }
  const vs = (g: Game): Vars & { w: number; l: number } => { const w = g.hs! > g.as! ? g.h : g.a, l = w === g.h ? g.a : g.h; const hi = Math.max(g.hs!, g.as!), lo = Math.min(g.hs!, g.as!); const t = s.teams[w]; return { w, l, t: TEAMS[w].name, m: TEAMS[w].mascot, o: TEAMS[l].name, s: `${hi}-${lo}${g.ot ? ' in overtime' : ''}`, g: `${hi - lo} ${hi - lo === 1 ? 'point' : 'points'}`, rk: rank.get(l) ?? 0, rw: rank.get(w) ?? 0, r: `${t.w}-${t.l}`, r0: `${t.w - 1}-${t.l}` }; };
  if (ups) { const v = vs(ups[1]); story(s, 'upset', v, [v.w, v.l], 'game', Number(v.rk) <= 5); } if (top && rng.chance(0.75)) { const v = vs(top[1]); story(s, 'ranked', v, [v.w, v.l], 'game'); }
}
function userGame(s: GameState, g: Game, box: Int32Array | undefined, rng: Rng, m: Media) {
  const home = g.h === s.uid; const us = home ? g.hs! : g.as!, th = home ? g.as! : g.hs!; const won = us > th; const gap = Math.abs(us - th); const oid = home ? g.a : g.h; const o = oppName(s, oid); const t = s.teams[s.uid]; const side = home ? 0 : 1; let star: Player | null = null, n = 0; if (box) t.roster.slice(0, 15).forEach((p, i) => { const v = box[(side * 15 + i) * STAT_N + STAT.PTS]; if (v > n) { n = v; star = p; } });
  const P = (star ?? t.roster[0]) as Player; const ng = nextOf(s); const v: Vars = { p: lastName(P.name), n, o, s: `${Math.max(us, th)}-${Math.min(us, th)}`, g: gap, us, them: th, d: nextDay(s), no: ng ? oppName(s, ng.h === s.uid ? ng.a : ng.h) : 'the offseason', om: oid < 1000 ? TEAMS[oid].mascot : o, oh: oid < 1000 ? tag(oid) : 'hoops' };
  m.fans = clamp(m.fans + (won ? 2.2 + (oid < 1000 && s.ap.includes(oid) ? 3 : 0) : -2.6 - (gap > 18 ? 2 : 0)), 3, 99); story(s, won ? 'myWin' : 'myLoss', { ...base(s, s.uid), ...v, p: P.name }, [s.uid, ...(oid < 1000 ? [oid] : [])], 'game', true);
  post(s, 'team', 'team.final', s.uid, v); const k: SocialKey = won ? (gap >= 20 ? 'fan.winbig' : gap <= 4 ? 'fan.winclose' : 'fan.win') : gap >= 20 ? 'fan.lossbig' : gap <= 4 ? 'fan.losscl' : 'fan.loss'; for (let i = 0; i < 2; i++) post(s, 'fan', k, s.uid, v); if (rng.chance(0.6)) post(s, 'fan', won ? 'fan.win' : 'fan.loss', s.uid, v);
  if (n >= 24) { post(s, 'fan', 'fan.star', s.uid, v); if (won) playerPost(s, 'player.big', s.uid, P, v); } if (oid < 1000 && rng.chance(0.55)) post(s, 'rival', won ? 'rival.loss' : 'rival.win', oid, { ...v, t: TEAMS[s.uid].name, o: TEAMS[oid].name });
  const talk = t.roster.filter((p) => !isReal(s, p) && !p.inj); if (talk.length && rng.chance(0.75)) playerPost(s, won ? 'player.win' : 'player.loss', s.uid, rng.pick(talk), v);
  if (rng.chance(0.4)) post(s, 'reporter', 'reporter.game', s.uid, { ...v, ppg: P.st[STAT.GP] ? (P.st[STAT.PTS] / P.st[STAT.GP]).toFixed(1) : n });
  if (won && t.streak >= 5 && t.streak % 3 === 2) story(s, 'streak', { ...base(s, s.uid), k: t.streak, o }, [s.uid], 'game');
  const sore = t.roster.find((p) => p.inj?.plan === 'play'); if (sore && rng.chance(0.4)) post(s, 'fan', 'fan.hurtplay', s.uid, { ...v, p: lastName(sore.name), part: 'injury' });
}
function quietDay(s: GameState, rng: Rng) {
  const t = s.teams[s.uid]; const g = nextOf(s); const o = g ? oppName(s, g.h === s.uid ? g.a : g.h) : TEAMS[s.uid].mascot; const best = rng.pick([...t.roster].sort((a, b) => b.ovr - a.ovr).slice(0, 6)); const v: Vars = { p: lastName(best.name), o, d: nextDay(s) }; if (g && rng.chance(0.5)) post(s, 'fan', 'fan.idle', s.uid, v);
  const talk = t.roster.filter((p) => !isReal(s, p) && !p.inj); if (talk.length > 1 && rng.chance(0.45)) { const p = rng.pick(talk); const q = rng.pick(talk.filter((x) => x !== p)); playerPost(s, 'player.idle', s.uid, p, { ...v, q: q.name.split(' ')[0] }); }
  if (g && g.d === s.day + 1) post(s, 'team', 'team.gameday', s.uid, v); if (rng.chance(0.16)) post(s, 'reporter', 'reporter.rumor', s.uid, { ...v, stars: rng.pick([3, 4, 4, 5]), pos: rng.pick(['guard', 'wing', 'big man']) });
  if (s.day > 70 && s.day < selectionDay(s.season) && t.net > 18 && t.net < 90 && rng.chance(0.14)) post(s, 'reporter', 'reporter.bubble', s.uid, { ...v, seed: clamp(Math.ceil(t.net / 4), 1, 12) });
}
/** Monday poll movement for the news page. */
export function pollMedia(s: GameState) {
  if (!s.apPrev.length || !s.ap.length) return; const a = s.ap[0], b = s.apPrev[0]; if (a !== b) story(s, 'poll', { ...base(s, a), o: TEAMS[b].name }, [a, b], 'league', true); const i = s.ap.indexOf(s.uid), j = s.apPrev.indexOf(s.uid);
  if (i >= 0 && (j < 0 || j - i >= 3) && i > 0) { story(s, 'move', { ...base(s, s.uid), rk: i + 1 }, [s.uid], 'league'); post(s, 'fan', 'fan.rank', s.uid, { rk: i + 1 }); } else if (i < 0 && j >= 0) story(s, 'drop', base(s, s.uid), [s.uid], 'league');
}
export const teamVars = base;

/** Posts you write yourself. Tone moves the fan base, and picking a fight can move it either way. */
export const TONES: { id: 'thank' | 'back' | 'focus' | 'spicy'; name: string; text: string }[] = [{ id: 'thank', name: 'Thank the fans', text: 'A small, safe lift' }, { id: 'back', name: 'Back a player', text: 'Lifts the mood and a player notices' }, { id: 'focus', name: 'Stay on message', text: 'Nobody gets mad' }, { id: 'spicy', name: 'Stir it up', text: 'Bigger swing, could go either way' }];
export function coachPost(s: GameState, tone: (typeof TONES)[number]['id'], pid?: number): string {
  const m = media(s); const rng = new Rng(hashSeed(s.seed, 'cp', s.nextId)); const p = s.teams[s.uid].roster.find((x) => x.id === pid) ?? s.teams[s.uid].roster[0]; const g = nextOf(s); const x = post(s, 'coach', `coach.${tone}`, s.uid, { p: lastName(p.name), o: g ? oppName(s, g.h === s.uid ? g.a : g.h) : 'everybody', no: g ? oppName(s, g.h === s.uid ? g.a : g.h) : 'the offseason', d: nextDay(s) }); x.mine = 1;
  const d = tone === 'thank' ? 1.5 : tone === 'back' ? 1.8 : tone === 'focus' ? 0.6 : rng.chance(0.5 + (s.coach.attrs.charisma - 50) * 0.006) ? 4.5 : -4; m.fans = clamp(m.fans + d, 3, 99); s.coach.security = clamp(s.coach.security + (tone === 'spicy' ? d * 0.25 : 0), 0, 100);
  return d >= 3 ? 'That one took off, and your fans love it.' : d > 0 ? 'Your fans liked that.' : 'That did not land well.';
}
export const canPost = (s: GameState) => !media(s).posts.some((p) => p.mine && p.day === s.day && p.season === s.season);

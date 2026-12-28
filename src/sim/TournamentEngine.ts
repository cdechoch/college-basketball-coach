/** Conference tournaments, the 76-team NCAA bracket and the NIT. Pure functions over ids and scores. */
import type { Bracket, ConfTourney, Nit, TourneyGame } from '../career/types';

export const REGIONS = ['East', 'West', 'South', 'Midwest'];
export const ROUNDS = ['Opening Round', 'First Round', 'Round of 32', 'Sweet 16', 'Elite Eight', 'Final Four', 'National Championship'];
const FINAL_SITES: Record<number, string> = { 2027: 'Detroit, MI', 2028: 'Las Vegas, NV', 2029: 'Indianapolis, IN', 2030: 'Arlington, TX', 2031: 'Atlanta, GA' };
const ROTATE = ['Houston, TX', 'San Antonio, TX', 'Phoenix, AZ', 'New Orleans, LA', 'Minneapolis, MN', 'Indianapolis, IN'];
export const finalFourSite = (season: number) => FINAL_SITES[season] ?? ROTATE[season % ROTATE.length];

/** Bracket order for n = 2^k so the top seeds meet last. */
export function seedOrder(n: number): number[] { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap((s) => [s, m - s]); } return o; }

/** Single elimination with byes for the top seeds. */
export function buildConfTourney(conf: string, seeds: number[], start: number): ConfTourney {
  const rounds = Math.ceil(Math.log2(seeds.length)); const size = 2 ** rounds; const order = seedOrder(size); const games: TourneyGame[] = []; let id = 0;
  type Slot = { t: number; s: number } | { g: number }; let line: Slot[] = order.map((s) => (s <= seeds.length ? { t: seeds[s - 1], s } : { t: -2, s }));
  for (let r = 1; r <= rounds; r++) {
    const next: Slot[] = [];
    for (let i = 0; i < line.length; i += 2) {
      const a = line[i], b = line[i + 1];
      if ('t' in a && 't' in b && (a.t === -2 || b.t === -2)) { next.push(a.t === -2 ? b : a); continue; }
      const g: TourneyGame = { id: id++, round: r, region: 0, a: 't' in a ? a.t : -1, b: 't' in b ? b.t : -1, sa: 't' in a ? a.s : 0, sb: 't' in b ? b.s : 0, from: ['g' in a ? a.g : null, 'g' in b ? b.g : null], d: start + r - 1, label: r === rounds ? 'Final' : r === rounds - 1 ? 'Semifinal' : r === rounds - 2 ? 'Quarterfinal' : `Round ${r}` };
      games.push(g); next.push({ g: g.id });
    }
    line = next;
  }
  return { conf, seeds, games, champ: -1, start, done: false, round: 1, rounds, alive: seeds.slice() };
}

/** Writes a final score and moves the winner along. Returns the winner's id. */
export function settle(games: TourneyGame[], id: number, sa: number, sb: number, ot = 0): number {
  const g = games.find((x) => x.id === id)!; g.hs = sa; g.as = sb; if (ot) g.ot = ot; const aWon = sa > sb; const w = aWon ? g.a : g.b, ws = aWon ? g.sa : g.sb;
  for (const n of games) { if (!n.from) continue; if (n.from[0] === id) { n.a = w; n.sa = ws; } if (n.from[1] === id) { n.b = w; n.sb = ws; } }
  return w;
}

export interface Candidate { id: number; conf: string; resume: number; eligible: boolean; wins: number; losses: number }
/** 32 automatic qualifiers and the 44 best resumes left. */
export function selectField(c: Candidate[], champs: Map<string, number>): { autos: Candidate[]; atLarge: Candidate[]; firstOut: Candidate[] } {
  const by = new Map(c.map((x) => [x.id, x])); const autos = [...champs.values()].map((id) => by.get(id)!).filter(Boolean); const isAuto = new Set(autos.map((x) => x.id));
  const rest = c.filter((x) => x.eligible && !isAuto.has(x.id) && x.wins >= x.losses).sort((a, b) => b.resume - a.resume);
  const n = 76 - autos.length; return { autos, atLarge: rest.slice(0, n), firstOut: rest.slice(n, n + 8) };
}

const R64: [number, number][] = [[1, 16], [8, 9], [5, 12], [4, 13], [6, 11], [3, 14], [7, 10], [2, 15]];
/**
 * 52 teams go straight to the First Round. The 12 lowest automatic qualifiers and the
 * 12 lowest at-large teams play 12 Opening Round games: qualifiers for the 15 and 16
 * lines, at-large teams for the 11 and 12 lines.
 */
export function buildBracket(f: ReturnType<typeof selectField>, days: number[]): Bracket {
  const cmp = (a: Candidate, b: Candidate) => b.resume - a.resume; const all = [...f.autos, ...f.atLarge].sort(cmp); const overall = new Map(all.map((x, i) => [x.id, i + 1])); const autoIds = new Set(f.autos.map((x) => x.id));
  const openA = [...f.autos].sort(cmp).slice(-12), openL = [...f.atLarge].sort(cmp).slice(-12); const opening = new Set([...openA, ...openL].map((x) => x.id)); const direct = all.filter((x) => !opening.has(x.id));
  const pair = (l: Candidate[]) => { const p: [Candidate, Candidate][] = []; const pool = l.slice(); while (pool.length) { const a = pool.shift()!; let j = pool.length - 1; while (j > 0 && pool[j].conf === a.conf) j--; p.push([a, pool.splice(j, 1)[0]]); } return p; };
  const pairs = [...pair(openL), ...pair(openA)];
  // 64 slots: opening winners hold overall lines 41-46 and 59-64.
  type Slot = { c?: Candidate; open?: number; confs: string[] }; const slots: Slot[] = []; let k = 0;
  for (let i = 1; i <= 64; i++) { const o = i >= 41 && i <= 46 ? i - 41 : i >= 59 ? i - 53 : -1; slots.push(o >= 0 ? { open: o, confs: [pairs[o][0].conf, pairs[o][1].conf] } : { c: direct[k], confs: [direct[k++].conf] }); }
  const regions: Slot[][] = [[], [], [], []]; const perms: number[][] = []; const build = (p: number[], left: number[]) => { if (!left.length) perms.push(p); left.forEach((x, i) => build([...p, x], left.filter((_, j) => j !== i))); }; build([], [0, 1, 2, 3]);
  const weight = [0, 0, 0, 0];
  for (let line = 0; line < 16; line++) {
    const four = slots.slice(line * 4, line * 4 + 4); let best = perms[0], bc = 1e9;
    for (const p of perms) { let c = 0; p.forEach((r, i) => { c += (line % 2 ? 3 - i : i) === r ? 0 : 0.6; if (line) c += Math.abs(weight[r] + line * 4 + i - ((line + 1) * (line * 4 + 3)) / 2) * 0.08; regions[r].forEach((s, l) => { if (s.confs.some((x) => four[i].confs.includes(x))) c += line < 4 ? 9 : l + line < 9 ? 3 : 1; }); }); if (c < bc) { bc = c; best = p; } }
    best.forEach((r, i) => { regions[r].push(four[i]); weight[r] += line * 4 + i; });
  }
  const games: TourneyGame[] = []; const field: Bracket['field'] = []; let id = 12; const openGame: TourneyGame[] = new Array(12);
  const put = (c: Candidate, seed: number, region: number, op: boolean) => field.push({ tid: c.id, seed, overall: overall.get(c.id)!, auto: autoIds.has(c.id), region, opening: op });
  regions.forEach((reg, r) => R64.forEach(([hi, lo], i) => {
    const g: TourneyGame = { id: id++, round: 1, region: r, a: -1, b: -1, sa: hi, sb: lo, from: [null, null], d: days[1] + ((r + (i >> 1)) % 2), label: ROUNDS[1] };
    [hi, lo].forEach((seed, side) => { const s = reg[seed - 1]; if (s.c) { if (side) g.b = s.c.id; else g.a = s.c.id; put(s.c, seed, r, false); } else { const o = s.open!; const [x, y] = pairs[o]; openGame[o] = { id: o, round: 0, region: r, a: x.id, b: y.id, sa: seed, sb: seed, d: days[0] + (o % 2), label: ROUNDS[0], note: o < 6 ? 'At-large' : 'Automatic qualifiers' }; g.from![side] = o; put(x, seed, r, true); put(y, seed, r, true); } });
    games.push(g);
  }));
  let prev = games.slice(); const list = [...openGame, ...games];
  for (let round = 2; round <= 4; round++) { const next: TourneyGame[] = []; for (let i = 0; i < prev.length; i += 2) { const g: TourneyGame = { id: id++, round, region: prev[i].region, a: -1, b: -1, sa: 0, sb: 0, from: [prev[i].id, prev[i + 1].id], d: days[round] + (round === 4 ? prev[i].region % 2 : prev[i].d - days[round - 1]), label: ROUNDS[round] }; next.push(g); } list.push(...next); prev = next; }
  // The best No. 1 seed can only meet the second best in the final.
  const one = regions.map((reg, r) => [overall.get(reg[0].c!.id)!, r]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); const semis: [number, number][] = [[one[0], one[3]], [one[1], one[2]]];
  semis.forEach(([x, y]) => list.push({ id: id++, round: 5, region: -1, a: -1, b: -1, sa: 0, sb: 0, from: [prev[x].id, prev[y].id], d: days[5], label: ROUNDS[5] }));
  list.push({ id, round: 6, region: -1, a: -1, b: -1, sa: 0, sb: 0, from: [id - 2, id - 1], d: days[6], label: ROUNDS[6] });
  return { field, games: list, champ: -1, firstOut: f.firstOut.map((x) => x.id), revealed: false };
}

/** 24 teams from 2027 on: the top eight skip the first round, and better seeds host until the final in Detroit. */
export function buildNit(ids: number[], sel: number): Nit {
  const seeds = ids.slice(0, 24); const t = buildConfTourney('NIT', seeds, 0); const days = [0, sel + 2, sel + 6, sel + 9, sel + 15, sel + 21]; const names = ['', 'First Round', 'Second Round', 'Quarterfinal', 'Semifinal', 'Final'];
  t.games.forEach((g) => { g.d = days[g.round]; g.label = names[g.round]; }); return { games: t.games, champ: -1, field: seeds };
}

export const NIT_SITE = 'Detroit, MI'; export const CROWN_SITE = 'Las Vegas, NV';
/** The College Basketball Crown: eight teams, one long weekend in Las Vegas, every game on a neutral floor. */
export function buildCrown(ids: number[], sel: number): Nit {
  const t = buildConfTourney('CROWN', ids.slice(0, 8), 0); const days = [0, sel + 18, sel + 20, sel + 21]; const names = ['', 'Quarterfinal', 'Semifinal', 'Championship']; t.games.forEach((g) => { g.d = days[g.round]; g.label = names[g.round]; }); return { games: t.games, champ: -1, field: ids.slice(0, 8) };
}
export interface PostCandidate { id: number; conf: string; resume: number; wins: number; losses: number }
/**
 * Fills the two smaller events from everyone the NCAA left out. The Crown takes two each from the Big 12, Big Ten
 * and Big East and two at large. The NIT gives the ten best leagues a spot, the ACC and SEC a second, then goes by resume.
 */
export function selectPost(c: PostCandidate[], leagues: string[]): { nit: number[]; crown: number[] } {
  const pool = c.filter((x) => x.wins >= x.losses).sort((a, b) => b.resume - a.resume); const rest = c.filter((x) => x.wins < x.losses).sort((a, b) => b.resume - a.resume); const crown: number[] = []; const used = new Set<number>(); const take = (l: number[], x?: PostCandidate) => { if (x && !used.has(x.id)) { used.add(x.id); l.push(x.id); } };
  for (const cf of ['B12', 'B1G', 'BE']) for (let k = 0; k < 2; k++) take(crown, pool.find((x) => x.conf === cf && !used.has(x.id)));
  for (const x of [...pool.filter((p) => ['B12', 'B1G', 'BE', 'ACC', 'SEC'].includes(p.conf)), ...pool]) { if (crown.length >= 8) break; take(crown, x); }
  const nit: number[] = []; for (const cf of leagues.slice(0, 10)) take(nit, pool.find((x) => x.conf === cf && !used.has(x.id))); for (const cf of ['ACC', 'SEC']) take(nit, pool.find((x) => x.conf === cf && !used.has(x.id)));
  for (const x of [...pool, ...rest]) { if (nit.length >= 24) break; take(nit, x); } for (const x of rest) { if (crown.length >= 8) break; take(crown, x); }
  const r = new Map(c.map((x) => [x.id, x.resume])); const by = (a: number, b: number) => r.get(b)! - r.get(a)!; return { nit: nit.sort(by), crown: crown.sort(by) };
}

/** Plays out whatever is left of a bracket with any score function. */
export function simulateBracket(b: { games: TourneyGame[]; champ: number }, play: (a: number, b: number, g: TourneyGame) => { hs: number; as: number; ot?: number }): number {
  let w = -1; for (const g of [...b.games].sort((x, y) => x.round - y.round || x.id - y.id)) { if (g.hs != null) { w = g.hs > g.as! ? g.a : g.b; continue; } const r = play(g.a, g.b, g); w = settle(b.games, g.id, r.hs, r.as, r.ot); } return (b.champ = w);
}

/** Real recruiting classes. Each career keeps its own copy, so a newer list never renames someone already on a board. */
import { TEAMS, importStatus, loadRecruits } from '../data/loader';
import { stateOf } from '../data/names';
import { CLASS_SIZE, type Kin, type Seat } from '../data/generator';
import type { RecruitRow } from '../data/types';
import { clamp } from '../lib/rng';
import type { GameState } from './types';

const byName = new Map(TEAMS.flatMap((t) => [[t.short, t.id], [t.name, t.id]] as [string, number][]));
/** Gives every prospect the slot nearest his rank. `held` lists recruit ids whose slots are spoken for. */
export function seat(rows: RecruitRow[], held: Iterable<number> = []): Seat[] {
  const used = new Set(held); const out: Seat[] = [];
  for (const r of [...rows].sort((a, b) => a.class - b.class || (a.rank ?? 999) - (b.rank ?? 999))) {
    let i = clamp((r.rank ?? [0, 640, 340, 120, 26, 0][r.stars] + 1) - 1, 0, CLASS_SIZE - 1); while (i < CLASS_SIZE && used.has(r.class * 10000 + i)) i++; if (i >= CLASS_SIZE) continue; used.add(r.class * 10000 + i);
    const d = r.father; const t = d ? byName.get(d.school) : undefined; const kin: Kin | 0 = d && t != null ? { n: d.name, t, r: 'player', y: [d.from, d.to] } : 0;
    out.push([r.class, i, r.name, r.pos, r.stars, r.home, r.ht ?? 0, r.wt ?? 0, r.committed ? byName.get(r.committed) ?? -1 : -1, r.rating ?? 0, r.pot ? 'FDCBA'.indexOf(r.pot) : -1, kin]);
  }
  return out;
}
/** Leaves out anyone who moved up a class and is already a freshman somewhere: same name, same home state. */
export function notYetHere(rows: RecruitRow[], freshmen: { name: string; home: string }[]): RecruitRow[] { const has = new Set(freshmen.map((p) => `${p.name}|${stateOf(p.home)}`)); return rows.filter((r) => !has.has(`${r.name}|${stateOf(r.home)}`)); }

/** Brings the real classes into a career that began without them. Classes that have started signing stay as they are, and so does everyone on your board. */
export async function adoptProspects(s: GameState): Promise<void> {
  if (s.prospects) return; if (!s.rules.realRosters && !importStatus().recruits) { s.prospects = []; return; }
  const begun = new Set(Object.keys(s.signed).map((id) => Math.floor(+id / 10000))); const rows = (await loadRecruits()).filter((r) => r.class >= s.season && !begun.has(r.class)); const held = Object.keys(s.board).map(Number);
  s.prospects = seat(rows, held);
}
/** How many real prospects lead a class. */
export const realCount = (s: GameState, cls: number) => (s.prospects ?? []).reduce((n, x) => n + (x[0] === cls ? 1 : 0), 0);

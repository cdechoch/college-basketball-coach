import { expect } from 'vitest';
import type { GameState } from '../src/career/types';
export function runCheck(s: GameState) { const ids = new Set<number>(); for (const t of s.teams) for (const p of t.roster) { expect(p.r.length).toBe(19); expect(Number.isFinite(p.ovr)).toBe(true); expect(ids.has(p.id)).toBe(false); ids.add(p.id); expect(p.st.every(Number.isFinite)).toBe(true); } }

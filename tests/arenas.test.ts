import { describe, expect, it } from 'vitest';
import { ARENAS, TEAMS } from '../src/data/loader';
import { isCourt, pickArena, seatsIn, type ArenaPage } from '../src/career/arenas';

const of = (n: string) => TEAMS.find((t) => t.name === n)!;
const page = (title: string, extract: string, index = 1): ArenaPage => ({ title, extract, index, fullurl: '' });
describe('home arenas', () => {
  it('sends each school to the building he asked for', () => {
    expect(ARENAS[of('Florida').espn].page).toBe("O'Connell Center"); expect(of('Florida').arena).toBe("Tower Hill Arena at the O'Connell Center"); expect(ARENAS[of('Stetson').espn].page).toBe('Edmunds Center'); expect(of('Northern Arizona').arena).toBe('Walkup Skydome'); expect(ARENAS[of('Northern Arizona').espn].page).toBe('Walkup Skydome');
    for (const n of ['West Florida', 'New Haven']) { const a = ARENAS[of(n).espn]; expect(a.text!.length).toBeGreaterThan(60); expect(a.url).toMatch(/^https:/); expect(a.source).toBeTruthy(); expect(a.photo?.src).toMatch(/^https:/); expect(a.capacity).toBeGreaterThan(500); }
  });
  it('only lists schools in the game, and credits every linked photo', () => { const ids = new Set(TEAMS.map((t) => String(t.espn))); for (const [k, a] of Object.entries(ARENAS)) { expect(ids.has(k)).toBe(true); expect(a.page || a.photo || a.text || a.capacity).toBeTruthy(); if (a.photo) expect(!!a.photo.file !== !!(a.photo.src && a.photo.by && a.photo.link)).toBe(true); if (a.text) expect(a.url && a.source).toBeTruthy(); } });
  it('never takes a football stadium, a team, a company or a list for an arena', () => {
    const swamp = page('Ben Hill Griffin Stadium', 'Ben Hill Griffin Stadium, popularly known as "The Swamp", is a football stadium in Gainesville, Florida.'); expect(isCourt(swamp)).toBe(false); expect(pickArena([swamp], 'Tower Hill Arena')).toBeUndefined();
    expect(isCourt(page('Cal State Fullerton Titans football', 'The football program played in Titan Gym.'))).toBe(false); expect(isCourt(page('Food City', 'Food City is an American supermarket chain.'))).toBe(false); expect(isCourt({ ...page('Memorial Gymnasium', 'Memorial Gymnasium may refer to:'), pageprops: { disambiguation: '' } })).toBe(false);
    expect(isCourt(page('Cameron Indoor Stadium', 'Cameron Indoor Stadium is an indoor arena on the campus of Duke University.'))).toBe(true);
  });
  it('finds a renamed building in search by its full name', () => { const right = page('New Bank Arena', 'New Bank Arena, formerly Old Gym, is a multi-purpose arena.', 3); expect(pickArena([page('Bank of Somewhere Arena', 'An arena in another town.', 1), right], 'New Bank Arena')).toBe(right); });
  it('reads the seat count of this building, not of the one it replaced', () => {
    expect(seatsIn("Tower Hill Arena at the Stephen C. O'Connell Center is a 10,500-seat multi-purpose arena.")).toBe(10500); expect(seatsIn('It has a capacity of 5,000 seats.')).toBe(5000); expect(seatsIn("It was built next to and replaced the university's 3,000-seat Memorial Hall.")).toBe(0);
    expect(seatsIn('It replaced Maclellan Gymnasium, a 4,177-seat gymnasium now used for volleyball. The new arena is an 11,000-seat building.')).toBe(11000); expect(seatsIn('The 15,500-seat arena was completed in 2013 and replaced the old center.')).toBe(15500); expect(seatsIn('A gym on campus.')).toBe(0);
  });
});

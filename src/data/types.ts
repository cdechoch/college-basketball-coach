/** Shapes shared by the data files, the simulation and the career layer. */
export type Pos = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export const POSITIONS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];

/** Season stat line, in this order everywhere. */
export const STAT = { GP: 0, GS: 1, SEC: 2, PTS: 3, FGM: 4, FGA: 5, TPM: 6, TPA: 7, FTM: 8, FTA: 9, ORB: 10, DRB: 11, AST: 12, STL: 13, BLK: 14, TOV: 15, PF: 16 } as const;
export const STAT_N = 17;

export type OffSet = 'FIVE_OUT' | 'HORNS' | 'POST_UP' | 'FOUR_OUT';
export type DefSet = 'MAN' | 'ZONE_23' | 'ZONE_32' | 'PRESS_1211';
export type PressFreq = 0 | 1 | 2 | 3; // never, late only, situational, always
export const OFF_SETS: Record<OffSet, string> = { FIVE_OUT: '5-Out pick and roll', HORNS: 'Horns double elbow', POST_UP: 'Low-post iso', FOUR_OUT: '4-Out 1-In motion' };
export const DEF_SETS: Record<DefSet, string> = { MAN: 'Man-to-man', ZONE_23: '2-3 zone', ZONE_32: '3-2 zone', PRESS_1211: '1-2-1-1 press' };
export const PRESS_LABEL = ['Never', 'Late and trailing', 'After makes', 'Always'];

export interface Tactics {
  off: OffSet; off2: OffSet; def: DefSet; def2: DefSet;
  /** Four go-to sets on the clipboard, used in order of preference. */
  plays: [OffSet, OffSet, OffSet, OffSet];
  press: PressFreq;
  /** Sliders 0 to 100, 50 is neutral. */
  tempo: number; fastBreak: number; crash: number; pressure: number;
}

export interface ConferenceInfo { id: string; name: string; tier: 1 | 2 | 3 }
export interface TeamInfo {
  id: number; espn: number; abbr: string; name: string; short: string; mascot: string; conf: string;
  city: string; state: string; arena: string; color: string; alt: string;
  prestige: number; rating: number; legacy?: 1;
  /** First season (ending year) a reclassifying program may play in the NCAA Tournament. */
  eligibleFrom?: number;
}

/** [name, position, jersey, height in, weight lb, year 1-4, hometown, 19 two-digit ratings, potential 0-4, season stats or 0, 1 if he transferred in this year] */
export type RosterRow = [string, Pos, number, number, number, number, string, string, number, (number[] | 0)?, 1?];
/** [day from Nov 1, home, away, flags, home score?, away score?] with ids of 1000+ pointing into `others` */
export type GameRow = number[];

export interface TeamsFile { season: number; /** Last day with real results. */ asOf: string; source: string; conferences: ConferenceInfo[]; teams: TeamInfo[] }
export interface RostersFile { season: number; source: string; rosters: RosterRow[][] }
export interface SeasonFile { season: number; source: string; asOf: string; others: string[]; games: GameRow[]; /** Per team: 15 season totals, then 15 for its opponents. */ stats?: (number[] | null)[] }

/** A real recruit, from src/data/recruits.json or a file imported in the app. */
export interface RecruitRow {
  class: number; name: string; pos: Pos; stars: 1 | 2 | 3 | 4 | 5; home: string;
  ht?: number; wt?: number; rank?: number; rating?: number; pot?: 'A' | 'B' | 'C' | 'D' | 'F'; committed?: string; source?: string;
  /** A father who played in college: his name, his school, and the first and last seasons he played there (ending years). */
  father?: { name: string; school: string; from: number; to: number };
}
/** One bundled prospect. The file lists each class in rank order; `columns` there names the fields. */
export type ProspectRow = [string, Pos, string, number, number, number, number, [string, number, number, number]?];
export interface RecruitsFile { source: string; asOf: string; classes: Record<string, ProspectRow[]> }

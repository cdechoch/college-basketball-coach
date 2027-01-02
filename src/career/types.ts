import type { Pos, Tactics } from '../data/types';
import type { Kin, Seat, Son } from '../data/generator';
import type { NameState } from './names';

/** [season, team, games, ppg, rpg, apg, overall, packed season totals, box plus-minus times ten]. Seasons finished before totals were kept end at overall. */
export type HistRow = [number, number, number, number, number, number, number, string?, number?];
export interface Player {
  id: number; name: string; pos: Pos; num: number; ht: number; wt: number;
  /** Eligibility year in progress, 1 to 4 (or 5 under the five-year rule). */
  yr: number;
  /** 0 never, 1 redshirting this season, 2 already used. */
  rs: 0 | 1 | 2;
  home: string; r: number[]; ovr: number; pot: number; stars: number;
  joined: number; via: 'HS' | 'JUCO' | 'INT' | 'PORTAL' | 'WALK';
  /** Highest NIL the program ever promised him. Offers below this carry risk. */
  floor: number;
  st: number[]; hist: HistRow[];
  /** Depth chart, user team only: starting spot 0-4 or -1, and target minutes. */
  spot?: number; min?: number; drill?: number;
  inj?: Injury;
  /** Durability 25 to 99. Filled from his id when a save has none. */
  dur?: number;
  /** Transfers used since the 2026-27 reset, and the season (ending year) he must sit out. */
  xf?: number; sit?: number;
  /** 1 for a real athlete from the bundled rosters or an import. The game never writes quotes for him. */
  real?: 1;
  /** His father, when the father played or coached. */
  kin?: Kin;
}
export interface Injury {
  /** Index into the injury table. */
  k: number;
  /** Career day he was hurt, the day he is cleared, and the window the staff quoted. */
  on: number; until: number; est: [number, number];
  plan: 'rest' | 'play';
  /** Games played on it so far. */
  games: number; career?: 1;
}
export interface TeamState {
  prestige: number; coach: string; coachRating: number; coachYears: number; tactics: Tactics; roster: Player[];
  w: number; l: number; cw: number; cl: number; streak: number;
  /** Real-season games against non-Division I teams already in the record. */
  srs: number; sos: number; rpi: number; net: number; resume: number; quad: [number, number][];
  /** [season, wins, losses, conf wins, conf losses, seed, finish] */
  hist: [number, number, number, number, number, number, string][];
  bx?: TeamBox;
  /** His entry in `coaches`. Missing at your own school. */
  cid?: number;
}
/** Season totals for a team and its opponents. `n` counts the games with a full opponent line. */
export interface TeamBox { o: number[]; d: number[]; n: number }
/** t: 0 regular, 1 conference tournament, 2 NCAA, 3 NIT, 4 multi-team event, 5 College Basketball Crown */
export type GameType = 0 | 1 | 2 | 3 | 4 | 5;
export interface Game { d: number; h: number; a: number; n: 0 | 1; c: 0 | 1; t: GameType; hs?: number; as?: number; ot?: number; ev?: string; real?: 1; /** Tournament game this entry settles, and its conference for league tournaments. */ tg?: number; cf?: string }

export type Phase = 'camps' | 'schedule' | 'preseason' | 'season' | 'review' | 'realign' | 'carousel' | 'staff' | 'training' | 'retention' | 'portal' | 'final';
export const PHASES: Phase[] = ['camps', 'schedule', 'preseason', 'season', 'review', 'realign', 'carousel', 'staff', 'training', 'retention', 'portal', 'final'];

export type AttrKey = 'training' | 'offense' | 'defense' | 'discipline' | 'scouting' | 'charisma';
export const ATTR_KEYS: AttrKey[] = ['training', 'offense', 'defense', 'discipline', 'scouting', 'charisma'];
export interface Goal { id: string; text: string; done: boolean; failed?: boolean; xp: number }
export interface Coach {
  name: string; age: number; alma: string; attrs: Record<AttrKey, number>; xp: number;
  w: number; l: number; bids: number; tourneyWins: number; finalFours: number; titles: number; confTitles: number;
  /** Athletic director's patience, 0 to 100. */
  security: number; goals: Goal[];
  hist: { season: number; tid: number; w: number; l: number; note: string }[];
}
export interface Assistant { id: number; name: string; training: number; scouting: number; charisma: number; /** Prestige needed to hire him. */ need: number; medical?: number; /** His entry in `coaches`, for former players on your staff. */ cid?: number }

export interface BoardEntry {
  interest: number; film: 0 | 1; camp: 0 | 1; scout: 0 | 1 | 2; home: 0 | 1 | 2 | 3; campus: 0 | 1;
  /** NIL offer as a percent of his asking price, or null with no scholarship offer. */
  offer: number | null; floor: number;
  /** Week index of last contact and last boosting phone call. */
  touched: number; called: number; auto: 0 | 1; pri: 1 | 2 | 3; /** Season he went on the board. */ since: number;
}
export interface Commit { id: number; cost: number; season: number }
export interface Mail { id: number; season: number; day: number; from: string; subj: string; body: string; tag: 'recruiting' | 'ad' | 'team' | 'league' | 'fun' | 'job'; read: boolean; link?: string }

export interface NilState {
  total: number; roster: number; recruiting: number; spentRoster: number; spentRecruiting: number;
  lines: [string, number][];
  /** Share of the budget held for returning players, 0 to 100. */
  split: number; support: 0 | 1 | 2 | 3 | 4;
}
export interface PortalPlayer { p: Player; from: number; stars: number; ask: number; interest: number; offer: number | null; to?: number; kind: 'PORTAL' | 'JUCO' | 'INT' | 'HS'; rid?: number }
export type LeaveWhy = 'graduated' | 'draft' | 'minutes' | 'portal' | 'injury' | 'overseas' | 'sport' | 'personal' | 'service' | 'mission' | 'coaching' | 'academics' | 'degree';
export interface OffState {
  leaving: { pid: number; name: string; ovr: number; why: LeaveWhy }[];
  /** Notable departures around the country. */
  national?: { name: string; tid: number; ovr: number; yr: number; why: LeaveWhy }[];
  /** Percent of asking price offered to each returning player. */
  offers: Record<number, number>; resolved: boolean;
  trained: boolean; gains: Record<number, [number, number, string]>;
  portal: PortalPlayer[]; round: number; added: number; news: string[];
}
export interface JobOpening { tid: number; rank: number; list: { name: string; grade: number; you?: true; cid?: number }[]; why?: ExitWhy }
export type ExitWhy = 'change' | 'retired' | 'left';
/** One job. `r` is head coach or assistant, `a` and `b` the first and last seasons (0 while he is there), then wins, losses, NCAA bids, Final Fours and titles as head coach. */
export interface Stint { t: number; r: 'H' | 'A'; a: number; b: number; w: number; l: number; n: number; f: number; c: number; /** Part of a season, so the record is his own and not the team's. */ x?: 1 }
/** What he did as a player in this career. */
export interface PlayLine { t: number; a: number; b: number; pos: Pos; gp: number; pts: number; ovr: number; real?: 1; /** He played for you. */ me?: 1 }
/** Anyone who coaches. `r`: head coach, assistant, between jobs, retired. `k` is the ESPN school id of a real coach in coaches.json. */
export interface CoachRec { id: number; name: string; r: 'H' | 'A' | 'F' | 'R'; t: number; born: number; home: string; alma: number; rate: number; st: Stint[]; k?: number; it?: 1; pl?: PlayLine; kin?: Kin; /** Record from before this career, for invented coaches: wins, losses, bids, Final Fours, titles. */ p0?: number[]; /** Season he was last let go. */ off?: number; /** He worked for you. */ aide?: 1 }
/** A former player who will go into coaching, and the season he starts. */
export interface Alum { name: string; home: string; born: number; iq: number; on: number; pl: PlayLine; kin?: Kin }
/** A running story: kind, the people and teams in it, how far along it is and the day of its next chapter. */
export interface Arc { k: string; id: string; step: number; at: number; tid: number; o?: number; pid?: number; cid?: number; v: Record<string, string | number> }
export interface RadioShow { season: number; day: number; title: string; lines: [string, string][] }

export interface TourneyGame { id: number; round: number; region: number; a: number; b: number; sa: number; sb: number; from?: [number | null, number | null]; hs?: number; as?: number; ot?: number; d: number; label?: string; note?: string }
export interface ConfTourney { conf: string; seeds: number[]; games: TourneyGame[]; champ: number; start: number; done: boolean; round: number; rounds: number; alive: number[] }
export interface Bracket { field: { tid: number; seed: number; overall: number; auto: boolean; region: number; opening: boolean }[]; games: TourneyGame[]; champ: number; firstOut: number[]; revealed: boolean }
export interface Nit { games: TourneyGame[]; champ: number; field: number[] }

export interface Rules { earlyDraft: boolean; dealbreaker: boolean; fiveYear: boolean; realRosters: boolean; /** Real prospects through the last class that has been ranked. Missing means the same as realRosters. */ realRecruits?: boolean; halfMin: number; injuries?: boolean; pcsa?: boolean; realign?: boolean }
export interface Honor { season: number; champ: number; runner: number; nit: number; crown?: number; poy: string; you?: string }

/** `up` is the school whose exit opened this spot, `veto` is yours, and `back` marks a return you ordered. */
export interface Move { tid: number; from: string; to: string; season: number; why: string; up?: number; veto?: 1; back?: 1 }
export interface RealignState { moves: Move[]; mood: 'quiet' | 'ripple' | 'wave'; invite: { to: string; why: string; answer?: 'yes' | 'no'; up?: number; fill?: boolean } | null; log: string[]; v?: 2 }

export type PostKind = 'fan' | 'player' | 'team' | 'reporter' | 'rival' | 'coach';
export interface Post { id: number; season: number; day: number; who: string; at: string; kind: PostKind; tid: number; text: string; likes: number; pid?: number; replies?: { who: string; at: string; text: string; likes: number }[]; mine?: 1 }
export interface NewsItem { id: number; season: number; day: number; tag: 'game' | 'injury' | 'portal' | 'recruiting' | 'league' | 'coaches' | 'draft' | 'rules' | 'postseason' | 'feature'; head: string; body: string; tids: number[]; big?: 1 }
/** Feeds plus the counters that keep any generated line from appearing twice in a career. */
export interface Media { posts: Post[]; news: NewsItem[]; said: Record<string, number>; seen: string; fans: number; radio?: RadioShow[] }

/** A game finished early on today's card, kept with the career until the day is played. */
export interface HeldGame { d: number; h: number; a: number; hs: number; as: number; ot: number; box: number[] }

export interface GameState {
  v: 1; id: string; seed: number; created: string; saved: string;
  path: 'career' | 'open'; start: 'today' | 'tipoff' | 'next'; rules: Rules;
  /** Ending year of the season in progress. */
  season: number; day: number; phase: Phase; uid: number; nextId: number;
  coach: Coach; staff: Assistant[]; pool: Assistant[]; teams: TeamState[]; games: Game[]; others: string[];
  /** Weekly recruiting hours left, and the week they belong to. */
  hours: number; week: number; board: Record<number, BoardEntry>; commits: Commit[]; signed: Record<number, number>; campDays: number;
  nil: NilState; off: OffState | null; jobs: JobOpening[]; fired: boolean;
  ap: number[]; apPrev: number[]; mail: Mail[]; confT: ConfTourney[]; ncaa: Bracket | null; nit: Nit | null;
  nonconf: { d: number; opp: number; site: 'H' | 'A' | 'N' }[]; mte: string | null; focus: number;
  honors: Honor[]; awards: { season: number; poy: number; allAmerica: number[]; allConf: Record<string, number[]> } | null;
  shows: string[]; dataThrough: number;
  crown?: Nit | null; media?: Media;
  /** Real prospects by class and slot. */
  prospects?: Seat[];
  names?: NameState; sons?: Son[]; coaches?: CoachRec[]; alum?: Alum[];
  /** Storylines in progress, and the ones already told. */
  arcs?: { on: Arc[]; done: string[]; /** Season and day each kind last opened. */ last: Record<string, number>; /** Wins over ranked teams this season, by school. */ up: Record<number, number>; /** Chapters since the last radio show. */ week: { key: string; v: Record<string, string | number>; tid: number; head: string }[]; /** Your leading scorer in the last game. */ best?: { d: number; p: string; n: number } };
  /** Head athletic trainer, and whether the staff decides who plays hurt. */
  trainer?: Assistant; medAuto?: boolean;
  /** Conference changes made during this career: team id to conference id. */
  conf?: Record<number, string>; moves?: Move[]; realign?: RealignState | null; /** Season of each veto, by school and league. */ vetoes?: Record<string, number>; /** Results already in from today's card. */ held?: HeldGame[];
}

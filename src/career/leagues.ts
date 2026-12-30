/** What the realignment model knows about real leagues: their order, their football, their size, their map and their wish lists. */

/** Leagues with a full power-conference football schedule. */
export const POWER = new Set(['SEC', 'B1G', 'B12', 'ACC']);
/** Every league that plays top-level (FBS) football. */
export const FBS_LEAGUES = new Set(['SEC', 'B1G', 'B12', 'ACC', 'P12', 'AMER', 'MW', 'CUSA', 'MAC', 'SBC']);
/** Members of those leagues that do not play FBS football. */
export const NO_FBS = new Set(['Gonzaga', 'Wichita State', 'Grand Canyon', 'UC Davis']);
/** FBS football schools whose basketball team lives in another league, and the leagues that would take all of their sports. */
export const ALIAS_FBS: Record<string, string[]> = { UConn: ['B12', 'ACC'], 'Northern Illinois': ['MAC', 'MW'], 'North Dakota State': ['MW'], 'Sacramento State': ['MW'], Army: [], Navy: [] };
/** Leagues that only ever call the schools on their list. Your own school can still earn its way into a power league. */
export const LIST_ONLY = new Set(['SEC', 'B1G', 'B12', 'ACC', 'PAT']);
/** Leagues that stay in the South, and the states that count. */
export const SOUTHERN = new Set(['SOC', 'BSO', 'ASUN', 'SBC']);
export const SOUTH = new Set(['KY', 'TN', 'VA', 'WV', 'NC', 'SC', 'GA', 'FL', 'AL', 'MS', 'LA', 'AR', 'TX']);
/** Pecking order, mostly basketball with television money at the top. A school only moves up this list. */
export const STANDING: Record<string, number> = { SEC: 100, B1G: 100, B12: 92, ACC: 86, BE: 81, P12: 70, A10: 62, AMER: 60, MW: 60, MVC: 55, WCC: 54, CUSA: 50, MAC: 50, SBC: 50, IVY: 48, CAA: 47, BW: 46, SOC: 45, SUM: 43, HOR: 43, BSKY: 42, METRO: 42, UAC: 41, BSO: 41, ASUN: 40, PAT: 39, AE: 38, SLC: 38, OVC: 36, NEC: 32, MEAC: 31, SWAC: 31 };
/** A league that drops below this looks for a replacement. */
export const FLOOR: Record<string, number> = { SEC: 16, B1G: 18, B12: 16, ACC: 16, BE: 11, P12: 9, A10: 13, AMER: 12, MW: 9, MVC: 10, WCC: 9, CUSA: 9, MAC: 11, SBC: 13, IVY: 8, CAA: 12, BW: 10, SOC: 10, SUM: 8, HOR: 10, BSKY: 10, METRO: 12, UAC: 8, BSO: 8, ASUN: 8, PAT: 9, AE: 8, SLC: 10, OVC: 8, NEC: 8, MEAC: 8, SWAC: 10 };
/** The most members a league will carry. */
export const CAP: Record<string, number> = { SEC: 20, B1G: 20, B12: 18, ACC: 18, BE: 14, P12: 12, A10: 15, AMER: 14, MW: 12, MVC: 12, WCC: 11, CUSA: 12, MAC: 13, SBC: 14, IVY: 8, CAA: 14, BW: 12, SOC: 12, SUM: 10, HOR: 12, BSKY: 12, METRO: 14, UAC: 11, BSO: 11, ASUN: 11, PAT: 11, AE: 11, SLC: 12, OVC: 11, NEC: 11, MEAC: 10, SWAC: 12 };
/** How far, in miles, a league will stretch from its closest members. */
export const RADIUS: Record<string, number> = { SEC: 500, B1G: 500, B12: 450, ACC: 450, BE: 420, P12: 650, A10: 420, AMER: 520, MW: 650, MVC: 340, WCC: 620, CUSA: 430, MAC: 300, SBC: 340, CAA: 260, BW: 420, SOC: 260, SUM: 430, HOR: 230, BSKY: 480, METRO: 210, UAC: 430, BSO: 240, ASUN: 380, PAT: 230, AE: 220, SLC: 340, OVC: 300, NEC: 240, MEAC: 260, SWAC: 420 };
/** Schools a league has a real reason to call, with how strong the fit is. */
export const WISH: Record<string, Record<string, number>> = {
  SEC: { 'Florida State': 6, Clemson: 6, 'North Carolina': 5, 'Virginia Tech': 3, Miami: 3, Virginia: 2, 'NC State': 2, Louisville: 1, Kansas: 1 },
  B1G: { 'North Carolina': 5, 'Notre Dame': 5, Virginia: 4, Miami: 4, 'Florida State': 3, 'Georgia Tech': 3, Duke: 3, Stanford: 2, Kansas: 2, California: 1, Pittsburgh: 1, Colorado: 1, Arizona: 1 },
  B12: { Louisville: 4, Pittsburgh: 4, 'San Diego State': 4, Memphis: 4, UConn: 3, 'NC State': 3, 'Virginia Tech': 3, 'Boise State': 3, 'South Florida': 3, SMU: 2, 'Colorado State': 2, 'Oregon State': 2, 'Washington State': 2, UNLV: 2, Tulane: 1, 'Utah State': 1 },
  ACC: { 'South Florida': 5, UConn: 3, Memphis: 4, Tulane: 4, Temple: 2, 'East Carolina': 2, Rice: 1, Charlotte: 1 },
  BE: { VCU: 14, Dayton: 8, 'Saint Louis': 8, "Saint Joseph's": 2, 'Loyola Chicago': 2, Richmond: 1.5, 'Rhode Island': 1, 'George Mason': 1, Davidson: 1, 'Wichita State': 1 },
  P12: { UNLV: 6, 'New Mexico': 5, Nevada: 3, Memphis: 3, "Saint Mary's": 3, UTSA: 3, 'North Texas': 3, Tulane: 2, Rice: 2, Wyoming: 2, "Hawai'i": 2, 'Grand Canyon': 2, 'San José State': 1, 'Air Force': 1 },
  A10: { Charleston: 4, Hofstra: 4, Belmont: 4, Towson: 3, Drake: 3, Northeastern: 3, 'UNC Wilmington': 3, Iona: 3, Furman: 3, 'Murray State': 2, Bradley: 2, Drexel: 2, Vermont: 2, 'High Point': 2, 'William & Mary': 2, 'Northern Iowa': 1, Siena: 1, Winthrop: 1, Monmouth: 1, 'Stony Brook': 1 },
  PAT: { Stonehill: 2, 'Le Moyne': 2, Mercyhurst: 1 },
};
/** Schools below the top football level that could make the jump into a football league, with the odds. */
export const CLIMB: Record<string, Record<string, number>> = {
  MW: { 'South Dakota State': 4, Montana: 3, 'Montana State': 3, Idaho: 1, 'Weber State': 1 }, CUSA: { 'Tarleton State': 4, 'Stephen F. Austin': 3, 'Abilene Christian': 3, 'Eastern Kentucky': 2, 'Austin Peay': 2, Chattanooga: 1.5, McNeese: 1.5, 'East Tennessee State': 1 },
  SBC: { Chattanooga: 2, McNeese: 2, 'Eastern Kentucky': 2, 'East Tennessee State': 1 }, MAC: { 'Youngstown State': 3, 'Stony Brook': 2, 'Robert Morris': 0.5 },
};
/**
 * Television deals: the spring the current one runs out, then how long each new one lasts. The first year is the reported one for the
 * SEC, Big Ten, Big 12, ACC, Big East, Pac-12 and Mountain West. Everything else, renewals included, is an estimate you can edit.
 */
export const TV: Record<string, [number, number]> = { SEC: [2034, 10], B1G: [2030, 7], B12: [2031, 6], ACC: [2036, 10], BE: [2031, 6], P12: [2031, 5], MW: [2032, 6], AMER: [2032, 6], A10: [2029, 7], MVC: [2029, 6], WCC: [2027, 5], CUSA: [2027, 5], MAC: [2027, 6], SBC: [2031, 7], CAA: [2029, 6], BW: [2030, 6], SOC: [2030, 5], SUM: [2029, 5], HOR: [2030, 7], BSKY: [2031, 7], METRO: [2030, 6], UAC: [2030, 5], BSO: [2030, 8], ASUN: [2031, 5], PAT: [2030, 7], AE: [2029, 5], SLC: [2031, 8], OVC: [2030, 5], NEC: [2030, 6], IVY: [2030, 10], SWAC: [2030, 6], MEAC: [2030, 6] };
/** After this spring a school can only change leagues when its own league's television deal runs out. */
export const TV_ERA = 2034;
export const dealUp = (c: string, y: number) => { const [first, len] = TV[c]; return y >= first && (y - first) % len === 0; };
/** The next spring, this one included, that a league's deal runs out. */
export const nextDeal = (c: string, y: number) => { const [first, len] = TV[c]; return y <= first ? first : first + Math.ceil((y - first) / len) * len; };

/** First season in the current league for schools that moved in real life not long ago. They are not leaving again soon. */
export const JOINED: Record<string, number> = { BYU: 2024, Cincinnati: 2024, Houston: 2024, UCF: 2024, Texas: 2025, Oklahoma: 2025, USC: 2025, UCLA: 2025, Oregon: 2025, Washington: 2025, SMU: 2025, California: 2025, Stanford: 2025, Arizona: 2025, 'Arizona State': 2025, Colorado: 2025, Utah: 2025, Massachusetts: 2026, Delaware: 2026, 'Missouri State': 2026, 'Grand Canyon': 2026, Gonzaga: 2027, 'San Diego State': 2027, 'Boise State': 2027, 'Colorado State': 2027, 'Utah State': 2027, 'Fresno State': 2027, 'Texas State': 2027, UTEP: 2027, 'UC Davis': 2027, "Hawai'i": 2027, 'Louisiana Tech': 2027, 'Northern Illinois': 2027, Denver: 2027, 'Utah Valley': 2027, 'California Baptist': 2027, 'Seattle U': 2026, 'Tennessee Tech': 2027 };
/** The two leagues of historically Black colleges. */
export const HBCU = new Set(['SWAC', 'MEAC']);

const AT: Record<string, [number, number]> = { AL: [33, -86.8], AR: [35, -92.4], AZ: [33.4, -111.9], CA: [35.5, -119.5], CO: [39.9, -105], CT: [41.6, -72.7], DC: [38.9, -77], DE: [39.6, -75.7], FL: [28.6, -81.6], GA: [33.3, -84], HI: [21.3, -157.8], IA: [42, -92.8], ID: [44.5, -115], IL: [41, -88.6], IN: [40, -86.3], KS: [38.6, -96.3], KY: [37.8, -85], LA: [30.8, -91.6], MA: [42.3, -71.4], MD: [39.2, -76.6], ME: [44.9, -68.7], MI: [42.6, -84], MN: [45, -93.4], MO: [38.4, -92.2], MS: [33, -89.5], MT: [46.3, -112.5], NC: [35.7, -79.3], ND: [47.4, -97.1], NE: [41.1, -96.4], NH: [43.1, -71], NJ: [40.4, -74.4], NM: [34, -106.7], NV: [37.8, -117.5], NY: [41.8, -74.7], OH: [40.3, -82.6], OK: [35.8, -97], OR: [44.9, -123], PA: [40.4, -76.6], RI: [41.7, -71.5], SC: [34, -81], SD: [43.6, -97], TN: [35.8, -86], TX: [31.4, -97.2], UT: [40.3, -111.8], VA: [37.6, -77.9], VT: [44.5, -73.2], WA: [47.2, -119.8], WI: [43.3, -88.6], WV: [39, -80.8], WY: [41.3, -105.6] };
/** Straight-line miles between two states' college towns, roughly. */
export function miles(a: string, b: string): number { if (a === b) return a === 'CA' || a === 'TX' ? 150 : 80; const p = AT[a], q = AT[b]; if (!p || !q) return 3000; const r = Math.PI / 180; const h = Math.sin(((q[0] - p[0]) * r) / 2) ** 2 + Math.cos(p[0] * r) * Math.cos(q[0] * r) * Math.sin(((q[1] - p[1]) * r) / 2) ** 2; return 7918 * Math.asin(Math.sqrt(h)); }

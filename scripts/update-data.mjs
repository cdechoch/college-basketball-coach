#!/usr/bin/env node
/**
 * Pulls the current season (teams, rosters, stats, schedule, results) and writes
 * src/data/teams365.json, src/data/rosters.json and src/data/season.json.
 *
 * Source: sportsdataverse / hoopR-mbb-data (ESPN men's college basketball), CC BY 4.0.
 *
 *   npm run data:update                      current season
 *   npm run data:update -- --season 2028     the 2027-28 season, once the feed has it
 *   npm run data:update -- --local ./raw     read parquet files you already downloaded
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'src', 'data');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const now = new Date();
const SEASON = Number(arg('season', now.getUTCMonth() >= 9 ? now.getUTCFullYear() + 1 : now.getUTCFullYear()));
const LOCAL = arg('local', '');
const BASE = 'https://raw.githubusercontent.com/sportsdataverse/hoopR-mbb-data/main/mbb';
const RM = JSON.parse(readFileSync(join(dataDir, 'rating-model.json'), 'utf8'));
const POS = RM.positions;

async function load(folder, name) {
  const local = LOCAL && join(LOCAL, `${name}.parquet`);
  let buf;
  if (local && existsSync(local)) buf = readFileSync(local);
  else {
    const res = await fetch(`${BASE}/${folder}/parquet/${name}.parquet`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
  }
  const file = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return parquetReadObjects({ file, compressors });
}
/** Heights arrive as 77 or as 6' 5\"; weights as 195 or 195 lbs. */
const inches = (v) => { const m = String(v ?? '').match(/(\d+)'\s*(\d+)?/); return m ? Number(m[1]) * 12 + Number(m[2] ?? 0) : num(v); };
const pounds = (v) => num(String(v ?? '').replace(/[^\d.]/g, ''));
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; };
const dateOf = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/** Conference id, short name, tier floor. Names follow the 2026-27 alignment. */
const CONF = {
  'Atlantic Coast Conference': ['ACC', 'ACC', 3], 'Big Ten Conference': ['B1G', 'Big Ten', 3], 'Big 12 Conference': ['B12', 'Big 12', 3],
  'Southeastern Conference': ['SEC', 'SEC', 3], 'Big East Conference': ['BE', 'Big East', 3],
  'Pac-12 Conference': ['P12', 'Pac-12', 2], 'Mountain West Conference': ['MW', 'Mountain West', 2], 'Atlantic 10 Conference': ['A10', 'Atlantic 10', 2],
  'American Conference': ['AMER', 'American', 2], 'West Coast Conference': ['WCC', 'West Coast', 2], 'Missouri Valley Conference': ['MVC', 'Missouri Valley', 2],
  'Sun Belt Conference': ['SBC', 'Sun Belt', 1], 'Mid-American Conference': ['MAC', 'Mid-American', 1], 'Conference USA': ['CUSA', 'Conference USA', 1],
  'Coastal Athletic Association': ['CAA', 'Coastal Athletic', 1], 'Big West Conference': ['BW', 'Big West', 1], 'Ivy League': ['IVY', 'Ivy League', 1],
  'Horizon League': ['HOR', 'Horizon', 1], 'Southern Conference': ['SOC', 'Southern', 1], 'The Summit League': ['SUM', 'Summit League', 1],
  'Big Sky Conference': ['BSKY', 'Big Sky', 1], 'Patriot League': ['PAT', 'Patriot League', 1], 'ASUN Conference': ['ASUN', 'ASUN', 1],
  'United Athletic Conference': ['UAC', 'United Athletic', 1], 'Metro Atlantic Athletic Conference': ['METRO', 'Metro', 1], 'Metro Conference': ['METRO', 'Metro', 1],
  'America East Conference': ['AE', 'America East', 1], 'Big South Conference': ['BSO', 'Big South', 1], 'Ohio Valley Conference': ['OVC', 'Ohio Valley', 1],
  'Southland Conference': ['SLC', 'Southland', 1], 'Northeast Conference': ['NEC', 'Northeast', 1],
  'Mid-Eastern Athletic Conference': ['MEAC', 'Mid-Eastern Athletic', 1], 'Southwestern Athletic Conference': ['SWAC', 'Southwestern Athletic', 1],
};
/** Long-run brand strength that a decade of margins does not capture. */
const BRAND = { 'North Carolina': 13, Kentucky: 11, Kansas: 9, UConn: 11, UCLA: 8, Illinois: 6, Florida: 7, 'Michigan State': 3, Michigan: 4, Duke: 4, Houston: 2, Arizona: 3, Indiana: 4, Louisville: 5, Syracuse: 4, Villanova: 1, Gonzaga: -1 };
const LEGACY_NAMED = ['Jackson State', 'Texas State', 'North Florida', 'UC Riverside', 'Sacramento State', 'UT Martin', 'Eastern Illinois'];
const ELIGIBLE_FROM = { 'West Georgia': 2028, Mercyhurst: 2029, 'New Haven': 2029, 'West Florida': 2030 };

/** Ridge regression on capped scoring margin with a home-court term. */
function margins(sched, ix) {
  const n = ix.size; const A = Array.from({ length: n + 1 }, () => new Float64Array(n + 2));
  for (let i = 0; i < n; i++) A[i][i] = 1.5; A[n][n] = 1e-6;
  for (const g of sched) {
    const i = ix.get(num(g.home_id)), j = ix.get(num(g.away_id));
    if (i == null || j == null || !g.status_type_completed) continue;
    let m = num(g.home_score) - num(g.away_score); if (!m) continue;
    if (Math.abs(m) > 12) m = Math.sign(m) * (12 + (Math.abs(m) - 12) * 0.6);
    const H = g.neutral_site ? 0 : 1;
    A[i][i]++; A[j][j]++; A[i][j]--; A[j][i]--; A[i][n] += H; A[n][i] += H; A[j][n] -= H; A[n][j] -= H; A[n][n] += H;
    A[i][n + 1] += m; A[j][n + 1] -= m; A[n][n + 1] += m * H;
  }
  for (let c = 0; c <= n; c++) {
    let p = c; for (let r = c + 1; r <= n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = c + 1; r <= n; r++) { const f = A[r][c] / A[c][c]; if (f) for (let k = c; k <= n + 1; k++) A[r][k] -= f * A[c][k]; }
  }
  const x = new Float64Array(n + 1);
  for (let r = n; r >= 0; r--) { let s = A[r][n + 1]; for (let k = r + 1; k <= n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return x;
}

function boxTotals(rows, teamOf) {
  const m = new Map(); const F = ['points', 'field_goals_made', 'field_goals_attempted', 'three_point_field_goals_made', 'three_point_field_goals_attempted', 'free_throws_made', 'free_throws_attempted', 'offensive_rebounds', 'defensive_rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'fouls'];
  for (const r of rows) {
    const min = num(r.minutes); if (r.did_not_play || !min) continue;
    const id = num(r.athlete_id); let t = m.get(id); if (!t) m.set(id, t = new Array(17).fill(0)); teamOf?.set(id, num(r.team_id));
    t[0]++; if (r.starter) t[1]++; t[2] += min; F.forEach((f, i) => { t[3 + i] += num(r[f]); });
  }
  return m;
}

/** Season totals for every team and its opponents, from games where both sides have a box score. */
function teamTotals(rows, sched, ix) {
  const F = ['points', 'field_goals_made', 'field_goals_attempted', 'three_point_field_goals_made', 'three_point_field_goals_attempted', 'free_throws_made', 'free_throws_attempted', 'offensive_rebounds', 'defensive_rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'fouls'];
  const games = new Map(); for (const r of rows) { const id = num(r.game_id); if (!games.has(id)) games.set(id, new Map()); const g = games.get(id), t = num(r.team_id); if (!g.has(t)) g.set(t, [1, ...F.map(() => 0)]); F.forEach((f, i) => { g.get(t)[i + 1] += num(r[f]); }); }
  const out = Array.from({ length: ix.size }, () => null);
  for (const g of sched) {
    if (!g.status_type_completed || num(g.season_type) === 3) continue; const b = games.get(num(g.game_id)); const h = b?.get(num(g.home_id)), a = b?.get(num(g.away_id)); if (!h || !a || !h[3] || !a[3]) continue;
    h[1] = num(g.home_score); a[1] = num(g.away_score);
    for (const [id, own, opp] of [[g.home_id, h, a], [g.away_id, a, h]]) { const i = ix.get(num(id)); if (i == null) continue; const t = (out[i] ??= new Array(30).fill(0)); own.forEach((v, k) => { t[k] += v; }); opp.forEach((v, k) => { t[15 + k] += v; }); }
  }
  return out;
}

console.log(`Season ${SEASON - 1}-${String(SEASON).slice(2)}: loading feed`);
const cross = await load('crosswalk', `mbb_team_crosswalk_${SEASON}`);
const rosterRows = await load('rosters', `rosters_${SEASON}`);
const sched = await load('schedules', `mbb_schedule_${SEASON}`);
const boxRows = await load('player_box', `player_box_${SEASON}`); const box = boxTotals(boxRows);
const lastTeam = new Map(); const boxPrev = boxTotals(await load('player_box', `player_box_${SEASON - 1}`), lastTeam);

// Saved careers point at teams by position, so a school keeps its slot for good. New programs take the slot of whoever left.
const old = existsSync(join(dataDir, 'teams365.json')) ? JSON.parse(readFileSync(join(dataDir, 'teams365.json'), 'utf8')).teams : [];
cross.sort((a, b) => a.espn_conference.localeCompare(b.espn_conference) || a.espn_short_name.localeCompare(b.espn_short_name));
if (old.length === cross.length) {
  const slot = new Map(old.map((t) => [t.espn, t.id])); const open = new Set(old.map((t) => t.id)); for (const t of cross) if (slot.has(num(t.espn_team_id))) open.delete(slot.get(num(t.espn_team_id)));
  const free = [...open].sort((a, b) => a - b); const at = (t) => { const id = num(t.espn_team_id); if (!slot.has(id)) slot.set(id, free.shift()); return slot.get(id); }; cross.forEach(at); cross.sort((a, b) => at(a) - at(b));
}
const ix = new Map(cross.map((t, i) => [num(t.espn_team_id), i]));
const strange = [...new Set(cross.map((t) => t.espn_conference))].filter((c) => !CONF[c]);
if (strange.length) throw new Error(`Unknown conference in the feed: ${strange.join(', ')}. Add it to CONF in this script.`);
if (ix.size !== 365) console.warn(`The feed lists ${ix.size} teams this season`);

const YEARS = []; for (let y = SEASON - 12; y <= SEASON; y++) YEARS.push(y);
const long = new Float64Array(ix.size); const wsum = new Float64Array(ix.size); let cur;
for (const y of YEARS) {
  let s; try { s = y === SEASON ? sched : await load('schedules', `mbb_schedule_${y}`); } catch { continue; }
  const r = margins(s, ix); const w = 0.4 + 0.08 * (y - YEARS[0]); const gp = new Int16Array(ix.size);
  for (const g of s) for (const k of [g.home_id, g.away_id]) { const i = ix.get(num(k)); if (i != null && g.status_type_completed) gp[i]++; }
  for (let i = 0; i < long.length; i++) if (gp[i] >= 10) { long[i] += r[i] * w; wsum[i] += w; }
  if (y === SEASON) cur = r; if (y === SEASON - 1) var prev = r;
}
const completed = sched.filter((g) => g.status_type_completed);
const gamesIn = completed.length / 365;
const curW = clamp(gamesIn / 6, 0, 0.85);

const venue = new Map();
for (const g of sched) {
  if (g.neutral_site || !g.venue_address_state) continue; const i = ix.get(num(g.home_id)); if (i == null) continue;
  const k = `${g.venue_address_city}|${g.venue_address_state}|${g.venue_full_name}`; const v = venue.get(i) ?? new Map(); v.set(k, (v.get(k) ?? 0) + 1); venue.set(i, v);
}
const alt = new Map(); for (const g of sched) { for (const s of ['home', 'away']) { const i = ix.get(num(g[`${s}_id`])); if (i != null && g[`${s}_color`]) alt.set(i, [g[`${s}_color`], g[`${s}_alternate_color`]]); } }

const fix = { Hawaii: "Hawai'i" };
const teams = cross.map((t, i) => {
  const [conf] = CONF[t.espn_conference] ?? ['IND']; const name = fix[t.espn_short_name] ?? t.espn_short_name;
  const loc = [...(venue.get(i) ?? new Map([['||', 1]]))].sort((a, b) => b[1] - a[1])[0][0].split('|');
  const p = (long[i] - 7 * 3) / (wsum[i] + 3) + (wsum[i] > 6 ? 21 / (wsum[i] + 3) : 0);
  //  ^ programs new to Division I start near the bottom until they build a record
  const c = alt.get(i) ?? ['444444', 'ffffff'];
  const school = t.espn_location || name;
  const bonus = BRAND[school] ?? BRAND[name] ?? 0;
  return { id: i, espn: num(t.espn_team_id), abbr: t.espn_abbreviation, name: school, short: name, mascot: t.espn_mascot, conf, city: loc[0], state: loc[1], arena: loc[2], color: `#${c[0]}`, alt: `#${c[1] || 'ffffff'}`, prestige: Math.round(clamp(50 + p * 2.6 + bonus, 12, 97)), rating: +(cur[i] * curW + prev[i] * (1 - curW)).toFixed(1), ...(ELIGIBLE_FROM[school] ? { eligibleFrom: ELIGIBLE_FROM[school] } : {}) };
});
const named = teams.filter((t) => LEGACY_NAMED.includes(t.name) || LEGACY_NAMED.includes(t.short));
const confTier = Object.fromEntries(Object.values(CONF).map(([id, , tier]) => [id, tier]));
const rest = teams.filter((t) => !named.includes(t) && confTier[t.conf] === 1).sort((a, b) => a.prestige - b.prestige);
const perConf = {}; const pick = [...named];
for (const t of rest) { if (pick.length >= 40) break; if ((perConf[t.conf] ?? 0) >= 3) continue; perConf[t.conf] = (perConf[t.conf] ?? 0) + 1; pick.push(t); }
for (const t of pick) t.legacy = 1;

// ------------------------------------------------------------------ players
const PM = {
  p3: [0.34, 0.35, 0.345, 0.33, 0.3], r3: [5.5, 6.5, 5, 3, 1], ft: [0.74, 0.745, 0.71, 0.68, 0.62], p2: [0.49, 0.5, 0.52, 0.545, 0.585], r2: [7, 7, 7.5, 8.5, 9],
  ast: [5.2, 3, 2.4, 1.9, 1.4], tov: [2.7, 2.1, 1.9, 1.9, 2], blk: [0.2, 0.35, 0.6, 1.1, 2.2], stl: [1.6, 1.4, 1.3, 1, 0.9], orb: [0.7, 0.9, 1.5, 2.6, 3.4], drb: [3.2, 3.6, 4.6, 5.8, 6.4], pf: [2.9, 2.9, 3.2, 3.8, 4.6],
};
const gameScore = (t) => t[3] + 0.4 * t[4] - 0.7 * t[5] - 0.4 * (t[9] - t[8]) + 0.7 * t[10] + 0.3 * t[11] + t[13] + 0.7 * t[12] + 0.7 * t[14] - 0.4 * t[16] - t[15];
const byTeam = new Map(); for (const r of rosterRows) { const i = ix.get(num(r.team_id)); if (i == null) continue; if (!byTeam.has(i)) byTeam.set(i, []); byTeam.get(i).push(r); }

function posOf(r, t) {
  const h = inches(r.height) || 77; const a = r.position_abbreviation; const ast40 = t[2] > 60 ? (t[12] / t[2]) * 40 : 3;
  if (['PG', 'SG', 'SF', 'PF'].includes(a)) return POS.indexOf(a);
  if (a === 'C') return 4; if (a === 'F') return h >= 82 ? 4 : h >= 79.5 ? 3 : 2;
  if (h >= 78) return 2; if (h <= 73) return 0; return ast40 >= 4 ? 0 : 1;
}
function rate(pos, tot, r, yr) {
  const base = RM.base[POS[pos]]; const min = tot[2]; const s = min / (min + 120); const k = min ? 40 / min : 0; const h = (i) => (hash(`${r.athlete_id}:${i}`) - 0.5) * 2;
  const per = (i, mean) => (tot[i] * k - mean) * s; const c = (v, m) => clamp(v, -m, m);
  const three = c((((tot[6] + 45 * PM.p3[pos]) / (tot[7] + 45)) - PM.p3[pos]) * 220 + per(7, PM.r3[pos]) * 1.6, 24);
  const two = c(((((tot[4] - tot[6]) + 40 * PM.p2[pos]) / ((tot[5] - tot[7]) + 40)) - PM.p2[pos]) * 90 + ((tot[5] - tot[7]) * k - PM.r2[pos]) * s * 0.8, 16);
  const ft = (tot[8] + 15 * PM.ft[pos]) / (tot[9] + 15); const ftd = (ft - PM.ft[pos]) * 100;
  const ast = per(12, PM.ast[pos]), tov = per(15, PM.tov[pos]), blk = per(14, PM.blk[pos]), stl = per(13, PM.stl[pos]), orb = per(10, PM.orb[pos]), drb = per(11, PM.drb[pos]);
  const dh = (inches(r.height) || RM.height[POS[pos]]) - RM.height[POS[pos]], dw = (pounds(r.weight) || RM.weight[POS[pos]]) - RM.weight[POS[pos]]; const mpg = tot[0] ? min / tot[0] : 8;
  const d = [two + h(0) * 3, dh * 1.4 + two * 0.3 + h(1) * 6, two * 0.3 + ftd * 0.3 + three * 0.3 + h(2) * 4, three + h(3) * 2, 0, c(ast * 2 - tov * 2.5, 14) + h(5) * 3, c(ast * 3.2 - tov, 18) + h(6) * 2, two * 0.6 + per(9, 4.5) * 0.9 + h(7) * 4, c(blk * 3 + drb * 0.8 + dw * 0.06, 12) + h(8) * 4, c(stl * 5, 10) + h(9) * 5, c(blk * 9, 26) + h(10) * 3, c(stl * 11, 20) + h(11) * 3, c(orb * 6, 20) + h(12) * 3, c(drb * 3.5, 16) + h(13) * 3, -dh * 1.4 + h(14) * 5, dw * 0.22 + dh * 0.5 + h(15) * 3, c((mpg - 22) * 0.7, 12) + h(16) * 4, (yr - 2.5) * 2 + ast + h(17) * 4, c(-per(16, PM.pf[pos]) * 5, 16) + h(18) * 3];
  const v = base.map((b, i) => b + d[i]); v[4] = ft * 100; return v;
}
const ovrOf = (v, pos) => RM.weights[POS[pos]].reduce((s, w, i) => s + w * v[i], 0);
function fit(v, pos, target) {
  let out = v.slice();
  for (let k = 0; k < 6; k++) { const gap = target - ovrOf(out, pos); if (Math.abs(gap) < 0.1) break; out = out.map((x, i) => (i === 4 ? x : clamp(x + gap * (i >= 16 ? 0.5 : 1.03), 25, 99))); }
  return out.map((x) => Math.round(clamp(x, 25, 99)));
}

const rosters = teams.map((team) => {
  const rows = (byTeam.get(team.id) ?? []).map((r) => {
    const a = box.get(num(r.athlete_id)) ?? new Array(17).fill(0), b = boxPrev.get(num(r.athlete_id)); const mix = a.map((v, i) => v + (b ? b[i] * 0.4 : 0));
    return { r, a, mix, sort: a[2] * 3 + (b ? b[2] * 0.3 : 0) + num(r.experience_years) };
  }).sort((x, y) => y.sort - x.sort).slice(0, 13);
  const mean = 67.5 + team.rating * 0.52;
  let tm = 0, tg = 0; for (const x of rows) { tm += x.mix[2]; tg += gameScore(x.mix); } const team40 = tm ? (tg / tm) * 40 : 9;
  const perf = rows.map((x) => { const m = x.mix[2], gp = x.mix[0] || 1; const g = (gameScore(x.mix) + (team40 * 100) / 40) / (m + 100) * 40; const z = (g - team40) * 1.02; return z + Math.max(0, z - 3.5) * 0.55 + (Math.min(34, m / gp) - 20) * 0.26 - (m < 60 ? 3 + hash(x.r.athlete_id) * 3 : 0); });
  const w = rows.map((x) => x.mix[2] || 1), W = w.reduce((s, v) => s + v, 0); const adj = perf.reduce((s, v, i) => s + v * w[i], 0) / W;
  return rows.map((x, i) => {
    const yr = clamp(num(x.r.experience_years) || 1, 1, 4); const pos = posOf(x.r, x.mix); const target = clamp(mean + perf[i] - adj, 42, 95);
    const v = fit(rate(pos, x.mix, x.r, yr), pos, target); const o = ovrOf(v, pos);
    const lift = hash(`p${x.r.athlete_id}`) * 2.6 + (3 - yr) * 0.35 + (o - mean) * 0.06; const pot = lift > 2.7 ? 4 : lift > 1.75 ? 3 : lift > 0.8 ? 2 : lift > 0.1 ? 1 : 0;
    const home = [x.r.birth_place_city, x.r.birth_place_state || (x.r.birth_place_country && x.r.birth_place_country !== 'USA' ? x.r.birth_place_country : '')].filter(Boolean).join(', ');
    return [x.r.display_name, POS[pos], num(x.r.jersey), inches(x.r.height) || RM.height[POS[pos]], pounds(x.r.weight) || RM.weight[POS[pos]], yr, home, v.join(''), pot, x.a[0] ? x.a.map((n) => Math.round(n)) : 0, ...(lastTeam.has(num(x.r.athlete_id)) && lastTeam.get(num(x.r.athlete_id)) !== team.espn ? [1] : [])];
  });
});

// ------------------------------------------------------------------- season
const d0 = Date.UTC(SEASON - 1, 10, 1); const dayOf = (g) => Math.round((Date.parse(`${dateOf(g.game_date)}T00:00:00Z`) - d0) / 864e5);
const others = []; const games = []; let asOf = 0;
for (const g of [...sched].sort((a, b) => dateOf(a.game_date).localeCompare(dateOf(b.game_date)) || num(a.game_id) - num(b.game_id))) {
  if (num(g.season_type) === 3 || /CANCELED|POSTPONED/.test(g.status_type_name)) continue;
  if (/tournament/i.test(g.notes_headline ?? '') && dateOf(g.game_date) > `${SEASON}-03-01`) continue;
  let h = ix.get(num(g.home_id)), a = ix.get(num(g.away_id)); if (h == null && a == null) continue; const done = !!g.status_type_completed;
  if ((h == null || a == null) && !done) continue;
  const other = (n) => { let k = others.indexOf(n); if (k < 0) k = others.push(n) - 1; return 1000 + k; };
  h ??= other(g.home_short_display_name || g.home_location || 'Non-Division I'); a ??= other(g.away_short_display_name || g.away_location || 'Non-Division I');
  const day = dayOf(g); const conf = h < 1000 && a < 1000 && teams[h].conf === teams[a].conf && g.conference_competition ? 1 : 0;
  const row = [day, h, a, (g.neutral_site ? 1 : 0) | (conf << 1)]; if (done) { row.push(num(g.home_score), num(g.away_score)); asOf = Math.max(asOf, day); } games.push(row);
}
if (rosters.flat().length < teams.length * 9) throw new Error('Rosters look incomplete, so nothing was written.');
const iso = (d) => new Date(d0 + d * 864e5).toISOString().slice(0, 10);
const conferences = [...new Map(Object.values(CONF).map(([id, name, tier]) => [id, { id, name, tier }])).values()];
const lines = (a) => `[\n${a.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
const credit = 'ESPN data via sportsdataverse/hoopR-mbb-data, CC BY 4.0. Ratings are derived by scripts/update-data.mjs.';
writeFileSync(join(dataDir, 'teams365.json'), `{"season":${SEASON},"asOf":"${iso(asOf)}","source":${JSON.stringify(credit)},"conferences":${lines(conferences)},"teams":${lines(teams)}}\n`);
writeFileSync(join(dataDir, 'rosters.json'), `{"season":${SEASON},"source":${JSON.stringify(credit)},"rosters":${lines(rosters)}}\n`);
writeFileSync(join(dataDir, 'season.json'), `{"season":${SEASON},"source":${JSON.stringify(credit)},"asOf":"${iso(asOf)}","others":${JSON.stringify(others)},"games":${lines(games)},"stats":${lines(teamTotals(boxRows, sched, ix))}}\n`);
console.log(`${teams.length} teams, ${rosters.flat().length} players, ${games.length} games (${games.filter((g) => g.length > 4).length} played), results through ${iso(asOf)}`);

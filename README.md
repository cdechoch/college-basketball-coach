# College Basketball Coach: Legacy Simulator

A Division I coaching career that runs entirely in the browser. 365 teams, 32 conferences, year-round recruiting, an NIL and portal economy, the 76-team tournament, and live 3D games. No server. Careers save to `localStorage` and export as JSON.

## Run it

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck, then write dist/
npm run preview    # serve the production build
npm test           # 21 tests, about 20 seconds
```

## Put it on GitHub Pages

**With the included workflow (recommended)**

1. Create an empty repository and push this folder to `main`.
2. In the repository, open Settings, then Pages, and set Source to **GitHub Actions**.
3. Push again or run "Deploy to GitHub Pages" from the Actions tab.

The workflow also runs every morning. It pulls the latest rosters, stats and results before building, so "start today" stays in step with the real season.

**Without Actions**

```bash
npm run deploy     # builds and pushes dist/ to the gh-pages branch
```

Then set Pages to deploy from the `gh-pages` branch. `vite.config.ts` uses `base: './'`, so the site works under any repository name.

## Project layout

```
.github/workflows/deploy.yml   build, refresh data, publish
scripts/update-data.mjs        season feed to JSON
src/
  App.tsx  main.tsx  index.css
  data/
    teams365.json              schools, conferences, colors, prestige, eligibility dates
    rosters.json               13 real players per team with ratings and stats
    season.json                2026-27 schedule and results to date
    recruits.json              empty by default, for named prospects
    rating-model.json          19 ratings, position weights, baselines
    loader.ts                  loads, validates and imports data
    generator.ts  names.ts     seeded rosters and recruiting classes
    types.ts
  sim/
    ShotMath.ts                shot probability and launch solver
    GameRules.ts               clocks, stamina, fouls, bonus, substitutions
    HeadlessGame.ts            possession engine
    SeasonEngine.ts            schedule builder and full-season runner
    TournamentEngine.ts        league tournaments, 76-team bracket, NIT
    FullBasketballSim.ts       live 5-on-5 with Rapier physics
    CourtBuilder.ts            floor, glass, 16-sphere rims, nets
    CourtGeometry.ts
    HumanoidMesh.ts            player rigs and poses
    CourtAudio.ts              Web Audio effects
    BroadcastView.ts           Three.js scene, crowd, cameras
    ratings.ts
  career/
    newGame.ts                 the three starting points
    advance.ts                 daily clock, postseason, phase changes
    league.ts                  records, NET, RPI, quadrants, poll
    recruiting.ts  nil.ts  offseason.ts  coach.ts  roster.ts  tactics.ts
    calendar.ts  mail.ts  save.ts  store.ts  types.ts
  components/                  one file per screen, plus shared pieces in ui.tsx
tests/
```

## How the two engines stay in step

`ShotMath.ts` and `GameRules.ts` hold the shot curve, stamina drain, foul odds, bonus rules and substitution planner. Both engines import them. The live game measures distance and contest from player positions. The headless game draws them from distributions fitted to the same ratings.

Measured on a two-core cloud machine:

| Per team, per game | Headless (5,471 games) | Live 3D (16 games) |
|---|---|---|
| Points | 74.8 | 76.2 |
| Possessions | 68.2 | 69.7 |
| Three-point percentage | 34.5 | 35.1 |
| Free throws attempted | 20.2 | 21.5 |

A full regular season (5,692 games in the test) takes under a second. League tournaments, the NCAA Tournament and the NIT bring a year to about 6,100 games.

In the live game, the formula decides make or miss at release. The solver then launches a real ball at the center of the rim or at the iron, and the scoreboard only counts a ball that physically drops through.

## Data

`npm run data:update` reads public parquet files from [sportsdataverse/hoopR-mbb-data](https://github.com/sportsdataverse/hoopR-mbb-data), which mirrors ESPN's men's college basketball data under CC BY 4.0. Keep the credit line if you publish the site.

- **Ratings** come from box scores: this season plus a lighter weight on last season, scaled to each team's margin-based strength.
- **Potential** is not a real-world number. It is assigned from class year, performance and a fixed seed.
- **Prestige** blends 13 seasons of margin-based strength with a small brand adjustment (`BRAND` in the script).
- **Coaches** other than you are fictional.
- `--season 2028` loads the next season once the feed has it. Schools keep the same internal id for good, so old saves still open.

### Rosters

Settings, then Import rosters. Either the shape of `rosters.json`, or a flat list:

```json
[
  { "team": "Kansas", "name": "Sam Example", "pos": "PG", "num": 3, "ht": "6-3", "wt": 190,
    "yr": "So", "home": "Topeka, KS", "rating": 78, "pot": "B" }
]
```

`team` matches school name, short name or abbreviation. Anything you leave out is filled in.

### Recruits

Recruiting classes are generated. Real high school prospects are mostly minors, so none are bundled. To add names yourself, edit `src/data/recruits.json` or use Settings, then Import recruits:

```json
[
  { "class": 2028, "name": "Alex Example", "pos": "SF", "stars": 4, "rank": 45,
    "home": "Baltimore, MD", "ht": 79, "wt": 205, "rating": 74, "pot": "A" }
]
```

`class` is the year he finishes high school. Named prospects replace generated ones near the same rank.

## Rules worth knowing

- **NIL.** Budgets, retention prices, poaching triggers, discounts and portal limits follow the tier tables in `src/career/nil.ts`. In-season recruit offers draw on a projection of next year's pool, because this year's points vanish at tipoff.
- **Support staff.** Bronze to Platinum cost 8 to 42 points for one year and take 2 to 8 points off every returning player's ask.
- **Schedule.** The regular season caps at 32 games, the NCAA limit since 2026-27.
- **Eligibility.** West Georgia can play in the NCAA Tournament from 2027-28, Mercyhurst and New Haven from 2028-29, West Florida from 2029-30. If one wins its league early, the bid passes to the next team.
- **Redshirts.** On by default. The NCAA adopted a five-year model without redshirts in June 2026; turn on "Five years to play five" for a new career to use it.
- **Saves.** Three slots, about 1 MB each.

## Before you make it public

This is an unofficial fan project. School names are used to identify teams, and no logos are included. The bundled rosters name real college athletes. If you plan to share the site widely or earn money from it, check the name, image and likeness side first, or ship with "Real 2026-27 rosters" off.

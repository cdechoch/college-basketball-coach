# College Basketball Coach: Legacy Simulator

A Division I coaching career that runs entirely in the browser. 365 teams, 32 conferences, the real head coach at every school, year-round recruiting, injuries and a medical staff, an NIL and portal economy, conference realignment, the 76-team tournament with the NIT and the Crown, and live 3D games with a voiced broadcast. No server needed. Careers save to `localStorage` and export as JSON.

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck, then write dist/
npm run preview    # serve the production build
npm test           # 93 tests, about two and a half minutes
```

## Put it on GitHub Pages

**With the included workflow (recommended)**

1. Create an empty repository and push this folder to `main`.
2. In the repository, open Settings, then Pages, and set Source to **GitHub Actions**.
3. Push again or run "Deploy to GitHub Pages" from the Actions tab.

The workflow also runs every morning. It pulls the latest rosters, stats and results before building, so "start today" stays in step with the real season.

**Broadcast audio**

The recordings are not in the repository. The "Build broadcast audio" workflow makes them and stores one file on a release named `audio-pack`; the deploy workflow unpacks it. It runs when anything in `audio/` or the rosters changes, and you can start it from the Actions tab. The first run takes a while because it records about 7,000 clips. Later runs only record what changed. Until it finishes, games run with captions and no announcers.

**Without Actions**

```bash
npm run deploy     # builds and pushes dist/ to the gh-pages branch
```

Then set Pages to deploy from the `gh-pages` branch. `vite.config.ts` uses `base: './'`, so the site works under any repository name.

## Project layout

```
.github/workflows/deploy.yml        build, refresh data, publish
.github/workflows/build-audio.yml   record voices, render music, store the pack
audio/                         line sheets, pronunciation rules, voice, music and crowd builders
server/                        optional Python booth that writes and speaks lines live
schema/                        the event format shared by the page and the server
scripts/update-data.mjs        season feed to JSON
src/
  App.tsx  main.tsx  index.css
  data/
    teams365.json              schools, conferences, colors, prestige, eligibility dates
    arenas.json                arena names, pages, photos and facts that need a correction
    rosters.json               13 real players per team with ratings and stats
    season.json                2026-27 schedule, results and team totals to date
    recruits.json              ESPN's ranked prospects for 2027 to 2029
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
    Moves.ts                   every finish, jumper and dribble move, and when each is used
    Crowd.ts                   fans and benches
    assets/                    body, motion and crowd files, built by tools/
    rig/
      Animator.ts              blending, planted feet, hands, reactions
      Motion.ts                captured clips
      Figure.ts BodyModel.ts   skeleton, mesh and build
      Skin.ts Ink.ts Hair.ts Kit.ts  skin, tattoos, hair and uniforms, painted in code
      Style.ts Preview.ts      one look per player, and the model on his page
    CourtAudio.ts              Web Audio effects
    BroadcastView.ts           Three.js scene, crowd, cameras
    ratings.ts
  broadcast/
    booths.ts lines.ts         two crews and everything they can say
    commentary.ts schema.ts    line picker and event format
    BroadcastDirector.ts       turns plays into calls, graphics, music and replays
    BroadcastAudioManager.ts   voice queue and ducking
    CrowdIntensityController.ts ArenaEffectsController.ts MusicDirector.ts
    voices.ts                  live server link and in-browser voice
    studio.ts                  halftime, postgame, Selection Sunday, call-in show
  career/
    injuries.ts transfers.ts realign.ts leagues.ts media.ts arenas.ts lines.ts playerSearch.ts
    newGame.ts                 the three starting points
    advance.ts                 daily clock, postseason, phase changes
    league.ts                  records, NET, RPI, quadrants, poll
    teamStats.ts               season totals for and against, national ranks
    recruiting.ts  nil.ts  offseason.ts  coach.ts  roster.ts  tactics.ts
    coaches.ts                 every bench in the country, records, hiring, former players
    names.ts  prospects.ts     the name book that never repeats, and the real recruiting classes
    stories.ts  storyLines.ts  running storylines and the weekly radio show, and their text
    advanced.ts                box plus-minus, shooting splits, season totals
    look.ts  custom.ts         what a player looks like, and looks you set by hand
    calendar.ts  mail.ts  save.ts  store.ts  types.ts
  components/                  one file per screen, plus shared pieces in ui.tsx
tests/
tools/                         turns open body and motion files into src/sim/assets
```

## How the two engines stay in step

`ShotMath.ts` and `GameRules.ts` hold the shot curve, stamina drain, foul odds, bonus rules and substitution planner. Both engines import them. The live game measures distance and contest from player positions. The headless game draws them from distributions fitted to the same ratings.

Measured on a two-core cloud machine:

| Per team, per game | Headless (5,471 games) | Live 3D (24 games) |
|---|---|---|
| Points | 74.8 | 74.0 |
| Possessions | 68.2 | 69.4 |
| Three-point percentage | 34.5 | 32.5 |
| Free throws attempted | 20.2 | 21.7 |

A full regular season (5,692 games in the test) takes under a second. League tournaments, the NCAA Tournament, the NIT and the Crown bring a year to about 6,100 games.

In the live game, the formula decides make or miss when the shooter gathers the ball. The finish is picked after that, so a windmill and a layup count the same. The solver then launches a real ball at the center of the rim or at the iron, and the scoreboard only counts a ball that physically drops through.

## Players and motion

Everyone on the floor is one body bent to fit: height, weight, arm length, build and face come from the roster and the player's name. Skin, hair, beards, tattoos, sleeves, socks, shoes and uniforms are painted in code, so nothing is downloaded and no real person's tattoos or likeness are copied.

- **Motion.** 38 captured clips for walking, running, sliding, dribbling, shooting, laying it up, jumping, stumbling, falling and celebrating. They are mixed by speed and direction. When one motion gives way to another, the old pose fades out over a few frames instead of cutting.
- **Feet** stay where they land, and the leg bends to fit.
- **Hands** reach for the real ball, the rim, or the man in front. No joint may turn faster than a person can turn it.
- **Moves.** Crossovers, between the legs, behind the back, hesitations and spins come from the ball-handling rating. A beaten defender freezes, stumbles or, now and then, falls. Dunks need the rating and the reach.
- **Contact.** Each body has its player's weight. Bumps push both men and show in how they lean.
- **Dunks have no captured clip.** The legs are captured jumps and the arms are solved to the rim.

Real players start with an invented look. Open a player, then Open his 3D look, to set skin, hair, beard, headband, sleeves, tattoos and shooting hand. Those choices stay in that browser.

To rebuild the files in `src/sim/assets`, get the MakeHuman repository and the CMU clips named in `tools/clips.py`, then:

```bash
pip install numpy scipy && npm install --no-save meshoptimizer
MH_DATA=path/to/makehuman/makehuman/data python tools/make_body.py
BVH_DIR=path/to/bvh python tools/make_motion.py
MH_DATA=path/to/makehuman/makehuman/data python tools/make_fan.py
```

## Broadcast

Two invented networks share the schedule. Midweek Hoops has a measured crew and a sideline reporter. Weekend Tip has the loud one, plus every tournament game. Rename both in Settings.

Lines come from three places, best one first:

1. **Your server**, if it is running (below).
2. **A voice model in the browser.** Settings, then Sound and announcers. About 92 MB, downloaded once. Analysis is then written and spoken fresh.
3. **Recorded clips.** A play call is a surname, a call and a tail joined together, and the game remembers which full calls have aired. Recorded analysis is a fixed set of lines, played in rotation.

News stories, posts and written analysis are checked against every line already used in that career, so none comes up twice.

To fix a name, add it to `audio/overrides.json` as `"Nwakamma": "Wah-kah-mah"` and push. Names are spelled by rule and have not been checked by hand.

To build audio on your own machine you need Python 3.10 or newer and ffmpeg:

```bash
pip install -r audio/requirements.txt && pip install --no-deps tinysoundfont
python audio/build_voice.py record      # add --only lines for a quick start
python audio/build_voice.py pack
python audio/build_music.py all && python audio/build_crowd.py && python audio/pronounce.py
```

### Live server

```bash
pip install -r server/requirements.txt
python server/app.py
```

Then open Settings in the game and connect to `ws://localhost:8000/ws/commentary`. Chrome and Edge may ask to let the site reach your local network. Safari blocks a local server from an https page, so use Chrome, Edge or Firefox, or run the game with `npm run dev`.

| Variable | What it does |
|---|---|
| `GEMINI_API_KEY` | Writes lines with Gemini. Stays on your computer. |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite` |
| `OLLAMA_MODEL` | Writes lines with a model you have in Ollama |
| `ALLOW_ORIGINS` | Sites that may connect. Default `https://cdechoch.github.io` |
| `HOST`, `PORT` | Default `127.0.0.1` and `8000` |

With no model set, it speaks lines the game writes. Endpoints: `WS /ws/commentary`, `POST /api/recap`, `POST /api/selection-sunday`, `POST /api/dynasty-radio`. Events are checked against `schema/commentary-event.schema.json`.

## Logos

The game draws its own crest for each school and league. To use images you have, open Settings, then Logos and networks, and pick the files. Name each one after the school, its abbreviation, the conference or the network. They are kept in that browser and never uploaded, so do not add them to the repository.

Arena photos and descriptions load from Wikipedia and Wikimedia Commons when you open an arena, with credit shown beside them. All 365 were checked by hand. `src/data/arenas.json` holds the exceptions: a better arena name, a Wikipedia page with another title, a photo, or facts for a building with no article.

Where Wikipedia has no free photo, the game shows the school's own by linking to it on the school's site, credited underneath. Those photos are not copied into this repo and are not freely licensed. To take one out, delete its `photo` line.

## Player and coach photos

Invented players and coaches get a drawn portrait that stays with them from recruit to player to coach. Real people show their initials and school color until you add a photo. None are bundled, and the game never fetches any on its own.

- **One at a time.** Open a player or coach page and use Add photo. Choose a file or paste an image link.
- **A folder.** Settings, then Player and coach photos, then Choose a folder. Name each file after the person: `Tyran Stokes.jpg`, `Stokes_Tyran-2.jpg` and `TyranStokes.png` all work. If two people share a name, put the file in a folder named for the school.
- **A list of links.** The same panel reads a CSV with `name,school,link` columns, or JSON such as `{"Tyran Stokes": "https://..."}`. "Download the name list" gives you a CSV of every real player and head coach in your career with the link column left blank.

Photos stay in that browser. Do not add photos of real people to the repository.

## Data

`npm run data:update` reads public parquet files from [sportsdataverse/hoopR-mbb-data](https://github.com/sportsdataverse/hoopR-mbb-data), which mirrors ESPN's men's college basketball data under CC BY 4.0. Keep the credit line if you publish the site.

- **Ratings** come from box scores: this season plus a lighter weight on last season, scaled to each team's margin-based strength.
- **Potential** is not a real-world number. It is assigned from class year, performance and a fixed seed.
- **Prestige** blends 13 seasons of margin-based strength with a small brand adjustment (`BRAND` in the script).
- **Head coaches** are real as of December 31, 2026. `src/data/coaches.json` has each man's record through 2025-26, first season at the school, age, hometown and alma mater, keyed by ESPN school id. `src/data/coach-history.json` has his seasons, jobs, playing career and honors, taken from Wikipedia (CC BY-SA 4.0) and linked from his page. The daily data update does not touch either file, so edit them when a job changes hands. Assistant coaches are invented.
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

The classes of 2027, 2028 and 2029 start with real prospects from [ESPN's recruiting rankings](https://www.espn.com/college-sports/basketball/recruiting/rankings/_/class/), read on January 2, 2027: 248, 244 and 25 of them. They take the top slots in rank order and generated recruits fill the rest of each class. Every class from 2030 on is fully generated. "Real recruits through 2029" in the house rules turns them off for a new career.

- **What is real:** name, position, size, hometown, stars, rank, the school a senior has committed to, and his father if the father played college basketball (17 of them, checked against MaxPreps and Sports Illustrated). High school names are left out on purpose, because most of these players are minors.
- **What is invented:** ratings, potential, interest, what he looks for and his NIL ask. Real prospects never send mail or post, and nothing is made up about their families.
- **Commitments stand.** Starting today, committed seniors are signed to their real schools, and the ones with no school are open to everyone. Starting on opening night, a committed senior can still be flipped, but his school sits at 92%.
- **Older careers** pick up each real class that has not started signing. Anyone on your board stays, and real prospects take the slots around him.

`src/data/recruits.json` holds them as rows, one class per year in rank order, and `columns` names the fields. Each career keeps its own copy, so editing the file only changes new ones. To use your own list instead, open Settings, then Import recruits:

```json
[
  { "class": 2028, "name": "Alex Example", "pos": "SF", "stars": 4, "rank": 45,
    "home": "Baltimore, MD", "ht": 79, "wt": 205, "rating": 74, "pot": "A",
    "committed": "Maryland",
    "father": { "name": "Sam Example", "school": "Maryland", "from": 1999, "to": 2002 } }
]
```

`class` is the year he finishes high school. `father` years are the ending years of his first and last seasons. An imported list replaces the real classes in new careers.

## Rules worth knowing

- **Postseason.** Every conference tournament, NCAA Tournament, NIT and Crown game can be simmed or watched in 3D on its day, from the Bracket page, the Office or National, then Scores. A game you play early is held until the day ends, then its winner moves on. Held results are saved with the career, so refreshing or closing the page keeps them. "Sim the rest of today" and "Sim Round of 32" stop at your own game.
- **Sim to half.** While you watch a game, "Sim to half" plays the rest of the first half at once and stops at halftime, so you can make changes and watch the second half. "Sim to the end" still finishes the game.
- **The draft.** Anyone rated 90 or better with eligibility left always declares. A player who reaches 90 in summer training plays the next season first. Turning off "Early NBA Draft entry" turns this off too.
- **Career-ending injuries.** About one a decade across Division I (`CAREER_ODDS` in `src/career/injuries.ts`).
- **Team stats.** National, then Team stats, ranks all 365 teams in 26 categories. Team, then Rankings, shows where yours stands in the country and in its league. Rebounds and turnovers are the ones credited to players, so real-season numbers run a little under ESPN's team totals.
- **Find a player.** Press `/`, or use "Find a player" in the menu, to search every roster, the transfer portal and four recruiting classes by name or school. It ignores accents and punctuation, takes names in any order, and allows one wrong letter. The same search is under National, then Players.
- **Coaches.** National, then Coaches, lists every head coach with his school and career record, and can switch to assistants, former players, coaches between jobs and your own coaching tree. Each has a page with his seasons, jobs, honors and family. Team pages show the staff.
- **Former players in coaching.** Players from your career can come back as assistants and then head coaches. They move up faster than other assistants, and their old school rates them well above an equal candidate. Anyone who played for you can be hired onto your staff. The odds are `maybeAlum`, `fit` and `seasoned` in `src/career/coaches.ts`.
- **Names.** No generated player or coach shares a name with another one, or with a real player, for as long as a career runs. The tests check 120 classes in a row. Overseas names start coming back as "II" after about 90 years. Each recruiting class has a few sons of former players and coaches (Jr., III or IV) who favor their father's school. Their fathers are invented or come from your own career. Real prospects with fathers who played have their real ones.
- **Storylines.** About 30 kinds of running story follow what happens in your career: streaks, breakout years, award races, sons, homecomings, former players across the floor. The news, the social feed and The Late Shift, the Monday radio show under News, all draw from them. No line is published twice in a career.
- **Player stats.** Roster and player pages switch between per game, shooting splits, totals and advanced numbers. Box plus-minus follows the published BPM 2.0 method: points per 100 possessions above an average player, scaled so a team's players add up to its schedule-adjusted margin. The average here is Division I. Seasons finished before version 2.5 have averages only.
- **Injuries.** Nineteen types. The medical grade is mostly the head athletic trainer and partly the assistants. It sets how long players are out, how tight the estimate is and how much a serious injury takes away. Playing hurt lowers ability that night, risks something worse, and can cost speed and durability for good.
- **Transfers.** Follows the Protect College Sports Act as reported in December 2026: one free transfer, then a year out for each one after it unless the player graduated or his head coach left. The game assumes the Act is signed on January 4, 2027. The Act's exceptions for a dropped sport and for safety cases are not simulated. From 2029-30 a roster may hold two international players.
- **Realignment.** Leagues trade members each spring, and you can veto any move before it becomes official. Vetoing a move also cancels the replacements behind it, and keeps it off the table for five years. Your own school may get an invitation, and you decide.
    - A school only moves up. Power leagues take schools with top-level football. The Big East takes basketball schools. Leagues stay close to their map, and a school that moves stays at least five seasons.
    - The SEC, Big Ten, Big 12 and ACC mostly wait for their television deals (2030, 2031 and 2034) and for the ACC's exit fee to drop by 2030-31.
    - From the spring of 2035 on, a school can only leave when its own league's television deal is ending. That covers replacements and invitations to your school too. The Realignment page lists which deals are up and when the biggest leagues are next.
    - The deal calendar is `TV` in `src/career/leagues.ts`. The first end date is the reported one for the SEC, Big Ten, Big 12, ACC, Big East, Pac-12 and Mountain West. The rest, and every renewal length, are estimates you can edit.
    - "Undo earlier moves" on the same page sends schools from older careers back to their real leagues.
    - The pecking order, wish lists and distances are in `src/career/leagues.ts` and are judgment calls you can edit.
- **Leaving early.** NBA Draft, overseas, career-ending injury, and a few rare reasons that only apply to players the game created.
- **NIT and Crown.** Twenty-four teams and eight teams, on the 2027 formats.
- **NIL.** Budgets, retention prices, poaching triggers, discounts and portal limits follow the tier tables in `src/career/nil.ts`. In-season recruit offers draw on a projection of next year's pool, because this year's points vanish at tipoff.
- **Support staff.** Bronze to Platinum cost 8 to 42 points for one year and take 2 to 8 points off every returning player's ask.
- **Schedule.** The regular season caps at 32 games, the NCAA limit since 2026-27.
- **Eligibility.** West Georgia can play in the NCAA Tournament from 2027-28, Mercyhurst and New Haven from 2028-29, West Florida from 2029-30. If one wins its league early, the bid passes to the next team.
- **Redshirts.** On by default. The NCAA adopted a five-year model without redshirts in June 2026; turn on "Five years to play five" for a new career to use it.
- **Saves.** Three slots, 1 to 2.5 MB each. When space runs short they are compressed to about a fifth of that.

## Before you make it public

This is an unofficial fan project. School names are used to identify teams, and no official logos are included. The bundled rosters name real college athletes and head coaches. The game never writes a post or quote for them, and never invents relatives for them; fans, teams and invented reporters talk about them instead. If you plan to share the site widely or earn money from it, check the name, image and likeness side first, or ship with "Real 2026-27 rosters" off.

## Credits

- Motion: the data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. BVH conversion by Bruce Hahne
- Body: MakeHuman base mesh, shape targets and weights, CC0
- Season data: sportsdataverse/hoopR-mbb-data, CC BY 4.0
- Recruit rankings: ESPN, read January 2, 2027
- Voices: Kokoro-82M, Apache 2.0, through kokoro-onnx and kokoro-js
- Instruments: GeneralUser GS by S. Christian Collins
- Coach records and histories: Wikipedia contributors, CC BY-SA 4.0
- Box plus-minus method: Daniel Myers, Basketball Reference
- Arena text and photos: Wikipedia and Wikimedia Commons contributors, licensed as shown in the game

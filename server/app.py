"""Live booth for the game. Runs on your own computer; the game works without it.

    pip install -r server/requirements.txt
    python server/app.py

WS   /ws/commentary        one commentary event in, voiced analysis out
POST /api/recap            halftime report or postgame show with cues for each replay
POST /api/selection-sunday bracket reveal with cues for each region
POST /api/dynasty-radio    fan call-in show in English, Spanish, French or Portuguese
"""
import asyncio, json, os, random, re, sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

sys.path.insert(0, str(Path(__file__).resolve().parent))
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from jsonschema import Draft202012Validator
from pydantic import BaseModel, Field

from voice import Reel, Voices, bv, wav64
from writer import Writer, clean

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = Draft202012Validator(json.loads((ROOT / "schema/commentary-event.schema.json").read_text(encoding="utf-8")))
LINES = json.loads((ROOT / "audio/lines_shared.json").read_text(encoding="utf-8"))
# Pages that may talk to this server. Add your own with ALLOW_ORIGINS=https://a.example,https://b.example
EXTRA = [o.strip().rstrip("/") for o in os.environ.get("ALLOW_ORIGINS", "https://cdechoch.github.io").split(",") if o.strip()]
LOCAL = r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$"
EMOTIONS = [e for e in bv.EMOTION]
voices: Voices
writer: Writer


@asynccontextmanager
async def life(_: FastAPI):
    global voices, writer
    voices, writer = Voices(), Writer()
    print("Loading the voices. The first run downloads about 350 MB.", flush=True)
    await asyncio.to_thread(voices.load)
    print(f"Ready. {writer.name} In the game, open Settings and connect to ws://localhost:{PORT}/ws/commentary", flush=True)
    yield
    await writer.http.aclose()


PORT = int(os.environ.get("PORT", "8000"))
app = FastAPI(title="Commentary server", lifespan=life)
app.add_middleware(CORSMiddleware, allow_origins=EXTRA, allow_origin_regex=LOCAL, allow_methods=["GET", "POST"], allow_headers=["content-type"], allow_private_network=True)


def welcome(origin: str | None) -> bool:
    return origin is None or origin.rstrip("/") in EXTRA or bool(re.match(LOCAL, origin))


@app.get("/")
def health():
    return {"ok": True, "engine": writer.name, "lines_spoken": len(writer.seen)}


# ------------------------------------------------------------------ live booth
BOOTH_SHAPE = {"type": "object", "properties": {"topic_tag": {"type": "string"}, "segments": {"type": "array", "items": {"type": "object", "properties": {
    "speaker": {"type": "string", "enum": ["pbp", "color", "sideline"]}, "text": {"type": "string"}, "emotion": {"type": "string", "enum": EMOTIONS}}, "required": ["speaker", "text", "emotion"]}}}, "required": ["topic_tag", "segments"]}


async def booth(ev: dict) -> dict:
    cfg = ev["broadcast_config"]
    draft = [{"speaker": d["speaker"], "text": d["line"], "emotion": d["emotion"]} for d in ev["draft"]]
    roles = {d["speaker"] for d in draft} or {"color"}
    facts = {k: ev[k] for k in ("game_state", "trigger_event", "dynasty_context", "covered_topics")} | {
        "crew": {r: n for r, n in cfg["crew"].items() if r in roles}, "arena": cfg["arena"], "tournament_round": cfg["tournament_round"], "sample_lines": [d["text"] for d in draft]}
    ask = (f"The play-by-play voice already called the play. Write one line for each of: {', '.join(sorted(roles))}. At most 28 words each. "
           "Explain why it happened or what it means. Do not restate the score unless it matters. Avoid everything in covered_topics. "
           "sample_lines show the tone and may hold facts you can use, but do not copy them. topic_tag names your subject in one or two words.")
    out = await writer.write(ask, facts, BOOTH_SHAPE)
    segs, tag = [], ""
    if out:
        tag = clean(out.get("topic_tag"), 40)
        for s in (out.get("segments") or [])[:2]:
            t = clean(s.get("text")) if isinstance(s, dict) else ""
            if t and s.get("speaker") in roles and len(t.split()) <= 45 and writer.fresh(t):
                segs.append({"speaker": s["speaker"], "text": t, "emotion": s.get("emotion", "ANALYTICAL")})
    if not segs:
        segs, tag = draft, ""
        for d in draft:
            writer.fresh(d["text"])
    for s in segs:
        voice = cfg["announcers"].get(s["speaker"], "am_puck")
        s["audio_base64"] = wav64(await voices.speak(s["text"], voice if re.fullmatch(r"[a-z]{2}_[a-z]+", voice) else "am_puck", s["emotion"]))
    return {"event_id": ev["event_id"], "topic_tag": tag, "segments": segs}


@app.websocket("/ws/commentary")
async def commentary(ws: WebSocket):
    if not welcome(ws.headers.get("origin")):
        await ws.close(code=1008)
        return
    await ws.accept()
    await ws.send_json({"hello": writer.name})
    try:
        while True:
            raw = await ws.receive_text()
            try:
                ev = json.loads(raw) if len(raw) < 60000 else None
            except ValueError:
                ev = None
            bad = next(SCHEMA.iter_errors(ev), None) if ev is not None else True
            if bad:
                eid = ev.get("event_id", -1) if isinstance(ev, dict) else -1
                print("rejected an event:", getattr(bad, "message", "not JSON")[:200])
                await ws.send_json({"event_id": eid, "topic_tag": "", "segments": []})
                continue
            try:
                await ws.send_json(await booth(ev))
            except (WebSocketDisconnect, RuntimeError):
                raise
            except Exception as e:  # one bad line should never end the broadcast
                print("booth:", type(e).__name__, e)
                await ws.send_json({"event_id": ev["event_id"], "topic_tag": "", "segments": []})
    except (WebSocketDisconnect, RuntimeError):
        pass


# --------------------------------------------------------------------- studio
HOST = bv.VOICES["studio"]


def pick(group: list[str]) -> str:
    """A studio line that has not aired, or any of them once all have."""
    new = [x for x in random.sample(group, len(group)) if writer.key(x) not in writer.seen]
    line = new[0] if new else random.choice(group)
    writer.fresh(line)
    return line


class Side(BaseModel):
    name: str = Field(max_length=60)
    score: int = Field(ge=0, le=300)


class PlayClip(BaseModel):
    play_id: str = Field(max_length=20)
    clock: str = Field(max_length=30)
    desc: str = Field(max_length=120)
    player: str = Field(max_length=60)
    stat_line: str = Field(default="", max_length=80)


class RecapAsk(BaseModel):
    segment_type: Literal["HALFTIME_REPORT", "POSTGAME_RECAP"]
    network: str = Field(max_length=20)
    home_team: Side
    away_team: Side
    top_plays: list[PlayClip] = Field(max_length=5)


RECAP_SHAPE = {"type": "object", "properties": {"intro": {"type": "string"}, "plays": {"type": "array", "items": {"type": "object", "properties": {"play_id": {"type": "string"}, "narration": {"type": "string"}}, "required": ["play_id", "narration"]}}, "outro": {"type": "string"}}, "required": ["intro", "plays", "outro"]}


@app.post("/api/recap")
async def recap(q: RecapAsk):
    half = q.segment_type == "HALFTIME_REPORT"
    lead, trail = (q.home_team, q.away_team) if q.home_team.score >= q.away_team.score else (q.away_team, q.home_team)
    gap = lead.score - trail.score
    S = LINES["studio"]
    out = await writer.write(f"Write the {'halftime report' if half else 'postgame show'}: an intro of at most 30 words, one sentence of at most 25 words for each play in top_plays (use its play_id), and an outro of at most 15 words.", q.model_dump(), RECAP_SHAPE, 12)
    said = {str(p.get("play_id")): clean(p.get("narration")) for p in (out or {}).get("plays", []) if isinstance(p, dict)}
    intro = clean((out or {}).get("intro"))
    if not intro:
        intro = pick(S[("HT_INTRO_BLOWOUT" if gap >= 14 else "HT_INTRO_CLOSE" if gap <= 6 else "HT_INTRO_MID") if half else ("PG_INTRO_CLOSE" if gap <= 7 else "PG_INTRO_EASY")])
        intro += f" {lead.name} {lead.score}, {trail.name} {trail.score}." if gap else f" We are tied at {lead.score}."
    outro = clean((out or {}).get("outro")) or pick(S["HT_OUTRO" if half else "PG_OUTRO"])
    reel, cues = Reel(), []
    reel.add(await voices.speak(intro, HOST, "CALM"), 0.4)
    for p in q.top_plays:
        text = said.get(p.play_id) or f"{pick(S['HT_PLAY'])} {p.desc}." + (f" {p.player} has {p.stat_line}." if p.stat_line else "")
        at, n = reel.add(await voices.speak(text, HOST, "ANALYTICAL"), 1.6)
        cues.append({"play_id": p.play_id, "start_sec": at, "duration_sec": n, "narration": text, "lower_third_title": p.desc, "lower_third_stat": p.stat_line})
    reel.add(await voices.speak(outro, HOST, "CALM"), 0.2)
    return {"segment_type": q.segment_type, "intro_headline": intro, "audio_base64": reel.base64(), "duration_sec": reel.now, "cues": cues}


class Region(BaseModel):
    region: str = Field(max_length=20)
    one_seed: str = Field(max_length=60)
    record: str = Field(max_length=10)


class Upset(BaseModel):
    team: str = Field(max_length=60)
    seed: int
    opponent: str = Field(max_length=60)


class Yours(BaseModel):
    in_field: bool
    seed: int | None = None
    region: str | None = Field(default=None, max_length=20)
    nit: bool = False


class SelectionAsk(BaseModel):
    user_school: str = Field(max_length=60)
    regions: list[Region] = Field(min_length=1, max_length=4)
    last_team_in: str | None = Field(default=None, max_length=60)
    first_team_out: str | None = Field(default=None, max_length=60)
    upset_watch: Upset | None = None
    user_result: Yours


SEL_SHAPE = {"type": "object", "properties": {k: {"type": "string"} for k in ("intro", "bubble", "upset", "yours", "outro")} | {"regions": {"type": "array", "items": {"type": "object", "properties": {"region": {"type": "string"}, "narration": {"type": "string"}}, "required": ["region", "narration"]}}}, "required": ["intro", "regions", "bubble", "yours", "outro"]}


@app.post("/api/selection-sunday")
async def selection(q: SelectionAsk):
    S = LINES["studio"]
    out = await writer.write("Write the Selection Sunday bracket reveal for a 76-team field: intro (30 words at most), one line per region that ends by naming its one seed, bubble (last team in and first team out), upset (a team to watch), yours (speak to the coach of user_school about user_result), and outro. 30 words at most each.", q.model_dump(), SEL_SHAPE, 15) or {}
    said = {str(r.get("region")): clean(r.get("narration")) for r in out.get("regions", []) if isinstance(r, dict)}
    y = q.user_result
    script: list[tuple[str, str | None, str, float]] = [("INTRO", None, clean(out.get("intro")) or pick(S["SEL_INTRO"]), 0.8)]
    for r in q.regions:
        script.append(("REGION", r.region, said.get(r.region) or f"{pick(S.get(f'SEL_{r.region.upper()}', S['SEL_EAST'])).rstrip('.')}... {r.one_seed}, {r.record.replace('-', ' and ')}.", 2.6))
    if q.last_team_in and q.first_team_out:
        script.append(("BUBBLE", None, clean(out.get("bubble")) or f"{pick(S['SEL_LASTIN'])} {q.last_team_in}. {pick(S['SEL_FIRSTOUT'])} {q.first_team_out}.", 0.8))
    if q.upset_watch:
        script.append(("CINDERELLA", None, clean(out.get("upset")) or f"{pick(S['SEL_CINDERELLA'])} {q.upset_watch.team}, a {q.upset_watch.seed} seed" + (f" against {q.upset_watch.opponent}." if q.upset_watch.opponent else "."), 0.8))
    script.append(("YOU", None, clean(out.get("yours")) or pick(S["SEL_YOU_IN" if y.in_field else "SEL_YOU_OUT"]) + (f" A {y.seed} seed in the {y.region}." if y.in_field and y.seed and y.region else " The N I T wants you." if y.nit else ""), 0.8))
    script.append(("OUTRO", None, clean(out.get("outro")) or pick(S["SEL_OUTRO"]), 0.2))
    reel, cues = Reel(), []
    for cue, region, text, gap in script:
        at, n = reel.add(await voices.speak(text, HOST, "CALM"), gap)
        cues.append({"cue": cue, "region": region, "start_sec": at, "duration_sec": n, "narration": text})
    return {"audio_base64": reel.base64(), "duration_sec": reel.now, "cues": cues}


# ---------------------------------------------------------------------- radio
class RadioAsk(BaseModel):
    language: Literal["en", "es", "fr", "pt"] = "en"
    school: str = Field(max_length=60)
    record: str = Field(max_length=10)
    tournament_result: str = Field(max_length=80)
    recruiting_class_rank: int
    hot_seat_level: Literal["LOW", "MEDIUM", "HIGH"]
    mood: Literal["GREAT", "GOOD", "MID", "BAD"]
    topic: Literal["RECRUIT", "PORTAL"] | None = None


RADIO_SHAPE = {"type": "object", "properties": {"show_banner": {"type": "string"}, "fan_approval_delta": {"type": "integer"}, "turns": {"type": "array", "items": {"type": "object", "properties": {"role": {"type": "string", "enum": ["host", "caller", "coach"]}, "speaker_label": {"type": "string"}, "line": {"type": "string"}}, "required": ["role", "speaker_label", "line"]}}}, "required": ["show_banner", "fan_approval_delta", "turns"]}
LABEL = {"en": ("Host", "Caller", "Coach"), "es": ("Conductor", "Oyente", "Entrenador"), "fr": ("Animateur", "Auditeur", "Entraîneur"), "pt": ("Apresentador", "Ouvinte", "Treinador")}
NAMES = {"en": "English", "es": "Spanish", "fr": "French", "pt": "Portuguese"}


@app.post("/api/dynasty-radio")
async def radio(q: RadioAsk):
    show = "radio" if q.language == "en" else f"radio_{q.language}"
    L = LINES[show]
    lab = dict(zip(("host", "caller", "coach"), LABEL[q.language]))
    out = await writer.write(f"Write a late-night fan call-in show in {NAMES[q.language]} about this team's season. Six to eight turns, 35 words at most each. The host opens and closes. Two different fans call; both are invented people. The coach is a character in this game and answers once. Match the mood. Keep it funny and never cruel. Name no players. fan_approval_delta runs from -5 to 5.", q.model_dump(), RADIO_SHAPE, 20)
    turns, delta, banner = [], {"GREAT": 4, "GOOD": 2, "MID": 0, "BAD": -3}[q.mood], "The Late Shift"
    if out:
        for t in (out.get("turns") or [])[:9]:
            line = clean(t.get("line"), 320) if isinstance(t, dict) else ""
            if line and t.get("role") in lab and writer.fresh(line):
                turns.append({"role": t["role"], "speaker_label": clean(t.get("speaker_label"), 40) or lab[t["role"]], "line": line})
        delta, banner = max(-5, min(5, int(out.get("fan_approval_delta") or 0))), clean(out.get("show_banner"), 60) or banner
    if len(turns) < 4:
        order = [("host", "OPEN"), ("caller", q.mood)] + ([("caller", q.topic)] if q.topic and q.topic in L["caller"] else []) + [("host", "ANY" if "ANY" in L["host"] else "GOOD" if q.mood == "GREAT" else q.mood), ("coach", q.mood), ("host", "CLOSE")]
        turns = [{"role": r, "speaker_label": lab[r], "line": pick(L[r][k])} for r, k in order]
    reel = Reel()
    for t in turns:
        fx = {"caller": "phone", "coach": "room"}.get(t["role"], "")
        if q.language == "fr" and t["role"] != "host":  # one French voice, so pitch tells the speakers apart
            fx += "+low" if t["role"] == "coach" else "+high"
        t["start_sec"], t["duration_sec"] = reel.add(await voices.speak(t["line"], bv.VOICES[f"{show}.{t['role']}"], "HYPE" if t["role"] == "caller" and q.mood in ("GREAT", "BAD") else "ANALYTICAL", bv.LANG.get(show, "en-us"), fx), 0.3)
    return {"show_banner": banner, "fan_approval_delta": delta, "turns": turns, "audio_base64": reel.base64(), "duration_sec": reel.now}


if __name__ == "__main__":
    # Only this computer can reach it unless you set HOST yourself.
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=PORT, log_level="warning")

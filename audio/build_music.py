"""Composes and renders every piece of music in the game. Nothing here is a real school or network tune.

    python audio/build_music.py fight      365 fight songs, one per school, by conference style and school seed
    python audio/build_music.py stems      loops the page re-arranges live, so no arrangement repeats
    python audio/build_music.py themes     two booth themes, a studio bed and a tournament theme
    python audio/build_music.py all

MIDI is written with midiutil and rendered through GeneralUser GS (free for any use) with tinysoundfont.
"""
import json, os, random, subprocess, sys
from pathlib import Path
import numpy as np
from midiutil import MIDIFile

HERE = Path(__file__).parent
ROOT = HERE.parent
OUT = ROOT / "public/audio/music"
MODELS = Path(os.environ.get("AUDIO_MODELS", HERE / ".models"))
SF_URL = "https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2"
SR = 44100
# General MIDI programs
TPT, TBN, TUBA, HORN, BRASS, SYNBR, TSAX, BSAX, PICC, GLOCK, ORGAN, EP, CLAV, FBASS, PBASS, SYNB, SQR, SAW, PAD, STR, GTR, MGTR, VIBE, CHOIR, TIMP = 56, 57, 58, 60, 61, 62, 66, 67, 72, 9, 16, 4, 7, 33, 34, 38, 80, 81, 89, 48, 27, 28, 11, 52, 47
KICK, SNARE, RIM, CLAP, HAT, OHAT, CRASH, RIDE, TOMH, TOMM, TOML, SHAK, COW = 36, 38, 37, 39, 42, 46, 49, 51, 50, 47, 45, 70, 56

# Musical archetypes by conference. chords are (semitones above the key, quality); motif is (scale step in semitones, beats).
STYLES = {
    "MARCH": dict(tempo=(136, 144), chords=[(0, "M"), (0, "M"), (5, "M"), (0, "M"), (0, "M"), (2, "7"), (7, "7"), (0, "M")], motif=[(0, .5), (4, .5), (7, .5), (12, 1), (11, .5), (7, .5), (9, .5)], lead=TPT, second=HORN, bass=TUBA, feel="march", swing=0),
    "SWING": dict(tempo=(148, 160), chords=[(0, "M"), (10, "M"), (5, "M"), (0, "M"), (0, "M"), (10, "M"), (5, "M"), (7, "7")], motif=[(0, .75), (7, .25), (10, .5), (12, .5), (10, .5), (7, .5), (5, .5), (7, .5)], lead=TBN, second=TPT, bass=TUBA, feel="tenor", swing=.08),
    "FUNK": dict(tempo=(142, 152), chords=[(0, "M"), (9, "m"), (5, "M"), (7, "7")] * 2, motif=[(12, .5), (12, .25), (9, .25), (7, .5), (4, .5), (7, .5), (9, .5), (12, 1)], lead=BRASS, second=TSAX, bass=FBASS, feel="funk", swing=.04),
    "STOMP": dict(tempo=(128, 138), chords=[(0, "m"), (8, "M"), (10, "M"), (0, "m")] * 2, motif=[(0, 1), (3, .5), (7, .5), (8, .75), (7, .25), (3, .5), (0, .5)], lead=SYNBR, second=TBN, bass=TUBA, feel="stomp", swing=0),
    "GALLOP": dict(tempo=(144, 156), chords=[(0, "M"), (7, "M"), (9, "m"), (5, "M"), (0, "M"), (7, "M"), (5, "M"), (7, "7")], motif=[(0, .5), (7, .5), (12, .75), (14, .25), (12, .5), (9, .5), (7, .5), (12, .5)], lead=TPT, second=TBN, bass=TBN, feel="gallop", swing=.02),
    "HYMN": dict(tempo=(112, 122), chords=[(0, "M"), (5, "M"), (0, "M"), (7, "M"), (9, "m"), (5, "M"), (7, "7"), (0, "M")], motif=[(7, 1), (4, .5), (5, .5), (7, 1), (12, 1)], lead=TPT, second=HORN, bass=TUBA, feel="march", swing=0),
    "LINE": dict(tempo=(96, 106), chords=[(0, "m"), (5, "m"), (8, "M"), (7, "7")] * 2, motif=[(0, .25), (3, .25), (7, .5), (10, .5), (7, .5), (12, .75), (10, .25), (7, 1)], lead=BRASS, second=BSAX, bass=TUBA, feel="line", swing=.1),
    "SURF": dict(tempo=(150, 162), chords=[(0, "M"), (0, "M"), (5, "M"), (5, "M"), (7, "M"), (5, "M"), (0, "M"), (7, "7")], motif=[(12, .5), (7, .25), (9, .25), (7, .5), (4, .5), (0, .5), (4, .5), (7, 1)], lead=TPT, second=TSAX, bass=FBASS, feel="funk", swing=0),
}
CONF_STYLE = {"B1G": "MARCH", "SEC": "SWING", "ACC": "FUNK", "BE": "STOMP", "B12": "GALLOP", "IVY": "HYMN", "PAT": "HYMN", "SWAC": "LINE", "MEAC": "LINE", "WCC": "SURF", "P12": "SURF", "BW": "SURF", "MW": "GALLOP", "AMER": "FUNK", "A10": "STOMP", "MVC": "MARCH", "MAC": "MARCH", "HOR": "STOMP", "CUSA": "SWING", "SBC": "SWING", "ASUN": "FUNK", "AE": "HYMN", "BSKY": "GALLOP", "BSO": "SWING", "SOC": "SWING", "SLC": "GALLOP", "SUM": "MARCH", "OVC": "MARCH", "CAA": "FUNK", "NEC": "STOMP", "METRO": "STOMP", "UAC": "SURF"}
QUAL = {"M": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10)}


class Score:
    """A small wrapper on MIDIFile that keeps channels and programs straight."""
    def __init__(self, tempo, parts):
        self.m = MIDIFile(len(parts) + 1, deinterleave=False)
        self.m.addTempo(0, 0, tempo)
        self.tempo = tempo
        self.ch = {}
        c = 0
        for i, (name, prog, vol, pan) in enumerate(parts):
            if c == 9:
                c += 1
            self.ch[name] = (i, c)
            self.m.addProgramChange(i, c, 0, prog)
            self.m.addControllerEvent(i, c, 0, 7, vol)
            self.m.addControllerEvent(i, c, 0, 10, pan)
            c += 1
        self.dt = len(parts)
        self.end = 0.0

    def n(self, part, pitch, t, d, v=96):
        tr, c = self.ch[part]
        self.m.addNote(tr, c, int(max(20, min(108, pitch))), max(0, t), max(.05, d), int(max(1, min(127, v))))
        self.end = max(self.end, t + d)

    def d(self, pitch, t, v=96):
        self.m.addNote(self.dt, 9, pitch, max(0, t), .2, int(max(1, min(127, v))))


_syn = None


def render(score: Score, beats: float, loop=False, tail=1.4, wet=.16) -> np.ndarray:
    """MIDI to stereo float. Loops are rendered twice and the second pass kept, so tails wrap round."""
    import tinysoundfont as tsf
    global _syn
    fetch_sf()
    if _syn is None:
        _syn = tsf.Synth(gain=-6)
        _syn.sfid = _syn.sfload(str(MODELS / "GeneralUser-GS.sf2"))
    mid = Path(f"/tmp/score_{os.getpid()}.mid")
    with open(mid, "wb") as f:
        score.m.writeFile(f)
    ev = parse(mid.read_bytes(), score.tempo)
    span = beats * 60 / score.tempo
    n = int(round(span * SR))
    if loop:
        ev = sorted(ev + [(t + span, *e) for t, *e in ev if e[0] != "pc"], key=lambda e: e[0])
    total = n * 2 if loop else n + int(tail * SR)
    _syn.sounds_off() if hasattr(_syn, "sounds_off") else None
    for c in range(16):
        _syn.program_select(c, _syn.sfid, 128 if c == 9 else 0, 0, c == 9)
    out = np.zeros((total, 2), np.float32)
    pos = 0
    for t, kind, c, a, b in ev:
        at = min(total, int(t * SR))
        if at > pos:
            out[pos:at] = np.frombuffer(_syn.generate(at - pos), np.float32).reshape(-1, 2)
            pos = at
        if kind == "on":
            _syn.noteon(c, a, b)
        elif kind == "off":
            _syn.noteoff(c, a)
        elif kind == "pc" and c != 9:
            _syn.program_select(c, _syn.sfid, 0, a)
        elif kind == "cc":
            _syn.control_change(c, a, b)
    if pos < total:
        out[pos:] = np.frombuffer(_syn.generate(total - pos), np.float32).reshape(-1, 2)
    for c in range(16):
        _syn.notes_off(c)
    _syn.generate(SR)
    out = room(out, wet)
    return out[n: 2 * n] if loop else out


_ir = None


def room(a, wet):
    """Convolution with a short synthetic hall."""
    global _ir
    if _ir is None:
        r = np.random.default_rng(7)
        n = int(SR * 1.1)
        env = np.exp(-np.linspace(0, 6.5, n))[:, None]
        x = r.standard_normal((n, 2)) * env
        k = np.ones(24) / 24
        x = np.stack([np.convolve(x[:, i], k, "same") for i in (0, 1)], 1)
        _ir = (x / np.sqrt((x ** 2).sum(0))).astype(np.float32)
    N = 1 << int(np.ceil(np.log2(len(a) + len(_ir))))
    y = np.stack([np.fft.irfft(np.fft.rfft(a[:, i], N) * np.fft.rfft(_ir[:, i], N), N)[: len(a)] for i in (0, 1)], 1)
    return (a * (1 - wet * .5) + y * wet).astype(np.float32)


def parse(b: bytes, tempo: float):
    """Just enough of a Standard MIDI File reader: absolute seconds, note, program and controller events."""
    div = int.from_bytes(b[12:14], "big")
    ev, p = [], 14
    spt = 60 / tempo / div
    while p < len(b):
        size = int.from_bytes(b[p + 4: p + 8], "big")
        q, end, t, st = p + 8, p + 8 + size, 0, 0
        while q < end:
            v = 0
            while True:
                c = b[q]; q += 1
                v = v << 7 | c & 127
                if c < 128:
                    break
            t += v
            if b[q] & 128:
                st = b[q]; q += 1
            if st == 255:
                q += 1
                ln = b[q]; q += 1 + ln
                continue
            k, c = st >> 4, st & 15
            a = b[q]; q += 1
            d = 0
            if k not in (12, 13):
                d = b[q]; q += 1
            s = t * spt
            if k == 9 and d:
                ev.append((s, "on", c, a, d))
            elif k in (8, 9):
                ev.append((s, "off", c, a, 0))
            elif k == 12:
                ev.append((s, "pc", c, a, 0))
            elif k == 11:
                ev.append((s, "cc", c, a, d))
        p = end
    order = {"pc": 0, "cc": 1, "off": 2, "on": 3}
    return sorted(ev, key=lambda e: (e[0], order[e[1]]))


def fetch_sf():
    f = MODELS / "GeneralUser-GS.sf2"
    if not f.exists():
        MODELS.mkdir(parents=True, exist_ok=True)
        subprocess.run(["curl", "-fsSL", "-o", str(f) + ".part", SF_URL], check=True)
        Path(str(f) + ".part").rename(f)


def save(a: np.ndarray, path: Path, rate="64k", level=.16, ch=2):
    path.parent.mkdir(parents=True, exist_ok=True)
    rms = float(np.sqrt(np.mean(a ** 2))) or 1
    a = np.tanh(a * level / rms)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-ac", str(ch), "-c:a", "libopus", "-b:a", rate, "-f", "ogg", str(path)], input=a.astype("<f4").tobytes(), check=True)
    return round(len(a) / SR, 3)


# ------------------------------------------------------------- drum grooves
def groove(s: Score, feel, bar, rng, fill=False, v=1.0):
    t = bar * 4
    hit = lambda p, at, vel: s.d(p, t + at + rng.uniform(-.008, .008), vel * v)
    if feel == "march":
        for b in range(4):
            hit(KICK, b, 104 if b % 2 == 0 else 84)
            hit(SNARE, b + .5, 92)
            for k in (.75,) if b % 2 else ():
                hit(SNARE, b + k, 58)
        hit(CRASH if bar % 4 == 0 else HAT, 0, 92)
    elif feel in ("tenor", "gallop"):
        pat = [0, .5, .75, 1, 1.5, 2, 2.5, 2.75, 3, 3.25, 3.5, 3.75] if feel == "tenor" else [0, .5, .75, 1, 1.5, 1.75, 2, 2.5, 2.75, 3, 3.5, 3.75]
        for i, x in enumerate(pat):
            hit(SNARE, x, 96 if x % 1 == 0 and x % 2 else 58 + (i % 3) * 9)
        for x in (0, 1.5, 2, 3):
            hit(KICK, x, 104)
        hit(TOML, 3.5, 88); hit(TOMM, 3.25, 80)
        if bar % 4 == 0: hit(CRASH, 0, 96)
    elif feel == "funk":
        for x in (0, .75, 2, 2.5): hit(KICK, x, 106 if x in (0, 2) else 84)
        for x in (1, 3): hit(SNARE, x, 108)
        for x in (1.75, 3.75): hit(SNARE, x, 46)
        for i in range(8): hit(OHAT if i == 7 else HAT, i / 2, 74 if i % 2 else 56)
        if bar % 4 == 0: hit(CRASH, 0, 88)
    elif feel == "stomp":
        for x in (0, .5, 2, 2.5): hit(KICK, x, 118); hit(TOML, x, 92)
        for x in (1, 3): hit(CLAP, x, 116); hit(SNARE, x, 98)
    elif feel == "line":
        for x in (0, .75, 1.5, 2.25, 2.5, 3.5): hit(KICK, x, 108)
        for x in (1, 3): hit(SNARE, x, 112)
        for x in (.5, 1.25, 1.75, 2.75, 3.25, 3.75): hit(SNARE, x, 56)
        for x in (1.5, 3.5): hit(TOMM, x, 90)
        for i in range(4): hit(CRASH if (bar + i) % 8 == 0 else RIDE, i, 60)
    elif feel == "boom":
        for x in (0, .75, 2.5): hit(KICK, x, 112)
        for x in (1, 3): hit(SNARE, x, 104); hit(CLAP, x, 60)
        for i in range(8): hit(HAT, i / 2 + (.06 if i % 2 else 0), 66 if i % 2 == 0 else 44)
    elif feel == "boom2":
        for x in (0, 1.75, 2.25): hit(KICK, x, 112)
        for x in (1, 3): hit(SNARE, x, 106)
        for i in range(8): hit(HAT, i / 2, 60 if i % 2 == 0 else 40)
        hit(OHAT, 3.5, 60)
    elif feel == "trap":
        for x in (0, 1.5, 2.75): hit(KICK, x, 116)
        hit(CLAP, 2, 112); hit(SNARE, 2, 80)
        for i in range(16):
            hit(HAT, i / 4, 62 if i % 4 == 0 else 40)
        if bar % 2: [hit(HAT, 3.5 + k / 12, 48 + k * 5) for k in range(6)]
    elif feel == "break":
        for x in (0, .5, 2.25, 2.75): hit(KICK, x, 110)
        for x in (1, 1.75, 3, 3.75): hit(SNARE, x, 106 if x in (1, 3) else 58)
        for i in range(8): hit(RIDE if bar % 2 else HAT, i / 2, 62)
    elif feel == "four":
        for x in range(4): hit(KICK, x, 112)
        for x in (1, 3): hit(CLAP, x, 104); hit(SNARE, x, 80)
        for i in range(4): hit(OHAT, i + .5, 66)
        for i in range(16): hit(SHAK, i / 4, 34 + (i % 4 == 2) * 14)
    elif feel == "half":
        for x in (0, 2.75): hit(KICK, x, 112)
        hit(SNARE, 2, 112); hit(CLAP, 2, 80)
        for i in range(8): hit(HAT, i / 2, 54)
    elif feel == "rim":
        for x in (0, 2.5): hit(KICK, x, 96)
        for x in (1, 3): hit(RIM, x, 92)
        for i in range(8): hit(SHAK, i / 2, 50)
    if fill:
        for i, p in enumerate((SNARE, SNARE, TOMH, TOMH, TOMM, TOMM, TOML, TOML)):
            hit(p, 2 + i / 4, 74 + i * 5)


# --------------------------------------------------------------- fight songs
def fight_song(team: dict) -> tuple[np.ndarray, dict]:
    rng = random.Random(f"{team['id']}:{team['name']}")
    name = CONF_STYLE.get(team["conf"]) or rng.choice(["MARCH", "FUNK", "STOMP", "GALLOP", "SWING", "SURF"])
    st = STYLES[name]
    tempo = rng.randint(*st["tempo"])
    key = rng.choice([58, 60, 61, 62, 63, 65, 56])
    s = Score(tempo, [("lead", st["lead"], 118, 54), ("lead2", TPT if st["lead"] != TPT else BRASS, 92, 74), ("second", st["second"], 92, 84), ("mid", TBN, 84, 42), ("bass", st["bass"], 118, 64), ("top", rng.choice([PICC, GLOCK, PICC]), 70, 90)])
    chords = list(st["chords"])
    if rng.random() < .5:
        chords[2], chords[6] = chords[6] if chords[6][1] != "7" else (5, "M"), chords[6]
    motif = list(st["motif"])
    # Each school gets its own tune: two bars of motif, reshaped by its seed, then answered.
    shape = [rng.choice([-5, -3, 0, 0, 2, 4, 5]) for _ in range(4)]
    alt = motif[:]
    rng.shuffle(alt)
    scale = (0, 2, 4, 5, 7, 9, 11) if chords[0][1] == "M" else (0, 2, 3, 5, 7, 8, 10)
    def snap(p, root, q):
        tones = [(root + x) % 12 for x in QUAL[q]]
        return min(range(p - 4, p + 5), key=lambda x: (0 if x % 12 in tones else .8 if (x - key) % 12 in scale else 5) + abs(x - p) * .55)
    for bar in range(8):
        off, q = chords[bar]
        root = key + off - (12 if off > 7 else 0)
        phrase = motif if bar % 2 == 0 else alt
        t, i = 0.0, 0
        while t < 3.99:
            iv, dur = phrase[i % len(phrase)]
            dur = min(dur, 4 - t)
            if bar in (3, 7) and t >= 2:
                dur, iv = 4 - t, QUAL[q][2] if bar == 3 else 12
            sw = st["swing"] if i % 2 else 0
            p = snap(root + iv + shape[bar // 2 % 4], root, q)
            while p > key + 19: p -= 12
            while p < key - 2: p += 12
            v = 112 if i == 0 else rng.randint(94, 106)
            at = bar * 4 + t + sw
            s.n("lead", p, at, dur * .86, v)
            s.n("lead2", snap(p - 4, root, q), at, dur * .84, v - 16)
            if bar >= 4:
                s.n("top", p + 12, at, dur * .7, v - 24)
            t += dur; i += 1
        ch = [root + x for x in QUAL[q]]
        for k in range(4):
            for x in ch[:3]:
                if st["feel"] in ("march", "stomp"):
                    s.n("mid", x - 5 if x - 5 > 45 else x, bar * 4 + k + .5, .32, 78)
                elif k in (0, 2):
                    s.n("mid", x, bar * 4 + k + (.5 if k else 0), .5, 80)
        s.n("second", ch[1] + (12 if ch[1] < 58 else 0), bar * 4, 1.8, 82)
        s.n("second", ch[2], bar * 4 + 2, 1.8, 80)
        low = root - 24 if root - 24 >= 30 else root - 12
        if st["feel"] in ("march", "stomp"):
            for k in range(4): s.n("bass", low + (7 if k % 2 else 0), bar * 4 + k, .6, 108)
        elif st["feel"] == "gallop":
            for k in range(4): s.n("bass", low, bar * 4 + k, .4, 106); s.n("bass", low, bar * 4 + k + .5, .2, 84); s.n("bass", low + (12 if k == 3 else 0), bar * 4 + k + .75, .2, 92)
        else:
            for x, o in ((0, 0), (.75, 0), (1.5, 7), (2, 12), (3, 7), (3.5, 10 if q == "7" else 5)): s.n("bass", low + o, bar * 4 + x, .4, 104)
        groove(s, st["feel"], bar, rng, fill=bar in (3, 7))
    for x in QUAL["M" if chords[0][1] == "M" else "m"]:
        for part, o in (("lead", 12), ("second", 0), ("mid", -12 if key > 58 else 0)):
            s.n(part, key + x + o, 32, 1.1, 116)
    s.n("bass", key - 24, 32, 1.1, 116)
    s.d(CRASH, 32, 118); s.d(KICK, 32, 118)
    return render(s, 33.2, tail=.9, wet=.22), {"style": name, "bpm": tempo}


# --------------------------------------------------------- re-arrangeable stems
KITS = {
    # menu kits: hip-hop, rock-funk, late-night, synth
    "blacktop": dict(use="menu", bpm=94, key=57, mode="m", drums=["boom", "boom2", "trap", "break"], progs=[[(0, "m"), (8, "M"), (3, "M"), (10, "M")], [(0, "m"), (0, "m"), (5, "m"), (7, "m")], [(0, "m"), (10, "M"), (8, "M"), (7, "7")], [(5, "m"), (0, "m"), (8, "M"), (10, "M")]], bass=(FBASS, SYNB), keys=(EP, SYNBR), lead=(BRASS, VIBE, SQR, MGTR)),
    "tailgate": dict(use="menu", bpm=104, key=52, mode="M", drums=["funk", "break", "four", "half"], progs=[[(0, "M"), (10, "M"), (5, "M"), (0, "M")], [(0, "M"), (5, "M"), (9, "m"), (7, "M")], [(9, "m"), (5, "M"), (0, "M"), (7, "M")], [(0, "7"), (5, "7"), (0, "7"), (7, "7")]], bass=(PBASS, FBASS), keys=(CLAV, ORGAN), lead=(BRASS, GTR, TSAX, ORGAN)),
    "filmroom": dict(use="menu", bpm=82, key=55, mode="m", drums=["rim", "boom", "half", "boom2"], progs=[[(0, "m"), (5, "m"), (10, "M"), (3, "M")], [(8, "M"), (10, "M"), (0, "m"), (0, "m")], [(0, "m"), (3, "M"), (8, "M"), (7, "m")], [(5, "m"), (10, "M"), (3, "M"), (0, "m")]], bass=(FBASS, SYNB), keys=(EP, PAD), lead=(VIBE, EP, GTR, CHOIR)),
    "marchlight": dict(use="menu", bpm=112, key=50, mode="m", drums=["four", "half", "break", "stomp"], progs=[[(0, "m"), (8, "M"), (3, "M"), (10, "M")], [(0, "m"), (3, "M"), (10, "M"), (5, "M")], [(8, "M"), (10, "M"), (0, "m"), (3, "M")], [(0, "m"), (5, "m"), (8, "M"), (7, "7")]], bass=(SYNB, FBASS), keys=(PAD, STR), lead=(SAW, SYNBR, STR, SQR)),
    # band kits for timeouts
    "band_fast": dict(use="band", bpm=146, key=58, mode="M", drums=["funk", "tenor", "gallop", "march"], progs=[[(0, "M"), (5, "M"), (0, "M"), (7, "7")], [(0, "M"), (10, "M"), (5, "M"), (0, "M")], [(9, "m"), (5, "M"), (0, "M"), (7, "7")], [(0, "7"), (0, "7"), (5, "7"), (0, "7")]], bass=(TUBA, FBASS), keys=(TBN, BSAX), lead=(TPT, BRASS, TSAX, PICC)),
    "band_stomp": dict(use="band", bpm=126, key=55, mode="m", drums=["stomp", "line", "trap", "half"], progs=[[(0, "m"), (0, "m"), (8, "M"), (10, "M")], [(0, "m"), (3, "M"), (5, "m"), (0, "m")], [(0, "m"), (10, "M"), (8, "M"), (10, "M")], [(0, "m"), (5, "m"), (0, "m"), (7, "7")]], bass=(TUBA, BSAX), keys=(TBN, HORN), lead=(TPT, SYNBR, BRASS, TSAX)),
}
PENTA = {"m": (0, 3, 5, 7, 10), "M": (0, 2, 4, 7, 9)}


def stems():
    index = {}
    for kit, K in KITS.items():
        beats = 32
        info = {"use": K["use"], "bpm": K["bpm"], "sec": round(beats * 60 / K["bpm"], 4), "drums": [], "progs": []}
        for i, feel in enumerate(K["drums"]):
            s = Score(K["bpm"], [("x", 0, 0, 64)])
            r = random.Random(f"{kit}{feel}")
            for b in range(8):
                groove(s, feel, b, r, fill=b == 7, v=.95)
            save(render(s, beats, loop=True, wet=.08), OUT / f"stems/{kit}_d{i}.ogg", level=.13)
            info["drums"].append(f"{kit}_d{i}")
        for pi, prog in enumerate(K["progs"]):
            entry = {"bass": [], "keys": [], "lead": []}
            ch = [(K["key"] + o - (12 if o > 6 else 0), q) for o, q in prog] * 2
            for bi, prg in enumerate(K["bass"]):
                r = random.Random(f"{kit}b{pi}{bi}")
                s = Score(K["bpm"], [("b", prg, 118, 64)])
                pat = [[(0, 0, .7), (.75, 0, .2), (1.5, 7, .4), (2.5, 0, .4), (3.25, 10, .3), (3.5, 12, .4)], [(0, 0, 1.4), (1.5, 0, .4), (2, 5, .4), (2.5, 7, .9), (3.5, 0, .4)]][bi]
                for b, (root, q) in enumerate(ch):
                    low = root - 24 if root > 54 else root - 12
                    for x, o, d in pat:
                        if o in (10, 5) and q == "M": o = 9 if o == 10 else 4
                        s.n("b", low + o, b * 4 + x + r.uniform(0, .01), d, r.randint(96, 112))
                save(render(s, beats, loop=True, wet=.03), OUT / f"stems/{kit}_p{pi}b{bi}.ogg", rate="48k", level=.12)
                entry["bass"].append(f"{kit}_p{pi}b{bi}")
            for ki, prg in enumerate(K["keys"]):
                r = random.Random(f"{kit}k{pi}{ki}")
                s = Score(K["bpm"], [("k", prg, 100, 44 + ki * 34)])
                sus = prg in (PAD, STR, CHOIR, HORN)
                for b, (root, q) in enumerate(ch):
                    tones = [root + x for x in QUAL[q]] + ([root + (10 if q != "M" else 11)] if prg in (EP, PAD) else [])
                    tones = [x - 12 if x > 72 else x for x in tones]
                    for x, d in ([(0, 3.8)] if sus else [[(0, .9), (1.5, .4), (2.5, .9)], [(.5, .3), (1.5, .3), (2.25, .3), (3.5, .3)]][ki]):
                        for p in tones:
                            s.n("k", p, b * 4 + x + r.uniform(0, .015), d, r.randint(70, 88))
                save(render(s, beats, loop=True, wet=.2), OUT / f"stems/{kit}_p{pi}k{ki}.ogg", level=.09)
                entry["keys"].append(f"{kit}_p{pi}k{ki}")
            for li, prg in enumerate(K["lead"]):
                r = random.Random(f"{kit}l{pi}{li}")
                s = Score(K["bpm"], [("l", prg, 108, [70, 54, 82, 46][li]), ("h", prg, 78, [46, 80, 50, 84][li])])
                pool = [K["key"] + o + x for o in (0, 12) for x in PENTA[K["mode"]]]
                rhythm = [[(0, .5), (.75, .5), (1.5, 1)], [(0, .25), (.5, .25), (1, .5), (2, 1), (3.5, .5)], [(1, .5), (1.5, .5), (2.5, 1)], [(0, 1.5), (2, .5), (2.75, .75)]]
                call, ans = r.sample(rhythm, 2)
                idx = r.randint(3, 6)
                motif = []
                for x, d in call:
                    idx = max(1, min(len(pool) - 2, idx + r.choice([-2, -1, 1, 2]))); motif.append((x, d, pool[idx]))
                for b, (root, q) in enumerate(ch):
                    if b % 4 == 3 and li % 2: continue
                    tones = {(root + x) % 12 for x in QUAL[q]}
                    line = motif if b % 2 == 0 else [(x, d, pool[max(1, min(len(pool) - 2, idx + r.choice([-2, -1, 0, 1, 2])))]) for x, d in ans]
                    for k, (x, d, p) in enumerate(line):
                        if k == len(line) - 1: p = min(range(p - 4, p + 5), key=lambda y: (0 if y % 12 in tones else 9) + abs(y - p))
                        s.n("l", p, b * 4 + x, d * .9, r.randint(92, 110))
                        if K["use"] == "band" or li == 1:
                            h = min(range(p - 7, p - 2), key=lambda y: 0 if y % 12 in tones else 3)
                            s.n("h", h, b * 4 + x, d * .85, 80)
                save(render(s, beats, loop=True, wet=.26), OUT / f"stems/{kit}_p{pi}l{li}.ogg", level=.1)
                entry["lead"].append(f"{kit}_p{pi}l{li}")
            info["progs"].append(entry)
        index[kit] = info
        print(kit, "done", flush=True)
    return index


def themes():
    """Booth intros and beds: a bright one for midweek, a big one for the weekend, one for the tournament."""
    out = {}
    spec = {
        "midweek": (118, 57, "M", "funk", [(0, "M"), (5, "M"), (9, "m"), (7, "M")] * 2, (BRASS, STR, PBASS)),
        "weekend": (132, 55, "m", "tenor", [(0, "m"), (8, "M"), (3, "M"), (10, "M")] * 2, (TPT, STR, SYNB)),
        "tournament": (124, 53, "M", "march", [(0, "M"), (9, "m"), (5, "M"), (7, "7"), (0, "M"), (10, "M"), (5, "M"), (7, "7")], (HORN, STR, TUBA)),
        "studio": (100, 57, "m", "four", [(0, "m"), (3, "M"), (8, "M"), (10, "M")] * 2, (VIBE, PAD, SYNB)),
    }
    for name, (bpm, key, mode, feel, prog, (lead, pad, bass)) in spec.items():
        r = random.Random(name)
        s = Score(bpm, [("l", lead, 118, 60), ("h", TBN if name != "studio" else EP, 92, 78), ("p", pad, 86, 64), ("b", bass, 116, 64), ("t", TIMP, 100, 50)])
        hook = {"midweek": [(0, .5, 7), (.5, .5, 9), (1, 1, 12), (2, .5, 9), (2.5, 1.5, 7)], "weekend": [(0, .75, 12), (.75, .25, 12), (1, .5, 15), (1.5, .5, 14), (2, 2, 12)], "tournament": [(0, 1, 0), (1, 1, 7), (2, .75, 12), (2.75, .25, 11), (3, 1, 9)], "studio": [(0, .5, 12), (1.5, .5, 15), (2.5, 1, 10)]}[name]
        for b, (o, q) in enumerate(prog):
            root = key + o - (12 if o > 7 else 0)
            tones = {(root + x) % 12 for x in QUAL[q]}
            for x, d, iv in hook:
                p = key + iv + (12 if b in (4, 5) and name != "studio" else 0) + (r.choice([-2, 0, 2]) if b % 2 else 0)
                p = min(range(p - 3, p + 4), key=lambda y: (0 if y % 12 in tones else 3) + abs(y - p))
                s.n("l", p, b * 4 + x, d * .9, 108); s.n("h", p - 12 + (0 if p % 12 in tones else 1), b * 4 + x, d * .85, 88)
            for x in QUAL[q]: s.n("p", root + x, b * 4, 3.9, 74); s.n("p", root + x - 12, b * 4, 3.9, 62)
            for k in range(8): s.n("b", root - 24 if root > 54 else root - 12, b * 4 + k / 2, .4, 100 if k % 2 == 0 else 84)
            if name == "tournament": s.n("t", root - 24 if root > 54 else root - 12, b * 4, 1, 108); s.n("t", root - 24 if root > 54 else root - 12, b * 4 + 3.5, .4, 96)
            groove(s, feel, b, r, fill=b == 7, v=.9)
        out[name] = {"sec": save(render(s, 32, loop=True, wet=.2), OUT / f"theme_{name}.ogg", rate="80k", level=.13)}
    return out


def fights(limit=None):
    teams = json.loads((ROOT / "src/data/teams365.json").read_text())["teams"]
    out = {}
    for t in teams[:limit]:
        a, info = fight_song(t)
        info["sec"] = save(a, OUT / f"fight/{t['id']}.ogg", rate="52k", level=.15)
        out[t["id"]] = info
    return out


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    idx_path = OUT / "music.json"
    OUT.mkdir(parents=True, exist_ok=True)
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {}
    if what in ("stems", "all"): idx["kits"] = stems()
    if what in ("themes", "all"): idx["themes"] = themes()
    if what in ("fight", "all"): idx["fight"] = {str(k): v["sec"] for k, v in fights().items()}
    if what == "sample": print(fights(2))
    idx_path.write_text(json.dumps(idx, separators=(",", ":")))

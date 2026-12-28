"""Records every announcer line with Kokoro (Apache 2.0, runs offline) and packs the clips.

    python audio/build_voice.py record [--shard 1/4] [--only lines|names|schools|numbers]
    python audio/build_voice.py pack

Clips are cached by a hash of text, voice and delivery, so only new or changed lines are recorded.
A pack is many small Ogg Opus files end to end in one download, with a byte index in manifest.json.
Unlike a decoded sprite it costs almost no memory, and the page can range-request single names.
"""
import argparse, hashlib, io, json, os, re, subprocess, sys
from pathlib import Path
import numpy as np
from pronounce import all_surnames, load_overrides, respell

HERE = Path(__file__).parent
ROOT = HERE.parent
CACHE = Path(os.environ.get("AUDIO_CACHE", HERE / ".cache"))
MODELS = Path(os.environ.get("AUDIO_MODELS", HERE / ".models"))
OUT = ROOT / "public/audio/voice"
VERSION = "v3"
SR = 24000

# Voices are stock Kokoro presets or blends of two of them.
VOICES = {
    "MIDWEEK.pbp": "am_michael", "MIDWEEK.color": "am_puck", "MIDWEEK.sideline": "af_bella",
    "WEEKEND.pbp": "am_fenrir", "WEEKEND.color": "af_heart",
    "pa": "am_onyx*0.6+am_michael*0.4", "studio": "af_sarah*0.5+af_heart*0.5",
    "radio.host": "am_michael*0.5+am_adam*0.5", "radio.caller": "am_puck*0.4+am_santa*0.6", "radio.coach": "am_onyx*0.5+am_eric*0.5",
    "radio_es.host": "em_alex", "radio_es.caller": "em_santa", "radio_es.coach": "em_alex*0.5+em_santa*0.5",
    "radio_fr.host": "ff_siwis", "radio_fr.caller": "ff_siwis", "radio_fr.coach": "ff_siwis",
    "radio_pt.host": "pm_alex", "radio_pt.caller": "pm_santa", "radio_pt.coach": "pm_alex*0.5+pm_santa*0.5",
}
LANG = {"radio_es": "es", "radio_fr": "fr-fr", "radio_pt": "pt-br"}
# Delivery: speed, pitch, loudness, and the pause a "..." is worth in seconds.
EMOTION = {
    "CALM": (1.0, 1.0, 0.9, 0.24), "ANALYTICAL": (1.06, 0.99, 0.92, 0.2), "LIVE": (1.14, 1.02, 1.0, 0.16),
    "HYPE": (1.2, 1.06, 1.1, 0.2), "BUZZER_BEATER": (1.24, 1.1, 1.2, 0.34), "UPSET_SHOCK": (1.18, 1.09, 1.15, 0.3), "HUSHED": (0.94, 0.98, 0.8, 0.3),
}
BY_CATEGORY = {
    "CLUTCH_MAKE": "BUZZER_BEATER", "BUZZER": "BUZZER_BEATER", "FINAL_UPSET": "UPSET_SHOCK", "FINAL_CLOSE": "HYPE", "UPSET": "HYPE", "N_DUNK": "HYPE", "DUNK": "HYPE",
    "RUN": "HYPE", "LEADCHANGE": "HYPE", "TIE": "HYPE", "CRUNCH": "HYPE", "OT": "HYPE", "N_BLOCK": "HYPE", "FOULS_5": "HYPE", "T_RUN": "HYPE",
    "INJURY": "HUSHED", "INTRO": "CALM", "HALF": "CALM", "SECOND": "CALM", "TIMEOUT": "ANALYTICAL", "GENERAL": "ANALYTICAL", "FOULTROUBLE": "ANALYTICAL", "BLOWOUT": "CALM", "HUDDLE": "CALM", "ATMOSPHERE": "CALM",
}
KEEP_CAPS = {"I", "A", "N", "T"}


def emotion(role: str, cat: str) -> str:
    if cat in BY_CATEGORY:
        return BY_CATEGORY[cat]
    return {"pbp": "LIVE", "color": "ANALYTICAL", "sideline": "CALM", "pa": "CALM", "studio": "CALM"}.get(role, "ANALYTICAL")


def spoken_school(name: str) -> str:
    fixed = {"UConn": "Yoo-con", "UTEP": "You-tep", "UMass": "You-mass", "UMass Lowell": "You-mass Lowell", "Gonzaga": "Gon-zag-uh", "Xavier": "Zay-vyer", "Marquette": "Mar-ket", "Louisville": "Loo-uh-vul", "Hawai'i": "Huh-why-ee", "Le Moyne": "Luh Moin", "UNLV": "U N L V", "SMU": "S M U", "Creighton": "Cray-ton", "Butler": "Butler", "Queens": "Queens", "Canisius": "Kuh-nee-shus", "Boise State": "Boy-see State", "Texas A&M": "Texas A and M", "DePaul": "Duh-Paul", "Bucknell": "Buck-nell", "Drake": "Drake"}
    if name in fixed:
        return fixed[name]
    for a, b in {"(OH)": "Ohio", "(FL)": "Florida", "(PA)": "Pennsylvania", "(NY)": "New York", "(MN)": "Minnesota", "(MD)": "Maryland", "(IN)": "Indiana"}.items():
        name = name.replace(a, b)
    out = []
    for w in re.sub(r"\(([^)]+)\)", r"\1", name).replace("&", " and ").replace("St.", "Saint").split():
        out.append(" ".join(w) if re.fullmatch(r"[A-Z]{2,5}", w) and w not in ("UTEP",) else w)
    return " ".join(out).replace(" and ", " and ")


def jobs(only: str | None = None) -> list[dict]:
    js: list[dict] = []
    def add(pack, group, idx, text, voice, emo, fx="", lang="en-us", show=None):
        js.append(dict(pack=pack, group=group, idx=idx, text=text, voice=VOICES[voice], emo=emo, fx=fx, lang=lang, show=show or text))
    def lines(name):
        return json.loads((HERE / f"lines_{name}.json").read_text())
    if only in (None, "lines"):
        for booth in ("midweek", "weekend"):
            B = booth.upper()
            for role, cats in lines(booth).items():
                for cat, ls in cats.items():
                    for i, t in enumerate(ls):
                        add(booth, f"{role}.{cat}", i, t, f"{B}.{role}", emotion(role, cat))
        sh = lines("shared")
        for role in ("pa", "studio"):
            for cat, ls in sh[role].items():
                for i, t in enumerate(ls):
                    add("shared", f"{role}.{cat}", i, t, role, "CALM", fx="pa" if role == "pa" else "")
        for show in ("radio", "radio_es", "radio_fr", "radio_pt"):
            for role, cats in sh[show].items():
                for cat, ls in cats.items():
                    for i, t in enumerate(ls):
                        fx = "phone" if role == "caller" else "room" if role == "coach" else ""
                        if show == "radio_fr" and role != "host":
                            fx += "+low" if role == "coach" else "+high"
                        add("shared", f"{show}.{role}.{cat}", i, t, f"{show}.{role}", "HYPE" if role == "caller" and cat in ("GREAT", "BAD") else "ANALYTICAL", fx=fx, lang=LANG.get(show, "en-us"))
    teams = json.loads((ROOT / "src/data/teams365.json").read_text())["teams"]
    if only in (None, "schools"):
        for t in teams:
            for booth in ("midweek", "weekend"):
                add(booth, "school", t["id"], spoken_school(t["name"]) + ",", f"{booth.upper()}.pbp", "LIVE", show=t["name"])
            add("shared", "school", t["id"], spoken_school(t["name"]) + ".", "studio", "CALM", show=t["name"])
    if only in (None, "numbers"):
        for n in range(0, 126):
            for booth in ("midweek", "weekend"):
                add(booth, "num", n, f"{n},", f"{booth.upper()}.pbp", "LIVE", show=str(n))
                add(booth, "to", n, f"to {n}.", f"{booth.upper()}.pbp", "LIVE", show=f"to {n}")
    if only in (None, "names"):
        over = load_overrides()
        for n in all_surnames():
            for booth in ("midweek", "weekend"):
                add(f"names_{booth}", "name", n, respell(n, over) + ",", f"{booth.upper()}.pbp", "LIVE", show=n)
    for j in js:
        j["key"] = hashlib.sha1("|".join([VERSION, j["text"], j["voice"], j["emo"], j["fx"], j["lang"]]).encode()).hexdigest()[:16]
    return js


# ------------------------------------------------------------------ recording
def say_caps(text: str) -> str:
    """Shouted words are spelled in capitals on the page; the voice model wants normal case."""
    return re.sub(r"\b[A-Z][A-Z']+\b", lambda m: m.group(0).capitalize(), text) if not re.search(r"\b[A-Z] [A-Z]\b", text) else text


def trim(a: np.ndarray, pad=0.02) -> np.ndarray:
    lvl = np.abs(a)
    on = np.nonzero(lvl > max(0.004, lvl.max() * 0.012))[0]
    if not len(on):
        return a
    p = int(SR * pad)
    return a[max(0, on[0] - p): on[-1] + p * 2]


def resample(a: np.ndarray, factor: float) -> np.ndarray:
    if abs(factor - 1) < 1e-3:
        return a
    x = np.arange(0, len(a) - 1, factor)
    return np.interp(x, np.arange(len(a)), a).astype(np.float32)


class Studio:
    def __init__(self):
        from kokoro_onnx import Kokoro
        fetch_models()
        self.k = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))
        self.mix: dict[str, np.ndarray] = {}

    def voice(self, spec: str) -> np.ndarray:
        if spec not in self.mix:
            v = 0
            for part in spec.split("+"):
                name, _, w = part.partition("*")
                v = v + self.k.get_voice_style(name) * float(w or 1)
            self.mix[spec] = v
        return self.mix[spec]

    def speak(self, text: str, voice: str, emo: str, fx="", lang="en-us") -> np.ndarray:
        speed, pitch, gain, gap = EMOTION[emo]
        if "low" in fx:
            pitch *= 0.88
        if "high" in fx:
            pitch *= 1.07
        out = []
        for i, piece in enumerate(p.strip() for p in say_caps(text).split("...")):
            if not re.search(r"\w", piece):
                continue
            if out:
                out.append(np.zeros(int(SR * gap), np.float32))
            a, _ = self.k.create(piece, voice=self.voice(voice), speed=min(2.0, speed / pitch), lang=lang)
            out.append(trim(resample(np.asarray(a, np.float32), pitch)))
        a = np.concatenate(out) if out else np.zeros(SR // 10, np.float32)
        rms = np.sqrt(np.mean(a[np.abs(a) > 0.01] ** 2)) if np.any(np.abs(a) > 0.01) else 0.1
        a = np.tanh(a * (0.13 * gain / rms) * 1.1) / 1.1
        return a


FILTERS = {"phone": "highpass=f=320,lowpass=f=3100,acompressor=threshold=-18dB:ratio=6:makeup=4dB,volume=1.2", "room": "aecho=0.85:0.5:23|41:0.22|0.14,lowpass=f=7000", "pa": "highpass=f=180,lowpass=f=5200,acompressor=threshold=-20dB:ratio=5:makeup=5dB"}


def encode(a: np.ndarray, fx: str, path: Path, rate="30k"):
    af = ",".join(FILTERS[f] for f in fx.split("+") if f in FILTERS)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-"] + (["-af", af] if af else []) + ["-c:a", "libopus", "-b:a", rate, "-application", "voip" if not af else "audio", "-f", "ogg", str(path)]
    subprocess.run(cmd, input=a.astype("<f4").tobytes(), check=True)


def fetch_models():
    MODELS.mkdir(parents=True, exist_ok=True)
    base = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
    for f in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
        if not (MODELS / f).exists():
            print("downloading", f, flush=True)
            subprocess.run(["curl", "-fsSL", "-o", str(MODELS / f) + ".part", base + f], check=True)
            (MODELS / (f + ".part")).rename(MODELS / f)


def record(shard: str, only: str | None):
    CACHE.mkdir(parents=True, exist_ok=True)
    i, n = (int(x) for x in shard.split("/"))
    todo = {j["key"]: j for j in jobs(only)}
    mine = [j for k, j in sorted(todo.items(), key=lambda kv: kv[0]) if int(k[:8], 16) % n == i - 1 and not (CACHE / f"{k}.ogg").exists()] if n > 1 else [j for k, j in todo.items() if not (CACHE / f"{k}.ogg").exists()]
    print(f"{len(mine)} clips to record in shard {shard}, {len(todo)} in all", flush=True)
    if not mine:
        return
    st = Studio()
    for c, j in enumerate(mine):
        tmp = CACHE / f"{j['key']}.tmp"
        encode(st.speak(j["text"], j["voice"], j["emo"], j["fx"], j["lang"]), j["fx"], tmp)
        tmp.rename(CACHE / f"{j['key']}.ogg")
        if c % 100 == 0:
            print(f"{c}/{len(mine)}", flush=True)


def seconds(b: bytes) -> float:
    """Opus granule position of the last Ogg page, less pre-skip."""
    i = b.rfind(b"OggS")
    pre = int.from_bytes(b[b.find(b"OpusHead") + 10: b.find(b"OpusHead") + 12], "little")
    return round((int.from_bytes(b[i + 6: i + 14], "little") - pre) / 48000, 2)


def pack():
    OUT.mkdir(parents=True, exist_ok=True)
    packs: dict[str, bytearray] = {}
    index: dict[str, dict] = {}
    missing = 0
    for j in jobs():
        f = CACHE / f"{j['key']}.ogg"
        if not f.exists():
            missing += 1
            continue
        b = f.read_bytes()
        p = packs.setdefault(j["pack"], bytearray())
        g = index.setdefault(j["pack"], {}).setdefault(j["group"], {})
        row = [len(p), len(b), seconds(b)]
        if j["group"] not in ("name", "num", "to", "school"):
            row.append(j["show"])
        g[str(j["idx"])] = row
        p.extend(b)
    for name, data in packs.items():
        (OUT / f"{name}.pack").write_bytes(data)
    (OUT / "manifest.json").write_text(json.dumps({"version": 1, "packs": {k: {"bytes": len(packs[k]), "clips": v} for k, v in index.items() if not k.startswith("names_")}}, ensure_ascii=False, separators=(",", ":")))
    for k, v in index.items():
        if k.startswith("names_"):
            (OUT / f"{k}.json").write_text(json.dumps({n: r[:3] for n, r in v["name"].items()}, ensure_ascii=False, separators=(",", ":")))
    print({k: f"{len(v) / 1e6:.2f} MB" for k, v in packs.items()}, "missing", missing)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["record", "pack", "count"])
    ap.add_argument("--shard", default="1/1")
    ap.add_argument("--only", choices=["lines", "names", "schools", "numbers"])
    a = ap.parse_args()
    if a.cmd == "record":
        record(a.shard, a.only)
    elif a.cmd == "pack":
        pack()
    else:
        js = jobs(a.only)
        print(len(js), "clips,", len({j["key"] for j in js}), "unique")

"""Speech for the live server. Same voices and delivery settings as the recorded packs in audio/build_voice.py."""
import asyncio, base64, io, re, sys, wave
from pathlib import Path

import numpy as np

AUDIO = Path(__file__).resolve().parent.parent / "audio"
sys.path.insert(0, str(AUDIO))
import build_voice as bv  # noqa: E402
from pronounce import all_surnames, load_overrides, respell  # noqa: E402

RATE = bv.SR


class Voices:
    """One Kokoro model shared by every request. Sentences are spoken one at a time so the CPU stays free for the next."""

    def __init__(self):
        self.studio: bv.Studio | None = None
        self.gate = asyncio.Semaphore(1)
        over = load_overrides()
        spelled = {n: respell(n, over) for n in all_surnames()}
        self.spell = {n: s for n, s in spelled.items() if s != n and len(n) > 2}

    def load(self):
        self.studio = bv.Studio()
        self.studio.speak("Ready.", "am_michael", "CALM")

    def say_as(self, text: str) -> str:
        """Swaps surnames for spellings the model reads correctly."""
        return re.sub(r"[A-Z][\w'’-]+", lambda m: self.spell.get(m.group(0), m.group(0)), text)

    def _speak(self, text, voice, emotion, lang, fx):
        a = self.studio.speak(self.say_as(text) if lang == "en-us" else text, voice, emotion if emotion in bv.EMOTION else "ANALYTICAL", fx, lang)
        return band(a, 320, 3100) if "phone" in fx else band(a, 60, 7000) if "room" in fx else a

    async def speak(self, text: str, voice: str, emotion="ANALYTICAL", lang="en-us", fx="") -> np.ndarray:
        async with self.gate:
            return await asyncio.to_thread(self._speak, text, voice, emotion, lang, fx)


def band(a: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """Keeps only what a phone line, or a hallway, would carry."""
    f = np.fft.rfft(a)
    hz = np.fft.rfftfreq(len(a), 1 / RATE)
    f *= 1 / (1 + np.exp(-(hz - lo) / 40)) * 1 / (1 + np.exp((hz - hi) / 250))
    return np.fft.irfft(f, len(a)).astype(np.float32)


def wav64(a: np.ndarray) -> str:
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(a, -1, 1) * 32767).astype("<i2").tobytes())
    return base64.b64encode(b.getvalue()).decode()


class Reel:
    """Joins sentences with gaps and remembers when each one starts."""

    def __init__(self):
        self.parts: list[np.ndarray] = []
        self.n = 0

    @property
    def now(self) -> float:
        return round(self.n / RATE, 2)

    def add(self, a: np.ndarray, gap=0.35) -> tuple[float, float]:
        at = self.now
        pad = np.zeros(int(RATE * gap), np.float32)
        self.parts += [a, pad]
        self.n += len(a) + len(pad)
        return at, round((len(a) + len(pad)) / RATE, 2)

    def base64(self) -> str:
        return wav64(np.concatenate(self.parts) if self.parts else np.zeros(RATE // 10, np.float32))

"""Writes new lines. Uses Gemini when GEMINI_API_KEY is set, or a local Ollama model when OLLAMA_MODEL is set.

With neither, the server speaks the lines the page already wrote, which are also new every time.
"""
import hashlib, json, os, re
from pathlib import Path

import httpx

STATE = Path(__file__).resolve().parent / ".state"
RULES = """You write short spoken lines for a fictional broadcast inside a college basketball video game.
Use only the facts in the JSON you are given. Never invent a stat, score, injury, quote or event.
The players may share names with real people. Talk only about what happened on the court. Say nothing about anyone's private life, character, health, money or family, and never put words in a player's mouth.
Sound like people talking. Contractions, short sentences, no lists, no hashtags, no stage directions, no markup. Write numbers the way they are spoken.
Do not use a real broadcaster's name, network or catchphrase."""


class Writer:
    def __init__(self):
        self.gemini = os.environ.get("GEMINI_API_KEY", "").strip()
        self.model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
        self.ollama = os.environ.get("OLLAMA_MODEL", "").strip()
        self.host = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
        if "://" not in self.host:
            self.host = "http://" + self.host
        self.http = httpx.AsyncClient(timeout=30)
        STATE.mkdir(exist_ok=True)
        self.file = STATE / "spoken.txt"
        self.seen = set(self.file.read_text().split()) if self.file.exists() else set()

    @property
    def name(self) -> str:
        return f"Writing with {self.model}." if self.gemini else f"Writing with {self.ollama} on this computer." if self.ollama else "Voicing lines the game writes."

    @property
    def on(self) -> bool:
        return bool(self.gemini or self.ollama)

    # ------------------------------------------------------------ no repeats
    @staticmethod
    def key(line: str) -> str:
        return hashlib.sha1(re.sub(r"[^a-z0-9 ]", "", line.lower()).encode()).hexdigest()[:12]

    def fresh(self, line: str) -> bool:
        """True the first time a line is offered, on any day, in any career."""
        k = self.key(line)
        if k in self.seen:
            return False
        self.seen.add(k)
        with self.file.open("a") as f:
            f.write(k + "\n")
        return True

    # --------------------------------------------------------------- writing
    async def write(self, ask: str, facts: dict, shape: dict, timeout=4.0) -> dict | None:
        """Returns JSON in the given shape, or None if no model is set, it is late, or the reply is not usable."""
        if not self.on:
            return None
        prompt = f"{ask}\n\nFacts:\n{json.dumps(facts, ensure_ascii=False)}"
        try:
            if self.gemini:
                r = await self.http.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
                    headers={"x-goog-api-key": self.gemini},
                    json={"systemInstruction": {"parts": [{"text": RULES}]}, "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                          "generationConfig": {"responseMimeType": "application/json", "responseJsonSchema": shape, "temperature": 1.0}},
                    timeout=timeout)
                r.raise_for_status()
                text = "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])
            else:
                r = await self.http.post(f"{self.host}/api/chat", json={"model": self.ollama, "stream": False, "format": shape, "options": {"temperature": 1.0},
                                         "messages": [{"role": "system", "content": RULES}, {"role": "user", "content": prompt}]}, timeout=timeout * 2)
                r.raise_for_status()
                text = r.json()["message"]["content"]
            return json.loads(text)
        except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError) as e:
            # The key travels in a header, so the message is safe to print.
            print(f"writer: {type(e).__name__}, using the game's own line")
            return None


def clean(line: object, longest=240) -> str:
    """Strips markup a model may add. Returns nothing if the line is unusable."""
    s = re.sub(r"<[^>]*>|[*_#`\[\]{}]", "", str(line or "")).replace("\u2014", ", ").replace("\u2013", " to ")
    s = re.sub(r"\s+", " ", s).strip().strip('"')
    return s if 2 < len(s) <= longest else ""

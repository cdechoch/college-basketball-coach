"""Builds the building: a seamless murmur, cheers, groans and chants, all from layered synthetic voices and shaped noise.

    python audio/build_crowd.py        writes public/audio/crowd/*.ogg and crowd.json
"""
import json, sys
from pathlib import Path
import numpy as np
from build_voice import ROOT, SR, Studio, encode, resample

OUT = ROOT / "public/audio/crowd"
rng = np.random.default_rng(2027)
VOX = ["am_michael", "am_puck", "am_fenrir", "am_onyx", "am_liam", "am_eric", "am_adam", "af_heart", "af_bella", "af_sarah", "af_nova", "af_kore"]
BABBLE = ["Did you see the traffic getting in here tonight, it was unbelievable", "No I think they have to go to the bench earlier than that", "Hey can you pass that down this way please", "He has been playing hurt since the middle of January", "Two waters and a pretzel and whatever she is having", "We had these same seats back when my dad was a student here", "Come on, that was all ball, that was all ball", "I told you they would go zone, I told you", "Look at the replay, look at his foot", "What time does the parking garage close"]


def band(a, lo, hi):
    F = np.fft.rfft(a); f = np.fft.rfftfreq(len(a), 1 / SR)
    m = 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4)
    return np.fft.irfft(F * m, len(a)).astype(np.float32)


def noise(n):
    w = rng.standard_normal(n); F = np.fft.rfft(w); f = np.fft.rfftfreq(n, 1 / SR)
    return np.fft.irfft(F / np.sqrt(np.maximum(f, 30)), n).astype(np.float32)


def norm(a, level):
    return np.tanh(a * level / (np.sqrt(np.mean(a ** 2)) + 1e-9)).astype(np.float32)


def layer(takes, n, copies, spread, lo=.86, hi=1.16, wrap=False):
    out = np.zeros(n + SR * 8, np.float32)
    for _ in range(copies):
        a = resample(takes[rng.integers(len(takes))], rng.uniform(lo, hi)) * rng.uniform(.3, 1)
        at = int(rng.uniform(0, spread) * SR)
        out[at: at + len(a)] += a[: max(0, len(out) - at)]
    if wrap:
        out[: SR * 8] += out[n: n + SR * 8]
    return out[:n]


def hall(a, sec=1.4, wet=.5):
    n = int(sec * SR); ir = rng.standard_normal(n) * np.exp(-np.linspace(0, 6, n)); ir = band(ir.astype(np.float32), 200, 3800); ir /= np.sqrt((ir ** 2).sum())
    N = 1 << int(np.ceil(np.log2(len(a) + n)))
    y = np.fft.irfft(np.fft.rfft(a, N) * np.fft.rfft(ir, N), N)[: len(a) + n]
    b = np.zeros(len(a) + n, np.float32); b[: len(a)] = a
    return b * (1 - wet) + y * wet


def claps(n, times, people=70):
    out = np.zeros(n, np.float32)
    for t in times:
        for _ in range(people):
            k = int((t + rng.normal(0, .022)) * SR); d = int(.03 * SR)
            if 0 <= k < n - d: out[k: k + d] += rng.standard_normal(d) * np.exp(-np.linspace(0, 7, d)) * rng.uniform(.3, 1)
    return band(out, 700, 5200)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    st = Studio(); idx = {}
    take = lambda text, emo="HYPE", voices=VOX: [st.speak(text, v, emo) for v in voices]
    def put(name, a, rate="48k"):
        encode(a, "", OUT / f"{name}.ogg", rate); idx[name] = round(len(a) / SR, 3); print(name, idx[name], flush=True)
    # Murmur: about ninety people talking over each other, under a broad hush. Ends meet, so it loops.
    n = 24 * SR; talk = [t for line, v in zip(BABBLE * 2, VOX + VOX[::-1]) for t in [st.speak(line, v, "LIVE")]]
    bed = band(layer(talk, n, 170, 24, wrap=True), 180, 1900)
    hush = noise(n); hush = hush * (1 + .25 * np.sin(np.arange(n) / n * 2 * np.pi * 3)); k = SR; w = np.linspace(0, 1, k); hush[:k] = hush[:k] * np.sqrt(w) + noise(n)[:k] * 0 + hush[-k:] * np.sqrt(1 - w)
    put("murmur", norm(norm(bed, .12) + band(norm(hush, .06), 160, 2600), .11))
    yeah, woo, oh, boo = take("Yeah!"), take("Woooo!"), take("Ohhhh!"), take("Boooo!", "CALM")
    for i in range(4):  # cheers, each one a different crowd
        n = int(SR * (2.6 + i * .5)); env = np.minimum(1, np.arange(n) / (SR * .12)) * np.exp(-np.maximum(0, np.arange(n) / SR - .7) * (1.5 - i * .2))
        a = layer(yeah + woo, n, 150 + i * 60, .5 + i * .35) + band(noise(n), 500, 3000) * .9
        put(f"cheer{i}", norm(hall(a * env, 1.2, .35), .2))
    for i in range(3):
        n = int(SR * 1.9); env = np.minimum(1, np.arange(n) / (SR * .2)) * np.exp(-np.maximum(0, np.arange(n) / SR - .8) * 2.2)
        put(f"groan{i}", norm(hall(layer(oh, n, 110, .3, .72, .96) * env, 1.1, .4), .15))
    n = int(SR * 3); put("boo0", norm(hall(layer(boo, n, 120, .9, .8, 1.05), 1.0, .35), .13))
    dee, fence, lets, go = take("Dee!"), take("Fence!"), take("Let's!"), take("Go!")
    def chant(bpm, words, clap_at, bars, name):
        b = 60 / bpm; n = int(bars * 4 * b * SR); a = np.zeros(n + SR, np.float32)
        for bar in range(bars):
            for beat, w in words:
                at = int((bar * 4 + beat) * b * SR); x = layer(w, int(SR * .75), 90, .055, .84, 1.1); a[at: at + len(x)] += x[: len(a) - at]
        c = claps(n + SR, [(bar * 4 + k) * b for bar in range(bars) for k in clap_at])
        put(name, norm(hall(norm(a, .16) + norm(c, .07), 1.0, .3)[:n + SR // 2], .17))
    chant(112, [(0, dee), (1, fence)], [2, 3], 4, "chant_defense")
    chant(120, [(0, lets), (1, go)], [2, 2.5, 3], 4, "chant_letsgo")
    chant(132, [], [0, 1, 1.5, 2, 3, 3.5], 4, "chant_clap")
    (OUT / "crowd.json").write_text(json.dumps(idx, separators=(",", ":")))


if __name__ == "__main__":
    main()

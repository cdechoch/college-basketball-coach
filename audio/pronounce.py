"""Pronunciation dictionary: turns roster surnames into spellings a voice model reads correctly.

    python audio/pronounce.py            writes public/audio/lexicon.json for the live server and the browser

Order of preference: overrides.json (yours), KNOWN (curated), then the ending and opening rules.
"""
import json, re, unicodedata
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parent
KNOWN = {
    "Antetokounmpo": "Ah-deh-toh-koon-boh", "Nguyen": "Win", "Diop": "Jope", "Diallo": "Dee-ah-lo", "Traore": "Trah-or-ay", "Cisse": "See-say",
    "Keita": "Kay-ta", "Camara": "Kah-mah-rah", "Toure": "Too-ray", "Kone": "Koh-nay", "Konate": "Koh-nah-tay", "Fofana": "Foh-fah-nah", "Sow": "Soh",
    "Ndiaye": "En-jai", "N'Diaye": "En-jai", "Ndongo": "En-dong-go", "Mbaye": "Em-bai", "Mbeng": "Em-beng", "Gueye": "Gay", "Niang": "Nyang", "Sarr": "Sar",
    "Okafor": "Oh-ka-for", "Okoro": "Oh-kor-oh", "Okoye": "Oh-koy-ay", "Eze": "Eh-zay", "Nwosu": "Woh-soo", "Nwankwo": "Wahn-kwo", "Adeyemi": "Ah-day-yeh-me",
    "Balogun": "Bah-lo-goon", "Osei": "Oh-say", "Achebe": "Ah-chay-bay", "Uche": "Oo-chay", "Onyema": "On-yay-ma", "Onyenso": "On-yen-so", "Ighodaro": "Ee-go-dah-ro",
    "Saunders": "Sawn-ders", "Beauchamp": "Beech-um", "Hebert": "Ay-bear", "Benoit": "Ben-wah", "Dubois": "Doo-bwah", "Thibodeaux": "Tib-uh-doe",
    "Zukauskas": "Zhoo-kow-skas", "Balciunas": "Bal-chew-nas", "Kazlauskas": "Kaz-low-skas", "Petrauskas": "Pe-trow-skas", "Stonkus": "Ston-kus",
    "Jokic": "Yo-kitch", "Doncic": "Don-chitch", "Papas": "Pah-pas", "Georgiou": "Yor-yee-oo", "Vlachos": "Vlah-hos", "Mc": "Mick",
    "Gonzalez": "Gon-zah-les", "Jimenez": "He-men-ez", "Nunez": "Noon-yez", "Munoz": "Moon-yohz", "Ortega": "Or-tay-ga", "Ibarra": "Ee-bar-ra",
    "Schreiber": "Shry-ber", "Koehler": "Kay-ler", "Boeheim": "Bay-hime", "Schmidt": "Shmit", "Stiemke": "Steem-key", "Watford": "Wat-ferd",
}
ENDINGS = [
    (r"ovic$", "oh-vitch"), (r"evic$", "eh-vitch"), (r"avic$", "ah-vitch"), (r"ic$", "itch"), (r"ewski$", "eff-skee"), (r"owski$", "off-skee"), (r"owicz$", "oh-vitch"),
    (r"czyk$", "chick"), (r"eaux$", "oh"), (r"eau$", "oh"), (r"opoulos$", "op-uh-lus"), (r"idis$", "ee-dis"), (r"vicius$", "vitch-us"), (r"aityte$", "eye-tee-tay"),
    (r"sson$", "son"), (r"stein$", "stine"),
]
OPENINGS = [(r"^Sz", "Sh"), (r"^Cz", "Ch"), (r"^Dj", "J"), (r"^Ng(?=[aeiou])", "En-g"), (r"^Nd(?=[aeiou])", "En-d"), (r"^Mb(?=[aeiou])", "Em-b"), (r"^Mv(?=[aeiou])", "Em-v"), (r"^Nk(?=[aeiou])", "En-k"), (r"^Nz(?=[aeiou])", "En-z"), (r"^Nj(?=[aeiou])", "En-j"), (r"^Xh", "Zh"), (r"^Ts(?=[aeiou])", "S")]


def ascii_fold(s: str) -> str:
    s = s.replace("đ", "dj").replace("Đ", "Dj").replace("ø", "o").replace("ł", "l")
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def surname(full: str) -> str:
    n = re.sub(r"\s+(Jr\.?|Sr\.?|II|III|IV|V)$", "", full.strip())
    return n.split(" ", 1)[1] if " " in n else n


def respell(name: str, overrides: dict | None = None) -> str:
    overrides = overrides if overrides is not None else load_overrides()
    if name in overrides:
        return overrides[name]
    out = []
    for word in re.split(r"[\s-]+", name):
        clean = ascii_fold(word).replace("’", "'")
        if word in overrides or clean in KNOWN:
            out.append(overrides.get(word, KNOWN.get(clean, clean)))
            continue
        s = clean
        for pat, rep in ENDINGS:
            if re.search(pat, s) and len(s) > 4:
                stem = re.sub(pat, "", s)
                s = f"{stem}-{rep}" if len(stem) > 1 else stem + rep
                break
        for pat, rep in OPENINGS:
            if re.search(pat, s):
                s = re.sub(pat, rep, s)
                break
        out.append(s)
    return " ".join(out)


def load_overrides() -> dict:
    p = HERE / "overrides.json"
    return json.loads(p.read_text()) if p.exists() else {}


def all_surnames() -> list[str]:
    """Every surname on the bundled rosters and recruiting classes, plus every surname the game can generate."""
    names = set()
    for team in json.loads((ROOT / "src/data/rosters.json").read_text())["rosters"]:
        names.update(surname(p[0]) for p in team)
    for cls in json.loads((ROOT / "src/data/recruits.json").read_text())["classes"].values():
        names.update(surname(p[0]) for p in cls)
    src = (ROOT / "src/data/names.ts").read_text()
    names.update(re.search(r"export const LAST = '([^']+)'", src).group(1).split(","))
    for block in re.findall(r"last: \[([^\]]+)\]", src):
        names.update(re.findall(r"'([^']+)'", block))
    return sorted(n for n in names if n)


if __name__ == "__main__":
    over = load_overrides()
    lex = {n: r for n in all_surnames() if (r := respell(n, over)) != n}
    out = ROOT / "public/audio/lexicon.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(lex, ensure_ascii=False, separators=(",", ":"), sort_keys=True))
    print(f"{len(lex)} respellings written to {out}")

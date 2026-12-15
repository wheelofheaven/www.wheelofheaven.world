#!/usr/bin/env python3
"""Link the Bible citations in the three Raëlian canon books to the
Wheel of Heaven translations of the cited verses.

The canon books cite scripture inline as parentheticals, e.g.
"(Genèse, I-1)" / "(Exodus, III-2)" / "（出エジプト記 III-2）". The French
original is parsed for book, chapter and first verse; each translated
language is aligned to it by position (the k-th citation parenthetical in
the translation is the k-th in the French). A link is emitted only when
the cited verse exists in a translated woh book.

Writes data/canon_citations/{book-slug}.json:
    {refId: {lang: [[raw_citation_text, href, title], ...]}}
which library-book.html loads to wrap each citation in a quiet link.
Run after data/library changes; commit the output (CF Pages runs zola only).

Books whose units carry `cites` (citation marks as metadata, founder
ruling 2026-12-12: TBWTT, ETTMTTP) no longer print the marks in their
text. For them each language gets the marks to insert:
    {refId: {lang: {"marks": [{label, href, title, after}, ...],
                    "part_marks": [{label, href, title, after, part}, ...]}}}
`label` is the mark as printed in that language; `after` a piece of the
text that occurs once and ends where the mark stands (null: at the end).
`marks` place it in the unit's whole text; `part_marks` (units with parts,
shown part by part) in the text of the part it belongs to.
"""
import json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIB = ROOT / "data" / "library"
OUT = ROOT / "data" / "canon_citations"
CANON = ["the-book-which-tells-the-truth", "extraterrestrials-took-me-to-their-planet",
         "lets-welcome-the-extraterrestrials"]
LANGS = ["fr", "en", "de", "es", "ru", "ja", "ko", "zh", "zh-Hant", "he"]

# French book names as printed in the canon -> (woh slug, English name)
BOOKS = {
    "genèse": ("genesis-woh", "Genesis"), "exode": ("exodus-woh", "Exodus"),
    "lévitique": ("leviticus-woh", "Leviticus"),
    "nombres": ("numbers-woh", "Numbers"), "deutéronome": ("deuteronomy-woh", "Deuteronomy"),
    "josué": ("joshua-woh", "Joshua"), "juges": ("judges-woh", "Judges"),
    "i samuel": ("1-samuel-woh", "1 Samuel"), "i rois": ("1-kings-woh", "1 Kings"),
    "ii samuel": ("2-samuel-woh", "2 Samuel"),
    "ii rois": ("2-kings-woh", "2 Kings"),
    "job": ("job-woh", "Job"),
    # TBWTT-3:115 "(Rois, XVII-24)" is the widow's son, 1 Kings 17
    "rois": ("1-kings-woh", "1 Kings"),
    "le livre de job": ("job-woh", "Job"), "livre de job": ("job-woh", "Job"),
    "psaumes": ("psalms-woh", "Psalm"), "proverbes": ("proverbs-woh", "Proverbs"),
    "l’ecclésiaste": ("ecclesiastes-woh", "Ecclesiastes"), "l'ecclésiaste": ("ecclesiastes-woh", "Ecclesiastes"),
    "isaïe": ("isaiah-woh", "Isaiah"), "jérémie": ("jeremiah-woh", "Jeremiah"),
    "ezéchiel": ("ezekiel-woh", "Ezekiel"), "ézéchiel": ("ezekiel-woh", "Ezekiel"),
    "daniel": ("daniel-woh", "Daniel"), "amos": ("amos-woh", "Amos"), "jonas": ("jonah-woh", "Jonah"),
    "michée": ("micah-woh", "Micah"),
    "sophonie": ("zephaniah-woh", "Zephaniah"), "zacharie": ("zechariah-woh", "Zechariah"),
    "tobit": ("tobit-woh", "Tobit"),
    "sagesse de salomon": ("wisdom-of-solomon-woh", "Wisdom of Solomon"),
    "la sagesse de salomon": ("wisdom-of-solomon-woh", "Wisdom of Solomon"),
    "matthieu": ("matthew-woh", "Matthew"), "mathieu": ("matthew-woh", "Matthew"),
    "d’après matthieu": ("matthew-woh", "Matthew"), "marc": ("mark-woh", "Mark"),
    "d’après luc": ("luke-woh", "Luke"), "actes des apôtres": ("acts-woh", "Acts"),
    # LWTE-4:90 prints "(I, Thess., V, 1à 3)"
    "i, thess.": ("1-thessalonians-woh", "1 Thessalonians"),
    "apocalypse": ("revelation-woh", "Revelation"), "apocalypse de jean": ("revelation-woh", "Revelation"),
}
# Known misprints in the canon: (refId, chapter as printed) -> chapter meant
CHAPTER_FIXES = {("ETTMTTP-2:72", 27): 37}  # "Ezéchiel XXVII" is Ezekiel 37 (dry bones)

# A citation parenthetical: ASCII or full-width brackets around a short
# string carrying a Roman numeral (all scripts but Hebrew) or a Hebrew
# letter-numeral with geresh (he).
CITE = re.compile(r"[(（]([^()（）]{1,60}?(?:\b[IVXLC]+\b|[\u05d0-\u05ea]{1,2}(?:\u05f4[\u05d0-\u05ea]|[\u05f3'])|[IVXLC]+(?=[-,\s]))[^()（）]{0,60}?)[)）]")
# The English edition of Let's Welcome the Extra-Terrestrials prints its
# citations as "Matthew 13: 5-9." (Arabic numerals, no brackets).
CITE_EN = re.compile(r"(?<![\w’'])((?:[1-3] )?[A-Z][a-z]+(?: [A-Z][a-z]+){0,2} \d{1,3}: ?\d{1,3}(?:[-–]\d{1,3})?)")
EN_BOOKS = {"genesis": "genesis-woh", "exodus": "exodus-woh", "leviticus": "leviticus-woh",
    "numbers": "numbers-woh", "2 samuel": "2-samuel-woh", "micah": "micah-woh", "tobit": "tobit-woh",
    "1 thessalonians": "1-thessalonians-woh",
    "deuteronomy": "deuteronomy-woh", "joshua": "joshua-woh", "judges": "judges-woh",
    "job": "job-woh", "psalms": "psalms-woh", "psalm": "psalms-woh", "proverbs": "proverbs-woh",
    "ecclesiastes": "ecclesiastes-woh", "isaiah": "isaiah-woh", "jeremiah": "jeremiah-woh",
    "ezekiel": "ezekiel-woh", "daniel": "daniel-woh", "amos": "amos-woh", "jonah": "jonah-woh",
    "zephaniah": "zephaniah-woh", "zechariah": "zechariah-woh", "matthew": "matthew-woh",
    "mark": "mark-woh", "luke": "luke-woh", "acts": "acts-woh", "revelation": "revelation-woh"}
EN_PARSE = re.compile(r"^(.+?) (\d{1,3}): ?(\d{1,3})")

def target_en(raw):
    """English-edition citations ("Matthew 13: 5-9") are parsed from their
    own text: that edition sometimes cites a different verse range."""
    m = EN_PARSE.match(raw)
    if not m or m.group(1).lower() not in EN_BOOKS:
        return None
    slug = EN_BOOKS[m.group(1).lower()]
    ch, v = int(m.group(2)), int(m.group(3))
    if (ch, v) not in verses(slug):
        return None
    name = "Psalm" if slug == "psalms-woh" else m.group(1)
    return (f"/library/{slug}/#c{ch}p{v}", f"{name} {ch}:{v} — Wheel of Heaven translation")

FR = re.compile(r"^(?:en\s+)?(.+?)[,\s]+([IVXLC]+)\s*[-,]?\s*(\d+)")
ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}

def roman(s):
    total = 0
    for i, c in enumerate(s):
        v = ROMAN[c]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total

def verses(slug, cache={}):
    if slug not in cache:
        meta = LIB / slug / "_meta.json"
        have = set()
        if meta.exists():
            for ch in json.loads(meta.read_text())["chapterFiles"]:
                d = json.loads((LIB / slug / ch["file"]).read_text())
                for p in d.get("paragraphs", []):
                    have.add((d["n"], p["n"]))
        cache[slug] = have
    return cache[slug]

def target(raw, ref_id):
    m = FR.match(raw.strip())
    if not m:
        return None
    name = m.group(1).strip().lower()
    if name not in BOOKS:
        return None
    slug, en = BOOKS[name]
    ch = roman(m.group(2))
    ch = CHAPTER_FIXES.get((ref_id, ch), ch)
    v = int(m.group(3))
    if (ch, v) not in verses(slug):
        return None
    return (f"/library/{slug}/#c{ch}p{v}", f"{en} {ch}:{v} — Wheel of Heaven translation")

CONTENT = ROOT / "content"

def localize(href, lang):
    """Point at the reader's language version of the woh page when one
    exists (e.g. /de/library/genesis-woh/), else at the English page."""
    slug = href.split("/")[2]
    if lang != "en" and (CONTENT / lang / "library" / f"{slug}.md").exists():
        return f"/{lang}{href}"
    return href

# English book names of `cites[].ref` -> woh slug
REF_BOOKS = {"Genesis": "genesis-woh", "Exodus": "exodus-woh", "Leviticus": "leviticus-woh",
    "Numbers": "numbers-woh", "Deuteronomy": "deuteronomy-woh", "Joshua": "joshua-woh",
    "Judges": "judges-woh", "1 Samuel": "1-samuel-woh", "2 Samuel": "2-samuel-woh",
    "1 Kings": "1-kings-woh", "2 Kings": "2-kings-woh", "Job": "job-woh", "Psalms": "psalms-woh",
    "Proverbs": "proverbs-woh", "Ecclesiastes": "ecclesiastes-woh", "Isaiah": "isaiah-woh",
    "Jeremiah": "jeremiah-woh", "Ezekiel": "ezekiel-woh", "Daniel": "daniel-woh", "Amos": "amos-woh",
    "Jonah": "jonah-woh", "Micah": "micah-woh", "Zephaniah": "zephaniah-woh",
    "Zechariah": "zechariah-woh", "Tobit": "tobit-woh", "Wisdom of Solomon": "wisdom-of-solomon-woh",
    "Matthew": "matthew-woh", "Mark": "mark-woh", "Luke": "luke-woh", "Acts": "acts-woh",
    "Revelation": "revelation-woh", "1 Thessalonians": "1-thessalonians-woh",
    "Quran": "quran-woh"}


def ref_target(ref):
    """Link for the first verse of a structured reference, if translated."""
    slug = REF_BOOKS.get(ref["book"])
    if not slug:
        return None
    ch, v = ref["chapter"], int(ref["verses"][0].split("-")[0])
    if (ch, v) not in verses(slug):
        return None
    name = "Psalm" if ref["book"] == "Psalms" else ref["book"]
    return (f"/library/{slug}/#c{ch}p{v}", f"{name} {ch}:{v} — Wheel of Heaven translation")


def unique_before(text, at, start=0):
    """The shortest piece of text ending at `at` that occurs once."""
    for n in range(6, at - start + 1):
        piece = text[at - n:at]
        if text.count(piece) == 1:
            return piece
    piece = text[start:at]
    return piece if piece and text.count(piece) == 1 else None


def place(text, at, label):
    """`after` for a mark at `at` in `text`: null at the end."""
    if not text[at:].strip():
        return None
    after = unique_before(text, at)
    if after is None:
        raise SystemExit(f"{label}: no unique anchor for a citation")
    return after


def marks_for(p, lang):
    """The marks of one unit in one language, placed for the template."""
    text = p["text"] if lang == "fr" else (p.get("i18n") or {}).get(lang) or ""
    if not text:
        return {}
    parts = []
    for pt in p.get("parts") or []:
        t = pt["text"] if lang == "fr" else (pt.get("i18n") or {}).get(lang) or ""
        i = text.find(t, parts[-1][1] if parts else 0) if t else -1
        if i < 0:
            parts = []
            break
        parts.append((i, i + len(t), t))
    marks, part_marks = [], []
    for c in p["cites"]:
        at = c.get("at", {}).get(lang, len(text))
        tg = ref_target(c["ref"][0])
        base = {"label": c["label"][lang], "href": localize(tg[0], lang) if tg else None,
                "title": tg[1] if tg else None}
        where = f"{p['refId']} {lang}"
        marks.append({**base, "after": place(text, at, where)})
        if parts:
            # the part holding the mark; a mark between parts ends the earlier one
            k = next((k for k, (s, e, _) in enumerate(parts) if at <= e or not text[e:at].strip()),
                     len(parts) - 1)
            s, e, t = parts[k]
            part_marks.append({**base, "after": place(t, min(max(at - s, 0), len(t)), where), "part": k})
    out = {"marks": marks}
    if part_marks:
        out["part_marks"] = part_marks
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    stats = {}
    for book in CANON:
        out, linked, cites, skipped = {}, 0, 0, 0
        meta = json.loads((LIB / book / "_meta.json").read_text())
        for ch in meta["chapterFiles"]:
            d = json.loads((LIB / book / ch["file"]).read_text())
            for p in d.get("paragraphs", []):
                if p.get("cites"):
                    entry = {lang: m for lang in LANGS if (m := marks_for(p, lang))}
                    cites += len(p["cites"])
                    linked += sum(1 for m in entry.get("fr", {}).get("marks", []) if m["href"])
                    if entry:
                        out[p["refId"]] = entry
                    continue
                fr = p.get("text") or ""
                fr_cites = [m.group(1) for m in CITE.finditer(fr)]
                if not fr_cites:
                    continue
                targets = [target(c, p["refId"]) for c in fr_cites]
                cites += len(fr_cites)
                if not any(targets):
                    continue
                texts = {l: (p.get("i18n") or {}).get(l) for l in LANGS}
                texts["fr"] = (p.get("i18n") or {}).get("fr") or fr
                entry = {}
                for lang, t in texts.items():
                    if not t:
                        continue
                    ms = list(CITE.finditer(t))
                    if lang != "fr":
                        ms += list(CITE_EN.finditer(t))
                    ms = sorted(ms, key=lambda m: m.start())
                    found = [m.group(0) for m in ms]
                    if len(found) != len(fr_cites):
                        skipped += 1
                        continue
                    tgs = [target_en(m.group(0)) if m.re is CITE_EN else tg for m, tg in zip(ms, targets)]
                    links = [[raw, localize(tg[0], lang), tg[1]] for raw, tg in zip(found, tgs) if tg]
                    # a raw string must be unique in the paragraph for a safe replace
                    links = [l for l in links if t.count(l[0]) == 1]
                    if links:
                        entry[lang] = links
                        if lang == "fr":
                            linked += len(links)
                if entry:
                    out[p["refId"]] = entry
        (OUT / f"{book}.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
        stats[book] = dict(citations=cites, linked_fr=linked, lang_misaligned=skipped)
    print(json.dumps(stats, indent=2))

if __name__ == "__main__":
    main()

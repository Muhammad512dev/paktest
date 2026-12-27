#!/usr/bin/env python3
"""
Import PCTB question banks from saved paktestsolution.com MHTML pages
("D:\\DataBase data\\PTB\\<class>\\<subject>\\<question type>.mht[l]").

Parses every archive into app-ready Question rows and writes newline
delimited JSON (one question per line) that
`scripts/import_ptb_questions.cjs` inserts into the database.

Usage:
    python scripts/import_ptb_questions.py
    python scripts/import_ptb_questions.py --root "D:\\DataBase data\\PTB" --out ptb_questions_import.jsonl
    python scripts/import_ptb_questions.py --only-class "Class 9"
"""

from __future__ import annotations

import argparse
import base64
import glob
import hashlib
import io
import json
import os
import quopri
import re
import sys
import time
from collections import Counter

from lxml import html as LH

# --------------------------------------------------------------------------
# Metadata normalisation
# --------------------------------------------------------------------------

CLASS_MAP = {
    "class 1": "Class 1", "class 2": "Class 2", "class 3": "Class 3",
    "class 4": "Class 4", "class 5": "Class 5", "class 6": "Class 6",
    "class 7": "Class 7", "class 8": "Class 8", "class 9 s": "Class 9",
    "class 9": "Class 9", "class 10": "Class 10", "class 11": "Class 11",
    "class 12": "Class 12",
}

SUBJECT_MAP = {
    "bio": "Biology",
    "chem": "Chemistry",
    "chemistry": "Chemistry",
    "phy": "Physics",
    "physics": "Physics",
    "math": "Mathematics",
    "maths": "Mathematics",
    "computer": "Computer Science",
    "computers": "Computer Science",
    "eng": "English",
    "engliah": "English",
    "english": "English",
    "urdu": "Urdu",
    "urdu lamzi": "Urdu",
    "islamiyat": "Islamic Studies",
    "isliamiyat": "Islamic Studies",
    "islamiyat lazmi": "Islamic Studies",
    "islamiyat ikhtiyari": "Islamic Studies (Elective)",
    "islamiyat ikthari": "Islamic Studies (Elective)",
    "quran with translation": "Quran",
    "quran with tran": "Quran",
    "hadith": "Islamic Studies",
    "g.k": "General Knowledge",
    "gk": "General Knowledge",
    "s,s": "Social Studies",
    "ss": "Social Studies",
    "general science": "General Science",
    "general scienece": "General Science",
    "pak studies": "Pakistan Studies",
    "history": "History",
    "history of islam": "History of Islam",
    "history of pakistan": "History of Pakistan",
    "geography": "Geography",
    "civics": "Civics",
    "economics": "Economics",
    "principles of economics": "Principles of Economics",
    "education": "Education",
    "educations": "Education",
    "zarai taleem": "Agriculture",
    "home economics": "Home Economics",
    "home econmoices": "Home Economics",
    "home eco": "Home Economics",
    "home economic": "Home Economics",
    "punjabi": "Punjabi",
    "persian": "Persian",
    "ethics": "Ethics",
    "statictics": "Statistics",
    "business maths": "Business Maths",
    "business statistics": "Business Statistics",
    "commercial geography": "Commercial Geography",
    # --- names corrected after auditing the archive folder names ---
    # (the saved folders used transliterations, e.g. "Sawikis" = Civics/شہریت)
    "medical geo ( tahib e geograp)": "Physical Geography",
    "medical geography": "Physical Geography",
    "hadiqat ul adab": "Arabic",
    "ghaza aur ghaziyat": "Food and Nutrition",
    "ghiza aur ghizaiyat": "Food and Nutrition",
    "mohashiyat": "Economics",
    "muashiyat": "Economics",
    "sawikis": "Civics",
    "morgh bani": "Poultry Farming",
    "insani geograp": "Human Geography",
    "principles of accounting": "Principles of Accounting",
    "principle of banking": "Principles of Banking",
    "principle of commerce": "Principles of Commerce",
    "psychology": "Psychology",
    "socialogy": "Sociology",
    "library scienece": "Library Science",
    "physical education": "Physical Education",
    "phsic education": "Physical Education",
    "principle of commerce": "Principles of Commerce",
}

# Fallback topic/chapter used when the archive has no chapter menu.
GENERAL_TOPIC = "General"

# --------------------------------------------------------------------------
# Question type detection (values must match src/types.ts QuestionType)
# --------------------------------------------------------------------------

# Ordered: first match wins. Applied to the archive file name.
# Values must match src/types.ts QuestionType.
TYPE_RULES = [
    # poetry / passage explanation ("tashreeh") is a short written answer, not a paragraph-writing task
    (r"tashri|tashari|tshari|tashrai|tahrai|tashreeh|matric ki tarshri", "Short Answer"),
    (r"mcq", "MCQ"),
    (r"match|macth|math the column|coulm|cloulmn|teh column", "Match Columns"),
    (r"fill in", "Fill in the Blanks"),
    (r"true false|true fase|true fasle", "True/False"),
    (r"spelling|spleeing|splelling|missing letter", "Spelling Check"),
    (r"form of verb|foam verb|forms of verb", "Forms of Verbs"),
    (r"synon|synom|anatonym|antomyn|antonym|opposite|motzaad|mutzaad", "Words & Opposites"),
    (r"sigular|signular|singular|plular|plurlar|pulara|pularr|\bpul\b|\bplural\b", "Singular / Plural"),
    (r"gender|geneder|mozakar|mozkar|mozkr", "Masculine / Feminine"),
    (r"homophone|motabas|pair of word|joar|jora", "Pair of Words"),
    (r"idiom|muhawarat", "Words / Meanings"),
    (r"word.?s? mean|meaning", "Words / Meanings"),
    (r"words? in(to)? sen|word.*sentence|senstence|senetence|senesnet", "Words / Sentences"),
    (r"translate|transalate|tran into", "Translation"),
    (r"active.*passive", "Active / Passive Voice"),
    (r"direct.*indirect", "Direct / Indirect Speech"),
    (r"comprehens|comphresion", "Comprehension"),
    (r"essay|esssays", "Composition / Essay"),
    (r"letter|appliation|application|darkhwast", "Letter Writing"),
    (r"stor(y|ies)", "Story / Paragraph Writing"),
    (r"poem|stanza|verse|verser|ashar|sher ki|ayat", "Short Answer"),
    (r"summary|khalsa|khulasa|theme", "Short Answer"),
    (r"hadith|haidth", "Short Answer"),
    (r"dialogue|dialogos", "Short Answer"),
    (r"long", "Long Answer"),
    (r"short|question an|questions answer|answer|^q$|^mcqs", "Short Answer"),
]

MARKS_BY_TYPE = {
    "MCQ": 1, "True/False": 1, "Fill in the Blanks": 1, "Spelling Check": 1,
    "Missing Word": 1, "Match Columns": 2, "Short Answer": 2, "Definitions": 2,
    "Words / Meanings": 2, "Pair of Words": 2, "Words & Opposites": 2,
    "Singular / Plural": 2, "Masculine / Feminine": 2, "Forms of Verbs": 2,
    "Words / Sentences": 2, "Long Answer": 5, "Composition / Essay": 5,
    "Letter Writing": 5, "Story / Paragraph Writing": 5, "Comprehension": 5,
    "Translation": 3, "Direct / Indirect Speech": 3, "Active / Passive Voice": 3,
    "Numerical Problem": 3, "Diagram Based": 3,
}

# Language exercises whose question is the option set itself ("tick the correct spelling" etc.)
OPTION_ONLY_TYPES = {
    "Spelling Check", "Forms of Verbs", "Words & Opposites", "Singular / Plural",
    "Masculine / Feminine", "Words / Meanings", "Pair of Words",
}

# Prompt used when an exercise has no separate statement (options carry the question).
TYPE_PROMPTS = {
    "Spelling Check": ("Choose the word with the correct spelling:",
                       "درست ہجے (Correct Spelling) والا لفظ منتخب کریں:"),
    "Forms of Verbs": ("Choose the correct form of the verb:",
                       "فعل کی درست صورت منتخب کریں:"),
    "Words & Opposites": ("Choose the word with the correct opposite:",
                          "درست متضاد لفظ منتخب کریں:"),
    "Singular / Plural": ("Choose the correct plural form:",
                          "درست جمع (Plural) منتخب کریں:"),
    "Masculine / Feminine": ("Choose the correct feminine form:",
                             "درست مونث منتخب کریں:"),
    "Words / Meanings": ("Choose the correct meaning:", "درست معنی منتخب کریں:"),
    "Pair of Words": ("Choose the correct pair of words:", "درست جوڑا منتخب کریں:"),
    "MCQ": ("Choose the correct option:", "درست جواب کا انتخاب کریں:"),
}


def has_media(html: str) -> bool:
    return "<img" in html or "<svg" in html or "<table" in html


def is_blank_fragment(html: str) -> bool:
    """True when the fragment carries no wording — only tags, spaces, or stray punctuation."""
    text = re.sub(r"<[^>]+>", "", html or "")
    text = text.replace("&nbsp;", " ")
    return not re.sub(r"[\s\W_]+", "", text, flags=re.UNICODE)


def normalize_subject(folder: str) -> str:
    key = re.sub(r"\s+", " ", (folder or "").strip())
    if key.lower() in SUBJECT_MAP:
        return SUBJECT_MAP[key.lower()]
    return key.title() if key else "General"


def normalize_class(folder: str) -> str:
    key = re.sub(r"\s+", " ", (folder or "").strip().lower())
    if key in CLASS_MAP:
        return CLASS_MAP[key]
    m = re.search(r"(\d{1,2})", key)
    return f"Class {m.group(1)}" if m else "Class 1"


def detect_type_from_name(name: str) -> str | None:
    lowered = re.sub(r"\s*\(\d+\)\s*$", "", name).strip().lower()
    if lowered.startswith("generate paper") or lowered in ("paper", "q"):
        return None
    for pattern, qtype in TYPE_RULES:
        if re.search(pattern, lowered):
            return qtype
    return None


# --------------------------------------------------------------------------
# MHTML decoding
# --------------------------------------------------------------------------

HEADER_SPLIT = re.compile(rb"\r?\n\r?\n")


def split_mhtml(raw: bytes):
    """Return (main_html_str, resources{url: data_uri})."""
    if raw[:5] == b"From ":
        raw = raw[raw.find(b"\n") + 1:]

    boundary_match = re.search(rb'boundary="?([^"\r\n;]+)"?', raw)
    resources: dict[str, str] = {}
    main_html = None

    if boundary_match:
        boundary = boundary_match.group(1).strip().strip(b'"')
        for part in raw.split(b"--" + boundary):
            head, _, body = part.partition(b"\r\n\r\n")
            if not _:
                head, _, body = part.partition(b"\n\n")
            header_text = head.decode("latin-1", "replace")
            ctype = re.search(r"Content-Type:\s*([^\r\n;]+)", header_text, re.I)
            cloc = re.search(r"Content-Location:\s*([^\r\n]+)", header_text, re.I)
            cenc = re.search(r"Content-Transfer-Encoding:\s*([^\r\n]+)", header_text, re.I)
            if not ctype:
                continue
            mime = ctype.group(1).strip().lower()

            if mime == "text/html":
                if main_html is None:
                    decoded = (quopri.decodestring(body) if (cenc and "quoted-printable" in cenc.group(1).lower())
                               else body).decode("utf-8", "replace")
                    main_html = decoded
                continue

            if not (mime.startswith("image/") or mime in ("text/xml", "application/xml")):
                continue
            if not cloc:
                continue
            url = cloc.group(1).strip()
            if cenc and "base64" in cenc.group(1).lower():
                b64 = re.sub(rb"\s+", b"", body)
                resources[url] = f"data:{mime};base64,{b64.decode('ascii', 'ignore')}"
            elif mime.startswith("image/") and "svg" not in mime:
                # Chrome saves most PNG/JPEG parts as raw binary (Transfer-Encoding: binary)
                body_bytes = (quopri.decodestring(body) if (cenc and "quoted-printable" in cenc.group(1).lower())
                              else body)
                resources[url] = f"data:{mime};base64," + base64.b64encode(body_bytes).decode("ascii")
            else:
                text = (quopri.decodestring(body) if (cenc and "quoted-printable" in cenc.group(1).lower())
                        else body).decode("utf-8", "replace")
                if "<svg" in text:
                    resources[url] = "data:image/svg+xml;base64," + base64.b64encode(
                        text.encode("utf-8")).decode("ascii")

    if main_html is None:
        decoded = (quopri.decodestring(raw) if b"quoted-printable" in raw[:4000].lower()
                   else raw).decode("utf-8", "replace")
        main_html = decoded

    # The same asset is often referenced with and without the "www." prefix.
    for url, data_uri in list(resources.items()):
        alt = url.replace("https://www.", "https://").replace("http://www.", "http://")
        alt2 = url.replace("https://", "https://www.").replace("http://", "http://www.")
        resources.setdefault(alt, data_uri)
        resources.setdefault(alt2, data_uri)
    return main_html, resources


def inline_resources(doc, resources: dict[str, str], optimize: bool = True) -> None:
    if not resources:
        return
    cache: dict[str, str] = {}
    for img in doc.xpath("//img[@src]"):
        src = img.get("src") or ""
        data_uri = resources.get(src)
        if not data_uri:
            path = re.sub(r"^https?://[^/]+", "", src)
            for url, uri in resources.items():
                if re.sub(r"^https?://[^/]+", "", url) == path:
                    data_uri = uri
                    break
        if data_uri:
            if optimize:
                cached = cache.get(data_uri)
                if cached is None:
                    cached = optimize_image_data_uri(data_uri)
                    cache[data_uri] = cached
                data_uri = cached
            img.set("src", data_uri)


MAX_INLINE_IMAGE_BYTES = 150_000
MAX_INLINE_IMAGE_WIDTH = 1200


def optimize_image_data_uri(data_uri: str) -> str:
    """Shrink oversized embedded bitmaps (scanned tables etc.) so the question bank stays lean."""
    if not data_uri.startswith("data:image/"):
        return data_uri
    if "svg" in data_uri[:40]:
        return data_uri
    head, _, b64 = data_uri.partition(",")
    try:
        raw = base64.b64decode(b64)
    except Exception:
        return data_uri
    if len(raw) <= MAX_INLINE_IMAGE_BYTES:
        return data_uri
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(raw))
        if img.width > MAX_INLINE_IMAGE_WIDTH:
            height = round(img.height * MAX_INLINE_IMAGE_WIDTH / img.width)
            img = img.resize((MAX_INLINE_IMAGE_WIDTH, height), Image.LANCZOS)
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
        for quality in (82, 70, 55):
            buf = io.BytesIO()
            img.save(buf, format="WEBP", quality=quality, method=4)
            encoded = buf.getvalue()
            if len(encoded) <= MAX_INLINE_IMAGE_BYTES:
                break
        return "data:image/webp;base64," + base64.b64encode(encoded).decode("ascii")
    except Exception:
        return data_uri


# --------------------------------------------------------------------------
# Chapter / topic maps from the "Select Your Questions" menu
# --------------------------------------------------------------------------

def build_curriculum_maps(doc):
    """Return (chapter_by_id, chapter_by_number, topic_by_id)."""
    chapter_by_id: dict[str, str] = {}
    chapter_by_number: dict[str, str] = {}
    topic_by_id: dict[str, str] = {}

    for label in doc.xpath('//label[contains(@class,"form-check-label")]'):
        text = " ".join(label.text_content().split())
        if not text:
            continue
        for_id = label.get("for") or ""
        classes = label.getprevious()
        is_chapter = False
        if classes is not None and classes.tag == "input":
            inp_cls = classes.get("class") or ""
            is_chapter = "Chapters" in inp_cls
            if "Topics" in inp_cls:
                topic_by_id[classes.get("id") or for_id] = text
                continue
        if is_chapter:
            normalized = normalize_chapter_name(text)
            chapter_by_id[for_id] = normalized
            num = re.search(r"(\d{1,2})", text)
            if num:
                chapter_by_number[num.group(1)] = normalized
    return chapter_by_id, chapter_by_number, topic_by_id


def normalize_chapter_name(text: str) -> str:
    text = " ".join(text.split()).strip(" :")
    m = re.match(r"^(?:chap|chapter|unit|lesson|sabq|سبق)\s*[-:. ]?\s*(\d{1,2})\s*[:.\-–]?\s*(.*)$", text, re.I)
    if m:
        number, title = m.group(1), m.group(2).strip(" :-–")
        return f"Chapter {number}: {title}" if title else f"Chapter {number}"
    return text


# --------------------------------------------------------------------------
# Row extraction
# --------------------------------------------------------------------------

DROP_SELECTORS = (
    './/ul[contains(@class,"inline-options")]',
    './/ul[contains(@class,"reverse-options")]',
    './/div[contains(@class,"multiple-options-col")]',
    './/span[contains(@class,"abcd")]',
    './/div[contains(@class,"option-text")]',
    './/script',
    './/style',
)


def fragment_html(elem) -> str:
    inner = "".join(LH.tostring(child, encoding="unicode") for child in elem)
    return clean_html(inner)


def clean_html(html: str) -> str:
    if not html:
        return ""
    html = re.sub(r"<(script|style)\b[\s\S]*?</\1>", "", html, flags=re.I)
    html = re.sub(r"\s*class=\"[^\"]*\"", "", html)
    html = re.sub(r"\s*style=\"[^\"]*\"", "", html)
    html = re.sub(r"\s*id=\"[^\"]*\"", "", html)
    html = html.replace("<p></p>", "").replace("<p> </p>", "")
    html = re.sub(r"(<br\s*/?>\s*){3,}", "<br><br>", html, flags=re.I)
    html = re.sub(r"[ \t]+", " ", html)
    html = re.sub(r"\n\s*\n+", "\n", html)
    html = re.sub(r">\s+<", "><", html)
    return html.strip()


def text_of(elem) -> str:
    if elem is None:
        return ""
    return " ".join(elem.text_content().replace("\xa0", " ").split())


def parse_correct_letter(value: str) -> str:
    m = re.search(r"\(([A-D])\)", value or "")
    return m.group(1) if m else ""


MATCH_HEADER_WORDS = {
    "words", "opposites", "meanings", "column a", "column b", "column-a", "column-b",
    "col a", "col b", "match", "a", "b", "left", "right", "کالم الف", "کالم ب", "الفاظ", "معانی",
}


def _is_table_header(cells) -> bool:
    texts = [text_of(c).strip().lower() for c in cells[:4]]
    if not texts:
        return False
    if all(t in MATCH_HEADER_WORDS for t in texts if t) and any(texts):
        return True
    # headings are usually bolded in the first row
    bold = [c.xpath(".//strong|.//b") for c in cells[:4]]
    return all(bold) and bool(bold)


def extract_question(row, section: str, file_type: str | None, ctx) -> dict | None:
    # --- options (read before removing nodes) ---
    correct = ""
    option_lis = row.xpath('.//div[contains(@class,"multiple-options-col")]//li')
    positions: list[tuple[str, str, str]] = []
    for idx, li in enumerate(option_lis[:4]):
        letter = "ABCD"[idx]
        cls = li.get("class") or ""
        if "correctAnswer" in cls:
            correct = parse_correct_letter(li.get("thiscorrect") or "") or letter
        txt_en = li.xpath('.//div[contains(@class,"english-text")]')
        txt_ur = li.xpath('.//div[contains(@class,"urdu-text")]')
        en_val = fragment_html(txt_en[0]) if txt_en else ""
        ur_val = fragment_html(txt_ur[0]) if txt_ur else ""
        if not en_val and not ur_val:
            # older layouts keep the option text directly inside the <li>
            plain = re.sub(r"^\(?[A-D]\)?[.):]?\s*", "", text_of(li)).strip()
            if plain:
                en_val = plain
        positions.append((letter, en_val, ur_val))

    # Empty options are dropped, which shifts every later letter. Remap the answer to
    # its new position (or blank it when the correct option itself had no text).
    kept = [p for p in positions if p[1] or p[2]]
    if correct in "ABCD":
        letters = [p[0] for p in kept]
        correct = "ABCD"[letters.index(correct)] if correct in letters else ""
    options_en = [p[1] for p in kept]
    options_ur = [p[2] for p in kept]

    # --- true / false + fill in the blank markers live on the question number cell ---
    qnum_el = row.xpath('.//div[contains(@class,"qnumber-col")]')[0] if row.xpath('.//div[contains(@class,"qnumber-col")]') else None
    if qnum_el is not None:
        qstatus = (qnum_el.get("qstatus") or "").strip()
        if qstatus:
            correct = "True" if qstatus.lower().startswith("true") else "False"
        fb = (qnum_el.get("fbanswer") or "").strip()
        if fb and not correct:
            correct = re.split(r"-\d+$", fb)[0].replace("-", " ").strip()

    # --- question text ---
    for el in row.xpath(' | '.join(DROP_SELECTORS)):
        parent = el.getparent()
        if parent is not None:
            parent.remove(el)

    en_el = row.xpath('.//div[contains(@class,"english-col")]')
    ur_el = row.xpath('.//div[contains(@class,"urdu-col")]')
    text_en = fragment_html(en_el[0]) if en_el else ""
    text_ur = fragment_html(ur_el[0]) if ur_el else ""
    if not text_en and not text_ur:
        # very old layouts keep the statement directly in .statement-row
        stmt = row.xpath('.//div[contains(@class,"statement-row")]')
        if stmt:
            text_en = fragment_html(stmt[0])

    # A language counts as present only when it actually carries wording; the archives
    # often ship an empty english-col/urdu-col, which used to make every row "Bilingual".
    had_english = not is_blank_fragment(text_en)
    had_urdu = not is_blank_fragment(text_ur)

    # --- source ("Exercise" / "Additional" / "Grammar") ---
    src_el = row.xpath('.//span[contains(@class,"questionperiority")]')
    source = text_of(src_el[0]).title() if src_el else "Exercise"

    # --- chapter / topic ---
    topic_id = row.get("data-topicid") or ""
    topic_name = ctx["topic_by_id"].get(topic_id, "")
    ref_el = row.xpath('.//div[contains(@class,"topicref-col")]//p')
    ref_text = text_of(ref_el[0]) if ref_el else ""
    ref_num = ref_text.split(" ")[0] if re.match(r"^\d+(\.\d+)?$", ref_text.split(" ")[0] if ref_text else "") else ""

    chapter = ""
    if topic_id and ctx["topic_chapter"].get(topic_id):
        chapter = ctx["topic_chapter"][topic_id]
    if not chapter and ref_num:
        chapter = ctx["chapter_by_number"].get(ref_num.split(".")[0], "")
    if not chapter:
        chapter = ctx["default_chapter"]

    topic = f"{ref_num} {topic_name}".strip() if topic_name else (ref_num or GENERAL_TOPIC)

    # --- question type ---
    has_option_block = bool(option_lis) and (any(options_en) or any(options_ur))
    qtype = None
    if has_option_block:
        qtype = file_type if file_type in OPTION_ONLY_TYPES else "MCQ"
    elif (qnum_el is not None and (qnum_el.get("qstatus") or "").strip()) or (file_type == "True/False"):
        qtype = "True/False"
    elif row.xpath('.//table') and file_type == "Match Columns":
        qtype = "Match Columns"
    elif qnum_el is not None and (qnum_el.get("fbanswer") or "").strip():
        qtype = "Fill in the Blanks"
    elif file_type and not (file_type == "MCQ"):
        qtype = file_type
    elif "Subjective" in section:
        qtype = "Long Answer" if len(text_en) > 400 else "Short Answer"
    else:
        qtype = "Short Answer"

    # --- pairing table for match-the-column questions ---
    matching_pairs = []
    if qtype == "Match Columns":
        for tr in row.xpath('.//table//tr'):
            cells = tr.xpath("./td|./th")
            if len(cells) < 2 or tr.xpath("./th"):
                continue
            left_txt = text_of(cells[0])
            right_txt = text_of(cells[1])
            if not left_txt or not right_txt:
                continue
            if _is_table_header(cells):
                continue
            matching_pairs.append({
                "left": fragment_html(cells[0]) or left_txt,
                "right": fragment_html(cells[1]) or right_txt,
                "leftUrdu": left_txt,
                "rightUrdu": right_txt,
            })
        if matching_pairs:
            text_en = text_en or "Match the columns"
            text_ur = text_ur or "کالم الف کو کالم ب سے ملائیں"

    if not (text_en or text_ur or matching_pairs or options_en or options_ur):
        return None

    synthetic_medium = None
    if is_blank_fragment(text_en) and is_blank_fragment(text_ur) and not has_media(text_en) and not has_media(text_ur):
        prompt_en, prompt_ur = TYPE_PROMPTS.get(qtype, TYPE_PROMPTS["MCQ"])
        text_en = f"<p>{prompt_en}</p>"
        text_ur = f"<p>{prompt_ur}</p>"
        synthetic_medium = "Urdu" if (any(options_ur) and not any(options_en)) else "English"

    if not text_en and text_ur:
        text_en = text_ur
    if not text_ur and text_en:
        text_ur = text_en
    if options_en and not any(options_ur):
        options_ur = list(options_en)
    if any(options_ur) and not any(options_en):
        options_en = list(options_ur)

    medium = synthetic_medium or ("Bilingual" if (had_english and had_urdu) else ("Urdu" if had_urdu else "English"))

    return {
        "classLevel": ctx["class_level"],
        "subject": ctx["subject"],
        "chapter": chapter or GENERAL_TOPIC,
        "topic": topic or GENERAL_TOPIC,
        "type": qtype,
        "difficulty": "Medium",
        "marks": MARKS_BY_TYPE.get(qtype, 2),
        "text": text_en,
        "textUrdu": text_ur,
        "options": [o for o in options_en if o],
        "optionsUrdu": [o for o in options_ur if o],
        "correctAnswer": correct or None,
        "source": source,
        "sources": [source],
        "medium": medium,
        "matchingPairs": matching_pairs or None,
        "schoolId": None,
    }


# --------------------------------------------------------------------------
# File processing
# --------------------------------------------------------------------------

def process_file(path: str, root: str) -> tuple[list[dict], dict]:
    rel = os.path.relpath(path, root)
    parts = rel.split(os.sep)
    class_level = normalize_class(parts[0] if len(parts) > 1 else "")
    subject = normalize_subject(parts[1] if len(parts) > 2 else "")

    html_text, resources = split_mhtml(open(path, "rb").read())
    doc = LH.fromstring(html_text)
    inline_resources(doc, resources)

    chapter_by_id, chapter_by_number, topic_by_id = build_curriculum_maps(doc)

    # topic -> chapter using the menu structure (chapter <li> contains its topics)
    topic_chapter: dict[str, str] = {}
    for li in doc.xpath('//li[contains(@class,"list-inline-item")]'):
        inputs = li.xpath('.//input[contains(@class,"Chapters")]')
        if not inputs:
            continue
        chapter = chapter_by_id.get(inputs[0].get("id") or "", "")
        for t in li.xpath('.//input[contains(@class,"Topics")]'):
            if chapter:
                topic_chapter[t.get("id") or ""] = chapter

    file_type = detect_type_from_name(os.path.splitext(os.path.basename(path))[0])
    default_chapter = chapter_by_number.get("1", "Chapter 1")

    ctx = {
        "class_level": class_level,
        "subject": subject,
        "chapter_by_id": chapter_by_id,
        "chapter_by_number": chapter_by_number,
        "topic_by_id": topic_by_id,
        "topic_chapter": topic_chapter,
        "default_chapter": default_chapter,
    }

    questions: list[dict] = []
    rows = doc.xpath('//div[contains(@class,"TableHover")]')
    for row in rows:
        section = ""
        anc = row.getparent()
        while anc is not None:
            cls = anc.get("class") or ""
            if "Multiples" in cls or "Subjective" in cls or "Objective" in cls:
                section = cls
                break
            anc = anc.getparent()
        try:
            q = extract_question(row, section, file_type, ctx)
        except Exception as exc:  # pragma: no cover - defensive
            print(f"  ! row parse error in {rel}: {exc}", file=sys.stderr)
            continue
        if q:
            questions.append(q)

    stats = {
        "file": rel,
        "class": class_level,
        "subject": subject,
        "detectedType": file_type or "(auto)",
        "rows": len(rows),
        "questions": len(questions),
        "types": dict(Counter(q["type"] for q in questions)),
    }
    return questions, stats


TYPE_ALIASES = {"missing word": "spelling check"}

CLASS_LABEL_RE = re.compile(r"^\s*(?:class|grade)?\s*(\d{1,2})\s*$", re.I)


def canonical_class(value: str) -> str:
    """'9' and 'Class 9' must dedupe against each other."""
    m = CLASS_LABEL_RE.match(str(value or ""))
    return f"Class {m.group(1)}" if m else str(value or "").strip().lower()


def dedupe_key(q: dict) -> str:
    payload = "\u0001".join([
        canonical_class(q["classLevel"]), q["subject"].lower(),
        TYPE_ALIASES.get(q["type"].lower(), q["type"].lower()),
        re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", q["text"])).strip().lower(),
        "|".join(re.sub(r"<[^>]+>", " ", o).strip().lower() for o in q["options"]),
        "|".join(re.sub(r"<[^>]+>", " ", o).strip().lower() for o in q["optionsUrdu"]),
    ])
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=r"D:\DataBase data\PTB")
    parser.add_argument("--out", default="ptb_questions_import.jsonl")
    parser.add_argument("--report", default="ptb_questions_import_report.json")
    parser.add_argument("--only-class", default="", help="e.g. 'Class 9'")
    args = parser.parse_args()

    files = sorted(glob.glob(os.path.join(args.root, "**", "*.mhtml"), recursive=True) +
                   glob.glob(os.path.join(args.root, "**", "*.mht"), recursive=True))
    if args.only_class:
        files = [f for f in files if normalize_class(os.path.relpath(f, args.root).split(os.sep)[0]) == args.only_class]

    print(f"Scanning {len(files)} archives under {args.root}")
    started = time.time()
    seen: dict[str, str] = {}
    stats_rows = []
    totals = Counter()
    duplicates = Counter()
    bytes_written = 0

    with open(args.out, "w", encoding="utf-8") as out:
        for i, path in enumerate(files, 1):
            try:
                questions, stats = process_file(path, args.root)
            except Exception as exc:
                print(f"FAILED {path}: {exc}", file=sys.stderr)
                stats_rows.append({"file": os.path.relpath(path, args.root), "error": str(exc)})
                continue

            kept = 0
            for q in questions:
                key = dedupe_key(q)
                if key in seen:
                    duplicates[q["classLevel"]] += 1
                    continue
                seen[key] = path
                line = json.dumps(q, ensure_ascii=False)
                out.write(line + "\n")
                bytes_written += len(line.encode("utf-8")) + 1
                kept += 1

            stats["imported"] = kept
            stats["duplicates"] = len(questions) - kept
            stats_rows.append(stats)
            totals["questions"] += kept
            totals["duplicates"] += len(questions) - kept
            for t, c in stats["types"].items():
                totals[f"type:{t}"] += c

            if i % 25 == 0 or i == len(files):
                print(f"  {i}/{len(files)} files · {totals['questions']} unique · "
                      f"{totals['duplicates']} dupes · {bytes_written / 1e6:.1f} MB · "
                      f"{time.time() - started:.0f}s", flush=True)

    report = {
        "root": args.root,
        "files": len(files),
        "uniqueQuestions": totals["questions"],
        "duplicatesSkipped": totals["duplicates"],
        "byType": {k.split(":", 1)[1]: v for k, v in totals.items() if k.startswith("type:")},
        "duplicatesByClass": dict(duplicates),
        "outputBytes": bytes_written,
        "elapsedSeconds": round(time.time() - started, 1),
        "filesDetail": stats_rows,
    }
    with open(args.report, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)

    print(f"\nDone: {totals['questions']} unique questions, {totals['duplicates']} duplicates skipped")
    print(f"  questions -> {args.out} ({bytes_written / 1e6:.1f} MB)")
    print(f"  report    -> {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

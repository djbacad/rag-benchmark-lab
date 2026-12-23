"""Download and read the pinned FinanceBench sample. No answers enter either index."""

import hashlib
import json
import os
import re
import uuid
from functools import lru_cache
from itertools import chain
from pathlib import Path
from urllib.request import urlopen

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
LAB_QUESTIONS = ROOT / "datasets" / "lab_questions_v1.jsonl"
LAB = Path(os.environ.get("RAG_LAB_DIR", ROOT / ".lab")).resolve()
DATA = LAB / "financebench"
REVISION = "cc39aeb4afdf33909ee1412188bf89035950c2eb"
SOURCE = f"https://raw.githubusercontent.com/patronus-ai/financebench/{REVISION}"
STARTER = (
    "3M_2018_10K",
    "3M_2022_10K",
    "AMD_2022_10K",
    "PEPSICO_2022_10K",
    "ULTABEAUTY_2023Q4_EARNINGS",
    "BOEING_2022_10K",
)
TEST = {"BOEING_2022_10K"}
# The starter set includes questions that lack a FinanceBench reasoning label.
# These teaching labels are assigned from the question alone and never used by retrieval.
STARTER_LABELS = {
    "01865": "Reasoning",
    "00563": "Calculation",
    "00757": "Lookup",
    "00464": "Reasoning",
    "00494": "Lookup",
    "00585": "Calculation",
    "00601": "Reasoning",
    "00603": "Reasoning",
    "00605": "Calculation",
    "00606": "Lookup",
}
TITLES = {
    "3M_2018_10K": "3M • 2018 10-K",
    "3M_2022_10K": "3M • 2022 10-K",
    "AMD_2022_10K": "AMD • 2022 10-K",
    "PEPSICO_2022_10K": "PepsiCo • 2022 10-K",
    "BOEING_2022_10K": "Boeing • 2022 10-K",
    "ULTABEAUTY_2023Q4_EARNINGS": "Ulta Beauty • Q4 FY2022 earnings",
}


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix("." + uuid.uuid4().hex)
    tmp.write_bytes(data)
    tmp.replace(path)


def download(relative, name):
    path = DATA / name
    if not path.exists():
        print(f"Downloading {name}...", flush=True)
        with urlopen(f"{SOURCE}/{relative}", timeout=90) as response:
            data = response.read()
        if name.endswith(".pdf"):
            if not data.startswith(b"%PDF"):
                raise ValueError(f"{name} was not a PDF")
        else:
            for line in data.splitlines():
                json.loads(line)
        write_atomic(path, data)


def read_jsonl(path):
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def category(row):
    if len({e["evidence_page_num"] for e in row["evidence"]}) > 1:
        return "Multi-page"
    kind = (row["question_reasoning"] or "").lower()
    if "logical" in kind:
        return "Reasoning"
    if "numerical" in kind:
        return "Calculation"
    if "extraction" in kind:
        return "Lookup"
    return STARTER_LABELS.get(row["financebench_id"].split("_")[-1], "Other")


def finance_cases():
    for q in read_jsonl(DATA / "questions.jsonl"):
        doc = q["doc_name"]
        yield {
            "id": q["financebench_id"],
            "dataset": "FinanceBench",
            "answerable": True,
            "doc": doc,
            "question": q["question"].strip(),
            "category": category(q),
            "split": "Test" if doc in TEST else "Practice",
            "answer": q["answer"],
            "justification": q["justification"],
            # FinanceBench evidence is zero based. All public app page IDs start at 1.
            "evidence": [
                {
                    "doc": e["doc_name"],
                    "page": e["evidence_page_num"] + 1,
                    "text": e["evidence_text"],
                }
                for e in q["evidence"]
            ],
        }


def lab_cases():
    for q in read_jsonl(LAB_QUESTIONS):
        yield {**q, "dataset": "Lab 60"}


def pdf_path(doc):
    if not re.fullmatch(r"[a-zA-Z0-9_.-]+", doc):
        raise ValueError("Invalid document ID")
    return DATA / f"{doc}.pdf"


@lru_cache(maxsize=256)
def document_info(doc):
    path = pdf_path(doc)
    with pdf.open(path) as book:
        return {
            "id": doc,
            "name": TITLES.get(doc, doc.replace("_", " ")),
            "pages": len(book),
            "digest": hashlib.sha256(path.read_bytes()).hexdigest(),
            "size": path.stat().st_size,
        }


def library():
    docs = {}
    cases = {}
    for q in chain(finance_cases(), lab_cases()):
        if pdf_path(q["doc"]).is_file():
            cases[q["id"]] = q
            docs[q["doc"]] = document_info(q["doc"])
    for path in sorted(DATA.glob("upload_*.pdf")):
        d = document_info(path.stem).copy()
        d["name"] = path.with_suffix(".txt").read_text(encoding="utf8")
        docs[d["id"]] = d
    return docs, cases


def upload(data, name):
    if not data.startswith(b"%PDF"):
        raise ValueError("Choose a PDF file.")
    try:
        with pdf.open(stream=data, filetype="pdf") as book:
            if book.needs_pass or not 1 <= len(book) <= 500:
                raise ValueError("Use an unlocked PDF with 1 to 500 pages.")
            if not any(p.get_text().strip() for p in book):
                raise ValueError("This PDF has no text layer. Run OCR before uploading.")
    except (RuntimeError, pdf.FileDataError) as exc:
        raise ValueError("Cannot read this PDF.") from exc
    doc = "upload_" + hashlib.sha256(data).hexdigest()[:20]
    path = pdf_path(doc)
    if not path.exists():
        write_atomic(path.with_suffix(".txt"), Path(name).stem[:100].encode())
        write_atomic(path, data)
    return doc


def page_lines(page):
    """Align words by baseline so the label, year and amount stay together in tables."""
    rows = []
    for word in sorted(page.get_text("words"), key=lambda w: (w[3], w[0])):
        x0, y0, x1, y1, value = word[:5]
        if not value.strip():
            continue
        if not rows or y1 - rows[-1][0] > max(1.7, min(4, (y1 - y0) * 0.32)):
            rows.append((y1, []))
        rows[-1][1].append((x0, y0, x1, y1, value))
    lines = []
    for _, words in rows:
        words.sort()
        rect = pdf.Rect(words[0][:4])
        text = ""
        for x0, y0, x1, y1, value in words:
            if text:
                text += " | " if x0 - rect.x1 > 14 else " "
            rect |= pdf.Rect(x0, y0, x1, y1)
            text += value
        rect = rect * page.rotation_matrix
        box = [
            round(v / (page.rect.width if i % 2 == 0 else page.rect.height), 5)
            for i, v in enumerate(rect)
        ]
        lines.append({"text": text, "box": box})
    return lines


@lru_cache(maxsize=12)
def pages(doc):
    cache = LAB / "pages" / (document_info(doc)["digest"] + "-v1.json")
    if cache.exists():
        return json.loads(cache.read_bytes())
    with pdf.open(pdf_path(doc)) as book:
        result = [page_lines(page) for page in book]
    write_atomic(cache, json.dumps(result, ensure_ascii=False).encode())
    return result


def setup(full=False):
    download("data/financebench_open_source.jsonl", "questions.jsonl")
    download("data/financebench_document_information.jsonl", "documents.jsonl")
    questions = list(finance_cases())
    names = sorted({q["doc"] for q in questions}) if full else STARTER
    for doc in names:
        filename = pdf_path(doc).name
        download("pdfs/" + filename, filename)
        info = document_info(doc)
        related = [q for q in questions if q["doc"] == doc]
        for q in related:
            for ref in q["evidence"]:
                if not 1 <= ref["page"] <= info["pages"]:
                    raise ValueError(f"Check PDF pagination for {doc}")
        extra = sum(q["doc"] == doc for q in lab_cases())
        print(
            f"{doc}: {info['pages']} pages, {len(related)} FinanceBench + {extra} local questions",
            flush=True,
        )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Download the noncommercial FinanceBench sample.")
    parser.add_argument("--full", action="store_true", help="Download PDFs for all 150 questions.")
    setup(parser.parse_args().full)
    os.environ.setdefault("TIKTOKEN_CACHE_DIR", str(LAB / "tokens"))
    import tiktoken

    for encoding in ("o200k_base", "cl100k_base"):
        tiktoken.get_encoding(encoding)

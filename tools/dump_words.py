#!/usr/bin/env python3
"""Dump pdfplumber words for every PDF in a folder into one JSON file.

This is the reference that tests/words.test.js compares the pdf.js word extraction against.
Run from the repo root, with the venv that has pdfplumber:

    .venv/bin/python -I tools/dump_words.py test-data/pdf test-data/words.json

Output: { "<file name>.pdf": [ { "width", "height", "words": [ {"text", "x0", "x1", "top"} ] }, ... ] }
One list entry per page. Only upright words, in pdfplumber's order, coordinates unrounded.
The output holds real bank data: write it into the gitignored test-data/ folder only.
"""
import json
import sys
from pathlib import Path

import pdfplumber

# The defaults of pdfplumber's WordExtractor, with these two tolerances (see docs/ARCHITECTURE.md §2.2).
X_TOLERANCE = 1.5
Y_TOLERANCE = 3


def dump_pdf(path):
    pages = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            words = page.extract_words(x_tolerance=X_TOLERANCE, y_tolerance=Y_TOLERANCE)
            pages.append({
                "width": float(page.width),
                "height": float(page.height),
                "words": [
                    {
                        "text": w["text"],
                        "x0": float(w["x0"]),
                        "x1": float(w["x1"]),
                        "top": float(w["top"]),
                    }
                    for w in words
                    if w["upright"]
                ],
            })
    return pages


def main(argv):
    if len(argv) != 3:
        print("usage: dump_words.py <pdfDir> <out.json>", file=sys.stderr)
        return 2
    pdf_dir = Path(argv[1])
    out_path = Path(argv[2])
    if not pdf_dir.is_dir():
        print(f"not a folder: {pdf_dir}", file=sys.stderr)
        return 1
    pdfs = sorted(
        (p for p in pdf_dir.iterdir() if p.is_file() and p.suffix.lower() == ".pdf"),
        key=lambda p: p.name,
    )
    if not pdfs:
        print(f"no PDF files in {pdf_dir}", file=sys.stderr)
        return 1
    result = {p.name: dump_pdf(p) for p in pdfs}
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"wrote {len(result)} PDFs, {sum(len(pg['words']) for pages in result.values() for pg in pages)} words")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

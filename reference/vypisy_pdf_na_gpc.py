#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Převod PDF výpisů z banky do formátu GPC (ABO) pro účetní programy.
Umí banky: Raiffeisenbank, Fio banka, Česká spořitelna, UniCredit Bank, Komerční banka
(banka se pozná automaticky).

Použití:
  1. Dejte tento soubor do složky s PDF výpisy (banky můžou být smíchané).
  2. Spusťte ho (Windows: dvojklik na "Prevest vypisy.bat").
  3. Ke každému PDF vznikne ve stejné složce soubor .gpc se stejným názvem.

Každý výpis se kontroluje: součet příjmů, výdajů a konečný zůstatek musí
sedět s údaji na výpisu. Pokud nesedí, soubor .gpc se nevytvoří.
Stejný výpis uložený dvakrát (např. "... (1).pdf") se převede jen jednou.
"""
import datetime
import re
import subprocess
import sys
import traceback
from decimal import Decimal
from pathlib import Path

CURRENCY_CODES = {
    "CZK": "0203", "EUR": "0978", "USD": "0840", "PLN": "0985", "NOK": "0578",
    "GBP": "0826", "CHF": "0756", "HUF": "0348", "SEK": "0752", "DKK": "0208",
    "JPY": "0392", "CAD": "0124", "AUD": "0036", "RON": "0946", "BGN": "0975",
    "CNY": "0156", "TRY": "0949",
}
IBAN_LENGTHS = {
    "CZ": 24, "SK": 24, "AT": 20, "DE": 22, "PL": 28, "HU": 28, "NL": 18,
    "BE": 16, "FR": 27, "IT": 27, "ES": 24, "GB": 22, "CH": 21, "LU": 20,
    "SI": 19, "HR": 21, "RO": 24, "BG": 22, "LT": 20, "LV": 21, "EE": 20,
    "DK": 18, "SE": 24, "NO": 15, "FI": 18, "IE": 22, "PT": 25, "GR": 27,
}

DATE_RE = re.compile(r"^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$")
DOMESTIC_RE = re.compile(r"^(?:(\d{1,6})-)?(\d{1,10})/(\d{4})$")
NUM = r"(-?\d[\d  ]*[.,]\d{2})"


class Skip(Exception):
    """Soubor se nemá převádět (není to podporovaný výpis, duplicita) – přeskočit."""


def ensure_pdfplumber():
    try:
        import pdfplumber
        return pdfplumber
    except ImportError:
        pass
    print("Instaluji knihovnu pdfplumber (jen při prvním spuštění, chvíli to potrvá)...")
    cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "-q", "pdfplumber"]
    if subprocess.call(cmd) != 0:
        subprocess.call(cmd + ["--user"])
    import importlib
    import site
    importlib.invalidate_caches()
    try:
        user_site = site.getusersitepackages()
        if user_site not in sys.path:
            sys.path.append(user_site)
    except Exception:
        pass
    import pdfplumber
    return pdfplumber


# ================================================================ společné pomocné funkce

def to_dec(s):
    return Decimal(s.replace(" ", "").replace(" ", "").replace(",", "."))


def to_date(s):
    m = DATE_RE.match(s.strip())
    return datetime.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))


def lines_of(words, tol=2.0):
    """Seskupí slova do řádků podle svislé pozice."""
    out = []
    for w in sorted(words, key=lambda w: (w["y"], w["x0"])):
        if out and w["y"] - out[-1]["y"] <= tol:
            out[-1]["words"].append(w)
        else:
            out.append({"y": w["y"], "words": [w]})
    for line in out:
        line["words"].sort(key=lambda w: w["x0"])
        line["text"] = " ".join(w["text"] for w in line["words"])
    return out


def page_words(page, offset=0):
    words = page.extract_words(x_tolerance=1.5)
    out = []
    for w in words:
        if not w.get("upright", True):
            continue  # svislý text na okraji stránky
        w = dict(w)
        w["y"] = offset + w["top"]
        out.append(w)
    return out


def col_text(row, col):
    return " ".join(w["text"] for w in row["words"] if w["col"] == col)


def table_words(pdf, layout_fn):
    """Slova tabulky pohybů ze všech stránek (bez záhlaví a zápatí), s číslem sloupce."""
    out = []
    for i, page in enumerate(pdf.pages):
        words = page_words(page, offset=i * 10000)
        lines = lines_of(words)
        layout = layout_fn(lines)
        if not layout:
            continue
        top, bottom, bounds = layout
        if bottom is None:
            bottom = i * 10000 + page.height
        for w in words:
            if top < w["y"] < bottom - 1:
                w["col"] = sum(1 for b in bounds if w["x0"] >= b)
                out.append(w)
    return lines_of(out)


def find_value(pattern, text, what):
    m = re.search(pattern, text)
    if not m:
        raise Skip("nenašel jsem v PDF údaj: " + what)
    return m


def account_complete(acc):
    if DOMESTIC_RE.match(acc):
        return True
    if re.match(r"^[A-Z]{2}\d{2}", acc):
        return len(acc) >= IBAN_LENGTHS.get(acc[:2], 0)
    return False


# ================================================================ Raiffeisenbank

RB_AMOUNT_END_RE = re.compile(r"([+-]?\d[\d ]*[.,]\d{2})\s+([A-Z]{3})$")


def rb_header(page):
    words = page_words(page)
    full = "\n".join(l["text"] for l in lines_of(words))
    left = "\n".join(l["text"] for l in lines_of([w for w in words if w["x0"] < page.width * 0.55]))
    acc = find_value(r"Číslo účtu:\s*(\S+)/(\d{4})\s+([A-Z]{3})", left, "Číslo účtu")
    period = find_value(r"Pořadové č\. výpisu:\s*(\d+)\s+za období:\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})\s*-\s*"
                        r"(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})", full, "Pořadové č. výpisu")
    name_m = re.search(r"Název účtu:\s*(.+)", left)
    return {
        "account": acc.group(1) + "/" + acc.group(2),
        "currency": acc.group(3),
        "name": name_m.group(1).strip() if name_m else "",
        "opening": to_dec(find_value(r"Počáteční zůstatek:\s*" + NUM, left, "Počáteční zůstatek").group(1)),
        "credit": to_dec(find_value(r"Příjmy celkem:\s*" + NUM, left, "Příjmy celkem").group(1)),
        "debit": to_dec(find_value(r"Výdaje celkem:\s*" + NUM, left, "Výdaje celkem").group(1)),
        "closing": to_dec(find_value(r"Konečný zůstatek:\s*" + NUM, left, "Konečný zůstatek").group(1)),
        "number": int(period.group(1)),
        "date_from": to_date(period.group(2)),
        "date_to": to_date(period.group(3)),
    }


def rb_layout(lines):
    head = next((l for l in lines if l["text"].startswith("Datum Kategorie")), None)
    last = next((l for l in lines if l["text"].startswith("Kód transakce")), None)
    if not head or not last:
        return None
    x = {w["text"]: w["x0"] for w in head["words"]}
    try:
        bounds = [x["Kategorie"] - 3, x["Typ"] - 3, x["VS"] - 3, x["Poplatek"] - 3]
    except KeyError:
        return None
    footer = min([l["y"] for l in lines if l["text"].startswith("Strana ")] or [None], key=lambda v: v or 1e9)
    return last["y"] + 4, footer, bounds


def rb_split(rows):
    blocks, cur, has_code, skip = [], None, False, False
    for row in rows:
        text = row["text"]
        if text.startswith("Zpráva pro klienta"):
            break
        if text.startswith("V rámci souhrnné položky"):
            skip = True
            continue
        c0 = col_text(row, 0)
        if DATE_RE.match(c0) and RB_AMOUNT_END_RE.search(col_text(row, 4)) and (cur is None or has_code):
            cur, has_code, skip = [], False, False
            blocks.append(cur)
        if cur is None or skip:
            continue
        if re.fullmatch(r"\d{5,}", c0):
            has_code = True
        cur.extend(row["words"])
    return blocks


def rb_transaction(words):
    col = {i: lines_of([w for w in words if w["col"] == i]) for i in range(5)}
    c0 = col[0]
    r1 = c0[0]["y"]
    dates = [l for l in c0 if DATE_RE.match(l["text"])]
    codes = [l for l in c0 if re.fullmatch(r"\d{5,}", l["text"])]
    posted = to_date(dates[0]["text"])
    valuta = to_date(dates[1]["text"]) if len(dates) > 1 else posted
    r2 = dates[1]["y"] if len(dates) > 1 else r1 + 11
    code = codes[0]["text"] if codes else ""
    r3 = codes[0]["y"] if codes else r2 + 11

    # částka (a případný poplatek před ní)
    amount_line = min(col[4], key=lambda l: abs(l["y"] - r1))
    m = RB_AMOUNT_END_RE.search(amount_line["text"])
    amount, currency = to_dec(m.group(1)), m.group(2)
    fee = amount_line["text"][:m.start()].strip()

    # kategorie / číslo protiúčtu / název protiúčtu
    category = " ".join(l["text"] for l in col[1] if l["y"] <= r1 + 2)
    rest = [l for l in col[1] if l["y"] > r1 + 2]
    account = ""
    if rest and abs(rest[0]["y"] - r2) <= 3 and re.match(r"^(\d|[A-Z]{2}\d{2})\S*$", rest[0]["text"]):
        account = rest.pop(0)["text"]
        tail = r"[A-Z0-9]+" if account[:1].isalpha() else r"[0-9/-]+"
        while rest and not account_complete(account) and re.fullmatch(tail, rest[0]["text"]):
            account += rest.pop(0)["text"]
    name = " ".join(l["text"] for l in rest)

    # typ transakce / zpráva / poznámka
    typ = " ".join(l["text"] for l in col[2] if l["y"] < r2 - 1.5)
    all_msg = " ".join(l["text"] for l in col[2] if l["y"] >= r2 - 1.5)
    message = re.sub(r"\b(VS|KS|SS):\s*\S*", "", all_msg)
    message = re.sub(r"\s+", " ", message).strip()

    # VS / KS / SS – ze sloupce, jinak ze zprávy
    sym = {"VS": "", "KS": "", "SS": ""}
    for l in col[3]:
        key = min((abs(l["y"] - r1), "VS"), (abs(l["y"] - r2), "KS"), (abs(l["y"] - r3), "SS"))[1]
        if l["text"].isdigit() and not sym[key]:
            sym[key] = l["text"]
    for k in sym:
        if not sym[k]:
            mm = re.search(k + r":\s*(\d+)", all_msg)
            if mm:
                sym[k] = mm.group(1)

    # krátký popis (do GPC se vejde 20 znaků)
    if "PK:" in all_msg:  # platba kartou / bankomat: místo jména držitele karty obchodník
        after = all_msg.split("PK:", 1)[1].split(None, 1)
        parts = [p.strip() for p in (after[1] if len(after) > 1 else "").split(";")]
        parts = [p for p in parts if p and not re.fullmatch(r"\d+([.,]\d+)?\s*[A-Z]{3}", p)]
        desc = parts[0] if parts else name
        if "bankomat" in (category + " " + typ).lower():
            desc = "Výběr z bankomatu"
    elif category.startswith("Poplatek"):
        desc = "Poplatek " + typ
    else:
        desc = name or message or typ or category

    return {
        "posted": posted, "valuta": valuta, "amount": amount, "currency": currency,
        "fee": fee, "account": account, "vs": sym["VS"], "ks": sym["KS"], "ss": sym["SS"],
        "code": code, "desc": desc,
    }


def parse_rb(pdf):
    h = rb_header(pdf.pages[0])
    txns = [rb_transaction(b) for b in rb_split(table_words(pdf, rb_layout))]
    return h, txns


# ================================================================ Fio banka

FIO_AMOUNT_RE = re.compile(r"^-?\d[\d ]*,\d{2}$")
FIO_CURRENCY = {"Kč": "CZK", "KČ": "CZK"}


def fio_header(page):
    words = page_words(page)
    left = "\n".join(l["text"] for l in lines_of([w for w in words if w["x0"] < page.width * 0.5]))
    acc = find_value(r"Číslo účtu:\s*(\d[\d-]*/\d{4})", left, "Číslo účtu")
    number = find_value(r"(?:Číslo výpisu|Spisová značka):\s*(\d+)/\d{4}", left, "Číslo výpisu")
    period = find_value(r"Výpis za období\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*-\s*(\d{1,2}\.\d{1,2}\.\d{4})",
                        left, "Výpis za období")
    cur = find_value(r"Měna účtu\s+(\S+)", left, "Měna účtu").group(1)
    owner = re.search(r"Majitel účtu:\s*(.+)", left)
    name = ""
    if owner:  # "Firma, s.r.o., Ulice 12 ..." -> "Firma, s.r.o."
        parts = []
        for p in owner.group(1).split(", "):
            if re.search(r"\d", p):
                break
            parts.append(p)
        name = ", ".join(parts) or owner.group(1)
    return {
        "account": acc.group(1),
        "currency": FIO_CURRENCY.get(cur, cur.upper()),
        "name": name.strip(),
        "opening": to_dec(find_value(r"Starý zůstatek\s+" + NUM, left, "Starý zůstatek").group(1)),
        "credit": abs(to_dec(find_value(r"Suma příjmů\s+" + NUM, left, "Suma příjmů").group(1))),
        "debit": abs(to_dec(find_value(r"Suma výdajů\s+" + NUM, left, "Suma výdajů").group(1))),
        "closing": to_dec(find_value(r"Nový zůstatek\s+" + NUM, left, "Nový zůstatek").group(1)),
        "number": int(number.group(1)),
        "date_from": to_date(period.group(1).replace(".", ". ")),
        "date_to": to_date(period.group(2).replace(".", ". ")),
    }


def fio_layout(lines):
    head = next((l for l in lines if l["text"].startswith("Datum účtování")), None)
    last = next((l for l in lines if l["text"].startswith("Uživatelský symbol")), None)
    if not head or not last:
        return None
    x = {w["text"]: w["x0"] for w in head["words"]}
    try:
        bounds = [x["Operace"] - 3, x["Číslo"] - 3, x["Částka"] - 70]
    except KeyError:
        return None
    footer = [l["y"] for l in lines if re.fullmatch(r"\d+ z \d+", l["text"]) or l["text"].startswith("Fio banka, a.s.")]
    return last["y"] + 4, (min(footer) if footer else None), bounds


def fio_split(rows):
    blocks, cur = [], None
    for row in rows:
        if "konec sestavy" in row["text"]:
            break
        if DATE_RE.match(col_text(row, 0)) and FIO_AMOUNT_RE.match(col_text(row, 3)):
            cur = []
            blocks.append(cur)
        if cur is not None:
            cur.extend(row["words"])
    return blocks


def fio_transaction(words, currency):
    lines = lines_of(words)
    col = {i: lines_of([w for w in words if w["col"] == i]) for i in range(4)}
    r1 = lines[0]["y"]
    dates = [l for l in col[0] if DATE_RE.match(l["text"])]
    ids = [l for l in col[0] if re.fullmatch(r"\d{5,}", l["text"])]
    posted = to_date(dates[0]["text"])
    valuta = to_date(dates[1]["text"]) if len(dates) > 1 else posted
    code = ids[0]["text"] if ids else ""
    r_id = ids[0]["y"] if ids else (dates[-1]["y"] + 12)

    amount = to_dec(col_text(lines[0], 3))
    operace = " ".join(l["text"] for l in col[1] if l["y"] <= r1 + 2)
    upresneni = " ".join(l["text"] for l in col[1] if r1 + 2 < l["y"] < r_id - 1.5)
    account = " ".join(l["text"] for l in col[2] if l["y"] <= r1 + 2).replace(" ", "")
    name = " ".join(l["text"] for l in col[2] if r1 + 2 < l["y"] < r_id - 1.5)

    # od řádku s ID operace dál: symboly, zpráva pro příjemce, poznámka (přes celou šířku)
    after = [l for l in lines if l["y"] >= r_id - 1.5]
    after_text = [" ".join(w["text"] for w in l["words"] if w["col"] != 0) for l in after]
    sym_text = " ".join(after_text)
    sym = {}
    for k in ("VS", "KS", "SS"):
        mm = re.search(r"\b" + k + r":\s*(\d+)", sym_text)
        sym[k] = mm.group(1) if mm else ""
    messages = [t for t in after_text if t and not re.fullmatch(r"((VS|KS|SS):\s*\d*,?\s*)+", t)]

    if "kartou" in operace.lower():
        desc = re.sub(r"^Nákup:\s*", "", upresneni).split(",")[0]
    elif name:
        desc = name
    elif messages:
        desc = messages[-1]  # poslední řádek bývá vlastní poznámka plátce (např. "nájem 1/25")
    else:
        desc = upresneni or operace

    return {
        "posted": posted, "valuta": valuta, "amount": amount, "currency": currency,
        "fee": "", "account": account if account_complete(account) else "",
        "vs": sym["VS"], "ks": sym["KS"], "ss": sym["SS"], "code": code, "desc": desc,
    }


def parse_fio(pdf):
    h = fio_header(pdf.pages[0])
    txns = [fio_transaction(b, h["currency"]) for b in fio_split(table_words(pdf, fio_layout))]
    return h, txns


# ================================================================ Česká spořitelna

CS_AMOUNT_RE = re.compile(r"^[+-]?\d[\d ]*\.\d{2}$")
CS_CARD_RE = re.compile(r"^[X\d]{8,}\s+d\.tran\.(\d{1,2}\.\d{1,2}\.\d{4})")
# Svislé vzdálenosti od prvního řádku pohybu (v bodech). Druhý řádek "Položky"
# (např. "okamžitá") je o 9.6 níž a posouvá řádky se symboly; popis začíná až o 11.1 níž.
CS_SECOND_LINE_MAX = 10.4
CS_KS_OFFSET = 9.45
CS_SS_OFFSET = 20.25
CS_SYM_TOL = 1.2


def cs_header(pdf):
    page = pdf.pages[0]
    words = page_words(page)
    full = "\n".join(l["text"] for l in lines_of(words))
    left = "\n".join(l["text"] for l in lines_of([w for w in words if w["x0"] < page.width * 0.5]))
    acc = find_value(r"Číslo účtu/kód banky:\s*(\d[\d-]*/\d{4})", full, "Číslo účtu/kód banky")
    number = find_value(r"Číslo výpisu:\s*(\d+)", full, "Číslo výpisu")
    period = find_value(r"Období:\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*-\s*(\d{1,2}\.\d{1,2}\.\d{4})", full, "Období")
    name_m = re.search(r"Název účtu:\s*(.+)", left)
    h = {
        "account": acc.group(1),
        "currency": find_value(r"Měna účtu:\s*([A-Z]{3})", left, "Měna účtu").group(1),
        "name": name_m.group(1).strip() if name_m else "",
        "opening": to_dec(find_value(r"Počáteční zůstatek:\s*" + NUM, left, "Počáteční zůstatek").group(1)),
        "credit": abs(to_dec(find_value(r"Celkem přišlo:\s*" + NUM, left, "Celkem přišlo").group(1))),
        "debit": abs(to_dec(find_value(r"Celkem odešlo:\s*" + NUM, left, "Celkem odešlo").group(1))),
        "closing": to_dec(find_value(r"Konečný zůstatek:\s*" + NUM, left, "Konečný zůstatek").group(1)),
        "number": int(number.group(1)),
        "date_from": to_date(period.group(1)),
        "date_to": to_date(period.group(2)),
    }
    # "Počet položek na výpise  47  4" (odepsáno, připsáno) – další kontrola, když na výpisu je
    for p in pdf.pages:
        text = "\n".join(l["text"] for l in lines_of(page_words(p)))
        m = re.search(r"Počet položek na výpise\s+(\d+)\s+(\d+)", text)
        if m:
            h["count_debit"], h["count_credit"] = int(m.group(1)), int(m.group(2))
            break
    return h


def cs_layout(lines):
    head = next((l for l in lines if l["text"].startswith("Zaúčtováno Položka")), None)
    last = next((l for l in lines if l["text"].startswith("Popis Kurz")), None)
    if not head or not last:
        return None
    x = {}
    for w in head["words"]:
        x.setdefault(w["text"], w["x0"])
    try:
        bounds = [x["Položka"] - 3, x["Číslo"] - 3, x["Variabilní"] - 3, x["Částka"] - 52]
    except KeyError:
        return None
    footer = [l["y"] for l in lines if l["y"] > last["y"] and (
        l["text"].startswith("Pokračování na další straně") or l["text"].startswith("Česká spořitelna, a.s."))]
    return last["y"] + 4, (min(footer) if footer else None), bounds


def cs_split(rows):
    """Pohyb začíná řádkem s datem a částkou. Řádek s datem bez částky je hlavička skupiny
    (např. "Ceny za služby"); její položky jsou řádky s částkou bez data."""
    blocks, cur, group = [], None, None
    for row in rows:
        c0, c1, c2, c4 = col_text(row, 0), col_text(row, 1), col_text(row, 2), col_text(row, 4)
        if c2.startswith("Konečný zůstatek:") or row["text"].startswith("SHRNUTÍ POHYBŮ"):
            break
        has_amount = bool(CS_AMOUNT_RE.match(c4))
        if DATE_RE.match(c0):
            if not has_amount:
                group, cur = {"date": c0, "label": c1}, None
                continue
            group, cur = None, {"words": [], "group": None}
            blocks.append(cur)
        elif has_amount and group is not None and c1 and not c0:
            cur = {"words": [], "group": group}
            blocks.append(cur)
        if cur is not None:
            cur["words"].extend(row["words"])
    return blocks


def cs_transaction(block, h, seq):
    words = block["words"]
    lines = lines_of(words)
    col = {i: lines_of([w for w in words if w["col"] == i]) for i in range(5)}
    r1 = lines[0]["y"]
    if max(w["y"] for w in words) - r1 > 5000:  # stránky jsou v y posunuté o 10000
        raise ValueError("pohyb č. {}: pokračuje na další straně, to převodník neumí".format(seq))
    t = {
        "amount": to_dec(col_text(lines[0], 4)), "currency": h["currency"], "fee": "",
        "account": "", "vs": "", "ks": "", "ss": "",
        # výpis ČS nemá ID pohybu: číslo dokladu = rok (2 číslice) + číslo výpisu (3) + pořadí pohybu (4)
        "code": "{:02d}{:03d}{:04d}".format(h["date_to"].year % 100, h["number"] % 1000, seq),
    }
    if block["group"]:
        t["posted"] = t["valuta"] = to_date(block["group"]["date"])
        t["desc"] = " ".join(l["text"] for l in col[1]) or block["group"]["label"]
        return t

    posted = to_date(col_text(lines[0], 0))
    kind_lines = [l for l in col[1] if l["y"] - r1 < CS_SECOND_LINE_MAX]
    kind = " ".join(l["text"] for l in kind_lines)
    shift = max([l["y"] - r1 for l in kind_lines if l["y"] - r1 > 3] or [0])

    account = "".join(l["text"] for l in col[2] if l["y"] - r1 < 3).replace(" ", "")
    name = " ".join(l["text"] for l in col[2]
                    if abs(l["y"] - r1 - shift - CS_KS_OFFSET) <= CS_SYM_TOL)

    # ČS vynechává prázdné řádky: bez konstantního symbolu je specifický symbol v prvním řádku symbolů
    sym = {"VS": "", "KS": "", "SS": ""}
    first = second = ""
    for l in col[3]:
        d = l["y"] - r1
        if not l["text"].isdigit():
            continue
        if d < 3:
            sym["VS"] = l["text"]
            continue
        if any(abs(c["y"] - l["y"]) <= 2 for c in col[1]):
            continue  # text popisu / platby kartou, který přetekl do sloupce symbolů
        d -= shift
        if abs(d - CS_KS_OFFSET) <= CS_SYM_TOL:
            first = l["text"]
        elif abs(d - CS_SS_OFFSET) <= CS_SYM_TOL:
            second = l["text"]
        elif d < CS_SS_OFFSET + CS_SYM_TOL:
            raise ValueError("pohyb č. {}: nečekaná poloha symbolu na výpisu".format(seq))
    if len(first) > 4:  # konstantní symbol má nejvýš 4 číslice
        if second:
            raise ValueError("pohyb č. {}: symbol delší než 4 číslice v řádku konstantního symbolu".format(seq))
        sym["SS"], sym["KS"] = first, ""
    else:
        sym["KS"], sym["SS"] = first, second

    # platba kartou / výběr z bankomatu: "XXXXXXXXXXXX1234 d.tran.DD.MM.RRRR   CZ Město Obchodník"
    card = next((l for l in col[1] if CS_CARD_RE.match(l["text"])), None)
    rest = [l for l in col[1] if l["y"] - r1 >= CS_SECOND_LINE_MAX and (card is None or l["y"] < card["y"] - 2)]
    dates = [l for l in rest if DATE_RE.match(l["text"])]
    popis = " ".join(l["text"] for l in rest if not DATE_RE.match(l["text"]))

    if dates:
        valuta = to_date(dates[-1]["text"])  # "Provedeno"
    elif card:
        valuta = to_date(CS_CARD_RE.match(card["text"]).group(1))
    else:
        valuta = posted

    if card:
        place = [w["text"] for w in sorted(words, key=lambda w: w["x0"])
                 if w["col"] >= 2 and abs(w["y"] - card["y"]) <= 2]
        if place and re.fullmatch(r"[A-Z]{2}", place[0]):
            place = place[1:]  # kód země
        desc = " ".join(place) or kind
        if "bankomat" in kind.lower():
            desc = "Výběr z bankomatu"
    else:
        desc = name or popis or kind

    t.update({
        "posted": posted, "valuta": valuta,
        "account": account if account_complete(account) else "",
        "vs": sym["VS"], "ks": sym["KS"], "ss": sym["SS"], "desc": desc,
    })
    return t


def parse_cs(pdf):
    h = cs_header(pdf)
    blocks = cs_split(table_words(pdf, cs_layout))
    return h, [cs_transaction(b, h, i + 1) for i, b in enumerate(blocks)]


# ================================================================ UniCredit Bank

UC_NUM = r"(-?[0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})"
UC_AMOUNT_RE = re.compile(r"^-?[0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2}$")
UC_DATE = r"([0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4})"
UC_CARD_RE = re.compile(r"^[0-9]{4}-[0-9X]{4}-[0-9X]{4}-[0-9X]{4}$")
UC_ORIGINAL_RE = re.compile(r"^[A-Z]{3} [0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2}$")
UC_TERMINAL_RE = re.compile(r"^[0-9A-Z]{4,12}, +(.+)$")
UC_SYM_RE = re.compile(r"(?<![0-9A-Za-zÀ-ɏ])"
                       r"(VS|KS|SS|Variabilní symbol|Konstantní symbol|Specifický symbol)[ :]*([0-9]+)")
# symboly se berou jen z řádku, který popiskem symbolu začíná (ne ze jména ani ze zprávy pro příjemce)
UC_SYM_LINE_RE = re.compile(r"^(?:VS|KS|SS|Variabilní symbol|Konstantní symbol|Specifický symbol)"
                            r"(?![A-Za-z\u00c0-\u024f])")
UC_TABLE_HEAD = "Datum Valuta Transakce"
# Částka je vytištěná o necelý bod výš než datum pohybu a první řádek popisu o půl bodu níž;
# další řádky popisu jsou po 8.35 bodu a mezi pohyby je mezera 10.5 bodu.
UC_HEAD_TOL = 3.0
# Částky jsou zarovnané vpravo: pravý okraj výdajů je 3.8 bodu za nadpisem "Výdaje", zůstatek až o 30 bodů dál.
UC_DEBIT_EDGE = 10.0


def uc_dec(s):
    return to_dec(s.replace(".", ""))


def uc_header(pdf):
    page = pdf.pages[0]
    words = page_words(page)
    lines = lines_of(words, tol=3.0)  # hodnoty jsou až o 2.4 bodu níž než první slovo jejich řádku
    table = next((l for l in lines if l["text"].startswith(UC_TABLE_HEAD)), None)
    if table is None:
        raise Skip("nenašel jsem v PDF údaj: tabulka pohybů")
    x = {}
    for w in table["words"]:
        x.setdefault(w["text"], w)
    if "Příjmy" not in x or "Výdaje" not in x:
        raise Skip("nenašel jsem v PDF údaj: tabulka pohybů")
    lines = [l for l in lines if l["y"] < table["y"]]
    text = "\n".join(l["text"] for l in lines)

    iban = "".join(find_value(r"IBAN\s+(CZ[0-9]{2}(?: ?[0-9]{4}){5})", text, "IBAN").group(1).split())
    prefix, number = iban[8:14].lstrip("0"), iban[14:24].lstrip("0")
    period = find_value(r"Období výpisu\s+" + UC_DATE + r"\s*-\s*" + UC_DATE, text, "Období výpisu")
    h = {
        "account": (prefix + "-" if prefix else "") + number + "/" + iban[4:8],
        "currency": find_value(r"Měna\s+([A-Z]{3})", text, "Měna").group(1),
        "name": "",
        "opening": uc_dec(find_value(r"Počáteční zůstatek\s+" + UC_NUM, text, "Počáteční zůstatek").group(1)),
        "credit": abs(uc_dec(find_value(r"Příjmy\s+" + UC_NUM, text, "Příjmy").group(1))),
        "debit": abs(uc_dec(find_value(r"Výdaje\s+" + UC_NUM, text, "Výdaje").group(1))),
        "closing": uc_dec(find_value(r"Konečný zůstatek\s+" + UC_NUM, text, "Konečný zůstatek").group(1)),
        "number": int(find_value(r"Číslo výpisu / rok\s+([0-9]+)\s*/\s*[0-9]{4}", text, "Číslo výpisu").group(1)),
        "date_from": to_date(period.group(1)),
        "date_to": to_date(period.group(2)),
        # sloupce částek: levý okraj nadpisu "Příjmy", levý a pravý okraj nadpisu "Výdaje"
        "columns": (x["Příjmy"]["x0"], x["Výdaje"]["x0"], x["Výdaje"]["x1"]),
    }
    # název účtu je první řádek adresy vpravo, mezi řádkem s IBAN a řádkem "Strana"
    top = next(l["y"] for l in lines if "IBAN" in l["text"])
    bottom = next((l["y"] for l in lines if l["text"].startswith("Strana")), table["y"])
    address = lines_of([w for w in words if w["x0"] > page.width * 0.5 and top + 3 < w["y"] < bottom - 3])
    if address:
        h["name"] = address[0]["text"]
    credit_n = re.search(r"Počet kreditních obratů\s+([0-9]+)", text)
    debit_n = re.search(r"Počet debetních obratů\s+([0-9]+)", text)
    if credit_n and debit_n:
        h["count_credit"], h["count_debit"] = int(credit_n.group(1)), int(debit_n.group(1))
    return h


def uc_layout(lines):
    head = next((l for l in lines if l["text"].startswith(UC_TABLE_HEAD)), None)
    if not head:
        return None
    x = {}
    for w in head["words"]:
        x.setdefault(w["text"], w["x0"])
    if "Valuta" not in x or "Transakce" not in x:
        return None
    footer = [l["y"] for l in lines if l["y"] > head["y"]
              and l["text"].startswith("UniCredit Bank Czech Republic and Slovakia")]
    return head["y"] + 4, (min(footer) if footer else None), [x["Valuta"] - 3, x["Transakce"] - 3]


def uc_split(rows):
    """Pohyb začíná datem ve sloupci Datum; patří k němu všechno až do dalšího data.
    Tabulka končí řádkem "Konečný zůstatek"."""
    words = [w for row in rows for w in row["words"]]
    anchors = sorted((w for w in words if w["col"] == 0 and DATE_RE.match(w["text"])), key=lambda w: w["y"])
    blocks = [{"anchor": a, "words": []} for a in anchors]
    for w in words:
        i = sum(1 for a in anchors if a["y"] - UC_HEAD_TOL <= w["y"]) - 1
        if i >= 0:
            blocks[i]["words"].append(w)
    out = []
    for b in blocks:
        first = sorted((w for w in b["words"] if w["col"] == 2 and w["y"] - b["anchor"]["y"] <= UC_HEAD_TOL),
                       key=lambda w: w["x0"])
        if " ".join(w["text"] for w in first).startswith("Konečný zůstatek"):
            break
        out.append(b)
    return out


def uc_transaction(block, h, seq):
    anchor, words = block["anchor"], block["words"]
    if not words:  # dvě data ve sloupci Datum těsně pod sebou
        raise ValueError("pohyb č. {}: nečekané rozložení sloupce Datum".format(seq))
    if max(w["y"] for w in words) - anchor["y"] > 5000:  # stránky jsou v y posunuté o 10000
        raise ValueError("pohyb č. {}: pokračuje na další straně, to převodník neumí".format(seq))
    credit_x0, debit_x0, debit_x1 = h["columns"]
    found = [w for w in words if w["col"] == 2 and w["y"] - anchor["y"] <= UC_HEAD_TOL
             and UC_AMOUNT_RE.match(w["text"]) and w["x1"] > credit_x0]
    if len(found) != 1:
        raise ValueError("pohyb č. {}: nenašel jsem částku".format(seq))
    amount = uc_dec(found[0]["text"])
    in_credit = found[0]["x1"] < debit_x0
    if found[0]["x1"] > debit_x1 + UC_DEBIT_EDGE or in_credit == found[0]["text"].startswith("-"):
        raise ValueError("pohyb č. {}: částka je v nečekaném sloupci".format(seq))

    posted = to_date(anchor["text"])
    valuta = " ".join(w["text"] for w in sorted(words, key=lambda w: (w["y"], w["x0"])) if w["col"] == 1)
    if valuta and not DATE_RE.match(valuta):
        raise ValueError("pohyb č. {}: nečekaný text ve sloupci Valuta".format(seq))

    texts = [l["text"] for l in lines_of([w for w in words if w["col"] == 2 and w is not found[0]])]
    title, rest = (texts[0] if texts else ""), texts[1:]

    def labelled(label):
        return next((t[len(label):].strip() for t in rest if t.startswith(label)), "")

    account = labelled("Číslo účtu:").replace(" ", "")
    sym = {"V": "", "K": "", "S": ""}
    if any(UC_CARD_RE.match(t) for t in rest):
        # platba kartou / výběr z bankomatu: po řádku s původní částkou ("CZK 250,00")
        # následuje "číslo terminálu, obchodník" a "město, země"
        i = next((i for i, t in enumerate(rest) if UC_ORIGINAL_RE.match(t)), None)
        place = rest[i + 1] if i is not None and i + 1 < len(rest) else ""
        m = UC_TERMINAL_RE.match(place)
        if m:
            place = m.group(1)
        desc = place or title
        if "bankomat" in title.lower():
            desc = "Výběr z bankomatu"
    else:
        # u výdaje je protistranou příjemce, u příjmu plátce
        names = ("Příjemce:", "Plátce:") if amount < 0 else ("Plátce:", "Příjemce:")
        desc = labelled(names[0]) or labelled(names[1]) or title
        for t in rest:
            if not UC_SYM_LINE_RE.match(t):
                continue
            for m in UC_SYM_RE.finditer(t):
                key, value = m.group(1)[0], m.group(2)
                if len(value) > 10:
                    raise ValueError("pohyb č. {}: symbol delší než 10 číslic".format(seq))
                if sym[key] and sym[key].lstrip("0") != value.lstrip("0"):
                    raise ValueError("pohyb č. {}: stejný symbol je na výpisu dvakrát s různou hodnotou".format(seq))
                if not sym[key]:
                    sym[key] = value
        if len(sym["K"].lstrip("0")) > 4:
            raise ValueError("pohyb č. {}: konstantní symbol delší než 4 číslice".format(seq))

    return {
        "amount": amount, "currency": h["currency"], "fee": "",
        "posted": posted, "valuta": to_date(valuta) if valuta else posted,
        "account": account if account_complete(account) else "",
        "vs": sym["V"], "ks": sym["K"], "ss": sym["S"], "desc": desc,
        # výpis nemá ID pohybu: číslo dokladu = rok (2 číslice) + číslo výpisu (3) + pořadí pohybu (4)
        "code": "{:02d}{:03d}{:04d}".format(h["date_to"].year % 100, h["number"] % 1000, seq),
    }


def parse_uc(pdf):
    h = uc_header(pdf)
    blocks = uc_split(table_words(pdf, uc_layout))
    return h, [uc_transaction(b, h, i + 1) for i, b in enumerate(blocks)]


# ================================================================ Komerční banka

KB_NUM = r"(-?[0-9]{1,3}(?: [0-9]{3})*,[0-9]{2})"
KB_AMOUNT_RE = re.compile(r"^-?[0-9]{1,3}(?: [0-9]{3})*,[0-9]{2}$")
KB_DIGITS_RE = re.compile(r"^[0-9]+$")
KB_ACCOUNT_RE = re.compile(r"^(?:[0-9]{1,6}-)?[0-9]{1,16}/[0-9]{4}$")  # i vnitřní účty banky (16 číslic)
KB_IBAN_RE = re.compile(r"^[A-Z]{2}[0-9]{2}[0-9A-Z]{10,30}$")
KB_CARD_RE = re.compile(r"^[0-9]{4} [0-9*]{4} [0-9*]{4} [0-9]{4}")
KB_TABLE_HEAD = "Datum Popis transakce"
# Řádky pohybu jsou po 9.2 bodu. V 1. řádku je datum zúčtování, popis, název protiúčtu, VS a částka,
# ve 2. řádku datum transakce, identifikace, číslo protiúčtu a KS, ve 3. řádku SS.
KB_ROW = 9.2
KB_ROW_TOL = 2.0
# Symboly jsou zarovnané vpravo na pravý okraj nadpisu "VS"; částky začínají až dál vpravo.
KB_SYM_TOL = 1.0
KB_AMOUNT_GAP = 10.0


def kb_columns(line, edge, skip):
    """Text vlevo a vpravo od hranice mezi sloupci Připsáno a Odepsáno (bez prvních `skip` slov popisku)."""
    rest = line["words"][skip:]
    return (" ".join(w["text"] for w in rest if w["x0"] < edge + KB_AMOUNT_GAP),
            " ".join(w["text"] for w in rest if w["x0"] >= edge + KB_AMOUNT_GAP))


def kb_header(pdf):
    page = pdf.pages[0]
    words = page_words(page)
    lines = lines_of(words)
    table = next((l for l in lines if l["text"].startswith(KB_TABLE_HEAD)), None)
    vs = next((w for w in table["words"] if w["text"] == "VS"), None) if table else None
    popis = next((w for w in table["words"] if w["text"] == "Popis"), None) if table else None
    if vs is None or popis is None:
        raise Skip("nenašel jsem v PDF údaj: tabulka pohybů")
    text = "\n".join(l["text"] for l in lines if l["y"] < table["y"])

    period = find_value(r"Za období:\s*([0-9]{1,2})\.\s*([0-9]{1,2})\.\s*([0-9]{4})?\s*-\s*"
                        r"([0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4})", text, "Za období")
    date_to = to_date(period.group(4))
    day, month = int(period.group(1)), int(period.group(2))
    if period.group(3):
        year = int(period.group(3))
    else:  # začátek období je bez roku: stejný rok jako konec, jen přes přelom roku ten předchozí
        year = date_to.year - (1 if (month, day) > (date_to.month, date_to.day) else 0)
    h = {
        "account": find_value(r"k účtu:\s*([0-9][0-9-]*/[0-9]{4})", text, "k účtu").group(1),
        "currency": find_value(r"měna:\s*([A-Z]{3})", text, "měna").group(1),
        "name": "",
        "opening": to_dec(find_value(r"Počáteční zůstatek\s+" + KB_NUM, text, "Počáteční zůstatek").group(1)),
        "closing": to_dec(find_value(r"Konečný zůstatek\s+" + KB_NUM, text, "Konečný zůstatek").group(1)),
        "number": int(find_value(r"Číslo výpisu:\s*([0-9]+)", text, "Číslo výpisu").group(1)),
        "date_from": to_date("{}.{}.{}".format(day, month, year)),
        "date_to": date_to,
        "columns": (vs["x1"],),  # pravý okraj sloupce symbolů
        # soubor se zapíše tak, jak ho vydává sama banka (formát KM): účetní programy ho čtou ovladačem pro KB
        "km": True,
    }
    iban = re.search(r"IBAN:\s*([A-Z]{2}[0-9]{6})", text)
    if iban:
        h["iban"] = iban.group(1)  # kód země, kontrolní číslice a kód banky
    # název účtu: první řádek adresy vpravo (pod hlavičkou, nad zůstatky), řádek s "ID:" se přeskočí
    top = next((l["y"] for l in lines if "měna:" in l["text"]), 0)
    bottom = next((l["y"] for l in lines if l["text"].startswith("Počáteční zůstatek")), table["y"])
    address = lines_of([w for w in words if w["x0"] > page.width * 0.5 and top + 3 < w["y"] < bottom - 3])
    address = [l for l in address if not any(w["text"] == "ID:" for w in l["words"])]
    if address:
        h["name"] = address[0]["text"]

    # "Rekapitulace transakcí na účtu" za tabulkou: obraty a počty ve sloupcích Připsáno | Odepsáno
    # (popisky jsou v prvním sloupci; stejná slova ve zprávě pro příjemce jsou až ve sloupci Popis)
    for p in pdf.pages:
        for l in lines_of(page_words(p)):
            if l["words"][0]["x0"] >= popis["x0"] - 3:
                continue
            if l["text"].startswith("Obraty na účtu") and "credit" not in h:
                credit, debit = kb_columns(l, vs["x1"], 3)
                if (credit and not KB_AMOUNT_RE.match(credit)) or (debit and not KB_AMOUNT_RE.match(debit)):
                    raise Skip("nenašel jsem v PDF údaj: Obraty na účtu")
                h["credit"] = abs(to_dec(credit)) if credit else Decimal(0)
                h["debit"] = abs(to_dec(debit)) if debit else Decimal(0)
            elif l["text"].startswith("Celkový počet transakcí") and "count_credit" not in h:
                credit, debit = kb_columns(l, vs["x1"], 3)
                if (not credit or KB_DIGITS_RE.match(credit)) and (not debit or KB_DIGITS_RE.match(debit)):
                    h["count_credit"], h["count_debit"] = int(credit or "0"), int(debit or "0")
    if "credit" not in h:
        raise Skip("nenašel jsem v PDF údaj: Obraty na účtu")
    return h


def kb_layout(lines):
    head = next((l for l in lines if l["text"].startswith(KB_TABLE_HEAD)), None)
    if not head:
        return None
    x = {}
    for w in head["words"]:
        x.setdefault(w["text"], w)
    if "Popis" not in x or "Název" not in x or "VS" not in x:
        return None
    end = [l["y"] for l in lines if l["y"] > head["y"] and (
        l["text"].startswith("Pokračování na další straně") or l["text"].startswith("KONEČNÝ ZŮSTATEK")
        or "banka, a. s., se sídlem" in l["text"])]
    # nadpis tabulky má čtyři řádky (27.6 bodu), první pohyb začíná o 42 bodů níž
    return head["y"] + 35, (min(end) if end else None), [
        x["Popis"]["x0"] - 3, x["Název"]["x0"] - 3, x["VS"]["x1"] + KB_AMOUNT_GAP]


def kb_split(rows):
    """Pohyb začíná datem zúčtování, které má na svém řádku částku. Datum transakce o řádek níž
    částku nemá. K pohybu patří všechno až do dalšího takového data."""
    words = [w for row in rows for w in row["words"]]
    money = [w for w in words if w["col"] == 3]
    anchors = sorted((w for w in words if w["col"] == 0 and DATE_RE.match(w["text"])
                      and any(abs(m["y"] - w["y"]) <= KB_ROW_TOL for m in money)), key=lambda w: w["y"])
    blocks = [{"anchor": a, "words": []} for a in anchors]
    for w in words:
        i = sum(1 for a in anchors if a["y"] - KB_ROW_TOL <= w["y"]) - 1
        if i >= 0:
            blocks[i]["words"].append(w)
    return blocks


def kb_transaction(block, h, seq):
    anchor, words = block["anchor"], block["words"]
    if not words:  # dvě data zúčtování těsně pod sebou
        raise ValueError("pohyb č. {}: nečekané rozložení sloupce Datum".format(seq))
    if max(w["y"] for w in words) - anchor["y"] > 5000:  # stránky jsou v y posunuté o 10000
        raise ValueError("pohyb č. {}: pokračuje na další straně, to převodník neumí".format(seq))

    def in_row(w, n):
        return abs(w["y"] - anchor["y"] - n * KB_ROW) <= KB_ROW_TOL

    def is_symbol(w):
        return (w["col"] == 2 and abs(w["x1"] - h["columns"][0]) <= KB_SYM_TOL
                and bool(KB_DIGITS_RE.match(w["text"])))

    def row_text(col, n):
        return " ".join(w["text"] for w in sorted(words, key=lambda w: w["x0"]) if w["col"] == col and in_row(w, n))

    money = sorted((w for w in words if w["col"] == 3), key=lambda w: w["x0"])
    amount = " ".join(w["text"] for w in money)
    if not all(in_row(w, 0) for w in money) or not KB_AMOUNT_RE.match(amount):
        raise ValueError("pohyb č. {}: nenašel jsem částku".format(seq))

    posted = valuta = to_date(anchor["text"])
    other = [w for w in words if w["col"] == 0 and w is not anchor]
    if other:
        if len(other) != 1 or not in_row(other[0], 1) or not DATE_RE.match(other[0]["text"]):
            raise ValueError("pohyb č. {}: nečekaný text ve sloupci Datum".format(seq))
        valuta = to_date(other[0]["text"])

    sym = ["", "", ""]  # VS, KS, SS: banka řádky nevynechává, prázdný symbol nechá prázdný řádek
    for w in words:
        if not is_symbol(w):
            if w["col"] == 2 and abs(w["x1"] - h["columns"][0]) <= KB_SYM_TOL:
                # něco jiného než číslo končí na okraji sloupce symbolů (např. název slitý s VS)
                raise ValueError("pohyb č. {}: nečekaná poloha symbolu na výpisu".format(seq))
            continue
        n = next((n for n in (0, 1, 2) if in_row(w, n)), None)
        if n is None or sym[n]:
            raise ValueError("pohyb č. {}: nečekaná poloha symbolu na výpisu".format(seq))
        if len(w["text"]) > 10:
            raise ValueError("pohyb č. {}: symbol delší než 10 číslic".format(seq))
        sym[n] = w["text"]
    if len(sym[1].lstrip("0")) > 4:
        # konstantní symbol má nejvýš 4 číslice: delší číslo se do něj nezapíše, a když je místo, uloží se jako SS
        sym[1], sym[2] = "", sym[2] or sym[1]

    title = row_text(1, 0)
    party = [l["text"] for l in lines_of([w for w in words if w["col"] == 2 and not is_symbol(w)])]
    account = ""
    if party and KB_CARD_RE.match(party[0]):
        # platba kartou: číslo karty, pod ním obchodník a místo; druh platby je ve 2. řádku popisu
        desc = party[1] if len(party) > 1 else title
        if "bankomat" in (title + " " + row_text(1, 1)).lower():
            desc = "Výběr z bankomatu"
    else:
        name = []
        for t in party:
            compact = t.replace(" ", "")
            if KB_ACCOUNT_RE.match(compact) or KB_IBAN_RE.match(compact):
                account = compact
                break
            name.append(t)
        name = " ".join(name)
        # u pohybů mezi vlastními účty (úvěr, poplatky) je jako protistrana majitel účtu: popíše je druh pohybu
        desc = name if name and name.upper() != h["name"].upper() else title
        # "Platba/Výběr hotovosti platební kartou" je podle účetní výběr z bankomatu
        if "bankomat" in title.lower() or "výběr hotovosti platební kartou" in title.lower():
            desc = "Výběr z bankomatu"
        elif "výběr hotovosti" in title.lower():
            desc = title  # v názvu protiúčtu je jen typ karty

    return {
        "amount": to_dec(amount), "currency": h["currency"], "fee": "",
        "posted": posted, "valuta": valuta,
        "account": account if account_complete(account) else "",
        "vs": sym[0], "ks": sym[1], "ss": sym[2], "desc": desc,
        # identifikace transakce není číslo: číslo dokladu = rok (2 číslice) + číslo výpisu (3) + pořadí pohybu (4)
        "code": "{:02d}{:03d}{:04d}".format(h["date_to"].year % 100, h["number"] % 1000, seq),
    }


def parse_kb(pdf):
    h = kb_header(pdf)
    blocks = kb_split(table_words(pdf, kb_layout))
    return h, [kb_transaction(b, h, i + 1) for i, b in enumerate(blocks)]


# ================================================================ rozpoznání banky

BANKS = [
    # (název, poznávací znaky na 1. stránce, funkce pro čtení)
    ("Raiffeisenbank", ("RZBCCZPP", "Raiffeisenbank a.s."), parse_rb),
    ("Fio banka", ("FIOBCZPP", "Fio banka, a.s."), parse_fio),
    ("Česká spořitelna", ("GIBACZPX", "Česká spořitelna, a.s."), parse_cs),
    ("UniCredit Bank", ("BACXCZPP", "UniCredit Bank Czech Republic and Slovakia"), parse_uc),
    ("Komerční banka", ("SWIFT kód: KOMBCZPP",), parse_kb),
]


def detect_banks(page):
    """Banky, jejichž poznávací znak je na 1. stránce. Může jich být víc: výpis jedné banky
    uvádí u plateb i názvy a kódy jiných bank."""
    text = page.extract_text() or ""
    found = [(name, parser) for name, marks, parser in BANKS if any(m in text for m in marks)]
    if not found:
        raise Skip("není to výpis z podporované banky (" + ", ".join(b[0] for b in BANKS) + ")")
    return found


# ================================================================ zápis GPC

def acc16(account):
    if not account:
        return "0" * 16
    prefix, _, number = account.rpartition("-")
    return prefix.zfill(6) + number.zfill(10)


def counter_account(account):
    m = DOMESTIC_RE.match(account)
    if m:
        return acc16((m.group(1) + "-" if m.group(1) else "") + m.group(2)), m.group(3)
    if account.startswith("CZ") and len(account) == 24 and account[2:].isdigit():
        return account[8:24], account[4:8]
    return "0" * 16, "0000"  # zahraniční IBAN se do GPC nevejde


# Komerční banka (formát KM) zapisuje čísla účtů ve "vnitřním formátu": číslice N1 až N16 běžného
# zápisu (předčíslí 6 + číslo 10) v pořadí N16 N14 N15 N12 N7 N8 N9 N10 N11 N13 N1 N2 N3 N4 N5 N6.
KM_ORDER = (16, 14, 15, 12, 7, 8, 9, 10, 11, 13, 1, 2, 3, 4, 5, 6)


def km_account(account16):
    if len(account16) != 16:
        raise ValueError("číslo účtu má víc než 16 číslic, do souboru GPC se nevejde")
    return "".join(account16[i - 1] for i in KM_ORDER)


def ddmmyy(d):
    return d.strftime("%d%m%y")


def fit(s, n):
    return s[:n].ljust(n)


def cents(x):
    return str(int((abs(x) * 100).to_integral_value()))


def digits(s, n):
    return s.zfill(n)[-n:]


def gpc_header(h, debit, credit):
    own = acc16(h["account"].split("/")[0])
    tail = " " * 14
    if h.get("km"):
        own = km_account(own)
        if h.get("iban"):
            tail = h["iban"] + "MB" + " " * 4  # začátek IBAN a označení kanálu jako ve výpisu z internetového bankovnictví
    line = ("074" + own + fit(h["name"], 20)
            + ddmmyy(h["date_from"] - datetime.timedelta(days=1))
            + cents(h["opening"]).zfill(14) + ("-" if h["opening"] < 0 else "+")
            + cents(h["closing"]).zfill(14) + ("-" if h["closing"] < 0 else "+")
            + cents(debit).zfill(14) + "0"
            + cents(credit).zfill(14) + "0"
            + digits(str(h["number"]), 3) + ddmmyy(h["date_to"]) + tail)
    assert len(line) == 128
    return line


def gpc_item(h, t):
    own = acc16(h["account"].split("/")[0])
    counter, bank = counter_account(t["account"])
    kind = CURRENCY_CODES.get(t["currency"], "0000")
    if h.get("km"):
        own, counter = km_account(own), km_account(counter)
        kind = ("1" if t["currency"] == "CZK" else "2") + "001"  # KM: druh dat místo kódu měny
    line = ("075" + own + counter + digits(t["code"], 13)
            + cents(t["amount"]).zfill(12) + ("1" if t["amount"] < 0 else "2")
            + digits(t["vs"], 10) + "00" + bank + digits(t["ks"], 4) + digits(t["ss"], 10)
            + ddmmyy(t["valuta"]) + fit(t["desc"], 20) + "0"
            + kind + ddmmyy(t["posted"]))
    assert len(line) == 128
    return line


def money(x):
    return "{:,.2f}".format(x).replace(",", " ")


# ================================================================ hlavní část

def convert(pdfplumber, pdf_path, seen):
    with pdfplumber.open(str(pdf_path)) as pdf:
        skip = None
        for bank, parser in detect_banks(pdf.pages[0]):
            try:
                h, txns = parser(pdf)
                break
            except Skip as e:  # hlavička patří jiné bance: zkusí se další nalezená
                skip = skip or e
        else:
            raise skip

    key = (bank, h["account"], h["currency"], h["number"], h["date_from"], h["date_to"])
    if key in seen:
        raise Skip("stejný výpis jako {} (duplicitní soubor)".format(seen[key]))
    seen[key] = pdf_path.name

    cur = h["currency"]
    debit = sum((-t["amount"] for t in txns if t["amount"] < 0), Decimal(0))
    credit = sum((t["amount"] for t in txns if t["amount"] > 0), Decimal(0))
    problems = []
    if debit != h["debit"]:
        problems.append("výdaje {} místo {}".format(money(debit), money(h["debit"])))
    if credit != h["credit"]:
        problems.append("příjmy {} místo {}".format(money(credit), money(h["credit"])))
    if h["opening"] + credit - debit != h["closing"]:
        problems.append("konečný zůstatek nesedí")
    if h.get("count_debit") is not None:
        n_debit = sum(1 for t in txns if t["amount"] < 0)
        n_credit = len(txns) - n_debit
        if (n_debit, n_credit) != (h["count_debit"], h["count_credit"]):
            problems.append("počet pohybů {} výdajů a {} příjmů místo {} a {}".format(
                n_debit, n_credit, h["count_debit"], h["count_credit"]))
    odd = [t["code"] for t in txns if t["currency"] != cur]
    if odd:
        problems.append("pohyby v jiné měně než účet: " + ", ".join(odd))
    if problems:
        raise ValueError("načtené pohyby nesedí s výpisem ({}), soubor .gpc nevytvořen. "
                         "Načteno pohybů: {}".format("; ".join(problems), len(txns)))

    lines = [gpc_header(h, debit, credit)] + [gpc_item(h, t) for t in txns]
    out = pdf_path.with_suffix(".gpc")
    with open(str(out), "w", encoding="cp1250", errors="replace", newline="") as f:
        f.write("\r\n".join(lines) + "\r\n")

    notes = [bank, "{} pohybů".format(len(txns)), cur, "výpis č. {}".format(h["number"]),
             "{:%d.%m.%Y}–{:%d.%m.%Y}".format(h["date_from"], h["date_to"]),
             "zůstatek {} → {}".format(money(h["opening"]), money(h["closing"]))]
    fees = [t for t in txns if t["fee"]]
    if fees:
        notes.append("POZOR: u {} pohybů je vyplněn sloupec Poplatek, zkontrolujte".format(len(fees)))
    return "{} → {}  ({})".format(pdf_path.name, out.name, ", ".join(notes))


def sort_key(p):
    # originál před kopií "název (1).pdf", aby se jako duplicita přeskočila kopie
    base = re.sub(r"\s*\(\d+\)$", "", p.stem)
    return (base.lower(), base != p.stem, p.stem.lower())


def main():
    try:
        sys.stdout.reconfigure(errors="replace")
    except Exception:
        pass
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    pdfs = sorted((p for p in folder.iterdir() if p.suffix.lower() == ".pdf"), key=sort_key)
    print("Složka:", folder)
    if not pdfs:
        print("Ve složce nejsou žádné PDF soubory.")
        return
    pdfplumber = ensure_pdfplumber()
    ok = failed = skipped = 0
    seen = {}
    for p in pdfs:
        try:
            print("OK         ", convert(pdfplumber, p, seen))
            ok += 1
        except Skip as e:
            print("PŘESKOČENO ", p.name, "–", e)
            skipped += 1
        except Exception as e:
            print("CHYBA      ", p.name, "–", e)
            failed += 1
    print("\nHotovo. Převedeno: {}, přeskočeno: {}, chyby: {}.".format(ok, skipped, failed))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc()
    try:
        input("\nStiskněte Enter pro zavření okna...")
    except EOFError:
        pass

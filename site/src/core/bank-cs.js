// Česká spořitelna reader: 1:1 port of cs_header, cs_layout, cs_split, cs_transaction and parse_cs from
// reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1). Works on PageWords[]; money is integer haléře.
import {
  DATE_RE, NUM, accountComplete, colText, findValue, linesOf, pageWords, pyRe, pyStrip, tableWords, toDate, toHal,
} from "./text.js";

// Python regexes through pyRe (text.js): Python's \s, \S, . and $; re.fullmatch(p) is written ^(?:p)\Z.
// Python: re.compile(r"^[+-]?\d[\d ]*\.\d{2}$") (re.match).
const CS_AMOUNT_RE = pyRe(String.raw`^[+-]?\d[\d ]*\.\d{2}$`);
// Python: re.compile(r"^[X\d]{8,}\s+d\.tran\.(\d{1,2}\.\d{1,2}\.\d{4})") (re.match).
const CS_CARD_RE = pyRe(String.raw`^[X\d]{8,}\s+d\.tran\.(\d{1,2}\.\d{1,2}\.\d{4})`);
// Vertical distances from the first line of a transaction (points), same literals as the Python. A second
// "Položka" line (e.g. "okamžitá") is 9.6 lower and shifts the symbol rows; the description starts 11.1 lower.
const CS_SECOND_LINE_MAX = 10.4;
const CS_KS_OFFSET = 9.45;
const CS_SS_OFFSET = 20.25;
const CS_SYM_TOL = 1.2;

const ACC_RE = pyRe(String.raw`Číslo účtu/kód banky:\s*(\d[\d-]*/\d{4})`);
const NUMBER_RE = pyRe(String.raw`Číslo výpisu:\s*(\d+)`);
const PERIOD_RE = pyRe(String.raw`Období:\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*-\s*(\d{1,2}\.\d{1,2}\.\d{4})`);
const NAME_RE = pyRe(String.raw`Název účtu:\s*(.+)`);
const CURRENCY_RE = pyRe(String.raw`Měna účtu:\s*([A-Z]{3})`);
// "Počet položek na výpise  47  4" (debit items, credit items); \s+ may cross line breaks, as in Python.
const COUNT_RE = pyRe(String.raw`Počet položek na výpise\s+(\d+)\s+(\d+)`);
// Python re.fullmatch(r"[A-Z]{2}"): the country code in front of a card payment's place.
const COUNTRY_RE = pyRe(String.raw`^(?:[A-Z]{2})\Z`);
// Python str.isdigit(), ASCII only (§1).
const ALL_DIGITS_RE = /^[0-9]+$/;

const cmpNum = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Python list[i] on an empty list raises; here an explicit Error with the same text.
function first(list) {
  if (list.length === 0) throw new Error("list index out of range");
  return list[0];
}

function joinText(lines) {
  return lines.map((l) => l.text).join(" ");
}

function pageText(page) {
  return linesOf(pageWords(page)).map((l) => l.text).join("\n");
}

function csHeader(pages) {
  const page = first(pages);
  const words = pageWords(page);
  const full = linesOf(words).map((l) => l.text).join("\n");
  const left = linesOf(words.filter((w) => w.x0 < page.width * 0.5)).map((l) => l.text).join("\n");
  const acc = findValue(ACC_RE, full, "Číslo účtu/kód banky");
  const number = findValue(NUMBER_RE, full, "Číslo výpisu");
  const period = findValue(PERIOD_RE, full, "Období");
  const nameM = NAME_RE.exec(left);
  const num = (label, what) => toHal(findValue(pyRe(label + NUM), left, what)[1]);
  // Same evaluation order as the Python dict literal (decides which missing value is reported first).
  const account = acc[1];
  const currency = findValue(CURRENCY_RE, left, "Měna účtu")[1];
  const name = nameM ? pyStrip(nameM[1]) : "";
  const opening = num(String.raw`Počáteční zůstatek:\s*`, "Počáteční zůstatek");
  const credit = Math.abs(num(String.raw`Celkem přišlo:\s*`, "Celkem přišlo"));
  const debit = Math.abs(num(String.raw`Celkem odešlo:\s*`, "Celkem odešlo"));
  const closing = num(String.raw`Konečný zůstatek:\s*`, "Konečný zůstatek");
  const h = {
    account, currency, name, opening, closing, credit, debit,
    number: Number(number[1]),
    dateFrom: toDate(period[1]),
    dateTo: toDate(period[2]),
  };
  // the statement's own count of debit and credit items: one more check when the statement has it
  for (const p of pages) {
    const m = COUNT_RE.exec(pageText(p));
    if (m) {
      h.countDebit = Number(m[1]);
      h.countCredit = Number(m[2]);
      break;
    }
  }
  return h;
}

// -> null or [top, footerOrNull, bounds] (absolute y).
function csLayout(lines) {
  const head = lines.find((l) => l.text.startsWith("Zaúčtováno Položka"));
  const last = lines.find((l) => l.text.startsWith("Popis Kurz"));
  if (!head || !last) return null;
  const x = new Map();
  for (const w of head.words) if (!x.has(w.text)) x.set(w.text, w.x0); // dict.setdefault: the first one wins
  if (!["Položka", "Číslo", "Variabilní", "Částka"].every((k) => x.has(k))) return null;
  const bounds = [x.get("Položka") - 3, x.get("Číslo") - 3, x.get("Variabilní") - 3, x.get("Částka") - 52];
  const footer = lines
    .filter((l) => l.y > last.y && (l.text.startsWith("Pokračování na další straně")
      || l.text.startsWith("Česká spořitelna, a.s.")))
    .map((l) => l.y);
  return [last.y + 4, footer.length ? Math.min(...footer) : null, bounds];
}

// A transaction starts with a row holding a date and an amount. A row with a date and no amount is a group
// head (e.g. "Ceny za služby"); its items are rows with an amount and no date.
// -> [{ words, group: null | { date, label } }]
function csSplit(rows) {
  const blocks = [];
  let cur = null;
  let group = null;
  for (const row of rows) {
    const c0 = colText(row, 0);
    const c1 = colText(row, 1);
    const c2 = colText(row, 2);
    const c4 = colText(row, 4);
    if (c2.startsWith("Konečný zůstatek:") || row.text.startsWith("SHRNUTÍ POHYBŮ")) break;
    const hasAmount = CS_AMOUNT_RE.test(c4);
    if (DATE_RE.test(c0)) {
      if (!hasAmount) {
        group = { date: c0, label: c1 };
        cur = null;
        continue;
      }
      group = null;
      cur = { words: [], group: null };
      blocks.push(cur);
    } else if (hasAmount && group !== null && c1 && !c0) {
      cur = { words: [], group };
      blocks.push(cur);
    }
    if (cur !== null) cur.words.push(...row.words);
  }
  return blocks;
}

// Python "{:02d}{:03d}{:04d}".format(year % 100, number % 1000, seq) for non-negative integers.
function docCode(year, number, seq) {
  return String(year % 100).padStart(2, "0") + String(number % 1000).padStart(3, "0")
    + String(seq).padStart(4, "0");
}

function csTransaction(block, h, seq) {
  const words = block.words;
  const lines = linesOf(words);
  const col = [];
  for (let i = 0; i < 5; i++) col.push(linesOf(words.filter((w) => w.col === i)));
  const r1 = first(lines).y;
  // Python max(w["y"] for w in words): pages are 10000 apart in y, so the block's rows span two pages
  if (Math.max(...words.map((w) => w.y)) - r1 > 5000) {
    throw new Error(`pohyb č. ${seq}: pokračuje na další straně, to převodník neumí`);
  }
  const amount = toHal(colText(lines[0], 4));
  // the statement has no transaction ID: document number = two-digit year of the end date + statement
  // number (3 digits) + position on the statement (4 digits)
  const code = docCode(h.dateTo.y, h.number, seq);
  const base = { amount, currency: h.currency, fee: "", account: "", vs: "", ks: "", ss: "", code };
  if (block.group) {
    const d = toDate(block.group.date);
    return { posted: d, valuta: d, ...base, desc: joinText(col[1]) || block.group.label };
  }

  const posted = toDate(colText(lines[0], 0));
  const kindLines = col[1].filter((l) => l.y - r1 < CS_SECOND_LINE_MAX);
  const kind = joinText(kindLines);
  // Python max([...] or [0])
  const offsets = kindLines.filter((l) => l.y - r1 > 3).map((l) => l.y - r1);
  const shift = offsets.length ? Math.max(...offsets) : 0;

  const account = col[2].filter((l) => l.y - r1 < 3).map((l) => l.text).join("").replace(/ /g, "");
  const name = joinText(col[2].filter((l) => Math.abs(l.y - r1 - shift - CS_KS_OFFSET) <= CS_SYM_TOL));

  // ČS drops empty rows: without a constant symbol the specific symbol is printed in the first symbol row
  const sym = { VS: "", KS: "", SS: "" };
  let firstRow = "";
  let secondRow = "";
  for (const l of col[3]) {
    let d = l.y - r1;
    if (!ALL_DIGITS_RE.test(l.text)) continue;
    if (d < 3) {
      sym.VS = l.text;
      continue;
    }
    // description or card payment text that spilled into the symbol column
    if (col[1].some((c) => Math.abs(c.y - l.y) <= 2)) continue;
    d -= shift;
    if (Math.abs(d - CS_KS_OFFSET) <= CS_SYM_TOL) {
      firstRow = l.text;
    } else if (Math.abs(d - CS_SS_OFFSET) <= CS_SYM_TOL) {
      secondRow = l.text;
    } else if (d < CS_SS_OFFSET + CS_SYM_TOL) {
      throw new Error(`pohyb č. ${seq}: nečekaná poloha symbolu na výpisu`);
    }
  }
  if (firstRow.length > 4) { // a constant symbol has at most 4 digits (ASCII digits: length = Python len)
    if (secondRow) throw new Error(`pohyb č. ${seq}: symbol delší než 4 číslice v řádku konstantního symbolu`);
    sym.SS = firstRow;
    sym.KS = "";
  } else {
    sym.KS = firstRow;
    sym.SS = secondRow;
  }

  // card payment / ATM withdrawal: "XXXXXXXXXXXX1234 d.tran.DD.MM.RRRR   CZ Město Obchodník"
  const card = col[1].find((l) => CS_CARD_RE.test(l.text)) ?? null;
  const rest = col[1].filter((l) => l.y - r1 >= CS_SECOND_LINE_MAX && (card === null || l.y < card.y - 2));
  const dates = rest.filter((l) => DATE_RE.test(l.text));
  const popis = joinText(rest.filter((l) => !DATE_RE.test(l.text)));

  let valuta;
  if (dates.length) {
    valuta = toDate(dates[dates.length - 1].text); // "Provedeno"
  } else if (card) {
    valuta = toDate(CS_CARD_RE.exec(card.text)[1]);
  } else {
    valuta = posted;
  }

  let desc;
  if (card) {
    // Python sorted(words, key=x0): stable, by x0 only
    let place = [...words].sort((a, b) => cmpNum(a.x0, b.x0))
      .filter((w) => w.col >= 2 && Math.abs(w.y - card.y) <= 2)
      .map((w) => w.text);
    if (place.length && COUNTRY_RE.test(place[0])) place = place.slice(1); // country code
    desc = place.join(" ") || kind;
    if (kind.toLowerCase().includes("bankomat")) desc = "Výběr z bankomatu";
  } else {
    desc = name || popis || kind;
  }

  return {
    posted, valuta, ...base,
    account: accountComplete(account) ? account : "",
    vs: sym.VS, ks: sym.KS, ss: sym.SS, desc,
  };
}

// PageWords[] -> { header, txns }
export function parseCs(pages) {
  const header = csHeader(pages);
  const blocks = csSplit(tableWords(pages, csLayout));
  const txns = blocks.map((b, i) => csTransaction(b, header, i + 1));
  return { header, txns };
}

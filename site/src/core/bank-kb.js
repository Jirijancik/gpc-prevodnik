// Komerční banka reader: 1:1 port of kb_columns, kb_header, kb_layout, kb_split, kb_transaction and parse_kb from
// reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1). Works on PageWords[]; money is integer haléře.
import { SkipError } from "./errors.js";
import { DATE_RE, accountComplete, findValue, linesOf, pageWords, pyRe, tableWords, toDate, toHal } from "./text.js";

// Python regexes through pyRe (text.js): Python's \s and $ (which also matches before a final \n).
// The KB_* patterns use explicit [0-9].
const KB_NUM = "(-?[0-9]{1,3}(?: [0-9]{3})*,[0-9]{2})";
const KB_AMOUNT_RE = pyRe(String.raw`^-?[0-9]{1,3}(?: [0-9]{3})*,[0-9]{2}$`);
const KB_DIGITS_RE = pyRe(String.raw`^[0-9]+$`);
// also the bank's internal accounts (16 digits)
const KB_ACCOUNT_RE = pyRe(String.raw`^(?:[0-9]{1,6}-)?[0-9]{1,16}/[0-9]{4}$`);
const KB_IBAN_RE = pyRe(String.raw`^[A-Z]{2}[0-9]{2}[0-9A-Z]{10,30}$`);
const KB_CARD_RE = pyRe(String.raw`^[0-9]{4} [0-9*]{4} [0-9*]{4} [0-9]{4}`);
const KB_TABLE_HEAD = "Datum Popis transakce";
// Rows of a transaction are 9.2 pt apart. Row 1: posting date, description, counterparty name, VS and amount;
// row 2: transaction date, identification, counter-account and KS; row 3: SS.
const KB_ROW = 9.2;
const KB_ROW_TOL = 2.0;
// Symbols are right-aligned on the right edge of the "VS" heading; amounts start further right.
const KB_SYM_TOL = 1.0;
const KB_AMOUNT_GAP = 10.0;

const PERIOD_RE = pyRe(String.raw`Za období:\s*([0-9]{1,2})\.\s*([0-9]{1,2})\.\s*([0-9]{4})?\s*-\s*`
  + String.raw`([0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4})`);
const ACCOUNT_RE = pyRe(String.raw`k účtu:\s*([0-9][0-9-]*/[0-9]{4})`);
const CURRENCY_RE = pyRe(String.raw`měna:\s*([A-Z]{3})`);
const OPENING_RE = pyRe(String.raw`Počáteční zůstatek\s+` + KB_NUM);
const CLOSING_RE = pyRe(String.raw`Konečný zůstatek\s+` + KB_NUM);
const NUMBER_RE = pyRe(String.raw`Číslo výpisu:\s*([0-9]+)`);
const IBAN_RE = pyRe(String.raw`IBAN:\s*([A-Z]{2}[0-9]{6})`);

const cmpNum = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Text left and right of the boundary between the Připsáno and Odepsáno columns, without the first `skip`
// words (the label). -> [credit, debit]
function kbColumns(line, edge, skip) {
  const rest = line.words.slice(skip);
  return [
    rest.filter((w) => w.x0 < edge + KB_AMOUNT_GAP).map((w) => w.text).join(" "),
    rest.filter((w) => w.x0 >= edge + KB_AMOUNT_GAP).map((w) => w.text).join(" "),
  ];
}

function kbHeader(pages) {
  if (pages.length === 0) throw new Error("list index out of range");
  const page = pages[0];
  const words = pageWords(page);
  const lines = linesOf(words);
  const table = lines.find((l) => l.text.startsWith(KB_TABLE_HEAD)) ?? null;
  const vs = table ? table.words.find((w) => w.text === "VS") ?? null : null;
  const popis = table ? table.words.find((w) => w.text === "Popis") ?? null : null;
  if (vs === null || popis === null) throw new SkipError("nenašel jsem v PDF údaj: tabulka pohybů");
  const text = lines.filter((l) => l.y < table.y).map((l) => l.text).join("\n");

  const period = findValue(PERIOD_RE, text, "Za období");
  const dateTo = toDate(period[4]);
  const day = Number(period[1]);
  const month = Number(period[2]);
  let year;
  if (period[3]) {
    year = Number(period[3]);
  } else {
    // the start of the period has no year: the year of the end, the year before across New Year
    const later = month > dateTo.m || (month === dateTo.m && day > dateTo.d); // Python (month, day) > (m, d)
    year = dateTo.y - (later ? 1 : 0);
  }
  // Same evaluation order as the Python dict literal (decides which missing value is reported first).
  const account = findValue(ACCOUNT_RE, text, "k účtu")[1];
  const currency = findValue(CURRENCY_RE, text, "měna")[1];
  const opening = toHal(findValue(OPENING_RE, text, "Počáteční zůstatek")[1]);
  const closing = toHal(findValue(CLOSING_RE, text, "Konečný zůstatek")[1]);
  const number = Number(findValue(NUMBER_RE, text, "Číslo výpisu")[1]);
  // Python to_date("{}.{}.{}".format(day, month, year))
  const dateFrom = toDate(`${day}.${month}.${year}`);
  const h = {
    account, currency, name: "", opening, closing, number, dateFrom, dateTo,
    columns: [vs.x1], // right edge of the symbol column
    // the file is written the way the bank itself writes it (KM format): accounting programs read it with
    // their Komerční banka driver
    km: true,
  };
  const iban = IBAN_RE.exec(text);
  if (iban) h.iban = iban[1]; // country code, check digits and bank code
  // account name: first address line on the right (below the head, above the balances); the "ID:" line is skipped
  const top = lines.find((l) => l.text.includes("měna:"))?.y ?? 0;
  const bottom = lines.find((l) => l.text.startsWith("Počáteční zůstatek"))?.y ?? table.y;
  const address = linesOf(words.filter((w) => w.x0 > page.width * 0.5 && top + 3 < w.y && w.y < bottom - 3))
    .filter((l) => !l.words.some((w) => w.text === "ID:"));
  if (address.length) h.name = address[0].text;

  // "Rekapitulace transakcí na účtu" after the table: turnovers and counts in the columns Připsáno | Odepsáno
  // (the labels are in the first column; the same words in a payment message start in the Popis column)
  for (const p of pages) {
    for (const l of linesOf(pageWords(p))) {
      if (l.words[0].x0 >= popis.x0 - 3) continue;
      if (l.text.startsWith("Obraty na účtu") && !("credit" in h)) {
        const [credit, debit] = kbColumns(l, vs.x1, 3);
        if ((credit && !KB_AMOUNT_RE.test(credit)) || (debit && !KB_AMOUNT_RE.test(debit))) {
          throw new SkipError("nenašel jsem v PDF údaj: Obraty na účtu");
        }
        h.credit = credit ? Math.abs(toHal(credit)) : 0;
        h.debit = debit ? Math.abs(toHal(debit)) : 0;
      } else if (l.text.startsWith("Celkový počet transakcí") && !("countCredit" in h)) {
        const [credit, debit] = kbColumns(l, vs.x1, 3);
        if ((!credit || KB_DIGITS_RE.test(credit)) && (!debit || KB_DIGITS_RE.test(debit))) {
          // Python int(): KB_DIGITS_RE allows a final \n, which int() and Number() both ignore
          h.countCredit = Number(credit || "0");
          h.countDebit = Number(debit || "0");
        }
      }
    }
  }
  if (!("credit" in h)) throw new SkipError("nenašel jsem v PDF údaj: Obraty na účtu");
  return h;
}

// -> null or [top, endOrNull, bounds] (absolute y).
function kbLayout(lines) {
  const head = lines.find((l) => l.text.startsWith(KB_TABLE_HEAD));
  if (!head) return null;
  const x = new Map();
  for (const w of head.words) if (!x.has(w.text)) x.set(w.text, w); // dict.setdefault: the first one wins
  if (!x.has("Popis") || !x.has("Název") || !x.has("VS")) return null;
  const end = lines
    .filter((l) => l.y > head.y && (l.text.startsWith("Pokračování na další straně")
      || l.text.startsWith("KONEČNÝ ZŮSTATEK") || l.text.includes("banka, a. s., se sídlem")))
    .map((l) => l.y);
  // the table head has four rows (27.6 pt), the first transaction starts 42 pt lower
  return [head.y + 35, end.length ? Math.min(...end) : null,
    [x.get("Popis").x0 - 3, x.get("Název").x0 - 3, x.get("VS").x1 + KB_AMOUNT_GAP]];
}

// A transaction starts with a posting date that has an amount on its row. The transaction date one row
// lower has no amount. Everything down to the next such date belongs to the transaction. -> [{ anchor, words }]
function kbSplit(rows) {
  const words = rows.flatMap((row) => row.words);
  const money = words.filter((w) => w.col === 3);
  // Python sorted(key=y): stable, by y only
  const anchors = words.filter((w) => w.col === 0 && DATE_RE.test(w.text)
    && money.some((m) => Math.abs(m.y - w.y) <= KB_ROW_TOL)).sort((a, b) => cmpNum(a.y, b.y));
  const blocks = anchors.map((a) => ({ anchor: a, words: [] }));
  for (const w of words) {
    const i = anchors.filter((a) => a.y - KB_ROW_TOL <= w.y).length - 1;
    if (i >= 0) blocks[i].words.push(w);
  }
  return blocks;
}

// Python "{:02d}{:03d}{:04d}".format(year % 100, number % 1000, seq) for non-negative integers.
function docCode(year, number, seq) {
  return String(year % 100).padStart(2, "0") + String(number % 1000).padStart(3, "0")
    + String(seq).padStart(4, "0");
}

function kbTransaction(block, h, seq) {
  const { anchor, words } = block;
  // two posting dates right below each other: the upper one gets no words
  if (words.length === 0) throw new Error(`pohyb č. ${seq}: nečekané rozložení sloupce Datum`);
  // pages are 10000 apart in y, so the block's words span two pages
  if (Math.max(...words.map((w) => w.y)) - anchor.y > 5000) {
    throw new Error(`pohyb č. ${seq}: pokračuje na další straně, to převodník neumí`);
  }

  const inRow = (w, n) => Math.abs(w.y - anchor.y - n * KB_ROW) <= KB_ROW_TOL;
  const atEdge = (w) => w.col === 2 && Math.abs(w.x1 - h.columns[0]) <= KB_SYM_TOL;
  const isSymbol = (w) => atEdge(w) && KB_DIGITS_RE.test(w.text);
  // Python sorted(words, key=x0): stable, by x0 only
  const byX = [...words].sort((a, b) => cmpNum(a.x0, b.x0));
  const rowText = (col, n) => byX.filter((w) => w.col === col && inRow(w, n)).map((w) => w.text).join(" ");

  const money = byX.filter((w) => w.col === 3);
  const amount = money.map((w) => w.text).join(" ");
  if (!money.every((w) => inRow(w, 0)) || !KB_AMOUNT_RE.test(amount)) {
    throw new Error(`pohyb č. ${seq}: nenašel jsem částku`);
  }

  const posted = toDate(anchor.text);
  let valuta = posted;
  // Python `w is not anchor`: object identity, an equal word elsewhere stays
  const other = words.filter((w) => w.col === 0 && w !== anchor);
  if (other.length) {
    if (other.length !== 1 || !inRow(other[0], 1) || !DATE_RE.test(other[0].text)) {
      throw new Error(`pohyb č. ${seq}: nečekaný text ve sloupci Datum`);
    }
    valuta = toDate(other[0].text);
  }

  // VS, KS, SS: the bank keeps the rows, an empty symbol leaves its row empty
  const sym = ["", "", ""];
  for (const w of words) {
    if (!isSymbol(w)) {
      // something other than a number ends at the edge of the symbol column (e.g. a name merged with the VS)
      if (atEdge(w)) throw new Error(`pohyb č. ${seq}: nečekaná poloha symbolu na výpisu`);
      continue;
    }
    const n = [0, 1, 2].find((k) => inRow(w, k)); // Python next(..., None)
    if (n === undefined || sym[n]) throw new Error(`pohyb č. ${seq}: nečekaná poloha symbolu na výpisu`);
    // digits only (and at most a final \n): JS length = Python len
    if (w.text.length > 10) throw new Error(`pohyb č. ${seq}: symbol delší než 10 číslic`);
    sym[n] = w.text;
  }
  // a constant symbol has at most 4 digits: a longer number is not written as KS, it goes to SS when SS is
  // empty (Python len(sym[1].lstrip("0")) > 4; ASCII digits, so JS length = Python len)
  if (sym[1].replace(/^0+/, "").length > 4) {
    sym[2] = sym[2] || sym[1];
    sym[1] = "";
  }

  const title = rowText(1, 0);
  const party = linesOf(words.filter((w) => w.col === 2 && !isSymbol(w))).map((l) => l.text);
  let account = "";
  let desc;
  if (party.length && KB_CARD_RE.test(party[0])) {
    // card payment: card number, below it the merchant and the place; the kind is on row 2 of the description
    desc = party.length > 1 ? party[1] : title;
    // Python str.lower(); JS toLowerCase() agrees for every character that lowercases to an ASCII letter
    if ((title + " " + rowText(1, 1)).toLowerCase().includes("bankomat")) desc = "Výběr z bankomatu";
  } else {
    const name = [];
    for (const t of party) {
      const compact = t.replace(/ /g, ""); // Python str.replace(" ", ""): ASCII spaces only
      if (KB_ACCOUNT_RE.test(compact) || KB_IBAN_RE.test(compact)) {
        account = compact;
        break;
      }
      name.push(t);
    }
    const joined = name.join(" ");
    // transfers between the holder's own accounts (loan, fees) name the holder: the kind describes them.
    // Python str.upper(); JS toUpperCase() differs only for case pairs newer than the Python's Unicode data.
    desc = joined && joined.toUpperCase() !== h.name.toUpperCase() ? joined : title;
    // "Platba/Výběr hotovosti platební kartou" is an ATM withdrawal (confirmed by the accountant)
    if (title.toLowerCase().includes("bankomat")
      || title.toLowerCase().includes("výběr hotovosti platební kartou")) {
      desc = "Výběr z bankomatu";
    } else if (title.toLowerCase().includes("výběr hotovosti")) {
      desc = title; // the counterparty name holds only the card type
    }
  }

  return {
    amount: toHal(amount), currency: h.currency, fee: "",
    posted, valuta,
    account: accountComplete(account) ? account : "",
    vs: sym[0], ks: sym[1], ss: sym[2], desc,
    // the transaction ID is not a number: document number = two-digit year of the end date + statement number
    // (3 digits) + position on the statement (4 digits)
    code: docCode(h.dateTo.y, h.number, seq),
  };
}

// PageWords[] -> { header, txns }
export function parseKb(pages) {
  const header = kbHeader(pages);
  const blocks = kbSplit(tableWords(pages, kbLayout));
  const txns = blocks.map((b, i) => kbTransaction(b, header, i + 1));
  return { header, txns };
}

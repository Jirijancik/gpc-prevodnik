// UniCredit Bank reader: 1:1 port of uc_dec, uc_header, uc_layout, uc_split, uc_transaction and parse_uc from
// reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1). Works on PageWords[]; money is integer haléře.
import { SkipError } from "./errors.js";
import {
  DATE_RE, accountComplete, findValue, linesOf, pageWords, pyRe, pySplit, pyStrip, tableWords, toDate, toHal,
} from "./text.js";

// Python regexes through pyRe (text.js): Python's \s, . and $. The UC_* patterns use explicit [0-9].
const UC_NUM = "(-?[0-9]{1,3}(?:\\.[0-9]{3})*,[0-9]{2})";
const UC_AMOUNT_RE = pyRe(String.raw`^-?[0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2}$`);
const UC_DATE = "([0-9]{1,2}\\.[0-9]{1,2}\\.[0-9]{4})";
const UC_CARD_RE = pyRe(String.raw`^[0-9]{4}-[0-9X]{4}-[0-9X]{4}-[0-9X]{4}$`);
const UC_ORIGINAL_RE = pyRe(String.raw`^[A-Z]{3} [0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2}$`);
const UC_TERMINAL_RE = pyRe(String.raw`^[0-9A-Z]{4,12}, +(.+)$`);
// No \s, \b or . in it: a plain JS regex means the same. À-ɏ is U+00C0-U+024F in both.
const UC_SYM_RE = /(?<![0-9A-Za-zÀ-ɏ])(VS|KS|SS|Variabilní symbol|Konstantní symbol|Specifický symbol)[ :]*([0-9]+)/g;
// Symbols are read only from a line that starts with a symbol label (not from a name or a message line).
const UC_SYM_LINE_RE = /^(?:VS|KS|SS|Variabilní symbol|Konstantní symbol|Specifický symbol)(?![A-Za-z\u00c0-\u024f])/;
const UC_TABLE_HEAD = "Datum Valuta Transakce";
// The amount is printed a little less than a point above the transaction date and the first description
// line half a point below it; further description lines are 8.35 apart, transactions 10.5 apart.
const UC_HEAD_TOL = 3.0;
// Amounts are right-aligned: the right edge of debits is 3.8 past the "Výdaje" heading, the balance 30 further.
const UC_DEBIT_EDGE = 10.0;

const IBAN_RE = pyRe(String.raw`IBAN\s+(CZ[0-9]{2}(?: ?[0-9]{4}){5})`);
const PERIOD_RE = pyRe(String.raw`Období výpisu\s+` + UC_DATE + String.raw`\s*-\s*` + UC_DATE);
const CURRENCY_RE = pyRe(String.raw`Měna\s+([A-Z]{3})`);
const NUMBER_RE = pyRe(String.raw`Číslo výpisu / rok\s+([0-9]+)\s*/\s*[0-9]{4}`);
const CREDIT_N_RE = pyRe(String.raw`Počet kreditních obratů\s+([0-9]+)`);
const DEBIT_N_RE = pyRe(String.raw`Počet debetních obratů\s+([0-9]+)`);

const cmpNum = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Python uc_dec: thousands dots out, then to_dec.
function ucDec(s) {
  return toHal(s.replace(/\./g, ""));
}

function ucHeader(pages) {
  if (pages.length === 0) throw new Error("list index out of range");
  const page = pages[0];
  const words = pageWords(page);
  let lines = linesOf(words, 3.0); // values sit up to 2.4 pt below the first word of their line
  const table = lines.find((l) => l.text.startsWith(UC_TABLE_HEAD));
  if (!table) throw new SkipError("nenašel jsem v PDF údaj: tabulka pohybů");
  const x = new Map();
  for (const w of table.words) if (!x.has(w.text)) x.set(w.text, w); // dict.setdefault: the first one wins
  if (!x.has("Příjmy") || !x.has("Výdaje")) throw new SkipError("nenašel jsem v PDF údaj: tabulka pohybů");
  lines = lines.filter((l) => l.y < table.y);
  const text = lines.map((l) => l.text).join("\n");

  const iban = pySplit(findValue(IBAN_RE, text, "IBAN")[1]).join("");
  const prefix = iban.slice(8, 14).replace(/^0+/, "");
  const number = iban.slice(14, 24).replace(/^0+/, "");
  const period = findValue(PERIOD_RE, text, "Období výpisu");
  const num = (label, what) => ucDec(findValue(pyRe(label + UC_NUM), text, what)[1]);
  // Same evaluation order as the Python dict literal (decides which missing value is reported first).
  const account = (prefix ? prefix + "-" : "") + number + "/" + iban.slice(4, 8);
  const currency = findValue(CURRENCY_RE, text, "Měna")[1];
  const opening = num(String.raw`Počáteční zůstatek\s+`, "Počáteční zůstatek");
  const credit = Math.abs(num(String.raw`Příjmy\s+`, "Příjmy"));
  const debit = Math.abs(num(String.raw`Výdaje\s+`, "Výdaje"));
  const closing = num(String.raw`Konečný zůstatek\s+`, "Konečný zůstatek");
  const h = {
    account, currency, name: "", opening, closing, credit, debit,
    number: Number(findValue(NUMBER_RE, text, "Číslo výpisu")[1]),
    dateFrom: toDate(period[1]),
    dateTo: toDate(period[2]),
    // amount columns: left edge of the "Příjmy" heading, left and right edge of the "Výdaje" heading
    columns: [x.get("Příjmy").x0, x.get("Výdaje").x0, x.get("Výdaje").x1],
  };
  // the account name is the first address line on the right, between the IBAN line and the "Strana" line
  // (an IBAN line exists: the IBAN pattern matched within one line)
  const top = lines.find((l) => l.text.includes("IBAN")).y;
  const bottom = lines.find((l) => l.text.startsWith("Strana"))?.y ?? table.y;
  const address = linesOf(words.filter((w) => w.x0 > page.width * 0.5 && top + 3 < w.y && w.y < bottom - 3));
  if (address.length) h.name = address[0].text;
  const creditN = CREDIT_N_RE.exec(text);
  const debitN = DEBIT_N_RE.exec(text);
  if (creditN && debitN) {
    h.countCredit = Number(creditN[1]);
    h.countDebit = Number(debitN[1]);
  }
  return h;
}

// -> null or [top, footerOrNull, bounds] (absolute y).
function ucLayout(lines) {
  const head = lines.find((l) => l.text.startsWith(UC_TABLE_HEAD));
  if (!head) return null;
  const x = new Map();
  for (const w of head.words) if (!x.has(w.text)) x.set(w.text, w.x0);
  if (!x.has("Valuta") || !x.has("Transakce")) return null;
  const footer = lines
    .filter((l) => l.y > head.y && l.text.startsWith("UniCredit Bank Czech Republic and Slovakia"))
    .map((l) => l.y);
  return [head.y + 4, footer.length ? Math.min(...footer) : null, [x.get("Valuta") - 3, x.get("Transakce") - 3]];
}

// A transaction starts with a date in the Datum column and owns everything down to the next date.
// The table ends with the "Konečný zůstatek" row. -> [{ anchor, words }]
function ucSplit(rows) {
  const words = rows.flatMap((row) => row.words);
  // Python sorted(key=y): stable, by y only
  const anchors = words.filter((w) => w.col === 0 && DATE_RE.test(w.text)).sort((a, b) => cmpNum(a.y, b.y));
  const blocks = anchors.map((a) => ({ anchor: a, words: [] }));
  for (const w of words) {
    const i = anchors.filter((a) => a.y - UC_HEAD_TOL <= w.y).length - 1;
    if (i >= 0) blocks[i].words.push(w);
  }
  const out = [];
  for (const b of blocks) {
    const first = b.words.filter((w) => w.col === 2 && w.y - b.anchor.y <= UC_HEAD_TOL)
      .sort((p, q) => cmpNum(p.x0, q.x0));
    if (first.map((w) => w.text).join(" ").startsWith("Konečný zůstatek")) break;
    out.push(b);
  }
  return out;
}

// Python "{:02d}{:03d}{:04d}".format(year % 100, number % 1000, seq) for non-negative integers.
function docCode(year, number, seq) {
  return String(year % 100).padStart(2, "0") + String(number % 1000).padStart(3, "0")
    + String(seq).padStart(4, "0");
}

function ucTransaction(block, h, seq) {
  const { anchor, words } = block;
  // two dates in the Datum column less than 3 pt apart: the upper one gets no words
  if (words.length === 0) throw new Error(`pohyb č. ${seq}: nečekané rozložení sloupce Datum`);
  // pages are 10000 apart in y, so the block's words span two pages
  if (Math.max(...words.map((w) => w.y)) - anchor.y > 5000) {
    throw new Error(`pohyb č. ${seq}: pokračuje na další straně, to převodník neumí`);
  }
  const [creditX0, debitX0, debitX1] = h.columns;
  const found = words.filter((w) => w.col === 2 && w.y - anchor.y <= UC_HEAD_TOL
    && UC_AMOUNT_RE.test(w.text) && w.x1 > creditX0);
  if (found.length !== 1) throw new Error(`pohyb č. ${seq}: nenašel jsem částku`);
  const amountWord = found[0];
  const amount = ucDec(amountWord.text);
  // right-aligned amounts: the right edge tells the column
  const inCredit = amountWord.x1 < debitX0;
  if (amountWord.x1 > debitX1 + UC_DEBIT_EDGE || inCredit === amountWord.text.startsWith("-")) {
    throw new Error(`pohyb č. ${seq}: částka je v nečekaném sloupci`);
  }

  const posted = toDate(anchor.text);
  const valuta = [...words].sort((a, b) => cmpNum(a.y, b.y) || cmpNum(a.x0, b.x0))
    .filter((w) => w.col === 1).map((w) => w.text).join(" ");
  if (valuta && !DATE_RE.test(valuta)) throw new Error(`pohyb č. ${seq}: nečekaný text ve sloupci Valuta`);

  // Python `w is not found[0]`: object identity, an equal word elsewhere stays
  const texts = linesOf(words.filter((w) => w.col === 2 && w !== amountWord)).map((l) => l.text);
  const title = texts.length ? texts[0] : "";
  const rest = texts.slice(1);
  const labelled = (label) => {
    const t = rest.find((s) => s.startsWith(label));
    return t === undefined ? "" : pyStrip(t.slice(label.length));
  };

  const account = labelled("Číslo účtu:").replace(/ /g, "");
  const sym = { V: "", K: "", S: "" };
  let desc;
  if (rest.some((t) => UC_CARD_RE.test(t))) {
    // card payment / ATM withdrawal: the line with the original amount ("CZK 245,00") is followed by
    // "terminal number, merchant" and "town, country"
    const i = rest.findIndex((t) => UC_ORIGINAL_RE.test(t));
    let place = i >= 0 && i + 1 < rest.length ? rest[i + 1] : "";
    const m = UC_TERMINAL_RE.exec(place);
    if (m) place = m[1];
    desc = place || title;
    if (place && title.toLowerCase().includes("bankomat")) desc = "Bankomat " + place;
  } else {
    // the counterparty of a debit is the payee, of a credit the payer
    const names = amount < 0 ? ["Příjemce:", "Plátce:"] : ["Plátce:", "Příjemce:"];
    desc = labelled(names[0]) || labelled(names[1]) || title;
    const noZeros = (v) => v.replace(/^0+/, ""); // Python lstrip("0")
    for (const t of rest) {
      if (!UC_SYM_LINE_RE.test(t)) continue;
      for (const m of t.matchAll(UC_SYM_RE)) {
        const key = m[1][0];
        const value = m[2];
        if (value.length > 10) throw new Error(`pohyb č. ${seq}: symbol delší než 10 číslic`);
        if (sym[key] && noZeros(sym[key]) !== noZeros(value)) {
          throw new Error(`pohyb č. ${seq}: stejný symbol je na výpisu dvakrát s různou hodnotou`);
        }
        if (!sym[key]) sym[key] = value;
      }
    }
    if (noZeros(sym.K).length > 4) throw new Error(`pohyb č. ${seq}: konstantní symbol delší než 4 číslice`);
  }

  return {
    amount, currency: h.currency, fee: "",
    posted, valuta: valuta ? toDate(valuta) : posted,
    account: accountComplete(account) ? account : "",
    vs: sym.V, ks: sym.K, ss: sym.S, desc,
    // the statement has no transaction ID: document number = two-digit year of the end date + statement
    // number (3 digits) + position on the statement (4 digits)
    code: docCode(h.dateTo.y, h.number, seq),
  };
}

// PageWords[] -> { header, txns }
export function parseUc(pages) {
  const header = ucHeader(pages);
  const blocks = ucSplit(tableWords(pages, ucLayout));
  const txns = blocks.map((b, i) => ucTransaction(b, header, i + 1));
  return { header, txns };
}

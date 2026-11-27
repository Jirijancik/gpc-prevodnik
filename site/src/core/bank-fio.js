// Fio banka reader: 1:1 port of fio_header, fio_layout, fio_split, fio_transaction and parse_fio from
// reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1). Works on PageWords[]; money is integer haléře.
import {
  DATE_RE, NUM, accountComplete, colText, findValue, linesOf, pageWords, pyRe, pyStrip, tableWords, toDate, toHal,
} from "./text.js";

// Python regexes through pyRe (text.js): Python's \s, \S, . and $; re.fullmatch(p) is written ^(?:p)\Z.
// Python: re.compile(r"^-?\d[\d ]*,\d{2}$") (re.match).
const FIO_AMOUNT_RE = pyRe(String.raw`^-?\d[\d ]*,\d{2}$`);
const FIO_CURRENCY = new Map([["Kč", "CZK"], ["KČ", "CZK"]]);
// Python re.fullmatch(r"\d{5,}").
const ID_RE = pyRe(String.raw`^(?:\d{5,})\Z`);
// Python re.fullmatch(r"\d+ z \d+"): the "1 z 3" page footer.
const PAGE_FOOTER_RE = pyRe(String.raw`^(?:\d+ z \d+)\Z`);
// Python re.fullmatch(r"((VS|KS|SS):\s*\d*,?\s*)+"): a line holding only symbols.
const SYMBOLS_ONLY_RE = pyRe(String.raw`^(?:((VS|KS|SS):\s*\d*,?\s*)+)\Z`);
// Python r"\b" + k + r":\s*(\d+)" with \b written out (Unicode word characters, §1).
const SYM_RE = {
  VS: pyRe(String.raw`(?<![\p{L}\p{N}_])VS:\s*(\d+)`, "u"),
  KS: pyRe(String.raw`(?<![\p{L}\p{N}_])KS:\s*(\d+)`, "u"),
  SS: pyRe(String.raw`(?<![\p{L}\p{N}_])SS:\s*(\d+)`, "u"),
};
const ACC_RE = pyRe(String.raw`Číslo účtu:\s*(\d[\d-]*/\d{4})`);
const NUMBER_RE = pyRe(String.raw`(?:Číslo výpisu|Spisová značka):\s*(\d+)/\d{4}`);
const PERIOD_RE = pyRe(String.raw`Výpis za období\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*-\s*(\d{1,2}\.\d{1,2}\.\d{4})`);
const CURRENCY_RE = pyRe(String.raw`Měna účtu\s+(\S+)`);
const OWNER_RE = pyRe(String.raw`Majitel účtu:\s*(.+)`);
const PURCHASE_RE = pyRe(String.raw`^Nákup:\s*`);

// Python list[i] on an empty list raises; here an explicit Error with the same text.
function first(list) {
  if (list.length === 0) throw new Error("list index out of range");
  return list[0];
}

function joinText(lines) {
  return lines.map((l) => l.text).join(" ");
}

function fioHeader(page) {
  const words = pageWords(page);
  const left = linesOf(words.filter((w) => w.x0 < page.width * 0.5)).map((l) => l.text).join("\n");
  const acc = findValue(ACC_RE, left, "Číslo účtu");
  const number = findValue(NUMBER_RE, left, "Číslo výpisu");
  const period = findValue(PERIOD_RE, left, "Výpis za období");
  const cur = findValue(CURRENCY_RE, left, "Měna účtu")[1];
  const owner = OWNER_RE.exec(left);
  let name = "";
  if (owner) { // "Firma, s.r.o., Ulice 12 ..." -> "Firma, s.r.o."
    const parts = [];
    for (const p of owner[1].split(", ")) {
      if (/\d/.test(p)) break;
      parts.push(p);
    }
    name = parts.join(", ") || owner[1];
  }
  const num = (label, what) => toHal(findValue(pyRe(label + NUM), left, what)[1]);
  const account = acc[1];
  const currency = FIO_CURRENCY.has(cur) ? FIO_CURRENCY.get(cur) : cur.toUpperCase();
  const opening = num(String.raw`Starý zůstatek\s+`, "Starý zůstatek");
  const credit = Math.abs(num(String.raw`Suma příjmů\s+`, "Suma příjmů"));
  const debit = Math.abs(num(String.raw`Suma výdajů\s+`, "Suma výdajů"));
  const closing = num(String.raw`Nový zůstatek\s+`, "Nový zůstatek");
  return {
    account, currency, name: pyStrip(name), opening, closing, credit, debit,
    number: Number(number[1]),
    dateFrom: toDate(period[1].replace(/\./g, ". ")),
    dateTo: toDate(period[2].replace(/\./g, ". ")),
  };
}

// -> null or [top, footerOrNull, bounds] (absolute y).
function fioLayout(lines) {
  const head = lines.find((l) => l.text.startsWith("Datum účtování"));
  const last = lines.find((l) => l.text.startsWith("Uživatelský symbol"));
  if (!head || !last) return null;
  const x = new Map();
  for (const w of head.words) x.set(w.text, w.x0); // dict comprehension: the last duplicate wins
  if (!x.has("Operace") || !x.has("Číslo") || !x.has("Částka")) return null;
  const bounds = [x.get("Operace") - 3, x.get("Číslo") - 3, x.get("Částka") - 70];
  const footer = lines
    .filter((l) => PAGE_FOOTER_RE.test(l.text) || l.text.startsWith("Fio banka, a.s."))
    .map((l) => l.y);
  return [last.y + 4, footer.length ? Math.min(...footer) : null, bounds];
}

function fioSplit(rows) {
  const blocks = [];
  let cur = null;
  for (const row of rows) {
    if (row.text.includes("konec sestavy")) break;
    if (DATE_RE.test(colText(row, 0)) && FIO_AMOUNT_RE.test(colText(row, 3))) {
      cur = [];
      blocks.push(cur);
    }
    if (cur !== null) cur.push(...row.words);
  }
  return blocks;
}

function fioTransaction(words, currency) {
  const lines = linesOf(words);
  const col = [];
  for (let i = 0; i < 4; i++) col.push(linesOf(words.filter((w) => w.col === i)));
  const r1 = first(lines).y;
  const dates = col[0].filter((l) => DATE_RE.test(l.text));
  const ids = col[0].filter((l) => ID_RE.test(l.text));
  const posted = toDate(first(dates).text);
  const valuta = dates.length > 1 ? toDate(dates[1].text) : posted;
  const code = ids.length ? ids[0].text : "";
  const rId = ids.length ? ids[0].y : dates[dates.length - 1].y + 12;

  const amount = toHal(colText(lines[0], 3));
  const operace = joinText(col[1].filter((l) => l.y <= r1 + 2));
  const upresneni = joinText(col[1].filter((l) => r1 + 2 < l.y && l.y < rId - 1.5));
  const account = joinText(col[2].filter((l) => l.y <= r1 + 2)).replace(/ /g, "");
  const name = joinText(col[2].filter((l) => r1 + 2 < l.y && l.y < rId - 1.5));

  // from the operation ID line on: symbols, message for the payee, note (across the whole width)
  const after = lines.filter((l) => l.y >= rId - 1.5);
  const afterText = after.map((l) => l.words.filter((w) => w.col !== 0).map((w) => w.text).join(" "));
  const symText = afterText.join(" ");
  const sym = {};
  for (const k of ["VS", "KS", "SS"]) {
    const mm = SYM_RE[k].exec(symText);
    sym[k] = mm ? mm[1] : "";
  }
  const messages = afterText.filter((t) => t && !SYMBOLS_ONLY_RE.test(t));

  let desc;
  if (operace.toLowerCase().includes("kartou")) {
    desc = upresneni.replace(PURCHASE_RE, "").split(",")[0];
  } else if (name) {
    desc = name;
  } else if (messages.length) {
    desc = messages[messages.length - 1]; // the last line is usually the payer's own note
  } else {
    desc = upresneni || operace;
  }

  return {
    posted, valuta, amount, currency,
    fee: "", account: accountComplete(account) ? account : "",
    vs: sym.VS, ks: sym.KS, ss: sym.SS, code, desc,
  };
}

// PageWords[] -> { header, txns }
export function parseFio(pages) {
  const header = fioHeader(first(pages));
  const txns = fioSplit(tableWords(pages, fioLayout)).map((b) => fioTransaction(b, header.currency));
  return { header, txns };
}

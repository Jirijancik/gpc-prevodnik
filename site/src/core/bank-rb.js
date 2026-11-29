// Raiffeisenbank reader: 1:1 port of rb_header, rb_layout, rb_split, rb_transaction and parse_rb from
// reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1). Works on PageWords[]; money is integer haléře.
import {
  DATE_RE, NUM, accountComplete, colText, findValue, linesOf, pageWords, pyRe, pySplit, pyStrip, tableWords,
  toDate, toHal,
} from "./text.js";

// Python regexes through pyRe (text.js): Python's \s, \S, . and $; re.fullmatch(p) is written ^(?:p)\Z.
// Python: r"([+-]?\d[\d ]*[.,]\d{2})\s+([A-Z]{3})$" (re.search).
const RB_AMOUNT_END_RE = pyRe(String.raw`([+-]?\d[\d ]*[.,]\d{2})\s+([A-Z]{3})$`);
// Python re.fullmatch(r"\d{5,}").
const CODE_RE = pyRe(String.raw`^(?:\d{5,})\Z`);
// Python r"\b(VS|KS|SS):\s*\S*" with \b written out (Unicode word characters, §1).
const SYM_IN_MSG_RE = pyRe(String.raw`(?<![\p{L}\p{N}_])(VS|KS|SS):\s*\S*`, "gu");
// Python re.match(r"^(\d|[A-Z]{2}\d{2})\S*$").
const ACCOUNT_START_RE = pyRe(String.raw`^(\d|[A-Z]{2}\d{2})\S*$`);
// Python re.fullmatch(r"[A-Z0-9]+") / re.fullmatch(r"[0-9/-]+").
const IBAN_TAIL_RE = pyRe(String.raw`^(?:[A-Z0-9]+)\Z`);
const DOMESTIC_TAIL_RE = pyRe(String.raw`^(?:[0-9/-]+)\Z`);
// Python re.fullmatch(r"\d+([.,]\d+)?\s*[A-Z]{3}"): a "12,50 EUR" piece of a card payment message.
const CARD_AMOUNT_RE = pyRe(String.raw`^(?:\d+([.,]\d+)?\s*[A-Z]{3})\Z`);
const WS_RUNS_RE = pyRe(String.raw`\s+`, "gu");
const ACC_RE = pyRe(String.raw`Číslo účtu:\s*(\S+)/(\d{4})\s+([A-Z]{3})`);
const PERIOD_RE = pyRe(String.raw`Pořadové č\. výpisu:\s*(\d+)\s+za období:\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})\s*-\s*`
  + String.raw`(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})`);
const NAME_RE = pyRe(String.raw`Název účtu:\s*(.+)`);
// Python str.isdigit(), ASCII only (§1).
const ALL_DIGITS_RE = /^[0-9]+$/;

// Python list[i] / min() on an empty list raise; here an explicit Error with the same text.
function first(list) {
  if (list.length === 0) throw new Error("list index out of range");
  return list[0];
}

function joinText(lines) {
  return lines.map((l) => l.text).join(" ");
}

function rbHeader(page) {
  const words = pageWords(page);
  const full = linesOf(words).map((l) => l.text).join("\n");
  const left = linesOf(words.filter((w) => w.x0 < page.width * 0.55)).map((l) => l.text).join("\n");
  const acc = findValue(ACC_RE, left, "Číslo účtu");
  const period = findValue(PERIOD_RE, full, "Pořadové č. výpisu");
  const nameM = NAME_RE.exec(left);
  const num = (label, what) => toHal(findValue(pyRe(label + NUM), left, what)[1]);
  const account = acc[1] + "/" + acc[2];
  const currency = acc[3];
  const name = nameM ? pyStrip(nameM[1]) : "";
  const opening = num(String.raw`Počáteční zůstatek:\s*`, "Počáteční zůstatek");
  const credit = num(String.raw`Příjmy celkem:\s*`, "Příjmy celkem");
  const debit = num(String.raw`Výdaje celkem:\s*`, "Výdaje celkem");
  const closing = num(String.raw`Konečný zůstatek:\s*`, "Konečný zůstatek");
  return {
    account, currency, name, opening, closing, credit, debit,
    number: Number(period[1]),
    dateFrom: toDate(period[2]),
    dateTo: toDate(period[3]),
  };
}

// -> null or [top, footerOrNull, bounds] (absolute y).
function rbLayout(lines) {
  const head = lines.find((l) => l.text.startsWith("Datum Kategorie"));
  const last = lines.find((l) => l.text.startsWith("Kód transakce"));
  if (!head || !last) return null;
  const x = new Map();
  for (const w of head.words) x.set(w.text, w.x0); // dict comprehension: the last duplicate wins
  const labels = ["Kategorie", "Typ", "VS", "Poplatek"];
  if (!labels.every((k) => x.has(k))) return null;
  const bounds = labels.map((k) => x.get(k) - 3);
  // Python: min([...] or [None], key=lambda v: v or 1e9): first minimal, a y of 0 counts as 1e9.
  let footer = null;
  let footerKey = Infinity;
  for (const l of lines) {
    if (!l.text.startsWith("Strana ")) continue;
    const k = l.y || 1e9;
    if (k < footerKey) {
      footer = l.y;
      footerKey = k;
    }
  }
  return [last.y + 4, footer, bounds];
}

function rbSplit(rows) {
  const blocks = [];
  let cur = null;
  let hasCode = false;
  let skip = false;
  for (const row of rows) {
    const text = row.text;
    if (text.startsWith("Zpráva pro klienta")) break;
    if (text.startsWith("V rámci souhrnné položky")) {
      skip = true;
      continue;
    }
    const c0 = colText(row, 0);
    if (DATE_RE.test(c0) && RB_AMOUNT_END_RE.test(colText(row, 4)) && (cur === null || hasCode)) {
      cur = [];
      hasCode = false;
      skip = false;
      blocks.push(cur);
    }
    if (cur === null || skip) continue;
    if (CODE_RE.test(c0)) hasCode = true;
    cur.push(...row.words);
  }
  return blocks;
}

function rbTransaction(words) {
  const col = [];
  for (let i = 0; i < 5; i++) col.push(linesOf(words.filter((w) => w.col === i)));
  const c0 = col[0];
  const r1 = first(c0).y;
  const dates = c0.filter((l) => DATE_RE.test(l.text));
  const codes = c0.filter((l) => CODE_RE.test(l.text));
  const posted = toDate(first(dates).text);
  const valuta = dates.length > 1 ? toDate(dates[1].text) : posted;
  const r2 = dates.length > 1 ? dates[1].y : r1 + 11;
  const code = codes.length ? codes[0].text : "";
  const r3 = codes.length ? codes[0].y : r2 + 11;

  // amount (and a fee in front of it, if any): the col-4 line nearest to r1, first one on a tie
  if (col[4].length === 0) throw new Error("min() arg is an empty sequence");
  let amountLine = col[4][0];
  for (const l of col[4]) {
    if (Math.abs(l.y - r1) < Math.abs(amountLine.y - r1)) amountLine = l;
  }
  const m = RB_AMOUNT_END_RE.exec(amountLine.text);
  if (!m) throw new Error("'NoneType' object has no attribute 'group'");
  const amount = toHal(m[1]);
  const currency = m[2];
  const fee = pyStrip(amountLine.text.slice(0, m.index));

  // category / counter-account number / counter-account name
  const category = joinText(col[1].filter((l) => l.y <= r1 + 2));
  const rest = col[1].filter((l) => l.y > r1 + 2);
  let account = "";
  if (rest.length && Math.abs(rest[0].y - r2) <= 3 && ACCOUNT_START_RE.test(rest[0].text)) {
    account = rest.shift().text;
    const tail = /^\p{L}/u.test(account) ? IBAN_TAIL_RE : DOMESTIC_TAIL_RE;
    while (rest.length && !accountComplete(account) && tail.test(rest[0].text)) {
      account += rest.shift().text;
    }
  }
  const name = joinText(rest);

  // transaction type / message / note
  const typ = joinText(col[2].filter((l) => l.y < r2 - 1.5));
  const allMsg = joinText(col[2].filter((l) => l.y >= r2 - 1.5));
  let message = allMsg.replace(SYM_IN_MSG_RE, "");
  message = pyStrip(message.replace(WS_RUNS_RE, " "));

  // VS / KS / SS: from the column, else from the message
  const sym = { VS: "", KS: "", SS: "" };
  for (const l of col[3]) {
    // Python min() over (distance, label) tuples: on equal distance the smaller label wins (KS < SS < VS).
    const cands = [[Math.abs(l.y - r1), "VS"], [Math.abs(l.y - r2), "KS"], [Math.abs(l.y - r3), "SS"]];
    let best = cands[0];
    for (const c of cands) {
      if (c[0] < best[0] || (c[0] === best[0] && c[1] < best[1])) best = c;
    }
    const key = best[1];
    if (ALL_DIGITS_RE.test(l.text) && !sym[key]) sym[key] = l.text;
  }
  for (const k of ["VS", "KS", "SS"]) {
    if (!sym[k]) {
      const mm = pyRe(k + String.raw`:\s*(\d+)`).exec(allMsg);
      if (mm) sym[k] = mm[1];
    }
  }

  // short description (20 characters fit into GPC)
  let desc;
  if (allMsg.includes("PK:")) { // card payment / ATM: the merchant instead of the card holder
    const pk = allMsg.indexOf("PK:");
    const after = pySplit(allMsg.slice(pk + 3), 1);
    const parts = (after.length > 1 ? after[1] : "").split(";").map(pyStrip)
      .filter((p) => p && !CARD_AMOUNT_RE.test(p));
    desc = parts.length ? parts[0] : name;
    if ((category + " " + typ).toLowerCase().includes("bankomat")) desc = "Výběr z bankomatu";
  } else if (category.startsWith("Poplatek")) {
    desc = "Poplatek " + typ;
  } else {
    desc = name || message || typ || category;
  }

  return {
    posted, valuta, amount, currency, fee, account,
    vs: sym.VS, ks: sym.KS, ss: sym.SS, code, desc,
  };
}

// PageWords[] -> { header, txns }
export function parseRb(pages) {
  const header = rbHeader(first(pages));
  const txns = rbSplit(tableWords(pages, rbLayout)).map(rbTransaction);
  return { header, txns };
}

// Invented Komerční banka PageWords for tests/kb.test.js. Every name, account, IBAN, card, symbol, amount and
// text is made up; only the layout mimics what the reader looks for (header labels and values, the address
// block right of the middle with its "ID:" line, the four-row table head "Datum Popis transakce … VS Připsáno",
// rows 9.2 pt apart inside a transaction, symbols right-aligned on the right edge of "VS", amounts made of
// several words, "Pokračování na další straně", "KONEČNÝ ZŮSTATEK", the recap, the footer). The expected
// results in kb.test.js come from reference/vypisy_pdf_na_gpc.py run on these pages.

import { T as UC, ucStatement } from "./ucstatements.js";
import { fioStatement, rbStatement } from "./pystatements.js";

const W = 595.2756;
const H = 841.8898;
const CHAR = 4.5;            // rough glyph width; the reader looks at x0 of the texts and x1 of the symbols
const GAP = 2.5;             // space between the words of one text
const ROW = 9.2;             // rows of one transaction
const BLOCK_GAP = 14.62;     // from the last row of a transaction to the next posting date
const MIN_ROWS = 3;          // the bank keeps the three symbol rows even when they are empty
const HEAD_P1 = 333.43;
const HEAD_PN = 104.13;
const FIRST_ROW = 42.21;     // from the table head to the first transaction
const LAST_ROW = 760;        // a transaction must end above the footer (797.61)
const FOOTER = 797.61;

// Left edges of the columns, right edges of the symbols and amounts
export const X = { date: 48.2, text: 100.6, party: 268.4, symbol: 461.6, amount: 561.3 };

const width = (text) => CHAR * Array.from(text).length;
// "a b c" from x, one word per token
function at(x, top, text, out) {
  for (const t of text.split(" ")) {
    out.push({ text: t, x0: x, x1: x + width(t), top });
    x += width(t) + GAP;
  }
}
// "a b c" laid out so that the last word ends at x1
function right(x1, top, text, out) {
  const tokens = text.split(" ");
  const total = tokens.reduce((s, t) => s + width(t), 0) + GAP * (tokens.length - 1);
  at(x1 - total, top, text, out);
}
// haléře -> "-1 250,00" (the statement's own format)
export function fmt(h) {
  const a = Math.abs(h);
  const int = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${h < 0 ? "-" : ""}${int},${String(a % 100).padStart(2, "0")}`;
}

function topLines(out, { number, account, currency, period, pageNo, pageCount, to, iban }) {
  at(437.3, 14.75, "Datum výpisu:", out);
  right(567.7, 14.75, to, out);
  at(250.4, 23.23, "VÝPIS PERIODICKÝ", out);
  at(437.3, 23.23, "Číslo výpisu:", out);
  right(567.7, 23.23, String(number), out);
  at(437.3, 33.15, "Strana:", out);
  right(567.7, 33.15, `${pageNo}/${pageCount}`, out);
  at(194.2, 42.35, "k účtu:", out);
  at(231.0, 42.35, account, out);
  at(437.3, 42.35, "Zaslání:", out);
  right(567.7, 42.35, "elektronicky", out);
  if (iban) {
    at(194.2, 51.55, "IBAN:", out);
    at(231.0, 51.55, iban, out);
  }
  at(437.3, 51.55, "Frekvence:", out);
  right(567.7, 51.55, "měsíční", out);
  at(437.3, 60.75, "Za období:", out);
  right(567.7, 60.75, period, out);
  at(194.2, 63.79, "typ: TESTOVACÍ ÚČET", out);
  at(194.2, 74.14, `měna: ${currency}`, out);
}
function tableHead(top, out) {
  at(48.2, top, "Datum", out);
  at(100.6, top, "Popis transakce", out);
  at(268.4, top, "Název protiúčtu / Číslo a typ karty", out);
  out.push({ text: "VS", x0: 451.0, x1: X.symbol, top });
  right(X.amount, top, "Připsáno", out);
  at(48.2, top + 9.2, "zúčtování", out);
  at(100.6, top + 9.2, "Identifikace transakce", out);
  at(268.4, top + 9.2, "Protiúčet a kód banky / Obchodní místo", out);
  out.push({ text: "KS", x0: 451.0, x1: X.symbol, top: top + 9.2 });
  right(X.amount, top + 9.2, "Odepsáno", out);
  at(48.2, top + 18.4, "Datum", out);
  out.push({ text: "SS", x0: 451.0, x1: X.symbol, top: top + 18.4 });
  at(48.2, top + 27.6, "transakce", out);
}
function footer(out) {
  at(42.5, FOOTER, "Testovací banka, a. s., se sídlem: Zkušební 1, 100 00 Praha", out);
  at(42.5, 808.94, "IČO: 00000001, zapsaná v obchodním rejstříku vedeném zkušebním soudem", out);
}
// "Rekapitulace transakcí na účtu" from y: counts and turnovers in the columns Připsáno | Odepsáno
function recap(y, out, counts, turnover) {
  at(48.2, y, "Rekapitulace transakcí na účtu", out);
  at(424.8, y, "Připsáno", out);
  at(524.3, y, "Odepsáno", out);
  if (counts) {
    at(48.2, y + 18.65, "Celkový počet transakcí", out);
    if (counts[0] !== "") right(X.symbol, y + 18.65, String(counts[0]), out);
    if (counts[1] !== "") right(X.amount, y + 18.65, String(counts[1]), out);
  }
  if (turnover) {
    at(48.2, y + 33.26, "Obraty na účtu", out);
    if (turnover[0] !== "") right(X.symbol, y + 33.26, turnover[0], out);
    if (turnover[1] !== "") right(X.amount, y + 33.26, turnover[1], out);
  }
  at(48.2, y + 47.87, "Úroky od začátku roku", out);
  right(X.symbol, y + 47.87, "0,00", out);
}

// blocks: [{ date, valuta?, amount: haléře | null, amountText?, desc: [row 0, row 1, ...],
//   party: [row 0, row 1, ...], sym: [VS, KS, SS], extra?: [[dy, x0, text]], rextra?: [[dy, x1, text]],
//   raw?: [[dy, x0, x1, text]], amountX1?: right edge of the amount, breakBeforeRow?: k }]
// A null or missing row is empty. A block whose index is in breakBefore starts a new page; breakBeforeRow: k
// continues the block from its row k on the next page. Totals and counts follow from the amounts unless given.
// recap: "last" (below KONEČNÝ ZŮSTATEK on the last table page), "page" (on a page of its own) or null;
// turnover / counts: [credit, debit] texts ("" = empty column) or null for no such line; secondRecap:
// { counts, turnover } of another recap on a page of its own after it (the first one counts).
// pageEnd: false leaves out "Pokračování na další straně", so that the footer ends the table.
// after: rows [[dy, x0, text]] below the KONEČNÝ ZŮSTATEK row; belowEnd: the same below each "Pokračování na
// další straně"; page1: [[top, x0, text]] more lines on page 1; mark: false leaves out the bank's BIC;
// iban: the value of the "IBAN:" line, null for no such line.
export function kbStatement({
  blocks, breakBefore = [], number = 7, period = "01.05. - 31.05.2025", account = "123-4567890/0100",
  currency = "CZK", idLine = true, iban = "CZ0001000000000000000000",
  address = ["Zkušební dílna s.r.o.", "Testovací 12", "123 45 Pokusov"],
  opening = 1000000, credit, debit, closing, counts = "auto", turnover = "auto", recapAt = "last",
  pageEnd = true, after = [], belowEnd = [], mark = true, page1 = [], secondRecap = null,
}) {
  const amounts = blocks.filter((b) => b.amount != null).map((b) => b.amount);
  credit ??= amounts.filter((a) => a > 0).reduce((s, a) => s + a, 0);
  debit ??= amounts.filter((a) => a < 0).reduce((s, a) => s - a, 0);
  closing ??= opening + credit - debit;
  if (counts === "auto") {
    const nDebit = amounts.filter((a) => a < 0).length;
    counts = [amounts.length - nDebit, nDebit];
  }
  if (turnover === "auto") turnover = [fmt(credit), fmt(-debit)];
  const to = period.split(" - ")[1];
  const pageCount = 1 + breakBefore.length + blocks.filter((b) => b.breakBeforeRow != null).length
    + (recapAt === "page" ? 1 : 0);
  const info = { number, account, currency, period, to, pageCount, iban };
  const pages = [];
  let out = [];
  let pageNo = 1;
  topLines(out, { ...info, pageNo });
  at(42.5, 58.78, "Pobočka Pokusov", out);
  at(42.5, 69.39, "Zkušební 3", out);
  at(42.5, 101.24, "www.example.cz", out);
  if (mark) at(42.5, 111.86, "BIC / SWIFT kód: KOMBCZPPXXX", out);
  const lines = idLine ? ["ZK000001_1A1-0000001-1 ID: 1000000001", ...address] : address;
  lines.forEach((t, i) => at(311.8, 122.15 + 10.62 * i, t, out));
  at(48.2, 222.3, "Počáteční zůstatek", out);
  right(260.8, 222.3, fmt(opening), out);
  at(48.2, 231.5, "Konečný zůstatek", out);
  right(260.8, 231.5, fmt(closing), out);
  at(48.2, 254.37, "Testovací sdělení banky ke změně podmínek.", out);
  for (const [top, x0, t] of page1) at(x0, top, t, out);
  at(48.2, 314.78, "POČÁTEČNÍ ZŮSTATEK", out);
  right(X.amount, 314.78, fmt(opening), out);
  tableHead(HEAD_P1, out);

  let y = HEAD_P1 + FIRST_ROW;
  const newPage = () => {
    if (pageEnd) {
      right(X.amount, y + 0.4, "Pokračování na další straně", out);
      for (const [dy, x0, t] of belowEnd) at(x0, y + 0.4 + dy, t, out);
    }
    footer(out);
    pages.push({ width: W, height: H, words: out });
    out = [];
    pageNo++;
    topLines(out, { ...info, pageNo });
    tableHead(HEAD_PN, out);
    y = HEAD_PN + FIRST_ROW;
  };
  blocks.forEach((b, i) => {
    if (breakBefore.includes(i)) newPage();
    const desc = b.desc ?? [];
    const party = b.party ?? [];
    const sym = b.sym ?? [];
    const rows = Math.max(MIN_ROWS, desc.length, party.length, sym.length);
    let base = y;
    for (let k = 0; k < rows; k++) {
      if (k === b.breakBeforeRow) {
        y = base + ROW * (k - 1) + BLOCK_GAP;
        newPage();
        base = y - ROW * k;
      }
      const top = base + ROW * k;
      if (top > LAST_ROW) throw new Error("kbStatement: block runs into the footer");
      if (k === 0) {
        if (b.date) at(X.date, top, b.date, out);
        if (b.amount != null || b.amountText) right(b.amountX1 ?? X.amount, top, b.amountText ?? fmt(b.amount), out);
      }
      if (k === 1 && b.valuta) at(X.date, top, b.valuta, out);
      if (desc[k]) at(X.text, top, desc[k], out);
      if (party[k]) at(X.party, top, party[k], out);
      if (sym[k]) right(X.symbol, top, sym[k], out);
    }
    for (const [dy, x0, t] of b.extra ?? []) at(x0, base + dy, t, out);
    for (const [dy, x1, t] of b.rextra ?? []) right(x1, base + dy, t, out);
    for (const [dy, x0, x1, t] of b.raw ?? []) out.push({ text: t, x0, x1, top: base + dy });
    y = base + ROW * (rows - 1) + BLOCK_GAP;
  });
  at(48.2, y, "KONEČNÝ ZŮSTATEK", out);
  right(X.amount, y, fmt(closing), out);
  for (const [dy, x0, t] of after) at(x0, y + dy, t, out);
  if (recapAt === "last") {
    if (y + 80 > FOOTER) throw new Error("kbStatement: the recap runs into the footer");
    recap(y + 30, out, counts, turnover);
  }
  footer(out);
  pages.push({ width: W, height: H, words: out });
  if (recapAt === "page") {
    out = [];
    pageNo++;
    topLines(out, { ...info, pageNo });
    recap(108.16, out, counts, turnover);
    footer(out);
    pages.push({ width: W, height: H, words: out });
  }
  if (secondRecap) {
    out = [];
    pageNo++;
    topLines(out, { ...info, pageNo });
    recap(108.16, out, secondRecap.counts, secondRecap.turnover);
    footer(out);
    pages.push({ width: W, height: H, words: out });
  }
  return pages;
}

// One transaction of each kind the reader tells apart. Invented values.
export const T = {
  // incoming transfer: name + account, all three symbols, the transaction date one row lower is the value date
  incoming: { date: "05.05.2025", valuta: "04.05.2025", amount: 1250000,
    desc: ["PŘÍCHOZÍ ÚHRADA", "000000000000000001", "000-00000001 0001 000001"],
    party: ["Jana Testová", "19-2000000002/0300"], sym: ["2025017", "0308", "42"] },
  // outgoing transfer: amount over a million (three words), VS + SS without KS, account without prefix
  outgoing: { date: "06.05.2025", amount: -123456789, desc: ["ODCHOZÍ ÚHRADA", "000-00000002"],
    party: ["TESTOVACI DODAVATEL A.S.", "2000000003/0800"], sym: ["20250099", "", "77"] },
  // account only, no name: the kind is the description; a KS alone
  accountOnly: { date: "07.05.2025", amount: -50000, desc: ["TRVALÝ PŘÍKAZ - MĚSÍČNÍ", "000-000-000-000003"],
    party: ["9876543210/0100"], sym: ["", "0558", ""] },
  // name on two lines; an SS alone
  twoLineName: { date: "08.05.2025", amount: 300000, desc: ["PŘÍCHOZÍ ÚHRADA"],
    party: ["KLUB PŘÁTEL ZKUŠEBNÍCH", "VÝPISŮ Z.S.", "1111111111/2010"], sym: ["", "", "9"] },
  // the bank's internal account (16 digits): not a counter-account, not a name; a VS alone
  internal: { date: "09.05.2025", amount: -1990, desc: ["CENA ZA TESTOVACÍ SLUŽBU", "000-00000004 0000000000004"],
    party: ["0000001234567890/0100"], sym: ["123"] },
  // name + internal account: the name is the description, the account is dropped
  nameInternal: { date: "10.05.2025", amount: -4500, desc: ["POJIŠTĚNÍ TESTOVACÍ"],
    party: ["TESTOVACI POJISTOVNA", "0000009999999999/0100"] },
  // IBAN with spaces, then the BIC line (not read)
  iban: { date: "11.05.2025", amount: 777700, desc: ["PŘÍCHOZÍ ÚHRADA ZE ZAHRANIČÍ", "000-00000005"],
    party: ["TEST GMBH", "DE89 3704 0044 0532 0130 00", "TESTDEFFXXX", "EndToEnd Reference:"] },
  // card payment: masked card number, merchant, place; the kind is on row 2 of the description
  card: { date: "12.05.2025", valuta: "10.05.2025", amount: -24550,
    desc: ["TRANSAKCE PLATEBNÍ KARTOU", "Nákup v obchodě", "zúčt. částka: 245,50 CZK", "kurz: 1,0000"],
    party: ["4111 11** **** 1111 VISA", "PEKARNA U NADRAZI", "Pokusov CZ"], sym: ["1234567", "1111", "424242424"] },
  // ATM withdrawal: fixed description
  atm: { date: "13.05.2025", valuta: "13.05.2025", amount: -200000,
    desc: ["TRANSAKCE PLATEBNÍ KARTOU", "Výběr z bankomatu"],
    party: ["4111 11** **** 1111 VISA", "TEST ATM NADRAZI", "Pokusov CZ"], sym: ["1234568"] },
  // card payment without merchant line: the kind is the description
  cardOnly: { date: "14.05.2025", amount: -1000, desc: ["TRANSAKCE PLATEBNÍ KARTOU"],
    party: ["4111 11** **** 1111 VISA"] },
  // transfer between the holder's own accounts: the holder's name (other case) -> the kind
  own: { date: "15.05.2025", amount: -1500000, desc: ["SPRAVOVÁNÍ ÚVĚRU", "000-000-000-000006"],
    party: ["ZKUŠEBNÍ DÍLNA S.R.O.", "19-1234567890/0100"], sym: ["1", "123"] },
  // a digits-only word that does not end at the symbol edge is counterparty text
  digitsName: { date: "16.05.2025", amount: 10000, desc: ["PŘÍCHOZÍ ÚHRADA"],
    party: ["FIRMA 2025", "1234567890/0300"], rextra: [[0, X.symbol - 1.1, "456"]], sym: ["", "", "5"] },
  // an amount under one crown
  small: { date: "17.05.2025", amount: -5, desc: ["POPLATEK"] },
  // a posting date without an amount and an amount without a posting date start no transaction
  dateOnly: { date: "18.05.2025", amount: null, desc: ["BEZ ČÁSTKY"] },
  amountOnly: { amount: -10000, desc: ["BEZ DATA"] },
  // card lines of another brand or without a brand are card payments too
  cardMc: { date: "19.05.2025", amount: -3300, desc: ["TRANSAKCE PLATEBNÍ KARTOU", "Nákup v obchodě"],
    party: ["5555 55** **** 4444 MASTERCARD", "KNIHKUPECTVI TEST", "Pokusov CZ"] },
  cardNoBrand: { date: "19.05.2025", amount: -4400, desc: ["TRANSAKCE PLATEBNÍ KARTOU", "Nákup v obchodě"],
    party: ["4111 11** **** 2222", "LEKARNA TEST", "Pokusov CZ"] },
  // every counterparty line counts: name on rows 1-2, the account on row 4
  accountRow4: { date: "20.05.2025", amount: 9900, desc: ["PŘÍCHOZÍ ÚHRADA", "000-1", "a", "b"],
    party: ["ZKUSEBNI", "NAKLADATELSTVI", null, "5555555555/0100"] },
  // a digits-only word ending at the symbol edge but starting in the description column is not a symbol
  digitsInDesc: { date: "21.05.2025", amount: -100, desc: ["PLATBA"], party: ["TEST PRIJEMCE"],
    raw: [[9.2, 200, X.symbol, "424242"]] },
  // the constant symbol has at most 4 significant digits; a longer one goes to SS when SS is empty
  ks5: { date: "22.05.2025", amount: -100, desc: ["PLATBA"], party: ["KS PET"], sym: ["1", "12345"] },
  ks6ss: { date: "22.05.2025", amount: -100, desc: ["PLATBA"], party: ["KS SEST"], sym: ["2", "123456", "77"] },
  ks10: { date: "22.05.2025", amount: -100, desc: ["PLATBA"], party: ["KS DESET"], sym: ["", "1234567890"] },
  ksPadded: { date: "22.05.2025", amount: -100, desc: ["PLATBA"], party: ["KS NULY"], sym: ["3", "0000000308"] },
  ksPadded5: { date: "22.05.2025", amount: -100, desc: ["PLATBA"], party: ["KS NULY PET"],
    sym: ["", "00012345", "9"] },
  // titles outside card payments: an ATM withdrawal gets the fixed text, a cash withdrawal keeps its title
  atmTitle: { date: "23.05.2025", amount: -100000, desc: ["VÝBĚR Z BANKOMATU KB"], party: ["VISA ZKUSEBNI KARTA"] },
  cashTitle: { date: "23.05.2025", amount: -50000, desc: ["Výběr hotovosti na pobočce"], party: ["VISA BUSINESS"] },
  // errors
  noAmountWord: { date: "18.05.2025", amountText: "1234,56", desc: ["CHYBNÁ ČÁSTKA"] },
  // "-1" on the posting row, "234,56" one row lower: together they would be a valid amount
  amountSplit: { date: "18.05.2025", amountText: "-1", amountX1: 525, desc: ["ČÁSTKA NA DVOU ŘÁDCÍCH"],
    rextra: [[9.2, X.amount, "234,56"]] },
  // a name merged with the VS: a non-digit word ending at the symbol edge
  mergedVs: { date: "18.05.2025", amount: -10000, desc: ["PLATBA"], rextra: [[0, X.symbol, "FIRMA2025017"]] },
  amountRow2: { date: "18.05.2025", amount: -10000, desc: ["ČÁSTKA I O ŘÁDEK NÍŽ"],
    rextra: [[9.2, X.amount, "1,00"]] },
  closeDates: { date: "18.05.2025", amount: -10000, desc: ["DVĚ DATA"], extra: [[1.5, X.date, "19.05.2025"]] },
  badValuta: { date: "18.05.2025", valuta: "PO 18.05.", amount: -10000, desc: ["TEXT VE SLOUPCI DATUM"] },
  valutaRow3: { date: "18.05.2025", amount: -10000, desc: ["DATUM O DVA ŘÁDKY NÍŽ"],
    extra: [[18.4, X.date, "17.05.2025"]] },
  twoValuta: { date: "18.05.2025", valuta: "17.05.2025", amount: -10000, desc: ["DVĚ DATA TRANSAKCE"],
    extra: [[18.4, X.date, "16.05.2025"]] },
  symRow4: { date: "18.05.2025", amount: -10000, desc: ["SYMBOL VE 4. ŘÁDKU", "a", "b", "c"],
    rextra: [[27.6, X.symbol, "99"]] },
  twoSymbols: { date: "18.05.2025", amount: -10000, desc: ["DVA SYMBOLY V ŘÁDKU"], sym: ["11"],
    rextra: [[0.5, X.symbol + 0.5, "22"]] },
  longSymbol: { date: "18.05.2025", amount: -10000, desc: ["DLOUHÝ SYMBOL"], sym: ["", "12345678901"] },
  split: { date: "18.05.2025", amount: -10000, breakBeforeRow: 2, desc: ["PŘES STRÁNKU", "000-1", "dál"],
    party: ["TEST", "1234567890/0100", "zbytek"] },
};

// pages with the words of the given texts removed from page `index`
function without(pages, texts, index = 0) {
  return pages.map((p, i) => (i !== index ? p : { ...p, words: p.words.filter((w) => !texts.includes(w.text)) }));
}

// pages with one word text replaced on page `index`
function renamed(pages, index, from, to) {
  return pages.map((p, i) => (i !== index ? p
    : { ...p, words: p.words.map((w) => (w.text === from ? { ...w, text: to } : w)) }));
}

const FULL = [T.incoming, T.outgoing, T.accountOnly, T.twoLineName, T.internal, T.nameInternal, T.iban, T.card,
  T.atm, T.cardOnly, T.own, T.digitsName];

export const CASES = {
  "KB: full statement over three pages, recap on the last table page":
    kbStatement({ blocks: FULL, breakBefore: [4, 9] }),
  "KB: recap on a page of its own, period with a year on the start date":
    kbStatement({ blocks: [T.incoming, T.small], recapAt: "page", period: "01.05.2025 - 31.05.2025" }),
  "KB: period across New Year without a year on the start date, negative opening balance":
    kbStatement({ blocks: [T.small], period: "20.12. - 19.01.2030", opening: -123456789, number: 1 }),
  "KB: name without an ID: line, account without a prefix, EUR":
    kbStatement({ blocks: [T.incoming], idLine: false, account: "2000000001/0100", currency: "EUR" }),
  "KB: no IBAN line: the GPC header ends with spaces":
    kbStatement({ blocks: [T.incoming, T.card], iban: null, account: "19-2000000009/0100" }),
  "KB: no address block: no name, the holder's own name is the counterparty":
    kbStatement({ blocks: [T.own], address: [] }),
  "KB: holder's name in full case folding (ß = SS) equals the counterparty name":
    kbStatement({ blocks: [{ ...T.own, party: ["GRÜSSE TEST S.R.O.", "1234567890/0100"] }],
      address: ["Grüße Test s.r.o.", "Testovací 1"] }),
  "KB: empty credit column in the recap": kbStatement({ blocks: [T.outgoing], turnover: ["", fmt(-123456789)] }),
  "KB: empty debit column in the recap, empty count column":
    kbStatement({ blocks: [T.incoming], turnover: [fmt(1250000), ""], counts: [1, ""] }),
  "KB: no counts in the recap, no count check": kbStatement({ blocks: [T.incoming, T.outgoing], counts: null }),
  "KB: unreadable counts in the recap are ignored":
    kbStatement({ blocks: [T.incoming, T.outgoing], counts: ["1", "x"] }),
  "KB: no transactions": kbStatement({ blocks: [] }),
  "KB: item count on the statement differs": kbStatement({ blocks: [T.incoming, T.outgoing], counts: [2, 1] }),
  "KB: totals differ": kbStatement({ blocks: [T.incoming], credit: 1250001 }),
  "KB: document number = year of the end date, statement number, order":
    kbStatement({ blocks: [T.small, T.small], number: 1234, period: "01.12. - 31.12.2024" }),
  "KB: the footer ends the table on a page without Pokračování":
    kbStatement({ blocks: [T.incoming, T.outgoing], breakBefore: [1], pageEnd: false }),
  "KB: nothing below KONEČNÝ ZŮSTATEK is read":
    kbStatement({ blocks: [T.small], after: [[12, X.date, "31.05.2025"], [12, X.text, "PO KONCI"],
      [12, 540, "1,00"]] }),
  "KB: nothing below Pokračování na další straně is read":
    kbStatement({ blocks: [T.incoming, T.outgoing], breakBefore: [1], belowEnd: [[6, X.date, "Mezisoučet"],
      [6, 540, "1,00"]] }),
  "KB: a one-day period without a start year": kbStatement({ blocks: [T.small], period: "05.03. - 05.03.2031" }),
  "KB: a one-day period on 1 January": kbStatement({ blocks: [T.small], period: "01.01. - 01.01.2027" }),
  "KB: the first recap counts, a later one is ignored": kbStatement({ blocks: [T.incoming, T.outgoing],
    secondRecap: { counts: ["5", "5"], turnover: ["1,00", "-2,00"] } }),
  "KB: recap labels in a payment message are ignored": kbStatement({ blocks: [{ ...T.incoming,
    desc: [...T.incoming.desc, "Obraty na účtu 1,00", "Celkový počet transakcí 9 9"] }, T.outgoing] }),
  "KB: card lines of another brand or without a brand": kbStatement({ blocks: [T.cardMc, T.cardNoBrand] }),
  "KB: the counter account on row 4": kbStatement({ blocks: [T.accountRow4] }),
  "KB: a digits-only word in the description column ending at the symbol edge": kbStatement({
    blocks: [T.digitsInDesc] }),
  "KB: constant symbols of 5, 6, 10 digits and zero-padded ones": kbStatement({
    blocks: [T.ks5, T.ks6ss, T.ks10, T.ksPadded, T.ksPadded5] }),
  "KB: ATM and cash withdrawal titles outside card payments": kbStatement({ blocks: [T.atmTitle, T.cashTitle] }),
  "KB: an amount split over the posting row and the row below": kbStatement({ blocks: [T.small, T.amountSplit] }),
  "KB: a name merged with the VS": kbStatement({ blocks: [T.small, T.mergedVs] }),
  // the head line still starts with "Datum Popis transakce", but no word is "Popis"
  "KB: no Popis in the table head on page 1":
    renamed(kbStatement({ blocks: [T.small] }), 0, "Popis", "Popis transakce"),
  "KB: no recap": kbStatement({ blocks: [T.small], recapAt: null }),
  "KB: recap without the turnover line": kbStatement({ blocks: [T.small], turnover: null }),
  "KB: unreadable turnover in the recap": kbStatement({ blocks: [T.small], turnover: ["1 2,00", ""] }),
  "KB: no table head": without(kbStatement({ blocks: [T.small] }), ["VS"]),
  "KB: no account number": without(kbStatement({ blocks: [T.small] }), ["účtu:"]),
  "KB: a posting date without an amount belongs to the transaction above":
    kbStatement({ blocks: [T.small, T.dateOnly] }),
  "KB: an amount without a posting date belongs to the transaction above":
    kbStatement({ blocks: [T.small, T.amountOnly] }),
  "KB: no amount word in the amount format": kbStatement({ blocks: [T.small, T.noAmountWord] }),
  "KB: an amount one row below the posting date": kbStatement({ blocks: [T.amountRow2] }),
  "KB: two posting dates less than 2 pt apart": kbStatement({ blocks: [T.small, T.closeDates] }),
  "KB: text that is not a date in the Datum column": kbStatement({ blocks: [T.small, T.badValuta] }),
  "KB: a date two rows below the posting date": kbStatement({ blocks: [T.valutaRow3] }),
  "KB: two transaction dates": kbStatement({ blocks: [T.small, T.twoValuta] }),
  "KB: a symbol in the fourth row": kbStatement({ blocks: [T.symRow4] }),
  "KB: two symbols in one row": kbStatement({ blocks: [T.small, T.twoSymbols] }),
  "KB: symbol longer than 10 digits": kbStatement({ blocks: [T.small, T.longSymbol] }),
  "KB: a transaction continued on the next page": kbStatement({ blocks: [T.small, T.split] }),
  // detection: page 1 carries the marks of other banks too
  "KB: page 1 also names an earlier bank's BIC": kbStatement({
    blocks: [{ ...T.iban, party: ["TEST BANKA", "CZ5555000000001234567890", "RZBCCZPPXXX"] }, T.small] }),
  "KB: earlier bank's mark and no recap: the first skip is reported":
    kbStatement({ blocks: [T.small], recapAt: null, page1: [[290.0, 48.2, "Raiffeisenbank a.s."]] }),
};

// Statements of the earlier banks whose page 1 also names Komerční banka. The bare BIC (KOMBCZPP, e.g. as the
// counterparty's bank) does not make it a candidate; the full mark "SWIFT kód: KOMBCZPP" does, and then the
// earlier bank's reader comes first and reads the statement.
const withBic = (block) => ({ ...block, lines: [...block.lines, "Banka protistrany: KOMBCZPPXXX"] });
const withMark = (block) => ({ ...block, lines: [...block.lines, "BIC / SWIFT kód: KOMBCZPPXXX"] });
export const DETECT = {
  "UniCredit Bank statement with the bare KB BIC": ucStatement({ blocks: [UC.fee, withBic(UC.incoming)] }),
  "UniCredit Bank statement with the full KB mark": ucStatement({ blocks: [UC.fee, withMark(UC.incoming)] }),
  "Raiffeisenbank statement with the bare KB BIC": rbStatement({ msg: ["Banka", "KOMBCZPPXXX"] }),
  "Raiffeisenbank statement with the full KB mark": rbStatement({ msg: ["SWIFT", "kód:", "KOMBCZPPXXX"] }),
  "Fio statement with the bare KB BIC": fioStatement({ sym: ["VS:", "4444", "KOMBCZPPXXX"] }),
  // the UniCredit reader raises an error (not a skip): it is reported, the Komerční banka reader is not tried
  "UniCredit Bank statement with the full KB mark, transaction without amount":
    ucStatement({ blocks: [withMark(UC.fee), UC.noAmount] }),
};

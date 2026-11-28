// Invented Česká spořitelna PageWords for tests/cs.test.js. Every name, account, symbol, amount and text is
// made up; only the layout mimics what the reader looks for (header labels, the three-line table head, the
// vertical offsets of the rows inside a transaction, "Konečný zůstatek:", "SHRNUTÍ POHYBŮ", the item count,
// the footer). The expected results in cs.test.js come from reference/vypisy_pdf_na_gpc.py run on these pages.

const W = 595.27559;
const H = 841.88976;
const ROW_GAP = 12.02;      // from the last row of a transaction to the first row of the next one
const FIRST_ROW_P1 = 371.07;
const FIRST_ROW_PN = 119.65;
const LAST_ROW = 785;       // a block must end above the footer ("Pokračování na další straně" at 786.65)

// rows: [[top, [[x0, "text"], ...]], ...] -> PageWords (x1 is a rough width, the reader uses x0 only)
function page(rows) {
  const words = [];
  for (const [top, items] of rows) {
    for (const [x0, text] of items) words.push({ text, x0, x1: x0 + 5 * Array.from(text).length, top });
  }
  return { width: W, height: H, words };
}
// "a b c" from x, one word per token, 6 pt per character + 3 pt gap
export function at(x, text) {
  const out = [];
  for (const t of text.split(" ")) {
    out.push([x, t]);
    x += 6 * Array.from(t).length + 3;
  }
  return out;
}
// haléře -> "-1 250.00" (the statement's own format)
export function fmt(h, plus = false) {
  const sign = h < 0 ? "-" : plus && h > 0 ? "+" : "";
  const a = Math.abs(h);
  const int = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${int}.${String(a % 100).padStart(2, "0")}`;
}

// Column x positions: 0 date, 1 "Položka", 2 counter-account, 3 symbols, 4 amount
export const X = { date: 48.2, item: 97.1, acc: 248.7, sym: 403.3, amount: 500 };

function pageHead(number, period, account) {
  return [
    [19.96, at(172.9, "Výpis z účtu")],
    [35.07, [...at(172.9, "Podnikatelský účet"), ...at(415.1, `Období: ${period}`)]],
    [46.41, [...at(172.9, `Číslo účtu/kód banky: ${account}`), ...at(484.7, `Číslo výpisu: ${number}`)]],
  ];
}
function tableHead(top) {
  return [
    [top, [[48.2, "Zaúčtováno"], [97.1, "Položka"], ...at(248.7, "Číslo protiúčtu"), ...at(403.3, "Variabilní symbol"),
      [521.6, "Částka"]]],
    [top + 9.6, [[48.2, "Provedeno"], ...at(97.1, "Částka obratu"), ...at(248.7, "Název protiúčtu"),
      ...at(403.3, "Konstantní symbol")]],
    [top + 19.2, [...at(97.1, "Popis"), ...at(248.7, "Kurz měny"), ...at(403.3, "Specifický symbol")]],
  ];
}
const FOOTER = [791.41, at(42.4, "Česká spořitelna, a.s., Praha 4, Testovací 1")];
const NEXT_PAGE = [786.65, at(462.2, "Pokračování na další straně")];

// blocks: [{ amount: haléře | null, rows: [[dy, items], ...] }]; row 0 is the first row of the block, the
// amount words are added to it. A block whose index is in breakBefore starts a new page; a block with
// breakBeforeRow: k continues from its row k on the next page.
// Header totals and the item count follow from the amounts unless given.
export function csStatement({
  blocks, breakBefore = [], number = 5, period = "1.5.2025 - 31.5.2025", account = "1234567890/0800",
  name = "Testovací dílna s.r.o.", currency = "CZK", opening = 1000000, credit, debit, closing,
  counts = "auto",
}) {
  const amounts = blocks.filter((b) => b.amount != null).map((b) => b.amount);
  const sumDebit = amounts.filter((a) => a < 0).reduce((s, a) => s - a, 0);
  const sumCredit = amounts.filter((a) => a > 0).reduce((s, a) => s + a, 0);
  credit ??= sumCredit;
  debit ??= sumDebit;
  closing ??= opening + credit - debit;
  if (counts === "auto") {
    const nDebit = amounts.filter((a) => a < 0).length;
    counts = [nDebit, amounts.length - nDebit];
  }

  const pages = [];
  let rows = [
    ...pageHead(number, period, account),
    [85.1, at(42.5, `Název účtu: ${name}`)],
    [94.1, at(42.5, `Měna účtu: ${currency}`)],
    [130, at(42.5, "Kód banky (BIC): GIBACZPX")],
    [249.46, at(42.5, "ZÁKLADNÍ ÚDAJE ÚČTU")],
    [261.11, [...at(42.5, "Počáteční zůstatek:"), ...at(200, fmt(opening))]],
    [270.71, [...at(42.5, "Celkem přišlo:"), ...at(200, fmt(credit))]],
    [280.31, [...at(42.5, "Celkem odešlo:"), ...at(200, fmt(-debit))]],
    [289.91, [...at(42.5, "Konečný zůstatek:"), ...at(200, fmt(closing))]],
    ...tableHead(336.78),
  ];
  let y = FIRST_ROW_P1;
  const newPage = () => {
    pages.push(page([...rows, NEXT_PAGE, FOOTER]));
    rows = [...pageHead(number, period, account), ...tableHead(85.36)];
    y = FIRST_ROW_PN;
  };
  blocks.forEach((b, i) => {
    if (breakBefore.includes(i)) newPage();
    let last = 0;
    let base = y;
    b.rows.forEach(([dy, items], k) => {
      if (k === b.breakBeforeRow) {
        newPage();
        base = y - dy;
      }
      const all = k === 0 && b.amount != null ? [...items, ...at(X.amount, fmt(b.amount, true))] : items;
      rows.push([base + dy, all]);
      last = Math.max(last, dy);
      if (base + dy > LAST_ROW) throw new Error("csStatement: block runs into the footer");
    });
    y = base + last + ROW_GAP;
  });
  rows.push([y, [...at(X.acc, "Konečný zůstatek:"), ...at(X.amount, fmt(closing))]]);
  rows.push([y + 29, at(48.2, "SHRNUTÍ POHYBŮ NA ÚČTU")]);
  if (counts) rows.push([y + 77, [...at(48.2, "Počet položek na výpise"), [415.6, String(counts[0])],
    [537.5, String(counts[1])]]]);
  pages.push(page([...rows, FOOTER]));
  return pages;
}

const date = (d) => [X.date, d];
const sym = (s) => [X.sym, s];
const acc = (a) => [X.acc, a];
const item = (t) => at(X.item, t);

// One transaction of each kind the reader tells apart. Invented values.
export const T = {
  // plain outgoing transfer: VS on the first row, description 11.07 lower, no "Provedeno" date
  plain: { amount: -125000, rows: [
    [0, [date("02.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("2025001")]],
    [11.07, item("FAKTURA TEST 2025001")],
  ] },
  // instant transfer: a second "Položka" line 9.6 lower shifts the KS row; "Provedeno" date at the end
  instant: { amount: -30000, rows: [
    [0, [date("05.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("19-2000000002/0300"), sym("7788")]],
    [9.6, item("okamžitá")],
    [19.02, [sym("0308")]],
    [31.51, item("TEST KVETEN")],
    [42.34, [[X.item, "04.05.2025"]]],
  ] },
  // SS only, no KS row
  ssOnly: { amount: -4500, rows: [
    [0, [date("06.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("2000000003/2010"), sym("1111")]],
    [20.25, [sym("9876543210")]],
    [31.08, item("TESTOVACI DUBEN")],
  ] },
  // card payment: VS, KS and SS, the card line (mask, d.tran date, country code, place, a digits-only token
  // spilling into the symbol column), then the second card line
  card: { amount: -12000, rows: [
    [0, [date("08.05.2025"), ...item("Platba kartou"), sym("1234567")]],
    [9.42, [sym("0379")]],
    [20.25, [sym("4000000001")]],
    [32.74, [[X.item, "XXXXXXXXXXXX4321"], [170.6, "d.tran.06.05.2025"], [324.9, "CZ"], [339.0, "Tabor"],
      [363.0, "PEKARNA"], [403.5, "77"]]],
    [43.58, [...item("CZK 120.00"), [158.1, "d.zúč.08.05.2025"], ...at(324.9, "částka v Kč:"), [388.0, "120.00"]]],
  ] },
  // ATM withdrawal: second "Položka" line, KS and SS shifted by it, place text spilling into column 3
  atm: { amount: -200000, rows: [
    [0, [date("10.05.2025"), ...item("Výběr hotovosti z bankomatu"), sym("88990011")]],
    [9.6, item("jiné banky")],
    [19.02, [sym("0001")]],
    [29.86, [sym("5000000002")]],
    [42.34, [[X.item, "XXXXXXXXXXXX4321"], [170.6, "d.tran.09.05.2025"], [324.9, "CZ"], [339.0, "Kolin"],
      [375.0, "BANKA,"], [411.3, "Nadrazi"]]],
    [53.18, [...item("CZK 2000.00"), [161.8, "d.zúč."], [184.8, "10.05.2025"]]],
  ] },
  // incoming payment: counter-account name and KS on the second row, description, "Provedeno" date
  incoming: { amount: 500000, rows: [
    [0, [date("12.05.2025"), ...item("Příchozí úhrada"), acc("3000000004/5500"), sym("31415926")]],
    [9.42, [...at(X.acc, "Jana Testová"), sym("0008")]],
    [21.08, item("TESTOVACI PRIJEM")],
    [32.71, [[X.item, "11.05.2025"]]],
  ] },
  // description 11.07 lower whose text runs into columns 2 and 3; the digits-only word in column 3 sits on
  // the description row and is skipped (without the check it would be an unexpected symbol position)
  spill: { amount: -9990, rows: [
    [0, [date("15.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("2000000005/0800")]],
    [11.07, [...item("TEST OBJEDNAVKA C"), [250, "QX"], [268, "TESTU"], [405, "4455"]]],
  ] },
  // fee group: head row with a date and no amount, then item rows with an amount and no date
  feeHead: { amount: null, rows: [[0, [date("31.05.2025"), ...item("Ceny za služby")]]] },
  fee1: { amount: -15000, rows: [[0, item("Cena za vedení účtu")]] },
  fee2: { amount: -4000, rows: [[0, item("Cena za výběr z bankomatu")], [9.6, item("jiné banky")]] },
  // a dated transaction after the group ends it
  interest: { amount: 35, rows: [[0, [date("31.05.2025"), ...item("Připsaný úrok")]]] },
  // SS without KS: ČS prints it in the first symbol row; more than 4 digits, so it is the SS
  longFirst: { amount: -7000, rows: [
    [0, [date("22.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("7001")]],
    [9.42, [sym("246813")]],
    [21.08, item("TEST SPECIFICKY")],
  ] },
  // more than 4 digits in the first symbol row and an SS row as well: cannot be read safely
  longFirstAndSs: { amount: -7100, rows: [
    [0, [date("23.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("7002")]],
    [9.42, [sym("246813")]],
    [20.25, [sym("135791")]],
    [32.0, item("TEST DVA SYMBOLY")],
  ] },
  // 4 digits in the first symbol row: the KS
  ks4: { amount: -7200, rows: [
    [0, [date("24.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("7003")]],
    [9.42, [sym("5555")]],
    [21.08, item("TEST KONSTANTNI")],
  ] },
  // a transaction whose description and "Provedeno" date continue on the next page
  split: { amount: -7300, breakBeforeRow: 1, rows: [
    [0, [date("25.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("7004")]],
    [11.07, item("TEST ROZDELENY")],
    [22.0, [[X.item, "25.05.2025"]]],
  ] },
  // a digits-only word 5 pt below the first row, nothing in column 1 there: not VS, KS or SS
  badSymbol: { amount: -10000, rows: [
    [0, [date("20.05.2025"), ...item("Tuzemská odchozí úhrada"), acc("1234567890/0100"), sym("42")]],
    [5.0, [sym("123")]],
    [11.07, item("CHYBNY RADEK")],
  ] },
};

const FULL = [T.plain, T.instant, T.ssOnly, T.card, T.atm, T.incoming, T.spill, T.feeHead, T.fee1, T.fee2,
  T.interest];
// the fee group head is the last row of page 1, its items are on page 2
const FULL_BREAK = [8];

export const CASES = {
  "ČS: full statement over two pages": csStatement({ blocks: FULL, breakBefore: FULL_BREAK }),
  "ČS: item count on the statement differs": csStatement({ blocks: FULL, breakBefore: FULL_BREAK, counts: [7, 3] }),
  "ČS: no item count on the statement, no count check": csStatement({ blocks: [T.plain, T.incoming], counts: null }),
  "ČS: unexpected symbol position": csStatement({ blocks: [T.plain, T.badSymbol], number: 1234 }),
  "ČS: totals differ": csStatement({ blocks: [T.plain], debit: 125100, closing: 874900 }),
  "ČS: symbol rows: more than 4 digits in the KS row and no SS row -> SS; 4 digits -> KS":
    csStatement({ blocks: [T.longFirst, T.ks4] }),
  "ČS: more than 4 digits in the KS row and an SS row -> error": csStatement({ blocks: [T.ks4, T.longFirstAndSs] }),
  "ČS: a transaction continued on the next page -> error": csStatement({ blocks: [T.plain, T.split] }),
  "ČS: fee group head at the end of a page, its item on the next page":
    csStatement({ blocks: [T.plain, T.feeHead, T.fee1], breakBefore: [2] }),
  "ČS: document number = year of the end date, statement number, order":
    csStatement({ blocks: [T.plain, T.ks4], number: 1234, period: "1.12.2024 - 31.12.2024" }),
};

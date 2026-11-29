// Invented UniCredit Bank PageWords for tests/uc.test.js. Every name, account, IBAN, card, symbol, amount and
// text is made up; only the layout mimics what the reader looks for (header labels and values, the address
// block right of the middle, the table head "Datum Valuta Transakce Příjmy Výdaje", right-aligned amounts,
// description lines 8.35 apart, the "Konečný zůstatek" row, the footer). The expected results in uc.test.js
// come from reference/vypisy_pdf_na_gpc.py run on these pages.

const W = 595.275;
const H = 841.889;
const CHAR = 4.5;            // rough glyph width; the reader looks at x0 of the texts and x1 of the amounts
const FIRST_ROW_P1 = 402.86;
const FIRST_ROW_PN = 131.5;
const SECOND_LINE = 8.73;    // from the first line of a transaction to its second line
const LINE = 8.35;           // further description lines
const ROW_GAP = 9.57;        // from the last line of a transaction to the next date
const LAST_ROW = 785;        // a block must end above the footer (790.94)

// Right edges of the amount columns, and the left edge of the description
export const X = { date: 28.3, valuta: 80.4, text: 128.6, credit: 480.3, debit: 539.6, balance: 566.2 };

const width = (text) => CHAR * Array.from(text).length;
// "a b c" from x, one word per token
function at(x, top, text, out) {
  for (const t of text.split(" ")) {
    out.push({ text: t, x0: x, x1: x + width(t), top });
    x += width(t) + 2.5;
  }
}
// one right-aligned word ending at x1
function right(x1, top, text, out) {
  out.push({ text, x0: x1 - width(text), x1, top });
}
// haléře -> "-1.250,00" (the statement's own format)
export function fmt(h) {
  const a = Math.abs(h);
  const int = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${h < 0 ? "-" : ""}${int},${String(a % 100).padStart(2, "0")}`;
}

function tableHead(top, out) {
  at(28.3, top, "Datum", out);
  at(80.4, top, "Valuta", out);
  at(128.3, top, "Transakce", out);
  out.push({ text: "Příjmy", x0: 451.0, x1: 478.5, top });
  out.push({ text: "Výdaje", x0: 506.8, x1: 535.8, top });
}
function footer(out) {
  at(31.2, 790.94, "UniCredit Bank Czech Republic and Slovakia, a.s., Sídlo: Testovací 1, Praha", out);
  at(31.2, 801.04, "Směrový kód banky: 2700, Swift: BACXCZPP, www.example.cz", out);
}

// blocks: [{ date, valuta?, amount: haléře | null, amountText?, amountAt?: "credit" | "debit" | "balance",
//   lines: [title, line 2, ...], extra?: [[dy, x0, text]], breakBeforeLine?: k }]
// A block whose index is in breakBefore starts a new page; breakBeforeLine: k continues the block from its
// line k on the next page. Header totals and counts follow from the amounts unless given; after: rows
// [[dy, x0, text]] below the "Konečný zůstatek" row.
export function ucStatement({
  blocks, breakBefore = [], number = 5, period = "01.05.2025 - 31.05.2025", iban = "CZ12 2700 0000 0012 3456 7890",
  currency = "CZK", address = ["Zkušební truhlářství s.r.o.", "Testovací 12", "123 45 Pokusov"],
  opening = 1000000, credit, debit, closing, counts = "auto", after = [],
}) {
  const amounts = blocks.filter((b) => b.amount != null).map((b) => b.amount);
  credit ??= amounts.filter((a) => a > 0).reduce((s, a) => s + a, 0);
  debit ??= amounts.filter((a) => a < 0).reduce((s, a) => s - a, 0);
  closing ??= opening + credit - debit;
  if (counts === "auto") {
    const nDebit = amounts.filter((a) => a < 0).length;
    counts = [amounts.length - nDebit, nDebit];
  }
  const [from, to] = period.split(" - ");
  const year = to.slice(-4);
  const pages = [];
  let out = [];
  at(280.2, 56.52, "Výpis z účtu", out);
  at(31.3, 94.1, "Číslo účtu", out);
  at(123.6, 94.1, iban.replace(/ /g, "").slice(14).replace(/^0+/, ""), out);
  at(181.2, 94.1, "Měna", out);
  at(232.8, 94.1, currency, out);
  at(31.3, 119.86, "Číslo účtu IBAN", out);
  at(116.4, 119.86, iban, out);
  address.forEach((t, i) => at(326.8, 130.22 + 10.5 * i, t, out));
  at(30.9, 145.38, "Číslo výpisu / rok", out);
  at(219.0, 145.38, `${number} / ${year}`, out);
  at(30.5, 170.9, "Strana 1", out);
  at(28.2, 188.19, "ID 4242", out);
  at(27.7, 206.49, "Testovací poznámka k výpisu.", out);
  // labels left at 298.6, values right-aligned at 567.9 (the counts are 2.3 lower than their label)
  at(26.8, 271.05, "Frekvence výpisu Měsíční", out);
  at(298.6, 271.05, "Počáteční zůstatek", out);
  right(567.9, 271.05, fmt(opening), out);
  at(26.8, 281.23, `Datum výpisu ${to}`, out);
  at(298.6, 281.23, "Příjmy", out);
  right(567.9, 281.23, fmt(credit), out);
  at(26.8, 291.8, `Období výpisu ${from} - ${to}`, out);
  if (counts) {
    at(298.6, 291.8, "Počet kreditních obratů", out);
    right(567.9, 294.05, String(counts[0]), out);
  }
  at(26.8, 302.32, "Typ účtu Běžný účet", out);
  at(298.6, 302.32, "Výdaje", out);
  right(567.9, 304.73, fmt(-debit), out);
  if (counts) {
    at(298.6, 313.42, "Počet debetních obratů", out);
    right(567.9, 315.73, String(counts[1]), out);
  }
  at(298.6, 326.38, "Konečný zůstatek", out);
  right(567.9, 326.38, fmt(closing), out);
  at(128.3, 373.0, "Počáteční zůstatek", out);
  right(567.9, 373.0, fmt(opening), out);
  tableHead(388.47, out);

  let y = FIRST_ROW_P1;
  let pageNo = 1;
  const newPage = () => {
    footer(out);
    pages.push({ width: W, height: H, words: out });
    out = [];
    pageNo++;
    at(245.9, 61.54, "Číslo účtu", out);
    at(443.8, 61.54, `Měna ${currency}`, out);
    at(245.6, 86.34, `Číslo výpisu / rok ${number} / ${year}`, out);
    at(443.7, 86.34, `Strana ${pageNo}`, out);
    tableHead(117.1, out);
    y = FIRST_ROW_PN;
  };
  blocks.forEach((b, i) => {
    if (breakBefore.includes(i)) newPage();
    let base = y;
    if (b.date) at(X.date, base, b.date, out);
    if (b.valuta) at(X.valuta, base, b.valuta, out);
    if (b.amount != null || b.amountText) {
      const text = b.amountText ?? fmt(b.amount);
      right(X[b.amountAt ?? (text.startsWith("-") ? "debit" : "credit")], base, text, out);
    }
    let last = 0;
    b.lines.forEach((t, k) => {
      const dy = k === 0 ? 0 : SECOND_LINE + LINE * (k - 1);
      if (k === b.breakBeforeLine) {
        newPage();
        base = y - dy;
      }
      at(X.text, base + dy, t, out);
      last = dy;
      if (base + dy > LAST_ROW) throw new Error("ucStatement: block runs into the footer");
    });
    for (const [dy, x0, t] of b.extra ?? []) at(x0, base + dy, t, out);
    y = base + last + ROW_GAP;
  });
  at(X.date, y, to, out);
  at(128.3, y, "Konečný zůstatek", out);
  right(X.balance, y, fmt(closing), out);
  for (const [dy, x0, t] of after) at(x0, y + dy, t, out);
  footer(out);
  pages.push({ width: W, height: H, words: out });
  return pages;
}

// One transaction of each kind the reader tells apart. Invented values.
export const T = {
  // account fee: debit, no counter-account, title only
  fee: { date: "01.05.2025", amount: -19900, lines: ["Poplatek za vedení účtu", "Za období 04/2025"] },
  // card payment: the line after the original amount is "terminal, merchant"
  card: { date: "02.05.2025", amount: -24500, lines: [
    "Platba u obchodníka", "Datum transakce: : 29.04.2025", "4111-1XXX-XXXX-1111", "JAN TESTER", "CZK 245,00",
    "T0001234, PEKARNA U NADRAZI", "Pokusov, CZE",
  ] },
  // incoming transfer: counter-account, payer, symbols in the short form, value date in the Valuta column
  incoming: { date: "05.05.2025", valuta: "04.05.2025", amount: 1500000, lines: [
    "TUZEMSKÁ PLATBA PŘÍCHOZÍ", "Číslo účtu: 19-2000000002/0300", "Plátce: Jana Testová",
    "VS: 2025017 KS: 0308 SS: 42",
  ] },
  // outgoing transfer: counter-account with leading zeros, payee, symbols in the long form
  outgoing: { date: "08.05.2025", amount: -1234567, lines: [
    "TUZEMSKÁ PLATBA ODCHOZÍ", "Číslo účtu: 000019-0000123457/0800", "Příjemce: TESTOVACI DODAVATEL",
    "Variabilní symbol: 20250099", "Konstantní symbol: 0558", "Specifický symbol: 77",
  ] },
  // ATM withdrawal: "Bankomat " + the merchant part of the terminal line
  atm: { date: "11.05.2025", amount: -200000, lines: [
    "Výběr z UCB bankomatu v ČR", "Výběr z bankomatu", "Datum transakce: : 10.05.2025", "4111-1XXX-XXXX-1111",
    "JAN TESTER", "CZK 2.000,00", "ATM00042, TEST ATM Nadrazi", "POKUSOV, CZE",
  ] },
  // interest: a small credit, an amount-like text in the description left of the Příjmy column is not taken
  interest: { date: "31.05.2025", amount: 417, lines: ["KREDITNÍ ÚROK", "Hrubý úrok za období 4,17"] },
  // symbols only from lines starting with a symbol label: "XVS: 9", "SSx 3" and the message line do not count;
  // the same value twice (leading zeros aside) keeps the first one
  firstWins: { date: "12.05.2025", amount: -10000, lines: [
    "TUZEMSKÁ PLATBA ODCHOZÍ", "Číslo účtu: 1234567890/0100", "XVS: 9", "Zpráva: VS 7", "SSx 3",
    "VS: 0005 KS 1 VS 5", "Konstantní symbol: 0001",
  ] },
  // counterparty name by sign: a debit takes Příjemce first, a credit Plátce first; a symbol in a name is text
  debitBoth: { date: "19.05.2025", amount: -5000, lines: [
    "TUZEMSKÁ PLATBA ODCHOZÍ", "Plátce: TESTOVACI PLATCE", "Příjemce: TESTOVACI PRIJEMCE VS 999",
  ] },
  creditBoth: { date: "20.05.2025", amount: 6000, lines: [
    "TUZEMSKÁ PLATBA PŘÍCHOZÍ", "Příjemce: TESTOVACI PRIJEMCE", "Plátce: TESTOVACI PLATCE", "KS: 0000000308",
  ] },
  debitPayerOnly: { date: "21.05.2025", amount: -7000, lines: ["TUZEMSKÁ PLATBA ODCHOZÍ", "Plátce: JEN PLATCE"] },
  creditPayeeOnly: { date: "22.05.2025", amount: 8000, lines: ["TUZEMSKÁ PLATBA PŘÍCHOZÍ", "Příjemce: JEN PRIJEMCE"] },
  // an amount-like word on the first row whose right edge is left of the Příjmy heading is text
  amountLikeTitle: { date: "23.05.2025", amount: -10000, lines: ["SPLÁTKA 1.000,00 TEST"] },
  big: { date: "24.05.2025", amount: 1234567890, lines: ["TUZEMSKÁ PLATBA PŘÍCHOZÍ", "Plátce: VELKY PLATCE"] },
  // a foreign or incomplete counter-account is dropped, no payer line: the title is the description
  noPayer: { date: "13.05.2025", amount: 50000, lines: ["ZAHRANIČNÍ PLATBA PŘÍCHOZÍ", "Číslo účtu: DE8937", "SS:12"] },
  // card payment without the original-amount line: the title is the description; symbols are not read
  cardNoPlace: { date: "14.05.2025", amount: -9900, lines: ["Platba u obchodníka", "4111-1XXX-XXXX-1111", "VS: 77"] },
  // errors
  noAmount: { date: "15.05.2025", amount: null, lines: ["TUZEMSKÁ PLATBA ODCHOZÍ"] },
  twoAmounts: { date: "15.05.2025", amount: -10000, extra: [[0, 459.8, "100,00"]], lines: ["TUZEMSKÁ PLATBA"] },
  inBalance: { date: "15.05.2025", amount: -10000, amountAt: "balance", lines: ["TUZEMSKÁ PLATBA"] },
  minusInCredit: { date: "15.05.2025", amount: -10000, amountAt: "credit", lines: ["TUZEMSKÁ PLATBA"] },
  plusInDebit: { date: "15.05.2025", amount: 10000, amountAt: "debit", lines: ["TUZEMSKÁ PLATBA"] },
  badValuta: { date: "15.05.2025", valuta: "14.05.25", amount: -10000, lines: ["TUZEMSKÁ PLATBA"] },
  longSymbol: { date: "15.05.2025", amount: -10000, lines: ["TUZEMSKÁ PLATBA", "VS: 12345678901"] },
  symConflict: { date: "15.05.2025", amount: -10000, lines: ["TUZEMSKÁ PLATBA", "VS: 11", "Variabilní symbol: 012"] },
  ks5: { date: "15.05.2025", amount: -10000, lines: ["TUZEMSKÁ PLATBA", "KS: 012345"] },
  split: { date: "16.05.2025", amount: -10000, breakBeforeLine: 1, lines: ["TUZEMSKÁ PLATBA", "Příjemce: TEST"] },
  // a second date 2.5 pt below the first one: the first date gets no words of its own
  closeDates: { date: "17.05.2025", amount: -10000, extra: [[2.5, 28.3, "18.05.2025"]], lines: ["TUZEMSKÁ PLATBA"] },
};

// pages with the words of the given text removed from page 1
function without(pages, texts) {
  return pages.map((p, i) => (i ? p : { ...p, words: p.words.filter((w) => !texts.includes(w.text)) }));
}
// pages with one word text replaced on page `index`
function renamed(pages, index, from, to) {
  return pages.map((p, i) => (i !== index ? p
    : { ...p, words: p.words.map((w) => (w.text === from ? { ...w, text: to } : w)) }));
}

const FULL = [T.fee, T.card, T.incoming, T.outgoing, T.atm, T.interest];

export const CASES = {
  "UC: full statement over two pages": ucStatement({ blocks: FULL, breakBefore: [3] }),
  "UC: symbols only from symbol lines, equal duplicates; foreign account; card payment without a place":
    ucStatement({ blocks: [T.firstWins, T.noPayer, T.cardNoPlace] }),
  "UC: counterparty name by the sign of the amount":
    ucStatement({ blocks: [T.debitBoth, T.creditBoth, T.debitPayerOnly, T.creditPayeeOnly] }),
  "UC: amount-like word left of the Příjmy column; amount over ten million":
    ucStatement({ blocks: [T.amountLikeTitle, T.big] }),
  "UC: no transactions": ucStatement({ blocks: [] }),
  "UC: account with a prefix, negative opening balance, no address":
    ucStatement({ blocks: [T.fee, T.incoming], iban: "CZ55 2700 0000 1912 3456 7890", opening: -5000000, address: [] }),
  "UC: no counts on the statement, no count check": ucStatement({ blocks: [T.fee], counts: null }),
  "UC: item count on the statement differs": ucStatement({ blocks: FULL, breakBefore: [3], counts: [2, 5] }),
  "UC: totals differ": ucStatement({ blocks: [T.fee], debit: 20000, closing: 980000 }),
  "UC: the table ends at the Konečný zůstatek row":
    ucStatement({ blocks: [T.fee], after: [[10.2, 28.3, "01.06.2025"], [10.2, 128.6, "PO KONCI"], [10.2, 450, "1,00"]] }),
  "UC: document number = year of the end date, statement number, order":
    ucStatement({ blocks: [T.fee, T.interest], number: 1234, period: "01.12.2024 - 31.12.2024" }),
  "UC: no amount": ucStatement({ blocks: [T.fee, T.noAmount] }),
  "UC: two amounts": ucStatement({ blocks: [T.twoAmounts] }),
  "UC: amount in the balance column": ucStatement({ blocks: [T.fee, T.inBalance] }),
  "UC: minus sign in the Příjmy column": ucStatement({ blocks: [T.minusInCredit] }),
  "UC: no minus sign in the Výdaje column": ucStatement({ blocks: [T.fee, T.plusInDebit] }),
  "UC: unexpected text in the Valuta column": ucStatement({ blocks: [T.badValuta] }),
  "UC: symbol longer than 10 digits": ucStatement({ blocks: [T.fee, T.longSymbol] }),
  "UC: the same symbol twice with different values": ucStatement({ blocks: [T.fee, T.symConflict] }),
  "UC: constant symbol longer than 4 digits": ucStatement({ blocks: [T.fee, T.ks5] }),
  "UC: a transaction continued on the next page": ucStatement({ blocks: [T.fee, T.split] }),
  "UC: no Výdaje in the table head on page 1": without(ucStatement({ blocks: [T.fee] }), ["Výdaje"]),
  "UC: no IBAN": without(ucStatement({ blocks: [T.fee] }), ["IBAN"]),
  "UC: two dates in the Datum column less than 3 pt apart": ucStatement({ blocks: [T.fee, T.closeDates] }),
  "UC: a page whose table head has no Transakce word is not read":
    renamed(ucStatement({ blocks: FULL, breakBefore: [3] }), 1, "Transakce", "TransakceX"),
};

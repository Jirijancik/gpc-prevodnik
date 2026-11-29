// UniCredit Bank reader (bank-uc.js) and the item-count check (convert.js) on the invented statements of
// tests/ucstatements.js. EXPECTED was produced by reference/vypisy_pdf_na_gpc.py (parse_uc and convert() on the
// same words through a stub pdf object, amounts converted to haléře), not by the JS. Invented values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES } from "./ucstatements.js";
import { parseUc } from "../site/src/core/bank-uc.js";
import { detectBanks } from "../site/src/core/banks.js";
import { convertPages } from "../site/src/core/convert.js";
import { SkipError } from "../site/src/core/errors.js";

const d3 = (y, m, d) => ({ y, m, d });
const ymd = (d) => `${d.y}-${d.m}-${d.d}`;
const row = (t) => [ymd(t.posted), ymd(t.valuta), t.amount, t.account, t.vs, t.ks, t.ss, t.code, t.desc];

const EXPECTED = {
  "UC: full statement over two pages": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 6 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 214.50)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1021450, credit: 1500417, debit: 1478967, number: 5, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 4, countCredit: 2, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
      ["2025-5-2", "2025-5-2", -24500, "", "", "", "", "250050002", "PEKARNA U NADRAZI"],
      ["2025-5-5", "2025-5-4", 1500000, "19-2000000002/0300", "2025017", "0308", "42", "250050003", "Jana Testová"],
      ["2025-5-8", "2025-5-8", -1234567, "000019-0000123457/0800", "20250099", "0558", "77", "250050004", "TESTOVACI DODAVATEL"],
      ["2025-5-11", "2025-5-11", -200000, "", "", "", "", "250050005", "Výběr z bankomatu"],
      ["2025-5-31", "2025-5-31", 417, "", "", "", "", "250050006", "KREDITNÍ ÚROK"],
    ],
    gpc: [
      "0740000001234567890Zkušební truhlářství30042500000001000000+00000001021450+000000014789670000000015004170005310525              ",
      "0750000001234567890000000000000000000002500500010000000199001000000000000000000000000000000010525Poplatek za vedení ú00203010525",
      "0750000001234567890000000000000000000002500500020000000245001000000000000000000000000000000020525PEKARNA U NADRAZI   00203020525",
      "0750000001234567890000019200000000200002500500030000015000002000202501700030003080000000042040525Jana Testová        00203050525",
      "0750000001234567890000019000012345700002500500040000012345671002025009900080005580000000077080525TESTOVACI DODAVATEL 00203080525",
      "0750000001234567890000000000000000000002500500050000002000001000000000000000000000000000000110525Výběr z bankomatu   00203110525",
      "0750000001234567890000000000000000000002500500060000000004172000000000000000000000000000000310525KREDITNÍ ÚROK       00203310525",
      "",
    ],
  },
  "UC: symbols only from symbol lines, equal duplicates; foreign account; card payment without a place": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 3 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 301.00)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1030100, credit: 50000, debit: 19900, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 1, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-12", "2025-5-12", -10000, "1234567890/0100", "0005", "1", "", "250050001", "TUZEMSKÁ PLATBA ODCHOZÍ"],
      ["2025-5-13", "2025-5-13", 50000, "", "", "", "12", "250050002", "ZAHRANIČNÍ PLATBA PŘÍCHOZÍ"],
      ["2025-5-14", "2025-5-14", -9900, "", "", "", "", "250050003", "Platba u obchodníka"],
    ],
  },
  "UC: counterparty name by the sign of the amount": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 4 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 020.00)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1002000, credit: 14000, debit: 12000, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 2, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-19", "2025-5-19", -5000, "", "", "", "", "250050001", "TESTOVACI PRIJEMCE VS 999"],
      ["2025-5-20", "2025-5-20", 6000, "", "", "0000000308", "", "250050002", "TESTOVACI PLATCE"],
      ["2025-5-21", "2025-5-21", -7000, "", "", "", "", "250050003", "JEN PLATCE"],
      ["2025-5-22", "2025-5-22", 8000, "", "", "", "", "250050004", "JEN PRIJEMCE"],
    ],
  },
  "UC: amount-like word left of the Příjmy column; amount over ten million": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 12 355 578.90)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1235557890, credit: 1234567890, debit: 10000, number: 5, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 1, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-23", "2025-5-23", -10000, "", "", "", "", "250050001", "SPLÁTKA 1.000,00 TEST"],
      ["2025-5-24", "2025-5-24", 1234567890, "", "", "", "", "250050002", "VELKY PLATCE"],
    ],
    gpc: [
      "0740000001234567890Zkušební truhlářství30042500000001000000+00001235557890+000000000100000000012345678900005310525              ",
      "0750000001234567890000000000000000000002500500010000000100001000000000000000000000000000000230525SPLÁTKA 1.000,00 TES00203230525",
      "0750000001234567890000000000000000000002500500020012345678902000000000000000000000000000000240525VELKY PLATCE        00203240525",
      "",
    ],
  },
  "UC: no transactions": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 0 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 000.00)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1000000, credit: 0, debit: 0, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 0, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
    ],
    gpc: [
      "0740000001234567890Zkušební truhlářství30042500000001000000+00000001000000+000000000000000000000000000000005310525              ",
      "",
    ],
  },
  "UC: account with a prefix, negative opening balance, no address": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek -50 000.00 → -35 199.00)",
    header: {
      account: "19-1234567890/2700", currency: "CZK", name: "", opening: -5000000, closing: -3519900,
      credit: 1500000, debit: 19900, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31), countDebit: 1,
      countCredit: 1, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
      ["2025-5-5", "2025-5-4", 1500000, "19-2000000002/0300", "2025017", "0308", "42", "250050002", "Jana Testová"],
    ],
  },
  "UC: no counts on the statement, no count check": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 1 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 801.00)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 980100, credit: 0, debit: 19900, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
    ],
  },
  "UC: item count on the statement differs": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (počet pohybů 4 výdajů a 2 příjmů místo 5 a 2), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 6",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1021450, credit: 1500417, debit: 1478967, number: 5, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 5, countCredit: 2, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
      ["2025-5-2", "2025-5-2", -24500, "", "", "", "", "250050002", "PEKARNA U NADRAZI"],
      ["2025-5-5", "2025-5-4", 1500000, "19-2000000002/0300", "2025017", "0308", "42", "250050003", "Jana Testová"],
      ["2025-5-8", "2025-5-8", -1234567, "000019-0000123457/0800", "20250099", "0558", "77", "250050004", "TESTOVACI DODAVATEL"],
      ["2025-5-11", "2025-5-11", -200000, "", "", "", "", "250050005", "Výběr z bankomatu"],
      ["2025-5-31", "2025-5-31", 417, "", "", "", "", "250050006", "KREDITNÍ ÚROK"],
    ],
  },
  "UC: totals differ": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (výdaje 199.00 místo 200.00; konečný zůstatek nesedí), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 1",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 980000, credit: 0, debit: 20000, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 0, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
    ],
  },
  "UC: the table ends at the Konečný zůstatek row": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 1 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 801.00)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 980100, credit: 0, debit: 19900, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 0, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
    ],
  },
  "UC: document number = year of the end date, statement number, order": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 2 pohybů, CZK, výpis č. 1234, 01.12.2024–31.12.2024, "
      + "zůstatek 10 000.00 → 9 805.17)",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 980517, credit: 417, debit: 19900, number: 1234, dateFrom: d3(2024, 12, 1), dateTo: d3(2024, 12, 31),
      countDebit: 1, countCredit: 1, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "242340001", "Poplatek za vedení účtu"],
      ["2025-5-31", "2025-5-31", 417, "", "", "", "", "242340002", "KREDITNÍ ÚROK"],
    ],
  },
  "UC: no amount": {
    status: "error",
    message: "pohyb č. 2: nenašel jsem částku",
    parseError: "pohyb č. 2: nenašel jsem částku",
  },
  "UC: two amounts": {
    status: "error",
    message: "pohyb č. 1: nenašel jsem částku",
    parseError: "pohyb č. 1: nenašel jsem částku",
  },
  "UC: amount in the balance column": {
    status: "error",
    message: "pohyb č. 2: částka je v nečekaném sloupci",
    parseError: "pohyb č. 2: částka je v nečekaném sloupci",
  },
  "UC: minus sign in the Příjmy column": {
    status: "error",
    message: "pohyb č. 1: částka je v nečekaném sloupci",
    parseError: "pohyb č. 1: částka je v nečekaném sloupci",
  },
  "UC: no minus sign in the Výdaje column": {
    status: "error",
    message: "pohyb č. 2: částka je v nečekaném sloupci",
    parseError: "pohyb č. 2: částka je v nečekaném sloupci",
  },
  "UC: unexpected text in the Valuta column": {
    status: "error",
    message: "pohyb č. 1: nečekaný text ve sloupci Valuta",
    parseError: "pohyb č. 1: nečekaný text ve sloupci Valuta",
  },
  "UC: symbol longer than 10 digits": {
    status: "error",
    message: "pohyb č. 2: symbol delší než 10 číslic",
    parseError: "pohyb č. 2: symbol delší než 10 číslic",
  },
  "UC: the same symbol twice with different values": {
    status: "error",
    message: "pohyb č. 2: stejný symbol je na výpisu dvakrát s různou hodnotou",
    parseError: "pohyb č. 2: stejný symbol je na výpisu dvakrát s různou hodnotou",
  },
  "UC: constant symbol longer than 4 digits": {
    status: "error",
    message: "pohyb č. 2: konstantní symbol delší než 4 číslice",
    parseError: "pohyb č. 2: konstantní symbol delší než 4 číslice",
  },
  "UC: a transaction continued on the next page": {
    status: "error",
    message: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
    parseError: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  },
  "UC: no Výdaje in the table head on page 1": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: tabulka pohybů",
    parseError: "nenašel jsem v PDF údaj: tabulka pohybů",
  },
  "UC: no IBAN": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: IBAN",
    parseError: "nenašel jsem v PDF údaj: IBAN",
  },
  "UC: two dates in the Datum column less than 3 pt apart": {
    status: "error",
    message: "pohyb č. 2: nečekané rozložení sloupce Datum",
    parseError: "pohyb č. 2: nečekané rozložení sloupce Datum",
  },
  "UC: a page whose table head has no Transakce word is not read": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (výdaje 444.00 místo 14 789.67; "
      + "příjmy 15 000.00 místo 15 004.17; konečný zůstatek nesedí; "
      + "počet pohybů 2 výdajů a 1 příjmů místo 4 a 2), soubor .gpc nevytvořen. Načteno pohybů: 3",
    header: {
      account: "1234567890/2700", currency: "CZK", name: "Zkušební truhlářství s.r.o.", opening: 1000000,
      closing: 1021450, credit: 1500417, debit: 1478967, number: 5, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 4, countCredit: 2, columns: [451, 506.8, 535.8],
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-1", "2025-5-1", -19900, "", "", "", "", "250050001", "Poplatek za vedení účtu"],
      ["2025-5-2", "2025-5-2", -24500, "", "", "", "", "250050002", "PEKARNA U NADRAZI"],
      ["2025-5-5", "2025-5-4", 1500000, "19-2000000002/0300", "2025017", "0308", "42", "250050003", "Jana Testová"],
    ],
  },
};

const FULL = "UC: full statement over two pages";

test("every UC case has a Python expectation", () => {
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(CASES));
});

test("detectBanks recognises the invented UniCredit statement", () => {
  const found = detectBanks(CASES[FULL][0]);
  assert.deepEqual(found.map((b) => b.name), ["UniCredit Bank"]);
  assert.equal(found[0].parse, parseUc);
});

for (const [name, pages] of Object.entries(CASES)) {
  const exp = EXPECTED[name];
  test(`${name}: parseUc as in Python`, () => {
    if (exp.parseError) {
      assert.throws(() => parseUc(pages), (e) => e instanceof Error && e.message === exp.parseError);
      return;
    }
    const { header, txns } = parseUc(pages);
    assert.deepEqual(header, exp.header);
    assert.deepEqual(txns.map(row), exp.txns);
    for (const t of txns) {
      assert.equal(t.currency, "CZK");
      assert.equal(t.fee, "");
    }
  });
  test(`${name}: convertPages as in Python`, () => {
    const r = convertPages("vypis.pdf", pages, new Map());
    assert.equal(r.status, exp.status);
    assert.equal(r.message, exp.message);
    if (exp.gpc) assert.deepEqual(new TextDecoder("windows-1250").decode(r.bytes).split("\r\n"), exp.gpc);
  });
}

// The transactions of the full statement one by one, so that a failure names the logic that broke.
const KINDS = [
  "account fee: debit by the right edge of the amount (its left edge is left of the Výdaje heading), title",
  "card payment: the merchant from the line after the original amount, terminal number dropped",
  "incoming transfer: Číslo účtu, Plátce, short symbols, value date from the Valuta column",
  "outgoing transfer on page 2: account with leading zeros, Příjemce, long symbols",
  "ATM withdrawal: fixed description",
  "interest: credit; an amount-like word left of the Příjmy column stays text",
];

test("full statement: one name per transaction", () => {
  assert.equal(KINDS.length, EXPECTED[FULL].txns.length);
});

KINDS.forEach((kind, i) => {
  test(`UC ${kind}`, () => {
    const { txns } = parseUc(CASES[FULL]);
    assert.deepEqual(row(txns[i]), EXPECTED[FULL].txns[i]);
  });
});

test("UC: header from the IBAN (with and without prefix), the address block, counts, negative opening", () => {
  const full = parseUc(CASES[FULL]).header;
  assert.equal(full.account, "1234567890/2700");
  assert.equal(full.name, "Zkušební truhlářství s.r.o.");
  assert.deepEqual([full.countCredit, full.countDebit], [2, 4]);
  const other = parseUc(CASES["UC: account with a prefix, negative opening balance, no address"]).header;
  assert.deepEqual([other.account, other.name, other.opening], ["19-1234567890/2700", "", -5000000]);
  const noCounts = parseUc(CASES["UC: no counts on the statement, no count check"]).header;
  assert.equal(noCounts.countDebit, undefined);
  assert.equal(noCounts.countCredit, undefined);
});

test("UC: the full statement has two pages and converts", () => {
  const pages = CASES[FULL];
  assert.equal(pages.length, 2);
  const r = convertPages("x.pdf", pages, new Map());
  assert.equal(r.status, "ok");
  assert.equal(r.bank, "UniCredit Bank");
});

test("UC: symbols only from symbol lines; equal values (leading zeros aside) keep the first; none for a card", () => {
  const { txns } = parseUc(CASES["UC: symbols only from symbol lines, equal duplicates; foreign account; card payment without a place"]);
  assert.deepEqual(txns.map((t) => [t.vs, t.ks, t.ss]), [["0005", "1", ""], ["", "", "12"], ["", "", ""]]);
});

test("UC: counterparty: Příjemce first for a debit, Plátce first for a credit; symbols in a name are text", () => {
  const { txns } = parseUc(CASES["UC: counterparty name by the sign of the amount"]);
  assert.deepEqual(txns.map((t) => [t.desc, t.vs, t.ks]), [
    ["TESTOVACI PRIJEMCE VS 999", "", ""], ["TESTOVACI PLATCE", "", "0000000308"], ["JEN PLATCE", "", ""],
    ["JEN PRIJEMCE", "", ""],
  ]);
});

test("UC: an amount-like word left of the Příjmy heading is not an amount; amounts over ten million", () => {
  const { txns } = parseUc(CASES["UC: amount-like word left of the Příjmy column; amount over ten million"]);
  assert.deepEqual(txns.map((t) => [t.amount, t.desc]), [[-10000, "SPLÁTKA 1.000,00 TEST"], [1234567890, "VELKY PLATCE"]]);
});

test("UC: a statement without transactions gives a header-only file", () => {
  const r = convertPages("x.pdf", CASES["UC: no transactions"], new Map());
  assert.equal(r.status, "ok");
  assert.equal(r.count, 0);
  assert.equal(new TextDecoder("windows-1250").decode(r.bytes).split("\r\n").length, 2);
});

test("UC: nothing below the Konečný zůstatek row is read", () => {
  const { txns } = parseUc(CASES["UC: the table ends at the Konečný zůstatek row"]);
  assert.equal(txns.length, 1);
});

test("UC: the item count is a problem of its own", () => {
  const r = convertPages("x.pdf", CASES["UC: item count on the statement differs"], new Map());
  assert.equal(r.status, "error");
  assert.ok(r.message.includes("(počet pohybů 4 výdajů a 2 příjmů místo 5 a 2)"));
});

// Every ValueError text of uc_transaction, surfacing as CHYBA.
const ERRORS = {
  "UC: no amount": "pohyb č. 2: nenašel jsem částku",
  "UC: two amounts": "pohyb č. 1: nenašel jsem částku",
  "UC: amount in the balance column": "pohyb č. 2: částka je v nečekaném sloupci",
  "UC: minus sign in the Příjmy column": "pohyb č. 1: částka je v nečekaném sloupci",
  "UC: no minus sign in the Výdaje column": "pohyb č. 2: částka je v nečekaném sloupci",
  "UC: unexpected text in the Valuta column": "pohyb č. 1: nečekaný text ve sloupci Valuta",
  "UC: symbol longer than 10 digits": "pohyb č. 2: symbol delší než 10 číslic",
  "UC: a transaction continued on the next page": "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  "UC: two dates in the Datum column less than 3 pt apart": "pohyb č. 2: nečekané rozložení sloupce Datum",
  "UC: the same symbol twice with different values": "pohyb č. 2: stejný symbol je na výpisu dvakrát s různou hodnotou",
  "UC: constant symbol longer than 4 digits": "pohyb č. 2: konstantní symbol delší než 4 číslice",
};
for (const [name, message] of Object.entries(ERRORS)) {
  test(`${name} -> CHYBA with the Python text`, () => {
    assert.deepEqual(convertPages("x.pdf", CASES[name], new Map()), { name: "x.pdf", status: "error", message });
  });
}

test("UC: a missing table head or IBAN is a skip for a missing value", () => {
  for (const [name, what] of [["UC: no Výdaje in the table head on page 1", "tabulka pohybů"], ["UC: no IBAN", "IBAN"]]) {
    assert.throws(() => parseUc(CASES[name]), SkipError);
    assert.deepEqual(convertPages("x.pdf", CASES[name], new Map()), {
      name: "x.pdf", status: "skip", message: `nenašel jsem v PDF údaj: ${what}`, missingValue: true,
    });
  }
});

test("UC: a page whose table head lacks Valuta or Transakce is skipped, not an error", () => {
  const { txns } = parseUc(CASES["UC: a page whose table head has no Transakce word is not read"]);
  assert.equal(txns.length, 3); // the three transactions of page 1
});

test("UC: document number = 2-digit year of the end date + 3-digit statement number + 4-digit order", () => {
  const { txns } = parseUc(CASES["UC: document number = year of the end date, statement number, order"]);
  assert.deepEqual(txns.map((t) => t.code), ["242340001", "242340002"]);
});

// Česká spořitelna reader (bank-cs.js) and the item-count check (convert.js) on the invented statements of
// tests/csstatements.js. EXPECTED was produced by reference/vypisy_pdf_na_gpc.py (parse_cs and convert() on the
// same words through a stub pdf object, amounts converted to haléře), not by the JS. Invented values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES } from "./csstatements.js";
import { parseCs } from "../site/src/core/bank-cs.js";
import { detectBanks } from "../site/src/core/banks.js";
import { convertPages } from "../site/src/core/convert.js";

const d3 = (y, m, d) => ({ y, m, d });
const ymd = (d) => `${d.y}-${d.m}-${d.d}`;
const row = (t) => [ymd(t.posted), ymd(t.valuta), t.amount, t.account, t.vs, t.ks, t.ss, t.code, t.desc];

const EXPECTED = {
  "ČS: full statement over two pages": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Česká spořitelna, 10 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 995.45)",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 1099545, credit: 500035, debit: 400490, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 8, countCredit: 2,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "250050001", "FAKTURA TEST 2025001"],
      ["2025-5-5", "2025-5-4", -30000, "19-2000000002/0300", "7788", "0308", "", "250050002", "TEST KVETEN"],
      ["2025-5-6", "2025-5-6", -4500, "2000000003/2010", "1111", "", "9876543210", "250050003", "TESTOVACI DUBEN"],
      ["2025-5-8", "2025-5-6", -12000, "", "1234567", "0379", "4000000001", "250050004", "Tabor PEKARNA 77"],
      ["2025-5-10", "2025-5-9", -200000, "", "88990011", "0001", "5000000002", "250050005", "Výběr z bankomatu"],
      ["2025-5-12", "2025-5-11", 500000, "3000000004/5500", "31415926", "0008", "", "250050006", "Jana Testová"],
      ["2025-5-15", "2025-5-15", -9990, "2000000005/0800", "", "", "", "250050007", "TEST OBJEDNAVKA C"],
      ["2025-5-31", "2025-5-31", -15000, "", "", "", "", "250050008", "Cena za vedení účtu"],
      ["2025-5-31", "2025-5-31", -4000, "", "", "", "", "250050009", "Cena za výběr z bankomatu jiné banky"],
      ["2025-5-31", "2025-5-31", 35, "", "", "", "", "250050010", "Připsaný úrok"],
    ],
    gpc: [
      "0740000001234567890Testovací dílna s.r.30042500000001000000+00000001099545+000000004004900000000005000350005310525              ",
      "0750000001234567890000000123456789000002500500010000001250001000202500100010000000000000000020525FAKTURA TEST 202500100203020525",
      "0750000001234567890000019200000000200002500500020000000300001000000778800030003080000000000040525TEST KVETEN         00203050525",
      "0750000001234567890000000200000000300002500500030000000045001000000111100201000009876543210060525TESTOVACI DUBEN     00203060525",
      "0750000001234567890000000000000000000002500500040000000120001000123456700000003794000000001060525Tabor PEKARNA 77    00203080525",
      "0750000001234567890000000000000000000002500500050000002000001008899001100000000015000000002090525Výběr z bankomatu   00203100525",
      "0750000001234567890000000300000000400002500500060000005000002003141592600550000080000000000110525Jana Testová        00203120525",
      "0750000001234567890000000200000000500002500500070000000099901000000000000080000000000000000150525TEST OBJEDNAVKA C   00203150525",
      "0750000001234567890000000000000000000002500500080000000150001000000000000000000000000000000310525Cena za vedení účtu 00203310525",
      "0750000001234567890000000000000000000002500500090000000040001000000000000000000000000000000310525Cena za výběr z bank00203310525",
      "0750000001234567890000000000000000000002500500100000000000352000000000000000000000000000000310525Připsaný úrok       00203310525",
      "",
    ],
  },
  "ČS: item count on the statement differs": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (počet pohybů 8 výdajů a 2 příjmů místo 7 a 3), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 10",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 1099545, credit: 500035, debit: 400490, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 7, countCredit: 3,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "250050001", "FAKTURA TEST 2025001"],
      ["2025-5-5", "2025-5-4", -30000, "19-2000000002/0300", "7788", "0308", "", "250050002", "TEST KVETEN"],
      ["2025-5-6", "2025-5-6", -4500, "2000000003/2010", "1111", "", "9876543210", "250050003", "TESTOVACI DUBEN"],
      ["2025-5-8", "2025-5-6", -12000, "", "1234567", "0379", "4000000001", "250050004", "Tabor PEKARNA 77"],
      ["2025-5-10", "2025-5-9", -200000, "", "88990011", "0001", "5000000002", "250050005", "Výběr z bankomatu"],
      ["2025-5-12", "2025-5-11", 500000, "3000000004/5500", "31415926", "0008", "", "250050006", "Jana Testová"],
      ["2025-5-15", "2025-5-15", -9990, "2000000005/0800", "", "", "", "250050007", "TEST OBJEDNAVKA C"],
      ["2025-5-31", "2025-5-31", -15000, "", "", "", "", "250050008", "Cena za vedení účtu"],
      ["2025-5-31", "2025-5-31", -4000, "", "", "", "", "250050009", "Cena za výběr z bankomatu jiné banky"],
      ["2025-5-31", "2025-5-31", 35, "", "", "", "", "250050010", "Připsaný úrok"],
    ],
  },
  "ČS: no item count on the statement, no count check": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Česká spořitelna, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 13 750.00)",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 1375000, credit: 500000, debit: 125000, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "250050001", "FAKTURA TEST 2025001"],
      ["2025-5-12", "2025-5-11", 500000, "3000000004/5500", "31415926", "0008", "", "250050002", "Jana Testová"],
    ],
  },
  "ČS: unexpected symbol position": {
    status: "error",
    message: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
    parseError: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
  },
  "ČS: totals differ": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (výdaje 1 250.00 místo 1 251.00; konečný zůstatek nesedí), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 1",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 874900, credit: 0, debit: 125100, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 0,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "250050001", "FAKTURA TEST 2025001"],
    ],
  },
  "ČS: symbol rows: more than 4 digits in the KS row and no SS row -> SS; 4 digits -> KS": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Česká spořitelna, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 858.00)",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 985800, credit: 0, debit: 14200, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 0,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-22", "2025-5-22", -7000, "1234567890/0100", "7001", "", "246813", "250050001", "TEST SPECIFICKY"],
      ["2025-5-24", "2025-5-24", -7200, "1234567890/0100", "7003", "5555", "", "250050002", "TEST KONSTANTNI"],
    ],
  },
  "ČS: more than 4 digits in the KS row and an SS row -> error": {
    status: "error",
    message: "pohyb č. 2: symbol delší než 4 číslice v řádku konstantního symbolu",
    parseError: "pohyb č. 2: symbol delší než 4 číslice v řádku konstantního symbolu",
  },
  "ČS: a transaction continued on the next page -> error": {
    status: "error",
    message: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
    parseError: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  },
  "ČS: fee group head at the end of a page, its item on the next page": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Česká spořitelna, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 8 600.00)",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 860000, credit: 0, debit: 140000, number: 5, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 0,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "250050001", "FAKTURA TEST 2025001"],
      ["2025-5-31", "2025-5-31", -15000, "", "", "", "", "250050002", "Cena za vedení účtu"],
    ],
  },
  "ČS: document number = year of the end date, statement number, order": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Česká spořitelna, 2 pohybů, CZK, výpis č. 1234, 01.12.2024–31.12.2024, "
      + "zůstatek 10 000.00 → 8 678.00)",
    header: {
      account: "1234567890/0800", currency: "CZK", name: "Testovací dílna s.r.o.", opening: 1000000,
      closing: 867800, credit: 0, debit: 132200, number: 1234, dateFrom: d3(2024, 12, 1), dateTo: d3(2024, 12, 31),
      countDebit: 2, countCredit: 0,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-2", "2025-5-2", -125000, "1234567890/0100", "2025001", "", "", "242340001", "FAKTURA TEST 2025001"],
      ["2025-5-24", "2025-5-24", -7200, "1234567890/0100", "7003", "5555", "", "242340002", "TEST KONSTANTNI"],
    ],
  },
};

const FULL = "ČS: full statement over two pages";

test("every ČS case has a Python expectation", () => {
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(CASES));
});

test("detectBanks recognises the invented ČS statement", () => {
  const found = detectBanks(CASES[FULL][0]);
  assert.deepEqual(found.map((b) => b.name), ["Česká spořitelna"]);
  assert.equal(found[0].parse, parseCs);
});

for (const [name, pages] of Object.entries(CASES)) {
  const exp = EXPECTED[name];
  test(`${name}: parseCs as in Python`, () => {
    if (exp.parseError) {
      assert.throws(() => parseCs(pages), (e) => e instanceof Error && e.message === exp.parseError);
      return;
    }
    const { header, txns } = parseCs(pages);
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
  "plain transfer: VS on the first row, description below, valuta = posted",
  "instant transfer: the second \"Položka\" line shifts the KS row; trailing \"Provedeno\" date is the valuta",
  "SS only: no KS row",
  "card payment: VS + KS + SS, d.tran date, country code dropped, digits-only token in column 3 kept as text",
  "ATM withdrawal: fixed description, symbols shifted by the second line, place text in column 3",
  "incoming payment: counter-account name and KS only, \"Provedeno\" date",
  "description spilling into column 3 with a digits-only word: not a symbol, no error",
  "fee group item on the page after its \"Ceny za služby\" head: date from the head, no symbols",
  "fee group item with a two-line text",
  "a dated transaction after the fee group ends the group",
];

test("full statement: one name per transaction", () => {
  assert.equal(KINDS.length, EXPECTED[FULL].txns.length);
});

KINDS.forEach((kind, i) => {
  test(`ČS ${kind}`, () => {
    const { txns } = parseCs(CASES[FULL]);
    assert.deepEqual(row(txns[i]), EXPECTED[FULL].txns[i]);
  });
});

test("ČS: the unexpected symbol position surfaces as CHYBA with the Python text", () => {
  const r = convertPages("x.pdf", CASES["ČS: unexpected symbol position"], new Map());
  assert.deepEqual(r, { name: "x.pdf", status: "error", message: "pohyb č. 2: nečekaná poloha symbolu na výpisu" });
});

test("ČS: the item count is a problem of its own, after the totals", () => {
  const r = convertPages("x.pdf", CASES["ČS: item count on the statement differs"], new Map());
  assert.equal(r.status, "error");
  assert.ok(r.message.includes("(počet pohybů 8 výdajů a 2 příjmů místo 7 a 3)"));
  assert.equal(r.missingValue, undefined);
});

test("ČS: more than 4 digits in the KS row without an SS row is the SS; 4 digits stay the KS", () => {
  const { txns } = parseCs(CASES["ČS: symbol rows: more than 4 digits in the KS row and no SS row -> SS; 4 digits -> KS"]);
  assert.deepEqual(txns.map((t) => [t.ks, t.ss]), [["", "246813"], ["5555", ""]]);
});

test("ČS: more than 4 digits in the KS row plus an SS row -> CHYBA", () => {
  const r = convertPages("x.pdf", CASES["ČS: more than 4 digits in the KS row and an SS row -> error"], new Map());
  assert.deepEqual(r, {
    name: "x.pdf", status: "error",
    message: "pohyb č. 2: symbol delší než 4 číslice v řádku konstantního symbolu",
  });
});

test("ČS: a transaction whose rows continue on the next page -> CHYBA", () => {
  const r = convertPages("x.pdf", CASES["ČS: a transaction continued on the next page -> error"], new Map());
  assert.deepEqual(r, {
    name: "x.pdf", status: "error", message: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  });
});

test("ČS: a fee group head at the end of a page with its item on the next page still converts", () => {
  const pages = CASES["ČS: fee group head at the end of a page, its item on the next page"];
  assert.equal(pages.length, 2);
  assert.equal(convertPages("x.pdf", pages, new Map()).status, "ok");
});

test("ČS: document number = 2-digit year of the end date + 3-digit statement number + 4-digit order", () => {
  const { txns } = parseCs(CASES["ČS: document number = year of the end date, statement number, order"]);
  assert.deepEqual(txns.map((t) => t.code), ["242340001", "242340002"]);
});

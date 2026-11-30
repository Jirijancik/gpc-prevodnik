// Komerční banka reader (bank-kb.js), detection of several banks on one page 1 (banks.js) and the candidate loop
// (convert.js) on the invented statements of tests/kbstatements.js. EXPECTED and DETECT_EXPECTED were produced by
// reference/vypisy_pdf_na_gpc.py (parse_kb and convert() on the same words through a stub pdf object, amounts
// converted to haléře), not by the JS. Invented values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES, DETECT, T, kbStatement } from "./kbstatements.js";
import { parseKb } from "../site/src/core/bank-kb.js";
import { parseRb } from "../site/src/core/bank-rb.js";
import { parseUc } from "../site/src/core/bank-uc.js";
import { detectBanks } from "../site/src/core/banks.js";
import { convertBatch, convertPages } from "../site/src/core/convert.js";
import { SkipError } from "../site/src/core/errors.js";

const d3 = (y, m, d) => ({ y, m, d });
const ymd = (d) => `${d.y}-${d.m}-${d.d}`;
const row = (t) => [ymd(t.posted), ymd(t.valuta), t.amount, t.account, t.vs, t.ks, t.ss, t.code, t.desc];
const gpcLines = (r) => new TextDecoder("windows-1250").decode(r.bytes).split("\r\n");

const EXPECTED = {
  "KB: full statement over three pages, recap on the last table page": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 12 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 219 011.29)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121901129, credit: 2337700, debit: 125238829, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 8, countCredit: 4, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
      ["2025-5-7", "2025-5-7", -50000, "9876543210/0100", "", "0558", "", "250070003", "TRVALÝ PŘÍKAZ - MĚSÍČNÍ"],
      ["2025-5-8", "2025-5-8", 300000, "1111111111/2010", "", "", "9", "250070004", "KLUB PŘÁTEL ZKUŠEBNÍCH VÝPISŮ Z.S."],
      ["2025-5-9", "2025-5-9", -1990, "", "123", "", "", "250070005", "CENA ZA TESTOVACÍ SLUŽBU"],
      ["2025-5-10", "2025-5-10", -4500, "", "", "", "", "250070006", "TESTOVACI POJISTOVNA"],
      ["2025-5-11", "2025-5-11", 777700, "DE89370400440532013000", "", "", "", "250070007", "TEST GMBH"],
      ["2025-5-12", "2025-5-10", -24550, "", "1234567", "1111", "424242424", "250070008", "PEKARNA U NADRAZI"],
      ["2025-5-13", "2025-5-13", -200000, "", "1234568", "", "", "250070009", "Výběr z bankomatu"],
      ["2025-5-14", "2025-5-14", -1000, "", "", "", "", "250070010", "TRANSAKCE PLATEBNÍ KARTOU"],
      ["2025-5-15", "2025-5-15", -1500000, "19-1234567890/0100", "1", "123", "", "250070011", "SPRAVOVÁNÍ ÚVĚRU"],
      ["2025-5-16", "2025-5-16", 10000, "1234567890/0300", "", "", "5", "250070012", "FIRMA 2025 456"],
    ],
    gpc: [
      "0740896000457000123Zkušební dílna s.r.o30042500000001000000+00000121901129-000001252388290000000023377000007310525CZ000100MB    ",
      "0750896000457000123200020000000001900002500700010000012500002000202501700030003080000000042040525Jana Testová        01001050525",
      "0750896000457000123300020000000000000002500700020001234567891002025009900080000000000000077060525TESTOVACI DODAVATEL 01001060525",
      "0750896000457000123021498765300000000002500700030000000500001000000000000010005580000000000070525TRVALÝ PŘÍKAZ - MĚSÍ01001070525",
      "0750896000457000123111111111100000000002500700040000003000002000000000000201000000000000009080525KLUB PŘÁTEL ZKUŠEBNÍ01001080525",
      "0750896000457000123000000000000000000002500700050000000019901000000012300000000000000000000090525CENA ZA TESTOVACÍ SL01001090525",
      "0750896000457000123000000000000000000002500700060000000045001000000000000000000000000000000100525TESTOVACI POJISTOVNA01001100525",
      "0750896000457000123000000000000000000002500700070000007777002000000000000000000000000000000110525TEST GMBH           01001110525",
      "0750896000457000123000000000000000000002500700080000000245501000123456700000011110424242424100525PEKARNA U NADRAZI   01001120525",
      "0750896000457000123000000000000000000002500700090000002000001000123456800000000000000000000130525Výběr z bankomatu   01001130525",
      "0750896000457000123000000000000000000002500700100000000010001000000000000000000000000000000140525TRANSAKCE PLATEBNÍ K01001140525",
      "0750896000457000123089612345700001900002500700110000015000001000000000100010001230000000000150525SPRAVOVÁNÍ ÚVĚRU    01001150525",
      "0750896000457000123089612345700000000002500700120000000100002000000000000030000000000000005160525FIRMA 2025 456      01001160525",
      "",
    ],
  },
  "KB: recap on a page of its own, period with a year on the start date": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 22 499.95)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 2249995, credit: 1250000, debit: 5, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "250070002", "POPLATEK"],
    ],
  },
  "KB: period across New Year without a year on the start date, negative opening balance": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 1, 20.12.2029–19.01.2030, "
      + "zůstatek -1 234 567.89 → -1 234 567.94)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: -123456789,
      closing: -123456794, credit: 0, debit: 5, number: 1, dateFrom: d3(2029, 12, 20), dateTo: d3(2030, 1, 19),
      countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "300010001", "POPLATEK"],
    ],
    gpc: [
      "0740896000457000123Zkušební dílna s.r.o19122900000123456789-00000123456794-000000000000050000000000000000001190130CZ000100MB    ",
      "0750896000457000123000000000000000000003000100010000000000051000000000000000000000000000000170525POPLATEK            01001170525",
      "",
    ],
  },
  "KB: name without an ID: line, account without a prefix, EUR": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, EUR, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 22 500.00)",
    bank: "Komerční banka",
    header: {
      account: "2000000001/0100", currency: "EUR", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 2250000, credit: 1250000, debit: 0, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
    ],
    gpc: [
      "0741000200000000000Zkušební dílna s.r.o30042500000001000000+00000002250000+000000000000000000000012500000007310525CZ000100MB    ",
      "0751000200000000000200020000000001900002500700010000012500002000202501700030003080000000042040525Jana Testová        02001050525",
      "",
    ],
  },
  "KB: no IBAN line: the GPC header ends with spaces": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 22 254.50)",
    bank: "Komerční banka",
    header: {
      account: "19-2000000009/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 2225450, credit: 1250000, debit: 24550, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 1, columns: [461.6], km: true,
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-12", "2025-5-10", -24550, "", "1234567", "1111", "424242424", "250070002", "PEKARNA U NADRAZI"],
    ],
    gpc: [
      "0749000200000000019Zkušební dílna s.r.o30042500000001000000+00000002225450+000000000245500000000012500000007310525              ",
      "0759000200000000019200020000000001900002500700010000012500002000202501700030003080000000042040525Jana Testová        01001050525",
      "0759000200000000019000000000000000000002500700020000000245501000123456700000011110424242424100525PEKARNA U NADRAZI   01001120525",
      "",
    ],
  },
  "KB: no address block: no name, the holder's own name is the counterparty": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -5 000.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "", opening: 1000000, closing: -500000, credit: 0,
      debit: 1500000, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 0,
      columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-15", "2025-5-15", -1500000, "19-1234567890/0100", "1", "123", "", "250070001", "ZKUŠEBNÍ DÍLNA S.R.O."],
    ],
  },
  "KB: holder's name in full case folding (ß = SS) equals the counterparty name": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -5 000.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Grüße Test s.r.o.", opening: 1000000, closing: -500000,
      credit: 0, debit: 1500000, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31), countDebit: 1,
      countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-15", "2025-5-15", -1500000, "1234567890/0100", "1", "123", "", "250070001", "SPRAVOVÁNÍ ÚVĚRU"],
    ],
  },
  "KB: empty credit column in the recap": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 224 567.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -122456789, credit: 0, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070001", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: empty debit column in the recap, empty count column": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 22 500.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 2250000, credit: 1250000, debit: 0, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
    ],
  },
  "KB: no counts in the recap, no count check": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: unreadable counts in the recap are ignored": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: no transactions": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 0 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 000.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 1000000, credit: 0, debit: 0, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
    ],
    gpc: [
      "0740896000457000123Zkušební dílna s.r.o30042500000001000000+00000001000000+000000000000000000000000000000007310525CZ000100MB    ",
      "",
    ],
  },
  "KB: item count on the statement differs": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (počet pohybů 1 výdajů a 1 příjmů místo 1 a 2), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 2",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 2, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: totals differ": {
    status: "error",
    message: "načtené pohyby nesedí s výpisem (příjmy 12 500.00 místo 12 500.01; konečný zůstatek nesedí), "
      + "soubor .gpc nevytvořen. Načteno pohybů: 1",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 2250001, credit: 1250001, debit: 0, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
    ],
  },
  "KB: document number = year of the end date, statement number, order": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 1234, 01.12.2024–31.12.2024, "
      + "zůstatek 10 000.00 → 9 999.90)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999990, credit: 0, debit: 10, number: 1234, dateFrom: d3(2024, 12, 1), dateTo: d3(2024, 12, 31),
      countDebit: 2, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "242340001", "POPLATEK"],
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "242340002", "POPLATEK"],
    ],
  },
  "KB: the footer ends the table on a page without Pokračování": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: nothing below KONEČNÝ ZŮSTATEK is read": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 999.95)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999995, credit: 0, debit: 5, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "250070001", "POPLATEK"],
    ],
  },
  "KB: nothing below Pokračování na další straně is read": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: a one-day period without a start year": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 05.03.2031–05.03.2031, "
      + "zůstatek 10 000.00 → 9 999.95)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999995, credit: 0, debit: 5, number: 7, dateFrom: d3(2031, 3, 5), dateTo: d3(2031, 3, 5),
      countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "310070001", "POPLATEK"],
    ],
  },
  "KB: a one-day period on 1 January": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.01.2027–01.01.2027, "
      + "zůstatek 10 000.00 → 9 999.95)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999995, credit: 0, debit: 5, number: 7, dateFrom: d3(2027, 1, 1), dateTo: d3(2027, 1, 1),
      countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "270070001", "POPLATEK"],
    ],
  },
  "KB: the first recap counts, a later one is ignored": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: recap labels in a payment message are ignored": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → -1 212 067.89)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: -121206789, credit: 1250000, debit: 123456789, number: 7, dateFrom: d3(2025, 5, 1),
      dateTo: d3(2025, 5, 31), countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-5", "2025-5-4", 1250000, "19-2000000002/0300", "2025017", "0308", "42", "250070001", "Jana Testová"],
      ["2025-5-6", "2025-5-6", -123456789, "2000000003/0800", "20250099", "", "77", "250070002", "TESTOVACI DODAVATEL A.S."],
    ],
  },
  "KB: card lines of another brand or without a brand": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 923.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 992300, credit: 0, debit: 7700, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-19", "2025-5-19", -3300, "", "", "", "", "250070001", "KNIHKUPECTVI TEST"],
      ["2025-5-19", "2025-5-19", -4400, "", "", "", "", "250070002", "LEKARNA TEST"],
    ],
  },
  "KB: the counter account on row 4": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 10 099.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 1009900, credit: 9900, debit: 0, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 0, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-20", "2025-5-20", 9900, "5555555555/0100", "", "", "", "250070001", "ZKUSEBNI NAKLADATELSTVI"],
    ],
  },
  "KB: a digits-only word in the description column ending at the symbol edge": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 1 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 999.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999900, credit: 0, debit: 100, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-21", "2025-5-21", -100, "", "", "", "", "250070001", "TEST PRIJEMCE"],
    ],
  },
  "KB: constant symbols of 5, 6, 10 digits and zero-padded ones": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 5 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 9 995.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 999500, credit: 0, debit: 500, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 5, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-22", "2025-5-22", -100, "", "1", "", "12345", "250070001", "KS PET"],
      ["2025-5-22", "2025-5-22", -100, "", "2", "", "77", "250070002", "KS SEST"],
      ["2025-5-22", "2025-5-22", -100, "", "", "", "1234567890", "250070003", "KS DESET"],
      ["2025-5-22", "2025-5-22", -100, "", "3", "0000000308", "", "250070004", "KS NULY"],
      ["2025-5-22", "2025-5-22", -100, "", "", "", "9", "250070005", "KS NULY PET"],
    ],
  },
  "KB: ATM and cash withdrawal titles outside card payments": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 8 500.00)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 850000, credit: 0, debit: 150000, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 2, countCredit: 0, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-23", "2025-5-23", -100000, "", "", "", "", "250070001", "Výběr z bankomatu"],
      ["2025-5-23", "2025-5-23", -50000, "", "", "", "", "250070002", "Výběr hotovosti na pobočce"],
    ],
  },
  "KB: an amount split over the posting row and the row below": {
    status: "error",
    message: "pohyb č. 2: nenašel jsem částku",
    parseError: "pohyb č. 2: nenašel jsem částku",
  },
  "KB: a name merged with the VS": {
    status: "error",
    message: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
    parseError: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
  },
  "KB: no Popis in the table head on page 1": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: tabulka pohybů",
    parseError: "nenašel jsem v PDF údaj: tabulka pohybů",
  },
  "KB: no recap": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: Obraty na účtu",
    parseError: "nenašel jsem v PDF údaj: Obraty na účtu",
  },
  "KB: recap without the turnover line": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: Obraty na účtu",
    parseError: "nenašel jsem v PDF údaj: Obraty na účtu",
  },
  "KB: unreadable turnover in the recap": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: Obraty na účtu",
    parseError: "nenašel jsem v PDF údaj: Obraty na účtu",
  },
  "KB: no table head": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: tabulka pohybů",
    parseError: "nenašel jsem v PDF údaj: tabulka pohybů",
  },
  "KB: no account number": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: k účtu",
    parseError: "nenašel jsem v PDF údaj: k účtu",
  },
  "KB: a posting date without an amount belongs to the transaction above": {
    status: "error",
    message: "pohyb č. 1: nečekaný text ve sloupci Datum",
    parseError: "pohyb č. 1: nečekaný text ve sloupci Datum",
  },
  "KB: an amount without a posting date belongs to the transaction above": {
    status: "error",
    message: "pohyb č. 1: nenašel jsem částku",
    parseError: "pohyb č. 1: nenašel jsem částku",
  },
  "KB: no amount word in the amount format": {
    status: "error",
    message: "pohyb č. 2: nenašel jsem částku",
    parseError: "pohyb č. 2: nenašel jsem částku",
  },
  "KB: an amount one row below the posting date": {
    status: "error",
    message: "pohyb č. 1: nenašel jsem částku",
    parseError: "pohyb č. 1: nenašel jsem částku",
  },
  "KB: two posting dates less than 2 pt apart": {
    status: "error",
    message: "pohyb č. 2: nečekané rozložení sloupce Datum",
    parseError: "pohyb č. 2: nečekané rozložení sloupce Datum",
  },
  "KB: text that is not a date in the Datum column": {
    status: "error",
    message: "pohyb č. 2: nečekaný text ve sloupci Datum",
    parseError: "pohyb č. 2: nečekaný text ve sloupci Datum",
  },
  "KB: a date two rows below the posting date": {
    status: "error",
    message: "pohyb č. 1: nečekaný text ve sloupci Datum",
    parseError: "pohyb č. 1: nečekaný text ve sloupci Datum",
  },
  "KB: two transaction dates": {
    status: "error",
    message: "pohyb č. 2: nečekaný text ve sloupci Datum",
    parseError: "pohyb č. 2: nečekaný text ve sloupci Datum",
  },
  "KB: a symbol in the fourth row": {
    status: "error",
    message: "pohyb č. 1: nečekaná poloha symbolu na výpisu",
    parseError: "pohyb č. 1: nečekaná poloha symbolu na výpisu",
  },
  "KB: two symbols in one row": {
    status: "error",
    message: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
    parseError: "pohyb č. 2: nečekaná poloha symbolu na výpisu",
  },
  "KB: symbol longer than 10 digits": {
    status: "error",
    message: "pohyb č. 2: symbol delší než 10 číslic",
    parseError: "pohyb č. 2: symbol delší než 10 číslic",
  },
  "KB: a transaction continued on the next page": {
    status: "error",
    message: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
    parseError: "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  },
  "KB: page 1 also names an earlier bank's BIC": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Komerční banka, 2 pohybů, CZK, výpis č. 7, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 17 776.95)",
    bank: "Komerční banka",
    header: {
      account: "123-4567890/0100", currency: "CZK", name: "Zkušební dílna s.r.o.", opening: 1000000,
      closing: 1777695, credit: 777700, debit: 5, number: 7, dateFrom: d3(2025, 5, 1), dateTo: d3(2025, 5, 31),
      countDebit: 1, countCredit: 1, columns: [461.6], km: true, iban: "CZ000100",
    },
    // [posted, valuta, amount, account, vs, ks, ss, code, desc]
    txns: [
      ["2025-5-11", "2025-5-11", 777700, "CZ5555000000001234567890", "", "", "", "250070001", "TEST BANKA"],
      ["2025-5-17", "2025-5-17", -5, "", "", "", "", "250070002", "POPLATEK"],
    ],
  },
  "KB: earlier bank's mark and no recap: the first skip is reported": {
    status: "skip",
    message: "nenašel jsem v PDF údaj: Číslo účtu",
    parseError: "nenašel jsem v PDF údaj: Obraty na účtu",
  },
};

const DETECT_EXPECTED = {
  "UniCredit Bank statement with the bare KB BIC": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 24 801.00)",
    bank: "UniCredit Bank",
  },
  "UniCredit Bank statement with the full KB mark": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (UniCredit Bank, 2 pohybů, CZK, výpis č. 5, 01.05.2025–31.05.2025, "
      + "zůstatek 10 000.00 → 24 801.00)",
    bank: "UniCredit Bank",
  },
  "Raiffeisenbank statement with the bare KB BIC": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Raiffeisenbank, 1 pohybů, CZK, výpis č. 7, 01.03.2025–31.03.2025, "
      + "zůstatek 1 000.00 → 800.00)",
    bank: "Raiffeisenbank",
  },
  "Raiffeisenbank statement with the full KB mark": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Raiffeisenbank, 1 pohybů, CZK, výpis č. 7, 01.03.2025–31.03.2025, "
      + "zůstatek 1 000.00 → 800.00)",
    bank: "Raiffeisenbank",
  },
  "Fio statement with the bare KB BIC": {
    status: "ok",
    message: "vypis.pdf → vypis.gpc  (Fio banka, 1 pohybů, CZK, výpis č. 4, 01.04.2025–30.04.2025, "
      + "zůstatek 100.00 → 70.00)",
    bank: "Fio banka",
  },
  "UniCredit Bank statement with the full KB mark, transaction without amount": {
    status: "error",
    message: "pohyb č. 2: nenašel jsem částku",
  },
};

const FULL = "KB: full statement over three pages, recap on the last table page";
const parsed = (name) => parseKb(CASES[name]);

test("every KB case has a Python expectation", () => {
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(CASES));
  assert.deepEqual(Object.keys(DETECT_EXPECTED), Object.keys(DETECT));
});

for (const [name, pages] of Object.entries(CASES)) {
  const exp = EXPECTED[name];
  test(`${name}: parseKb as in Python`, () => {
    if (exp.parseError) {
      assert.throws(() => parseKb(pages), (e) => e instanceof Error && e.message === exp.parseError);
      return;
    }
    const { header, txns } = parseKb(pages);
    assert.deepEqual(header, exp.header);
    assert.deepEqual(txns.map(row), exp.txns);
    for (const t of txns) {
      assert.equal(t.currency, exp.header.currency);
      assert.equal(t.fee, "");
    }
  });
  test(`${name}: convertPages as in Python`, () => {
    const r = convertPages("vypis.pdf", pages, new Map());
    assert.equal(r.status, exp.status);
    assert.equal(r.message, exp.message);
    if (exp.bank) assert.equal(r.bank, exp.bank);
    if (exp.gpc) assert.deepEqual(gpcLines(r), exp.gpc);
  });
}

for (const [name, pages] of Object.entries(DETECT)) {
  const exp = DETECT_EXPECTED[name];
  test(`detection: ${name}: convertPages as in Python`, () => {
    const r = convertPages("vypis.pdf", pages, new Map());
    assert.equal(r.status, exp.status);
    assert.equal(r.message, exp.message);
    if (exp.bank) assert.equal(r.bank, exp.bank);
  });
}

// The transactions of the full statement one by one, so that a failure names the logic that broke.
const KINDS = [
  "incoming transfer: name + account, VS/KS/SS by row, the transaction date one row lower is the value date",
  "outgoing transfer: amount of three words, VS + SS without KS",
  "account only, no name: the kind is the description; KS alone",
  "name on two lines, then the account; SS alone",
  "the bank's internal 16-digit account: not a counter-account, not a name; VS alone",
  "name + internal account: the name is the description, the account is dropped",
  "IBAN with spaces, then the BIC line",
  "card payment: masked card number, merchant, place",
  "ATM withdrawal: fixed description",
  "card payment without a merchant line: the kind",
  "the holder's own name (other case) as counterparty: the kind",
  "a digits-only word 1.1 pt left of the symbol edge is counterparty text",
];

test("full statement: one name per transaction", () => {
  assert.equal(KINDS.length, EXPECTED[FULL].txns.length);
});

KINDS.forEach((kind, i) => {
  test(`KB ${kind}`, () => {
    assert.deepEqual(row(parsed(FULL).txns[i]), EXPECTED[FULL].txns[i]);
  });
});

test("KB: the full statement has three table pages and converts", () => {
  assert.equal(CASES[FULL].length, 3);
  const r = convertPages("x.pdf", CASES[FULL], new Map());
  assert.equal(r.status, "ok");
  assert.equal(r.bank, "Komerční banka");
  assert.equal(r.count, 12);
});

test("KB: header: account, currency, number, period with and without the start year, across New Year", () => {
  const full = parsed(FULL).header;
  assert.deepEqual([full.account, full.currency, full.number, full.dateFrom, full.dateTo],
    ["123-4567890/0100", "CZK", 7, d3(2025, 5, 1), d3(2025, 5, 31)]);
  const year = parsed("KB: recap on a page of its own, period with a year on the start date").header;
  assert.deepEqual([year.dateFrom, year.dateTo], [d3(2025, 5, 1), d3(2025, 5, 31)]);
  const ny = parsed("KB: period across New Year without a year on the start date, negative opening balance").header;
  assert.deepEqual([ny.dateFrom, ny.dateTo, ny.opening], [d3(2029, 12, 20), d3(2030, 1, 19), -123456789]);
  const eur = parsed("KB: name without an ID: line, account without a prefix, EUR").header;
  assert.deepEqual([eur.account, eur.currency, eur.name], ["2000000001/0100", "EUR", "Zkušební dílna s.r.o."]);
});

test("KB: the header asks for the KM dialect and carries the IBAN start when the statement has an IBAN: line", () => {
  const full = parsed(FULL).header;
  assert.deepEqual([full.km, full.iban], [true, "CZ000100"]);
  const noIban = parsed("KB: no IBAN line: the GPC header ends with spaces").header;
  assert.equal(noIban.km, true);
  assert.equal("iban" in noIban, false);
  const lines = gpcLines(convertPages("x.pdf", CASES["KB: no IBAN line: the GPC header ends with spaces"], new Map()));
  assert.ok(lines[0].endsWith(" ".repeat(14)));
  assert.ok(gpcLines(convertPages("x.pdf", CASES[FULL], new Map()))[0].endsWith("CZ000100MB    "));
});

test("KB: the account name is the first address line below the ID: line; no address -> empty", () => {
  assert.equal(parsed(FULL).header.name, "Zkušební dílna s.r.o.");
  assert.equal(parsed("KB: no address block: no name, the holder's own name is the counterparty").header.name, "");
});

test("KB: description falls back to the kind when the name equals the holder's (case-insensitive, ß = SS)", () => {
  assert.equal(parsed(FULL).txns[10].desc, "SPRAVOVÁNÍ ÚVĚRU");
  assert.equal(parsed("KB: holder's name in full case folding (ß = SS) equals the counterparty name").txns[0].desc,
    "SPRAVOVÁNÍ ÚVĚRU");
  // no holder name on the statement: the counterparty name stays
  assert.equal(parsed("KB: no address block: no name, the holder's own name is the counterparty").txns[0].desc,
    "ZKUŠEBNÍ DÍLNA S.R.O.");
});

test("KB: recap turnovers and counts, empty columns, on the last table page or a page of its own", () => {
  const pick = (h) => [h.credit, h.debit, h.countCredit, h.countDebit];
  assert.deepEqual(pick(parsed(FULL).header), [2337700, 125238829, 4, 8]);
  assert.deepEqual(pick(parsed("KB: recap on a page of its own, period with a year on the start date").header),
    [1250000, 5, 1, 1]);
  assert.deepEqual(pick(parsed("KB: empty credit column in the recap").header), [0, 123456789, 0, 1]);
  assert.deepEqual(pick(parsed("KB: empty debit column in the recap, empty count column").header), [1250000, 0, 1, 0]);
  for (const name of ["KB: no counts in the recap, no count check", "KB: unreadable counts in the recap are ignored"]) {
    const h = parsed(name).header;
    assert.equal(h.countCredit, undefined);
    assert.equal(h.countDebit, undefined);
    assert.equal(convertPages("x.pdf", CASES[name], new Map()).status, "ok");
  }
});

test("KB: no recap, no turnover line or an unreadable turnover -> skip for a missing value", () => {
  for (const name of ["KB: no recap", "KB: recap without the turnover line", "KB: unreadable turnover in the recap"]) {
    assert.throws(() => parseKb(CASES[name]), SkipError);
    assert.deepEqual(convertPages("x.pdf", CASES[name], new Map()), {
      name: "x.pdf", status: "skip", message: "nenašel jsem v PDF údaj: Obraty na účtu", missingValue: true,
    });
  }
});

test("KB: symbols by row: VS, KS, SS each alone, VS + SS without KS", () => {
  const t = parsed(FULL).txns;
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => [t[i].vs, t[i].ks, t[i].ss]), [
    ["2025017", "0308", "42"], ["20250099", "", "77"], ["", "0558", ""], ["", "", "9"], ["123", "", ""],
  ]);
});

test("KB: the amount is all words of the amount column on the posting row", () => {
  assert.equal(parsed(FULL).txns[1].amount, -123456789);
  assert.equal(parsed("KB: no transactions").txns.length, 0);
});

test("KB: the end of the table: Pokračování na další straně, KONEČNÝ ZŮSTATEK, the footer", () => {
  for (const name of ["KB: nothing below Pokračování na další straně is read",
    "KB: nothing below KONEČNÝ ZŮSTATEK is read", "KB: the footer ends the table on a page without Pokračování"]) {
    assert.equal(convertPages("x.pdf", CASES[name], new Map()).status, "ok", name);
  }
});

test("KB: the item count is a problem of its own; totals differ", () => {
  const count = convertPages("x.pdf", CASES["KB: item count on the statement differs"], new Map());
  assert.equal(count.status, "error");
  assert.ok(count.message.includes("(počet pohybů 1 výdajů a 1 příjmů místo 1 a 2)"));
  const totals = convertPages("x.pdf", CASES["KB: totals differ"], new Map());
  assert.equal(totals.status, "error");
  assert.ok(totals.message.startsWith("načtené pohyby nesedí s výpisem (příjmy 12 500.00 místo 12 500.01; "));
});

test("KB: document number = 2-digit year of the end date + 3-digit statement number + 4-digit order", () => {
  const { txns } = parsed("KB: document number = year of the end date, statement number, order");
  assert.deepEqual(txns.map((t) => t.code), ["242340001", "242340002"]);
});

// Every ValueError text of kb_transaction, surfacing as CHYBA.
const ERRORS = {
  "KB: no amount word in the amount format": "pohyb č. 2: nenašel jsem částku",
  "KB: an amount one row below the posting date": "pohyb č. 1: nenašel jsem částku",
  "KB: an amount without a posting date belongs to the transaction above": "pohyb č. 1: nenašel jsem částku",
  "KB: two posting dates less than 2 pt apart": "pohyb č. 2: nečekané rozložení sloupce Datum",
  "KB: text that is not a date in the Datum column": "pohyb č. 2: nečekaný text ve sloupci Datum",
  "KB: a date two rows below the posting date": "pohyb č. 1: nečekaný text ve sloupci Datum",
  "KB: two transaction dates": "pohyb č. 2: nečekaný text ve sloupci Datum",
  "KB: a posting date without an amount belongs to the transaction above":
    "pohyb č. 1: nečekaný text ve sloupci Datum",
  "KB: a symbol in the fourth row": "pohyb č. 1: nečekaná poloha symbolu na výpisu",
  "KB: two symbols in one row": "pohyb č. 2: nečekaná poloha symbolu na výpisu",
  "KB: symbol longer than 10 digits": "pohyb č. 2: symbol delší než 10 číslic",
  "KB: a transaction continued on the next page": "pohyb č. 2: pokračuje na další straně, to převodník neumí",
  "KB: an amount split over the posting row and the row below": "pohyb č. 2: nenašel jsem částku",
  "KB: a name merged with the VS": "pohyb č. 2: nečekaná poloha symbolu na výpisu",
};
for (const [name, message] of Object.entries(ERRORS)) {
  test(`${name} -> CHYBA with the Python text`, () => {
    assert.deepEqual(convertPages("x.pdf", CASES[name], new Map()), { name: "x.pdf", status: "error", message });
  });
}

test("KB: a missing table head (VS or Popis) or account number is a skip for a missing value", () => {
  for (const [name, what] of [["KB: no table head", "tabulka pohybů"], ["KB: no Popis in the table head on page 1",
    "tabulka pohybů"], ["KB: no account number", "k účtu"]]) {
    assert.throws(() => parseKb(CASES[name]), SkipError);
    assert.deepEqual(convertPages("x.pdf", CASES[name], new Map()), {
      name: "x.pdf", status: "skip", message: `nenašel jsem v PDF údaj: ${what}`, missingValue: true,
    });
  }
});

test("KB: a one-day period without a start year stays in the end date's year (also on 1 January)", () => {
  const day = parsed("KB: a one-day period without a start year").header;
  assert.deepEqual([day.dateFrom, day.dateTo], [d3(2031, 3, 5), d3(2031, 3, 5)]);
  const jan = parsed("KB: a one-day period on 1 January").header;
  assert.deepEqual([jan.dateFrom, jan.dateTo], [d3(2027, 1, 1), d3(2027, 1, 1)]);
});

test("KB: the first recap line counts; recap labels in a payment message are ignored", () => {
  const pick = (h) => [h.credit, h.debit, h.countCredit, h.countDebit];
  for (const name of ["KB: the first recap counts, a later one is ignored",
    "KB: recap labels in a payment message are ignored"]) {
    assert.deepEqual(pick(parsed(name).header), [1250000, 123456789, 1, 1]);
    assert.equal(convertPages("x.pdf", CASES[name], new Map()).status, "ok");
  }
});

test("KB: a card line of another brand or without a brand is a card payment (merchant as description)", () => {
  assert.deepEqual(parsed("KB: card lines of another brand or without a brand").txns.map((t) => t.desc),
    ["KNIHKUPECTVI TEST", "LEKARNA TEST"]);
});

test("KB: every counterparty line counts: the account on row 4 ends a two-line name", () => {
  const [t] = parsed("KB: the counter account on row 4").txns;
  assert.deepEqual([t.account, t.desc], ["5555555555/0100", "ZKUSEBNI NAKLADATELSTVI"]);
});

test("KB: only counterparty-column words are symbols", () => {
  const [t] = parsed("KB: a digits-only word in the description column ending at the symbol edge").txns;
  assert.deepEqual([t.vs, t.ks, t.ss], ["", "", ""]);
});

test("KB: a KS longer than 4 significant digits moves to an empty SS; zero padding does not count", () => {
  const { txns } = parsed("KB: constant symbols of 5, 6, 10 digits and zero-padded ones");
  assert.deepEqual(txns.map((t) => [t.vs, t.ks, t.ss]), [
    ["1", "", "12345"], ["2", "", "77"], ["", "", "1234567890"], ["3", "0000000308", ""], ["", "", "9"],
  ]);
});

test("KB: outside card payments a bankomat title is an ATM withdrawal, a výběr hotovosti title stays", () => {
  assert.deepEqual(parsed("KB: ATM and cash withdrawal titles outside card payments").txns.map((t) => t.desc),
    ["Výběr z bankomatu", "Výběr hotovosti na pobočce"]);
});

test("KB: a cash withdrawal by card (title of the real layout) is described as an ATM withdrawal", () => {
  const pages = kbStatement({ blocks: [{ ...T.cashTitle, desc: ["Platba/Výběr hotovosti platební kartou"] }] });
  assert.deepEqual(parseKb(pages).txns.map((t) => t.desc), ["Výběr z bankomatu"]);
});

// ---- detection: every bank whose mark is on page 1 is a candidate, in BANKS order -----------------------
test("detectBanks: the KB statement alone -> Komerční banka; with an earlier bank's BIC -> both, in order", () => {
  const alone = detectBanks(CASES[FULL][0]);
  assert.deepEqual(alone.map((b) => b.name), ["Komerční banka"]);
  assert.equal(alone[0].parse, parseKb);
  const both = detectBanks(CASES["KB: page 1 also names an earlier bank's BIC"][0]);
  assert.deepEqual(both.map((b) => b.name), ["Raiffeisenbank", "Komerční banka"]);
  assert.deepEqual(both.map((b) => b.parse), [parseRb, parseKb]);
  const uc = detectBanks(DETECT["UniCredit Bank statement with the full KB mark"][0]);
  assert.deepEqual(uc.map((b) => b.name), ["UniCredit Bank", "Komerční banka"]);
  assert.equal(uc[0].parse, parseUc);
  // the bare BIC (e.g. the counterparty's bank) does not make Komerční banka a candidate
  for (const name of ["UniCredit Bank statement with the bare KB BIC", "Raiffeisenbank statement with the bare KB BIC",
    "Fio statement with the bare KB BIC"]) {
    assert.ok(!detectBanks(DETECT[name][0]).some((b) => b.name === "Komerční banka"), name);
  }
  assert.deepEqual(detectBanks(DETECT["Raiffeisenbank statement with the full KB mark"][0]).map((b) => b.name),
    ["Raiffeisenbank", "Komerční banka"]);
});

test("detectBanks: a mark only on a later page is not a candidate", () => {
  const pages = CASES[FULL];
  const late = [{ ...pages[0], words: pages[0].words.filter((w) => w.text !== "KOMBCZPPXXX") }, ...pages.slice(1)];
  assert.throws(() => detectBanks(late[0]), SkipError);
  assert.equal(convertPages("x.pdf", late, new Map()).status, "skip");
});

test("convert: an earlier bank's reader skips, the KB reader reads; the bank is the one that read it", () => {
  const r = convertPages("x.pdf", CASES["KB: page 1 also names an earlier bank's BIC"], new Map());
  assert.equal(r.status, "ok");
  assert.equal(r.bank, "Komerční banka");
  assert.equal(r.notes[0], "Komerční banka");
});

test("convert: an earlier bank's statement naming Komerční banka is read by its own reader", () => {
  for (const [name, bank] of [["UniCredit Bank statement with the bare KB BIC", "UniCredit Bank"],
    ["UniCredit Bank statement with the full KB mark", "UniCredit Bank"],
    ["Raiffeisenbank statement with the bare KB BIC", "Raiffeisenbank"],
    ["Raiffeisenbank statement with the full KB mark", "Raiffeisenbank"],
    ["Fio statement with the bare KB BIC", "Fio banka"]]) {
    const r = convertPages("x.pdf", DETECT[name], new Map());
    assert.equal(r.status, "ok", name);
    assert.equal(r.bank, bank);
  }
});

test("convert: all candidates skip -> the first candidate's skip text", () => {
  // Raiffeisenbank comes first and misses its account line; Komerční banka would report "Obraty na účtu"
  assert.deepEqual(convertPages("x.pdf", CASES["KB: earlier bank's mark and no recap: the first skip is reported"],
    new Map()), { name: "x.pdf", status: "skip", message: "nenašel jsem v PDF údaj: Číslo účtu", missingValue: true });
});

test("convert: an error (not a skip) of the first candidate is reported, later candidates are not tried", () => {
  const pages = DETECT["UniCredit Bank statement with the full KB mark, transaction without amount"];
  assert.deepEqual(detectBanks(pages[0]).map((b) => b.name), ["UniCredit Bank", "Komerční banka"]);
  assert.deepEqual(convertPages("x.pdf", pages, new Map()),
    { name: "x.pdf", status: "error", message: "pohyb č. 2: nenašel jsem částku" });
  // after a skip of the first candidate, the error of the second one is reported too
  assert.deepEqual(convertPages("x.pdf", CASES["KB: page 1 also names an earlier bank's BIC"].map((p, i) => (i ? p
    : { ...p, words: p.words.map((w) => (w.text === "POPLATEK" ? { ...w, x0: 30, x1: 70 } : w)) })), new Map()),
  { name: "x.pdf", status: "error", message: "pohyb č. 2: nečekaný text ve sloupci Datum" });
});

test("convert: the duplicate key uses the bank that read the statement", async () => {
  const pages = CASES["KB: page 1 also names an earlier bank's BIC"];
  const results = await convertBatch([{ name: "a.pdf", bytes: null }, { name: "a (1).pdf", bytes: null }],
    () => pages);
  assert.deepEqual(results.map((r) => r.status), ["ok", "skip"]);
  assert.equal(results[1].message, "stejný výpis jako a.pdf (duplicitní soubor)");
});

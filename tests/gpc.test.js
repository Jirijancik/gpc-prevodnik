// GPC line writer (site/src/core/gpc.js). Synthetic data only: the statement, the accounts and the
// transactions below are invented. Expected lines are written field by field, with the width of each
// field stated, and are hand-computed from the Python logic (reference/vypisy_pdf_na_gpc.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acc16, counterAccount, ddmmyy, fit, cents, digits, money,
  gpcHeader, gpcItem, gpcFile, CURRENCY_CODES, KM_ORDER, kmAccount,
} from "../site/src/core/gpc.js";
import { encodeCp1250 } from "../site/src/core/cp1250.js";

const z = (n) => "0".repeat(n);
const len = (s) => Array.from(s).length;

// Joins the fields of an expected line and checks that it is 128 code points.
function lineOf(fields) {
  const s = fields.join("");
  assert.equal(len(s), 128, `expected line has ${len(s)} characters: ${s}`);
  return s;
}

// Invented statement. Own account "19-12345/2010" -> acc16 "000019" + "00000" + "12345".
const OWN = "000019" + z(5) + "12345";
const H = {
  account: "19-12345/2010",
  currency: "CZK",
  name: "Testovací firma s.r. v likvidaci",   // fit to 20: "Testovací firma s.r."
  opening: -150000,                            // -1 500.00, negative opening balance
  closing: -348406,                            // -150000 + 25050 - 223456
  credit: 25050,
  debit: 223456,
  number: 7,
  dateFrom: { y: 2026, m: 1, d: 1 },           // previous day 31.12.2025 -> "311225"
  dateTo: { y: 2026, m: 1, d: 31 },
};
const DEBIT = 223456;
const CREDIT = 25050;

const T1 = {  // domestic counter account with prefix, outgoing
  posted: { y: 2026, m: 1, d: 5 }, valuta: { y: 2026, m: 1, d: 6 },
  amount: -100000, currency: "CZK", fee: "",
  account: "123-456/0100", vs: "2601", ks: "0308", ss: "", code: "1001", desc: "Faktura 2601",
};
const T2 = {  // Czech IBAN counter account, incoming, no symbols
  posted: { y: 2026, m: 1, d: 10 }, valuta: { y: 2026, m: 1, d: 10 },
  amount: 25050, currency: "CZK", fee: "",
  account: "CZ2103000000001234567890", vs: "", ks: "", ss: "", code: "1002", desc: "Příjem od klienta",
};
const T3 = {  // foreign IBAN counter account, outgoing
  posted: { y: 2026, m: 1, d: 20 }, valuta: { y: 2026, m: 1, d: 21 },
  amount: -123456, currency: "CZK", fee: "",
  account: "DE00123456780000000001", vs: "", ks: "", ss: "1234567890", code: "1003", desc: "Zahr. platba",
};

// Expected header 074: "074" | own 16 | name 20 | prev day 6 | opening 14 | sign | closing 14 | sign |
// debit 14 | "0" | credit 14 | "0" | number 3 | date to 6 | 14 spaces
const H_LINE = lineOf([
  "074", OWN, "Testovací firma s.r.", "311225",
  z(8) + "150000", "-",
  z(8) + "348406", "-",
  z(8) + "223456", "0",
  z(9) + "25050", "0",
  "007", "310126", " ".repeat(14),
]);

// Expected movement 075: "075" | own 16 | counter 16 | code 13 | amount 12 | sign 1 | VS 10 | "00" |
// bank 4 | KS 4 | SS 10 | valuta 6 | desc 20 | "0" | currency 4 | posted 6
const T1_FIELDS = [
  "075", OWN, "000123" + z(7) + "456", z(9) + "1001", z(6) + "100000", "1",
  z(6) + "2601", "00", "0100", "0308", z(10), "060126", "Faktura 2601" + " ".repeat(8), "0", "0203", "050126",
];
const T1_LINE = lineOf(T1_FIELDS);

const T2_LINE = lineOf([
  "075", OWN, z(6) + "1234567890", z(9) + "1002", z(7) + "25050", "2",
  z(10), "00", "0300", z(4), z(10), "100126", "Příjem od klienta" + " ".repeat(3), "0", "0203", "100126",
]);

const T3_LINE = lineOf([
  "075", OWN, z(16), z(9) + "1003", z(6) + "123456", "1",
  z(10), "00", "0000", z(4), "1234567890", "210126", "Zahr. platba" + " ".repeat(8), "0", "0203", "200126",
]);

// Second header: positive balances, leap-year previous day (2024-03-01 -> 29.02.2024 = "290224").
const H2 = { ...H, name: "Jan", opening: 0, closing: 100, credit: 100, debit: 0, number: 12,
  dateFrom: { y: 2024, m: 3, d: 1 }, dateTo: { y: 2024, m: 3, d: 31 } };
const H2_LINE = lineOf([
  "074", OWN, "Jan" + " ".repeat(17), "290224",
  z(14), "+", z(11) + "100", "+",
  z(14), "0", z(11) + "100", "0",
  "012", "310324", " ".repeat(14),
]);

test("acc16 pads prefix to 6 and number to 10, splitting at the last dash", () => {
  assert.equal(acc16(""), z(16));
  assert.equal(acc16("19-12345"), OWN);
  assert.equal(acc16("12345"), z(11) + "12345");              // no prefix
  assert.equal(acc16("123-456"), "000123" + z(7) + "456");
  assert.equal(acc16("1-2-3"), "0001-2" + z(9) + "3");        // rpartition: prefix "1-2"
  assert.equal(len(acc16("123456-1234567890")), 16);
});

test("counterAccount: domestic with and without prefix, CZ IBAN, foreign IBAN, empty, out of range", () => {
  assert.deepEqual(counterAccount("123-456/0100"), ["000123" + z(7) + "456", "0100"]);
  assert.deepEqual(counterAccount("456/0100"), [z(13) + "456", "0100"]);
  assert.deepEqual(counterAccount("CZ2103000000001234567890"), ["0000001234567890", "0300"]);
  assert.deepEqual(counterAccount("DE00123456780000000001"), [z(16), "0000"]);
  assert.deepEqual(counterAccount(""), [z(16), "0000"]);
  assert.deepEqual(counterAccount("1234567-1/0100"), [z(16), "0000"]);     // prefix has 7 digits
  assert.deepEqual(counterAccount("123456789012/0100"), [z(16), "0000"]);  // number has 12 digits
  assert.deepEqual(counterAccount("CZ210300000000123456789"), [z(16), "0000"]); // 23 characters
});

test("ddmmyy formats day, month and the last two digits of the year", () => {
  assert.equal(ddmmyy({ y: 2026, m: 1, d: 5 }), "050126");
  assert.equal(ddmmyy({ y: 2009, m: 12, d: 31 }), "311209");
  assert.equal(ddmmyy({ y: 2000, m: 2, d: 29 }), "290200");
});

test("fit cuts or pads by code point", () => {
  assert.equal(fit("abc", 5), "abc  ");
  assert.equal(fit("abcdefg", 5), "abcde");
  assert.equal(fit("", 3), "   ");
  assert.equal(fit("Příliš žluťoučký kůň", 20), "Příliš žluťoučký kůň");
  assert.equal(fit("\u{1F600}bcd", 3), "\u{1F600}bc");
  assert.equal(len(fit("\u{1F600}bcd", 3)), 3);
});

test("cents gives unsigned haléře digits and rejects non-integers", () => {
  assert.equal(cents(-1500000), "1500000");
  assert.equal(cents(0), "0");
  assert.equal(cents(-0), "0");
  assert.equal(cents(-150000), "150000");
  assert.throws(() => cents(1.5), Error);
  assert.throws(() => cents(NaN), Error);
});

test("digits right-aligns with zeros and keeps the last n characters", () => {
  assert.equal(digits("12", 5), "00012");
  assert.equal(digits("123456", 4), "3456");
  assert.equal(digits("", 3), "000");
  assert.equal(digits("-5", 4), "-005");                       // zero goes after the sign, as Python zfill
  assert.equal(digits("12345678901", 10), "2345678901");
  assert.equal(digits("\u{1F600}", 3), "00\u{1F600}");        // one code point, two zeros
});

test("money: integer haléře to Czech text with spaces and two decimals", () => {
  assert.equal(money(0), "0.00");
  assert.equal(money(5), "0.05");
  assert.equal(money(-5), "-0.05");
  assert.equal(money(99), "0.99");
  assert.equal(money(100), "1.00");
  assert.equal(money(-150000), "-1 500.00");
  assert.equal(money(1234567), "12 345.67");
  assert.equal(money(-1500000), "-15 000.00");
  assert.equal(money(123456789), "1 234 567.89");
  assert.equal(money(100000000000), "1 000 000 000.00");
  assert.equal(money(-0), "-0.00");                            // Python prints Decimal("-0.00") as -0.00
  assert.throws(() => money(1.5), Error);
});

test("gpcHeader with negative opening balance (hand-computed 128 characters)", () => {
  assert.equal(gpcHeader(H, DEBIT, CREDIT), H_LINE);
  assert.equal(len(gpcHeader(H, DEBIT, CREDIT)), 128);
});

test("gpcHeader with positive balances and a leap-year previous day", () => {
  assert.equal(gpcHeader(H2, 0, 100), H2_LINE);
});

test("gpcHeader throws when the own account makes the line longer than 128", () => {
  assert.throws(() => gpcHeader({ ...H, account: "1234567-1/2010" }, DEBIT, CREDIT), Error);
});

test("gpcItem: domestic counter account with prefix, outgoing (hand-computed)", () => {
  assert.equal(gpcItem(H, T1), T1_LINE);
});

test("gpcItem: Czech IBAN counter account, incoming, empty symbols", () => {
  assert.equal(gpcItem(H, T2), T2_LINE);
});

test("gpcItem: foreign IBAN counter account gives zeros, outgoing", () => {
  assert.equal(gpcItem(H, T3), T3_LINE);
});

test("gpcItem: zero amount has sign '2' and a zero amount field", () => {
  const expected = lineOf([...T1_FIELDS.slice(0, 4), z(12), "2", ...T1_FIELDS.slice(6)]);
  assert.equal(gpcItem(H, { ...T1, amount: 0 }), expected);
});

test("gpcItem: unknown currency and prototype keys give '0000'", () => {
  const expectedXyz = lineOf([...T1_FIELDS.slice(0, 14), "0000", "050126"]);
  assert.equal(gpcItem(H, { ...T1, currency: "XYZ" }), expectedXyz);
  assert.equal(gpcItem(H, { ...T1, currency: "constructor" }), expectedXyz);
  assert.equal(CURRENCY_CODES.EUR, "0978");
  assert.equal(gpcItem(H, { ...T1, currency: "EUR" }).slice(118, 122), "0978");
});

test("gpcItem: an astral character in the description counts as one character", () => {
  const t = { ...T1, desc: "Dar \u{1F600} pro" };             // 9 code points + 11 spaces = 20
  const line = gpcItem(H, t);
  assert.equal(len(line), 128);
  assert.equal(line.slice(0, 97), T1_LINE.slice(0, 97));
  const bytes = encodeCp1250(line);
  assert.equal(bytes.length, 128);                             // one byte per character
  assert.equal(bytes[101], 0x3f);                              // the emoji
  assert.equal(bytes[102], 0x20);                              // the space after it
});

test("gpcItem throws when the amount needs more than 12 digits", () => {
  assert.throws(() => gpcItem(H, { ...T1, amount: 1e12 }), Error);
});

test("gpcFile: header and three movements, CRLF after every line, cp1250 bytes", () => {
  const bytes = gpcFile(H, [T1, T2, T3], DEBIT, CREDIT);
  const expectedText = [H_LINE, T1_LINE, T2_LINE, T3_LINE].join("\r\n") + "\r\n";
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.length, 4 * 128 + 4 * 2);                 // 4 lines, 4 CRLF pairs (last one trailing)
  assert.deepEqual(Array.from(bytes.slice(-2)), [0x0d, 0x0a]);
  assert.equal(new TextDecoder("windows-1250").decode(bytes), expectedText);
  assert.equal(bytes[0], 0x30);                                // no BOM, the file starts with "0"
});

test("gpcFile with no movements is the header line and a trailing CRLF", () => {
  const bytes = gpcFile(H2, [], 0, 100);
  assert.equal(bytes.length, 128 + 2);
  assert.equal(new TextDecoder("windows-1250").decode(bytes), H2_LINE + "\r\n");
});

// ---- Komerční banka "KM" dialect (h.km): accounts in KB's internal format, IBAN start in the header,
// data kind instead of the currency code. Expected values written field by field, checked against the Python.
// Internal format: digits N1..N16 of the 16-digit field in the order N16 N14 N15 N12 N7..N11 N13 N1..N6.
const OWN_KM = "5341000002000019";        // OWN "0000190000012345" permuted
const T1_COUNTER_KM = "6450000000000123"; // "0001230000000456" permuted

test("kmAccount: the order and the check values of KB's format description", () => {
  assert.deepEqual([...KM_ORDER], [16, 14, 15, 12, 7, 8, 9, 10, 11, 13, 1, 2, 3, 4, 5, 6]);
  assert.equal(kmAccount("5000052267180257"), "7258226710500005");
  assert.equal(kmAccount("0000001107340237"), "7234110730000000");
});

test("kmAccount: all zeros stay zeros; an account without prefix; prefix and number", () => {
  assert.equal(kmAccount(z(16)), z(16));
  assert.equal(kmAccount(acc16("1234567890")), "0896123457000000");
  assert.equal(kmAccount(OWN), OWN_KM);
  assert.equal(kmAccount(acc16("123-456")), T1_COUNTER_KM);
});

const HKM = { ...H, km: true, iban: "CZ650800" };
const HKM_FIELDS = [
  "074", OWN_KM, "Testovací firma s.r.", "311225",
  z(8) + "150000", "-",
  z(8) + "348406", "-",
  z(8) + "223456", "0",
  z(9) + "25050", "0",
  "007", "310126",
];

test("gpcHeader KM: permuted own account; IBAN start + \"MB\" + 4 spaces at the end", () => {
  assert.equal(gpcHeader(HKM, DEBIT, CREDIT), lineOf([...HKM_FIELDS, "CZ650800MB    "]));
});

test("gpcHeader KM without an IBAN: 14 spaces at the end", () => {
  const { iban, ...noIban } = HKM;
  assert.equal(iban, "CZ650800");
  assert.equal(gpcHeader(noIban, DEBIT, CREDIT), lineOf([...HKM_FIELDS, " ".repeat(14)]));
  assert.equal(gpcHeader({ ...HKM, iban: "" }, DEBIT, CREDIT), lineOf([...HKM_FIELDS, " ".repeat(14)]));
});

test("gpcHeader without km is byte for byte the plain header, whatever iban says", () => {
  assert.equal(gpcHeader(H, DEBIT, CREDIT), H_LINE);
  assert.equal(gpcHeader({ ...H, km: false, iban: "CZ650800" }, DEBIT, CREDIT), H_LINE);
  assert.equal(gpcHeader({ ...H, iban: "CZ650800" }, DEBIT, CREDIT), H_LINE);
  assert.equal(gpcItem({ ...H, iban: "CZ650800" }, T1), T1_LINE);
});

test("gpcItem KM in CZK: own and counter account permuted, data kind 1001", () => {
  assert.equal(gpcItem(HKM, T1), lineOf([...T1_FIELDS.slice(0, 1), OWN_KM, T1_COUNTER_KM, ...T1_FIELDS.slice(3, 14),
    "1001", "050126"]));
});

test("gpcItem KM in another currency: data kind 2001; a zero counter account stays zero", () => {
  assert.equal(gpcItem(HKM, { ...T1, currency: "EUR" }), lineOf([...T1_FIELDS.slice(0, 1), OWN_KM, T1_COUNTER_KM,
    ...T1_FIELDS.slice(3, 14), "2001", "050126"]));
  // foreign IBAN: counter account and bank code are zeros, also in KM; an unknown currency is "another currency"
  assert.equal(gpcItem(HKM, { ...T1, currency: "XYZ", account: "DE00123456780000000001" }), lineOf([
    "075", OWN_KM, z(16), ...T1_FIELDS.slice(3, 8), "0000", ...T1_FIELDS.slice(9, 14), "2001", "050126"]));
});

test("gpcHeader KM: an own field longer than 16 digits is refused, not cut by the permutation", () => {
  // acc16("1234567-1") = "1234567" + "000000001" (17 digits); without km the line is too long and throws
  assert.throws(() => gpcHeader({ ...H, account: "1234567-1/2010" }, DEBIT, CREDIT), Error);
  assert.throws(() => gpcHeader({ ...HKM, account: "1234567-1/2010" }, DEBIT, CREDIT),
    { message: "číslo účtu má víc než 16 číslic, do souboru GPC se nevejde" });
});

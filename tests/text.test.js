// Unit tests for site/src/core/text.js and errors.js (WP3, docs/ARCHITECTURE.md §5). Synthetic values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SkipError } from "../site/src/core/errors.js";
import {
  DATE_RE, DOMESTIC_RE, NUM, IBAN_LENGTHS,
  toHal, toDate, prevDay, fmtDate, linesOf, pageWords, colText, tableWords,
  findValue, accountComplete, cmpStr, PY_WS, pyStrip, pySplit, pyRe,
} from "../site/src/core/text.js";

// Word with top (pdfplumber-like), and PWord-like objects with y.
const W = (text, x0, top) => ({ text, x0, x1: x0 + 10, top });
const P = (text, x0, y) => ({ text, x0, x1: x0 + 10, y });

test("SkipError is an Error and keeps its message", () => {
  const e = new SkipError("x");
  assert.ok(e instanceof Error);
  assert.ok(e instanceof SkipError);
  assert.equal(e.message, "x");
});

// ---------------------------------------------------------------- toHal

test("toHal: amounts with signs, spaces and decimal comma or point", () => {
  assert.equal(toHal("0.00"), 0);
  assert.equal(toHal("-0,05"), -5);
  assert.equal(toHal("1 234 567.89"), 123456789);
  assert.equal(toHal("-15 000.00"), -1500000);
  assert.equal(toHal("12 345,67"), 1234567);
  assert.equal(toHal("+12,00"), 1200);
  assert.equal(toHal("-0.01"), -1);
  assert.equal(toHal("100,00"), 10000);
});

test("toHal: NBSP is removed like a space", () => {
  assert.equal(toHal("1 234 567,89"), 123456789);
  assert.equal(toHal("-15 000,00"), -1500000);
});

test("toHal: exact integer haléře (1.15 is a float trap), -0.00 is plain 0", () => {
  assert.equal(toHal("1,15"), 115);
  assert.equal(toHal("4.35"), 435);
  assert.equal(toHal("0,29"), 29);
  const z = toHal("-0.00");
  assert.equal(z, 0);
  assert.ok(Object.is(z, 0));
  assert.ok(Number.isInteger(toHal("12 345,67")));
});

test("toHal: anything that is not an amount with two decimals throws", () => {
  for (const bad of ["", "abc", "12.5", "12", "1,234,56", "1.234.56"]) {
    assert.throws(() => toHal(bad), Error, `"${bad}"`);
  }
});

// ---------------------------------------------------------------- toDate

test("toDate: statement date formats to Date3", () => {
  assert.deepEqual(toDate("1. 2. 2025"), { y: 2025, m: 2, d: 1 });
  assert.deepEqual(toDate("01.02.2025"), { y: 2025, m: 2, d: 1 });
  assert.deepEqual(toDate("  27.11.2026 "), { y: 2026, m: 11, d: 27 });
  assert.deepEqual(toDate("29. 2. 2024"), { y: 2024, m: 2, d: 29 });
  assert.deepEqual(toDate("29. 2. 2000"), { y: 2000, m: 2, d: 29 });
});

test("toDate: rejects impossible dates and non-dates", () => {
  const bad = [
    "31. 2. 2025", "29. 2. 2025", "29. 2. 1900", "31. 4. 2025", "0. 1. 2025",
    "1. 0. 2025", "1. 13. 2025", "1. 1. 0000", "2025-02-01", "1. 2. 25", "1. 2. 2025 x", "",
  ];
  for (const s of bad) {
    assert.throws(() => toDate(s), Error, `"${s}"`);
  }
});

// ---------------------------------------------------------------- prevDay, fmtDate

test("prevDay: month, year and leap-year boundaries", () => {
  const cases = [
    [[2025, 3, 1], [2025, 2, 28]],
    [[2024, 3, 1], [2024, 2, 29]],
    [[2000, 3, 1], [2000, 2, 29]],   // divisible by 400: leap
    [[1900, 3, 1], [1900, 2, 28]],   // divisible by 100, not 400: not leap
    [[2025, 1, 1], [2024, 12, 31]],
    [[2025, 2, 1], [2025, 1, 31]],
    [[2025, 5, 1], [2025, 4, 30]],
    [[2025, 8, 1], [2025, 7, 31]],
    [[2025, 10, 1], [2025, 9, 30]],
    [[2025, 12, 31], [2025, 12, 30]],
    [[2026, 1, 1], [2025, 12, 31]],
    [[2024, 1, 1], [2023, 12, 31]],
    [[2, 1, 1], [1, 12, 31]],
  ];
  for (const [[y, m, d], [ey, em, ed]] of cases) {
    assert.deepEqual(prevDay({ y, m, d }), { y: ey, m: em, d: ed }, `${y}-${m}-${d}`);
  }
});

test("prevDay: year 1 has no previous day", () => {
  assert.throws(() => prevDay({ y: 1, m: 1, d: 1 }), Error);
});

test("fmtDate: zero-padded dd.mm.yyyy", () => {
  assert.equal(fmtDate({ y: 2025, m: 2, d: 1 }), "01.02.2025");
  assert.equal(fmtDate({ y: 2026, m: 11, d: 27 }), "27.11.2026");
  assert.equal(fmtDate(toDate("1. 2. 2025")), "01.02.2025");
});

// ---------------------------------------------------------------- linesOf

test("linesOf: tolerance 2.0 is inclusive, measured from the first word of the line", () => {
  const lines = linesOf([P("a", 1, 10), P("b", 2, 12)]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "a b");
  assert.equal(lines[0].y, 10);
});

test("linesOf: no chaining, 12.1 is 2.1 below the first word (10) even though 0.2 below 11.9", () => {
  const lines = linesOf([P("a", 1, 10), P("b", 2, 11.9), P("c", 3, 12.1)]);
  assert.deepEqual(lines.map((l) => [l.text, l.y]), [["a b", 10], ["c", 12.1]]);
});

test("linesOf: explicit tol argument", () => {
  const lines = linesOf([P("a", 1, 10), P("b", 2, 10.6)], 0.5);
  assert.deepEqual(lines.map((l) => l.text), ["a", "b"]);
});

test("linesOf: lines in ascending y, words in each line in ascending x0", () => {
  const lines = linesOf([P("low", 1, 50), P("high-right", 9, 10), P("high-left", 1, 10)]);
  assert.deepEqual(lines.map((l) => l.text), ["high-left high-right", "low"]);
});

test("linesOf: equal x0 keeps the (y, x0) order, equal y and x0 keeps input order", () => {
  // Sorted by (y, x0): y1 (10.2), z (10.5), x (10.8). Then the line sort by x0 is stable: z, y1, x.
  const lines = linesOf([P("y1", 5, 10.2), P("z", 1, 10.5), P("x", 5, 10.8)]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "z y1 x");
  assert.equal(linesOf([P("first", 5, 10), P("second", 5, 10)])[0].text, "first second");
});

test("linesOf: line object shape, words are the same objects, input array not reordered", () => {
  const a = P("a", 1, 10);
  const b = P("b", 2, 11);
  const input = [b, a];
  const lines = linesOf(input);
  assert.deepEqual(lines, [{ y: 10, words: [a, b], text: "a b" }]);
  assert.equal(lines[0].words[0], a);
  assert.deepEqual(input, [b, a]);
});

test("linesOf: empty input", () => {
  assert.deepEqual(linesOf([]), []);
});

// ---------------------------------------------------------------- pageWords, colText

test("pageWords: y = offset + top, copies, keeps words beyond 0.95 * width (D1)", () => {
  const page = { width: 600, height: 800, words: [W("a", 10, 5), W("far", 570, 7)] };
  const out = pageWords(page, 10000);
  assert.deepEqual(out.map((w) => [w.text, w.y]), [["a", 10005], ["far", 10007]]);
  assert.equal("y" in page.words[0], false);
  assert.equal(pageWords(page)[0].y, 5);
});

test("colText: words of one column in order, joined with spaces", () => {
  const row = { text: "", words: [{ text: "a", col: 0 }, { text: "b", col: 1 }, { text: "c", col: 0 }] };
  assert.equal(colText(row, 0), "a c");
  assert.equal(colText(row, 1), "b");
  assert.equal(colText(row, 2), "");
});

// ---------------------------------------------------------------- tableWords

test("tableWords: offsets, strict bounds, column = count of bounds <= x0, null bottom = page height", () => {
  // Page 0: no footer, so bottom = height (800). Page 1: footer at 300, so bottom = 10300.
  // Page 2: no HEAD line, layout null, page skipped.
  const layoutFn = (lines) => {
    const head = lines.find((l) => l.text === "HEAD");
    if (!head) return null;
    const foot = lines.find((l) => l.text === "FOOT");
    return [head.y, foot ? foot.y : null, [50, 200]];
  };
  const pages = [
    { width: 600, height: 800, words: [
      W("HEAD", 10, 40),        // y = top: excluded (strict)
      W("c0", 10, 60),
      W("c3", 49.9, 61),        // just left of the bound 50: col 0
      W("c1", 50, 60),          // on the bound: col 1
      W("c2", 200, 60),         // col 2
      W("lastrow", 10, 798),    // 798 < 799: kept
      W("end", 10, 799),        // y = bottom - 1: excluded (strict)
    ] },
    { width: 600, height: 800, words: [
      W("HEAD", 10, 100),       // y = 10100 = top: excluded
      W("q", 60, 150),          // y = 10150: kept, col 1
      W("FOOT", 10, 300),       // y = 10300 = bottom: excluded
      W("late", 10, 320),       // below the footer: excluded
    ] },
    { width: 600, height: 800, words: [W("other", 10, 50)] },
  ];
  const out = tableWords(pages, layoutFn);
  const flat = out.flatMap((l) => l.words).map(({ text, col, y }) => ({ text, col, y }));
  assert.deepEqual(flat, [
    { text: "c0", col: 0, y: 60 },
    { text: "c3", col: 0, y: 61 },
    { text: "c1", col: 1, y: 60 },
    { text: "c2", col: 2, y: 60 },
    { text: "lastrow", col: 0, y: 798 },
    { text: "q", col: 1, y: 10150 },
  ]);
  assert.equal(pages[0].words[1].col, undefined, "input words are not changed");
});

// ---------------------------------------------------------------- findValue

test("findValue: returns the match, throws SkipError with the Czech message", () => {
  const m = findValue(/Počáteční zůstatek:\s*(\S+)/, "Počáteční zůstatek: 12,00", "x");
  assert.equal(m[1], "12,00");
  assert.throws(
    () => findValue(/Číslo účtu:\s*(\S+)/, "nic", "Číslo účtu"),
    (e) => e instanceof SkipError && e.message === "nenašel jsem v PDF údaj: Číslo účtu",
  );
});

test("findValue: search, not anchored; g and y flags do not carry state", () => {
  assert.equal(findValue(/b/, "ab", "x").index, 1);
  const re = /a/g;
  assert.equal(findValue(re, "bab", "x").index, 1);
  assert.equal(findValue(re, "bab", "x").index, 1);
});

// ---------------------------------------------------------------- accountComplete

test("accountComplete: domestic numbers", () => {
  assert.equal(accountComplete("123-4567890/0100"), true);
  assert.equal(accountComplete("4567890/0100"), true);
  assert.equal(accountComplete("1234567890123/0100"), false);
});

test("accountComplete: IBAN length must reach the country length", () => {
  const cz = "CZ12" + "0".repeat(20);          // 24 characters
  assert.equal(accountComplete(cz), true);
  assert.equal(accountComplete(cz.slice(0, -1)), false);
  assert.equal(accountComplete("DE89" + "0".repeat(18)), true);   // 22
  assert.equal(accountComplete("DE89" + "0".repeat(17)), false);
  assert.equal(accountComplete("cz12" + "0".repeat(20)), false);  // lowercase prefix
  assert.equal(accountComplete(""), false);
  assert.equal(accountComplete("1234"), false);
});

test("accountComplete: unknown country code gets length 0, as Python .get(key, 0)", () => {
  assert.equal(accountComplete("XX12"), true);
});

// ---------------------------------------------------------------- cmpStr

test("cmpStr: -1, 0, 1 in code-point order", () => {
  assert.equal(cmpStr("a", "b"), -1);
  assert.equal(cmpStr("b", "a"), 1);
  assert.equal(cmpStr("a", "a"), 0);
  assert.equal(cmpStr("", ""), 0);
  assert.equal(cmpStr("", "a"), -1);
  assert.equal(cmpStr("ab", "a"), 1);
  assert.equal(cmpStr("a", "ab"), -1);
  assert.equal(cmpStr("Z", "a"), -1);
  assert.equal(cmpStr("č", "d"), 1);
});

test("cmpStr: astral characters compare by code point, not UTF-16 unit", () => {
  assert.ok("\u{1F600}" < "�");            // plain JS < gets this one wrong
  assert.equal(cmpStr("�", "\u{1F600}"), -1);
  assert.equal(cmpStr("\u{1F600}", "�"), 1);
});

// ---------------------------------------------------------------- constants

test("DATE_RE and DOMESTIC_RE: ASCII digits only", () => {
  assert.ok(DATE_RE.test("1. 2. 2025"));
  assert.ok(DATE_RE.test("01.02.2025"));
  assert.ok(DATE_RE.test("1. 2.2025"));
  assert.ok(!DATE_RE.test("1. 2. 25"));
  assert.ok(!DATE_RE.test("١. 2. 2025"));    // Arabic-Indic digit one
  assert.ok(DOMESTIC_RE.test("123-4567890/0100"));
  assert.ok(DOMESTIC_RE.test("4567890/0100"));
  assert.ok(!DOMESTIC_RE.test("123-4567890/01000"));
});

test("NUM: amounts with spaces or NBSP as thousands separator, ASCII digits only", () => {
  const whole = new RegExp("^" + NUM + "$");
  assert.ok(whole.test("-15 000,00"));
  assert.ok(whole.test("12 345,67"));
  assert.ok(whole.test("1234.56"));
  assert.ok(!whole.test("12,5"));
  assert.ok(!whole.test("١٢,00"));
  assert.equal(new RegExp(NUM).exec("zůstatek: -15 000,00 CZK")[1], "-15 000,00");
});

test("IBAN_LENGTHS: table from the Python reference", () => {
  assert.equal(IBAN_LENGTHS.CZ, 24);
  assert.equal(IBAN_LENGTHS.DE, 22);
  assert.equal(IBAN_LENGTHS.GR, 27);
  assert.equal(Object.keys(IBAN_LENGTHS).length, 28);
});

// ---------------------------------------------------------------- Python whitespace, . and $

// [c for c in range(0x110000) if chr(c).isspace()] on CPython (same set as re's \s, str.split(), str.strip()).
const PY_SPACE_CODE_POINTS = [
  0x9, 0xa, 0xb, 0xc, 0xd, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
];

test("PY_WS is exactly Python's whitespace over all code points", () => {
  const re = new RegExp(`^[${PY_WS}]$`, "u");
  const got = [];
  for (let c = 0; c <= 0x10ffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    if (re.test(String.fromCodePoint(c))) got.push(c);
  }
  assert.deepEqual(got, PY_SPACE_CODE_POINTS);
});

test("pyRe \\s and \\S: U+FEFF is not whitespace, U+001C-U+001F and U+0085 are (unlike JS \\s)", () => {
  const s = pyRe(String.raw`^\s$`, "u");
  for (const c of [0x1c, 0x1d, 0x1e, 0x1f, 0x85]) assert.ok(s.test(String.fromCodePoint(c)), c.toString(16));
  assert.equal(s.test("﻿"), false);
  assert.equal(pyRe(String.raw`^\S+$`).test("x﻿y"), true);
  assert.equal(pyRe(String.raw`^\S+$`).test("x\u0085y"), false);
  assert.equal(pyRe(String.raw`^[\s,]+$`).test("\u001f,\u0085"), true);
  assert.deepEqual("a\u0085 \u001cb﻿c".replace(pyRe(String.raw`\s+`, "g"), "_"), "a_b﻿c");
});

test("pyRe . and $: . stops only at \\n; $ also matches before a final \\n; \\Z only at the end", () => {
  assert.ok(pyRe("^a.b$").test("a\rb"));
  assert.ok(pyRe("^a.b$").test("a b"));
  assert.ok(pyRe("^a.b$").test("a b"));
  assert.equal(pyRe("^a.b$").test("a\nb"), false);
  assert.equal(pyRe("Název: (.+)").exec("Název: Firma\rX\ny")[1], "Firma\rX");
  assert.ok(pyRe("x$").test("x\n"));
  assert.equal(pyRe("x$").test("x\n\n"), false);
  assert.equal(pyRe(String.raw`^(?:x)\Z`).test("x\n"), false);
  assert.ok(pyRe(String.raw`^(?:x)\Z`).test("x"));
  assert.equal(pyRe("[$.]+").exec("a.$b")[0], ".$"); // literal inside a class
  assert.equal(pyRe(String.raw`\.\$`).exec("a.$b")[0], ".$"); // escaped
  assert.throws(() => pyRe(String.raw`\bVS`), /not supported/);
  assert.throws(() => pyRe(String.raw`\w+`), /not supported/);
});

test("pyStrip is Python str.strip()", () => {
  assert.equal(pyStrip("﻿a﻿"), "﻿a﻿");
  assert.equal(pyStrip("\u001c\u001d\u001e\u001f\u0085a\u0085"), "a");
  assert.equal(pyStrip(" \t\n a b 　"), "a b");
  assert.equal(pyStrip("  "), "");
  assert.equal(pyStrip(""), "");
});

test("pySplit is Python str.split(None, maxsplit)", () => {
  assert.deepEqual(pySplit("a\u0085b﻿c"), ["a", "b﻿c"]);
  assert.deepEqual(pySplit("  a  b c  ", 1), ["a", "b c  "]);
  assert.deepEqual(pySplit("a  ", 1), ["a"]);
  assert.deepEqual(pySplit(" a\u001fb "), ["a", "b"]);
  assert.deepEqual(pySplit(""), []);
  assert.deepEqual(pySplit("   "), []);
  assert.deepEqual(pySplit("a b c", 0), ["a b c"]);
});

test("toDate and DATE_RE use Python whitespace and $", () => {
  assert.deepEqual(toDate("\u001c1. 2. 2025\u0085"), { y: 2025, m: 2, d: 1 });
  assert.deepEqual(toDate("1.\u00852.\u001f2025"), { y: 2025, m: 2, d: 1 });
  assert.throws(() => toDate("﻿1. 2. 2025"), /neplatné datum/);
  assert.ok(DATE_RE.test("01.02.2025\n"));
  assert.equal(DATE_RE.test("01.02.2025\n\n"), false);
  assert.ok(DOMESTIC_RE.test("123-4567890/0100\n"));
});

test("toHal ignores Python whitespace around the number, like Decimal()", () => {
  assert.equal(toHal(" 5,00\n"), 500);
  assert.equal(toHal("\u0085-12,50\u001c"), -1250);
  assert.throws(() => toHal("﻿5,00"), /neplatná částka/);
  assert.throws(() => toHal("5,\n00"), /neplatná částka/);
});

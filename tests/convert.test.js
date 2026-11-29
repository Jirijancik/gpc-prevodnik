// Readers + pipeline (bank-rb.js, bank-fio.js, banks.js, convert.js) on synthetic PageWords built here.
// Every name, account, amount and text below is invented. The layouts only mimic what the readers look for
// (header labels, table head, "Kód transakce" / "Uživatelský symbol" line, footer).
import { test } from "node:test";
import assert from "node:assert/strict";
import { SkipError } from "../site/src/core/errors.js";
import { parseRb } from "../site/src/core/bank-rb.js";
import { parseFio } from "../site/src/core/bank-fio.js";
import { BANKS, detectBanks } from "../site/src/core/banks.js";
import { convertBatch, convertPages, isPdfName, outNameFor, sortKey, summary } from "../site/src/core/convert.js";

const W = 600;
const H = 800;

// rows: [[top, [[x0, "text"], ...]], ...] -> PageWords (x1 is a rough width, the readers use x0 only)
function page(rows) {
  const words = [];
  for (const [top, items] of rows) {
    for (const [x0, text] of items) words.push({ text, x0, x1: x0 + 5 * text.length, top });
  }
  return { width: W, height: H, words };
}
// "a b c" starting at x, one word per token, 6 pt per character
function at(x, text) {
  const out = [];
  for (const t of text.split(" ")) {
    out.push([x, t]);
    x += 6 * t.length + 3;
  }
  return out;
}

// ---- invented Raiffeisenbank statement -------------------------------------------------------------
function rbPages({ credit = "500.00", closing = "1300.00" } = {}) {
  return [page([
    [20, at(20, "Raiffeisenbank a.s.")],
    [40, at(20, "Číslo účtu: 1234567890/5500 CZK")],
    [55, at(20, "Název účtu: Testovací firma s.r.o.")],
    [70, at(20, "Pořadové č. výpisu: 7 za období: 1. 3. 2025 - 31. 3. 2025")],
    [85, at(20, "Počáteční zůstatek: 1 000.00")],
    [100, at(20, "Příjmy celkem: " + credit)],
    [115, at(20, "Výdaje celkem: 200.00")],
    [130, at(20, "Konečný zůstatek: " + closing)],
    // table head; bounds = x0 - 3 of Kategorie, Typ, VS, Poplatek
    [200, [[20, "Datum"], [100, "Kategorie"], [250, "Typ"], [400, "VS"], [470, "Poplatek"]]],
    [212, at(20, "Kód transakce")],
    // incoming payment: VS in the column, counter account on the valuta line, name under it
    [230, [[20, "05.03.2025"], ...at(100, "Příchozí platba"), ...at(250, "Platba"), [400, "1111"],
      [500, "500.00"], [550, "CZK"]]],
    [241, [[20, "06.03.2025"], [100, "123-4567890/0100"], ...at(250, "Za zboží")]],
    [252, [[20, "1000000001"], ...at(100, "Jan Testovací")]],
    // outgoing payment: VS only in the message
    [270, [[20, "10.03.2025"], [100, "Platba"], ...at(250, "Odchozí platba"), [500, "-200.00"], [550, "CZK"]]],
    [281, [[20, "10.03.2025"], [100, "Dodavatel"], ...at(250, "VS: 5555")]],
    [292, [[20, "1000000002"]]],
    [780, at(20, "Strana 1")],
  ])];
}

// ---- invented Fio statement --------------------------------------------------------------------------
function fioPages({ income = "5,00" } = {}) {
  return [page([
    [20, at(20, "BIC: FIOBCZPP")],
    [40, at(20, "Číslo účtu: 2000000001/2010")],
    [55, at(20, "Číslo výpisu: 4/2025")],
    [70, at(20, "Výpis za období 1.4.2025 - 30.4.2025")],
    [85, at(20, "Měna účtu Kč")],
    [100, at(20, "Majitel účtu: Testovací spolek, z.s., Ulice 1, Praha")],
    [115, at(20, "Starý zůstatek 100,00")],
    [130, at(20, "Suma příjmů " + income)],
    [145, at(20, "Suma výdajů -30,00")],
    [160, at(20, "Nový zůstatek 75,00")],
    // table head; bounds = Operace - 3, Číslo - 3, Částka - 70
    [200, [[20, "Datum"], [50, "účtování"], [100, "Operace"], [300, "Číslo"], [335, "účtu"], [540, "Částka"]]],
    [212, at(20, "Uživatelský symbol")],
    // credit under 10 Kč, right-aligned beyond 0.95 * page width (decision D1: must still be read)
    [230, [[20, "02.04.2025"], ...at(100, "Bezhotovostní příjem"), [300, "300000003/0100"], [575, "5,00"]]],
    [241, [[20, "02.04.2025"], ...at(300, "Odesílatel Test")]],
    [252, [[20, "20000000001"], ...at(100, "VS: 4444")]],
    // card payment: description from "Nákup: …" up to the first comma
    [270, [[20, "05.04.2025"], ...at(100, "Platba kartou"), [540, "-30,00"]]],
    [281, [[20, "05.04.2025"], ...at(100, "Nákup: OBCHOD TEST, Praha")]],
    [292, [[20, "20000000002"]]],
    [770, at(20, "Fio banka, a.s.")],
  ])];
}

const d3 = (y, m, d) => ({ y, m, d });

test("parseRb reads the invented Raiffeisenbank statement", () => {
  const { header, txns } = parseRb(rbPages());
  assert.deepEqual(header, {
    account: "1234567890/5500", currency: "CZK", name: "Testovací firma s.r.o.",
    opening: 100000, closing: 130000, credit: 50000, debit: 20000,
    number: 7, dateFrom: d3(2025, 3, 1), dateTo: d3(2025, 3, 31),
  });
  assert.deepEqual(txns, [
    { posted: d3(2025, 3, 5), valuta: d3(2025, 3, 6), amount: 50000, currency: "CZK", fee: "",
      account: "123-4567890/0100", vs: "1111", ks: "", ss: "", code: "1000000001", desc: "Jan Testovací" },
    { posted: d3(2025, 3, 10), valuta: d3(2025, 3, 10), amount: -20000, currency: "CZK", fee: "",
      account: "", vs: "5555", ks: "", ss: "", code: "1000000002", desc: "Dodavatel" },
  ]);
});

test("parseFio reads the invented Fio statement, including a credit beyond 0.95 × width (D1)", () => {
  const { header, txns } = parseFio(fioPages());
  assert.deepEqual(header, {
    account: "2000000001/2010", currency: "CZK", name: "Testovací spolek, z.s.",
    opening: 10000, closing: 7500, credit: 500, debit: 3000,
    number: 4, dateFrom: d3(2025, 4, 1), dateTo: d3(2025, 4, 30),
  });
  assert.deepEqual(txns, [
    { posted: d3(2025, 4, 2), valuta: d3(2025, 4, 2), amount: 500, currency: "CZK", fee: "",
      account: "300000003/0100", vs: "4444", ks: "", ss: "", code: "20000000001", desc: "Odesílatel Test" },
    { posted: d3(2025, 4, 5), valuta: d3(2025, 4, 5), amount: -3000, currency: "CZK", fee: "",
      account: "", vs: "", ks: "", ss: "", code: "20000000002", desc: "OBCHOD TEST" },
  ]);
  const r = convertPages("fio.pdf", fioPages(), new Map());
  assert.equal(r.status, "ok", r.message);
});

test("detectBanks: registry in the Python order, RB and Fio, unknown bank -> SkipError", () => {
  assert.deepEqual(BANKS.map((b) => b.name),
    ["Raiffeisenbank", "Fio banka", "Česká spořitelna", "UniCredit Bank", "Komerční banka"]);
  assert.deepEqual(BANKS.map((b) => [...b.marks]), [
    ["RZBCCZPP", "Raiffeisenbank a.s."], ["FIOBCZPP", "Fio banka, a.s."], ["GIBACZPX", "Česká spořitelna, a.s."],
    ["BACXCZPP", "UniCredit Bank Czech Republic and Slovakia"], ["SWIFT kód: KOMBCZPP"],
  ]);
  assert.deepEqual(detectBanks(rbPages()[0]).map((b) => b.name), ["Raiffeisenbank"]);
  assert.equal(detectBanks(rbPages()[0])[0].parse, parseRb);
  assert.deepEqual(detectBanks(fioPages()[0]).map((b) => b.name), ["Fio banka"]);
  assert.throws(() => detectBanks(page([[20, at(20, "Jiná banka a.s.")]])), (e) => e instanceof SkipError
    && e.message === "není to výpis z podporované banky (Raiffeisenbank, Fio banka, Česká spořitelna, "
      + "UniCredit Bank, Komerční banka)");
});

test("convertPages: ok result, message and notes", () => {
  const r = convertPages("vypis.pdf", rbPages(), new Map());
  assert.equal(r.status, "ok");
  assert.equal(r.bank, "Raiffeisenbank");
  assert.equal(r.outName, "vypis.gpc");
  assert.equal(r.count, 2);
  assert.deepEqual(r.notes, ["Raiffeisenbank", "2 pohybů", "CZK", "výpis č. 7", "01.03.2025–31.03.2025",
    "zůstatek 1 000.00 → 1 300.00"]);
  assert.equal(r.message, "vypis.pdf → vypis.gpc  (Raiffeisenbank, 2 pohybů, CZK, výpis č. 7, "
    + "01.03.2025–31.03.2025, zůstatek 1 000.00 → 1 300.00)");
  const text = new TextDecoder("windows-1250").decode(r.bytes);
  const lines = text.split("\r\n");
  assert.equal(lines.length, 4);           // header, 2 items, "" after the final CRLF
  assert.equal(lines[3], "");
  assert.ok(lines[0].startsWith("074") && lines[1].startsWith("075") && lines[2].startsWith("075"));
  assert.ok(lines.slice(0, 3).every((l) => l.length === 128));
});

test("convertPages: unknown bank -> skip with the Python text", () => {
  const r = convertPages("jine.pdf", [page([[20, at(20, "Nějaký dokument")]])], new Map());
  assert.deepEqual(r, {
    name: "jine.pdf", status: "skip",
    message: "není to výpis z podporované banky (Raiffeisenbank, Fio banka, Česká spořitelna, UniCredit Bank, "
      + "Komerční banka)",
  });
});

test("convertPages: missing header value -> skip naming it", () => {
  const pages = rbPages();
  pages[0].words = pages[0].words.filter((w) => w.text !== "Konečný");
  const r = convertPages("x.pdf", pages, new Map());
  assert.equal(r.status, "skip");
  assert.equal(r.message, "nenašel jsem v PDF údaj: Konečný zůstatek");
  assert.equal(r.missingValue, true);   // flags the warning banner; other skips and errors do not carry it
});

test("convertPages: page without any words -> skip, not the unknown-bank text", () => {
  const r = convertPages("sken.pdf", [{ width: W, height: H, words: [] }], new Map());
  assert.deepEqual(r, {
    name: "sken.pdf", status: "skip", message: "PDF neobsahuje žádný text, pravděpodobně jde o sken.",
  });
});

test("isPdfName: the page and the pipeline share one rule; a bare \".pdf\" is not a PDF", () => {
  assert.equal(isPdfName(".pdf"), false);
  assert.equal(isPdfName(".PDF"), false);
  assert.equal(isPdfName("pdf"), false);
  assert.equal(isPdfName("poznamky.txt"), false);
  assert.equal(isPdfName("x.pdf."), false);
  assert.equal(isPdfName("x.PDF"), true);
  assert.equal(isPdfName("a.b.pdf"), true);
});

test("convertBatch: a file named \".pdf\" is left out, like any non-PDF", async () => {
  const bytes = new Uint8Array(0);
  const results = await convertBatch([{ name: ".pdf", bytes }], () => { throw new Error("must not load"); });
  assert.deepEqual(results, []);
});

test("convertBatch: pdf.js errors told apart by error.name; a scan is skipped with its own text", async () => {
  const bytes = new Uint8Array(0);
  const pdfjsError = (name, msg) => Object.assign(new Error(msg), { name });
  const files = [
    { name: "heslo.pdf", bytes }, { name: "rozbity.pdf", bytes }, { name: "sken.pdf", bytes },
    { name: "obecny.pdf", bytes },
  ];
  const load = (b, name) => {
    if (name === "heslo.pdf") return Promise.reject(pdfjsError("PasswordException", "No password given"));
    if (name === "rozbity.pdf") return Promise.reject(pdfjsError("InvalidPDFException", "Invalid PDF structure."));
    if (name === "sken.pdf") return [{ width: W, height: H, words: [] }];
    return Promise.reject(new Error("neznámá chyba"));
  };
  const results = await convertBatch(files, load);
  const byName = Object.fromEntries(results.map((r) => [r.name, r]));
  assert.deepEqual(byName["heslo.pdf"], {
    name: "heslo.pdf", status: "error",
    message: "PDF se nepodařilo přečíst: soubor je chráněný heslem, nejdřív ho uložte bez hesla.",
  });
  assert.deepEqual(byName["rozbity.pdf"], {
    name: "rozbity.pdf", status: "error",
    message: "PDF se nepodařilo přečíst: soubor je poškozený nebo to není PDF.",
  });
  assert.deepEqual(byName["sken.pdf"], {
    name: "sken.pdf", status: "skip", message: "PDF neobsahuje žádný text, pravděpodobně jde o sken.",
  });
  assert.equal(byName["obecny.pdf"].message, "PDF se nepodařilo přečíst: neznámá chyba");
});

test("convertPages: totals mismatch -> error text, no file", () => {
  const r = convertPages("spatne.pdf", rbPages({ credit: "600.00", closing: "1400.00" }), new Map());
  assert.equal(r.status, "error");
  assert.equal(r.bytes, undefined);
  assert.equal(r.message, "načtené pohyby nesedí s výpisem (příjmy 500.00 místo 600.00; "
    + "konečný zůstatek nesedí), soubor .gpc nevytvořen. Načteno pohybů: 2");
  const f = convertPages("spatne.pdf", fioPages({ income: "7,00" }), new Map());
  assert.equal(f.message, "načtené pohyby nesedí s výpisem (příjmy 5.00 místo 7.00), "
    + "soubor .gpc nevytvořen. Načteno pohybů: 2");
});

test("convertPages: duplicate -> skip text; the key is recorded before the totals check", () => {
  const seen = new Map();
  assert.equal(convertPages("a.pdf", rbPages(), seen).status, "ok");
  assert.deepEqual(convertPages("b.pdf", rbPages(), seen),
    { name: "b.pdf", status: "skip", message: "stejný výpis jako a.pdf (duplicitní soubor)" });
  // a statement that fails the check still marks its key: its copy is a duplicate, not a second error
  const seen2 = new Map();
  const bad = () => rbPages({ credit: "600.00" });
  assert.equal(convertPages("c.pdf", bad(), seen2).status, "error");
  assert.equal(convertPages("c (1).pdf", bad(), seen2).message, "stejný výpis jako c.pdf (duplicitní soubor)");
});

test("sortKey: original before its copy, case-insensitive", () => {
  assert.deepEqual(sortKey("Výpis (1).pdf"), ["výpis", true, "výpis (1)"]);
  assert.deepEqual(sortKey("X.PDF"), ["x", false, "x"]);
  const names = ["b.pdf", "x (1).pdf", "X.pdf", "a (2).pdf", "A.pdf", "a (1).pdf", "x.pdf"];
  const keys = new Map(names.map((n) => [n, sortKey(n)]));
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = [...names].sort((a, b) => {
    const x = keys.get(a); const y = keys.get(b);
    return cmp(x[0], y[0]) || cmp(x[1], y[1]) || cmp(x[2], y[2]);
  });
  assert.deepEqual(sorted, ["A.pdf", "a (1).pdf", "a (2).pdf", "b.pdf", "X.pdf", "x.pdf", "x (1).pdf"]);
  assert.equal(outNameFor("Výpis (1).PDF"), "Výpis (1).gpc");
  assert.equal(outNameFor("a.b.pdf"), "a.b.gpc");
});

test("convertBatch: filter, Python order, duplicate copy, load failure, onResult, summary", async () => {
  const bytes = new Uint8Array(0);
  const files = [
    { name: "vypis (1).pdf", bytes }, { name: "poznamky.txt", bytes }, { name: "rozbity.pdf", bytes },
    { name: "Vypis.PDF", bytes }, { name: "fio.pdf", bytes }, { name: "jine.pdf", bytes },
  ];
  const load = (b, name) => {
    if (name === "rozbity.pdf") return Promise.reject(new Error("vadný soubor"));
    if (name === "fio.pdf") return fioPages();
    if (name === "jine.pdf") return [page([[20, at(20, "Nic")]])];
    return rbPages();
  };
  const calls = [];
  const results = await convertBatch(files, load, (r, i, n) => calls.push([r.name, i, n]));
  assert.deepEqual(results.map((r) => [r.name, r.status]), [
    ["fio.pdf", "ok"], ["jine.pdf", "skip"], ["rozbity.pdf", "error"], ["Vypis.PDF", "ok"],
    ["vypis (1).pdf", "skip"],
  ]);
  assert.equal(results[2].message, "PDF se nepodařilo přečíst: vadný soubor");
  assert.equal(results[3].outName, "Vypis.gpc");
  assert.equal(results[4].message, "stejný výpis jako Vypis.PDF (duplicitní soubor)");
  assert.deepEqual(calls, results.map((r, i) => [r.name, i, 5]));
  assert.equal(summary(results), "Hotovo. Převedeno: 2, přeskočeno: 2, chyby: 1.");
  assert.equal(summary([]), "Hotovo. Převedeno: 0, přeskočeno: 0, chyby: 0.");
});

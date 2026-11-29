// Batch pipeline: port of convert(), sort_key() and the loop in main() from reference/vypisy_pdf_na_gpc.py
// (docs/ARCHITECTURE.md §1). Sort, detect the bank, read, catch duplicates, check the totals, write GPC.
import { SkipError } from "./errors.js";
import { cmpStr, fmtDate, pyRe } from "./text.js";
import { gpcFile, money } from "./gpc.js";
import { detectBanks } from "./banks.js";

// pdf.js is imported on first use only, so that importing this module with an injected loader (tests fed
// with words.json) does not load pdf.js, whose Node polyfill warnings would otherwise clutter the output.
const loadPages = async (bytes) => (await import("./pdf-loader.js")).loadPages(bytes);

// Python pathlib (3.9) suffix rule: the part from the last "." of the name, unless that dot is the first
// or the last character. -> [stem, suffix]
function splitSuffix(name) {
  const i = name.lastIndexOf(".");
  return i > 0 && i < name.length - 1 ? [name.slice(0, i), name.slice(i)] : [name, ""];
}

// The PDF test of the pipeline and of the page. ".pdf" alone has no suffix (Python), so it is not a PDF.
export function isPdfName(name) {
  return splitSuffix(name)[1].toLowerCase() === ".pdf";
}

// Python sort_key: the original before its copy "name (1).pdf", so that the copy is the one skipped.
const COPY_SUFFIX_RE = pyRe(String.raw`\s*\(\d+\)$`);

export function sortKey(name) {
  const stem = splitSuffix(name)[0];
  const base = stem.replace(COPY_SUFFIX_RE, "");
  return [base.toLowerCase(), base !== stem, stem.toLowerCase()];
}

function cmpKey(a, b) {
  return cmpStr(a[0], b[0]) || (a[1] === b[1] ? 0 : a[1] ? 1 : -1) || cmpStr(a[2], b[2]);
}

// Python path.with_suffix(".gpc")
export function outNameFor(name) {
  return splitSuffix(name)[0] + ".gpc";
}

const ymd = (d) => `${d.y}-${d.m}-${d.d}`;

function errorText(e) {
  return e instanceof Error ? e.message : String(e);
}

// Text for a PDF that pdf.js cannot open. pdf.js errors are told apart by name, never by their English text.
function loadErrorText(e) {
  if (e?.name === "PasswordException") {
    return "PDF se nepodařilo přečíst: soubor je chráněný heslem, nejdřív ho uložte bez hesla.";
  }
  if (e?.name === "InvalidPDFException") {
    return "PDF se nepodařilo přečíst: soubor je poškozený nebo to není PDF.";
  }
  return "PDF se nepodařilo přečíst: " + errorText(e);
}

// Python convert() after the PDF is open. pages: PageWords[]; seen: Map(duplicate key -> first file name).
// Never throws: SkipError -> "skip", anything else -> "error". A skip from the readers (every candidate bank
// skipped; the first one's text: the table head or a required header value not found) carries
// missingValue: true, so that the page can warn about it.
export function convertPages(name, pages, seen) {
  try {
    if (pages[0].words.length === 0) {
      throw new SkipError("PDF neobsahuje žádný text, pravděpodobně jde o sken.");
    }
    // Every bank whose mark is on page 1 is tried in turn; a SkipError (the header belongs to another bank)
    // moves on to the next one, anything else is final. When all of them skip, the first skip is reported.
    let bank = null;
    let parsed = null;
    let skip = null;
    for (const c of detectBanks(pages[0])) {
      try {
        parsed = c.parse(pages);
        bank = c.name;
        break;
      } catch (e) {
        if (!(e instanceof SkipError)) throw e;
        skip ??= e;
      }
    }
    // parse() raises SkipError when the table head or a required header value is not found.
    if (parsed === null) return { name, status: "skip", message: skip.message, missingValue: true };
    const { header: h, txns } = parsed;

    const key = [bank, h.account, h.currency, h.number, ymd(h.dateFrom), ymd(h.dateTo)].join("|");
    if (seen.has(key)) throw new SkipError(`stejný výpis jako ${seen.get(key)} (duplicitní soubor)`);
    seen.set(key, name);

    const cur = h.currency;
    let debit = 0;
    let credit = 0;
    for (const t of txns) if (t.amount < 0) debit += -t.amount;
    for (const t of txns) if (t.amount > 0) credit += t.amount;
    const problems = [];
    if (debit !== h.debit) problems.push(`výdaje ${money(debit)} místo ${money(h.debit)}`);
    if (credit !== h.credit) problems.push(`příjmy ${money(credit)} místo ${money(h.credit)}`);
    if (h.opening + credit - debit !== h.closing) problems.push("konečný zůstatek nesedí");
    // the statement's own item counts (Česká spořitelna, UniCredit Bank, Komerční banka), when the reader
    // found them
    if (h.countDebit !== undefined && h.countDebit !== null) {
      const nDebit = txns.filter((t) => t.amount < 0).length;
      const nCredit = txns.length - nDebit;
      if (nDebit !== h.countDebit || nCredit !== h.countCredit) {
        problems.push(`počet pohybů ${nDebit} výdajů a ${nCredit} příjmů místo ${h.countDebit} a ${h.countCredit}`);
      }
    }
    const odd = txns.filter((t) => t.currency !== cur).map((t) => t.code);
    if (odd.length) problems.push("pohyby v jiné měně než účet: " + odd.join(", "));
    if (problems.length) {
      throw new Error(`načtené pohyby nesedí s výpisem (${problems.join("; ")}), soubor .gpc nevytvořen. `
        + `Načteno pohybů: ${txns.length}`);
    }

    const bytes = gpcFile(h, txns, debit, credit);
    const outName = outNameFor(name);
    const notes = [bank, `${txns.length} pohybů`, cur, `výpis č. ${h.number}`,
      `${fmtDate(h.dateFrom)}–${fmtDate(h.dateTo)}`,
      `zůstatek ${money(h.opening)} → ${money(h.closing)}`];
    const fees = txns.filter((t) => t.fee);
    if (fees.length) notes.push(`POZOR: u ${fees.length} pohybů je vyplněn sloupec Poplatek, zkontrolujte`);
    return {
      name, status: "ok", message: `${name} → ${outName}  (${notes.join(", ")})`,
      bank, outName, bytes, notes, count: txns.length,
    };
  } catch (e) {
    return { name, status: e instanceof SkipError ? "skip" : "error", message: errorText(e) };
  }
}

// files: {name, bytes}[]. Keeps the .pdf files, sorts them like the Python, converts them one by one with
// one duplicate map. loadPagesFn(bytes, name) -> PageWords[] (injectable for tests).
// onResult(result, index, total) is called after each file. -> Result[] in processing order.
export async function convertBatch(files, loadPagesFn = loadPages, onResult = null) {
  const pdfs = files
    .filter((f) => isPdfName(f.name))
    .map((f) => ({ f, key: sortKey(f.name) }))
    .sort((a, b) => cmpKey(a.key, b.key))
    .map((x) => x.f);
  const seen = new Map();
  const results = [];
  for (let i = 0; i < pdfs.length; i++) {
    const f = pdfs[i];
    let result;
    let pages = null;
    try {
      pages = await loadPagesFn(f.bytes, f.name);
    } catch (e) {
      result = { name: f.name, status: "error", message: loadErrorText(e) };
    }
    if (!result) result = convertPages(f.name, pages, seen);
    results.push(result);
    if (onResult) onResult(result, i, pdfs.length);
  }
  return results;
}

// "Hotovo. Převedeno: 7, přeskočeno: 1, chyby: 0."
export function summary(results) {
  const count = (s) => results.filter((r) => r.status === s).length;
  return `Hotovo. Převedeno: ${count("ok")}, přeskočeno: ${count("skip")}, chyby: ${count("error")}.`;
}

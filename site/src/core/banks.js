// Bank registry and detection: port of BANKS and detect_banks from reference/vypisy_pdf_na_gpc.py.
import { SkipError } from "./errors.js";
import { linesOf, pageWords } from "./text.js";
import { parseRb } from "./bank-rb.js";
import { parseFio } from "./bank-fio.js";
import { parseCs } from "./bank-cs.js";
import { parseUc } from "./bank-uc.js";
import { parseKb } from "./bank-kb.js";

// name, marks found on page 1, reader (PageWords[] -> { header, txns })
export const BANKS = Object.freeze([
  Object.freeze({ name: "Raiffeisenbank", marks: Object.freeze(["RZBCCZPP", "Raiffeisenbank a.s."]), parse: parseRb }),
  Object.freeze({ name: "Fio banka", marks: Object.freeze(["FIOBCZPP", "Fio banka, a.s."]), parse: parseFio }),
  Object.freeze({
    name: "Česká spořitelna", marks: Object.freeze(["GIBACZPX", "Česká spořitelna, a.s."]), parse: parseCs,
  }),
  Object.freeze({
    name: "UniCredit Bank", marks: Object.freeze(["BACXCZPP", "UniCredit Bank Czech Republic and Slovakia"]),
    parse: parseUc,
  }),
  Object.freeze({ name: "Komerční banka", marks: Object.freeze(["SWIFT kód: KOMBCZPP"]), parse: parseKb }),
]);

// page0: PageWords of page 1 -> [{ name, parse }]: every bank whose mark is on page 1, in BANKS order, or
// SkipError for an unsupported statement. There can be more than one: a statement of one bank also prints
// names and codes of other banks next to payments.
// Python uses page.extract_text(); the word lines joined with "\n" carry the same marks (§1).
export function detectBanks(page0) {
  if (!page0) throw new Error("list index out of range");
  const text = linesOf(pageWords(page0)).map((l) => l.text).join("\n");
  const found = BANKS.filter((b) => b.marks.some((m) => text.includes(m)))
    .map((b) => ({ name: b.name, parse: b.parse }));
  if (!found.length) {
    throw new SkipError("není to výpis z podporované banky (" + BANKS.map((b) => b.name).join(", ") + ")");
  }
  return found;
}

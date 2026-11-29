// Bank registry and detection: port of BANKS and detect_bank from reference/vypisy_pdf_na_gpc.py.
import { SkipError } from "./errors.js";
import { linesOf, pageWords } from "./text.js";
import { parseRb } from "./bank-rb.js";
import { parseFio } from "./bank-fio.js";
import { parseCs } from "./bank-cs.js";
import { parseUc } from "./bank-uc.js";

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
]);

// page0: PageWords of page 1 -> { name, parse }, or SkipError for an unsupported statement.
// Python uses page.extract_text(); the word lines joined with "\n" carry the same marks (§1).
export function detectBank(page0) {
  if (!page0) throw new Error("list index out of range");
  const text = linesOf(pageWords(page0)).map((l) => l.text).join("\n");
  for (const b of BANKS) {
    if (b.marks.some((m) => text.includes(m))) return { name: b.name, parse: b.parse };
  }
  throw new SkipError("není to výpis z podporované banky (" + BANKS.map((b) => b.name).join(", ") + ")");
}

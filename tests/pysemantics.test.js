// Readers on invented statements whose text holds code points where JS and Python disagree by default
// (tests/pystatements.js). EXPECTED was produced by reference/vypisy_pdf_na_gpc.py (parse_rb / parse_fio on the
// same words, amounts converted to haléře), not by the JS. Invented values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES } from "./pystatements.js";
import { parseRb } from "../site/src/core/bank-rb.js";
import { parseFio } from "../site/src/core/bank-fio.js";

// case -> [header name, [amount, fee, vs, desc] of each transaction]
const EXPECTED = {
  "RB: U+FEFF at the end of the message stays (Python strip keeps it)":
    ["Testovací firma", [[-20000, "", "", "Za zboží\ufeff"]]],
  "RB: U+0085 and U+001C around the message are stripped":
    ["Testovací firma", [[-20000, "", "", "Za zboží"]]],
  "RB: VS: followed by U+0085 is still a symbol":
    ["Testovací firma", [[-20000, "", "321", "Odchozí platba"]]],
  "RB: PK: split(None, 1) splits at U+0085":
    ["Testovací firma", [[-20000, "", "", "OBCHOD"]]],
  "RB: fee stripped of U+001F":
    ["Testovací firma", [[-20000, "5,00", "", "Odchozí platba"]]],
  "RB: account name keeps U+FEFF and runs over U+2028 (Python .)":
    ["Firma\u2028Test\ufeff", [[-20000, "", "", "Odchozí platba"]]],
  "RB: a date with a final \\n starts a transaction (Python $)":
    ["Testovací firma", [[-20000, "", "", "Odchozí platba"]]],
  "Fio: owner name keeps U+FEFF":
    ["Firma\ufeff", [[-3000, "", "4444", "OBCHOD TEST"]]],
  "Fio: Nákup: followed by U+0085":
    ["Testovací spolek, z.s.", [[-3000, "", "4444", "OBCHOD"]]],
  "Fio: VS: U+001F number":
    ["Testovací spolek, z.s.", [[-3000, "", "4444", "OBCHOD TEST"]]],
  "Fio: amount with a final \\n (Python $ and Decimal strip)":
    ["Testovací spolek, z.s.", [[-3000, "", "4444", "OBCHOD TEST"]]],
};

test("every case has a Python expectation", () => {
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(CASES));
});

for (const [name, pages] of Object.entries(CASES)) {
  test(name, () => {
    const { header, txns } = (name.startsWith("RB") ? parseRb : parseFio)(pages);
    const [expName, expTxns] = EXPECTED[name];
    assert.equal(header.name, expName, "header name");
    assert.deepEqual(txns.map((t) => [t.amount, t.fee, t.vs, t.desc]), expTxns);
  });
}

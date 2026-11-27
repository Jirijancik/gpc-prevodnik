// Golden test (docs/ARCHITECTURE.md §2.5): the pipeline fed with the pdfplumber words of the real test PDFs
// (test-data/words.json, no pdf.js) must reproduce every test-data/expected/*.gpc byte for byte, skip the
// "… (1).pdf" copy as a duplicate of its original and process the files in the Python order.
// Needs test-data/ (gitignored, real data): skipped cleanly without it. Nothing from it is printed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasExpected, hasWords, NO_DATA, listExpected, readExpected, readWords } from "./helpers.js";
import { convertBatch, outNameFor } from "../site/src/core/convert.js";

const skip = !(hasWords && hasExpected) && NO_DATA;
const words = skip ? {} : readWords();
const names = Object.keys(words);
// Failure messages must not print file names from test-data (they hold account numbers).
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const COPY_RE = /\s*\(\d+\)(\.[^.]*)$/;

// Independent statement of the Python order (sort_key): stem without " (n)" case-insensitively, the
// original before its copies, then the whole stem case-insensitively. Code-point comparison.
function pythonOrder(list) {
  const cp = (s) => Array.from(s).map((c) => c.codePointAt(0));
  const cmp = (a, b) => {
    const x = cp(a); const y = cp(b);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
    return x.length - y.length;
  };
  const key = (n) => {
    const stem = n.replace(/\.[^.]*$/, "");
    const base = stem.replace(/\s*\(\d+\)$/, "");
    return [base.toLowerCase(), base !== stem ? 1 : 0, stem.toLowerCase()];
  };
  return [...list].sort((a, b) => {
    const ka = key(a); const kb = key(b);
    return cmp(ka[0], kb[0]) || ka[1] - kb[1] || cmp(ka[2], kb[2]);
  });
}

let runPromise = null;
// One batch run shared by the tests. Input in reverse order, so that the sorting is exercised.
function run() {
  runPromise ??= (async () => {
    const calls = [];
    const files = [...names].reverse().map((name) => ({ name, bytes: new Uint8Array(0) }));
    const results = await convertBatch(files, (bytes, name) => words[name], (r, i, n) => calls.push([r, i, n]));
    return { results, calls };
  })();
  return runPromise;
}

test("golden: every expected .gpc is reproduced byte for byte", { skip }, async () => {
  const { results } = await run();
  const ok = results.filter((r) => r.status === "ok");
  const expected = listExpected();
  assert.ok(same(ok.map((r) => r.outName).sort(), [...expected].sort()), "set of produced files");
  for (const [k, r] of ok.entries()) {
    assert.ok(r.outName === outNameFor(r.name), "output name");
    const want = readExpected(r.outName);
    const got = r.bytes;
    assert.ok(got instanceof Uint8Array);
    // No assert.deepEqual on the bytes: its diff would print real data.
    const equal = got.length === want.length && got.every((b, i) => b === want[i]);
    assert.ok(equal, `output file #${k + 1} differs from the expected file`);
  }
});

test("golden: the copy \"… (1).pdf\" is skipped as a duplicate of its original", { skip }, async () => {
  const { results } = await run();
  const copies = names.filter((n) => COPY_RE.test(n));
  assert.ok(copies.length >= 1, "test set has a copy");
  for (const copy of copies) {
    const original = copy.replace(COPY_RE, "$1");
    const r = results.find((x) => x.name === copy);
    assert.equal(r.status, "skip");
    assert.ok(r.message === `stejný výpis jako ${original} (duplicitní soubor)`, "duplicate message");
  }
  assert.equal(results.filter((r) => r.status === "skip").length, copies.length);
  assert.equal(results.filter((r) => r.status === "error").length, 0, "no errors");
});

test("golden: processing order equals the Python order, onResult called per file", { skip }, async () => {
  const { results, calls } = await run();
  assert.ok(same(results.map((r) => r.name), pythonOrder(names)), "processing order");
  assert.equal(calls.length, results.length);
  calls.forEach(([r, i, n], k) => {
    assert.equal(r, results[k]);
    assert.equal(i, k);
    assert.equal(n, results.length);
  });
});

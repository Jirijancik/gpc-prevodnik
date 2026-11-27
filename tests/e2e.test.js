// End-to-end acceptance test (docs/ARCHITECTURE.md §2.5): the real PDFs from test-data/pdf go through the
// real pdf.js loader (pdf-loader.js + pywords.js) and the whole pipeline (convertBatch with its default
// loader). Every test-data/expected/*.gpc must come out byte for byte, the "… (1).pdf" copy must be skipped
// as a duplicate of its original, and the files must be processed in the Python order.
// Needs test-data/ (gitignored, real data): skipped cleanly without it. Failure messages never print file
// names, words or bytes from it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasExpected, hasPdfs, NO_DATA, listExpected, listPdfs, readExpected, readPdf } from "./helpers.js";
import { convertBatch, outNameFor, sortKey } from "../site/src/core/convert.js";

const skip = !(hasPdfs && hasExpected) && NO_DATA;
const names = skip ? [] : listPdfs();
const COPY_RE = /\s*\(\d+\)(\.[^.]*)$/;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Python sort_key order, stated independently of convert.js: [base lower, is copy, stem lower].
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
// One batch run through the default loader (the real pdf.js), shared by the tests. Input reversed, so that
// the sorting is exercised; bytes read exactly as the page does (a plain Uint8Array per file).
function run() {
  runPromise ??= (async () => {
    const calls = [];
    const files = [...names].reverse().map((name) => ({ name, bytes: readPdf(name) }));
    const results = await convertBatch(files, undefined, (r, i, n) => calls.push([r, i, n]));
    return { results, calls };
  })();
  return runPromise;
}

test("e2e: every expected .gpc is reproduced byte for byte from the PDF", { skip }, async () => {
  const { results } = await run();
  results.forEach((r, k) => {
    // Status only: the message of a failed file may contain statement data.
    assert.ok(r.status !== "error", `file #${k + 1} in processing order ended with status error`);
  });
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
    if (!equal) {
      const lines = (u) => Buffer.from(u).toString("latin1").split("\r\n");
      const a = lines(got); const b = lines(want);
      const bad = a.findIndex((l, i) => l !== b[i]);
      assert.fail(`output file #${k + 1} differs from the expected file (first differing line ${bad + 1}, `
        + `lines ${a.length}/${b.length})`);
    }
  }
});

test("e2e: the copy \"… (1).pdf\" is skipped as a duplicate of its original", { skip }, async () => {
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
});

test("e2e: processing order equals the Python order, onResult called per file", { skip }, async () => {
  const { results, calls } = await run();
  assert.equal(results.length, names.length, "every PDF processed");
  assert.ok(same(results.map((r) => r.name), pythonOrder(names)), "processing order");
  // sortKey of convert.js agrees with the independent statement above.
  assert.ok(sortKey("a (1).pdf")[1] === true && sortKey("a.pdf")[1] === false);
  assert.equal(calls.length, results.length);
  calls.forEach(([r, i, n], k) => {
    assert.equal(r, results[k]);
    assert.equal(i, k);
    assert.equal(n, results.length);
  });
});

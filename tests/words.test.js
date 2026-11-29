// pdf.js word extraction (vendored min builds) against the pdfplumber dump in test-data/words.json
// (docs/ARCHITECTURE.md §2.5). Contract: exactly the words the readers consume, i.e. what the Python
// page_words keeps after decision D1 = every upright word of extract_words(x_tolerance=1.5), in order.
//
// test-data/ holds real bank data: failure messages name PDFs, pages and word indexes only, never the
// file names or word texts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPdfs, hasWords, listPdfs, readPdf, readWords, NO_DATA } from "./helpers.js";

const X_TOL = 1e-4; // measured max 3e-5 (Fio)
const TOP_TOL = 1e-4; // measured max 5e-6 (Raiffeisenbank); pdf.js's own descent is off by up to 1.79
const skip = !(hasPdfs && hasWords) && NO_DATA;

const names = skip ? [] : listPdfs();
const ref = skip ? {} : readWords();
const { loadPages } = skip ? {} : await import("../site/src/core/pdf-loader.js");

test("words.json covers every test PDF", { skip }, () => {
  assert.deepEqual(Object.keys(ref).sort(), [...names].sort());
});

names.forEach((name, fi) => {
  const label = `PDF ${fi + 1}/${names.length}`;
  test(`${label}: pdf.js words match pdfplumber`, { skip }, async () => {
    const pages = await loadPages(readPdf(name));
    const expected = ref[name];
    assert.ok(expected, `${label}: missing in words.json`);
    assert.equal(pages.length, expected.length, `${label}: page count`);
    let count = 0;
    pages.forEach((page, pi) => {
      const exp = expected[pi];
      const at = `${label} page ${pi + 1}`;
      assert.ok(Math.abs(page.width - exp.width) <= X_TOL, `${at}: width`);
      assert.ok(Math.abs(page.height - exp.height) <= X_TOL, `${at}: height`);
      assert.equal(page.words.length, exp.words.length, `${at}: word count`);
      page.words.forEach((w, wi) => {
        const e = exp.words[wi];
        const where = `${at} word ${wi + 1}`;
        assert.deepEqual(Object.keys(w).sort(), ["text", "top", "x0", "x1"], `${where}: fields`);
        if (w.text !== e.text) assert.fail(`${where}: text differs (lengths ${w.text.length}/${e.text.length})`);
        const dx0 = Math.abs(w.x0 - e.x0), dx1 = Math.abs(w.x1 - e.x1), dt = Math.abs(w.top - e.top);
        assert.ok(dx0 <= X_TOL, `${where}: |dx0| = ${dx0}`);
        assert.ok(dx1 <= X_TOL, `${where}: |dx1| = ${dx1}`);
        assert.ok(dt <= TOP_TOL, `${where}: |dtop| = ${dt}`);
      });
      count += page.words.length;
    });
    assert.ok(count > 0, `${label}: no words`);
  });
});

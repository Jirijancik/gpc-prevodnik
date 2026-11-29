// Font descents read from the file (pdf-loader.js fontDescents, used by pywords.js) on the synthetic PDFs of
// tests/fontcases.js. EXPECTED was produced by pdfplumber 0.11.8 (.venv) on byte-identical PDFs: the upright
// words of extract_words(x_tolerance=1.5) as [text, x0, x1, top], rounded to 6 decimals. Invented text only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FALLBACK_CASES, FILE_CASES } from "./fontcases.js";
import { loadPages } from "../site/src/core/pdf-loader.js";

const TOL = 1e-5;

const EXPECTED = {
  "simple TrueType font, direct descriptor with a positive Descent":
    [["Direct", 50, 80, 135], ["descriptor", 85, 135, 135], ["Standard", 50, 90.58, 184.07], ["font", 93.36, 110.04, 184.07]],
  "Type1 font, indirect descriptor": [["Indirect", 60, 108, 233], ["descriptor", 114, 174, 233]],
  "Type0 font: the descriptor of DescendantFonts[0]": [["CID", 70, 89.8, 334.08], ["Text", 96.4, 122.8, 334.08]],
  "resources inherited from the page tree": [["Inherited", 40, 80.5, 436.15], ["resources", 85, 125.5, 436.15]],
  "font from the resources of a form XObject":
    [["Page", 50, 73.35, 134.07], ["text", 76.13, 92.25, 134.07], ["Form", 70, 98, 332.48], ["text", 105, 133, 332.48]],
  "standard name with a comma (CourierNew,Italic): pdf.js calls it CourierNew-Italic":
    [["Comma", 50, 80, 133.94], ["name", 86, 110, 133.94]],
  "descriptor FontName differing from the BaseFont: pdf.js uses the FontName": [["Font", 50, 70, 135], ["name", 75, 95, 135]],
  "a Type0 and a simple font with one name are told apart by composite":
    [["Simple", 50, 80, 135.3], ["twin", 85, 105, 135.3], ["CID", 70, 89.8, 334.08], ["Text", 96.4, 122.8, 334.08]],
  // tops only: pdf.js maps the symbolic glyphs to other characters and widths than pdfminer does
  "standard fonts Symbol and ZapfDingbats with descriptors: built-in Descent 0": { tops: [132, 182] },
  "an unreadable font entry next to a readable one": [["Readable", 50, 90, 135], ["font", 95, 115, 135]],
  "fonts inside an object stream": [["Packed", 50, 80, 135], ["font", 85, 105, 135]],
  "standard font Courier: pdfminer's built-in metrics": [["Courier", 50, 92, 133.94], ["text", 98, 122, 133.94]],
};

const words = (pages) => pages[0].words.map((w) => [w.text, w.x0, w.x1, w.top]);
const close = (got, exp) => (exp.tops
  ? got.length === exp.tops.length && got.every((w, i) => Math.abs(w[3] - exp.tops[i]) <= TOL)
  : got.length === exp.length && got.every((w, i) => w[0] === exp[i][0]
    && w.slice(1).every((v, k) => Math.abs(v - exp[i][k + 1]) <= TOL)));

test("every file case has a pdfplumber expectation", () => {
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(FILE_CASES));
});

for (const [name, bytes] of Object.entries(FILE_CASES)) {
  test(`descent from the file: ${name}`, async () => {
    const got = words(await loadPages(bytes));
    assert.ok(close(got, EXPECTED[name]), JSON.stringify(got));
    // pdf.js alone measures these fonts differently: the file value is what makes them match
    const alone = words(await loadPages(bytes, { fileDescents: false }));
    assert.ok(!close(alone, EXPECTED[name]), "pdf.js's own descent already matched");
  });
}

for (const [name, bytes] of Object.entries(FALLBACK_CASES)) {
  test(`pdf.js descent kept: ${name}`, async () => {
    const got = words(await loadPages(bytes));
    const alone = words(await loadPages(bytes, { fileDescents: false }));
    assert.deepEqual(got, alone);
    assert.ok(got.every((w) => Number.isFinite(w[3])));
  });
}

test("two fonts with the same BaseFont: neither descriptor is used", async () => {
  // the descriptors say -200 and -400 (pdfplumber tops 134 and 186); pdf.js reads them as +200 and +400
  const tops = words(await loadPages(FALLBACK_CASES["two fonts with the same BaseFont and different descents"]))
    .map((w) => w[3]);
  assert.deepEqual(tops.map((t) => Math.round(t * 1000) / 1000), [130, 130, 178, 178]);
});

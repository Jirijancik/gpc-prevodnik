// pdf.js word extraction (pywords.js + pdf-loader.js, vendored pdf.js) on synthetic PDFs built in memory
// (tests/pdfcases.js, tests/minipdf.js). Runs without test-data/, so CI exercises pdf.js too.
//
// EXPECTED was produced once by pdfplumber 0.11.8 / pdfminer.six 20251107 (.venv) on byte-identical PDFs:
// page.width, page.height and the upright words of extract_words(x_tolerance=1.5), rounded to 6 decimals.
// It is not derived from the JS. Invented text only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES, REFUSED } from "./pdfcases.js";
import { loadPages } from "../site/src/core/pdf-loader.js";
import { convertBatch } from "../site/src/core/convert.js";

const TOL = 1e-5;

const EXPECTED = [
  [
    { width: 595, height: 842, words: [
      ["Plain", 50, 72.23, 134.07],
      ["words", 75.01, 101.68, 134.07],
      ["here", 104.46, 124.47, 134.07],
      ["Bold", 60, 86.664, 182.484],
      ["123,45", 90, 126.696, 182.484],
      ["CZK", 130.032, 154.692, 182.484],
      ["Second", 50, 80.519, 234.863],
      ["line", 50, 64.004, 246.863],
      ["moved", 66.506, 93.515, 246.863],
      ["by", 96.017, 105.521, 246.863],
      ["Td", 108.023, 118.526, 246.863]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Kerning", 50, 84.06, 134.07],
      ["gapend", 88.06, 120.82, 134.07],
      ["A", 50, 56.67, 154.07],
      ["CB", 63.34, 73.34, 154.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["A", 50, 56.67, 134.07],
      ["B", 58.67, 65.34, 134.07],
      ["C", 67.34, 74.56, 134.07],
      ["DE", 76.56, 90.45, 134.07],
      ["F", 92.45, 98.56, 134.07],
      ["G", 100.56, 108.34, 134.07],
      ["H", 110.34, 117.56, 134.07],
      ["I", 55, 57.78, 184.07],
      ["J", 59.78, 64.78, 184.07],
      ["K", 66.78, 73.45, 184.07],
      ["LM", 75.45, 89.34, 184.07],
      ["N", 91.34, 98.56, 184.07],
      ["O", 100.56, 108.34, 184.07],
      ["P", 110.34, 117.01, 184.07],
      ["Faktura", 100, 129.12, 235.656],
      ["12,50", 131.744, 153.36, 235.656],
      ["Q", 51.6, 59.38, 274.07],
      ["RS", 60.98, 74.87, 274.07],
      ["T", 76.47, 82.58, 274.07],
      ["U", 84.18, 91.4, 274.07],
      ["V", 93, 99.67, 274.07],
      ["negative", 50, 84.8, 314.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["A", 50, 56.67, 134.07],
      ["B", 64.45, 71.12, 134.07],
      ["C", 78.9, 86.12, 134.07],
      ["x", 50, 55, 154.07],
      ["y", 63.78, 68.78, 154.07],
      ["zw", 78.56, 90.78, 154.07],
      ["v", 99.56, 104.56, 154.07],
      ["p", 50, 55.56, 174.07],
      ["q", 61.62, 67.18, 174.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Cropped", 40, 78.35, 134.07],
      ["page", 81.13, 103.37, 134.07],
      ["text", 106.15, 122.27, 134.07],
      ["lower", 300, 323.89, 734.07],
      ["right", 326.67, 346.12, 734.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Shifted", 60, 91.13, 34.07],
      ["origin", 93.91, 118.36, 34.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Inverted", -535, -498.87, 876.07],
      ["box", -496.09, -479.97, 876.07]
    ] },
  ],
  [
    { width: 842, height: 595, words: [
      ["Upright", 100, 132.23, 292.07],
      ["after", 135.01, 155.02, 292.07],
      ["rotation", 157.8, 191.15, 292.07]
    ] },
    { width: 595, height: 842, words: [
      ["Upside", 195, 226.12, 292.07],
      ["down", 228.9, 252.8, 292.07],
      ["text", 255.58, 271.7, 292.07],
      ["081", 489.41, 506.09, 697.93],
      ["no", 508.87, 519.99, 697.93],
      ["nialP", 522.77, 545, 697.93]
    ] },
    { width: 800, height: 600, words: [
      ["Minus", 140, 166.67, 492.07],
      ["ninety", 169.45, 196.13, 492.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Start", 50, 71.12, 134.07],
      ["After", 50, 71.12, 148.07],
      ["TD", 73.9, 87.23, 148.07],
      ["After", 50, 71.12, 162.07],
      ["Tstar", 73.9, 96.68, 162.07],
      ["One", 50, 68.9, 234.07],
      ["Two", 50, 68.89, 246.07],
      ["Three", 50, 76.12, 258.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Scaled", 50, 78.456, 134.07],
      ["text", 82.28, 97.576, 134.07],
      ["80", 101.4, 111.096, 134.07],
      ["Baserise", 50, 85.92, 151.07],
      ["evitageN", 274.032, 300, 186.93],
      ["Skewed", 46.721, 82.177, 231.07],
      ["left", 83.001, 99.073, 231.07],
      ["Skewed", 50.279, 85.735, 251.07],
      ["right", 86.559, 108.319, 251.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["O", 50, 57.78, 84.07],
      ["u", 59.78, 65.34, 84.07],
      ["t", 67.34, 70.12, 84.07],
      ["e", 72.12, 77.68, 84.07],
      ["r", 79.68, 83.01, 84.07],
      ["In", 60, 68.001, 134.863],
      ["form", 70.503, 90.501, 134.863],
      ["Matrix", 150, 176.776, 335.656],
      ["a", 50, 55.56, 584.07],
      ["f", 57.56, 60.34, 584.07],
      ["t", 62.34, 65.12, 584.07],
      ["e", 67.12, 72.68, 584.07],
      ["r", 74.68, 78.01, 584.07],
      ["c", 84.79, 89.79, 584.07],
      ["m", 91.79, 100.12, 584.07],
      ["s", 150, 155, 634.07],
      ["t", 157, 159.78, 634.07],
      ["i", 161.78, 164, 634.07],
      ["l", 166, 168.22, 634.07],
      ["l", 170.22, 172.44, 634.07],
      ["T", 179.22, 185.33, 634.07],
      ["c", 187.33, 192.33, 634.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Something", 50, 97.8, 184.07]
    ] },
  ],
  [
    { width: 500, height: 700, words: [
      ["Inherited", 50, 88.91, 92.07],
      ["box", 91.69, 107.81, 92.07]
    ] },
  ],
  [
    { width: 595, height: 842, words: [
      ["Updated", 50, 87.8, 234.07],
      ["page", 90.58, 112.82, 234.07]
    ] },
  ],
];

test("every synthetic case has a pdfplumber expectation", () => {
  assert.equal(EXPECTED.length, CASES.length);
});

CASES.forEach((c, ci) => {
  test(`pdf.js words match pdfplumber: ${c.name}`, async () => {
    const pages = await loadPages(c.pdf());
    const exp = EXPECTED[ci];
    assert.equal(pages.length, exp.length, "page count");
    pages.forEach((page, pi) => {
      const at = `page ${pi + 1}`;
      assert.ok(Math.abs(page.width - exp[pi].width) <= TOL, `${at}: width ${page.width}`);
      assert.ok(Math.abs(page.height - exp[pi].height) <= TOL, `${at}: height ${page.height}`);
      assert.deepEqual(page.words.map((w) => w.text), exp[pi].words.map((w) => w[0]), `${at}: texts`);
      page.words.forEach((w, wi) => {
        const [text, x0, x1, top] = exp[pi].words[wi];
        for (const [k, v] of [["x0", x0], ["x1", x1], ["top", top]]) {
          assert.ok(Math.abs(w[k] - v) <= TOL, `${at} "${text}": ${k} ${w[k]} instead of ${v}`);
        }
      });
    });
  });
});

test("Tc: the split Tj gives pdfplumber's C, DE, F (character spacing goes before glyphs, not after)", async () => {
  const [page] = await loadPages(CASES.find((c) => c.name.startsWith("Tc ")).pdf());
  assert.deepEqual(page.words.slice(0, 6).map((w) => w.text), ["A", "B", "C", "DE", "F", "G"]);
  // [-300 (IJKL)] TJ: the TJ number puts Tc before I as well
  const i = page.words.find((w) => w.text === "I");
  assert.ok(Math.abs(i.x0 - 55) <= TOL, `I starts at ${i.x0}`);
});

const REFUSAL = [/operátor "/, /víc různých verzí/, /neplatné \/Rotate/, /chybí \/MediaBox/];

test("every refused case has its expected message", () => {
  assert.equal(REFUSAL.length, REFUSED.length);
});

REFUSED.forEach((c, i) => {
  test(`refused, so the file becomes CHYBA: ${c.name}`, async () => {
    await assert.rejects(loadPages(c.pdf()), REFUSAL[i]);
  });
});

test("a refused PDF is an error result of convertBatch, not a converted file", async () => {
  const [r] = await convertBatch([{ name: "vypis.pdf", bytes: REFUSED[0].pdf() }]);
  assert.equal(r.status, "error");
  assert.match(r.message, /^PDF se nepodařilo přečíst: /);
  assert.equal(r.bytes, undefined);
});

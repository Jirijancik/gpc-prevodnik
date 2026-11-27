// Synthetic unit tests for charsToWords (pdfplumber WordExtractor emulation, docs/ARCHITECTURE.md §2.2).
// Invented chars only; no test-data needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charsToWords } from "../site/src/core/pywords.js";

const cp = (n) => String.fromCodePoint(n);

// One char box: width `w` starting at x0, upright by default.
const ch = (text, x0, top = 100, w = 5, upright = true) => ({ text, x0, x1: x0 + w, top, upright });

// A string laid out left to right with no gaps, one char per code point.
function str(s, x0, top = 100, w = 5) {
  return Array.from(s, (t, i) => ch(t, x0 + i * w, top, w));
}

const texts = (words) => words.map((w) => w.text);

test("word shape is { text, x0, x1, top } with the bbox of its chars", () => {
  const words = charsToWords([ch("A", 10, 100.5), ch("b", 15, 100), ch("c", 20, 101, 7)]);
  assert.deepEqual(words, [{ text: "Abc", x0: 10, x1: 27, top: 100 }]);
});

test("empty input gives no words", () => {
  assert.deepEqual(charsToWords([]), []);
});

test("a space char splits words and is dropped", () => {
  const words = charsToWords(str("ab cd", 0));
  assert.deepEqual(texts(words), ["ab", "cd"]);
  assert.equal(words[1].x0, 15);
});

test("every Python-isspace char splits; zero-width space does not", () => {
  for (const sp of ["\t", "\n", cp(0xa0), cp(0x2009), cp(0x202f), cp(0x3000), cp(0x1f), cp(0x85)]) {
    assert.deepEqual(texts(charsToWords(str(`x${sp}y`, 0))), ["x", "y"], `U+${sp.codePointAt(0).toString(16)}`);
  }
  assert.deepEqual(texts(charsToWords(str(`x${cp(0x200b)}y`, 0))), [`x${cp(0x200b)}y`]);
  assert.deepEqual(texts(charsToWords(str(`x${cp(0xfeff)}y`, 0))), [`x${cp(0xfeff)}y`]);
});

test("several spaces in a row give no empty words", () => {
  assert.deepEqual(texts(charsToWords(str("  a   b  ", 0))), ["a", "b"]);
});

test("gap > 1.5 after the previous char's x1 splits", () => {
  // a: 0..5, b starts at 6.51 (gap 1.51)
  assert.deepEqual(texts(charsToWords([ch("a", 0), ch("b", 6.51)])), ["a", "b"]);
});

test("gap <= 1.5 merges, including exactly 1.5", () => {
  assert.deepEqual(texts(charsToWords([ch("a", 0), ch("b", 6.5)])), ["ab"]);
  assert.deepEqual(texts(charsToWords([ch("a", 0), ch("b", 6)])), ["ab"]);
  // overlapping boxes (x0 inside the previous char) also merge
  assert.deepEqual(texts(charsToWords([ch("a", 0), ch("b", 3)])), ["ab"]);
});

test("the gap is measured from the previous char of the word, not the word start", () => {
  const words = charsToWords([ch("a", 0), ch("b", 6), ch("c", 12), ch("d", 18)]);
  assert.deepEqual(texts(words), ["abcd"]);
});

test("xTol parameter is honoured", () => {
  const chars = [ch("a", 0), ch("b", 7)]; // gap 2
  assert.deepEqual(texts(charsToWords(chars)), ["a", "b"]);
  assert.deepEqual(texts(charsToWords(chars, 3)), ["ab"]);
});

test("backwards x: chars streamed right to left are re-sorted by x0 into one word", () => {
  const words = charsToWords([ch("c", 10), ch("b", 5), ch("a", 0)]);
  assert.deepEqual(words, [{ text: "abc", x0: 0, x1: 15, top: 100 }]);
});

test("backwards x: a char streamed later but placed far left starts its own word first", () => {
  // "xyz" at 50.., then "q" at 0: sorted by x0, q comes first and is a separate word
  const words = charsToWords([...str("xyz", 50), ch("q", 0)]);
  assert.deepEqual(texts(words), ["q", "xyz"]);
});

test("equal x0 keeps stream order (stable sort)", () => {
  const words = charsToWords([ch("a", 0, 100, 0), ch("b", 0, 100, 0), ch("c", 0, 100, 0)]);
  assert.deepEqual(texts(words), ["abc"]);
});

test("chained line clustering: tops 0, 2.5, 5 form one line", () => {
  // Stream order is bottom-up; the line is sorted by x0 across all three tops.
  const words = charsToWords([ch("c", 10, 5), ch("b", 5, 2.5), ch("a", 0, 0)]);
  assert.deepEqual(words, [{ text: "abc", x0: 0, x1: 15, top: 0 }]);
});

test("same line but |dtop| > 3 against the previous char splits the word", () => {
  // tops 0, 2.5, 5 are one line; "a"(0) is directly followed by "c"(5): 5 > 3 -> new word
  const words = charsToWords([ch("a", 0, 0), ch("c", 5, 5), ch("z", 100, 2.5)]);
  assert.deepEqual(texts(words), ["a", "c", "z"]);
  assert.deepEqual(words.map((w) => w.top), [0, 5, 2.5]);
});

test("tops more than 3 apart form separate lines, emitted top to bottom", () => {
  const words = charsToWords([...str("low", 0, 203.01), ...str("high", 0, 200)]);
  assert.deepEqual(texts(words), ["high", "low"]);
  assert.deepEqual(texts(charsToWords([...str("ab", 0, 203.01), ...str("cd", 30, 200)])), ["cd", "ab"]);
  // exactly 3 apart is still one line, ordered by x0
  assert.deepEqual(texts(charsToWords([...str("ab", 0, 203), ...str("cd", 30, 200)])), ["ab", "cd"]);
  assert.deepEqual(texts(charsToWords([ch("a", 0, 203), ch("b", 5, 200)])), ["ab"]);
});

test("rotated run produces nothing", () => {
  const rotated = str("vertical", 500).map((c) => ({ ...c, upright: false }));
  assert.deepEqual(charsToWords(rotated), []);
});

test("upright runs around a rotated run are clustered separately, in stream order", () => {
  const first = str("below", 0, 300);
  const rotated = str("side", 500, 100).map((c) => ({ ...c, upright: false }));
  const second = str("above", 0, 100);
  // Without the groupby split "above" (top 100) would come before "below" (top 300).
  assert.deepEqual(texts(charsToWords([...first, ...rotated, ...second])), ["below", "above"]);
});

test("ligatures are expanded in the word text", () => {
  const chars = [ch("o", 0), ch(cp(0xfb03), 5), ch("c", 10), ch("e", 15), ch(" ", 20), ch(cp(0xfb01), 25),
    ch(cp(0xfb00), 30), ch(cp(0xfb02), 35), ch(cp(0xfb04), 40), ch(cp(0xfb05), 45), ch(cp(0xfb06), 50)];
  assert.deepEqual(texts(charsToWords(chars)), ["office", "fiffflfflstst"]);
});

test("multi-character char text is kept whole", () => {
  assert.deepEqual(texts(charsToWords([ch("ab", 0), ch("c", 5)])), ["abc"]);
});

test("a char with empty text becomes a word of its own (Python: '' in '' is True)", () => {
  const words = charsToWords([ch("a", 0), ch("", 5), ch("b", 10)]);
  assert.deepEqual(texts(words), ["a", "", "b"]);
});

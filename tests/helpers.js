// Shared helpers for the test suite (docs/ARCHITECTURE.md §2.5).
//
// Tests that need real data (test-data/ is gitignored and holds real bank statements) declare:
//     test(name, { skip: !hasWords && NO_DATA }, fn)
// so the suite stays green where test-data/ is missing (CI). Nothing in this file may print or copy
// names, numbers or message texts from test-data/; the readers return raw bytes or parsed JSON only.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = join(REPO, "test-data");
export const PDF_DIR = join(DATA, "pdf");
export const EXPECTED_DIR = join(DATA, "expected");
export const WORDS_FILE = join(DATA, "words.json");

// Skip reason for tests that need test-data/ (use as the `skip` option value).
export const NO_DATA = "test-data chybí";

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// File names (not paths) with the given extension, case-insensitive, sorted. Missing folder -> [].
function listFiles(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(ext) && statSync(join(dir, f)).isFile())
    .sort(byName);
}

export const hasPdfs = listFiles(PDF_DIR, ".pdf").length > 0;
export const hasWords = existsSync(WORDS_FILE);
export const hasExpected = listFiles(EXPECTED_DIR, ".gpc").length > 0;

// Names of the PDFs in test-data/pdf, e.g. for the golden and e2e tests.
export function listPdfs() {
  return listFiles(PDF_DIR, ".pdf");
}

// Bytes of one PDF, as a plain Uint8Array (what loadPages expects). `name` is a file name from listPdfs().
export function readPdf(name) {
  return new Uint8Array(readFileSync(join(PDF_DIR, name)));
}

// Parsed test-data/words.json: { [pdfName]: PageWords-like pages with pdfplumber words }.
export function readWords() {
  return JSON.parse(readFileSync(WORDS_FILE, "utf8"));
}

// Names of the expected .gpc outputs in test-data/expected, sorted.
export function listExpected() {
  return listFiles(EXPECTED_DIR, ".gpc");
}

// Bytes of one expected output. `name` is the full file name, e.g. the output name of a PDF.
export function readExpected(name) {
  return new Uint8Array(readFileSync(join(EXPECTED_DIR, name)));
}

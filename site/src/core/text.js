// Shared text helpers ported from reference/vypisy_pdf_na_gpc.py (docs/ARCHITECTURE.md §1, WP3).
// Pure functions: no document, window, navigator or Node built-ins.
import { SkipError } from "./errors.js";

// ---- Python string and regex semantics ----------------------------------------------------------------
// Python's whitespace, one set for str.isspace(), str.split() / strip() without arguments and re's \s on str
// patterns (checked against CPython over every code point). JS \s and String.prototype.trim() differ: they
// include U+FEFF and leave out U+001C-U+001F and U+0085. Core code never uses JS \s, \S, trim() or a bare
// split on whitespace; it uses PY_WS, pyStrip, pySplit and pyRe below. Character-class body (no brackets).
export const PY_WS = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEAD_WS = new RegExp(`^[${PY_WS}]+`);
const TRAIL_WS = new RegExp(`[${PY_WS}]+$`);
const WS_RUN = new RegExp(`[${PY_WS}]+`);

// Python str.strip() without arguments.
export function pyStrip(s) {
  return s.replace(LEAD_WS, "").replace(TRAIL_WS, "");
}

// Python str.split(None, maxsplit): runs of whitespace separate, no empty items, leading whitespace ignored;
// after maxsplit splits the rest is kept as it is (trailing whitespace included). maxsplit < 0: no limit.
export function pySplit(s, maxsplit = -1) {
  const out = [];
  let rest = s.replace(LEAD_WS, "");
  while (rest !== "") {
    if (maxsplit >= 0 && out.length === maxsplit) {
      out.push(rest);
      break;
    }
    const m = WS_RUN.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    out.push(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

// A Python `re` pattern (str pattern, no flags) as a JS RegExp with the same meaning for:
//   \s, \S   Python whitespace (PY_WS)        .   any character but \n (JS also stops at \r, U+2028, U+2029)
//   $        end, or before a final \n          \Z  end of the string only (use it for re.fullmatch)
// \d stays ASCII [0-9] (documented deviation, §1). \b \B \w \W are refused: Python's are Unicode-aware,
// write the class out instead. Pass String.raw`...` so the backslashes reach this function.
export function pyRe(source, flags = "") {
  let out = "";
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      const n = source[++i];
      if (n === undefined) throw new Error("pyRe: trailing backslash");
      if (n === "s") out += inClass ? PY_WS : `[${PY_WS}]`;
      else if (n === "S") {
        if (inClass) throw new Error("pyRe: \\S inside a character class");
        out += `[^${PY_WS}]`;
      } else if (n === "Z" && !inClass) out += "(?![\\s\\S])";
      else if ("bBwW".includes(n)) throw new Error(`pyRe: \\${n} is not supported`);
      else out += c + n;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      out += c;
    } else if (c === "[") {
      inClass = true;
      out += c;
      if (source[i + 1] === "^") out += source[++i];
      if (source[i + 1] === "]") out += "\\" + source[++i]; // a leading ] is a literal in Python
    } else if (c === ".") {
      out += "[^\\n]";
    } else if (c === "$") {
      out += "(?=\\n?(?![\\s\\S]))";
    } else {
      out += c;
    }
  }
  return new RegExp(out, flags);
}

// Same patterns as the Python (re.match, so `$` may also match before a final \n). JS \d is ASCII [0-9]
// (documented deviation). No \b anywhere (§1).
export const DATE_RE = pyRe(String.raw`^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$`);
export const DOMESTIC_RE = pyRe(String.raw`^(?:(\d{1,6})-)?(\d{1,10})/(\d{4})$`);
// A string, not a RegExp: callers embed it in longer patterns.
export const NUM = "(-?\\d[\\d \\u00a0]*[.,]\\d{2})";

// Country code -> IBAN length, copied from the Python dict. Frozen: shared by all callers.
export const IBAN_LENGTHS = Object.freeze({
  CZ: 24, SK: 24, AT: 20, DE: 22, PL: 28, HU: 28, NL: 18,
  BE: 16, FR: 27, IT: 27, ES: 24, GB: 22, CH: 21, LU: 20,
  SI: 19, HR: 21, RO: 24, BG: 22, LT: 20, LV: 21, EE: 20,
  DK: 18, SE: 24, NO: 15, FI: 18, IE: 22, PT: 25, GR: 27,
});

// Days per month, index = month - 1, non-leap year.
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// Python `i * 10000`: vertical offset of page i in the table words.
const PAGE_OFFSET = 10000;

const cmpNum = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y, m) => (m === 2 && isLeap(y) ? 29 : MONTH_DAYS[m - 1]);
const pad = (n, width) => String(n).padStart(width, "0");

// Python to_dec, as integer haléře. Spaces and NBSP are removed, "," is the decimal mark, Python whitespace
// around the number is ignored (Decimal() strips it), exactly two decimals (what NUM guarantees), optional
// sign. Anything else throws.
export function toHal(s) {
  const t = pyStrip(s.replace(/[ \u00a0]/g, "").replace(/,/g, "."));
  const m = /^([+-]?)(\d+)\.(\d{2})$/.exec(t);
  if (!m) throw new Error("neplatná částka: " + s);
  const v = Number(m[2]) * 100 + Number(m[3]);
  if (!Number.isSafeInteger(v)) throw new Error("částka je mimo rozsah: " + s);
  return m[1] === "-" && v !== 0 ? -v : v;
}

// "1. 2. 2025" -> { y: 2025, m: 2, d: 1 } (Date3). Throws Error on no match or an impossible date.
export function toDate(s) {
  const m = DATE_RE.exec(pyStrip(s));
  const r = m ? { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) } : null;
  if (!r || r.y < 1 || r.m < 1 || r.m > 12 || r.d < 1 || r.d > daysInMonth(r.y, r.m)) {
    throw new Error("neplatné datum: " + s);
  }
  return r;
}

// Date3 minus one day. Pure arithmetic, no JS Date.
export function prevDay(d) {
  if (d.d > 1) return { y: d.y, m: d.m, d: d.d - 1 };
  if (d.m > 1) return { y: d.y, m: d.m - 1, d: daysInMonth(d.y, d.m - 1) };
  if (d.y > 1) return { y: d.y - 1, m: 12, d: 31 };
  throw new Error("datum je mimo rozsah");
}

// Date3 -> "01.02.2025" (Python "{:%d.%m.%Y}").
export function fmtDate(d) {
  return `${pad(d.d, 2)}.${pad(d.m, 2)}.${pad(d.y, 4)}`;
}

// Words -> lines. Sorted by (y, x0). A word joins the current line when its y is at most `tol` below the
// line's FIRST word (no chaining through the previous word). Words in a line are sorted by x0, stably.
export function linesOf(words, tol = 2.0) {
  const out = [];
  for (const w of [...words].sort((a, b) => cmpNum(a.y, b.y) || cmpNum(a.x0, b.x0))) {
    const cur = out[out.length - 1];
    if (cur && w.y - cur.y <= tol) {
      cur.words.push(w);
    } else {
      out.push({ y: w.y, words: [w] });
    }
  }
  for (const line of out) {
    line.words.sort((a, b) => cmpNum(a.x0, b.x0));
    line.text = line.words.map((w) => w.text).join(" ");
  }
  return out;
}

// PageWords -> PWord[] with y = offset + top. Returns copies, the input is not changed.
// No upright filter (words are upright-only by construction, §2) and no x0 > 0.95 * width filter (D1).
export function pageWords(page, offset = 0) {
  return page.words.map((w) => ({ ...w, y: offset + w.top }));
}

// Text of the words of one column of a line, joined with spaces.
export function colText(row, col) {
  return row.words.filter((w) => w.col === col).map((w) => w.text).join(" ");
}

// Table words of all pages (no header, no footer) with their column numbers, as lines.
// layoutFn(lines) -> null (page skipped) or [top, bottomOrNull, bounds], all in absolute y (page offset included).
// A word counts when top < y < bottom - 1 (strict). col = number of bounds <= x0.
export function tableWords(pages, layoutFn) {
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const words = pageWords(page, i * PAGE_OFFSET);
    const layout = layoutFn(linesOf(words));
    if (!layout) continue;
    const [top, layoutBottom, bounds] = layout;
    const bottom = layoutBottom == null ? i * PAGE_OFFSET + page.height : layoutBottom;
    for (const w of words) {
      if (top < w.y && w.y < bottom - 1) {
        w.col = bounds.filter((b) => w.x0 >= b).length;
        out.push(w);
      }
    }
  }
  return linesOf(out);
}

// Python re.search: first match anywhere in the text. A g or y flag is dropped so that exec() always
// searches from the start (otherwise lastIndex would carry over between calls).
export function findValue(re, text, what) {
  const m = new RegExp(re.source, re.flags.replace(/[gy]/g, "")).exec(text);
  if (!m) throw new SkipError("nenašel jsem v PDF údaj: " + what);
  return m;
}

// Domestic "[prefix-]number/bank", or an IBAN with at least the country's length.
// As in Python, a country code missing from IBAN_LENGTHS gets length 0 (any length passes).
export function accountComplete(acc) {
  if (DOMESTIC_RE.test(acc)) return true;
  if (/^[A-Z]{2}\d{2}/.test(acc)) {
    return Array.from(acc).length >= (IBAN_LENGTHS[acc.slice(0, 2)] ?? 0);
  }
  return false;
}

// Python string order (code points), returns -1 / 0 / 1. JS < compares UTF-16 units, which differs above U+FFFF.
export function cmpStr(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const cx = x[i].codePointAt(0);
    const cy = y[i].codePointAt(0);
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
  return cmpNum(x.length, y.length);
}

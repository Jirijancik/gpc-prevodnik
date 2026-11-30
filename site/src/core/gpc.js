// GPC (ABO) line writer: 1:1 port of the "zápis GPC" part of reference/vypisy_pdf_na_gpc.py
// (acc16, counter_account, ddmmyy, fit, cents, digits, gpc_header, gpc_item, money).
// Money is integer haléře throughout. Every line is exactly 128 code points, else an Error is thrown.
import { DOMESTIC_RE, prevDay } from "./text.js";
import { encodeCp1250 } from "./cp1250.js";

export const CURRENCY_CODES = Object.freeze({
  CZK: "0203", EUR: "0978", USD: "0840", PLN: "0985", NOK: "0578",
  GBP: "0826", CHF: "0756", HUF: "0348", SEK: "0752", DKK: "0208",
  JPY: "0392", CAD: "0124", AUD: "0036", RON: "0946", BGN: "0975",
  CNY: "0156", TRY: "0949",
});

const LINE_LENGTH = 128;
const ZERO_ACCOUNT = "0000000000000000";
const ZERO_BANK = "0000";

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const pad2 = (n) => String(n).padStart(2, "0");

function assertInt(x) {
  if (!Number.isSafeInteger(x)) throw new Error("money must be an integer count of haléře, got " + x);
}

// Python str.zfill: pad on the left with "0" to `width` code points; a leading sign goes back to position 0.
function zfill(s, width) {
  const cps = Array.from(s);
  if (cps.length >= width) return s;
  const fill = width - cps.length;
  const out = Array(fill).fill("0").concat(cps);
  if (out[fill] === "+" || out[fill] === "-") {
    out[0] = out[fill];
    out[fill] = "0";
  }
  return out.join("");
}

function checkLine(line) {
  const n = Array.from(line).length;
  if (n !== LINE_LENGTH) throw new Error("GPC line has " + n + " characters, expected " + LINE_LENGTH);
  return line;
}

// "123-456/0100" style account -> 16-digit field: prefix (before the last "-") to 6 digits, number to 10.
export function acc16(account) {
  if (!account) return "0".repeat(16);
  const dash = account.lastIndexOf("-");
  const prefix = dash < 0 ? "" : account.slice(0, dash);
  const number = dash < 0 ? account : account.slice(dash + 1);
  return zfill(prefix, 6) + zfill(number, 10);
}

// -> [counter-account 16 digits, bank code 4 digits]; foreign IBAN and empty account -> zeros.
export function counterAccount(account) {
  const m = DOMESTIC_RE.exec(account);
  if (m) return [acc16((m[1] ? m[1] + "-" : "") + m[2]), m[3]];
  if (/^CZ[0-9]{22}$/.test(account)) return [account.slice(8, 24), account.slice(4, 8)];
  return [ZERO_ACCOUNT, ZERO_BANK];
}

// Komerční banka (KM format) writes account numbers in its "internal format": the digits N1..N16 of the usual
// 16-digit field (prefix 6 + number 10) in the order N16 N14 N15 N12 N7 N8 N9 N10 N11 N13 N1 N2 N3 N4 N5 N6.
export const KM_ORDER = Object.freeze([16, 14, 15, 12, 7, 8, 9, 10, 11, 13, 1, 2, 3, 4, 5, 6]);

// Python km_account: picks code points by KM_ORDER; a field that is not 16 long is refused.
export function kmAccount(account16) {
  const cps = Array.from(account16);
  if (cps.length !== 16) throw new Error("číslo účtu má víc než 16 číslic, do souboru GPC se nevejde");
  return KM_ORDER.map((i) => cps[i - 1]).join("");
}

// Date3 {y, m, d} -> "ddmmyy"
export function ddmmyy(d) {
  return pad2(d.d) + pad2(d.m) + pad2(d.y % 100);
}

// Code-point slice to n, padded with spaces.
export function fit(s, n) {
  const cps = Array.from(s).slice(0, n);
  while (cps.length < n) cps.push(" ");
  return cps.join("");
}

// Integer haléře -> unsigned decimal digits (sign is written separately by the callers).
export function cents(x) {
  assertInt(x);
  return String(Math.abs(x));
}

// Right-aligned to n code points, zero-filled on the left; keeps the last n when longer.
export function digits(s, n) {
  return Array.from(zfill(s, n)).slice(-n).join("");
}

function groupThousands(intDigits) {
  let out = "";
  for (let i = 0; i < intDigits.length; i++) {
    if (i > 0 && (intDigits.length - i) % 3 === 0) out += " ";
    out += intDigits[i];
  }
  return out;
}

// Integer haléře -> "1 234.56" / "-1 234.56". A negative zero keeps its sign, as Python's Decimal does.
export function money(x) {
  assertInt(x);
  const negative = x < 0 || Object.is(x, -0);
  const s = String(Math.abs(x)).padStart(3, "0");
  return (negative ? "-" : "") + groupThousands(s.slice(0, -2)) + "." + s.slice(-2);
}

// Header record (074): h.account, h.name, h.opening, h.closing, h.number, h.dateFrom, h.dateTo; debit and
// credit are the sums of the movements (haléře, >= 0). h.km (Komerční banka): own account in KB's internal
// format, and the last 14 characters are h.iban (first 8 characters of the IBAN) + "MB" + 4 spaces when set.
export function gpcHeader(h, debit, credit) {
  let own = acc16(h.account.split("/")[0]);
  let tail = " ".repeat(14);
  if (h.km) {
    own = kmAccount(own);
    if (h.iban) tail = h.iban + "MB" + " ".repeat(4);
  }
  const line = "074" + own + fit(h.name, 20)
    + ddmmyy(prevDay(h.dateFrom))
    + cents(h.opening).padStart(14, "0") + (h.opening < 0 ? "-" : "+")
    + cents(h.closing).padStart(14, "0") + (h.closing < 0 ? "-" : "+")
    + cents(debit).padStart(14, "0") + "0"
    + cents(credit).padStart(14, "0") + "0"
    + digits(String(h.number), 3) + ddmmyy(h.dateTo) + tail;
  return checkLine(line);
}

// Movement record (075): t.account, t.code, t.amount (signed), t.vs, t.ks, t.ss, t.valuta, t.desc, t.currency, t.posted.
// h.km (Komerční banka): own and counter account in KB's internal format, and the 4 characters before the
// posting date are the data kind ("1001" CZK, "2001" other currencies) instead of the currency code.
export function gpcItem(h, t) {
  let own = acc16(h.account.split("/")[0]);
  let [counter, bank] = counterAccount(t.account);
  let kind = hasOwn(CURRENCY_CODES, t.currency) ? CURRENCY_CODES[t.currency] : "0000";
  if (h.km) {
    own = kmAccount(own);
    counter = kmAccount(counter);
    kind = (t.currency === "CZK" ? "1" : "2") + "001";
  }
  const line = "075" + own + counter + digits(t.code, 13)
    + cents(t.amount).padStart(12, "0") + (t.amount < 0 ? "1" : "2")
    + digits(t.vs, 10) + "00" + bank + digits(t.ks, 4) + digits(t.ss, 10)
    + ddmmyy(t.valuta) + fit(t.desc, 20) + "0" + kind + ddmmyy(t.posted);
  return checkLine(line);
}

// Whole file: header line, one line per movement, CRLF after every line (including the last), cp1250 bytes.
export function gpcFile(h, txns, debit, credit) {
  const lines = [gpcHeader(h, debit, credit), ...txns.map((t) => gpcItem(h, t))];
  return encodeCp1250(lines.join("\r\n") + "\r\n");
}

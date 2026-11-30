# gpc-prevodnik: architecture

Browser port of `reference/vypisy_pdf_na_gpc.py` (Raiffeisenbank + Fio + Česká spořitelna + UniCredit Bank + Komerční banka PDF statements → GPC/ABO files).
Static site on GitHub Pages, no server, no build step, nothing to install. The Python script stays in the
repo as the behavioural reference: **when this document and the Python disagree, the Python wins**, except
for the deviations listed in §7.

## 0. Rules for every work package

- **No real data in the repo.** `test-data/` (PDFs, expected `.gpc`, `words.json`) is gitignored and holds
  real bank data. Never copy names, account numbers, VS, amounts or message texts from it into code, tests,
  comments, fixtures or commit messages. Synthetic fixtures use invented values only.
- Plain ES modules, `.js` extension in every import, relative paths only (`./`, `../`), no leading `/`.
- `site/src/core/**` must not touch `document`, `window`, `navigator` or Node built-ins: it runs unchanged
  in the browser and in Node 22.
- No dependencies in `package.json`. Third-party code exists only under `site/vendor/`.
- A package edits only the files it owns (§5). Needs outside it go to the orchestrator.
- Word extraction (pdf.js 6.5.438, Node 22.21) reproduces pdfplumber's words for all 19 test PDFs of the five
  banks (31 848 upright words: same text, same order; |Δx| ≤ 0.00003, |Δtop| ≤ 0.000005). `top` depends on
  the font descent, which is read from the file as pdfminer does (§2.3); with pdf.js's own descent it was off
  by up to 0.105 pt (Fio) and 1.79 pt (UniCredit, embedded TrueType fonts).

## 1. Layout, modules, contracts

```
site/                         the ONLY folder deployed to Pages
  index.html  .nojekyll  css/app.css
  src/core/
    errors.js       SkipError
    text.js         shared helpers ported from Python (lines, columns, numbers, dates, regex)
    pdf-loader.js   loads vendored pdf.js, wires the worker, bytes -> PageWords[]
    pywords.js      pdf.js page -> pdfplumber-compatible words (the risky part)
    bank-rb.js      Raiffeisenbank reader (port of rb_*)
    bank-fio.js     Fio reader (port of fio_*)
    bank-cs.js      Česká spořitelna reader (port of cs_*; the "Česká spořitelna" section of reference/vypisy_pdf_na_gpc.py)
    bank-uc.js      UniCredit Bank reader (port of uc_*; the "UniCredit Bank" section of reference/vypisy_pdf_na_gpc.py)
    bank-kb.js      Komerční banka reader (port of kb_*; the "Komerční banka" section of reference/vypisy_pdf_na_gpc.py)
    banks.js        BANKS registry + detectBanks
    cp1250.js       Windows-1250 encoder
    gpc.js          074/075 line writer, file bytes
    convert.js      batch pipeline: sort, detect, parse, duplicates, totals check, GPC
  src/ui/
    app.js          DOM wiring
    download.js     Blob download, ZIP, name de-duplication
  vendor/
    pdfjs/pdf.min.mjs  pdfjs/pdf.worker.min.mjs  pdfjs/LICENSE
    fflate/fflate.js   fflate/LICENSE
    README.md       versions, source tarballs, sha256
tests/              node --test (helpers.js + *.test.js)
tools/              vendor.sh, dump_words.py
reference/          vypisy_pdf_na_gpc.py (do not edit except decision D1)
docs/ARCHITECTURE.md
.github/workflows/pages.yml
package.json  README.md  LICENSE  .gitignore
```

### Data shapes

```js
// Word: one pdfplumber word, upright only. Coordinates in PDF points, top measured from page top.
{ text: string, x0: number, x1: number, top: number }
// PageWords: one page
{ width: number, height: number, words: Word[] }          // words in pdfplumber order
// PWord: Word + { y: number, col?: number }               // y = pageIndex*10000 + top
// Line
{ y: number, words: PWord[], text: string }                // text = words joined by " "
// Date3 (never use JS Date for statement dates)
{ y: number, m: number, d: number }
// Header. All money = integer haléře/cents (Number, exact).
{ account: "1234567890/2010", currency: "CZK", name: string,
  opening: int, closing: int,          // signed
  credit: int, debit: int,             // >= 0
  number: int, dateFrom: Date3, dateTo: Date3,
  countDebit?: int, countCredit?: int,   // Česká spořitelna, UniCredit Bank and Komerční banka, when the statement prints its item count
  columns?: number[],    // UniCredit Bank: table head Příjmy.x0, Výdaje.x0, Výdaje.x1; Komerční banka: [VS.x1]
  km?: true,             // Komerční banka: write the GPC in KB's own "KM" dialect (gpc.js)
  iban?: string }        // Komerční banka, when page 1 has "IBAN:": its first 8 characters (country, check, bank code)
// Txn
{ posted: Date3, valuta: Date3, amount: int /*signed*/, currency: string, fee: string,
  account: string /* "" | "123-456/0100" | IBAN */, vs: string, ks: string, ss: string,
  code: string, desc: string }
// Result (one per input PDF, in processing order)
{ name: string, status: "ok" | "skip" | "error", message: string,
  bank?: string, outName?: string, bytes?: Uint8Array, notes?: string[], count?: number,
  missingValue?: true }                                  // skip from parse(): a required header value was not found
```

### Exports (exact)

```js
// errors.js
export class SkipError extends Error {}

// text.js
export const DATE_RE, DOMESTIC_RE;            // same patterns as Python
export const NUM;                             // string source: "(-?\\d[\\d \\u00a0]*[.,]\\d{2})"
export const IBAN_LENGTHS;
export function toHal(s);                     // to_dec -> integer haléře; "-15 000.00" -> -1500000, "12 345,67" -> 1234567
export function toDate(s);                    // -> Date3, throws Error on no match / impossible date
export function prevDay(d);                   // Date3 - 1 day (pure arithmetic, leap years)
export function fmtDate(d);                   // "01.02.2025"
export function linesOf(words, tol = 2.0);    // -> Line[]
export function pageWords(page, offset = 0);  // PageWords -> PWord[] (adds y; see D1)
export function colText(row, col);
export function tableWords(pages, layoutFn);  // -> Line[]; layoutFn(lines) -> null | [top, bottomOrNull, bounds]
export function findValue(re, text, what);    // RegExp match or throw SkipError("nenašel jsem v PDF údaj: " + what)
export function accountComplete(acc);
export function cmpStr(a, b);                 // code-point order, returns -1/0/1

// pdf-loader.js
export async function loadPages(bytes /*Uint8Array*/, { fileDescents = true } = {}); // -> PageWords[]; destroys the document
// pywords.js
export async function extractPageWords(pdfjs, page, box); // box: { mediaBox, rotate, descentOf? } -> PageWords
export function charsToWords(chars, xTol = 1.5, yTol = 3); // pure; chars: {text,x0,x1,top,upright}[] -> Word[]

// bank-rb.js / bank-fio.js / bank-cs.js / bank-uc.js / bank-kb.js
export function parseRb(pages);    // PageWords[] -> { header, txns }
export function parseFio(pages);
export function parseCs(pages);
export function parseUc(pages);
export function parseKb(pages);
// banks.js
export const BANKS;                // [{ name: "Raiffeisenbank", marks: [...], parse }, { name: "Fio banka", ... }, { name: "Česká spořitelna", ... }, { name: "UniCredit Bank", ... }, { name: "Komerční banka", ... }]
export function detectBanks(page0); // -> [{ name, parse }, ...]: every bank whose mark is on page 1, in BANKS order; none -> throw SkipError

// cp1250.js
export function encodeCp1250(s);   // -> Uint8Array, one byte per code point, unmappable -> 0x3F
// gpc.js
export const CURRENCY_CODES;
export function acc16(account); export function counterAccount(account); // -> [counter16, bank4]
export function ddmmyy(d); export function fit(s, n); export function cents(x); export function digits(s, n);
export function money(x);          // int haléře -> "1 234.56" / "-1 234.56"
export const KM_ORDER; export function kmAccount(account16); // KB internal account format (h.km)
export function gpcHeader(h, debit, credit); export function gpcItem(h, t);   // 128-char strings
export function gpcFile(h, txns, debit, credit);  // -> Uint8Array (lines joined "\r\n" + final "\r\n", cp1250)

// convert.js
export function sortKey(name);     // -> [baseLower, isCopy(bool), stemLower]
export function outNameFor(name);  // last extension replaced by ".gpc"
export function isPdfName(name);   // suffix (pathlib rule) is ".pdf", case-insensitive; a bare ".pdf" is not a PDF
export function convertPages(name, pages, seen /*Map*/);  // -> Result (throws nothing)
export async function convertBatch(files /*{name, bytes}[]*/, loadPagesFn = loadPages, onResult = null); // -> Result[]
export function summary(results);  // "Hotovo. Převedeno: 7, přeskočeno: 1, chyby: 0."

// download.js
export function uniqueNames(names);            // "a.gpc","a.gpc" -> "a.gpc","a (2).gpc"
export function makeZip(files /*{name, bytes}[]*/);  // -> Uint8Array (fflate zipSync, level 0)
export function zipName(date = new Date());    // "gpc-vypisy-2026-11-27.zip" (local date)
export function downloadBytes(name, bytes, mime = "application/octet-stream");
```

`convertBatch`: keep names passing `isPdfName`, sort with `sortKey` (tuple compare:
`cmpStr`, then `false < true`, then `cmpStr`), process sequentially with one `seen` map, call
`onResult(result, index, total)` after each file. `loadPagesFn` is injectable so tests can feed
`words.json` without pdf.js. A rejected `loadPagesFn` → `status "error"`, message
`"PDF se nepodařilo přečíst: " + e.message`.

`convertPages` = Python `convert()` after the PDF is open: `detectBanks(pages[0])` → `parse(pages)` of each
candidate in turn → duplicate check → totals check → `gpcFile`. A statement of one bank prints names and BIC
codes of other banks next to payments, so page 1 can carry several marks: a `SkipError` from a candidate's
`parse` moves on to the next candidate, any other exception is final (not swallowed, later candidates are not
tried); when every candidate skips, the **first** candidate's `SkipError` is reported (`missingValue: true`).
`bank` (duplicate key, `notes[0]`, `result.bank`) is the candidate that parsed. `SkipError` → `"skip"`, any
other exception → `"error"` with `e.message`. Keep the Python order: **the duplicate key is recorded before
the totals check.** Duplicate key: `[bank, account, currency, number, y-m-d, y-m-d].join("|")`.

Message texts (must match the Python strings):

| case | text |
|---|---|
| ok `message` | `` `${name} → ${outName}  (${notes.join(", ")})` `` (two spaces before `(`) |
| `notes` | bank, `` `${n} pohybů` ``, currency, `` `výpis č. ${number}` ``, `` `${fmtDate(from)}–${fmtDate(to)}` ``, `` `zůstatek ${money(opening)} → ${money(closing)}` ``, and if any txn has `fee`: `` `POZOR: u ${k} pohybů je vyplněn sloupec Poplatek, zkontrolujte` `` |
| duplicate | `` `stejný výpis jako ${firstName} (duplicitní soubor)` `` |
| unknown bank | `není to výpis z podporované banky (Raiffeisenbank, Fio banka, Česká spořitelna, UniCredit Bank, Komerční banka)` |
| no words on the first page (scan), skip | `PDF neobsahuje žádný text, pravděpodobně jde o sken.` (JS only) |
| pdf.js `PasswordException` (matched by `error.name`), error | `PDF se nepodařilo přečíst: soubor je chráněný heslem, nejdřív ho uložte bez hesla.` (JS only) |
| pdf.js `InvalidPDFException` (matched by `error.name`), error | `PDF se nepodařilo přečíst: soubor je poškozený nebo to není PDF.` (JS only) |
| check failed | `` `načtené pohyby nesedí s výpisem (${problems.join("; ")}), soubor .gpc nevytvořen. Načteno pohybů: ${n}` `` with problems `` `výdaje ${money(debit)} místo ${money(h.debit)}` ``, `` `příjmy ${money(credit)} místo ${money(h.credit)}` ``, `konečný zůstatek nesedí`, `` `počet pohybů ${nDebit} výdajů a ${nCredit} příjmů místo ${h.countDebit} a ${h.countCredit}` `` (only when `h.countDebit` is set; `nCredit` = all items minus debits), `` `pohyby v jiné měně než účet: ${codes.join(", ")}` `` |
| ČS reader, error | `` `pohyb č. ${seq}: nečekaná poloha symbolu na výpisu` ``, `` `pohyb č. ${seq}: symbol delší než 4 číslice v řádku konstantního symbolu` ``, `` `pohyb č. ${seq}: pokračuje na další straně, to převodník neumí` `` |
| UC reader, error | `` `pohyb č. ${seq}: nenašel jsem částku` ``, `` `pohyb č. ${seq}: částka je v nečekaném sloupci` ``, `` `pohyb č. ${seq}: nečekaný text ve sloupci Valuta` ``, `` `pohyb č. ${seq}: symbol delší než 10 číslic` ``, `` `pohyb č. ${seq}: pokračuje na další straně, to převodník neumí` ``, `` `pohyb č. ${seq}: nečekané rozložení sloupce Datum` ``, `` `pohyb č. ${seq}: stejný symbol je na výpisu dvakrát s různou hodnotou` ``, `` `pohyb č. ${seq}: konstantní symbol delší než 4 číslice` `` |
| KB reader, error | `` `pohyb č. ${seq}: nečekané rozložení sloupce Datum` ``, `` `pohyb č. ${seq}: pokračuje na další straně, to převodník neumí` ``, `` `pohyb č. ${seq}: nenašel jsem částku` ``, `` `pohyb č. ${seq}: nečekaný text ve sloupci Datum` ``, `` `pohyb č. ${seq}: nečekaná poloha symbolu na výpisu` `` (also a non-digit word ending at the symbol edge), `` `pohyb č. ${seq}: symbol delší než 10 číslic` `` |
| KB reader, skip | `nenašel jsem v PDF údaj: tabulka pohybů` (no table head with `VS` and `Popis` on page 1), `nenašel jsem v PDF údaj: Obraty na účtu` (recap turnover line missing or unreadable), and `nenašel jsem v PDF údaj: ` + `Za období` / `k účtu` / `měna` / `Počáteční zůstatek` / `Konečný zůstatek` / `Číslo výpisu` |

### Python → JS porting rules (text.js, bank-*.js, gpc.js, convert.js)

Port function by function, same order of operations, same constants. Traps:

| Python | JS |
|---|---|
| `re.match(p, s)` | anchor with `^`. `re.fullmatch` → `^(?:p)$`. `re.search` → unanchored. Never the `m`/`g` flags unless needed. |
| `\b` (Unicode-aware) | **do not use `\b`**. Write `(?<![\p{L}\p{N}_])` / `(?![\p{L}\p{N}_])` with the `u` flag, e.g. the `VS|KS|SS` patterns. |
| `\d`, `.isdigit()` | ASCII `[0-9]` (statements contain ASCII digits only; documented deviation). |
| `s[:1].isalpha()` | `/^\p{L}/u` |
| `Decimal` | integer haléře. `toHal`: strip spaces and U+00A0, `,`→`.`, split sign / integer / 2 decimals, `sign*(int*100+dec)`. No `parseFloat`, no float sums. |
| `sorted(..., key=(y, x0))`, `list.sort` | `Array.prototype.sort` with explicit comparator (stable in all targets). Never default `.sort()`. |
| `min(a, key=f)` | first minimal element. `min((d1,"VS"),(d2,"KS"),(d3,"SS"))[1]`: on equal distance the alphabetically smaller label wins (KS < SS < VS). |
| `rest.pop(0)` / `str.rpartition("-")` / `str.split(None, 1)` | `shift()` / last-index split / split on first whitespace run after trimming left. |
| `s[:n].ljust(n)`, `zfill`, `[-n:]` | work on **code points** (`Array.from(s)`), pad with `" "` / `"0"`. `digits(s, n)` = `zfill(n)` then last `n`. |
| `datetime.date`, `timedelta(days=1)`, `strftime("%d%m%y")` | `Date3`, `prevDay`, zero-padded manual formatting. No `Date` objects, no time zones. |
| `"{:,.2f}".replace(",", " ")` | `money()`: sign, integer part grouped by 3 with spaces, `.`, 2 digits. |
| `open(..., encoding="cp1250", errors="replace")` | `encodeCp1250` (§ below). |
| `raise Skip` / other exceptions | `SkipError` / plain `Error`. Where Python would raise `IndexError`/`AttributeError` (no date word, regex did not match), throw `Error` explicitly instead of reading `undefined`. |
| `x.lower()` in `sort_key` | `toLowerCase()`; compare with `cmpStr`. |
| float thresholds (`<= 2.0`, `r1 + 2`, `r2 - 1.5`, `abs(...) <= 3`, `x0 - 3`, `- 70`, `* 0.55`, `* 0.5`) | identical literals and operators; JS numbers are the same IEEE doubles. |

`detect_banks` uses `page.extract_text()` in Python. JS: `linesOf(pageWords(pages[0])).map(l => l.text).join("\n")`
and the same `marks` substring test (all marks survive word joining on the known layouts).

**cp1250.js**: hard-code the 128-character table for bytes 0x80–0xFF, generated once with
`python3 -c "print(repr(bytes(range(128,256)).decode('cp1250', errors='replace')))"` (the five undefined bytes
0x81 0x83 0x88 0x90 0x98 come out as U+FFFD and must not be encodable). Encoder: code point < 0x80 → itself;
found in table → 0x80 + index; otherwise (including U+FFFD) → 0x3F. Iterate by code point.

**gpc.js**: 1:1 port of `acc16`, `counter_account`, `ddmmyy`, `fit`, `cents`, `digits`, `gpc_header`,
`gpc_item`, `KM_ORDER`/`km_account` (`kmAccount`). Every line must be exactly 128 code points, else throw
`Error`. Unknown currency → `"0000"`.

**KM dialect** (`h.km`, set by the Komerční banka reader only). The accounting program's Komerční banka import
accepts only files written the way KB itself writes them ("KM" format), so KB statements are written in that
dialect; the other four banks are unchanged byte for byte. Differences:
- account numbers in KB's internal format: the 16 digits N1..N16 of the usual field (prefix 6 + number 10)
  in the order `KM_ORDER` = N16 N14 N15 N12 N7 N8 N9 N10 N11 N13 N1 N2 N3 N4 N5 N6 (check values from KB's
  format description: `5000052267180257` → `7258226710500005`, `0000001107340237` → `7234110730000000`).
  074: the own account; 075: the own and the counter account (a zero counter account stays zero);
- 074, last 14 characters: `h.iban + "MB" + 4 spaces` when the statement has an IBAN, else 14 spaces as usual;
- 075, the 4 characters before the posting date: data kind `"1001"` (CZK) / `"2001"` (any other currency)
  instead of the currency code.
The duplicate key, totals, counts and all texts use the plain account and do not change. `kmAccount` picks
16 code points by index (Python `account16[i - 1]`), so with `km` an own field longer than 16 (a prefix over
6 or a number over 10 digits) is cut instead of failing the 128-character check, as in the Python.

## 2. Word extraction (pywords.js) and test harness

The parsers depend on pdfplumber's exact word model, so pywords.js **emulates pdfminer chars + pdfplumber
`extract_words(x_tolerance=1.5)`** from pdf.js glyph data. `getTextContent()` items are not enough: they give
one box per cell, not per word. Validated reference implementation: Appendix A.

### 2.1 Chars from the operator list

Per page: `ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })` (pdfminer
ignores annotation appearances) and `styles = (await page.getTextContent({ disableNormalization: true })).styles`
(pdf.js's font `descent`, used only when the file gives none, §2.3).

Interpret `ol.fnArray/argsArray` with this state (all of it saved/restored as one object by `save`/`restore`):
`ctm`, `tm`, `x`, `y`, `lineX`, `lineY`, `charSpacing`, `wordSpacing`, `hScale` (=1), `leading`, `rise`,
`fontName`, `fontSize`, `fontDir` (±1), `fm0` (= `fontMatrix[0]`, default 0.001).
Matrices are `[a,b,c,d,e,f]`, row-vector convention: `apply(m,x,y) = [x*a+y*c+e, x*b+y*d+f]`,
`mul(m,n)` = "m then n".

| op | effect |
|---|---|
| `save` / `restore` | push clone / pop |
| `transform(m)` | `ctm = mul(m, ctm)` |
| `paintFormXObjectBegin(matrix, bbox)` / `…End` | push; if matrix: `ctm = mul(matrix, ctm)` / pop |
| `beginText` | `tm = identity; x = y = lineX = lineY = 0` |
| `setTextMatrix(m)` | `tm = m; x = y = lineX = lineY = 0` |
| `moveText(dx,dy)` | `x = lineX += dx; y = lineY += dy` |
| `setLeadingMoveText(dx,dy)` | `leading = -dy`, then `moveText` |
| `setLeading(l)` | `leading = -l` |
| `nextLine` | `moveText(0, leading)` |
| `setCharSpacing` / `setWordSpacing` / `setTextRise` | store |
| `setHScale(v)` | `hScale = v / 100` |
| `setFont(name, size)` | `fontName = name; fontSize = abs(size); fontDir = size < 0 ? -1 : 1; fm0 = commonObjs.get(name).fontMatrix?.[0] ?? 0.001` |
| `showText(glyphs)` / `showSpacedText` | see below |
| `nextLineShowText(g)` | `nextLine`, show |
| `nextLineSetSpacingShowText(ws, cs, g)` | set both, `nextLine`, show |

Matrix arguments arrive as 6 separate numbers **or** as one array-like (`argsArray[i][0]` is a typed array
in 6.x for `setTextMatrix` and the form matrix): normalise with a helper. Ignore every other op.

`show(glyphs)`: `M = mul(tm, ctm)`, `hs = hScale * fontDir`, `desc = descent(fontName) * fontSize` (descent: the
file value from `box.descentOf(font)`, else `styles[fontName].descent`, else 0 when not a finite number),
`upright = M[0]*M[3]*hScale > 0 && M[1]*M[2] <= 0`, `xo = 0`. For each element:
- number `n` (TJ adjustment): `xo -= n * fontSize / 1000`
- glyph `g`: `w = g.width * fontSize * fm0`;
  `p0 = apply(M, x + xo*hs, y + rise + desc)`, `p1 = apply(M, x + (xo+w)*hs, y + rise + desc + fontSize)`;
  char = `{ text: g.unicode, x0: min(p0x,p1x) - view[0], x1: max(p0x,p1x) - view[0], top: view[3] - max(p0y,p1y), upright }`;
  `xo += w + ((g.isSpace ? wordSpacing : 0) + charSpacing) * fontDir`

then `x += xo * hs`. `view = page.view`; `PageWords.width = view[2]-view[0]`, `height = view[3]-view[1]`.
Fonts with `vertical === true`: mark chars `upright = false`.

### 2.2 Chars → words (pdfplumber `WordExtractor`, defaults + `x_tolerance=1.5`, `y_tolerance=3`)

1. Split chars, in content-stream order, into runs of consecutive equal `upright` (`itertools.groupby`).
   Runs with `upright === false` produce no words (the parsers drop rotated text anyway).
2. Per upright run, cluster into lines by `top`: sort the **distinct** tops; a new cluster starts when
   `top > previousTop + 3` (chained, compares with the previous value, not the cluster start). Emit clusters
   in ascending order; inside a cluster keep stream order, then stable-sort by `x0`.
3. Walk the line. A char whose text is non-empty and all-whitespace per Python `str.isspace()`
   (`[\t\n\v\f\r\x1c-\x1f \x85\xa0  -     　]`) ends the current word
   and is discarded. Otherwise a new word starts when, against the **previous char of the word**:
   `c.x0 < p.x0 || c.x0 > p.x1 + 1.5 || abs(c.top - p.top) > 3`.
4. Word = `{ text: chars' text joined (ligatures ﬀ ﬃ ﬄ ﬁ ﬂ ﬆ ﬅ expanded to ff ffi ffl fi fl st st), x0: min x0, x1: max x1, top: min top }`.

### 2.3 pdf-loader.js

```js
import * as pdfjs from "../../vendor/pdfjs/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
```

The same two lines work in the browser (real module worker) and in Node (pdf.js falls back to importing the
worker file in-process). `getDocument({ data: bytes.slice(), disableFontFace: true, useSystemFonts: false,
isEvalSupported: false, useWorkerFetch: false, verbosity: 0 })`; never set `cMapUrl`, `standardFontDataUrl`
or `wasmUrl` (no fetches). Pages sequentially 1..n, then `await loadingTask.destroy()`.

Two things are read from the PDF bytes themselves by a small strict object reader (`PageBoxes`: every
`N G obj`, Flate object streams, all versions of an object must agree):
- **Page box**: the raw `/MediaBox` and `/Rotate` (inherited), checked against pdf.js's `view`/`rotate`;
  anything unreadable or inconsistent throws (CHYBA).
- **Font descent** (`fontDescents(pageRef)` → `descentOf(fontObject)`, passed to pywords.js in the box).
  pdf.js replaces the descriptor's /Descent with the embedded font's hhea metrics; pdfminer does not.
  For the page's /Resources (inherited through the page tree) and the resources of the form XObjects
  reachable from them, each font gives `{ names, composite, descent }`, as pdfminer.six reads it:
  Type0 → DescendantFonts[0]; Type1/MMType1/TrueType whose BaseFont is in pdfminer's FONT_METRICS →
  its built-in Descent (Courier −194, Helvetica/Arial −207, Times −217, Symbol/ZapfDingbats 0);
  otherwise the FontDescriptor's /Descent (not a number → 0, positive → negated), × 0.001.
  A pdf.js font matches a resource font when `composite` agrees and its `name` is the BaseFont, its
  normalised form (`,`/`_` → `-`) or the descriptor's FontName. The file value is used only when there is
  at least one match and all matches give the same number; otherwise, and for Type3 fonts, fonts without a
  descriptor (non-standard names), fonts whose versions disagree (incremental update) or that sit in an object
  stream the reader cannot unpack, pdf.js's value stays. An unreadable font entry is skipped (the other fonts
  keep their file value); an unreadable page or resource dictionary disables the lookup for the page. It never
  throws.
  `loadPages(bytes, { fileDescents: false })` turns it off (tests compare both paths).
Node prints three harmless `Warning:` lines at import (canvas / DOMMatrix / Path2D polyfills).

### 2.4 Vendoring (tools/vendor.sh, idempotent)

```
npm pack pdfjs-dist@6.5.438   -> package/legacy/build/pdf.min.mjs, pdf.worker.min.mjs, package/LICENSE -> site/vendor/pdfjs/
npm pack fflate@0.8.3         -> package/esm/browser.js -> site/vendor/fflate/fflate.js, package/LICENSE
```

Legacy build on purpose (older browsers, and it is the build that runs in Node). Expected sha256:
`pdf.min.mjs` `522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42`,
`pdf.worker.min.mjs` `b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31`.
The script works in a temp dir, verifies the hashes, and writes `site/vendor/README.md`.

### 2.5 Test harness (`node --test "tests/*.test.js"`, the command of `npm test`; a bare `tests/` fails on Node 22)

- `tests/helpers.js`: `DATA = <repo>/test-data`, `hasPdfs`, `hasWords`, `hasExpected`, readers. Every test that
  needs real data is declared `test(name, { skip: !hasX && "test-data chybí" }, fn)`, so CI (no test-data) is green.
- `tools/dump_words.py <pdfDir> <out.json>`: pdfplumber dump → `test-data/words.json`,
  `{ [pdfName]: [{ width, height, words: [{text,x0,x1,top}] }] }`, upright words only, pdfplumber order, unrounded floats.
- `words.test.js` (real pdf.js → words vs `words.json`): per page same count, same texts in the same order,
  `|Δx0|, |Δx1|, |Δtop| ≤ 1e-4` (measured: 3e-5 and 5e-6; losing the file descent fails it for Fio and UniCredit).
- `golden.test.js` (no pdf.js): `convertBatch` with `loadPagesFn = name => words.json[name]` → every
  `expected/<stem>.gpc` byte-identical; `… (1).pdf` is `"skip"` with the duplicate message naming the original;
  processing order equals the Python order.
- `e2e.test.js` (the acceptance test): same assertions with the real `loadPages` on the PDF bytes.
- Synthetic unit tests (always run, invented data): `cp1250`, `gpc`, `text`, `convert` (sortKey order,
  duplicate, totals mismatch, unknown bank, D1), `charsToWords`, `zip`.

## 3. UI behaviour

One page, Czech (`<html lang="cs">`), system font stack, light, sober; no framework, no external assets.

- **Header**: `Převod bankovních výpisů z PDF do GPC`; under it `Raiffeisenbank, Fio banka, Česká spořitelna, UniCredit Bank a Komerční banka. Soubory se
  zpracují jen ve vašem prohlížeči, nikam se neodesílají.`
- **Drop zone**: `Přetáhněte sem PDF výpisy` + button `Vybrat soubory…` (hidden `<input type=file multiple
  accept=".pdf,application/pdf">`; the button is the keyboard path). Highlight on dragover; prevent the browser
  from opening a file dropped anywhere on the page.
- **Batch (one-shot)**: a batch is the files of one drop or one selection. Nothing carries over to the next
  batch: no accumulated list, no re-conversion of earlier files. The PDFs of a batch go to **one** `convertBatch`
  call, so ordering and duplicate detection cover that batch only. Non-PDF files of the batch are only counted, in
  the note `Vynecháno souborů, které nejsou PDF: N`. A drop with no PDF at all leaves the page in START and shows
  the note. `isPdfName` decides what is a PDF (a bare `.pdf` is not).
- **States** (one page, exactly one of them):
  - START: the drop zone (`Přetáhněte sem PDF výpisy`, button `Vybrat soubory…`) and nothing else besides header,
    help and footer (plus the note after a drop without PDF).
  - CONVERTING: starts with a drop or selection that has at least one PDF. The drop zone is hidden (not only
    disabled). Progress line `Převádím… 2 / 5`, updated after each file via `onResult`. Drops are ignored.
  - DONE: summary line, warning banner when applicable, results table of this batch, `Stáhnout vše (ZIP)` when
    two or more files are OK, and `Převést další soubory`. The drop zone stays hidden and drops are ignored until
    `Převést další soubory` is pressed.
  - `Převést další soubory` clears the batch and returns to START; focus goes to `Vybrat soubory…`.
  - Focus moves to the summary line when the page enters CONVERTING and DONE (the summary line has no ring; it is
    not a control). The summary line is the polite live region for progress and completion.
- **Drops in every state**: `dragover` and `drop` are prevented at `document` level, so a dropped PDF never opens
  in the browser. Only START accepts files: on the drop zone, with `dropEffect` `copy`; everywhere else the
  drop is ignored.
- **Results table** (`Soubor | Stav | Podrobnosti | Stáhnout`), rows in processing order:
  - `OK` (green badge): details = `notes.join(" · ")`; button `Stáhnout .gpc`.
  - `PŘESKOČENO` (grey badge): details = message. `CHYBA` (red badge): details = message.
  - Badges carry text, never colour alone.
- **Summary** (`aria-live="polite"`): `summary(results)`. If any CHYBA or a result with `missingValue`:
  `U některých výpisů nesedí kontrola, nešlo je přečíst nebo jim v PDF chybí potřebný údaj.
  Soubor .gpc pro ně nevznikl, zpracujte je ručně.`
- **Startup notice**: `<p id="startup-notice">` in `index.html` is visible by default (JavaScript did not start:
  update the browser to current Chrome, Edge, Firefox or Safari). `app.js` hides it as its first action.
- **Downloads**: each OK row has its own `Stáhnout .gpc` button (single file named `outName`). With two or
  more OK files, `Stáhnout vše (ZIP)` is the primary action and the row buttons are secondary. With exactly one OK
  file, its row button is the primary action and there is no ZIP. ZIP → `zipName()` containing all OK files of the
  batch at the root, names passed through `uniqueNames`. Downloads use `URL.createObjectURL` + temporary
  `<a download>`, revoked afterwards.
- **Help** (`<details>`, `Poznámky`): description max. 20 characters; foreign IBAN and card payments have
  zeros as counter-account; file encoding Windows-1250; a statement saved twice is converted once; when the
  totals do not match no file is produced. Česká spořitelna, UniCredit Bank and Komerční banka notes: no transaction ID, so the document number is
  year, statement number and item order (`"{:02d}{:03d}{:04d}"` of end-date year % 100, number % 1000, order);
  item count checked when the statement prints it; Česká spořitelna only, card and ATM payments: description is place and merchant,
  value date is the transaction date; a symbol longer than 4 digits in the constant-symbol row is the specific
  symbol (ČS drops empty rows), a short specific symbol on a transfer without a constant symbol cannot be told
  apart and is stored as the constant symbol; a transaction whose rows continue on the next page is CHYBA.
- **UniCredit Bank reader** (`bank-uc.js`, port of `uc_*`; rules from the "UniCredit Bank" section of the Python reference):
  - **Detection**: marks `BACXCZPP` and `UniCredit Bank Czech Republic and Slovakia`, tested after the other three banks.
  - **Header** (page 1, lines above the table line `Datum Valuta Transakce Příjmy Výdaje`, clustered with tolerance 3.0 because values sit up to 2.4 pt below the first word of their line): account from the IBAN (prefix, number, bank code), name = first line of the address block on the right, statement number from `Číslo výpisu / rok`, period from `Období výpisu`, currency from `Měna`, totals `Příjmy` and `Výdaje`, balances, and the optional item counts `Počet kreditních obratů` and `Počet debetních obratů`. Amounts use `.` as thousands separator and `,` as decimal mark.
  - **Table**: columns Datum | Valuta | everything else. A transaction starts at each date in the Datum column and owns all words from 3 pt above that date up to the next date. The table ends at the `Konečný zůstatek` row; the page footer starts at the line `UniCredit Bank Czech Republic and Slovakia`.
  - **Amounts**: read on the first row by their right edge. Credit if the edge is left of the `Výdaje` heading, debit otherwise. An edge more than 10 pt past that heading, or a minus sign that contradicts the column (a credit with `-`, a debit without it), is an error.
  - **Value date**: the Valuta column when filled, else the posting date.
  - **Description and counter account**: counter account from `Číslo účtu:`. Description = the counterparty name: for a debit `Příjemce:` first, then `Plátce:`; for a credit `Plátce:` first, then `Příjemce:`; else the first line (transaction type). Card payments (recognised by the masked card number line): description = merchant from the line after the original-amount line, with the terminal id prefix removed; ATM withdrawals (all banks) get the fixed description `Výběr z bankomatu`.
  - **Symbols**: `VS`, `KS`, `SS` or the long Czech labels, followed by digits, read only from lines that start with such a label (not followed by a letter); name and message lines are ignored. More than 10 digits is an error; the same symbol twice with different values (compared without leading zeros) is an error, with the same value the first one is kept; a constant symbol longer than 4 digits without its leading zeros is an error. Not searched in card payments. Unverified on real statements, because the samples had no symbols.
  - **Document number**: no transaction ID, so as for Česká spořitelna (2-digit year, 3-digit statement number, 4-digit item order).
  - A transaction whose lines continue on the next page is an error.
- **Komerční banka reader** (`bank-kb.js`, port of `kb_*`; rules from the "Komerční banka" section of the Python reference):
  - **Detection**: mark `SWIFT kód: KOMBCZPP` on page 1, the statement's own header line (last in `BANKS`; see the candidate loop in `convertPages`). The bare BIC `KOMBCZPP`, printed by other banks' statements and invoices next to payments, is not a mark.
  - **Header** (page 1, lines above the table head line `Datum Popis transakce …`): account from `k účtu:`, currency from `měna:`, statement number from `Číslo výpisu:`, period from `Za období:` (the start date has no year: it takes the year of the end date, or the previous year when the period crosses New Year), balances `Počáteční zůstatek` and `Konečný zůstatek`, name = first line of the address block on the right (the line with `ID:` is skipped).
  - **Turnovers and counts**: turnovers from the recap line `Obraty na účtu` and item counts from `Celkový počet transakcí`, found on any page (the first such line counts) and split into the Připsáno and Odepsáno columns by position. Only a line whose first word starts left of the `Popis` heading (`Popis.x0 - 3`) is a recap line: the same words inside a payment message are ignored. The table head on page 1 needs both `VS` and `Popis`. Turnovers are required, counts optional.
  - **Amounts**: one signed amount column; a space as thousands separator, `,` as decimal mark.
  - **Table**: columns from the head words: date | description and identification | counterparty | amount. Symbols sit inside the counterparty column: digit-only words ending at the right edge of the `VS` heading; the amount column starts 10 pt right of that edge. Table rows start 35 pt below the head line; the table ends at `Pokračování na další straně`, `KONEČNÝ ZŮSTATEK` or the page footer.
  - **Transactions**: a transaction starts at a date in the first column that has an amount on the same row. Rows are 9.2 pt apart: row 1 posting date, type, counterparty name, VS, amount; row 2 transaction date (the value date when printed, otherwise the posting date), identification, counter account, KS; row 3 SS. The bank does not drop empty symbol rows. A symbol in another row, two in one row or longer than 10 digits is an error, and so is a counterparty-column word ending at the symbol edge that is not digits only (a name merged with the VS). A KS with more than 4 digits after its leading zeros is not written as KS: it becomes the SS when the SS is empty, otherwise it is dropped (`0000000308` stays a KS).
  - **Counterparty**: the first line that looks like an account (domestic, long internal, or IBAN) ends the name. A long internal account or an incomplete IBAN is not stored as counter account (a foreign IBAN is stored, but the GPC writer writes zeros for it). Card payments (the first line is a masked card number): description = the merchant line below it; ATM withdrawals get `Výběr z bankomatu`.
  - **Description**: the counterparty name, or the transaction type when there is no name or the name equals the account holder's name. Outside card payments, a type containing `bankomat` or `výběr hotovosti platební kartou` gives `Výběr z bankomatu`, and a type containing `výběr hotovosti` is the description itself (the counterparty line holds only the card type); both case-insensitive.
  - **Document number**: no numeric transaction ID, so as for Česká spořitelna (2-digit year, 3-digit statement number, 4-digit item order).
  - A transaction whose rows continue on the next page is an error.
  - **Output in the KM dialect**: the header sets `km: true` and, when page 1 has `IBAN:` followed by a country code and 6 digits, `iban` = those first 8 characters; the GPC writer then writes the file as KB itself does (accounts in KB's internal format, IBAN start + `MB` in the header, data kind `1001`/`2001` instead of the currency code; see **KM dialect** in §1).
- **Footer**: app version (`APP_VERSION` constant), link to the GitHub repository.
- **Accessibility**: real `<button>`s, visible focus, `th scope`, AA contrast, layout usable at 360 px width.
- **Privacy guard** in `index.html`:
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; worker-src 'self';
  style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'">`.
  (A meta CSP does not bind the worker; the worker makes no requests because no fetch URLs are configured.
  WP8 confirms zero network requests after load in DevTools.)
- Must be opened over http(s) (ES modules do not load from `file://`). Local: `python3 -m http.server 8000 -d site`.

## 4. Deployment

- Pages source = **GitHub Actions**; `.github/workflows/pages.yml`: on push to `main` (+ `workflow_dispatch`):
  job `test` (Node 22, `node --test "tests/*.test.js"`) → job `deploy` (`actions/configure-pages`,
  `actions/upload-pages-artifact` with `path: site`, `actions/deploy-pages`); top-level permissions `contents: read`; the
  `deploy` job alone adds `pages: write`, `id-token: write` (`test` needs only `contents: read`). Enable once: `gh api -X POST repos/Jirijancik/gpc-prevodnik/pages -f build_type=workflow`.
- Only `site/` is published; `reference/`, `tests/`, `docs/` are not. `site/.nojekyll` is kept so a switch to
  branch deployment would still serve the files untouched.
- URL `https://jirijancik.github.io/gpc-prevodnik/`: works because every URL is relative and the worker is
  resolved from `import.meta.url`.
- Pages caches for about 10 minutes; after a release colleagues may need one reload.

## 5. Work packages

Waves: **A** = WP1. **B** (parallel after A) = WP2, WP3, WP4, WP6, WP7, WP9. **C** (after WP3 + WP4) = WP5.
**D** (after everything) = WP8. No two packages own the same file.

| # | Label | Owns | Depends on |
|---|---|---|---|
| WP1 | AVERAGE | `package.json`, `tools/vendor.sh`, `tools/dump_words.py`, `site/vendor/**`, `site/.nojekyll`, `tests/helpers.js` | none |
| WP2 | HARD | `site/src/core/pywords.js`, `pdf-loader.js`, `tests/words.test.js`, `tests/charsToWords.test.js` | WP1 |
| WP3 | AVERAGE | `site/src/core/errors.js`, `text.js`, `tests/text.test.js` | WP1 |
| WP4 | AVERAGE | `site/src/core/cp1250.js`, `gpc.js`, `tests/cp1250.test.js`, `tests/gpc.test.js` | WP1 |
| WP5 | HARD | `site/src/core/bank-rb.js`, `bank-fio.js`, `banks.js`, `convert.js`, `tests/golden.test.js`, `tests/convert.test.js` | WP3, WP4 |
| WP6 | AVERAGE | `site/src/ui/download.js`, `tests/zip.test.js` | WP1 |
| WP7 | AVERAGE | `site/index.html`, `site/css/app.css`, `site/src/ui/app.js` | contracts only (§1, §3) |
| WP8 | HARD | `tests/e2e.test.js`, `.github/workflows/pages.yml`; may make minimal fixes in any file | all |
| WP9 | AVERAGE | `README.md` | none |

**WP1 Scaffold.** `package.json` = `{ "name": "gpc-prevodnik", "private": true, "type": "module", "scripts":
{ "test": "node --test \"tests/*.test.js\"", "serve": "python3 -m http.server 8000 -d site" } }`. `vendor.sh` and
`dump_words.py` per §2.4/§2.5; `helpers.js` per §2.5. *Accept:* hashes match; `test-data/words.json` exists with
8 keys; `node --test "tests/*.test.js"` exits 0.

**WP2 Words.** Implement §2.1–2.3 (Appendix A is the validated starting point). *In:* PDF bytes. *Out:*
`PageWords[]`. *Accept:* `words.test.js` green on all 8 PDFs with the §2.5 tolerances, using the vendored
**min** builds; `charsToWords.test.js` covers: space split, gap > 1.5 split, gap ≤ 1.5 merge, backwards x
split, chained line clustering (tops 0, 2.5, 5 = one line), rotated run produces nothing, ligature expansion.

**WP3 Text helpers.** Port `to_dec`, `to_date`, `lines_of`, `page_words` (with D1), `col_text`,
`table_words`, `find_value`, `account_complete`, the constants, plus `prevDay`, `fmtDate`, `cmpStr`.
*Accept:* `text.test.js`: `toHal` on `"0.00"`, `"-0,05"`, `"1 234 567.89"`, NBSP input; `toDate` rejects
`31. 2. 2025`; `prevDay` over month/year/leap boundaries; `linesOf` clustering against the first word of the
line with tol 2.0 and stable x order; `tableWords` column index = count of bounds ≤ x0, page offset 10000,
`top < y < bottom - 1`; `findValue` throws `SkipError`.

**WP4 Encoding + GPC.** §1 cp1250 and gpc. *Accept:* `cp1250.test.js`: all Czech letters, `€` → 0x80,
`„` `“` `–`, unmappable (`ñ`, an emoji, U+FFFD) → `?`, astral char = one `?`;
cross-check the table against `new TextDecoder("windows-1250")` for every byte except the five undefined.
`gpc.test.js`: hand-computed 128-char lines for an invented header and three invented transactions (domestic
with prefix, CZ IBAN, foreign IBAN), negative opening balance, `money()` cases, CRLF + trailing CRLF.

**WP5 Readers + pipeline.** Port `rb_*`, `fio_*`, `BANKS`/`detect_bank`, `convert`, `sort_key`, `main`'s loop
per §1. Works purely on `PageWords[]`; develop against `test-data/words.json`, pdf.js not needed.
*Accept:* `golden.test.js` green (7 files byte-identical, 1 duplicate skip, order); `convert.test.js` with
synthetic `PageWords` built in the test: unknown bank → skip, totals mismatch → error text, duplicate → skip
text, `sortKey` puts `x.pdf` before `x (1).pdf` and orders case-insensitively.

**WP6 Download + ZIP.** §1 signatures; `import { zipSync } from "../../vendor/fflate/fflate.js"`, level 0,
`downloadBytes` is the only function touching the DOM. *Accept:* `zip.test.js`: `makeZip` → `unzipSync`
round-trip incl. a name with Czech letters; `uniqueNames`; `zipName(new Date(2026, 10, 27))`.

**WP7 Page.** §3 exactly, texts verbatim. `app.js` imports only `convertBatch`, `isPdfName`, `summary` from
`../core/convert.js` and `download.js`; reads files with `new Uint8Array(await file.arrayBuffer())`. No inline
scripts or styles (CSP). *Accept:* HTML validates; no `innerHTML` with file-derived text (use `textContent`);
keyboard-only flow works once WP8 runs it.

**WP8 Integration.** `e2e.test.js` (§2.5) green; serve `site/` locally and verify in a browser: mixed drop of
all 19 test PDFs gives 18 OK + 1 PŘESKOČENO, single download and ZIP produce files identical to
`test-data/expected`, a second batch and `Převést další soubory` behave per §3, a non-statement PDF and a corrupt file give
PŘESKOČENO/CHYBA without breaking the batch, console clean under the CSP, zero network requests after load.
Writes `pages.yml`. Reports every fix made outside its own files.

**WP9 README.** Czech user section (what it does, supported banks, link, the notes from §3 help), developer
section (layout, `npm test`, `npm run serve`, how to obtain `test-data` and `words.json`, vendoring, adding a
bank = new `bank-*.js` + entry in `BANKS` + golden files), the privacy statement, the no-real-data rule.

## 6. Risks and their tests

| Risk | Detected by |
|---|---|
| pdf.js glyph positions / text differ from pdfminer on some font (kerning arrays, Type3, CID without ToUnicode) | `words.test.js` per page; on unseen PDFs the totals check turns most misreads into CHYBA |
| A font whose descent the file lookup cannot settle (no descriptor, Type3, two fonts with one name) keeps pdf.js's descent, which can differ from pdfminer's (up to 1.79 pt seen on embedded TrueType) and flip a row decision | `words.test.js` (|Δtop| ≤ 1e-4), `fontdescent.test.js`, `e2e.test.js` + `golden.test.js` |
| pdf.js update changes operator-list shapes or font fields | pinned version + sha256 in `vendor.sh`; `words.test.js` |
| Porting slips (regex anchoring, `\b`, sort stability, tie-breaks, code-point slicing) | `golden.test.js` byte comparison; `text`/`gpc` unit tests |
| Money rounding | integers only; `gpc.test.js`, totals check |
| cp1250 table typo | `cp1250.test.js` cross-check against `TextDecoder` |
| Real data leaks into the public repo | `.gitignore` (`test-data/`, `*.pdf`, `*.gpc`); review step greps the tree for account numbers / names from `test-data` before the first push |
| Minified vendor build behaves differently in Node vs browser | WP2 runs on the min builds; WP8 browser check |
| Stale cache after a release | version in footer; note in README |
| CSP blocks something pdf.js needs | WP8 browser check with console open |

## 7. Decisions for the orchestrator

- **D1 (recommended: yes).** The Python `page_words` drops words with `x0 > 0.95 × page width`. It was meant
  for Raiffeisen's vertical margin text, which the `upright` filter already removes. On Fio it would drop a
  right-aligned credit under 10 Kč (e.g. `5,00`, x0 ≈ 565.4 > 565.25), so that statement would fail the totals
  check. The JS `pageWords` omits this filter; test outputs are unaffected (verified: the only upright words
  beyond the limit in the 8 PDFs are the unused `Kč` column label and one `k`). Patch the Python reference the
  same way so both stay equivalent.
- **D2.** Deploy from `site/` with the Actions workflow (recommended) or serve the repo root from the branch.
- **D3.** Repository licence: MIT (`LICENSE`); vendored pdf.js is Apache-2.0, fflate MIT.
- **D4.** The project root currently contains copied session files with real data (`make_gpc.py` has typed-in
  transactions, plus `pro_ucetni*`, `*.gpc`). Move them out or ignore them before `git init`; `make_gpc.py`
  is **not** covered by the current `.gitignore`.

## Appendix A: validated word-extraction reference

The spike, run against the first 8 test PDFs. WP2 restructured it (pywords.js); the arithmetic stays, except
that the descent now comes from the file when it can (§2.3).

```js
const mul = (m, n) => [m[0]*n[0]+m[1]*n[2], m[0]*n[1]+m[1]*n[3], m[2]*n[0]+m[3]*n[2], m[2]*n[1]+m[3]*n[3],
                       m[4]*n[0]+m[5]*n[2]+n[4], m[4]*n[1]+m[5]*n[3]+n[5]];
const apply = (m, x, y) => [x*m[0]+y*m[2]+m[4], x*m[1]+y*m[3]+m[5]];
const arr6 = a => a.length === 1 ? Array.from({ length: 6 }, (_, i) => a[0][i]) : Array.from(a).slice(0, 6);

async function pageChars(pdfjs, page) {
  const OPS = pdfjs.OPS;
  const ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const { styles } = await page.getTextContent({ disableNormalization: true });
  const view = page.view, stack = [], chars = [];
  let s = { ctm: [1,0,0,1,0,0], tm: [1,0,0,1,0,0], x: 0, y: 0, lineX: 0, lineY: 0,
            cs: 0, ws: 0, hs: 1, leading: 0, rise: 0, font: null, size: 0, dir: 1, fm0: 0.001 };
  const moveText = (dx, dy) => { s.x = s.lineX += dx; s.y = s.lineY += dy; };
  const show = glyphs => {
    const desc = (styles[s.font]?.descent ?? 0) * s.size, M = mul(s.tm, s.ctm), hs = s.hs * s.dir;
    const upright = M[0] * M[3] * s.hs > 0 && M[1] * M[2] <= 0;
    let xo = 0;
    for (const g of glyphs) {
      if (typeof g === "number") { xo -= g * s.size / 1000; continue; }
      const w = g.width * s.size * s.fm0;
      const p0 = apply(M, s.x + xo * hs, s.y + s.rise + desc);
      const p1 = apply(M, s.x + (xo + w) * hs, s.y + s.rise + desc + s.size);
      chars.push({ text: g.unicode, x0: Math.min(p0[0], p1[0]) - view[0], x1: Math.max(p0[0], p1[0]) - view[0],
                   top: view[3] - Math.max(p0[1], p1[1]), upright });
      xo += w + ((g.isSpace ? s.ws : 0) + s.cs) * s.dir;
    }
    s.x += xo * hs;
  };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const a = ol.argsArray[i];
    switch (ol.fnArray[i]) {
      case OPS.save: stack.push({ ...s }); break;
      case OPS.restore: if (stack.length) s = stack.pop(); break;
      case OPS.transform: s.ctm = mul(arr6(a), s.ctm); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...s }); if (a[0]) s.ctm = mul(arr6([a[0]]), s.ctm); break;
      case OPS.paintFormXObjectEnd: if (stack.length) s = stack.pop(); break;
      case OPS.beginText: s.tm = [1,0,0,1,0,0]; s.x = s.y = s.lineX = s.lineY = 0; break;
      case OPS.setTextMatrix: s.tm = arr6(a); s.x = s.y = s.lineX = s.lineY = 0; break;
      case OPS.moveText: moveText(a[0], a[1]); break;
      case OPS.setLeadingMoveText: s.leading = -a[1]; moveText(a[0], a[1]); break;
      case OPS.setLeading: s.leading = -a[0]; break;
      case OPS.nextLine: moveText(0, s.leading); break;
      case OPS.setCharSpacing: s.cs = a[0]; break;
      case OPS.setWordSpacing: s.ws = a[0]; break;
      case OPS.setHScale: s.hs = a[0] / 100; break;
      case OPS.setTextRise: s.rise = a[0]; break;
      case OPS.setFont: s.font = a[0]; s.size = Math.abs(a[1]); s.dir = a[1] < 0 ? -1 : 1;
                        s.fm0 = page.commonObjs.get(a[0]).fontMatrix?.[0] ?? 0.001; break;
      case OPS.showText: case OPS.showSpacedText: show(a[0]); break;
      case OPS.nextLineShowText: moveText(0, s.leading); show(a[0]); break;
      case OPS.nextLineSetSpacingShowText: s.ws = a[0]; s.cs = a[1]; moveText(0, s.leading); show(a[2]); break;
    }
  }
  return chars;
}
```

`charsToWords` follows §2.2 literally (the spike's version: groupby `upright` → distinct-top chained
clustering → stable x sort → split on whitespace char / `x0 < p.x0` / `x0 > p.x1 + 1.5` / `|Δtop| > 3`).

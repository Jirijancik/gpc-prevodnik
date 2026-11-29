// pdf.js page -> pdfplumber-compatible words (docs/ARCHITECTURE.md §2.1, §2.2, Appendix A).
//
// The bank readers were written against pdfplumber's `page.extract_words(x_tolerance=1.5)`, so this module
// emulates pdfminer's chars (one box per glyph, built from the content stream) and then pdfplumber's
// WordExtractor with its defaults. getTextContent() items are not usable: they give one box per text run,
// not per glyph. Runs unchanged in the browser and in Node: no DOM, no Node built-ins.
//
// The arithmetic follows pdfminer.six 20251107 (pdfinterp.py, pdfdevice.py, layout.py LTChar) and
// pdfplumber 0.11.8 (page.py) operation by operation, including their quirks:
// - character spacing (Tc) goes BEFORE a glyph, never before the first glyph of a text-showing operator
//   unless a TJ number came first, and never after the last glyph (render_string_horizontal);
// - word spacing (Tw) only after char code 32 of a simple font, never for a composite (Type0) font;
// - `aw ac (s) "` sets Tw and Tc and shows the string WITHOUT moving to the next line (do__w). pdf.js turns
//   `"` into nextLine, setWordSpacing, setCharSpacing, showText, the same ops as `T* aw Tw ac Tc (s) Tj`,
//   so that sequence is refused (pdfminer treats the two differently);
// - text is placed with the DEVICE ctm, which a form XObject leaves set to its own last ctm until the next
//   cm or Q that restores something in the outer content (PDFTextDevice.render_string uses device.ctm);
// - restores pdf.js appends to close unbalanced q (args []) are not in the file and are ignored;
// - `tx ty TD` sets the leading to ty, so a later T* moves by +ty (do_TD);
// - a form XObject starts with a fresh text state (no font, Tc = Tw = 0, ...) and its own q/Q stack;
// - text shown before any Tf produces no chars;
// - coordinates are measured against the raw /MediaBox with the page /Rotate applied (process_page), then
//   shifted the way pdfplumber's Page.process_object does (#1181), so width, height, x0 and top match
//   pdfplumber even when a /CropBox differs or the MediaBox origin is not (0, 0).
// What cannot be reproduced throws (the file becomes CHYBA): vertical fonts, unexpected glyph data.

import { PY_WS } from "./text.js";

const IDENTITY = [1, 0, 0, 1, 0, 0];

// Row-vector matrices [a, b, c, d, e, f]. mul(m, n) = "m then n" = pdfminer mult_matrix(m, n).
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
// pdfminer translate_matrix(m, (x, y)): the origin moved to (x, y) in m's own coordinates.
const translate = (m, x, y) => [m[0], m[1], m[2], m[3], x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
// pdfminer apply_matrix_pt
const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// Matrix operands arrive as 6 numbers or as one array-like (a typed array in pdf.js 6).
function arr6(a) {
  const src = a.length === 1 && a[0] != null && typeof a[0] === "object" ? a[0] : a;
  return Array.from({ length: 6 }, (_, i) => Number(src[i]));
}

// pdfplumber page geometry from the page's raw /MediaBox (4 numbers as written) and /Rotate.
// ctm: pdfminer PDFPageInterpreter.process_page; width/height/xShift/topShift: pdfplumber Page.__init__
// (_normalize_box, _invert_box) and Page.process_object.
export function pageGeometry(mediaBox, rotate) {
  const [r0, r1, r2, r3] = mediaBox;
  const rot = ((rotate % 360) + 360) % 360;
  let ctm;
  if (rot === 90) ctm = [0, -1, 1, 0, -r1, r2];
  else if (rot === 180) ctm = [-1, 0, 0, -1, r2, r3];
  else if (rot === 270) ctm = [0, 1, -1, 0, r3, -r0];
  else ctm = [1, 0, 0, 1, -r0, -r1];
  const [nx0, nx1] = r2 < r0 ? [r2, r0] : [r0, r2];
  const [ny0, ny1] = r3 < r1 ? [r3, r1] : [r1, r3];
  const [bx0, by0, bx1, by1] = rot === 90 || rot === 270 ? [ny0, nx0, ny1, nx1] : [nx0, ny0, nx1, ny1];
  const mbHeight = by1 - by0;
  const mb = [bx0, mbHeight - by1, bx1, mbHeight - by0];
  return { ctm, width: mb[2] - mb[0], height: mb[3] - mb[1], xShift: mb[0], topShift: mb[1] };
}

// pdfminer PDFTextState() defaults; `font` is the pdf.js loadedName, `size` the signed Tf size.
const freshText = () => ({
  tm: IDENTITY, lx: 0, ly: 0, cs: 0, ws: 0, scaling: 100, leading: 0, rise: 0, font: null, size: 0,
});

// pdfminer-like chars of one page, in content-stream order: { text, x0, x1, top, upright }.
async function pageChars(pdfjs, page, geom) {
  const OPS = pdfjs.OPS;
  const ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  // The only place pdf.js 6 still exposes the font descent.
  const { styles } = await page.getTextContent({ disableNormalization: true });
  const chars = [];
  const fonts = new Map();
  // Font descent: the value pdfminer reads from the file (geom.descentOf, pdf-loader.js) when it is certain,
  // else pdf.js's own. Cached per pdf.js font.
  const descents = new Map();
  const descentOf = (name, f) => {
    if (!descents.has(name)) {
      const d = geom.descentOf?.(f) ?? styles[name]?.descent;
      descents.set(name, Number.isFinite(d) ? d : 0); // pdf.js gives NaN for a font without any metrics
    }
    return descents.get(name);
  };
  const fontObj = (name) => {
    if (!fonts.has(name)) {
      let f;
      try {
        f = page.commonObjs.get(name);
      } catch {
        f = null;
      }
      // pdf.js could not load the font (ErrorFont, or no object): its glyphs would not match pdfminer's chars.
      if (!f || f.error) throw new Error("písmo se nepodařilo načíst");
      // `composite` (Type0) is only sent by pdf.js with getDocument({ fontExtraProperties: true }).
      if (f && f.type === undefined) throw new Error("pdf.js musí běžet s fontExtraProperties: true");
      fonts.set(name, f);
    }
    return fonts.get(name);
  };

  // Graphics state = ctm + text state, saved together by q/Q. Each form XObject gets its own q/Q stack.
  let s = { ctm: geom.ctm, ...freshText() };
  let stack = [];
  const forms = [];
  let deviceCtm = geom.ctm; // pdfminer device.ctm: set by init_state, cm and a Q that pops a state

  const show = (seq) => {
    if (!seq || s.font === null) return; // pdfminer do_TJ: no font, no chars
    const f = fontObj(s.font);
    const matrix = mul(s.tm, deviceCtm);
    const fontsize = s.size;
    const scaling = s.scaling * 0.01;
    const charspace = s.cs * scaling;
    const wordspace = f.composite === true ? 0 : s.ws * scaling;
    const descent = descentOf(s.font, f) * fontsize;
    const dxscale = 0.001 * fontsize * scaling;
    const fm0 = f.fontMatrix?.[0] ?? 0.001;
    let x = s.lx;
    const y = s.ly;
    let needcharspace = false;
    for (const g of seq) {
      if (typeof g === "number") {
        x -= g * dxscale;
        needcharspace = true;
        continue;
      }
      if (g == null || typeof g !== "object" || typeof g.width !== "number") {
        throw new Error("neočekávaná data glyfu z pdf.js");
      }
      if (f.vertical === true) throw new Error("svislé písmo (vertikální CMap) zatím neumím přečíst");
      if (needcharspace) x += charspace;
      const m = translate(matrix, x, y);
      const adv = g.width * fm0 * fontsize * scaling; // LTChar.adv = textwidth * fontsize * scaling
      const y0 = descent + s.rise;
      const y1 = descent + s.rise + fontsize;
      const lb = pt(m, 0, y0), rb = pt(m, adv, y0), rt = pt(m, adv, y1), lt = pt(m, 0, y1);
      let cx0 = Math.min(lb[0], lt[0], rb[0], rt[0]);
      let cx1 = Math.max(lb[0], lt[0], rb[0], rt[0]);
      const cy1 = Math.max(lb[1], rb[1], rt[1], lt[1]);
      if (geom.xShift !== 0) {
        cx0 += geom.xShift;
        cx1 += geom.xShift;
      }
      chars.push({
        text: g.unicode ?? "",
        x0: cx0,
        x1: cx1,
        top: geom.height - cy1 + geom.topShift,
        upright: m[0] * m[3] * scaling > 0 && m[1] * m[2] <= 0,
      });
      x += adv;
      if (g.isSpace && wordspace) x += wordspace; // pdf.js isSpace: simple font, char code 32
      needcharspace = true;
    }
    s.lx = x;
  };
  // pdfminer folds Td / TD / T* into the text matrix and resets the line position.
  const moveText = (tx, ty) => {
    const [a, b, c, d, e, f] = s.tm;
    s.tm = [a, b, c, d, tx * a + ty * c + e, tx * b + ty * d + f];
    s.lx = s.ly = 0;
  };

  const { fnArray, argsArray } = ol;
  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save: stack.push({ ...s }); break;
      case OPS.restore:
        // pdf.js marks the restores it adds itself with args [] (operators from the file have null).
        if (stack.length && !(Array.isArray(a) && a.length === 0)) {
          s = stack.pop();
          deviceCtm = s.ctm;
        }
        break;
      case OPS.transform: s.ctm = mul(arr6(a), s.ctm); deviceCtm = s.ctm; break;
      case OPS.paintFormXObjectBegin: {
        // pdfminer do_Do: a new interpreter, init_state(ctm = Matrix x ctm): fresh text state, empty q/Q stack.
        forms.push({ s, stack });
        const ctm = a && a[0] ? mul(arr6([a[0]]), s.ctm) : s.ctm;
        s = { ctm, ...freshText() };
        stack = [];
        deviceCtm = ctm;
        break;
      }
      case OPS.paintFormXObjectEnd:
        if (forms.length) ({ s, stack } = forms.pop());
        break;
      case OPS.beginText: s.tm = IDENTITY; s.lx = s.ly = 0; break;
      case OPS.setTextMatrix: s.tm = arr6(a); s.lx = s.ly = 0; break;
      case OPS.moveText: moveText(a[0], a[1]); break;
      case OPS.setLeadingMoveText: moveText(a[0], a[1]); s.leading = a[1]; break;
      case OPS.setLeading: s.leading = -a[0]; break;
      case OPS.nextLine:
        if (fnArray[i + 1] === OPS.setWordSpacing && fnArray[i + 2] === OPS.setCharSpacing
          && fnArray[i + 3] === OPS.showText) {
          throw new Error('operátor " (nebo T* Tw Tc Tj) neumím přečíst stejně jako referenční skript');
        }
        moveText(0, s.leading);
        break;
      case OPS.setCharSpacing: s.cs = a[0]; break;
      case OPS.setWordSpacing: s.ws = a[0]; break;
      case OPS.setHScale: s.scaling = a[0]; break;
      case OPS.setTextRise: s.rise = a[0]; break;
      case OPS.setFont: s.font = a[0]; s.size = a[1]; break;
      case OPS.showText: case OPS.showSpacedText: show(a[0]); break;
      case OPS.nextLineShowText: moveText(0, s.leading); show(a[0]); break;
      case OPS.nextLineSetSpacingShowText: s.ws = a[0]; s.cs = a[1]; show(a[2]); break; // not emitted by pdf.js 6
      default: break;
    }
  }
  return chars;
}

// Python str.isspace(): non-empty and every character is Python whitespace (text.js PY_WS).
const PY_SPACE = new RegExp(`^[${PY_WS}]+$`, "u");
const isSpace = (t) => PY_SPACE.test(t);

const LIGATURES = { "\ufb00": "ff", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb01": "fi", "\ufb02": "fl", "\ufb06": "st", "\ufb05": "st" };

// One run of upright chars -> words, appended to `out` (pdfplumber iter_chars_to_lines + iter_chars_to_words).
function runToWords(run, xTol, yTol, out) {
  // cluster_objects(chars, top, yTol): distinct tops sorted, chained clustering against the previous value.
  const tops = [...new Set(run.map((c) => c.top))].sort((a, b) => a - b);
  const clusterOf = new Map();
  let k = 0;
  for (let i = 0; i < tops.length; i++) {
    if (i > 0 && !(tops[i] <= tops[i - 1] + yTol)) k++;
    clusterOf.set(tops[i], k);
  }
  const lines = Array.from({ length: k + 1 }, () => []);
  for (const c of run) lines[clusterOf.get(c.top)].push(c);

  for (const line of lines) {
    line.sort((a, b) => a.x0 - b.x0); // stable: equal x0 keep stream order
    let word = [];
    const flush = () => {
      if (word.length) out.push(mergeChars(word));
      word = [];
    };
    for (const c of line) {
      const text = c.text;
      if (isSpace(text)) {
        flush();
      } else if (text === "") {
        // Python: `"" in split_at_punctuation ("")` is True -> the char becomes a word of its own.
        flush();
        word = [c];
        flush();
      } else if (word.length && beginsNewWord(word[word.length - 1], c, xTol, yTol)) {
        flush();
        word = [c];
      } else {
        word.push(c);
      }
    }
    flush();
  }
}

const beginsNewWord = (p, c, xTol, yTol) =>
  c.x0 < p.x0 || c.x0 > p.x1 + xTol || Math.abs(c.top - p.top) > yTol;

function mergeChars(chars) {
  let x0 = Infinity, x1 = -Infinity, top = Infinity, text = "";
  for (const c of chars) {
    if (c.x0 < x0) x0 = c.x0;
    if (c.x1 > x1) x1 = c.x1;
    if (c.top < top) top = c.top;
    text += LIGATURES[c.text] ?? c.text;
  }
  return { text, x0, x1, top };
}

// pdfplumber WordExtractor(x_tolerance=xTol, y_tolerance=yTol) with all other defaults, upright words only.
// chars: { text, x0, x1, top, upright }[] in content-stream order. Pure.
export function charsToWords(chars, xTol = 1.5, yTol = 3) {
  const out = [];
  let i = 0;
  while (i < chars.length) {
    const upright = chars[i].upright;
    let j = i;
    while (j < chars.length && chars[j].upright === upright) j++;
    if (upright) runToWords(chars.slice(i, j), xTol, yTol, out);
    i = j;
  }
  return out;
}

// One pdf.js page (PDFPageProxy) -> PageWords { width, height, words }.
// box: { mediaBox, rotate } read from the file itself (pdf.js only exposes the CropBox-clipped `view`):
// mediaBox = the page's /MediaBox as written (4 numbers, inherited if need be), rotate = its /Rotate (integer).
// The pdf.js document must be opened with fontExtraProperties: true (pdf-loader.js does).
export async function extractPageWords(pdfjs, page, box) {
  if (!box || !Array.isArray(box.mediaBox) || box.mediaBox.length !== 4 || !Number.isInteger(box.rotate)) {
    throw new Error("chybí rozměry stránky (MediaBox, Rotate)");
  }
  const geom = pageGeometry(box.mediaBox, box.rotate);
  if (typeof box.descentOf === "function") geom.descentOf = box.descentOf;
  const chars = await pageChars(pdfjs, page, geom);
  return { width: geom.width, height: geom.height, words: charsToWords(chars) };
}

// Loads the vendored pdf.js and turns PDF bytes into PageWords[] (docs/ARCHITECTURE.md §2.3).
// The same code runs in the browser (real module worker) and in Node 22 (pdf.js imports the worker file
// in-process). No fetches: no cMapUrl, standardFontDataUrl or wasmUrl.
import * as pdfjs from "../../vendor/pdfjs/pdf.min.mjs";
import { unzlibSync } from "../../vendor/fflate/fflate.js";
import { extractPageWords } from "./pywords.js";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;

// bytes: Uint8Array of one PDF -> PageWords[] (pages 1..n). The document is always destroyed afterwards.
// options.fileDescents = false keeps pdf.js's own font descents (tests compare the two paths).
export async function loadPages(bytes, { fileDescents = true } = {}) {
  const boxes = new PageBoxes(bytes); // reads the original bytes; pdf.js gets (and detaches) a copy
  const loadingTask = pdfjs.getDocument({
    data: bytes.slice(), // pdf.js transfers (detaches) the buffer it is given
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    useWorkerFetch: false,
    fontExtraProperties: true, // pywords.js needs font.composite (Type0 fonts get no word spacing)
    verbosity: 0,
  });
  try {
    const doc = await loadingTask.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      let box;
      try {
        box = boxes.forPage(page.ref, page.view, page.rotate);
      } catch (e) {
        throw new Error(`stránka ${n}: nelze spolehlivě zjistit rozměry stránky (${e.message})`);
      }
      if (fileDescents) box.descentOf = boxes.fontDescents(page.ref);
      pages.push(await extractPageWords(pdfjs, page, box));
      page.cleanup();
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

// ---- Page boxes from the file itself --------------------------------------------------------------------
// pdfplumber measures width, height, x0 and top against the page's /MediaBox (as written, inherited through
// the page tree) and its /Rotate. pdf.js only exposes `view` (MediaBox clipped by the CropBox, normalised),
// so the boxes are read here with a small, strict reader of PDF objects:
//   - every "N G obj" outside stream data, plus the objects of Flate (or unfiltered) object streams;
//   - all definitions of an object must agree on what is used (incremental updates may repeat a page);
//   - the result must reproduce pdf.js's own `view` and `rotate`.
// Anything it cannot read or that does not agree throws, so the file is reported as CHYBA instead of being
// converted with coordinates pdfplumber would not produce.

const isWs = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123
  || c === 125 || c === 47 || c === 37;
const isRegular = (c) => !Number.isNaN(c) && !isWs(c) && !isDelim(c);
const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const INT_RE = /^\d+$/;
const OBJ_RE = /(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj(?![^\0\t\n\f\r ()<>[\]{}/%])/g;
const LETTER = [0, 0, 612, 792];

function latin1(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return s;
}

function skipWs(src, i) {
  for (;;) {
    const c = src.charCodeAt(i);
    if (isWs(c)) i++;
    else if (c === 37) { // % comment to the end of the line
      while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++;
    } else return i;
  }
}

function regularToken(src, i) {
  let j = i;
  while (j < src.length && isRegular(src.charCodeAt(j))) j++;
  return j;
}

// One PDF object at src[i] -> [value, end]. Values: { t: "num", v, int } | { t: "name", v } |
// { t: "ref", num, gen } | { t: "arr", v } | { t: "dict", v: Map } | { t: "str" } | { t: "kw", v }.
function parseValue(src, i, depth = 0) {
  if (depth > 100) throw new Error("příliš hluboko vnořený objekt");
  i = skipWs(src, i);
  if (i >= src.length) throw new Error("neočekávaný konec souboru");
  const c = src[i];
  if (c === "<" && src[i + 1] === "<") {
    const v = new Map();
    i += 2;
    for (;;) {
      i = skipWs(src, i);
      if (src.startsWith(">>", i)) return [{ t: "dict", v }, i + 2];
      const [key, k] = parseValue(src, i, depth + 1);
      if (key.t !== "name") throw new Error("klíč slovníku není jméno");
      const [val, e] = parseValue(src, k, depth + 1);
      v.set(key.v, val);
      i = e;
    }
  }
  if (c === "[") {
    const v = [];
    i++;
    for (;;) {
      i = skipWs(src, i);
      if (src[i] === "]") return [{ t: "arr", v }, i + 1];
      const [val, e] = parseValue(src, i, depth + 1);
      v.push(val);
      i = e;
    }
  }
  if (c === "(") {
    let level = 0;
    for (let j = i; j < src.length; j++) {
      const d = src[j];
      if (d === "\\") j++;
      else if (d === "(") level++;
      else if (d === ")" && --level === 0) return [{ t: "str" }, j + 1];
    }
    throw new Error("neukončený řetězec");
  }
  if (c === "<") {
    const j = src.indexOf(">", i);
    if (j < 0) throw new Error("neukončený řetězec");
    return [{ t: "str" }, j + 1];
  }
  if (c === "/") {
    const j = regularToken(src, i + 1);
    const v = src.slice(i + 1, j).replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    return [{ t: "name", v }, j];
  }
  const j = regularToken(src, i);
  if (j === i) throw new Error("neočekávaný znak");
  const tok = src.slice(i, j);
  if (NUMBER_RE.test(tok)) {
    if (INT_RE.test(tok)) { // "num gen R"?
      const k = skipWs(src, j);
      const l = regularToken(src, k);
      if (l > k && INT_RE.test(src.slice(k, l))) {
        const m = skipWs(src, l);
        if (src[m] === "R" && !isRegular(src.charCodeAt(m + 1))) {
          return [{ t: "ref", num: Number(tok), gen: Number(src.slice(k, l)) }, m + 1];
        }
      }
    }
    return [{ t: "num", v: Number(tok), int: /^[+-]?\d+$/.test(tok) }, j];
  }
  return [{ t: "kw", v: tok }, j];
}

class PageBoxes {
  constructor(bytes) {
    this.bytes = bytes;
    this.src = latin1(bytes);
    this.defs = new Map(); // "num gen" -> [{ src, pos }] in file order
    this.unreadable = null; // why an object stream could not be read
    this.index();
  }

  addDef(num, gen, src, pos) {
    const key = `${num} ${gen}`;
    if (!this.defs.has(key)) this.defs.set(key, []);
    this.defs.get(key).push({ src, pos });
  }

  // All "N G obj" outside stream data; object streams are unpacked as they are met.
  index() {
    const src = this.src;
    const objStms = [];
    let skipUntil = 0;
    OBJ_RE.lastIndex = 0;
    for (let m; (m = OBJ_RE.exec(src));) {
      if (m.index < skipUntil || (m.index > 0 && isRegular(src.charCodeAt(m.index - 1)))) continue;
      const pos = m.index + m[0].length;
      this.addDef(Number(m[1]), Number(m[2]), src, pos);
      let value, end;
      try {
        [value, end] = parseValue(src, pos);
      } catch {
        continue; // a broken object: if it is ever needed, reading it again throws
      }
      const k = skipWs(src, end);
      if (value.t !== "dict" || !src.startsWith("stream", k)) continue;
      let start = k + 6;
      if (src[start] === "\r") start++;
      if (src[start] === "\n") start++;
      const len = value.v.get("Length");
      let stop = len?.t === "num" && len.int ? start + len.v : -1;
      if (stop < 0 || !/^[\r\n]*endstream/.test(src.slice(stop, stop + 12))) stop = src.indexOf("endstream", start);
      if (stop < 0) stop = src.length;
      skipUntil = stop;
      if (value.v.get("Type")?.v === "ObjStm") objStms.push({ dict: value.v, start, stop });
    }
    for (const s of objStms) this.unpackObjStm(s);
  }

  unpackObjStm({ dict, start, stop }) {
    let data;
    try {
      const len = this.resolve(dict.get("Length"));
      if (len?.t !== "num" || !len.int || start + len.v > this.bytes.length) throw new Error("délka");
      const raw = this.bytes.subarray(start, start + len.v);
      let filter = this.resolve(dict.get("Filter"));
      if (filter?.t === "arr") filter = filter.v.length === 1 ? this.resolve(filter.v[0]) : { t: "kw" };
      const parms = this.resolve(dict.get("DecodeParms"));
      if (filter == null) data = raw;
      else if (filter.t === "name" && filter.v === "FlateDecode" && (parms == null || parms.t === "dict"
        && (this.resolve(parms.v.get("Predictor"))?.v ?? 1) === 1)) data = unzlibSync(raw);
      else throw new Error("filtr");
      const n = this.resolve(dict.get("N"));
      const first = this.resolve(dict.get("First"));
      if (n?.t !== "num" || first?.t !== "num") throw new Error("hlavička");
      const s = latin1(data);
      let i = 0;
      for (let k = 0; k < n.v; k++) {
        const [num, a] = parseValue(s, i);
        const [off, b] = parseValue(s, a);
        if (num.t !== "num" || off.t !== "num") throw new Error("hlavička");
        this.addDef(num.v, 0, s, first.v + off.v);
        i = b;
      }
    } catch {
      this.unreadable = "nečitelný proud objektů (ObjStm)";
    }
  }

  // Every definition of object num/gen, parsed. [] when there is none; an error when there is none but an
  // object stream could not be read (it may hold the object). A newer version hidden in such a stream would
  // still be caught by the comparison with pdf.js's view and rotate in forPage.
  versions(num, gen) {
    const list = this.defs.get(`${num} ${gen}`) ?? [];
    if (list.length === 0 && this.unreadable) throw new Error(this.unreadable);
    return list.map((d) => parseValue(d.src, d.pos)[0]);
  }

  // Indirect references followed (all definitions must agree); null for a missing object.
  resolve(v, depth = 0) {
    if (depth > 32) throw new Error("cyklus odkazů");
    if (v?.t !== "ref") return v ?? null;
    const vs = this.versions(v.num, v.gen);
    if (vs.length === 0) return null;
    const vals = vs.map((x) => this.resolve(x, depth + 1));
    const sig = JSON.stringify(plain(vals[0]));
    if (vals.some((x) => JSON.stringify(plain(x)) !== sig)) throw new Error("objekt má víc různých verzí");
    return vals[vals.length - 1];
  }

  // -> { mediaBox, rotate } for pywords.js; checks the result against pdf.js's view and rotate.
  forPage(ref, view, rotate) {
    if (!ref) throw new Error("pdf.js nevrátil odkaz na stránku");
    const KEYS = ["MediaBox", "CropBox", "Rotate"];
    const found = new Map();
    const seen = new Set();
    let node = { t: "ref", num: ref.num, gen: ref.gen };
    while (node) {
      const key = `${node.num} ${node.gen}`;
      if (seen.has(key) || seen.size > 64) throw new Error("cyklus ve stromu stránek");
      seen.add(key);
      const vs = this.versions(node.num, node.gen);
      if (vs.length === 0) throw new Error(`objekt ${key} se nenašel`);
      if (vs.some((d) => d.t !== "dict")) throw new Error(`objekt ${key} není slovník`);
      // Versions must agree on everything used from them (the parent itself is checked on the next round).
      const sig = (d) => JSON.stringify([...KEYS.map((k) => plain(this.resolve(d.v.get(k)))), plain(d.v.get("Parent"))]);
      if (vs.some((d) => sig(d) !== sig(vs[0]))) throw new Error("stránka má víc různých verzí");
      const dict = vs[vs.length - 1].v;
      for (const k of KEYS) {
        if (!found.has(k) && dict.has(k)) found.set(k, this.resolve(dict.get(k)));
      }
      const parent = dict.get("Parent");
      node = parent?.t === "ref" ? parent : null;
    }
    const rect = (k) => {
      const v = found.get(k);
      if (v?.t !== "arr" || v.v.length !== 4) throw new Error(`neplatný /${k}`);
      const r = v.v.map((x) => this.resolve(x));
      if (!r.every((x) => x?.t === "num")) throw new Error(`neplatný /${k}`);
      return r.map((x) => x.v);
    };
    if (!found.has("MediaBox")) throw new Error("chybí /MediaBox");
    const mediaBox = rect("MediaBox");
    const cropBox = found.has("CropBox") ? rect("CropBox") : null;
    let rot = 0;
    if (found.has("Rotate")) {
      const r = found.get("Rotate");
      if (r?.t !== "num" || !r.int) throw new Error("neplatné /Rotate");
      rot = r.v;
    }

    // pdf.js Page.view and Page.rotate from the same values; they must be what pdf.js reports.
    const norm = (b) => [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
    const valid = (b) => b && b[2] - b[0] > 0 && b[3] - b[1] > 0;
    const media = valid(norm(mediaBox)) ? norm(mediaBox) : LETTER;
    const crop = cropBox && valid(norm(cropBox)) ? norm(cropBox) : media;
    let expView = media;
    if (crop.some((x, i) => x !== media[i])) {
      const box = [Math.max(crop[0], media[0]), Math.max(crop[1], media[1]),
        Math.min(crop[2], media[2]), Math.min(crop[3], media[3])];
      if (valid(box)) expView = box;
    }
    const expRot = rot % 90 !== 0 ? 0 : rot >= 360 ? rot % 360 : rot < 0 ? ((rot % 360) + 360) % 360 : rot;
    if (!Array.isArray(view) || view.length !== 4 || view.some((x, i) => x !== expView[i]) || expRot !== rotate) {
      throw new Error("rozměry nesouhlasí s pdf.js");
    }
    if (media === LETTER) throw new Error("neplatný /MediaBox");
    return { mediaBox, rotate: rot };
  }
}

// ---- Font descents from the file itself ----------------------------------------------------------------
// pdfminer puts a glyph box at descent + rise .. descent + rise + size, with the descent taken from the PDF:
// the FontDescriptor's /Descent (Type0: of DescendantFonts[0]), or its built-in metrics for a standard
// font name. pdf.js replaces the descriptor value with the embedded font's own (hhea) metrics, so its
// `descent` can differ. Here the pdfminer value is read from the file; whenever that is not certain the
// result is null and pywords.js keeps the pdf.js value. Unlike forPage, nothing here throws.

// pdfminer fontmetrics.FONT_METRICS: Descent per name (Symbol and ZapfDingbats have none: 0).
const STANDARD_DESCENT = new Map([
  ...["Courier", "Courier-Bold", "Courier-BoldOblique", "Courier-Oblique", "CourierNew", "CourierNew,Italic",
    "CourierNew,Bold", "CourierNew,BoldItalic"].map((n) => [n, -194]),
  ...["Helvetica", "Helvetica-Bold", "Helvetica-BoldOblique", "Helvetica-Oblique", "Arial", "Arial,Italic",
    "Arial,Bold", "Arial,BoldItalic"].map((n) => [n, -207]),
  ...["Times-Bold", "Times-BoldItalic", "Times-Italic", "Times-Roman", "TimesNewRoman", "TimesNewRoman,Italic",
    "TimesNewRoman,Bold", "TimesNewRoman,BoldItalic"].map((n) => [n, -217]),
  ["Symbol", 0], ["ZapfDingbats", 0],
]);
const CID_SUBTYPES = new Set(["CIDFontType0", "CIDFontType2"]);

Object.assign(PageBoxes.prototype, {
  // Page ref -> (pdf.js font object) => descent in text space units (pdfminer get_descent()) | null.
  fontDescents(ref) {
    let fonts;
    try {
      fonts = this.pageFonts(ref);
    } catch {
      return () => null;
    }
    return (f) => {
      try {
        if (!f || typeof f.name !== "string") return null;
        // Every font of the page (and its forms) that pdf.js could have given this name; they must agree.
        const hits = fonts.filter((x) => x.composite === (f.composite === true) && x.names.has(f.name));
        if (hits.length === 0 || hits.some((x) => x.descent === null || x.descent !== hits[0].descent)) return null;
        return hits[0].descent * 0.001; // pdfminer vscale
      } catch {
        return null;
      }
    };
  },

  // Fonts of the page's /Resources (inherited through the page tree, pdfminer INHERITABLE_ATTRS) and of the
  // resources of the form XObjects reachable from them. -> [{ names, composite, descent: number | null }]
  pageFonts(ref) {
    if (!ref) throw new Error("bez odkazu");
    let res = null;
    const seen = new Set();
    for (let node = { t: "ref", num: ref.num, gen: ref.gen }; node;) {
      const key = `${node.num} ${node.gen}`;
      if (seen.has(key) || seen.size > 64) throw new Error("cyklus");
      seen.add(key);
      const dict = this.dictOf(node);
      if (dict.has("Resources")) {
        res = this.dictOf(dict.get("Resources"));
        break;
      }
      const parent = dict.get("Parent");
      node = parent?.t === "ref" ? parent : null;
    }
    const out = [];
    const done = new Set();
    const walk = (resources, depth) => {
      if (!resources || depth > 16) return;
      const fontDict = resources.get("Font");
      for (const spec of fontDict ? this.dictOf(fontDict).values() : []) {
        try {
          out.push(this.fontInfo(spec));
        } catch {
          // unreadable font entry: it cannot be matched, so a pdf.js font using it keeps pdf.js's descent
        }
      }
      const xobjs = resources.get("XObject");
      if (!xobjs) return;
      for (const x of this.dictOf(xobjs).values()) {
        if (x?.t === "ref") {
          const key = `${x.num} ${x.gen}`;
          if (done.has(key)) continue;
          done.add(key);
        }
        const xd = this.resolve(x);
        if (xd?.t !== "dict" || this.resolve(xd.v.get("Subtype"))?.v !== "Form") continue;
        // a form without /Resources uses the page's (pdfminer do_Do), already listed
        if (xd.v.has("Resources")) walk(this.dictOf(xd.v.get("Resources")), depth + 1);
      }
    };
    walk(res, 0);
    return out;
  },

  dictOf(v) {
    const d = this.resolve(v);
    if (d?.t !== "dict") throw new Error("není slovník");
    return d.v;
  },

  // One font resource -> { names: what pdf.js may call it, composite, descent: the pdfminer /Descent | null }.
  fontInfo(spec) {
    let dict = this.dictOf(spec);
    const name = (d, k) => {
      const v = this.resolve(d.get(k));
      return v?.t === "name" ? v.v : null;
    };
    const subtype = name(dict, "Subtype");
    const composite = subtype === "Type0";
    if (composite) {
      const df = this.resolve(dict.get("DescendantFonts"));
      if (df?.t !== "arr" || df.v.length === 0) throw new Error("DescendantFonts");
      dict = this.dictOf(df.v[0]);
    }
    const sub = composite ? name(dict, "Subtype") : subtype;
    const base = name(dict, "BaseFont");
    const descriptor = dict.has("FontDescriptor") ? this.resolve(dict.get("FontDescriptor")) : null;
    const names = new Set();
    if (base !== null) {
      names.add(base);
      names.add(base.replace(/[,_]/g, "-")); // pdf.js normalizeFontName for a font without a descriptor
    }
    if (descriptor?.t === "dict") {
      const fn = name(descriptor.v, "FontName");
      if (fn !== null) names.add(fn);
    }
    let descent = null;
    if (sub === "Type3" || (composite && !CID_SUBTYPES.has(sub))) {
      descent = null; // pdfminer: font bbox and matrix (Type3), or not a CID font: not reproduced
    } else if (!composite && !CID_SUBTYPES.has(sub) && base !== null && STANDARD_DESCENT.has(base)) {
      descent = STANDARD_DESCENT.get(base); // PDFType1Font: built-in metrics win over the descriptor
    } else if (descriptor?.t === "dict") {
      // pdfminer num_value(descriptor.get("Descent", 0)): not a number -> 0; a positive value is negated
      const d = this.resolve(descriptor.v.get("Descent"));
      descent = d?.t === "num" ? (d.v > 0 ? -d.v : d.v) : 0;
    }
    return { names, composite, descent };
  },
});

// Comparable plain form of a parsed value (references shown as such, not followed).
function plain(v) {
  if (v == null) return null;
  if (v.t === "arr") return v.v.map((x) => plain(x));
  if (v.t === "dict") return Object.fromEntries([...v.v].map(([k, x]) => [k, plain(x)]));
  if (v.t === "ref") return `${v.num} ${v.gen} R`;
  if (v.t === "num") return [v.v, v.int];
  return [v.t, v.v ?? null];
}

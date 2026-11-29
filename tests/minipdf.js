// Tiny PDF writer for the synthetic pdf.js tests. No font files: only the standard 14 fonts Helvetica and
// Helvetica-Bold, which pdf.js and pdfminer both measure from built-in metrics with the same descent (pdf.js
// alone disagrees for Courier; tests/fontcases.js covers the descent read from the file). Everything is built
// in memory; nothing is written to disk. Invented text only.
//
// buildPdf({
//   pages: [{ content, mediaBox?, cropBox?, rotate?, extra?, forms? }],   // content: PDF content stream (latin-1)
//   pagesExtra?: string,      // extra entries of the /Pages node (inherited attributes)
//   objStm?: boolean,         // page tree in a Flate object stream + cross-reference stream (PDF 1.5)
//   update?: (nums) => ({ [objNum]: dictString }),   // incremental update re-defining objects
// }) -> Uint8Array
//
// forms: { Name: { content, bbox = [0 0 1000 1000], matrix? } } -> form XObjects in the page resources.
// Object numbers: 1 catalog, 2 page tree, 3 /F1 Helvetica, 4 /F2 Helvetica-Bold, then per page. `update` gets
// { catalog, pages, page: [pageDictNum, ...] }.
import { zlibSync } from "../site/vendor/fflate/fflate.js";

export function latin1(s) {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 255) throw new Error("not latin-1: U+" + c.toString(16));
    b[i] = c;
  }
  return b;
}

const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const box = (b) => `[${b.join(" ")}]`;

export function buildPdf({ pages, pagesExtra = "", objStm = false, update = null }) {
  const objs = []; // { num, dict, stream? (Uint8Array) }
  const put = (num, dict, stream) => { objs[num - 1] = { num, dict, stream }; };
  let next = 5;
  const pageNums = [];
  for (const p of pages) {
    const content = next++;
    const forms = Object.entries(p.forms ?? {}).map(([name, f]) => [name, f, next++]);
    const num = next++;
    pageNums.push(num);
    const data = latin1(p.content);
    put(content, `<< /Length ${data.length} >>`, data);
    for (const [, f, fnum] of forms) {
      const fd = latin1(f.content);
      const m = f.matrix ? ` /Matrix ${box(f.matrix)}` : "";
      put(fnum, `<< /Type /XObject /Subtype /Form /BBox ${box(f.bbox ?? [0, 0, 1000, 1000])}${m} /Length ${fd.length} >>`, fd);
    }
    const xo = forms.length ? ` /XObject << ${forms.map(([n, , fnum]) => `/${n} ${fnum} 0 R`).join(" ")} >>` : "";
    const entries = [
      "/Type /Page /Parent 2 0 R",
      p.mediaBox === null ? "" : `/MediaBox ${box(p.mediaBox ?? [0, 0, 595, 842])}`,
      p.cropBox ? `/CropBox ${box(p.cropBox)}` : "",
      p.rotate != null ? `/Rotate ${p.rotate}` : "",
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo} >>`,
      `/Contents ${content} 0 R`,
      p.extra ?? "",
    ].filter(Boolean);
    put(num, `<< ${entries.join(" ")} >>`);
  }
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNums.length} ${pagesExtra} >>`);
  put(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  const parts = [latin1("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  let size = 0;
  const pos = () => parts.reduce((n, p) => n + p.length, 0);
  const writeObj = (o) => {
    const at = pos();
    if (o.stream) {
      parts.push(latin1(`${o.num} 0 obj\n${o.dict}\nstream\n`), o.stream, latin1("\nendstream\nendobj\n"));
    } else {
      parts.push(latin1(`${o.num} 0 obj\n${o.dict}\nendobj\n`));
    }
    return at;
  };

  let startxref;
  if (!objStm) {
    const offs = objs.map(writeObj);
    size = objs.length + 1;
    startxref = pos();
    let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (const o of offs) x += `${String(o).padStart(10, "0")} 00000 n \n`;
    parts.push(latin1(x + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`));
  } else {
    // Non-stream objects go into one object stream; streams stay top level; a cross-reference stream at the end.
    const packed = objs.filter((o) => !o.stream);
    const loose = objs.filter((o) => o.stream);
    const stmNum = objs.length + 1;
    const xrefNum = objs.length + 2;
    size = objs.length + 3;
    let head = "", body = "";
    for (const o of packed) {
      head += `${o.num} ${body.length} `;
      body += o.dict + "\n";
    }
    const raw = latin1(head + body);
    const z = zlibSync(raw);
    const entries = new Map(); // num -> [type, f2, f3]
    entries.set(0, [0, 0, 65535]);
    packed.forEach((o, i) => entries.set(o.num, [2, stmNum, i]));
    for (const o of loose) entries.set(o.num, [1, writeObj(o), 0]);
    entries.set(stmNum, [1, writeObj({
      num: stmNum,
      dict: `<< /Type /ObjStm /N ${packed.length} /First ${head.length} /Filter /FlateDecode /Length ${z.length} >>`,
      stream: z,
    }), 0]);
    startxref = pos();
    entries.set(xrefNum, [1, startxref, 0]);
    const rows = new Uint8Array(size * 7);
    for (let n = 0; n < size; n++) {
      const [t, f2, f3] = entries.get(n);
      rows.set([t, (f2 >>> 24) & 255, (f2 >>> 16) & 255, (f2 >>> 8) & 255, f2 & 255, (f3 >>> 8) & 255, f3 & 255], n * 7);
    }
    writeObj({ num: xrefNum, dict: `<< /Type /XRef /Size ${size} /W [1 4 2] /Root 1 0 R /Length ${rows.length} >>`, stream: rows });
    parts.push(latin1(`startxref\n${startxref}\n%%EOF\n`));
  }

  if (update) {
    const changed = update({ catalog: 1, pages: 2, page: pageNums });
    const nums = Object.keys(changed).map(Number).sort((a, b) => a - b);
    const offs = nums.map((num) => writeObj({ num, dict: changed[num] }));
    const prev = startxref;
    startxref = pos();
    let x = "xref\n";
    nums.forEach((num, i) => { x += `${num} 1\n${String(offs[i]).padStart(10, "0")} 00000 n \n`; });
    parts.push(latin1(x + `trailer\n<< /Size ${size} /Root 1 0 R /Prev ${prev} >>\nstartxref\n${startxref}\n%%EOF\n`));
  }
  return concat(parts);
}

// buildRawPdf({ [objNum]: dictString | { dict, stream } }, options) -> Uint8Array: the objects as given (object 1
// must be the catalog). A stream's /Length is added to its dict. Numbers must be 1..n.
// options.packed: numbers of non-stream objects put into one object stream (then a cross-reference stream),
// packFilter: "FlateDecode" (default) or "ASCIIHexDecode"; options.update: { [objNum]: dictString } appended
// as an incremental update.
export function buildRawPdf(objects, { packed = [], packFilter = "FlateDecode", update = null } = {}) {
  const nums = Object.keys(objects).map(Number).sort((a, b) => a - b);
  if (nums.some((n, i) => n !== i + 1)) throw new Error("buildRawPdf: objects must be numbered 1..n");
  const parts = [latin1("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  const pos = () => parts.reduce((n, p) => n + p.length, 0);
  const write = (num, o) => {
    const at = pos();
    if (typeof o === "string") {
      parts.push(latin1(`${num} 0 obj\n${o}\nendobj\n`));
    } else {
      const data = typeof o.stream === "string" ? latin1(o.stream) : o.stream;
      const dict = o.dict.replace(/>>\s*$/, ` /Length ${data.length} >>`);
      parts.push(latin1(`${num} 0 obj\n${dict}\nstream\n`), data, latin1("\nendstream\nendobj\n"));
    }
    return at;
  };
  let size = nums.length + 1;
  let startxref;
  if (packed.length === 0) {
    const offs = nums.map((num) => write(num, objects[num]));
    startxref = pos();
    let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (const o of offs) x += `${String(o).padStart(10, "0")} 00000 n \n`;
    parts.push(latin1(x + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`));
  } else {
    const stmNum = nums.length + 1;
    const xrefNum = nums.length + 2;
    size = nums.length + 3;
    const entries = new Map([[0, [0, 0, 65535]]]);
    for (const num of nums) if (!packed.includes(num)) entries.set(num, [1, write(num, objects[num]), 0]);
    let head = "", body = "";
    packed.forEach((num, i) => {
      head += `${num} ${body.length} `;
      body += objects[num] + "\n";
      entries.set(num, [2, stmNum, i]);
    });
    const raw = latin1(head + body);
    const data = packFilter === "FlateDecode" ? zlibSync(raw)
      : latin1(Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("") + ">");
    entries.set(stmNum, [1, write(stmNum, {
      dict: `<< /Type /ObjStm /N ${packed.length} /First ${head.length} /Filter /${packFilter} >>`, stream: data,
    }), 0]);
    startxref = pos();
    entries.set(xrefNum, [1, startxref, 0]);
    const rows = new Uint8Array(size * 7);
    for (let n = 0; n < size; n++) {
      const [t, f2, f3] = entries.get(n);
      rows.set([t, (f2 >>> 24) & 255, (f2 >>> 16) & 255, (f2 >>> 8) & 255, f2 & 255, (f3 >>> 8) & 255, f3 & 255], n * 7);
    }
    write(xrefNum, { dict: `<< /Type /XRef /Size ${size} /W [1 4 2] /Root 1 0 R >>`, stream: rows });
    parts.push(latin1(`startxref\n${startxref}\n%%EOF\n`));
  }
  if (update) {
    const changed = Object.keys(update).map(Number).sort((a, b) => a - b);
    const offs = changed.map((num) => write(num, update[num]));
    const prev = startxref;
    startxref = pos();
    let x = "xref\n";
    changed.forEach((num, i) => { x += `${num} 1\n${String(offs[i]).padStart(10, "0")} 00000 n \n`; });
    parts.push(latin1(x + `trailer\n<< /Size ${size} /Root 1 0 R /Prev ${prev} >>\nstartxref\n${startxref}\n%%EOF\n`));
  }
  return concat(parts);
}

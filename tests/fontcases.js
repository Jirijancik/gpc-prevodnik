// Synthetic PDFs for the font-descent lookup of pdf-loader.js (tests/fontdescent.test.js). No font files:
// the fonts are not embedded, so pdf.js measures them from the descriptor or its built-in metrics, and the
// cases use descriptor values pdf.js and pdfminer read differently (a positive /Descent, which pdfminer
// negates). Invented text only.
import { buildRawPdf } from "./minipdf.js";

const WIDTHS = `/FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(500).join(" ")}]`;
const desc = (name, descent) => `<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [0 -300 1000 900] `
  + `/ItalicAngle 0 /Ascent 900 /Descent ${descent} /CapHeight 700 /StemV 80 >>`;
const simple = (subtype, name, descriptor) => `<< /Type /Font /Subtype /${subtype} /BaseFont /${name} `
  + `/Encoding /WinAnsiEncoding ${WIDTHS}${descriptor ? ` /FontDescriptor ${descriptor}` : ""} >>`;
const text = (font, size, x, y, s) => `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${s}) Tj ET`;
const HELVETICA = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";

// One page; fonts: resource name -> object number; objects from 5 on are the caller's.
function onePage({ content, fonts, objects, resourcesOnPages = false, xobjects = "", options = {} }) {
  const res = `<< /Font << ${Object.entries(fonts).map(([n, o]) => `/${n} ${o} 0 R`).join(" ")} >>${xobjects} >>`;
  return buildRawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: `<< /Type /Pages /Kids [3 0 R] /Count 1${resourcesOnPages ? ` /Resources ${res}` : ""} >>`,
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842]${resourcesOnPages ? "" : ` /Resources ${res}`} `
      + "/Contents 4 0 R >>",
    4: { dict: "<< >>", stream: content },
    ...objects,
  }, options);
}

const TYPE0 = (name, descendant, toUnicode) => `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H `
  + `/DescendantFonts [${descendant} 0 R] /ToUnicode ${toUnicode} 0 R >>`;
const CID = (name, descriptor) => `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo `
  + `<< /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} /DW 600 /CIDToGIDMap /Identity >>`;
const TO_UNICODE = { dict: "<< >>", stream: "/CIDInit /ProcSet findresource begin 12 dict begin begincmap "
  + "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /TestUcs def "
  + "/CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange "
  + "1 beginbfrange <0020> <007E> <0020> endbfrange endcmap CMapName currentdict /CMap defineresource pop "
  + "end end" };

// Cases whose words must equal pdfplumber's (the descent read from the file).
export const FILE_CASES = {
  "simple TrueType font, direct descriptor with a positive Descent": onePage({
    content: `${text("F1", 10, 50, 700, "Direct descriptor")} ${text("F2", 10, 50, 650, "Standard font")}`,
    fonts: { F1: 5, F2: 6 },
    objects: { 5: simple("TrueType", "TestSans", desc("TestSans", 300)), 6: HELVETICA },
  }),
  "Type1 font, indirect descriptor": onePage({
    content: text("F1", 12, 60, 600, "Indirect descriptor"),
    fonts: { F1: 5 },
    objects: { 5: simple("Type1", "TestSerif", "6 0 R"), 6: desc("TestSerif", 250) },
  }),
  "Type0 font: the descriptor of DescendantFonts[0]": onePage({
    content: "BT /F1 11 Tf 1 0 0 1 70 500 Tm <00430049004400200054006500780074> Tj ET",
    fonts: { F1: 5 },
    objects: {
      5: "<< /Type /Font /Subtype /Type0 /BaseFont /TestCid /Encoding /Identity-H /DescendantFonts [6 0 R] "
        + "/ToUnicode 8 0 R >>",
      6: "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /TestCid /CIDSystemInfo << /Registry (Adobe) "
        + "/Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /DW 600 /CIDToGIDMap /Identity >>",
      7: desc("TestCid", 280),
      8: { dict: "<< >>", stream: "/CIDInit /ProcSet findresource begin 12 dict begin begincmap "
        + "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /TestUcs def "
        + "/CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange "
        + "1 beginbfrange <0020> <007E> <0020> endbfrange endcmap CMapName currentdict /CMap defineresource pop "
        + "end end" },
    },
  }),
  "resources inherited from the page tree": onePage({
    content: text("F1", 9, 40, 400, "Inherited resources"),
    fonts: { F1: 5 },
    resourcesOnPages: true,
    objects: { 5: simple("TrueType", "TestInherit", desc("TestInherit", 350)) },
  }),
  "font from the resources of a form XObject": onePage({
    content: `${text("F1", 10, 50, 700, "Page text")} q 1 0 0 1 20 -100 cm /Fm1 Do Q`,
    fonts: { F1: 6 },
    xobjects: " /XObject << /Fm1 5 0 R >>",
    objects: {
      5: { dict: "<< /Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /Font << /F7 7 0 R >> >> >>",
        stream: text("F7", 14, 50, 600, "Form text") },
      6: HELVETICA,
      7: simple("TrueType", "TestForm", desc("TestForm", 320)),
    },
  }),
  "standard name with a comma (CourierNew,Italic): pdf.js calls it CourierNew-Italic": onePage({
    content: text("F1", 10, 50, 700, "Comma name"),
    fonts: { F1: 5 },
    // widths 600 as in pdfminer's built-in Courier metrics, which it uses instead of /Widths
    objects: { 5: "<< /Type /Font /Subtype /TrueType /BaseFont /CourierNew,Italic /Encoding /WinAnsiEncoding "
      + `/FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(600).join(" ")}] >>` },
  }),
  "descriptor FontName differing from the BaseFont: pdf.js uses the FontName": onePage({
    content: text("F1", 10, 50, 700, "Font name"),
    fonts: { F1: 5 },
    objects: { 5: simple("TrueType", "TestBaseName", desc("TestDescName", 300)) },
  }),
  "a Type0 and a simple font with one name are told apart by composite": onePage({
    content: "BT /F1 11 Tf 1 0 0 1 70 500 Tm <00430049004400200054006500780074> Tj ET "
      + text("F2", 10, 50, 700, "Simple twin"),
    fonts: { F1: 5, F2: 8 },
    objects: { 5: TYPE0("TestMix", 6, 7), 6: CID("TestMix", desc("TestMix", 280)), 7: TO_UNICODE,
      8: simple("TrueType", "TestMix", desc("TestMix", 330)) },
  }),
  "standard fonts Symbol and ZapfDingbats with descriptors: built-in Descent 0": onePage({
    content: `${text("F1", 10, 50, 700, "abc")} ${text("F2", 10, 50, 650, "abc")}`,
    fonts: { F1: 5, F2: 6 },
    // the descriptors are ignored by pdfminer (built-in metrics win), pdf.js reads them
    objects: { 5: `<< /Type /Font /Subtype /Type1 /BaseFont /Symbol /FontDescriptor ${desc("Symbol", 300)} >>`,
      6: `<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats /FontDescriptor ${desc("ZapfDingbats", 300)} >>` },
  }),
  "an unreadable font entry next to a readable one": onePage({
    content: text("F1", 10, 50, 700, "Readable font"),
    fonts: { F1: 5, F2: 40 },
    objects: { 5: simple("TrueType", "TestReadable", desc("TestReadable", 300)) },
  }),
  "fonts inside an object stream": onePage({
    content: text("F1", 10, 50, 700, "Packed font"),
    fonts: { F1: 5 },
    objects: { 5: simple("TrueType", "TestPacked", "6 0 R"), 6: desc("TestPacked", 300) },
    options: { packed: [5, 6] },
  }),
  "standard font Courier: pdfminer's built-in metrics": onePage({
    content: text("F1", 10, 50, 700, "Courier text"),
    fonts: { F1: 5 },
    objects: { 5: "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>" },
  }),
};

// Cases where the lookup must give up and keep pdf.js's own descent.
export const FALLBACK_CASES = {
  "no descriptor on a non-standard font": onePage({
    content: text("F1", 10, 50, 700, "No descriptor"),
    fonts: { F1: 5 },
    objects: { 5: simple("TrueType", "TestNoDesc", null) },
  }),
  "two fonts with the same BaseFont and different descents": onePage({
    content: `${text("F1", 10, 50, 700, "First twin")} ${text("F2", 10, 50, 650, "Second twin")}`,
    fonts: { F1: 5, F2: 6 },
    objects: { 5: simple("TrueType", "TestTwin", desc("TestTwin", 200)), 6: simple("TrueType", "TestTwin", desc("TestTwin", 400)) },
  }),
  "font in an object stream the reader cannot unpack (ASCIIHexDecode)": onePage({
    content: text("F1", 10, 50, 700, "Hex packed"),
    fonts: { F1: 5 },
    objects: { 5: simple("TrueType", "TestHex", "6 0 R"), 6: desc("TestHex", 300) },
    options: { packed: [5, 6], packFilter: "ASCIIHexDecode" },
  }),
  "font descriptor changed by an incremental update": onePage({
    content: text("F1", 10, 50, 700, "Updated font"),
    fonts: { F1: 5 },
    objects: { 5: simple("TrueType", "TestUpdated", "6 0 R"), 6: desc("TestUpdated", 300) },
    options: { update: { 6: desc("TestUpdated", 200) } },
  }),
  "Type3 font with a descriptor": onePage({
    content: text("F1", 10, 50, 700, "a"),
    fonts: { F1: 5 },
    objects: {
      5: "<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] "
        + "/CharProcs << /a 6 0 R >> /Encoding << /Type /Encoding /Differences [97 /a] >> /FirstChar 97 /LastChar 97 "
        + `/Widths [1000] /Resources << >> /FontDescriptor ${desc("TestType3", 300)} >>`,
      6: { dict: "<< >>", stream: "1000 0 0 0 1000 1000 d1 0 0 1000 1000 re f" },
    },
  }),
};

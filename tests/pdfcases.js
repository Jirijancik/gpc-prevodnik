// Synthetic PDFs for tests/pdfwords.test.js, built in memory with tests/minipdf.js. Invented text only.
// Each case targets one detail of pdfminer's text model that pywords.js must reproduce; the expected words
// in pdfwords.test.js were taken from pdfplumber 0.11.8 (extract_words(x_tolerance=1.5), upright words).
import { buildPdf } from "./minipdf.js";

const line = (font, size, x, y, show, pre = "") => `BT /${font} ${size} Tf ${pre} 1 0 0 1 ${x} ${y} Tm ${show} ET`;

export const CASES = [
  {
    name: "plain Tj",
    pdf: () => buildPdf({ pages: [{ content: [
      line("F1", 10, 50, 700, "(Plain words here) Tj"),
      line("F2", 12, 60, 650, "(Bold 123,45 CZK) Tj"),
      "BT /F1 9 Tf 50 600 Td (Second) Tj 0 -12 Td (line moved by Td) Tj ET",
    ].join("\n") }] }),
  },
  {
    name: "TJ with kerning numbers",
    pdf: () => buildPdf({ pages: [{ content: [
      line("F1", 10, 50, 700, "[(Ke) 120 (rn) -80 (ing) -400 (gap) 60 (end)] TJ"),
      line("F1", 10, 50, 680, "[(A) -1000 (B) 1000 (C)] TJ"),
    ].join("\n") }] }),
  },
  {
    name: "Tc with a word split over two Tj",
    pdf: () => buildPdf({ pages: [{ content: [
      line("F1", 10, 50, 700, "(ABCD) Tj (EFGH) Tj", "2 Tc"),
      line("F1", 10, 50, 650, "[-300 (IJKL)] TJ (MNOP) Tj", "2 Tc"),
      line("F1", 8, 100, 600, "(Fakt) Tj (ura) Tj ( 12,50) Tj", "0.4 Tc"),
      line("F1", 10, 50, 560, "[0 (QR)] TJ [(ST) 0 (UV)] TJ", "1.6 Tc"),
      line("F1", 10, 50, 520, "(neg) Tj (ative) Tj", "-0.5 Tc"),
    ].join("\n") }] }),
  },
  {
    name: "Tw word spacing",
    pdf: () => buildPdf({ pages: [{ content: [
      line("F1", 10, 50, 700, "(A B C) Tj", "5 Tw"),
      line("F1", 10, 50, 680, "[(x y) -100 ( z)] TJ (w v) Tj", "3 Tw 1.5 Tc"),
      line("F1", 10, 50, 660, "(p  q) Tj", "-2 Tw"),
    ].join("\n") }] }),
  },
  {
    name: "CropBox inside the MediaBox",
    pdf: () => buildPdf({ pages: [{ mediaBox: [0, 0, 595, 842], cropBox: [30, 40, 565, 802], content: [
      line("F1", 10, 40, 700, "(Cropped page text) Tj"),
      line("F1", 10, 300, 100, "(lower right) Tj"),
    ].join("\n") }] }),
  },
  {
    name: "MediaBox with a non-zero origin",
    pdf: () => buildPdf({ pages: [{ mediaBox: [20, 40, 615, 882], content: line("F1", 10, 60, 800, "(Shifted origin) Tj") }] }),
  },
  {
    name: "MediaBox given upside down",
    pdf: () => buildPdf({ pages: [{ mediaBox: [595, 842, 0, 0], content: line("F1", 10, 60, 800, "(Inverted box) Tj") }] }),
  },
  {
    name: "rotated pages 90, 180, 270",
    pdf: () => buildPdf({ pages: [
      { rotate: 90, content: [
        line("F1", 10, 50, 700, "(not upright when rotated) Tj"),
        "BT /F1 10 Tf 0 1 -1 0 300 100 Tm (Upright after rotation) Tj ET",
      ].join("\n") },
      { rotate: 180, content: [
        line("F1", 10, 50, 700, "(Plain on 180) Tj"),
        "BT /F1 10 Tf -1 0 0 -1 400 300 Tm (Upside down text) Tj ET",
      ].join("\n") },
      { rotate: -90, mediaBox: [10, 20, 610, 820], content: [
        "BT /F1 10 Tf 0 -1 1 0 100 700 Tm (Minus ninety) Tj ET",
      ].join("\n") },
    ] }),
  },
  {
    name: "TD, T*, TL and '",
    pdf: () => buildPdf({ pages: [{ content: [
      "BT /F1 10 Tf 50 700 Td (Start) Tj 0 -14 TD (After TD) Tj T* (After Tstar) Tj ET",
      "BT /F1 10 Tf 50 600 Td 12 TL (One) Tj (Two) ' (Three) ' ET",
    ].join("\n") }] }),
  },
  {
    name: "Tz, Ts, negative size, skew",
    pdf: () => buildPdf({ pages: [{ content: [
      line("F1", 10, 50, 700, "(Scaled text 80) Tj", "80 Tz 1 Tc"),
      line("F1", 10, 50, 680, "(Base) Tj 3 Ts (rise) Tj", ""),
      line("F1", -10, 300, 650, "(Negative) Tj", ""),
      "BT /F1 10 Tf 1 0 -0.3 1 50 600 Tm (Skewed left) Tj ET",
      "BT /F1 10 Tf 1 0 0.3 1 50 580 Tm (Skewed right) Tj ET",
    ].join("\n") }] }),
  },
  {
    name: "form XObject starts with a fresh text state",
    pdf: () => buildPdf({ pages: [{
      content: [
        "BT /F1 10 Tf 2 Tc 50 750 Td (Outer) Tj ET",
        "q 1 0 0 1 10 20 cm /Fm1 Do Q",
        "/Fm2 Do",
        "BT 50 300 Td (still Tc) Tj ET",
        "q 1 0 0 1 0 0 cm BT 50 250 Td (after cm) Tj ET Q",
      ].join("\n"),
      forms: {
        Fm1: { content: "BT 50 700 Td (No font here) Tj ET Q Q BT /F2 9 Tf 50 680 Td (In form) Tj ET" },
        Fm2: { matrix: [1, 0, 0, 1, 100, -100], content: "q BT /F1 8 Tf 1 Tc 50 600 Td (Matrix) Tj ET" },
      },
    }] }),
  },
  {
    name: "text before any Tf",
    pdf: () => buildPdf({ pages: [{ content: "BT 50 700 Td (Nothing) Tj ET\n" + line("F1", 10, 50, 650, "(Something) Tj") }] }),
  },
  {
    name: "page tree in an object stream, MediaBox inherited",
    pdf: () => buildPdf({
      objStm: true,
      pagesExtra: "/MediaBox [0 0 500 700] /Rotate 0",
      pages: [{ mediaBox: null, content: line("F1", 10, 50, 600, "(Inherited box) Tj") }],
    }),
  },
  {
    name: "incremental update re-defines the page with the same boxes",
    pdf: () => buildPdf({
      pages: [{ content: line("F1", 10, 50, 600, "(Updated page) Tj") }],
      update: ({ page }) => ({
        [page[0]]: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> "
          + "/Contents 5 0 R /Annots [] >>",
      }),
    }),
  },
];

// PDFs that pywords.js / pdf-loader.js must refuse (a loud CHYBA instead of words pdfplumber would not give).
export const REFUSED = [
  {
    // pdf.js gives `"` as nextLine + Tw + Tc + Tj; pdfminer shows it without moving to the next line.
    name: "the \" operator",
    pdf: () => buildPdf({ pages: [{ content: "BT /F1 10 Tf 50 500 Td 12 TL (Quote) Tj 4 1 (dbl quote x) \" ET" }] }),
  },
  {
    name: "incremental update changes the MediaBox",
    pdf: () => buildPdf({
      pages: [{ content: line("F1", 10, 50, 600, "(Two versions) Tj") }],
      update: ({ page }) => ({
        [page[0]]: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> "
          + "/Contents 5 0 R >>",
      }),
    }),
  },
  {
    name: "non-integer /Rotate",
    pdf: () => buildPdf({ pages: [{ rotate: "90.0", content: line("F1", 10, 50, 600, "(Odd rotate) Tj") }] }),
  },
  {
    name: "no MediaBox anywhere",
    pdf: () => buildPdf({ pages: [{ mediaBox: null, content: line("F1", 10, 50, 600, "(No box) Tj") }] }),
  },
];

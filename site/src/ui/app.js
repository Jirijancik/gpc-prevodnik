// DOM wiring for the conversion page (ARCHITECTURE.md §3). Imports only the §1 contracts.
import { convertBatch, isPdfName, summary } from "../core/convert.js";
import { uniqueNames, makeZip, zipName, downloadBytes } from "./download.js";

// This body runs only when the imports loaded, so hiding the static "did not start" notice is its first action.
document.getElementById("startup-notice").hidden = true;

const APP_VERSION = "1.1.0";

const BADGES = {
  ok: { text: "OK", cls: "badge-ok" },
  skip: { text: "PŘESKOČENO", cls: "badge-skip" },
  error: { text: "CHYBA", cls: "badge-error" },
};

const $ = id => document.getElementById(id);
const el = {
  dropzone: $("dropzone"),
  pick: $("pick-btn"),
  input: $("file-input"),
  skipped: $("skipped"),
  summary: $("summary"),
  warn: $("warn"),
  results: $("results"),
  zip: $("zip-btn"),
  next: $("next-btn"),
  rows: $("rows"),
  version: $("version"),
};

// One-shot converter. A batch is the files of one drop or one selection.
//   START       drop zone visible (and the note about non-PDF files, when the last drop had no PDF)
//   CONVERTING  drop zone hidden, progress line "Převádím… n / N"
//   DONE        summary, warning banner if needed, results of this batch; drop zone hidden
// Only START accepts files. Drops in other states are ignored, but always prevented (see the document listeners).
const START = "start";
const CONVERTING = "converting";
const DONE = "done";

let state = START;
let results = [];     // Result[] of the current batch, in processing order
let total = 0;        // number of PDFs in the current batch
let skippedCount = 0; // non-PDF files of the latest drop or selection
let dragDepth = 0;
let cellSeq = 0;

el.version.textContent = `Verze ${APP_VERSION} · `;

// ---- drop zone -------------------------------------------------------------

const isFileDrag = e => Array.from(e.dataTransfer?.types ?? []).includes("Files");

function setOver(on) {
  el.dropzone.classList.toggle("is-over", on);
}

el.dropzone.addEventListener("dragenter", e => {
  if (state !== START || !isFileDrag(e)) return;
  e.preventDefault();
  dragDepth += 1;
  setOver(true);
});

el.dropzone.addEventListener("dragover", e => {
  if (state !== START || !isFileDrag(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});

el.dropzone.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) setOver(false);
});

el.dropzone.addEventListener("drop", e => {
  e.preventDefault();
  dragDepth = 0;
  setOver(false);
  if (state === START && isFileDrag(e)) startBatch(e.dataTransfer.files);
});

// In every state, a file dropped anywhere on the page must not open in the browser (preventDefault), and
// only the START drop zone accepts it. The bubbling listeners above run first, so they can still accept.
document.addEventListener("dragover", e => {
  e.preventDefault();
  if (e.dataTransfer && !(state === START && el.dropzone.contains(e.target))) e.dataTransfer.dropEffect = "none";
});

document.addEventListener("drop", e => {
  e.preventDefault();
  dragDepth = 0;
  setOver(false);
});

// ---- batch -----------------------------------------------------------------

el.pick.addEventListener("click", () => el.input.click());

el.input.addEventListener("change", () => {
  if (state === START) startBatch(el.input.files); // startBatch copies the list before the input is cleared
  el.input.value = ""; // so the same file can be picked again
});

// One drop or one selection is one batch: non-PDF files are only counted; with no PDF at all the page stays
// in START and shows the note.
function startBatch(list) {
  if (state !== START) return;
  const all = Array.from(list);
  const pdfs = all.filter(f => isPdfName(f.name));
  skippedCount = all.length - pdfs.length;
  if (pdfs.length === 0) {
    render();
    return;
  }
  results = [];
  total = pdfs.length;
  el.rows.replaceChildren();
  setState(CONVERTING);
  runBatch(pdfs);
}

// convertBatch is called once per batch with all its files; DONE follows even if something goes wrong.
async function runBatch(pdfs) {
  try {
    const batch = [];
    for (const f of pdfs) batch.push({ name: f.name, bytes: await readBytes(f) });
    await convertBatch(batch, undefined, result => {
      results.push(result);
      appendRow(result);
      render();
    });
  } finally {
    setState(DONE);
  }
}

async function readBytes(file) {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    // An unreadable file becomes an empty PDF: the pipeline reports it as CHYBA and the batch goes on.
    return new Uint8Array(0);
  }
}

// Changing the state re-renders the page; the focus goes to the summary line, which is the element that
// stays on screen, and back to the picker button when the next batch can start.
function setState(next) {
  state = next;
  render();
  if (state === START) el.pick.focus();
  else el.summary.focus();
}

// ---- results table ---------------------------------------------------------

function cell(label, cls, text) {
  const td = document.createElement("td");
  td.dataset.label = label;
  td.className = cls;
  td.textContent = text;
  return td;
}

function appendRow(r) {
  const nameId = `row-name-${++cellSeq}`;
  const name = cell("Soubor", "c-name", r.name);
  name.id = nameId;

  const badge = BADGES[r.status] ?? BADGES.error;
  const status = document.createElement("td");
  status.dataset.label = "Stav";
  const span = document.createElement("span");
  span.className = `badge ${badge.cls}`;
  span.textContent = badge.text;
  status.append(span);

  const details = cell(
    "Podrobnosti",
    "c-details",
    r.status === "ok" ? (r.notes ?? []).join(" · ") : r.message,
  );

  const dl = document.createElement("td");
  dl.dataset.label = "Stáhnout";
  dl.className = "c-dl";
  if (r.status === "ok") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Stáhnout .gpc";
    btn.setAttribute("aria-describedby", nameId);
    btn.addEventListener("click", () => downloadBytes(r.outName, r.bytes));
    dl.append(btn);
  }

  const tr = document.createElement("tr");
  tr.append(name, status, details, dl);
  el.rows.append(tr);
}

function render() {
  const okCount = results.filter(r => r.status === "ok").length;
  const needsCheck = results.some(r => r.status === "error" || r.missingValue);
  const done = state === DONE;

  el.dropzone.hidden = state !== START;
  el.skipped.hidden = skippedCount === 0;
  el.skipped.textContent = `Vynecháno souborů, které nejsou PDF: ${skippedCount}`;
  // The summary element stays in the DOM (a live region); it is empty in START.
  el.summary.textContent = state === CONVERTING
    ? `Převádím… ${results.length} / ${total}`
    : done ? summary(results) : "";
  el.warn.hidden = !done || !needsCheck;
  el.results.hidden = !done;
  // Two or more OK files: ZIP is the primary action and the row buttons are secondary.
  // Exactly one OK file: its row button is the primary action, and there is no ZIP.
  el.zip.hidden = okCount < 2;
  el.next.className = okCount === 0 ? "btn" : "btn btn-secondary";
  for (const btn of el.rows.querySelectorAll("button")) btn.className = okCount >= 2 ? "btn btn-secondary" : "btn";
}

// ---- downloads and the next batch ------------------------------------------

el.zip.addEventListener("click", () => {
  const ok = results.filter(r => r.status === "ok");
  if (ok.length === 0) return;
  const names = uniqueNames(ok.map(r => r.outName));
  const zip = makeZip(ok.map((r, i) => ({ name: names[i], bytes: r.bytes })));
  downloadBytes(zipName(), zip, "application/zip");
});

el.next.addEventListener("click", () => {
  if (state !== DONE) return;
  results = [];
  total = 0;
  skippedCount = 0;
  el.rows.replaceChildren();
  el.input.value = "";
  setState(START);
});

render();

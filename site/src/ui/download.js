// Download helpers (docs/ARCHITECTURE.md §1, §3). Only downloadBytes touches the DOM; the rest is
// pure and runs unchanged in Node 22 (tests/zip.test.js).
import { zipSync } from "../../vendor/fflate/fflate.js";

// Name comparison is case-insensitive: "Výpis.gpc" and "výpis.gpc" collide when a ZIP is extracted
// on Windows or macOS, so they must be treated as one name here as well.
const key = (name) => name.toLowerCase();

// Makes file names unique by adding " (2)", " (3)", ... before the last extension.
// The first occurrence keeps its name; a generated name never equals any name in the input.
// Idempotent on already unique input.
export function uniqueNames(names) {
  const taken = new Set(names.map(key)); // every name in use: all inputs plus generated ones
  const used = new Set(); // names already handed out for an earlier position
  return names.map((name) => {
    if (!used.has(key(name))) {
      used.add(key(name));
      return name;
    }
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let n = 2;
    while (taken.has(key(`${stem} (${n})${ext}`))) n += 1;
    const candidate = `${stem} (${n})${ext}`;
    taken.add(key(candidate));
    used.add(key(candidate));
    return candidate;
  });
}

// ZIP archive of { name, bytes } entries, stored without compression (level 0).
// Names go through uniqueNames as a safety net, so two files can never overwrite each other
// in the entries object; for unique input the names are unchanged.
export function makeZip(files) {
  const names = uniqueNames(files.map((f) => f.name));
  const entries = {};
  files.forEach((f, i) => {
    entries[names[i]] = f.bytes;
  });
  return zipSync(entries, { level: 0 });
}

// "gpc-vypisy-2026-11-27.zip" for the local calendar date of `date`.
export function zipName(date = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `gpc-vypisy-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}.zip`;
}

// Saves bytes as a file in the browser: Blob URL, temporary <a download> link, revoked later.
// The only function in this module that uses the DOM.
export function downloadBytes(name, bytes, mime = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  // Revoking synchronously can cancel the download in some browsers (Safari); give it time first.
  setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

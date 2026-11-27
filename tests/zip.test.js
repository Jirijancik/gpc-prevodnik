// Synthetic tests for site/src/ui/download.js (docs/ARCHITECTURE.md §5 WP6). Invented names and bytes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "../site/vendor/fflate/fflate.js";
import { makeZip, uniqueNames, zipName } from "../site/src/ui/download.js";

const enc = (s) => new TextEncoder().encode(s);

test("makeZip round-trips through unzipSync, names with Czech letters included", () => {
  const files = [
    { name: "výpis_září_ř.gpc", bytes: enc("0074 invented line\r\n") },
    { name: "úč-1.gpc", bytes: enc("second file\r\n") },
    { name: "plain.gpc", bytes: enc("third\r\n") },
  ];
  const out = unzipSync(makeZip(files));
  assert.deepEqual(Object.keys(out).sort(), files.map((f) => f.name).sort());
  for (const f of files) {
    assert.deepEqual(new Uint8Array(out[f.name]), f.bytes, f.name);
  }
});

test("makeZip stores entries uncompressed (level 0)", () => {
  const content = enc("0123456789".repeat(50));
  const zip = Buffer.from(makeZip([{ name: "a.gpc", bytes: content }]));
  assert.ok(zip.indexOf(Buffer.from(content)) >= 0, "content bytes appear verbatim in the archive");
});

test("makeZip keeps every file even when names collide", () => {
  const files = [
    { name: "a.gpc", bytes: enc("first") },
    { name: "a.gpc", bytes: enc("second") },
  ];
  const out = unzipSync(makeZip(files));
  assert.deepEqual(Object.keys(out).sort(), ["a (2).gpc", "a.gpc"]);
  assert.deepEqual(new Uint8Array(out["a.gpc"]), enc("first"));
  assert.deepEqual(new Uint8Array(out["a (2).gpc"]), enc("second"));
});

test("uniqueNames: duplicate gets ' (2)' before the extension", () => {
  assert.deepEqual(uniqueNames(["a.gpc", "a.gpc"]), ["a.gpc", "a (2).gpc"]);
});

test("uniqueNames: several duplicates count up", () => {
  assert.deepEqual(uniqueNames(["a.gpc", "a.gpc", "a.gpc"]), ["a.gpc", "a (2).gpc", "a (3).gpc"]);
});

test("uniqueNames: a generated name never takes an input name that comes later", () => {
  assert.deepEqual(uniqueNames(["a.gpc", "a.gpc", "a (2).gpc"]), ["a.gpc", "a (3).gpc", "a (2).gpc"]);
});

test("uniqueNames: unique input is returned unchanged and is idempotent", () => {
  const names = ["výpis-září.gpc", "b.gpc", "c.gpc"];
  assert.deepEqual(uniqueNames(names), names);
  const once = uniqueNames(["x.gpc", "x.gpc", "x.gpc"]);
  assert.deepEqual(uniqueNames(once), once);
});

test("uniqueNames: only the last extension is treated as the extension", () => {
  assert.deepEqual(uniqueNames(["a.b.gpc", "a.b.gpc"]), ["a.b.gpc", "a.b (2).gpc"]);
});

test("uniqueNames: names without an extension get the suffix at the end", () => {
  assert.deepEqual(uniqueNames(["x", "x"]), ["x", "x (2)"]);
});

test("uniqueNames: Czech letters in duplicated names", () => {
  assert.deepEqual(uniqueNames(["září.gpc", "září.gpc"]), ["září.gpc", "září (2).gpc"]);
});

test("uniqueNames: comparison ignores case", () => {
  assert.deepEqual(uniqueNames(["Výpis.gpc", "výpis.gpc"]), ["Výpis.gpc", "výpis (2).gpc"]);
});

test("uniqueNames: empty input", () => {
  assert.deepEqual(uniqueNames([]), []);
});

test("zipName uses the local calendar date of the given Date", () => {
  assert.equal(zipName(new Date(2026, 10, 27)), "gpc-vypisy-2026-11-27.zip");
  assert.equal(zipName(new Date(2026, 10, 27, 23, 59)), "gpc-vypisy-2026-11-27.zip");
});

test("zipName pads month and day with zeros", () => {
  assert.equal(zipName(new Date(2026, 0, 5)), "gpc-vypisy-2026-01-05.zip");
});

test("zipName without an argument has the expected shape", () => {
  assert.match(zipName(), /^gpc-vypisy-\d{4}-\d{2}-\d{2}\.zip$/);
});

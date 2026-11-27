// Windows-1250 encoder (site/src/core/cp1250.js). Synthetic cases only, no real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeCp1250 } from "../site/src/core/cp1250.js";

// Bytes that cp1250 leaves undefined. Python decodes them to U+FFFD, so they must never be written.
const UNDEFINED_BYTES = [0x81, 0x83, 0x88, 0x90, 0x98];
const bytesOf = (s) => Array.from(encodeCp1250(s));

test("ASCII, including control characters, is written unchanged", () => {
  const ascii = Array.from({ length: 128 }, (_, i) => i);
  assert.deepEqual(bytesOf(String.fromCharCode(...ascii)), ascii);
  assert.deepEqual(bytesOf("\r\n"), [0x0d, 0x0a]);
});

test("Czech letters get their cp1250 bytes", () => {
  assert.deepEqual(bytesOf("áčďéěíňóřšťúůýž"),
    [0xe1, 0xe8, 0xef, 0xe9, 0xec, 0xed, 0xf2, 0xf3, 0xf8, 0x9a, 0x9d, 0xfa, 0xf9, 0xfd, 0x9e]);
  assert.deepEqual(bytesOf("ÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ"),
    [0xc1, 0xc8, 0xcf, 0xc9, 0xcc, 0xcd, 0xd2, 0xd3, 0xd8, 0x8a, 0x8d, 0xda, 0xd9, 0xdd, 0x8e]);
  // "Příliš žluťoučký kůň"
  assert.deepEqual(bytesOf("Příliš žluťoučký kůň"),
    [0x50, 0xf8, 0xed, 0x6c, 0x69, 0x9a, 0x20, 0x9e, 0x6c, 0x75, 0x9d, 0x6f, 0x75, 0xe8, 0x6b, 0xfd,
      0x20, 0x6b, 0xf9, 0xf2]);
});

test("Polish letters that cp1250 also has get their bytes", () => {
  assert.deepEqual(bytesOf("ĄąĘęŁłŃńŚśŹźŻż"),
    [0xa5, 0xb9, 0xca, 0xea, 0xa3, 0xb3, 0xd1, 0xf1, 0x8c, 0x9c, 0x8f, 0x9f, 0xaf, 0xbf]);
});

test("€ and typographic punctuation map to their cp1250 bytes", () => {
  assert.deepEqual(bytesOf("€"), [0x80]);                  // €
  assert.deepEqual(bytesOf("„"), [0x84]);                  // „
  assert.deepEqual(bytesOf("“"), [0x93]);                  // “
  assert.deepEqual(bytesOf("–"), [0x96]);                  // –
  assert.deepEqual(bytesOf("„“–"), [0x84, 0x93, 0x96]);
});

test("unmappable characters become one '?' each", () => {
  assert.deepEqual(bytesOf("ñ"), [0x3f]);                  // ñ, not in cp1250
  assert.deepEqual(bytesOf("中"), [0x3f]);                  // 中
  assert.deepEqual(bytesOf("\uFFFD"), [0x3f]);                  // replacement character
  assert.deepEqual(bytesOf("\u0081"), [0x3f]);                  // C1 control, undefined in cp1250
  assert.deepEqual(bytesOf("ññ"), [0x3f, 0x3f]);
});

test("an astral character (emoji) is one code point and becomes one '?'", () => {
  assert.deepEqual(bytesOf("\u{1F600}"), [0x3f]);
  assert.deepEqual(bytesOf("a\u{1F600}b"), [0x61, 0x3f, 0x62]);
  assert.equal(encodeCp1250("\u{1F600}\u{1F600}").length, 2);
});

test("iterates by code point: a letter plus a combining mark gives two bytes", () => {
  assert.deepEqual(bytesOf("ě"), [0x65, 0x3f]);           // e + combining caron
  assert.deepEqual(bytesOf("č"), [0xe8]);                  // precomposed č
});

test("returns a Uint8Array with one byte per code point", () => {
  const s = "Příliš \u{1F600} žluťoučký";
  const out = encodeCp1250(s);
  assert.ok(out instanceof Uint8Array);
  assert.equal(out.length, Array.from(s).length);
});

test("table agrees with TextDecoder('windows-1250') for every byte except the five undefined ones", () => {
  const dec = new TextDecoder("windows-1250");
  for (let b = 0x00; b <= 0x7f; b++) {
    assert.deepEqual(bytesOf(dec.decode(Uint8Array.of(b))), [b], `ASCII byte 0x${b.toString(16)}`);
  }
  for (let b = 0x80; b <= 0xff; b++) {
    if (UNDEFINED_BYTES.includes(b)) continue;
    const ch = dec.decode(Uint8Array.of(b));
    assert.deepEqual(bytesOf(ch), [b],
      `byte 0x${b.toString(16)} decodes to U+${ch.codePointAt(0).toString(16).toUpperCase()}`);
  }
});

test("no BMP character is encoded as an undefined byte, and every high byte decodes back to its character", () => {
  const dec = new TextDecoder("windows-1250");
  for (let cp = 0; cp <= 0xffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;                 // lone surrogates are not characters
    const ch = String.fromCodePoint(cp);
    const b = encodeCp1250(ch)[0];
    assert.ok(!UNDEFINED_BYTES.includes(b), `U+${cp.toString(16)} must not become 0x${b.toString(16)}`);
    if (b >= 0x80) assert.equal(dec.decode(Uint8Array.of(b)), ch, `U+${cp.toString(16)}`);
  }
});

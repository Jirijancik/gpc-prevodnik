#!/usr/bin/env bash
# Vendors the third-party browser files into site/vendor/ from the npm registry tarballs.
# Pinned here: the package versions, the sha512 integrity of each tarball (as npm publishes it)
# and the sha256 of each copied file. Everything is checked in a temp dir before site/vendor/
# is touched. Idempotent: rerunning rewrites the same files and the same README.md.
# Needs: node/npm, tar, openssl, sha256sum or shasum.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR="$ROOT/site/vendor"

PDFJS_VERSION="6.5.438"
PDFJS_INTEGRITY="sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=="
PDFJS_MIN_SHA256="522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42"
PDFJS_WORKER_SHA256="b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31"

FFLATE_VERSION="0.8.3"
FFLATE_INTEGRITY="sha512-tbZNuJrLwGUp3zshBtdy4W+ORxZuIh8a5ilyIEQDC5rY1f3U20JMry0Ll3WBzU58EZKsEuJFXhb5gwv8CsPvgA=="
FFLATE_SHA256="b7ca4450b19559a1d50eb381adcee94b82449674be4cd17789d9beba7e6122a1"

die() { echo "vendor.sh: $*" >&2; exit 1; }

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# verify FILE EXPECTED LABEL: fails unless the sha256 of FILE equals EXPECTED.
verify() {
  local got
  got="$(sha256_of "$1")"
  [ "$got" = "$2" ] || die "sha256 mismatch for $3: got $got, expected $2"
  echo "  ok  $3  $got"
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# fetch PKG VERSION INTEGRITY: npm pack into its own directory, then check the tarball's sha512.
fetch() {
  local dir="$TMP/$1" tgz got
  mkdir -p "$dir"
  (cd "$dir" && npm pack "$1@$2" --pack-destination "$dir" --silent >/dev/null) \
    || die "npm pack $1@$2 failed"
  tgz="$dir/$1-$2.tgz"
  [ -f "$tgz" ] || die "npm pack did not produce $1-$2.tgz"
  got="sha512-$(openssl dgst -sha512 -binary "$tgz" | openssl base64 -A)"
  [ "$got" = "$3" ] || die "tarball integrity mismatch for $1@$2: got $got"
  echo "tarball $1@$2  integrity ok"
}

fetch pdfjs-dist "$PDFJS_VERSION" "$PDFJS_INTEGRITY"
fetch fflate "$FFLATE_VERSION" "$FFLATE_INTEGRITY"

# Extract only the members we need, then stage the output files in $TMP/out.
mkdir -p "$TMP/x/pdfjs" "$TMP/x/fflate" "$TMP/out/pdfjs" "$TMP/out/fflate"
tar -xzf "$TMP/pdfjs-dist/pdfjs-dist-$PDFJS_VERSION.tgz" -C "$TMP/x/pdfjs" \
  package/legacy/build/pdf.min.mjs package/legacy/build/pdf.worker.min.mjs package/LICENSE
tar -xzf "$TMP/fflate/fflate-$FFLATE_VERSION.tgz" -C "$TMP/x/fflate" \
  package/esm/browser.js package/LICENSE

cp "$TMP/x/pdfjs/package/legacy/build/pdf.min.mjs"        "$TMP/out/pdfjs/pdf.min.mjs"
cp "$TMP/x/pdfjs/package/legacy/build/pdf.worker.min.mjs" "$TMP/out/pdfjs/pdf.worker.min.mjs"
cp "$TMP/x/pdfjs/package/LICENSE"                         "$TMP/out/pdfjs/LICENSE"
cp "$TMP/x/fflate/package/esm/browser.js"                 "$TMP/out/fflate/fflate.js"
cp "$TMP/x/fflate/package/LICENSE"                        "$TMP/out/fflate/LICENSE"

echo "sha256 checks:"
verify "$TMP/out/pdfjs/pdf.min.mjs"        "$PDFJS_MIN_SHA256"    "pdfjs/pdf.min.mjs"
verify "$TMP/out/pdfjs/pdf.worker.min.mjs" "$PDFJS_WORKER_SHA256" "pdfjs/pdf.worker.min.mjs"
verify "$TMP/out/fflate/fflate.js"         "$FFLATE_SHA256"       "fflate/fflate.js"

# Replace the vendored folders wholesale so nothing stale survives a version change.
mkdir -p "$VENDOR"
rm -rf "$VENDOR/pdfjs" "$VENDOR/fflate"
cp -R "$TMP/out/pdfjs" "$TMP/out/fflate" "$VENDOR/"

# The README is generated from the pins above and contains no dates, so reruns are byte-identical.
cat > "$VENDOR/README.md" <<EOF
# Vendored third-party files

Written by \`tools/vendor.sh\`. Do not edit by hand; rerun the script to refresh these files.
Nothing here is fetched at runtime: the site serves these files from its own origin.

| Package | Version | Source tarball | Tarball integrity (sha512, as published by npm) |
|---|---|---|---|
| pdfjs-dist | $PDFJS_VERSION | https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-$PDFJS_VERSION.tgz | $PDFJS_INTEGRITY |
| fflate | $FFLATE_VERSION | https://registry.npmjs.org/fflate/-/fflate-$FFLATE_VERSION.tgz | $FFLATE_INTEGRITY |

| File | From the tarball | sha256 |
|---|---|---|
| \`pdfjs/pdf.min.mjs\` | \`package/legacy/build/pdf.min.mjs\` | $PDFJS_MIN_SHA256 |
| \`pdfjs/pdf.worker.min.mjs\` | \`package/legacy/build/pdf.worker.min.mjs\` | $PDFJS_WORKER_SHA256 |
| \`pdfjs/LICENSE\` | \`package/LICENSE\` | $(sha256_of "$VENDOR/pdfjs/LICENSE") |
| \`fflate/fflate.js\` | \`package/esm/browser.js\` | $FFLATE_SHA256 |
| \`fflate/LICENSE\` | \`package/LICENSE\` | $(sha256_of "$VENDOR/fflate/LICENSE") |

The legacy pdf.js build is used on purpose: it runs in older browsers and it is the build that Node 22 runs
in the tests.
EOF

echo "wrote $VENDOR/README.md"
echo "site/vendor now contains:"
(cd "$VENDOR" && find . -type f | sort)

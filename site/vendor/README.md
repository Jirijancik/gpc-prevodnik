# Vendored third-party files

Written by `tools/vendor.sh`. Do not edit by hand; rerun the script to refresh these files.
Nothing here is fetched at runtime: the site serves these files from its own origin.

| Package | Version | Source tarball | Tarball integrity (sha512, as published by npm) |
|---|---|---|---|
| pdfjs-dist | 6.5.438 | https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz | sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA== |
| fflate | 0.8.3 | https://registry.npmjs.org/fflate/-/fflate-0.8.3.tgz | sha512-tbZNuJrLwGUp3zshBtdy4W+ORxZuIh8a5ilyIEQDC5rY1f3U20JMry0Ll3WBzU58EZKsEuJFXhb5gwv8CsPvgA== |

| File | From the tarball | sha256 |
|---|---|---|
| `pdfjs/pdf.min.mjs` | `package/legacy/build/pdf.min.mjs` | 522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42 |
| `pdfjs/pdf.worker.min.mjs` | `package/legacy/build/pdf.worker.min.mjs` | b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31 |
| `pdfjs/LICENSE` | `package/LICENSE` | 0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594 |
| `fflate/fflate.js` | `package/esm/browser.js` | b7ca4450b19559a1d50eb381adcee94b82449674be4cd17789d9beba7e6122a1 |
| `fflate/LICENSE` | `package/LICENSE` | 0a1df3a083d0c010560aa342e87959c8c1070e6fd54545741f083f22d0c8b551 |

The legacy pdf.js build is used on purpose: it runs in older browsers and it is the build that Node 22 runs
in the tests.

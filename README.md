# gpc-prevodnik

Převod bankovních výpisů z PDF do formátu GPC (ABO) pro import do účetních programů.

Aplikace: https://jirijancik.github.io/gpc-prevodnik/

## Pro uživatele

### Co aplikace dělá

Převádí PDF výpisy z účtů u Raiffeisenbank, Fio banky, České spořitelny, UniCredit Bank a Komerční banky na soubory GPC (ABO). Z každého výpisu vznikne jeden soubor `.gpc` se stejným názvem jako PDF. Soubor GPC pak importujete do účetního programu.

Před převodem se každý výpis zkontroluje: součet příjmů, součet výdajů a konečný zůstatek musí sedět s údaji na výpisu. Pokud nesedí, soubor `.gpc` se nevytvoří.

### Podporované banky

- Raiffeisenbank (Raiffeisenbank a.s.)
- Fio banka (Fio banka, a.s.)
- Česká spořitelna (Česká spořitelna, a.s.)
- UniCredit Bank (UniCredit Bank Czech Republic and Slovakia)
- Komerční banka (SWIFT kód: KOMBCZPP)

Banka se pozná automaticky podle obsahu PDF. Výpisy z různých bank lze přidat najednou.

### Jak aplikaci použít

1. Otevřete https://jirijancik.github.io/gpc-prevodnik/.
2. Přetáhněte PDF výpisy do oblasti „Přetáhněte sem PDF výpisy“, nebo klikněte na tlačítko „Vybrat soubory…“ a soubory vyberte.
3. Během převodu se ukazuje průběh, například „Převádím… 2 / 5“. Oblast pro přetažení a tlačítko jsou v té chvíli skryté a další soubory se nepřidávají.
4. Po dokončení se zobrazí souhrn a tabulka výsledků pro soubory, které jste právě převedli. Soubor se stavem OK stáhnete tlačítkem „Stáhnout .gpc“. Pokud je souborů se stavem OK víc, můžete je stáhnout všechny najednou tlačítkem „Stáhnout vše (ZIP)“ v jednom archivu.
5. Chcete-li převést další výpisy, stiskněte „Převést další soubory“. Tabulka se vymaže a aplikace se vrátí na začátek. Výpisy z předchozí dávky se do nové nepřenášejí.

Jedno přetažení nebo jeden výběr souborů je jedna dávka. Soubory, které nejsou PDF, se vynechají a aplikace to oznámí větou „Vynecháno souborů, které nejsou PDF: N“. Pokud přetažené soubory žádné PDF neobsahují, zůstane aplikace na začátku a věta se zobrazí.

### Stavy výsledků

| Stav | Význam |
|---|---|
| OK | Výpis je převeden a soubor `.gpc` lze stáhnout. Podrobnosti: banka, počet pohybů, měna, číslo výpisu, období a zůstatky. |
| PŘESKOČENO | Soubor se nepřevedl a `.gpc` nevznikl. Důvod je v podrobnostech: nejde o výpis z podporované banky, je to stejný výpis jako jiný soubor v seznamu, PDF neobsahuje text (pravděpodobně jde o sken), nebo na výpisu chybí údaj, který aplikace potřebuje. |
| CHYBA | Soubor nešlo přečíst (například je chráněný heslem nebo poškozený), nebo načtené pohyby nesedí s údaji na výpisu. Důvod je v podrobnostech. `.gpc` nevznikl a výpis je potřeba zpracovat ručně. |

Pod tabulkou je souhrn, například „Hotovo. Převedeno: 7, přeskočeno: 1, chyby: 0.“ Pokud je některý výpis ve stavu CHYBA nebo je přeskočen kvůli chybějícímu údaji, zobrazí se věta „U některých výpisů nesedí kontrola, nešlo je přečíst nebo jim v PDF chybí potřebný údaj. Soubor .gpc pro ně nevznikl, zpracujte je ručně.“

### Poznámky

- Popis pohybu se do souboru GPC vejde jen na 20 znaků. Delší text se zkrátí.
- U plateb na zahraniční IBAN a u plateb kartou je protiúčet v souboru GPC vyplněn nulami.
- Soubory `.gpc` jsou v kódování Windows-1250.
- Stejný výpis uložený dvakrát ve stejné dávce (například jako „název (1).pdf“) se převede jen jednou. Soubory se zpracovávají podle názvu, takže původní výpis je zpracován první a kopie dostane stav PŘESKOČENO.
- Pokud některý pohyb má vyplněný sloupec Poplatek, u stavu OK se zobrazí upozornění POZOR. Údaje je vhodné zkontrolovat.
- Stránka běží na GitHub Pages, které verzi drží v mezipaměti zhruba 10 minut. Po aktualizaci proto může pomoct stránku jednou obnovit. Verze aplikace je uvedena v zápatí.
- U výpisů České spořitelny, UniCredit Bank a Komerční banky chybí číselné ID pohybu, proto je číslo dokladu v souboru GPC složené z roku, čísla výpisu a pořadí pohybu na výpisu (2 + 3 + 4 číslice).
- U výpisů České spořitelny, UniCredit Bank a Komerční banky kontroluje převodník kromě součtů i počet pohybů, pokud ho výpis uvádí.
- U výpisů České spořitelny se symbol delší než 4 číslice v řádku konstantního symbolu bere jako specifický symbol. Krátký specifický symbol u platby bez konstantního symbolu od konstantního rozlišit nejde a uloží se jako konstantní.
- Výběr z bankomatu má u všech bank popis „Výběr z bankomatu“.
- U výpisů České spořitelny se u plateb kartou jako popis použije místo a název obchodníka z výpisu, datum valuty je datum transakce.
- U výpisů UniCredit Bank se u plateb kartou jako popis použije název obchodníka z výpisu. Datum valuty je datum ze sloupce Valuta, a pokud je prázdný, datum ze sloupce Datum.
- U výpisů UniCredit Bank se variabilní, konstantní a specifický symbol čtou jen z řádku detailu pohybu, který začíná označením VS, KS nebo SS. Vzorové výpisy, podle kterých byl převodník napsán, žádné symboly neobsahovaly, proto symboly po prvním převodu zkontrolujte.
- Soubory .gpc z výpisů Komerční banky jsou zapsané stejně jako výpisy, které vydává sama banka (formát KM, čísla účtů ve vnitřním formátu), aby je účetní program načetl ovladačem pro Komerční banku.
- U výpisů Komerční banky je popis pohybu název protistrany, u plateb kartou název obchodníka. Pokud název protistrany chybí nebo jde o pohyb mezi vlastními účty, popisem je druh pohybu. Datum valuty je údaj Datum transakce z výpisu, pokud je vytištěný, jinak datum zaúčtování.

### Ochrana údajů

Výpisy se zpracovávají jen ve vašem prohlížeči. Nikam se neodesílají.

## For developers

This is a browser port of `reference/vypisy_pdf_na_gpc.py`. The site is static: no server, no build step, and no dependencies to install. The Python script is the behavioural reference. Where the port and the Python disagree, the Python wins, except for the decisions listed in `docs/ARCHITECTURE.md` section 7.

### Requirements

- Node 22 for `npm test` (CI also uses Node 22).
- Python 3 for `npm run serve`, and for `tools/dump_words.py`, which also needs `pdfplumber`.
- npm for `tools/vendor.sh`, which uses `npm pack`.

### Layout

```
site/                         the only folder deployed to GitHub Pages
  index.html  .nojekyll  css/app.css
  src/core/                  pure logic, runs in the browser and in Node 22
    errors.js        SkipError
    text.js          helpers ported from the Python script
    pdf-loader.js    loads the vendored pdf.js, bytes -> PageWords[]
    pywords.js       pdf.js page -> pdfplumber-compatible words
    bank-rb.js       Raiffeisenbank reader
    bank-fio.js      Fio reader
    bank-cs.js       Česká spořitelna reader
    bank-uc.js       UniCredit Bank reader
    bank-kb.js       Komerční banka reader
    banks.js         BANKS registry and detectBanks
    cp1250.js        Windows-1250 encoder
    gpc.js           GPC line writer
    convert.js       batch pipeline
  src/ui/
    app.js           DOM wiring
    download.js      downloads, ZIP, file names
  vendor/            third-party code, see site/vendor/README.md
tests/               node --test: helpers.js and *.test.js
tools/               vendor.sh, dump_words.py
reference/           vypisy_pdf_na_gpc.py (the Python original)
docs/ARCHITECTURE.md design, work packages, decisions
.github/workflows/pages.yml  deployment
package.json  README.md  LICENSE  .gitignore
```

### Conventions

- Plain ES modules. Every import has the `.js` extension. Paths are relative (`./`, `../`), never starting with `/`.
- `site/src/core/**` must not use `document`, `window`, `navigator` or Node built-ins, so the same code runs in the browser and in Node 22.
- No dependencies in `package.json`. Third-party code lives only under `site/vendor/`.
- Money is kept as integer haléře. Statement dates are `{ y, m, d }` objects, never JS `Date`.

### Commands

```
npm test          # node --test "tests/*.test.js"
npm run serve     # python3 -m http.server 8000 -d site, then open http://localhost:8000/
```

- Tests that need real data are skipped with the message `test-data chybí` when `test-data/` is missing, so a clone without test data passes.
- The site must be served over http(s). ES modules do not load from `file://`.

Test files:

- `tests/words.test.js`: pdf.js word extraction compared with `words.json`.
- `tests/golden.test.js`: the whole pipeline compared with `expected/<stem>.gpc`, fed from `words.json` (no pdf.js).
- `tests/e2e.test.js`: the whole pipeline from the PDF bytes.
- Unit tests for cp1250, gpc, text, convert, charsToWords and zip use invented data and always run.

### Test data and words.json

`test-data/` is gitignored and holds real statements. It contains:

- the statement PDFs,
- `expected/<stem>.gpc`, the expected GPC output for each PDF (compared byte for byte),
- `words.json`, the word positions of each PDF.

To create the expected files, run the Python reference on a folder of statements: `python3 reference/vypisy_pdf_na_gpc.py <folder>`. It writes one `.gpc` next to each PDF. It waits for Enter at the end; add `< /dev/null` to skip the wait. Copy the results into `test-data/expected/`.

To create `words.json`, install `pdfplumber` (`pip install pdfplumber`) and run:

```
python3 tools/dump_words.py <pdfDir> test-data/words.json
```

The file is keyed by PDF file name. Each value is an array with one entry per page, `{ width, height, words: [{ text, x0, x1, top }] }`, containing upright words only in pdfplumber order.

### Vendored libraries

- `site/vendor/pdfjs/`: pdf.js 6.5.438, legacy build (`pdf.min.mjs`, `pdf.worker.min.mjs`), Apache-2.0.
- `site/vendor/fflate/fflate.js`: fflate 0.8.3, MIT.
- The LICENSE files are kept beside them. `site/vendor/README.md` lists versions, source tarballs and sha256 hashes.

`tools/vendor.sh` re-creates the vendored files. It downloads the pinned npm packages into a temporary folder, copies the files, verifies the sha256 hashes of the pdf.js files, and writes `site/vendor/README.md`. Versions and hashes are set in the script. It is safe to run again. The legacy build is deliberate: it supports older browsers and is the build that runs in Node. Do not edit vendored files by hand.

### Adding a bank

1. Add `site/src/core/bank-<name>.js` with a parse function that takes `PageWords[]` and returns `{ header, txns }`, as `bank-rb.js` and `bank-fio.js` do. The data shapes are in `docs/ARCHITECTURE.md` section 1.
2. Add an entry `{ name, marks, parse }` to `BANKS` in `site/src/core/banks.js`. Detection is a substring test of `marks` against the text of the first page.
3. Add golden files: the statement PDFs and their `expected/<stem>.gpc` in `test-data/`, then regenerate `words.json` with `tools/dump_words.py`.
4. Update the list of supported banks in the page header (`site/index.html`) and in this README.

### Deployment

- The GitHub Pages source is GitHub Actions. `.github/workflows/pages.yml` runs on push to `main` and on manual dispatch. Job `test` runs `node --test "tests/*.test.js"` on Node 22. Job `deploy` uploads `site/` and deploys it.
- Only `site/` is published. `reference/`, `tests/` and `docs/` are not.
- One-time setup of Pages for the repository: `gh api -X POST repos/Jirijancik/gpc-prevodnik/pages -f build_type=workflow`.
- Live URL: https://jirijancik.github.io/gpc-prevodnik/. All URLs are relative, and the pdf.js worker is resolved from `import.meta.url`, so the site works from a sub-path.
- GitHub Pages caches the site for about 10 minutes. Bump the `APP_VERSION` constant (shown in the footer) for each release, so users can see which version they run and know that one reload may be needed.

### Privacy guard

`site/index.html` sets a Content-Security-Policy meta tag with `connect-src 'none'`, `script-src 'self'` and `form-action 'none'`. A meta tag does not apply to the worker. The worker makes no requests because no fetch URLs are configured. See `docs/ARCHITECTURE.md` section 3.

### No real data

- Never commit real statement data, and never copy values from `test-data/` into code, tests, fixtures, comments or commit messages. That includes names, account numbers, variable symbols, amounts and message texts. Synthetic fixtures use invented values only.
- `.gitignore` excludes `test-data/`, `local/`, `*.pdf` and `*.gpc`. These patterns do not replace a check. Before the first push, search the tree for account numbers and names that occur in `test-data/`.

## Licence

Projekt je vydán pod licencí MIT, viz soubor [LICENSE](LICENSE).

Knihovny třetích stran ve složce `site/vendor/` zůstávají pod svými vlastními licencemi: pdf.js pod Apache-2.0 a fflate pod MIT. Jejich licenční soubory jsou v `site/vendor/pdfjs/` a `site/vendor/fflate/`, přehled verzí je v `site/vendor/README.md`.

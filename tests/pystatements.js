// Invented Raiffeisenbank / Fio PageWords for tests/pysemantics.test.js. Every value is made up. Each case puts
// a code point where JS and Python disagree by default (U+FEFF is JS whitespace only; U+001C-U+001F and U+0085
// are Python whitespace only; `.` and `$` treat line terminators differently) into a place the readers parse.
// The expected results in pysemantics.test.js come from reference/vypisy_pdf_na_gpc.py run on these pages.

const W = 600;
const H = 800;

// rows: [[top, [[x0, "text"], ...]], ...] -> PageWords
function page(rows) {
  const words = [];
  for (const [top, items] of rows) {
    for (const [x0, text] of items) words.push({ text, x0, x1: x0 + 5 * text.length, top });
  }
  return { width: W, height: H, words };
}
// tokens laid out from x, one word each, 6 pt per character + 3 pt gap
function at(x, tokens) {
  const out = [];
  for (const t of tokens) {
    out.push([x, t]);
    x += 6 * t.length + 3;
  }
  return out;
}
const sp = (s) => s.split(" ");

// One Raiffeisenbank transaction (an outgoing payment of 200.00 without a counter-account name).
export function rbStatement({ name = sp("Testovací firma"), posted = "10.03.2025", fee = null, msg = [] } = {}) {
  const amount = fee ? [[470, fee], [500, "-200.00"], [550, "CZK"]] : [[500, "-200.00"], [550, "CZK"]];
  return [page([
    [20, at(20, sp("Raiffeisenbank a.s."))],
    [40, at(20, sp("Číslo účtu: 1234567890/5500 CZK"))],
    [55, at(20, [...sp("Název účtu:"), ...name])],
    [70, at(20, sp("Pořadové č. výpisu: 7 za období: 1. 3. 2025 - 31. 3. 2025"))],
    [85, at(20, sp("Počáteční zůstatek: 1 000.00"))],
    [100, at(20, sp("Příjmy celkem: 0.00"))],
    [115, at(20, sp("Výdaje celkem: 200.00"))],
    [130, at(20, sp("Konečný zůstatek: 800.00"))],
    [200, [[20, "Datum"], [100, "Kategorie"], [250, "Typ"], [400, "VS"], [470, "Poplatek"]]],
    [212, at(20, sp("Kód transakce"))],
    [270, [[20, posted], [100, "Platba"], ...at(250, sp("Odchozí platba")), ...amount]],
    [281, [[20, "10.03.2025"], ...at(250, msg)]],
    [292, [[20, "1000000002"]]],
    [780, at(20, sp("Strana 1"))],
  ])];
}

// One Fio transaction (a card payment of 30,00 by default).
export function fioStatement({ owner = sp("Testovací spolek, z.s., Ulice 1"), amount = "-30,00",
  op = sp("Platba kartou"), detail = sp("Nákup: OBCHOD TEST, Praha"), sym = sp("VS: 4444"), credit = "0,00",
  debit = "-30,00", closing = "70,00" } = {}) {
  return [page([
    [20, at(20, sp("BIC: FIOBCZPP"))],
    [40, at(20, sp("Číslo účtu: 2000000001/2010"))],
    [55, at(20, sp("Číslo výpisu: 4/2025"))],
    [70, at(20, sp("Výpis za období 1.4.2025 - 30.4.2025"))],
    [85, at(20, sp("Měna účtu Kč"))],
    [100, at(20, [...sp("Majitel účtu:"), ...owner])],
    [115, at(20, sp("Starý zůstatek 100,00"))],
    [130, at(20, [...sp("Suma příjmů"), credit])],
    [145, at(20, [...sp("Suma výdajů"), debit])],
    [160, at(20, [...sp("Nový zůstatek"), closing])],
    [200, [[20, "Datum"], [50, "účtování"], [100, "Operace"], [300, "Číslo"], [335, "účtu"], [540, "Částka"]]],
    [212, at(20, sp("Uživatelský symbol"))],
    [270, [[20, "05.04.2025"], ...at(100, op), [540, amount]]],
    [281, [[20, "05.04.2025"], ...at(100, detail)]],
    [292, [[20, "20000000002"], ...at(100, sym)]],
    [770, at(20, sp("Fio banka, a.s."))],
  ])];
}

export const CASES = {
  "RB: U+FEFF at the end of the message stays (Python strip keeps it)": rbStatement({ msg: ["Za", "zboží﻿"] }),
  "RB: U+0085 and U+001C around the message are stripped": rbStatement({ msg: ["\u0085Za", "zboží\u001c"] }),
  "RB: VS: followed by U+0085 is still a symbol": rbStatement({ msg: ["VS:\u0085", "321"] }),
  "RB: PK: split(None, 1) splits at U+0085": rbStatement({ msg: ["PK:\u0085", "4111", "OBCHOD;", "12,50", "EUR"] }),
  "RB: fee stripped of U+001F": rbStatement({ fee: "5,00\u001f" }),
  "RB: account name keeps U+FEFF and runs over U+2028 (Python .)": rbStatement({ name: ["Firma Test﻿"] }),
  "RB: a date with a final \\n starts a transaction (Python $)": rbStatement({ posted: "10.03.2025\n" }),
  "Fio: owner name keeps U+FEFF": fioStatement({ owner: ["Firma﻿,", "Ulice", "1"] }),
  "Fio: Nákup: followed by U+0085": fioStatement({ detail: ["Nákup:\u0085OBCHOD,", "Praha"] }),
  "Fio: VS: U+001F number": fioStatement({ sym: ["VS:\u001f", "4444"] }),
  "Fio: amount with a final \\n (Python $ and Decimal strip)": fioStatement({ amount: "-30,00\n" }),
};

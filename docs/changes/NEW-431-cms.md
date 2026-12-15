# NEW-431 (CMS): formatCurrency hid paisa/cents

- **Issue:** amounts with paisa were shown rounded: `1500.55` read "Rs 1,501"; `USD 1500.5` read "US$1,500.5".
- **Root cause:** `src/lib/utils.ts#formatCurrency` used `Intl.NumberFormat('en-PK', {style:'currency', minimumFractionDigits: 0})`. ICU treats PKR as a zero-decimal currency, so the maximum stayed 0; for USD the maximum stayed 2 but the minimum was 0.
- **Pattern reused:** `src/lib/money.ts#toMinor` (integer minor units, no float arithmetic).
- **Fix:** whole amounts show no decimals ("Rs 5,000", unchanged); any amount with paisa shows exactly two ("Rs 1,500.50"). The whole-or-not test runs on minor units.
- **Regression test:** `tests/lib/new-431-format-currency.test.ts` (5 of 6 cases red on the old code).
- **Result:** vitest 1106 tests; three unrelated files failed once under load and pass alone (31/31); `tsc --noEmit` clean; lint shows only existing warnings. Not checked in a browser.

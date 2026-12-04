# Diagnostyka fizyki kulki

Nagranie i analiza zachowania kulki w działającej grze (task: kulka „podskakuje / gubi klatki /
teleportuje się", wykrywanie kolizji gruntem). Skrypty startują prawdziwą grę w headless
Chromium przez dev server, więc wyniki odpowiadają temu, co widać w przeglądarce.

## Zależności (jednorazowo, poza `package.json`)

```bash
npm i --no-save puppeteer-core @sparticuz/chromium
```

Paczki lądują w `node_modules/` bez zmian w `package.json` (`.gitignore` je pomija). Jeśli
Chromium nie startuje na danej maszynie, dogrywaj brakujące biblioteki systemowe i ustaw
`LD_LIBRARY_PATH` na katalog z bibliotekami paczki (w tym środowisku sandbox:
`LD_LIBRARY_PATH=/tmp/br/libs/lib`).

## Dev server

```bash
npm run dev        # http://127.0.0.1:5175
```

Skrypty zakładają `http://127.0.0.1:5175` (da się podać inny URL jako trzeci argument).

## Nagranie

```bash
node tools/diagnostics/record-balls.cjs                       # → tools/diagnostics/out/balls.json
node tools/diagnostics/record-balls.cjs /tmp/xxx.json 900     # własna ścieżka i liczba klatek
```

Co robi: wyłącza trainery, wchodzi w stół, po ~5,5 s instaluje rejestrator na `engine.step`
(adresy `$47/$4a/$4c`, `$51..$5a`, `$61/$62/$66/$67`, `$91/$9c/$9e`, `$34/$36`, rejestr CPU
oraz tabela pól `$3e22..$3e4b`), puszcza F1 (launch) i zapisuje 600 klatek lotu.

## Analiza

```bash
node tools/diagnostics/analyze-balls.mjs [nagranie.json]
```

Wypisuje: zmiany każdego rejestrowanego adresu w czasie, najbardziej ruchome wpisy tablicy
pól, reverse'y kierunku ruchu (z wartościami `$47/$4a/$4c` w klatce reverse'a — to jest
główne narzędzie do śledzenia „skaczącej" kulki) oraz klatki z `$47 = 0`.

Wyniki analizy trafiają do katalogu `tools/diagnostics/out/` (pomijanego przez git).

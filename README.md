# MECHANICUS — Commodore 64 (1991) → React + TypeScript + Phaser 3 + WebSid WASM + PWA

Port przeglądarkowy pinballa **MECHANICUS** (1991, **CP Verlag**, **Hitech Studio**; kod: *Andrew Miller*,
grafika: *Tohi*, muzyka: *Markus Müller / Sidbusters*). Działa w 100% offline jako jeden plik HTML, jako PWA
albo jako paczka dla portali z grami.

Zamiast pisać grę od nowa, port uruchamia **oryginalny kod maszynowy 6510** z plików `asm/` na wbudowanym
emulatorze C64 (CPU + VIC-II + 2×CIA + rejestry SID). Dzięki temu fizyka kulki, wszystkie trzy stoły,
intro, menu, muzyka i highscores zachowują się dokładnie jak na prawdziwym C64. Wokół emulatora działa
nowoczesny interfejs przeniesiony z projektu WOZZLE: opcje grafiki i dźwięku, shader CRT, przyciski
dotykowe, pauza, pełny ekran i trainery.

Usunięte zostało wszystko, co nie należy do gry: cracktro (`MECHANICUS -CPS`), loader IEC/fastloader
stacji 1541 oraz wywoływany na starcie NTSC-fixer dopisany w wersji crackowanej. Mechanicus nie miał
edytora, więc port go nie zawiera.

---

## Spis treści
1. [Architektura projektu](#architektura-projektu)
2. [Jak działa port (emulator i oryginalny kod)](#1-jak-działa-port)
3. [Stoły, intro i highscores](#2-stoły-intro-i-highscores)
4. [Trainery: nieskończone kulki i czas](#3-trainery)
5. [Dźwięk (SID → WebSid WASM)](#4-dźwięk)
6. [Grafika i interfejs](#5-grafika-i-interfejs)
7. [Sterowanie](#6-sterowanie)
8. [Uruchamianie, testy, budowanie i wdrażanie](#7-uruchamianie-budowanie-i-wdrażanie)

---

## Architektura projektu

```text
asm/
├── MECHANICUS [GP].asm        # Program główny (intro, menu, highscores, muzyka) — $07d4–$fff5
└── LEVEL 1/2/3 .asm           # Trzy spakowane stoły, doczytywane przez grę do $1c00
tools/
├── asm2bin.py                 # Minimalny asembler składni KickAssembler (z mapą pokrycia bajtów)
├── build-data.mjs             # asm/ → src/mechanicus/data/mechanicusBinary.ts   (npm run data)
└── build-logo.mjs             # logo z menu (uruchomionego w emulatorze) → ikony   (npm run data:logo)
src/
├── App.tsx                    # Powłoka React: nagłówek, pauza, opcje, pomoc, przyciski dotykowe
└── mechanicus/
    ├── data/
    │   ├── mechanicusBinary.ts    # AUTO: obraz programu, 3 stoły, font menu (deflate + base64)
    │   └── webSidWasmBinary.ts    # Silnik WebSid (WASM, deflate + base64)
    ├── emu/
    │   ├── cpu6502.ts             # Rdzeń NMOS 6510 (z nielegalnymi opkodami i trybem BCD)
    │   ├── c64.ts                 # VIC-II (raster, sprite'y, bitmapy, tryby tekstowe), CIA, klawiatura, palety
    │   └── mechanicusMachine.ts   # Start gry, podawanie stołów loaderowi, trainery, zapis highscores
    ├── audio/
    │   ├── webSid6581Core.ts      # WebSid sterowany rejestr po rejestrze (profile 6581 R2/R4, 8580)
    │   └── sidAudio.ts            # Kolejka zapisów SID z każdej klatki → Web Audio
    ├── graphics/crtShader.ts      # Nakładka WebGL „CRT raster” (kolor / B/W / mono)
    ├── input/keyboardMap.ts       # Klawiatura PC → matryca klawiatury C64
    ├── phaser/
    │   ├── MechanicusScene.ts     # Pętla 50,125 Hz PAL, tekstura ekranu, wejście, polecenia z UI
    │   ├── MechanicusBridge.ts    # Szyna React ↔ Phaser
    │   ├── screenLayout.ts        # Skalowanie z kwadratowym pikselem (pełna ramka PAL / przycięta)
    │   ├── canvasResize.ts        # Synchronizacja rozmiaru canvasa
    │   └── createMechanicusGame.ts
    ├── components/                # SettingsModal, TouchControls, HelpOverlay, C64BitmapText (oryginalny font)
    └── settings.ts                # Ustawienia w localStorage (dźwięk zawsze startuje wyłączony)
scripts/                           # Build PWA/portali, ikony, testy (node --test)
```

## 1. Jak działa port

- `tools/build-data.mjs` asembluje `asm/` (`tools/asm2bin.py`) i zapisuje dokładnie te bajty, które są
  zdefiniowane w źródłach: obraz programu `$07d4–$fff5`, trzy spakowane stoły (tak jak loader czyta je
  z dyskietki) oraz font menu `$ca00–$cbff`. Wynik jest kompresowany i osadzany w kodzie.
- `MechanicusMachine.boot()` ładuje obraz i startuje od oryginalnego punktu wejścia `$0af3`: intro `$8000`,
  potem menu, highscores i gra. Wywołanie fastloadera (`jsr $0987` pod `$08ec`) jest przechwytywane:
  wybrany stół trafia od razu do `$1c00`, po czym gra sama go rozpakowuje (`jmp $1f80`).
- Emulator nie używa ROM-ów (gra ich nie czyta). Sterowanie trafia do gry przez matrycę klawiatury CIA.
  RESTORE to prawdziwe NMI.
- Scena Phaser liczy klatki akumulatorem czasu (50,125 Hz PAL, niezależnie od odświeżania monitora),
  przy przeskoku nadrabia maksymalnie 4 klatki i zatrzymuje emulację przy ukrytej karcie, pauzie
  i otwartych opcjach.
- VIC-II jest emulowany z dokładnością potrzebną oryginalnym efektom rastrowym:
  - **sekwencer sprite'ów** (MCBASE/DMA, ponowne wyzwalanie). Gwiazdy na ekranie GAME OVER to dwa sprite'y
    przestawiane co 21 linii przez procedurę `$ec05–$f9cd` liczoną co do cyklu.
  - **kradzież cykli** przez DMA sprite'ów i badline'y;
  - **przerzutnik ramki pionowej i stan idle**. Ekran gry otwiera dolną ramkę w linii 249
    (`$d011` `$3b`→`$35`), dlatego „GET READY PLAYER 1” jest wyświetlane pod stołem.
- Fizykę kulki porównano z VICE (rdzeń x64 w WASM): ten sam stan RAM/CPU/VIC/CIA daje bit w bit
  identyczne pozycje, prędkości i odbicia przez tysiące kroków fizyki. Miękkie, „gumowe” odbicia
  (strata 1/16 prędkości w `$3771`) i ruchome przeszkody są więc oryginalne.

## 2. Stoły, intro i highscores

- Wszystkie **3 oryginalne stoły** (LEVEL 1–3) wybiera się w menu klawiszem F7, jak w oryginale (albo w opcjach).
- **Oryginalne intro** z dłonią, logo Hitech Studio i muzyką. SPACE albo dotknięcie ekranu przechodzi do menu.
- Tabela **HIGHSCORES** (`$fdd4–$fee3`) jest zapisywana w `localStorage` (`mechanicus_highscores_v1`),
  zamiast na dyskietce. W opcjach można przywrócić tabelę fabryczną.

## 3. Trainery

Trainery to łatki kodu zakładane w rozpakowanym kodzie aktywnego stołu i zdejmowane po wyłączeniu
(stan sprawdzany co klatkę; każda łatka weryfikuje oryginalne bajty):

| Trainer | Co zmienia | Stół 1 / 2 / 3 |
|---|---|---|
| **INFINITE BALLS** | `lda $1f87,x / sec / sbc #$01` → `sbc #$00` (licznik kulek BCD) | `$2a99` / `$2a47` / `$2a88` |
| **INFINITE TIME** | odliczanie co sekundę w przerwaniu rastra `lda #$01 / jsr sub` → NOP | `$2dca` / `$2d2e` / `$2d7a` |
| … oraz kara czasowa | `lda #$10 / jsr sub` (−10 s za utraconą kulkę w fazie czasowej) → NOP | `$27d7` / `$27ae` / `$27d6` |

Działanie każdego trainera sprawdzają testy, które uruchamiają prawdziwy kod gry (`scripts/tests/emulator.test.mjs`).

## 4. Dźwięk

Gra sama gra swoją muzykę i efekty. Emulator zbiera zapisy rejestrów `$d400–$d418` z każdej klatki
i przekazuje je do silnika **WebSid (WASM)**. Ten generuje dźwięk 6581/8580 w Web Audio z buforem
kilku klatek. Do wyboru są profile **MOS 6581 R2** (domyślny), **6581 R4** i **8580**. Przełącznik MUSIC
Przełączniki **MUSIC** i **FX** w opcjach to te same flagi, co w oryginalnym menu (ikony nuty i „FX”):
MUSIC (F1) to muzyka w intro, menu i highscores, a FX (F3) to cały dźwięk podczas gry na stole
(wyłączenie ustawia głośność odtwarzacza `$1511` na 0). Działają w obie strony: zmiana w opcjach
od razu zmienia ikonę w menu C64, a zmiana klawiszem w menu jest widoczna w opcjach. Dźwięk przeglądarki
(SOUND) startuje wyłączony, bo przeglądarki wymagają gestu użytkownika.

## 5. Grafika i interfejs

- Palety **Pepto**, **Colodore** i **VICE**. Do wyboru pełna ramka PAL 384×272 albo przycięta 352×232.
- **SMOOTH MOTION** (domyślnie włączone): na każdym odświeżeniu monitora (60/120/144 Hz) pokazuje
  ważoną mieszankę dwóch ostatnich klatek PAL 50 Hz. Bez tego co ~6. klatka monitora powtarza obraz i kulka
  „skacze”. Dotyczy tylko prezentacji: emulacja i fizyka się nie zmieniają, a koszt to ~20 ms opóźnienia obrazu.
- Shader **CRT raster** z antyaliasingiem, szerokością linii, intensywnością i trybami kolor / B/W / mono.
- Interfejs używa **oryginalnego fontu menu** gry (`C64BitmapText`). Ikony PWA zawierają oryginalne logo
  z menu, przechwycone z emulatora (`npm run data:logo`).
- Sekcja **ORIGINAL MENU** w opcjach ustawia liczbę graczy (1–4, F5) i stół (1–3, F7) bezpośrednio
  w zmiennych oryginalnego menu. Ikony w menu C64 zmieniają się tak samo jak po naciśnięciu klawisza.
  Gra wieloosobowa działa jak w oryginale: gracze grają na zmianę, każdy ma własne kulki i wpis do highscores.
- Ekran C64 rysowany jest linia po linii ze stanem rejestrów z końca widocznej części linii. Dzięki temu
  przełączenia trybu w przerwaniach rastra, zgrane w oryginale co do cyklu z ramką, nie dają artefaktów
  (np. linii śmieci pod napisem COPYRIGHT w menu).
- **Przyciski dotykowe** (auto/on/off) zmieniają się zależnie od ekranu: na stole LEWY/PRAWY flipper,
  LAUNCH, NUDGE i F3/F5/F7; w menu F1/F3/F5/F7, H i START; w highscores klawiatura do wpisania imienia;
  w intro SKIP. Ekran gry automatycznie robi im miejsce.

## 6. Sterowanie

| Akcja | Klawiatura | Oryginał C64 |
|---|---|---|
| Lewy flipper | Lewy Shift, Z, ← | Lewy SHIFT |
| Prawy flipper | Prawy Shift, /, → | Prawy SHIFT |
| Wystrzelenie kulki | F1 / F3 / F5 / F7, ↑ | F1/F3/F5/F7 |
| Szturchnięcie stołu | Spacja, ↓ | SPACE |
| Powrót do menu | Esc / Page Up (przycisk MENU) | RESTORE |
| Menu | F1 muzyka (MUSIC), F3 dźwięk na stole (FX), F5 gracze 1–4, F7 stół 1–3, H highscores, Spacja start | |
| Pauza / Opcje | F9 / F10 (albo przyciski w nagłówku) | |

## 7. Uruchamianie, budowanie i wdrażanie

### Środowisko deweloperskie
```bash
npm install
npm run dev
```

### Testy, kontrola typów i budowanie produkcyjne
```bash
# Testy: emulator + oryginalny kod (start, 3 stoły, trainery), WebSid WASM, UI, CRT, PWA, portale
npm test

# Sprawdzenie TypeScript
npx tsc --noEmit -p .

# Odtworzenie danych z asm/ (wymaga python3) i ikon z logo
npm run data
npm run data:logo

# 1. Jednoplikowy build HTML (dist/index.html — działa nawet lokalnie offline)
npm run build

# 2. Pełny build PWA z Service Workerem (dist-pwa/ — do wdrożenia pod HTTPS)
npm run build:pwa
```

> **Uwaga o wdrożeniu PWA:** Folder `dist-pwa/` można wgrać na dowolny hosting statyczny HTTPS (również w podkatalogu). Przy każdej nowej wersji Service Worker automatycznie pobiera zaktualizowaną paczkę i przeładowuje aplikację w intro lub menu.

### Buildy multifile dla portali gamingowych

```bash
npm run build:multifile   # wszystkie 5 portali (alias: build:portals)
npm run build:yandex
npm run build:itch
npm run build:crazygames
npm run build:poki
npm run build:gryfek
# Wybrane portale:
node scripts/build.mjs yandex itch
# Singlefile + PWA + wszystkie portale:
npm run build:all
```

Każdy portal otrzymuje `dist-portals/<portal>/index.html` i osobne pliki JS/CSS w `assets/`,
plus gotowy `dist-portals/mechanicus-<portal>.zip` z `index.html` w korzeniu. Ścieżki zasobów są
względne (`./assets/`), więc paczki działają w podkatalogach i osadzeniu iframe. Nie zawierają
Service Workera. Zwykłe `npm run build` nadal tworzy samowystarczalny singlefile w `dist/`.

- **Yandex:** `/sdk.js`, raportowanie gotowości i start/stop rozgrywki.
- **CrazyGames:** SDK v3, inicjalizacja, loading i gameplay start/stop.
- **Poki:** SDK v2, inicjalizacja, zakończenie ładowania i gameplay start/stop.
- **itch.io:** samodzielna paczka HTML5 bez SDK; projekt „HTML / played in the browser”.
- **Gryfek:** standardowa paczka HTML5 bez SDK; szczegółowe wymagania integracji należy potwierdzić z portalem.

Aplikacja publikuje bieżącą scenę jako `<html data-scene>` i zdarzenie `mechanicus:scene`:
`GameScene` w czasie gry na stole, `TitleScene` w intro i menu, `ScoresScene` w highscores
(wpisywanie imienia), `PausedScene` przy pauzie i otwartych opcjach. Aktualizacja PWA przeładowuje
aplikację tylko w `TitleScene`. Adaptery portali raportują na tej podstawie start i stop rozgrywki.
Brak SDK poza portalem nie blokuje gry.

### Metadane i grafiki publikacji

Adres kanoniczny i adresy OG/X: `https://loleus.github.io/mechanicus/`.
Autor portu: **LUKAMI — loleus@gmail.com**. `public/screen.jpg` (1920×1080) to menu i pierwszy stół
z emulatora. Plik jest wskazany w Open Graph, karcie X `summary_large_image` i manifeście PWA.
Ikony favicon, Apple i PWA zawierają oryginalne logo z menu gry złożone w dwie linie („MECHA” / „NICUS”).
Odtwarza je `npm run generate:icons`.

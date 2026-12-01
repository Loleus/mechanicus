# MECHANICUS — Commodore 64 (1991) → React + TypeScript + Phaser 3 + WebSid WASM + PWA

Port przeglądarkowy pinballa **MECHANICUS** (1991, **CP Verlag**, **Hitech Studio**; kod: *Andrew Miller*,
grafika: *Tohi*, muzyka: *Markus Müller / Sidbusters*). Działa w 100% offline jako jeden plik HTML, jako PWA
albo jako paczka dla portali z grami.

Port jest **natywny**: gra działa w czystym TypeScript + Phaser 3, tak jak WOZZLE. **Nie ma tu emulatora C64**
(żadnego interpretera instrukcji, emulacji CPU, VIC czy CIA). WebSid (WASM) służy wyłącznie do syntezy dźwięku
SID, tak jak w WOZZLE.

Oryginalna logika stołów (fizyka kulki, flippery, odbicia, punktacja, lampki, kulki, czas) została przeniesiona
**procedura po procedurze** z plików `asm/` do funkcji TypeScript (`src/mechanicus/logic/generated/`). Tłumaczenie
wykonuje przy budowaniu danych narzędzie `tools/recomp.mjs`. Każda linia wygenerowanego kodu ma w komentarzu
oryginalną instrukcję, więc port można sprawdzić 1:1 ze źródłem. Wokół logiki działa nowoczesny interfejs
przeniesiony z projektu WOZZLE: opcje grafiki i dźwięku, shader CRT, przyciski dotykowe, pauza, pełny ekran
i trainery.

Usunięte zostało wszystko, co nie należy do gry: cracktro (`MECHANICUS -CPS`), loader IEC/fastloader stacji
1541 oraz NTSC-fixer dopisany w wersji crackowanej. Mechanicus nie miał edytora, więc port go nie zawiera.

> **Etapy portu.** Wszystkie trzy etapy są gotowe: stół 1, stoły 2 i 3 oraz oryginalne intro, ekran
> tytułowy (menu), lista **BEST TEN SCORES**, ekran **GAME OVER** i wpisywanie imienia. Te ekrany też są
> oryginalnym kodem przetłumaczonym na TypeScript (intro, czyli prosty efekt FLD, napisano natywnie).

---

## Spis treści
1. [Architektura projektu](#architektura-projektu)
2. [Jak działa port](#1-jak-działa-port)
3. [Stoły](#2-stoły)
   - [Intro, ekran tytułowy i highscores](#2a-intro-ekran-tytułowy-i-highscores)
4. [Trainery: nieskończone kulki i czas](#3-trainery)
5. [Dźwięk (SID → WebSid WASM)](#4-dźwięk)
6. [Grafika i interfejs](#5-grafika-i-interfejs)
7. [Sterowanie](#6-sterowanie)
8. [Uruchamianie, testy, budowanie i wdrażanie](#7-uruchamianie-budowanie-i-wdrażanie)

---

## Architektura projektu

```text
asm/
├── MECHANICUS [GP].asm        # Program główny (intro, menu, highscores, odtwarzacz muzyki $1000–$1bff)
└── LEVEL 1/2/3 .asm           # Trzy spakowane stoły (w oryginale doczytywane do $1c00)
tools/
├── asm2bin.py                 # Minimalny asembler składni KickAssembler (z mapą pokrycia bajtów)
├── depack.mjs                 # Natywny dekompresor stołów (port procedury $0ab8–$0bee)
├── recomp.mjs                 # Tłumacz procedur 6502 → funkcje TypeScript (uruchamiany przy `npm run data`)
├── recomp-opcodes.mjs         # Tabela rozkazów dla tłumacza
├── build-data.mjs             # asm/ → dane + wygenerowana logika                    (npm run data)
└── build-hd-art.mjs           # bazy malowań MODERN HD: ref/*.png + maski + klucze linii
art/
└── hd/
    ├── ref/                   # AUTO: klasyczne ekrany 384×272 (źródło dopasowania)
    └── paint/                 # Malowane ilustracje MODERN HD (źródło obrazów w grze)
src/
├── App.tsx                    # Powłoka React: nagłówek, pauza, opcje, pomoc, przyciski dotykowe
└── mechanicus/
    ├── data/
    │   ├── mechanicusBinary.ts    # AUTO: obraz pamięci gry, 3 rozpakowane stoły, font menu (deflate + base64)
    │   └── webSidWasmBinary.ts    # Silnik dźwięku WebSid (WASM, deflate + base64)
    ├── logic/
    │   ├── generated/             # AUTO: table1–3.ts, music.ts, menu.ts, highscores.ts — oryginalne procedury w TS
    │   ├── intro.ts               # Oryginalne intro (dłoń + logo, wjazd/wyjazd efektem FLD)
    │   ├── mechanicusEngine.ts    # Silnik gry: intro, menu, stoły, highscores, klatka 50 Hz, trainery
    │   ├── memory.ts              # Pamięć gry (dane pod oryginalnymi adresami) i tablica procedur
    │   └── hardware.ts            # Rejestry widziane przez logikę: sprite'y, kolory, SID, matryca klawiatury
    ├── graphics/
    │   ├── screenRenderer.ts      # Rysowanie bitmapy multicolor, ekranu tekstowego i sprite'ów (384×272)
    │   ├── crtShader.ts           # Nakładka WebGL „CRT raster” (kolor / B/W / mono)
    │   ├── hdThemes.ts            # Motywy materiałów: tło malowania i żywe piksele MODERN HD
    │   ├── hdArt.ts               # Malowane obrazy MODERN HD: wejście, mapa linii bazy, maska
    │   ├── hdArtData.ts           # AUTO: klucze linii rastrowych baz malowań (tools/build-hd-art.mjs)
    │   └── hdRenderer.ts          # WebGL MODERN HD: malowanie + relief, światła, odbicia, bloom
    ├── audio/
    │   ├── webSid6581Core.ts      # WebSid sterowany rejestr po rejestrze (profile 6581 R2/R4, 8580)
    │   └── sidAudio.ts            # Kolejka zapisów SID z każdej klatki → Web Audio
    ├── input/
    │   ├── c64Keys.ts             # Pozycje klawiszy w matrycy, której używają oryginalne procedury
    │   └── keyboardMap.ts         # Klawiatura PC → klawisze gry
    ├── phaser/
    │   ├── MechanicusScene.ts     # Pętla 50,125 Hz, tekstura ekranu, natychmiastowe wejście, polecenia z UI
    │   ├── MechanicusBridge.ts    # Szyna React ↔ Phaser
    │   ├── screenLayout.ts        # Skalowanie z kwadratowym pikselem (pełna ramka PAL / przycięta)
    │   ├── canvasResize.ts        # Synchronizacja rozmiaru canvasa
    │   └── createMechanicusGame.ts
    ├── assets/mechanicus-logo.png # Oryginalne logo z intro (karta tytułowa)
    ├── components/                # TitleCard, SettingsModal, TouchControls, HelpOverlay, C64BitmapText
    └── settings.ts                # Ustawienia w localStorage (dźwięk zawsze startuje wyłączony)
scripts/                           # Build PWA/portali, ikony, testy (node --test)
```

## 1. Jak działa port

- `npm run data` (`tools/build-data.mjs`):
  1. asembluje `asm/` (`tools/asm2bin.py`);
  2. rozpakowuje trzy stoły natywnym dekompresorem `tools/depack.mjs`;
  3. tłumaczy kod stołów (`$1c00–$3fff`) i odtwarzacz muzyki (`$1000–$1bff`) na TypeScript
     (`tools/recomp.mjs`):
     - każda oryginalna procedura staje się funkcją TS (`f22b6()`, `f3577()`, …), a skoki wewnątrz procedury
       maszyną stanów `switch`;
     - `jsr` to wywołanie funkcji, `rts` to `return`;
     - dane (bitmapa `$4000`, tablice krawędzi `$5400/$7200`, tablice odbić `$8c00`, zmienne) zostają pod
       oryginalnymi adresami, dlatego fizyka liczy dokładnie to samo co w 1991 roku;
     - procedury: stół 1 — 85, stół 2 — 77, stół 3 — 86;
  4. tak samo tłumaczy menu (`$b300–$b8d6`, 13 procedur) i highscores (`$ec00–$ffc1`, 10 procedur, razem
     z gwiezdnym tłem rysowanym przerwaniem rastra co linię). Pętle oczekiwania na klatkę (`lda $28 / cmp $28 /
     beq`) są punktami „yield”: główny przebieg menu / highscores zatrzymuje się tam i wznawia w następnej
     klatce. Zapisy rejestrów sprite'ów w środku linii ekranu (gwiazdy) są zapamiętywane z numerem linii.
- `MechanicusEngine.step()` to jedna klatka PAL. Kolejno wywołuje procedury, które w oryginale były
  przerwaniami rastra (np. stół 1: `$2de5`, `$2e06`, `$2e20`, `$2e4e`, `$2e6f`, `$2d09`, `$22b6`), a potem
  jeden przebieg pętli głównej, która odświeża panel. Klatka logiki zajmuje ok. **0,1–0,15 ms**.
- **Wejście bez opóźnień:** naciśnięcie klawisza trafia od razu do matrycy klawiatury czytanej przez oryginalne
  procedury, więc flipper rusza w najbliższej klatce gry. Nie ma już buforowania (`MIN_HOLD_FRAMES`) ani mieszania
  klatek (SMOOTH MOTION), które dodawały opóźnienie. Bardzo krótkie stuknięcie (krótsze niż klatka) jest
  przytrzymywane przez dokładnie jedną klatkę, żeby nie zginęło.
- Zgodność sprawdzono offline z oryginalnym kodem: ta sama sekwencja klawiszy daje przez 3000 klatek na
  każdym stole klatka w klatkę identyczną pozycję i prędkość kulki oraz położenie flipperów. Obraz z renderera
  zgadza się z oryginałem z dokładnością do kilkudziesięciu pikseli na klatkę.

## 2. Stoły

- Wszystkie **3 oryginalne stoły** (LEVEL 1–3) wybiera się w menu klawiszem F7 (albo w opcjach).
- Gra wieloosobowa (1–4 graczy, F5) działa jak w oryginale: gracze grają na zmianę i każdy ma własne kulki.
  Blok graczy (`$1f86–$1fad`) jest przygotowywany tak jak w oryginalnym menu (`$b47d`).
- Po utracie ostatniej kulki pojawia się oryginalny ekran: **GAME OVER** albo „PLAYER 1 REACHED A HIGHSCORE /
  PLEASE ENTER YOUR NAME” (do 13 znaków, RETURN kończy). Lista najlepszych dziesięciu wyników jest zapisywana
  w przeglądarce (`localStorage`), a w opcjach można przywrócić oryginalną (RESET HIGHSCORES).
- Esc w czasie gry to oryginalny RESTORE, czyli powrót do menu (RESTORE + ← to pauza z oryginału).

## 2a. Intro, ekran tytułowy i highscores

- Gra startuje oryginalnym **intro** (dłoń z kulką i logo MECHANICUS). Spacja, Enter, Esc albo kliknięcie
  je pomija. W menu klawisz **I** pokazuje intro ponownie.
- **Ekran tytułowy** to oryginalne menu: logo, przewijane strony tekstu (powitanie, autorzy, podziękowania)
  i sprite'y opcji (muzyka, FX, gracze, stół). Doszła czwarta strona **THE KEYS** z nowym przypisaniem
  klawiszy (flippery, wystrzał, szturchnięcie, pauza F9, opcje F10, Esc, I, H, Spacja).
- **H** w menu otwiera oryginalną listę **BEST TEN SCORES** z gwiezdnym tłem; kliknięcie gdziekolwiek,
  Spacja albo Esc wraca do menu (także z ekranu GAME OVER).
- Obok ekranu tytułowego jest karta w stylu WOZZLE: oryginalne logo z intro, „PORTED BY LUKAMI (c)2026”,
  pasek **MUSIC | SOUND | FX** we własnej ramce (główny przełącznik SOUND jest szerszy, z podwójną ramką,
  czerwony gdy wyłączony i zielony gdy włączony) oraz przycisk **START**. Gdy obok obrazu C64 nie ma miejsca,
  karta zmienia się w pasek w pustym dole ekranu tytułowego.
- Napisy interfejsu (oryginalna czcionka menu Mechanicus) mają te same wielkości co w WOZZLE.

## 3. Trainery

Trainery są wpięte w wygenerowany kod dokładnie w miejscach, które w oryginale były łatkami bajtów.
Przełączniki działają od razu, także w trakcie gry:

| Trainer | Co zmienia | Stół 1 / 2 / 3 |
|---|---|---|
| **INFINITE BALLS** | `sbc #$01` na liczniku kulek (BCD) działa jak `sbc #$00` | `$2a9d` / `$2a4b` / `$2a8c` |
| **INFINITE TIME** | pomija odliczanie co sekundę (`jsr sub_time`) | `$2dcc` / `$2d30` / `$2d7c` |
| … oraz kara czasowa | pomija −10 s za utraconą kulkę w fazie czasowej | `$27d9` / `$27b0` / `$27d8` |

Działanie trainerów sprawdzają testy `scripts/tests/engine.test.mjs`.

## 4. Dźwięk

Oryginalny odtwarzacz muzyki i efektów (`$1000–$1bff`, Markus Müller) też jest przetłumaczony na TypeScript.
Zapisy rejestrów `$d400–$d418` z każdej klatki trafiają do silnika **WebSid (WASM)**, który tylko syntezuje
dźwięk 6581/8580 w Web Audio. Do wyboru są profile **MOS 6581 R2** (domyślny), **6581 R4** i **8580**.
**MUSIC** (F1) to muzyka w menu i na ekranie highscores, a **FX** (F3) to dźwięk podczas gry na stole.
Wyłączenie FX ustawia głośność odtwarzacza `$1511` na 0, tak jak w oryginale.

W oryginale **nie ma muzyki w czasie gry na stole**: start stołu (`$1fed`) zawsze inicjuje utwór 0
odtwarzacza (`ldx #$00 / jsr $1500`), który jest pusty i służy tylko do efektów dźwiękowych wyzwalanych
przez stół (`$150e`/`$150f`). Głośność zależy wyłącznie od przełącznika FX (`lda $b30d / bne`), a MUSIC
działa tylko w menu i na ekranie highscores. Port robi dokładnie to samo; zgodność zapisów SID na stole
z oryginałem sprawdzono offline (ta sama głośność i te same efekty klatka po klatce).

Dźwięk jest **domyślnie wyłączony** (SOUND, MUSIC i FX). Włączenie MUSIC albo FX w dowolny sposób (F1/F3
w menu, karta tytułowa, opcje, przyciski dotykowe) najpierw automatycznie włącza SOUND, więc wybór od razu
słychać. Naciśnięcie klawisza lub kliknięcie jest gestem, który odblokowuje Web Audio w przeglądarce.

## 5. Grafika i interfejs

- `ScreenRenderer` rysuje linia po linii oryginalną bitmapę multicolor stołu, sprite'y (kulka, flippery,
  cele) i napisy w otwartej dolnej ramce („GET READY PLAYER 1”). Te napisy pochodzą z innego banku pamięci
  wideo. Stan rejestrów jest zapisywany po każdej procedurze rastrowej, więc podziały ekranu są zachowane.
- Palety **Pepto**, **Colodore** i **VICE**. Domyślnie obraz bez pustej górnej i bocznych ramek (320×223: ekran gry i dolna ramka z komunikatami stołu, z marginesem 3 linii pod napisami), jak w WOZZLE wypełnia całą wysokość okna; w opcjach można włączyć pełną ramkę PAL 384×272.
- Shader **CRT raster** z antyaliasingiem, szerokością linii, intensywnością i trybami kolor / B/W / mono.
- **Styl grafiki** (OPCJE → GRAPHIC): **AUTHENTIC C64** (oryginalne piksele + palety + CRT) albo
  **MODERN HD** – nowe, malowane ilustracje wszystkich 6 ekranów (3 stoły, intro, menu, highscores)
  w tym samym miejscu i roli co oryginały, w klimacie plansz i w stylu hi-tech (brąz, chrom, mechanika,
  obwody drukowane). Oryginał nie jest interpolowany ani wygładzany – to osobne, przemalowane obrazy
  (`art/hd/paint`), dopasowane do planszy gry (`art/hd/align.py` → `src/mechanicus/assets/hd/*-art.webp`).
  Kompozycja powstaje w `HdRenderer` (WebGL):
  - `ScreenRenderer` zapisuje mapę pikseli (*indeks koloru / warstwa / sprite*) oraz klucz linii wideo
    dla każdej linii rastrowej; `tools/build-hd-art.mjs` z tych samych danych buduje bazę każdego ekranu
    (piksel należy do malowania albo jest polem gry / tekstem);
  - malowanie widać tam, gdzie żywy ekran wciąż wygląda jak baza – czyli w statycznych elementach
    (czaszka stół 1, korzenie i kwiat stół 2, mechaniczny wąż stół 3, brązowe logo intro, łańcuchy
    menu, ramka highscores);
  - wszystko, co żyje (kulka, flippery, zapalone światła, cyfry wyników, napisy dolnej ramki i menu)
    rysowane jest klasycznie, na wierzchu, z poświatą, refleksem i bloom – ruch i odczyt zawsze aktualne;
  - piksele spoza malowania (oraz chwilę przed jego wczytaniem) dostają materialny relief z `hdThemes.ts`:
    fazowane krawędzie 3D, kontrastowe światło i kontrowe, cienie, odbicia oraz przesuwający się refleks.
  W trybie HD shader CRT jest wyłączony. Jeśli WebGL jest niedostępny, gra wraca do obrazu klasycznego.
- Stoły, menu i highscores zajmują **całą wysokość okna** bez pustej górnej ramki (jak w WOZZLE). Nagłówek jest
  przezroczysty i unosi się nad ramką; logo jest teraz na karcie ekranu tytułowego.
- Interfejs używa **oryginalnego fontu menu** gry (`C64BitmapText`).
- Sekcja **MENU** w opcjach ustawia liczbę graczy (1–4) i stół (1–3).
- **Przyciski dotykowe** (auto/on/off): na stole LEWY/PRAWY flipper, LAUNCH i NUDGE; w menu F1/F3/F5/F7
  H i START; w intro i na liście wyników CONTINUE; przy wpisywaniu imienia klawiatura ekranowa.

## 6. Sterowanie

| Akcja | Klawiatura | Oryginał C64 |
|---|---|---|
| Lewy flipper | Lewy Shift, Z, ← | Lewy SHIFT |
| Prawy flipper | Prawy Shift, /, → | Prawy SHIFT |
| Wystrzelenie kulki | F1 / F3 / F5 / F7, ↑ | F1/F3/F5/F7 |
| Szturchnięcie stołu | Spacja, ↓ | SPACE |
| Powrót do menu | Esc / Page Up (przycisk MENU) | RESTORE |
| Menu | F1 muzyka, F3 dźwięk na stole (FX), F5 gracze 1–4, F7 stół 1–3, Spacja start | |
| Menu: intro / highscores | I / H | — / H |
| Zamknięcie intro / listy wyników | Spacja, Esc (intro także Enter) | SPACE |
| Imię w highscores | litery, cyfry, Backspace, Enter | klawiatura C64, DEL, RETURN |
| Pauza / Opcje | F9 / F10 (albo przyciski w nagłówku) | |

## 7. Uruchamianie, budowanie i wdrażanie

### Środowisko deweloperskie
```bash
npm install
npm run dev
```

### Testy, kontrola typów i budowanie produkcyjne
```bash
# Testy: silnik natywny (3 stoły, natychmiastowe wejście, trainery, intro, menu, highscores i imię,
# renderer, tłumacz),
# WebSid WASM, UI, CRT, PWA, portale
npm test

# Sprawdzenie TypeScript
npx tsc --noEmit -p .

# Odtworzenie danych i wygenerowanej logiki z asm/ (wymaga python3) oraz ikon
npm run data
npm run generate:icons

# 1. Jednoplikowy build HTML (dist/index.html — działa nawet lokalnie offline)
npm run build

# 2. Pełny build PWA z Service Workerem (dist-pwa/ — do wdrożenia pod HTTPS)
npm run build:pwa
```

> **Uwaga o wdrożeniu PWA:** Folder `dist-pwa/` można wgrać na dowolny hosting statyczny HTTPS (również w podkatalogu). Przy każdej nowej wersji Service Worker automatycznie pobiera zaktualizowaną paczkę i przeładowuje aplikację w menu.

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
`GameScene` w czasie gry na stole, `TitleScene` w menu, `ScoresScene` na ekranie końca gry,
`PausedScene` przy pauzie i otwartych opcjach. Aktualizacja PWA przeładowuje
aplikację tylko w `TitleScene`. Adaptery portali raportują na tej podstawie start i stop rozgrywki.
Brak SDK poza portalem nie blokuje gry.

### Metadane i grafiki publikacji

Adres kanoniczny i adresy OG/X: `https://loleus.github.io/mechanicus/`.
Autor portu: **LUKAMI — loleus@gmail.com**. `public/screen.jpg` (1920×1080) to menu i pierwszy stół
z oryginalną grafiką. Plik jest wskazany w Open Graph, karcie X `summary_large_image` i manifeście PWA.
Ikony favicon, Apple i PWA zawierają oryginalne logo z menu gry złożone w dwie linie („MECHA” / „NICUS”).
Odtwarza je `npm run generate:icons`.

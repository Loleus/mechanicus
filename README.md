# WOZZLE — Commodore 64 (1992) → React + TypeScript + Phaser 3 + WebSid WASM + PWA

Wierna, w 100% działająca offline rekonstrukcja kultowej gry logicznej **WOZZLE** wydanej na Commodore 64 w 1992 roku (**CP-Verlag / Golden Disk / Dark Mights**; muzyka: **Lars Hutzelmann / The Blue Ninja**).

Projekt powstał w oparciu o pełną analizę inżynierii wstecznej oryginalnej, niescrakowanej dyskietki C64 (`WOZZLE_intro`, `WOZZLE.GAME`, `WOZZLE.LEV`, `WOZZLE.HSC`) oraz rozpakowanego binarnego obrazu pamięci 6502 (`$0800–$9FFF`). Wszystkie zasoby graficzne, plansze, kody dostępu, tabela rekordów, mechanika gry, oryginalne intro z 1992 roku oraz cykl-dokładna muzyka MOS 6581 SID zostały przeniesione bezpośrednio z kodu i danych C64, bez żadnych zewnętrznych serwerów i zależności sieciowych w czasie działania.

---

## Spis treści

1. [Architektura projektu](#architektura-projektu)
2. [Jak przeniesiono muzykę i dźwięk (SID + SFX)](#1-jak-przeniesiono-muzykę-i-dźwięk-sid--sfx)
3. [Jak przeniesiono grafikę (C64 Multicolor/Hires, HD Industrial i CRT)](#2-jak-przeniesiono-grafikę-c64-multicolorhires-hd-industrial-i-crt)
4. [Jak przeniesiono tekst, czcionki, Intro 1992 i Highscores](#3-jak-przeniesiono-tekst-czcionki-intro-1992-i-highscores)
5. [Jak przeniesiono mechanikę gry, timer i edytor WOZZEDIT](#4-jak-przeniesiono-mechanikę-gry-timer-i-edytor-wozzedit)
6. [Co jest dodatkowego względem oryginału z 1992 r.](#5-co-jest-dodatkowego-względem-oryginału-z-1992-r)
7. [Co można jeszcze dodać (pomysły rozwoju / roadmapa)](#6-co-można-jeszcze-dodać-pomysły-rozwoju--roadmapa)
8. [Uruchamianie, budowanie i wdrażanie](#7-uruchamianie-budowanie-i-wdrażanie)

---

## Architektura projektu

```text
src/
├── App.tsx                                # Kontener aplikacji, pływające kontrolki, skróty P / R, pauza, Fullscreen
├── wozzle/
│   ├── audio/
│   │   ├── webSid6581Core.ts              # Instancjonowanie WASM DeepSID WebSid + krzywa filtra MOS 6581 R2
│   │   └── sidAudio.ts                    # Strumieniowanie WebAudio (AudioBufferSourceNode) + synteza SFX
│   ├── data/
│   │   ├── wozzleSidBinary.ts             # Oryginalny plik HVSC PSID v2 Wozzle.sid (deflate + base64)
│   │   ├── webSidWasmBinary.ts            # Cycle-exact websid.wasm (deflate + base64, 100% offline)
│   │   ├── originalLevels.ts              # 100 plansz ($4000–$58FF), 19 bonusów ($1CC2–$1D0D), 21 kodów, WOZZLE.HSC
│   │   ├── originalTilesets.ts            # 6 oryginalnych zestawów kafelków ($5900–$5BFF) + 16-klatkowy kursor ($3C00–$3FFF)
│   │   ├── originalScreenGfx.ts           # Ekran gry 320×200, ramki, panel HUD 320×40, cyfry 8×8, 31-segmentowy pasek czasu
│   │   └── originalIntroGfx.ts            # Grafika, logo WOZZLE, 8 gwiazdek (sparkle sprites) i skrypt intra 1992
│   ├── graphics/
│   │   └── crtShader.ts                   # Proceduralny nakładkowy shader CRT 1084S zsynchronizowany z pikselami C64
│   ├── logic/
│   │   └── wozzleEngine.ts                # Reguły obrotu, sprawdzanie wygranej, tasowanie, WOZZEDIT JSON I/O, localStorage
│   ├── phaser/
│   │   ├── createWozzleGame.ts            # Konfiguracja Phaser 3 (2D Canvas, pixelArt, limit 30 FPS)
│   │   ├── WozzleBridge.ts                # Dwukierunkowa szyna zdarzeń React ↔ Phaser
│   │   ├── WozzleScene.ts                 # Główna scena gry, zegar 50 Hz PAL, hover, relayout Desktop/Landscape/Portrait
│   │   ├── textureFactory.ts              # Dekoder bitmap C64 (multicolor/hires) do tekstur Phaser
│   │   └── hdIndustrialTextures.ts        # Generator 4× tekstur HD Industrial (stal, miedziane rury, zawory, manometry)
│   └── components/
│       ├── C64BitmapText.tsx              # Renderer oryginalnych bitmapowych fontów C64 i logo WOZZLE
│       ├── TitleOverlay.tsx               # Ekran tytułowy, wybór etapu, kody dostępu, Highscores, sterowanie audio
│       ├── SettingsModal.tsx              # Okno OPTIONS (grafika, CRT, audio, ułatwienia, Trainer, reset postępu)
│       ├── WozzleIntroOverlay.tsx         # Pełnoekranowe odtworzenie oryginalnego intra C64 z 1992 r.
│       ├── EditorToolbar.tsx              # Pasek narzędzi edytora WOZZEDIT (pędzle, schowek, Test Play, eksport .json)
│       ├── MobileDpad.tsx                 # Opcjonalny ekranowy joystick C64 dla urządzeń dotykowych
│       └── PieceIcon.tsx                  # Podgląd pojedynczego kafelka w UI edytora
```

---

## 1. Jak przeniesiono muzykę i dźwięk (SID + SFX)

### Oryginalna ścieżka muzyczna (MOS 6581 SID — cycle-exact)
- **Źródłowy materiał:** Oryginalny plik HVSC **PSID v2 `Wozzle.sid`** (`14 492 B`, autor: *Lars Hutzelmann / The Blue Ninja*, silnik *Soundmaster*, 1992, flaga PAL MOS 6581) z **5 oryginalnymi podutworami** dokładnie odpowiadającymi procedurze `music_play` (`$1955`) w kodzie 6502:
  - **Subtune 0 (`$6000`)** — muzyka podczas rozgrywki (*Gameplay*) i ekranu zaliczenia planszy (gra bez przerywania),
  - **Subtune 1 (`$7700`)** — fanfara `BONUSROUND / FIGHT FOR LIVES!` (`$155F`),
  - **Subtune 2 (`$7E00`)** — muzyka menu głównego (`$0894`), rundy bonusowej i ekranu kodów dostępu (`$0DD2`),
  - **Subtune 3 (`$8900`)** — dżingiel `TIME OUT` (`$1550`) i `GAME OVER` (`$08C4`),
  - **Subtune 4 (`$9000`)** — muzyka tabeli wyników `HIGHSCORES` i ekranu zwycięstwa (`$08D1`).
- **Silnik emulacji (`webSid6581Core.ts`):**
  - Zamiast przybliżonej syntezy w JS osadzono bezpośrednio skompilowany silnik WebAssembly **WebSid (`websid.wasm`, Jürgen Wothke)** — ten sam, który napędza **DeepSID**.
  - Zarówno `websid.wasm`, jak i `Wozzle.sid` są skompresowane `deflate` i osadzone w kodzie jako base64 (`webSidWasmBinary.ts`, `wozzleSidBinary.ts`), a przy starcie rozpakowywane w locie przez `fflate` — zero zapytań HTTP, pełna praca offline nawet w wersji jednoplikowej `dist/index.html`.
  - Instancjonowanie WASM odbywa się bezpośrednio przez `WebAssembly.instantiate` z ręczną inicjalizacją `DYNAMICTOP_PTR` (po załadowaniu segmentów danych) oraz konstruktorów C++ (`__GLOBAL__sub_I_wavegenerator_cpp`, `__GLOBAL__sub_I_sid_cpp`).
- **Krytyczna kalibracja filtra MOS 6581 R2:**
  - W `Wozzle.sid` kanały perkusyjne (szum `NOISE` na głosach 0 i 1) są przepuszczane przez sprzętowy filtr dolnoprzepustowy SID (`$D418 = $1F`) z rejestrem odcięcia `$D416 = $60–$68`.
  - Surowy `websid.wasm` domyślnie używa bardzo ciemnej krzywej rewizji **6581 R4** (`x_offset = 1473.75`), co tłumi bębny poniżej `~230 Hz`.
  - W `webSid6581Core.ts` zastosowano dokładne 9 parametrów **DeepSID 6581 R2** przez `_emu_set_filter_config_6581(0.02387, 0.92, 360, 957, 9.36, 118400, 66.1125, 974, 325)` oraz wyzerowanie pogłosu `_emu_set_reverb(0)` po wyborze podutworu. Dzięki temu pasmo `3–8 kHz` bębnów wraca o `+15` do `+20 dB`, dokładnie jak na DeepSID.
- **Strumieniowanie WebAudio (`sidAudio.ts`):**
  - Zamiast przestarzałego `ScriptProcessorNode` i bez konieczności osobnego pliku `AudioWorklet` (co działałoby słabo w singlefile `file://`), silnik renderuje bloki `120 ms` z buforem wyprzedzającym `600 ms` i planuje je bez przerw na natywnych `AudioBufferSourceNode`.
  - Na wyjściu zastosowano wyłącznie 25 Hz filtr usuwający składową stałą (DC offset charakterystyczny dla 6581) oraz 15 ms liniowy fade-in eliminujący trzask inicjalizacji rejestru `$D418` (zero kompresorów dynamiki i sztucznego EQ).
- **Wybór chipa i filtra w OPTIONS (pod MUSIC / SOUND / FX):**
  - `MOS 6581 R2 (DeepSID)` — domyślny, dotychczasowy profil.
  - `MOS 6581 R4 (Dark)` — oryginalna ciemna krzywa odczytana bezpośrednio z osadzonego WebSid WASM przed kalibracją R2.
  - `MOS 8580 (Linear)` — natywny tryb 8580 (`_emu_set_6581(0)`).
  - Wybór jest zapisywany, działa niezależnie od grafiki HD/C64 i pozostaje aktywny przy zmianach utworów. Można go ustawić także przy wyłączonym dźwięku. Podczas odtwarzania zmiana usuwa zaplanowane próbki starego MOS-a i od razu generuje dźwięk nowego, bez restartu utworu (możliwe pominięcie krótkiego fragmentu wygenerowanego z wyprzedzeniem). Proceduralne FX nie są zmieniane.
- **Autentyczna polityka audio C64:**
  - Przy świeżym uruchomieniu `SOUND` jest zawsze **OFF** (odblokowanie `AudioContext` następuje wyłącznie z gestu użytkownika, zgodnie z wymaganiami Safari/Firefox/Chrome).
  - **Wzajemne wykluczanie `MUSIC` i `FX`:** dokładnie jak w wielu grach na C64 (gdzie 3 kanały SID nie pozwalały grać jednocześnie muzyki i efektów), aktywne może być **tylko MUSIC**, **tylko FX**, albo **cisza**. Przełączenie na `FX` natychmiast wyłącza `MUSIC` i odwrotnie.
  - Efekty dźwiękowe (`FX`) generowane są proceduralnie przez WebAudio w stylu oscylatorów SID (kliknięcia UI, ruch kursora, obrót kafelków, zliczanie punktów paska czasu, klik edytora, czyszczenie 2×2 w bonusie).

---

## 2. Jak przeniesiono grafikę (C64 Multicolor/Hires, HD Industrial i CRT)

### Ekstrakcja oryginalnej grafiki C64
Wszystkie elementy wizualne trybu **C64** pochodzą wprost z oryginalnych obszarów pamięci VIC-II gry:
- **6 oryginalnych zestawów kafelków (`originalTilesets.ts`, `$5900–$5BFF`):**
  - Każdy kafelek ma rozmiar **2×2 znaki C64 (16×16 pikseli)** w trybie **Multicolor** (4-kolorowe dwupiksele: tło `$D021`, kolor wspólny 1 `$D022`, kolor wspólny 2 `$D023`, kolor znaku z Color RAM `$D800+`).
  - Wszystkie 16 stanów masek połączeń (od pustego `0` do 4-kierunkowego skrzyżowania `15`) oraz 6 palet kolorystycznych zmieniających się co kolejne zestawy poziomów zostały odtworzone piksel w piksel z oryginalnych 16 kolorów palety VIC-II (`C64_PALETTE`).
- **Ekran gry 320×200 i panel HUD 320×40 (`originalScreenGfx.ts`):**
  - Oryginalna ozdobna ramka wokół dwóch plansz 8×8 (`160×160` każda) oraz dolny panel statusu (`ROUND`, `SCORE`, `LIVES`, `TIME`) z map ekranu `$0400–$07E7` / `$3800–$3BE7` i zestawów znaków `$2000` / `$2800`.
  - W trybie portretowym ekran rozdzielany jest na niezależne tekstury: panel HUD (`320×40`) oraz dwie oprawione plansze (`160×160`) ułożone jedna nad drugą.
- **Animowany kursor 16-klatkowy (`originalTilesets.ts`, `$3C00–$3FFF`):**
  - Oryginalny sprzętowy sprite VIC-II (24×21 px multicolor, 16 kolejnych ramek po 64 bajty), animowany w grze tak jak w przerwaniu rastrowym `$190B`.
- **Pasek czasu i cyfry HUD (`textureFactory.ts`):**
  - Cyfry HIRES 8×8 dla `ROUND` (3 cyfry), `SCORE` (5 cyfr) i `LIVES` (3 cyfry) kolorowane zgodnie z aktywnym motywem.
  - Pasek czasu złożony z **31 segmentów po 8 stanów wypełnienia** (`248` pikseli rozdzielczości) rysowany dokładnie tak jak procedura `$0FF1` zapisująca znaki `$70–$78` do `$079F`.
- **8 gwiazdek / sparkle sprites (`originalIntroGfx.ts`):**
  - Autentyczne animowane sprite'y błysków znane z oryginalnego intro i ekranu logo C64.

### Nowoczesny tryb HD Industrial (`hdIndustrialTextures.ts`)
- Proceduralny generator tekstur w rozdzielczości **4× wyższej od C64** (`1280×800` dla całego ekranu, `640×640` dla pojedynczej ramki planszy, `64×64` dla każdego kafelka), tworzony leniwie na `<canvas>` dla każdego z 6 motywów kolorystycznych.
- Stylistyka: szczotkowana stal, nitowane płyty, miedziane/mosiężne rury i zawory, wgłębione szklane wskaźniki manometrów w panelu HUD oraz dynamicznie zmieniający kolor wskaźnik ciśnienia/czasu (zielony/cyjan → bursztynowy → czerwony przy `<20%` czasu).
- Co ważne: geometria plansz i kafelków jest identyczna z trybem C64 — przełączenie **C64 ↔ HD** działa w locie bez przerywania rozgrywki.

### Nakładka CRT Raster Shader (`crtShader.ts`)
- Symuluje monitor **Commodore 1084S**: linie skanowania (*scanlines*), subtelną maskę fosforową RGB i delikatną poświatę.
- Kluczowy detal techniczny: w `WozzleScene.ts` (`relayout()`) podziałka rastra (`c64PixelSize`) oraz faza pionowa (`c64OriginY`) są **synchronizowane bezpośrednio z rzeczywistą wysokością jednego piksela C64** na ekranie, co całkowicie eliminuje artefakty mory przy dowolnym skalowaniu okna.

---

## 3. Jak przeniesiono tekst, czcionki, Intro 1992 i Highscores

- **Bitmapowy font C64 (`C64BitmapText.tsx`):**
  - Cały interfejs stylizowany jest oryginalną czcionką bitmapową 8×8/8×16 (z ekstrakcji danych gry i stylu *Goldilocks* z C64), renderowaną ostro (`image-rendering: pixelated`) w paletach C64 (`white`, `yellow`, `cyan`, `green`, `blue`, `red`, `muted`).
  - Logo **WOZZLE** w menu oraz nagłówku renderowane jest z oryginalnych danych bitmapowych intra (`WozzleIntroLogo`).
- **Oryginalne Intro C64 z 1992 r. (`WozzleIntroOverlay.tsx`, `originalIntroGfx.ts`):**
  - Zrekonstruowane z oryginalnego pliku `WOZZLE_intro .asm` z dyskietki: pełnoekranowa prezentacja z logo WOZZLE, animowanymi gwiazdkami (sparkle sprites), przewijanym tekstem i oryginalnymi napisami **CP-Verlag / Dark Mights 1992**, dostępna bezpośrednio z ekranu głównego przyciskiem **INTRO**.
- **Fabryczna tabela wyników (`originalLevels.ts` / `wozzleEngine.ts`):**
  - Wartości domyślne tabeli **HIGHSCORES** zostały wprost odczytane z oryginalnego pliku `WOZZLE.HSC` z dyskietki (zamiast losowych rekordów) i zapisywane po modyfikacjach w `localStorage` (`wozzle_highscores_v3`).

---

## 4. Jak przeniesiono mechanikę gry, timer i edytor WOZZEDIT

### Mechanika rozgrywki (1:1 z kodu 6502 `$08AD–$198F`)
- **Struktura etapów (`originalLevels.ts`):**
  - **100 ręcznie zaprojektowanych poziomów** z `$4000–$58FF` (`WOZZLE.LEV`, 64 bajty na planszę 8×8).
  - **19 rund bonusowych** z `$1CC2–$1D0D` pojawiających się po każdych 5 zwykłych poziomach — łącznie **119 etapów** zgodnych z tabelą `$1BCE`.
  - **21 oryginalnych kodów dostępu** (20 kodów etapowych co 5 poziomów + tajny kod **`WOZZEDIT`** uruchamiający edytor).
- **Reguła obrotu (`wozzleEngine.ts`, odpowiednik `$1121–$11C6`):**
  - Każdy kafelek koduje 4-bitową maskę ramion: `UP (1)`, `RIGHT (2)`, `DOWN (4)`, `LEFT (8)`.
  - Akcja *Fire* (kliknięcie / Spacja / Enter) na niepustym kafelku:
    1. Sprawdza, w których kierunkach wystają jego ramiona **przed obrotem** — każdy niepusty sąsiad połączony tym kierunkiem obraca się o **90° w prawo (CW)**.
    2. Sam wybrany kafelek obraca się o **90° w lewo (CCW)**.
- **Warunek wygranej i plansza docelowa:**
  - **Poziom zwykły:** prawa plansza pokazuje **poziome odbicie lustrzane** (z odpowiednim odbiciem bitów `LEFT ↔ RIGHT`) rozwiązania (`buildMirroredTarget`). Po dopasowaniu wszystkich 64 pól uruchamiany jest tryb zliczania pozostałego czasu na punkty (`draining`), a pasek spływa w tempie 1 ramki PAL (20 ms) na punkt (`$0FFF–$1024`).
  - **Runda bonusowa:** prawa plansza wyświetla wzorzec **2×2** na środku (`$0D8C`). Każde ułożenie tego wzorca 2×2 w dowolnym miejscu na lewej planszy usuwa te 4 kafelki i przyznaje **`+1` życie** (wraz z animacją błysku).
- **Zegar gry (audyt 6502 vs TypeScript):**
  - W oryginale C64 pętla główna (`$08AD–$08C2`) synchronizuje się z IRQ rastrowym dwukrotnie na iterację (`25 Hz`), a preskaler `$0FEE` wynosi **`15`** dla poziomów zwykłych (`30` ramek PAL = **`0,600 s`** na 1 piksel z `248` widocznych kroków + 1 pusty interwał = **`149,4 s`**) oraz **`1`** dla bonusu (`2` ramki PAL = `0,040 s` na piksel; z pustym interwałem = **`9,96 s`**).
  - W porcie `WozzleScene.ts` użyto stałego kroku akumulatora **`20 ms` (`50,00 Hz` PAL)** niezależnego od odświeżania monitora (60/120/144 Hz) i niezależnego od limitu 30 FPS renderera Phaser.
- **Animowany start i pusty interwał timera:**
  - `OPTIONS → ANIMATE SHUFFLE` (domyślnie ON, ustawienie zapisywane) włącza **256 ramek PAL = 5,12 s** tasowania przed każdym startem/restartem poziomu i bonusu, także w Test Play. W bonusie tasowanie zaczyna się po zamknięciu `BONUSROUND`. Menu nie tasuje plansz; powrót do menu zachowuje ostatni układ. Ustawienia v3 są migrowane do v4 z włączoną animacją; późniejsze wyłączenie opcji jest respektowane.
  - C64 i HD używają tego samego generatora i zegara: 256 losowań obracających wyłącznie sąsiadów wskazanego kafelka (jak `$0F27 → $1174`), zgrupowanych po 8 na płynny krok animacji co 160 ms; bez automatycznego kasowania wzorów bonusowych. Nieruchoma plansza docelowa, pełny pasek czasu, blokada ruchów. Pauza, OPTIONS i ukrycie karty zatrzymują animację; Infinite Time nie blokuje tasowania. Zmiana opcji obowiązuje od kolejnego startu.
  - Tasowanie zachowuje oparty na legalnych ruchach FIRE algorytm portu; nie emuluje sprzętowego generatora szumu SID ani sekwencji losowej oryginału. Tryb natychmiastowy i animowany wykonują te same 256 kroków (również w bonusie).
  - Po 248 ubytkach pasek jest pusty, lecz gra trwa jeszcze cały **249. interwał** (`loc_0F9B`): +0,60 s normalnie, +0,04 s w szybkim bonusie, +0,08 s w wygodnym bonusie. Pełne czasy: **149,40 / 9,96 / 19,92 s**, bez czasu animacji. Pusty interwał nie daje dodatkowego punktu przy zaliczeniu planszy.
- **Edytor poziomów WOZZEDIT (`EditorToolbar.tsx`, `WozzleScene.ts`, `wozzleEngine.ts`):**
  - Wybór dowolnego ze 100 poziomów, stawianie i obracanie kafelków, pędzle dla 16 kształtów, schowek kafelka i planszy, czyszczenie oraz Test Play.
  - **SAVE LVL / F1** nadpisuje aktualnie wybrany slot (np. LVL 007) edytowaną planszą i zapisuje bank w `localStorage` tej przeglądarki. Nie tworzy nowego numeru poziomu i nie pobiera pliku. `*` oznacza niezapisane zmiany. Zmiana poziomu lub wyjście bez SAVE LVL porzuca niezapisany układ; Test Play działa na kopii roboczej, nie nadpisuje slotu ani zapisu w przeglądarce; powrót przywraca edytowany układ i stan gwiazdki.
  - **EXP .JSON** pobiera `wozzle-levels.json` z kopią banku 100 poziomów, uwzględniając bieżącą edycję wyłącznie w pobieranym pliku. Nie zapisuje slotu ani przeglądarki i nie usuwa gwiazdki; edycję zapisuje tylko **SAVE LVL / F1**. **IMP .JSON** zastępuje cały bank i zapisuje go w przeglądarce. Format: `{ "format": "wozzle-levels", "version": 1, "levels": [...] }`, dokładnie 100 plansz po 64 liczby całkowite `0..15`. Błędny plik nie zmienia plansz. Pliki PRG nie są już obsługiwane.
  - **RESTORE** (między wyborem poziomu a ROT) przywraca bieżącą planszę ze źródła: ostatnio importowanego JSON-a, a bez importu z C64. Źródło jest przechowywane oddzielnie od edycji i zachowane po przeładowaniu. Przywrócony układ wymaga SAVE LVL, aby nadpisać slot.
  - **RESET 100 MAPS** wymaga ponownego kliknięcia w ciągu 3,5 s, bez systemowego okna potwierdzenia. Zawsze przywraca oryginalne 100 plansz C64, również po imporcie JSON; resetuje też źródło RESTORE do C64. Przywraca zapisany postęp C64; postęp każdego importowanego banku JSON jest przechowywany oddzielnie.
  - `Unlock All Levels` jest tymczasowym obejściem blokad: wybór wysokiego poziomu, Timeout i odświeżenie nie zwiększają rzeczywistego limitu odblokowań. Import nie kopiuje postępu C64 do JSON-a ani odwrotnie. Starszego, już nadpisanego limitu nie da się wiarygodnie odtworzyć bez wcześniejszej kopii zapisu.


---

## 5. Co jest dodatkowego względem oryginału z 1992 r.

1. **Tryb graficzny HD Industrial (4×)** z możliwością przełączania C64 ↔ HD w dowolnym momencie.
2. **CRT Raster Shader** (Commodore 1084S) z suwakami szerokości rastra (`0.5×–2.5×`) i intensywności (`0–100%`).
3. **Interakcja myszą i dotykiem:**
   - Bezpośrednie klikanie/stukanie w kafelki na planszy.
   - **Podświetlanie po najechaniu kursorem (`hover`)** w trakcie gry — natychmiast przenosi kursor i wyświetla **Neighbor Hints** (turkusowe obwódki sąsiadów, którzy obrócą się po kliknięciu).
   - Płynne animacje obrotu 90° (`115 ms` tween pokazujący rzeczywisty kierunek CW / CCW).
   - Ikona **Undo** obok logo w grze cofa po jednym ruchu: tylko układ planszy, bez przywracania czasu, punktów, żyć ani kursora. Działa w zwykłej rozgrywce, bonusie i Test Play, w C64 i HD, bez wymogu Trainera. W bonusie przywraca także kafelki usunięte danym ruchem, ale nie odbiera zdobytego życia. Historia jest czyszczona przy starcie/retry; cofanie jest nieaktywne podczas pauzy, tasowania i po zakończeniu rozgrywki na planszy.
4. **Wygodne sterowanie i skróty:**
   - Klawiatura: strzałki / `WASD`, `Spacja`/`Enter` (obrót), **`P`** (pauza z zamrożeniem timera), **`R`** (natychmiastowy restart/ponowne przetasowanie poziomu), `ESC` (powrót do menu).
   - Opcjonalny ekranowy **C64 D-Pad** dla smartfonów.
   - Minimalistyczne, **pływające kontrolki z przezroczystym tłem paska** (w grze: Pauza, Retry, Fullscreen, Opcje; poza grą: Fullscreen i Opcje).
5. **Pełnoekranowa responsywność:**
   - **Desktop i mobile/tablet landscape:** okno gry zajmuje **100% wysokości ekranu**.
   - **Mobile portrait:** dwie jednakowe, kwadratowe plansze są ułożone pionowo; HUD zachowuje proporcje 320×40. Cały układ mieści się w dostępnej przestrzeni, bez rozciągania i niezależnego skalowania plansz. Pasek edytora rezerwuje swoją rzeczywistą wysokość.
6. **Opcje jakości życia i Trainer:**
   - **Lock Blue-Violet** — blokada klasycznej niebiesko-fioletowej palety C64 na wszystkich 100 poziomach.
   - **Authentic vs Comfortable Bonus Speed** — wybór między oryginalnym tempem bonusu (~10 s) a wygodnym (~20 s).
   - **Laxity/Rainbowman Trainer (+2):** `Infinite Lives` oraz `Infinite Time`.
   - **Zapisywanie postępu i rekordów** (odblokowane poziomy, nazwa gracza, Highscores, edytowane plansze) w `localStorage`.
7. **Dwie gotowe dystrybucje offline:**
   - **PWA (`dist-pwa/`)** z Service Workerem, auto-aktualizacją wersji i instalacją na ekranie głównym (iOS / Android / Desktop).
   - **Singlefile HTML (`dist/index.html`)** — cała gra, WASM, SID i grafiki spakowane w jeden samowystarczalny plik ~1,7 MB.

---

## 6. Co można jeszcze dodać (pomysły rozwoju / roadmapa)

- **Osobna ścieżka dźwiękowa dla trybu HD (MP3 / OGG lub drugi SID):**
  - Automatyczne przełączanie muzyki między oryginalnym `Wozzle.sid` (w trybie C64) a nowoczesnym remiksem/aranżacją w formacie **MP3/OGG/Opus** (albo alternatywnym plikiem **SID** / aranżacją multi-SID) w trybie **HD Industrial**, z możliwością niezależnego wyboru ścieżki w `OPTIONS` (np. *Auto / Original 6581 SID / HD Soundtrack*).
- **Wsparcie dla fizycznych gamepadów (Gamepad API):**
  - Gra padem Xbox / PlayStation / USB-Competition Pro (D-Pad/gałka + przycisk A/Cross jako Fire, Start jako Pauza).
- **Dzielenie się własnymi poziomami WOZZEDIT:**
  - Eksport/import pojedynczej planszy jako krótki link URL (zakodowane 64 kafelki w base64/hash) lub kod QR, plus pakiety poziomów społeczności (`.json`).
- **Licznik ruchów i ranking czasowy:**
  - Rekordy najlepszego czasu na każdym ze 100 poziomów.
- **Ułatwienia dostępności:**
  - Tryb wysokiego kontrastu / palety przyjazne daltonistom (rozróżnianie kafelków dodatkowymi znacznikami kształtów) oraz opcjonalne wyłączenie błysków w bonusie.
- **Integracja z bazą rekordów / wyzwaniami:**
  - Opcjonalna codzienna plansza (*Daily Wozzle*) z deterministycznym seedem tasowania i porównaniem czasu/liczby ruchów.

---

## 7. Uruchamianie, budowanie i wdrażanie

### Środowisko deweloperskie
```bash
npm install
npm run dev
```

### Kontrola typów i budowanie produkcyjne
```bash
# Testy timera i tasowania (bez renderera)
npm test

# Sprawdzenie TypeScript
npx tsc --noEmit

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
plus gotowy `dist-portals/wozzle-<portal>.zip` z `index.html` w korzeniu. Ścieżki zasobów są
względne (`./assets/`), więc paczki działają w podkatalogach i osadzeniu iframe. Nie zawierają
Service Workera. Zwykłe `npm run build` nadal tworzy samowystarczalny singlefile w `dist/`.

- **Yandex:** `/sdk.js`, raportowanie gotowości i start/stop rozgrywki.
- **CrazyGames:** SDK v3, inicjalizacja, loading i gameplay start/stop.
- **Poki:** SDK v2, inicjalizacja, zakończenie ładowania i gameplay start/stop.
- **itch.io:** samodzielna paczka HTML5 bez SDK; projekt „HTML / played in the browser”.
- **Gryfek:** standardowa paczka HTML5 bez SDK; szczegółowe wymagania integracji należy potwierdzić z portalem.

Adaptery WOZZLE uwzględniają menu, pauzę, OPTIONS, INTRO i ukrycie karty. Brak SDK poza
portalem nie blokuje gry. SDK są pobierane dopiero przy uruchomieniu paczki na portalu,
nie podczas budowania. Same paczki nie gwarantują akceptacji publikacji; reklamy, konta,
cloud save oraz inne wymagania wydawcy nie są częścią tej integracji.

### Metadane i grafiki publikacji

Adres kanoniczny i adresy OG/X: `https://loleus.github.io/woozle/`.
Autor portu: **LUKAMI — loleus@gmail.com**. Przesłany screenshot jest zachowany jako
`public/screen.jpg` (1920×1080), kopiowany przy buildzie i wskazany w Open Graph,
karcie X `summary_large_image` oraz manifeście PWA. Instagram nie ma osobnego standardu
metatagów kart WWW — dostępny jest ten sam screenshot do publikacji i metadane OG.

Ikony favicon, Apple i PWA pochodzą z oryginalnego logo WOZZLE, złożonego w dwie linie
na kwadratowym tle. Wariant maskable ma bezpieczny margines. Są w `public/icons/`;
można je odtworzyć przez `npm run generate:icons`. Build PWA używa tego samego generatora.

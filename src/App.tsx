import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createMechanicusGame } from './mechanicus/phaser/createMechanicusGame';
import { mechanicusBridge, type MechanicusSnapshot } from './mechanicus/phaser/MechanicusBridge';
import { C64BitmapText } from './mechanicus/components/C64BitmapText';
import { HelpOverlay } from './mechanicus/components/HelpOverlay';
import { SettingsModal } from './mechanicus/components/SettingsModal';
import { TitleCard, type TitleCardDock } from './mechanicus/components/TitleCard';
import { ContinueButton, MenuOptionsRow, TouchControls } from './mechanicus/components/TouchControls';
import { computeScreenLayout, FULL_BORDER, TRIMMED_BORDER } from './mechanicus/phaser/screenLayout';

/** Last line of the original title menu text — the bottom strip lives under it. */
const MENU_BOTTOM_ROW = 232;

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

const CANVAS_HOST_ID = 'mechanicus-phaser-host';

function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const on = () => setCoarse(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return coarse;
}

function HeaderButton({
  title,
  onClick,
  pressed,
  disabled,
  children,
}: {
  title: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      className={`inline-flex h-7 min-w-7 items-center justify-center rounded border px-1 shadow-md transition disabled:cursor-not-allowed disabled:opacity-35 ${
        pressed ? 'border-[#edf171] bg-[#2e2c9b] text-[#edf171] hover:bg-[#3a38b5]' : 'border-slate-700 bg-slate-900/95 text-slate-200 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}

export function App() {
  const [snapshot, setSnapshot] = useState<MechanicusSnapshot | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewH, setViewH] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 800));
  const [viewW, setViewW] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [touchH, setTouchH] = useState(0);
  const controlsRef = useRef<HTMLDivElement>(null);
  const coarse = useCoarsePointer();
  // Mobile layout (portrait bands / landscape side columns) also applies to narrow windows.
  const mobile = coarse || viewW < 768;

  const canFullscreen =
    typeof document !== 'undefined' &&
    Boolean(document.documentElement.requestFullscreen || (document.documentElement as FullscreenElement).webkitRequestFullscreen);

  // Mount Phaser (and the game engine) once.
  useEffect(() => {
    const unsub = mechanicusBridge.onState(setSnapshot);
    const game = createMechanicusGame(CANVAS_HOST_ID);
    return () => {
      unsub();
      game.destroy(true);
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setViewH(window.innerHeight);
      setViewW(window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const overlayOpen = settingsOpen || helpOpen;
  const paused = userPaused || overlayOpen;
  // The title card (and its portrait bands) live only on the unpaused title menu.
  const showTitle = snapshot !== null && snapshot.mode === 'menu' && !paused;
  // Portrait mobile bands report their pixel extents here so the picture can avoid them.
  const [bandMetrics, setBandMetrics] = useState({ top: 0, bottom: 0 });
  const handleBandMetrics = useCallback((m: { top: number; bottom: number }) => setBandMetrics(m), []);

  // Portal SDKs / PWA updater listen to this small DOM signal.
  useEffect(() => {
    if (!snapshot) return;
    // TitleScene (intro/menu) is where the PWA updater may reload; never during play or name entry.
    const scene = paused
      ? 'PausedScene'
      : snapshot.mode === 'playing'
        ? 'GameScene'
        : snapshot.mode === 'highscores'
          ? 'ScoresScene'
          : 'TitleScene';
    document.documentElement.dataset.scene = scene;
    window.dispatchEvent(new CustomEvent('mechanicus:scene', { detail: scene }));
  }, [snapshot?.mode, paused]);

  // The game (and its SID sound) stops completely while paused or while a window is open.
  useEffect(() => {
    mechanicusBridge.send({ type: 'set_paused', paused });
  }, [paused]);

  const showTouch =
    snapshot !== null &&
    !paused &&
    (snapshot.settings.touchControls === 'on' || (snapshot.settings.touchControls === 'auto' && coarse));
  // Landscape touch play: the buttons live on the black side strips beside the picture, so they
  // must NOT reserve any bottom space — the table gets the full-height desktop layout instead.
  const sideStrips = showTouch && mobile && viewW > viewH && snapshot?.mode === 'playing';

  // The C64 screen uses the full height (the transparent header floats over the border, as in
  // WOZZLE); only the touch buttons, when shown, keep the bottom clear (portrait / desktop row).
  useLayoutEffect(() => {
    const send = () => {
      const bottom = sideStrips
        ? 0
        : Math.round(showTouch && controlsRef.current ? controlsRef.current.getBoundingClientRect().height : 0);
      setTouchH(bottom);
      // Portrait title bands claim their own space; every other dock floats over the picture.
      const top = showTitle && bandsSane ? bandMetrics.top : 0;
      const bandBottom = showTitle && bandsSane ? bandMetrics.bottom : 0;
      mechanicusBridge.send({ type: 'set_reserved', top, bottom: Math.max(bottom, bandBottom) });
    };
    send();
    const el = controlsRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(send);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showTouch, sideStrips, snapshot?.mode, viewW, viewH, showTitle, bandMetrics]);

  // Pause hotkey (the C64 keyboard owns everything else; P is needed for names).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Pause' || e.code === 'F9') {
        e.preventDefault();
        if (!overlayOpen) setUserPaused((p) => !p);
      } else if (e.code === 'F10') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      } else if (e.code === 'Escape' && overlayOpen) {
        setSettingsOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overlayOpen]);

  useEffect(() => {
    const updateFs = () => {
      const doc = document as FullscreenDocument;
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', updateFs);
    document.addEventListener('webkitfullscreenchange', updateFs);
    updateFs();
    return () => {
      document.removeEventListener('fullscreenchange', updateFs);
      document.removeEventListener('webkitfullscreenchange', updateFs);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const el = document.documentElement as FullscreenElement;
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    } catch {
      // Fullscreen refused (iOS Safari, iframes)
    }
  }, []);

  // Title card (logo, credit, sound bar, START) next to the original title menu.
  let titleDock: TitleCardDock = 'strip';
  let titleScale = 4;
  let titleStyle: CSSProperties = { bottom: touchH };
  let titleGutter = 0;
  // A band measurement taken while the viewport was mid-rotation can be garbage (it poisoned
  // the reservation once and starved the picture to a fraction of the screen) — reject any
  // pair that would eat more than55% of the height; the next sane measurement takes over.
  const bandsSane = bandMetrics.top + bandMetrics.bottom <= viewH * 0.55;
  if (snapshot) {
    const src = snapshot.settings.fullBorder ? FULL_BORDER : TRIMMED_BORDER;
    // The portrait mobile bands reserve their space; every other dock floats over free areas.
    const reservedTop = showTitle && bandsSane ? bandMetrics.top : 0;
    const reservedBottom = Math.max(touchH, showTitle && bandsSane ? bandMetrics.bottom : 0);
    const lay = computeScreenLayout(viewW, viewH, src, reservedTop, reservedBottom);
    const below = viewH - reservedBottom - (lay.y + lay.height);
    // Black gutter beside the picture — the landscape side columns never grow past it.
    titleGutter = lay.x;
    // The bottom strip sizes itself from the game scale, so it always keeps the same size
    // relative to the picture (no fixed px, no large/small flip while resizing).
    titleScale = lay.scale;
    if (mobile && viewH >= viewW) {
      // Portrait: logo/credit above the picture, controls below — nothing covers the game.
      titleDock = 'split';
      titleStyle = {};
    } else if (mobile) {
      // Landscape: logo at the left edge, controls at the right edge, game at full height.
      titleDock = 'sides';
      titleStyle = {};
    } else if (lay.x >= 236) {
      titleDock = 'side';
      titleStyle = { left: 0, top: 44, bottom: touchH, width: lay.x };
    } else if (below >= 210) {
      titleDock = 'below';
      titleStyle = { left: 0, right: 0, top: lay.y + lay.height, bottom: touchH };
    } else {
      // Bottom strip: centre it in the band between the last menu line and the bottom of the
      // screen, so the gaps above and below the bar are always equal. Falls back to bottom
      // anchoring when the band is too short for the proportional bar.
      const bandTop = lay.y + (MENU_BOTTOM_ROW - src.cropY) * lay.scale;
      const bandH = viewH - reservedBottom - bandTop;
      if (bandH >= 19 * lay.scale + 8) titleStyle = { top: bandTop, bottom: touchH };
    }
  }

  const trainerOn = snapshot && (snapshot.settings.trainer.infiniteBalls || snapshot.settings.trainer.infiniteTime);

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-black text-white select-none">
      <div id={CANVAS_HOST_ID} className="h-full w-full touch-none" aria-label="Mechanicus — Commodore 64 screen" />

      {snapshot && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-[35] flex h-11 items-center justify-between bg-transparent px-2 pt-[env(safe-area-inset-top)]">
          <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            {snapshot.mode === 'playing' && (
              <HeaderButton title="Back to menu (RESTORE / Esc)" onClick={() => mechanicusBridge.send({ type: 'restore' })} disabled={paused}>
                <C64BitmapText text="MENU" height={8} palette="white" />
              </HeaderButton>
            )}
            {(snapshot.mode === 'intro' || snapshot.mode === 'highscores') && (
              <HeaderButton title="Close (Space / Esc)" onClick={() => mechanicusBridge.send({ type: 'restore' })} disabled={paused}>
                <C64BitmapText text="CLOSE" height={8} palette="white" />
              </HeaderButton>
            )}
            {snapshot.mode === 'menu' && !showTitle && (
              <>
                <HeaderButton title="Original intro (I)" onClick={() => mechanicusBridge.send({ type: 'show_intro' })} disabled={paused}>
                  <C64BitmapText text="INTRO" height={8} palette="yellow" />
                </HeaderButton>
                <HeaderButton title="Highscores (H)" onClick={() => mechanicusBridge.send({ type: 'tap_key', key: 'H', frames: 3 })} disabled={paused}>
                  <C64BitmapText text="SCORES" height={8} palette="yellow" />
                </HeaderButton>
              </>
            )}
            {trainerOn && (
              <span className="hidden rounded border border-[#edf171]/50 bg-[#2e2c9b]/90 px-1.5 py-1 shadow-md sm:inline-flex">
                <C64BitmapText
                  text={`TRAINER: ${[snapshot.settings.trainer.infiniteBalls ? 'BALLS' : '', snapshot.settings.trainer.infiniteTime ? 'TIME' : ''].filter(Boolean).join('+')}`}
                  height={8}
                  palette="yellow"
                />
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1">
            <HeaderButton title={userPaused ? 'Resume (F9)' : 'Pause (F9)'} onClick={() => setUserPaused((p) => !p)} pressed={userPaused}>
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                {userPaused ? <path d="M4 2.5v11l9-5.5z" /> : (<><rect x="3" y="2.5" width="3.5" height="11" rx="0.8" /><rect x="9.5" y="2.5" width="3.5" height="11" rx="0.8" /></>)}
              </svg>
            </HeaderButton>
            <HeaderButton title="Controls" onClick={() => setHelpOpen(true)}>
              <C64BitmapText text="?" height={9} palette="white" />
            </HeaderButton>
            {canFullscreen && (
              <HeaderButton title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'} onClick={() => void toggleFullscreen()}>
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {isFullscreen
                    ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
                    : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}
                </svg>
              </HeaderButton>
            )}
            <HeaderButton title="Options & Trainer (F10)" onClick={() => setSettingsOpen(true)}>
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .69.4 1.31 1.02 1.59.16.07.33.11.5.11H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
            </HeaderButton>
          </div>
        </header>
      )}

      {userPaused && !overlayOpen && (
        <div className="fixed inset-0 z-[15] flex items-center justify-center p-4" role="dialog" aria-label="Paused">
          <div className="w-full max-w-xs rounded-xl border-2 border-[#706deb] bg-[#0b1021] px-6 py-5 text-center">
            <div className="flex justify-center"><C64BitmapText text="PAUSED" height={20} palette="yellow" /></div>
            <div className="mt-2.5 flex justify-center"><C64BitmapText text="C64 FROZEN" height={9} palette="cyan" /></div>
            <button
              type="button"
              onClick={() => setUserPaused(false)}
              className="mt-4 flex w-full items-center justify-center rounded-lg border border-[#edf171]/70 bg-[#2e2c9b] py-2.5 transition hover:bg-[#3f3dc4]"
              aria-label="Resume"
            >
              <C64BitmapText text="RESUME" height={12} palette="yellow" />
            </button>
          </div>
        </div>
      )}

      {showTitle && snapshot && (
        <TitleCard
          snapshot={snapshot}
          dock={titleDock}
          style={titleStyle}
          scale={titleScale}
          optionsRow={<MenuOptionsRow snapshot={snapshot} />}
          onMetrics={handleBandMetrics}
          measureKey={`${viewW}x${viewH}`}
          gutter={titleGutter}
        />
      )}

      {showTouch && snapshot && (
        <TouchControls ref={controlsRef} snapshot={snapshot} mobile={mobile} sides={sideStrips} gutter={titleGutter} />
      )}

      {/* Highscores on mobile: full-height picture — CONTINUE floats on the black bar
          (side strip in landscape, over the letterbox in portrait) with no reservation. */}
      {showTouch && mobile && snapshot && snapshot.mode === 'highscores' && !snapshot.nameEntry && (
        viewH < viewW ? (
          <div
            className="pointer-events-none fixed inset-y-0 right-0 z-20 flex items-center justify-center pr-[env(safe-area-inset-right)]"
            style={{ width: Math.round(Math.max(64, Math.min(titleGutter || 176, 176))) }}
          >
            <ContinueButton className="h-10 w-auto max-w-full" />
          </div>
        ) : (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[env(safe-area-inset-bottom)]">
            <ContinueButton className="h-10 w-44" />
          </div>
        )
      )}

      {helpOpen && <HelpOverlay onClose={() => setHelpOpen(false)} />}
      {settingsOpen && snapshot && <SettingsModal snapshot={snapshot} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

export default App;

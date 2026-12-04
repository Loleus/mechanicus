// Start scene companion (WOZZLE "TitleOverlay" pattern): the original Mechanicus logo, the port
// credit, the sound bar (MUSIC | SOUND | FX) and START. The original title menu itself stays
// fully visible — on desktop the card is docked in free space next to (or under) the C64 screen
// or shrinks to a slim strip over the border; on mobile it splits into a portrait top/bottom
// band or two landscape edge columns, so the picture itself is never covered.

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import logoUrl from '../assets/mechanicus-logo.png';
import { sidAudio } from '../audio/sidAudio';
import { mechanicusBridge, type MechanicusSnapshot } from '../phaser/MechanicusBridge';
import { C64BitmapText } from './C64BitmapText';

/** Desktop docks; `split`/`sides` are the mobile portrait / landscape layouts. */
export type TitleCardDock = 'side' | 'below' | 'strip' | 'split' | 'sides';

/**
 * Original intro logo (cropped from the intro screen, black = transparent). Drawn once into a
 * canvas at an integer zoom: crisp pixels and no per-frame image rescaling over the game canvas.
 */
export function MechanicusLogo({ className = '', style }: { className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const img = new Image();
    img.onload = () => {
      const zoom = Math.max(1, Math.min(4, Math.round(window.devicePixelRatio || 1) * 2));
      canvas.width = img.width * zoom;
      canvas.height = img.height * zoom;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = logoUrl;
  }, []);
  return (
    <canvas
      ref={ref}
      width={320}
      height={52}
      role="img"
      aria-label="Mechanicus"
      className={`block h-auto max-w-full select-none ${className}`}
      style={{ aspectRatio: '320 / 52', ...style }}
    />
  );
}

function PortedBy({ height = 8 }: { height?: number }) {
  return (
    <a
      href="https://loleus.itch.io/"
      target="_blank"
      rel="noopener noreferrer"
      title="loleus.itch.io"
      className="flex items-center justify-center rounded hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#75cec8]"
    >
      <C64BitmapText text="PORTED BY LUKAMI (c)2026" height={height} palette="muted" />
    </a>
  );
}

function Toggle({
  label,
  on,
  title,
  onClick,
  height = 10,
  padX = 8,
  padY = 8,
}: {
  label: string;
  on: boolean;
  title: string;
  onClick: () => void;
  height?: number;
  padX?: number;
  padY?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={`${label} ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
      style={{ padding: `${padY}px ${padX}px` }}
      className={`flex min-w-0 flex-1 items-center justify-center rounded-md border transition ${
        on ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
      }`}
    >
      {/* "ON " keeps the width of "OFF": the bar does not jump when switching. */}
      <C64BitmapText text={`${label} ${on ? 'ON ' : 'OFF'}`} height={height} palette={on ? 'cyan' : 'muted'} />
    </button>
  );
}

/**
 * The master switch has its own colours (red when off, green when on) and a double border, so it
 * never looks like MUSIC / FX next to it.
 */
function SoundSwitch({
  on,
  onClick,
  height = 10,
  padX = 8,
  padY = 8,
  ownRow,
}: {
  on: boolean;
  onClick: () => void;
  height?: number;
  padX?: number;
  padY?: number;
  ownRow?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Master sound (browser audio)"
      aria-label={`Sound ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
      style={{ padding: `${padY}px ${padX}px` }}
      className={`flex min-w-0 items-center justify-center rounded-md border-2 outline ${ownRow ? 'order-first basis-full' : 'flex-[1.35]'} outline-1 outline-offset-2 transition ${
        on
          ? 'border-[#89e581] bg-[#143020] outline-[#89e581]/50 hover:bg-[#193d28]'
          : 'border-[#ff8a8a]/80 bg-[#2a0f14] outline-[#ff8a8a]/40 hover:bg-[#3a1419]'
      }`}
    >
      <C64BitmapText text={`SOUND ${on ? 'ON ' : 'OFF'}`} height={height} palette={on ? 'green' : 'red'} />
    </button>
  );
}

/** Sizes of the bottom strip: CSS px derived from the game scale (CSS px per C64 pixel), so the
 * bar grows and shrinks with the picture instead of jumping between two fixed variants. */
function stripMetrics(s: number) {
  const u = (k: number, min: number) => Math.max(min, Math.round(k * s));
  return {
    port: u(2.7, 8),
    bar: { h: u(2.9, 9), px: u(2.4, 7), py: u(1.8, 6), gap: u(2.2, 6), pad: u(1.6, 5) },
    start: { h: u(3.1, 10), px: u(5.3, 14), py: u(2.7, 8) },
    gapX: u(4, 10),
    gapY: u(1, 2),
    padX: u(2.7, 8),
    padY: u(1, 3),
  };
}

interface BarSize {
  h: number;
  px: number;
  py: number;
  gap: number;
  pad: number;
}

/** Default (card docks): the fixed small bar as before. */
const BAR_CARD: BarSize = { h: 10, px: 8, py: 8, gap: 8, pad: 6 };

/**
 * | MUSIC - SOUND - FX | as in the WOZZLE menu: one clearly framed container around the three
 * switches, the wider master SOUND in the middle set apart by dividers.
 */
function AudioBar({
  music,
  sound,
  fx,
  onMusic,
  onSound,
  onFx,
  size = BAR_CARD,
  stacked,
  column,
  className = '',
  style,
}: {
  music: boolean;
  sound: boolean;
  fx: boolean;
  onMusic: () => void;
  onSound: () => void;
  onFx: () => void;
  size?: BarSize;
  /** Narrow card: SOUND on its own full-width row, MUSIC and FX below it. */
  stacked?: boolean;
  /** Landscape side column: one switch per row (a horizontal bar never fits the margin). */
  column?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const divider = column ? (
    <div className="mx-1 h-px shrink-0 bg-slate-600" aria-hidden="true" />
  ) : stacked ? null : (
    <div className="my-1 w-px shrink-0 bg-slate-600" aria-hidden="true" />
  );
  return (
    <div
      style={{ gap: `${size.gap}px`, padding: `${size.pad}px`, ...style }}
      className={`flex items-stretch rounded-lg border-2 ${column ? 'flex-col [&>button]:flex-none' : stacked ? 'flex-wrap' : ''} border-slate-500/80 bg-[#060a14] ${className}`}
      role="group"
      aria-label="Audio"
    >
      <Toggle label="MUSIC" on={music} title="Menu F1: music in the menu and highscore screens" onClick={onMusic} height={size.h} padX={size.px} padY={size.py} />
      {divider}
      <SoundSwitch on={sound} onClick={onSound} height={size.h} padX={size.px} padY={size.py} ownRow={stacked} />
      {divider}
      <Toggle label="FX" on={fx} title="Menu F3: sound effects while playing" onClick={onFx} height={size.h} padX={size.px} padY={size.py} />
    </div>
  );
}

function StartButton({
  onClick,
  height = 11,
  padX = 16,
  padY = 10,
  className = '',
  style,
}: {
  onClick: () => void;
  height?: number;
  padX?: number;
  padY?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Start game (SPACE)"
      aria-label="Start"
      style={{ padding: `${padY}px ${padX}px`, ...style }}
      className={`flex min-w-0 items-center justify-center rounded-md border-2 border-[#edf171]/70 bg-[#2e2c9b] transition hover:bg-[#3f3dc4] ${className}`}
    >
      <C64BitmapText text="START" height={height} palette="yellow" />
    </button>
  );
}

export function TitleCard({
  snapshot,
  dock,
  style,
  scale = 4,
  optionsRow,
  onMetrics,
  measureKey,
  gutter,
}: {
  snapshot: MechanicusSnapshot;
  dock: TitleCardDock;
  style?: CSSProperties;
  /** CSS px per C64 pixel of the game picture — the bottom strip sizes itself from it. */
  scale?: number;
  /** Touch options row (PLAYERS / TABLE / HIGHSCORES) shown in the mobile layouts. */
  optionsRow?: ReactNode;
  /** Extents of the portrait bands, so the game can reserve the space they occupy. */
  onMetrics?: (m: { top: number; bottom: number }) => void;
  /** `${viewW}x${viewH}` — re-measure the bands whenever the viewport changes. */
  measureKey?: string;
  /** Black gutter beside the picture: the landscape side columns never grow past it. */
  gutter?: number;
}) {
  const { settings, music, fx } = snapshot;

  const toggleSound = () => {
    const next = !settings.soundEnabled;
    if (next) sidAudio.unlockFromUserGesture();
    mechanicusBridge.send({ type: 'update_settings', patch: { soundEnabled: next } });
  };
  // Turning MUSIC or FX on also switches SOUND on (handled by the scene for every input path).
  const toggleMusic = () => mechanicusBridge.send({ type: 'set_music', on: !music });
  const toggleFx = () => mechanicusBridge.send({ type: 'set_fx', on: !fx });
  const start = () => mechanicusBridge.send({ type: 'tap_key', key: 'SPACE', frames: 3 });

  // Report the portrait band extents (0 for every other dock) so App can keep the picture clear.
  // Re-measures on every viewport change and once more after paint: a measurement taken while
  // the viewport was mid-rotation used to stick and starve the game to a fraction of its height.
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!onMetrics) return;
    const send = () => {
      const top = dock === 'split' ? topRef.current?.getBoundingClientRect() : undefined;
      const bottom = dock === 'split' ? bottomRef.current?.getBoundingClientRect() : undefined;
      onMetrics({
        top: top ? Math.round(top.bottom) : 0,
        bottom: bottom ? Math.round(window.innerHeight - bottom.top) : 0,
      });
    };
    send();
    const raf = requestAnimationFrame(send);
    window.addEventListener('resize', send);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', send);
    };
  }, [onMetrics, dock, measureKey]);

  if (dock === 'split' || dock === 'sides') {
    // Mobile: the picture keeps its own space. Portrait stacks the logo/credit above the game
    // and the controls below it; landscape parks the logo column at the left edge and the
    // controls at the right edge, so the game gets the full screen height.
    const m = stripMetrics(scale);
    const logoColumn = (
      <div className="flex w-full flex-col items-center gap-0.5">
        <MechanicusLogo className="w-full" />
        <PortedBy height={m.port} />
      </div>
    );
    if (dock === 'split') {
      return (
        <>
          {/* Portrait: logo + credit above the picture. */}
          <div
            ref={topRef}
            className="pointer-events-none fixed inset-x-0 top-[calc(2.75rem+env(safe-area-inset-top))] z-[12] flex justify-center px-3 pt-1"
          >
            <div
              className="pointer-events-auto flex w-full max-w-[24rem] flex-col items-center gap-1 rounded-xl bg-black/70 px-3 py-2 shadow-lg"
              role="region"
              aria-label="Mechanicus logo"
            >
              {logoColumn}
            </div>
          </div>
          {/* Portrait: sound bar + START (+ touch options) below the picture. */}
          <div
            ref={bottomRef}
            className="pointer-events-none fixed inset-x-0 bottom-0 z-[12] flex justify-center px-3 pb-[env(safe-area-inset-bottom)]"
          >
            <div
              className="pointer-events-auto flex w-full max-w-[34rem] flex-col items-center gap-2 rounded-xl bg-black/70 px-3 py-2 shadow-lg"
              role="region"
              aria-label="Mechanicus title"
            >
              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} size={m.bar} />
                <StartButton onClick={start} height={m.start.h} padX={m.start.px} padY={m.start.py} />
              </div>
              {optionsRow && <div className="w-full">{optionsRow}</div>}
            </div>
          </div>
        </>
      );
    }
    // Landscape: full-height picture (same math as desktop); logo/credit centred at the left
    // edge (options pinned under it), the sound bar and START centred at the right edge. Both
    // columns are clamped to the black gutter beside the picture and use compact controls, so
    // the buttons live on the black bars and never grow over the game.
    const colW = gutter && gutter > 0 ? Math.round(Math.max(64, Math.min(gutter, 176))) : 64;
    const compact = { bar: { h: 7, px: 5, py: 4, gap: 4, pad: 4 }, start: { h: 7, px: 8, py: 5 } };
    return (
      <>
        <div
          className="pointer-events-none fixed inset-y-0 left-0 z-[12] flex flex-col items-center justify-center gap-2 px-1.5 py-2 pl-[env(safe-area-inset-left)]"
          style={{ width: colW }}
        >
          <div className="pointer-events-auto flex w-full flex-col items-center gap-1">{logoColumn}</div>
          {optionsRow && <div className="pointer-events-auto absolute inset-x-1 bottom-2 [&_button]:h-9">{optionsRow}</div>}
        </div>
        <div
          className="pointer-events-none fixed inset-y-0 right-0 z-[12] flex flex-col items-center justify-center gap-2 px-1.5 py-2 pr-[env(safe-area-inset-right)]"
          style={{ width: colW }}
        >
          <div className="pointer-events-auto flex w-full flex-col items-center gap-2">
            <AudioBar column music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} size={compact.bar} />
            <StartButton onClick={start} height={compact.start.h} padX={compact.start.px} padY={compact.start.py} />
          </div>
        </div>
      </>
    );
  }

  if (dock === 'strip') {
    // No free space around the screen: one bar over the (empty) lower border of the title menu.
    // Everything scales with the game (stripMetrics), so resizing the window never flips the bar
    // between two fixed variants and it always keeps the same size relative to the picture.
    const m = stripMetrics(scale);
    return (
      <div className="pointer-events-none fixed inset-x-0 z-[12] flex items-center justify-center px-2 pb-[env(safe-area-inset-bottom)]" style={style}>
        <div
          style={{ columnGap: `${m.gapX}px`, rowGap: `${m.gapY}px`, padding: `${m.padY}px ${m.padX}px` }}
          className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center rounded-xl bg-black/80 shadow-lg"
          role="region"
          aria-label="Mechanicus title"
        >
          {/* The logo takes exactly the width of the credit line under it. */}
          <div className="grid grid-cols-[max-content] justify-items-stretch gap-0.5">
            <MechanicusLogo style={{ width: 0, minWidth: '100%' }} />
            <PortedBy height={m.port} />
          </div>
          <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} size={m.bar} />
          <StartButton onClick={start} height={m.start.h} padX={m.start.px} padY={m.start.py} />
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed z-[12] flex items-center justify-center p-2" style={style}>
      <div
        className={`pointer-events-auto w-full rounded-xl border-2 border-[#706deb] bg-[#0b1021]/95 shadow-[0_12px_32px_rgba(0,0,0,0.7)] ${dock === 'side' ? 'max-w-[300px] p-3' : 'max-w-md p-2.5'}`}
        role="region"
        aria-label="Mechanicus title"
      >
        <div className="flex flex-col items-center gap-1.5">
          <MechanicusLogo className="w-full" />
          <PortedBy />
        </div>

        <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} stacked={dock === 'below'} className="mt-3" />

        <StartButton onClick={start} className="mt-2 w-full" />

        {dock === 'side' && (
          <div className="mt-2 flex justify-center">
            <C64BitmapText text={`PLAYERS ${snapshot.players}  TABLE ${snapshot.table}`} height={8} palette="cyan" />
          </div>
        )}
      </div>
    </div>
  );
}

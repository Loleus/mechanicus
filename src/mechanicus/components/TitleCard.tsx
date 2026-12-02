// Start scene companion (WOZZLE "TitleOverlay" pattern): the original Mechanicus logo, the port
// credit, the sound bar (MUSIC | SOUND | FX) and INTRO / SCORES / START. The original title menu
// itself stays fully visible — the card is docked in the free space next to (or under) the C64
// screen, or shrinks to a slim strip over the border when there is no free space.

import { useEffect, useRef, type CSSProperties } from 'react';
import logoUrl from '../assets/mechanicus-logo.png';
import { sidAudio } from '../audio/sidAudio';
import { mechanicusBridge, type MechanicusSnapshot } from '../phaser/MechanicusBridge';
import { C64BitmapText, c64TextHeight } from './C64BitmapText';

export type TitleCardDock = 'side' | 'below' | 'strip';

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
  className?: string;
  style?: CSSProperties;
}) {
  const divider = stacked ? null : <div className="my-1 w-px shrink-0 bg-slate-600" aria-hidden="true" />;
  return (
    <div
      style={{ gap: `${size.gap}px`, padding: `${size.pad}px`, ...style }}
      className={`flex items-stretch rounded-lg border-2 ${stacked ? 'flex-wrap' : ''} border-slate-500/80 bg-[#060a14] ${className}`}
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
}: {
  snapshot: MechanicusSnapshot;
  dock: TitleCardDock;
  style?: CSSProperties;
  /** CSS px per C64 pixel of the game picture — the bottom strip sizes itself from it. */
  scale?: number;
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

  if (dock === 'strip') {
    // No free space around the screen: one bar over the (empty) lower border of the title menu.
    // Everything scales with the game (stripMetrics), so resizing the window never flips the bar
    // between two fixed variants and it always keeps the same size relative to the picture.
    const m = stripMetrics(scale);
    // The credit line hangs under the logo inside the left column, which makes that column
    // taller than the logo itself. Shift the controls up by exactly that overhang so the logo,
    // the sound bar and START share one vertical centre line.
    const portOverhang = c64TextHeight(m.port) + 2;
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
          <AudioBar
            music={music}
            sound={settings.soundEnabled}
            fx={fx}
            onMusic={toggleMusic}
            onSound={toggleSound}
            onFx={toggleFx}
            size={m.bar}
            style={{ marginBottom: portOverhang }}
          />
          <StartButton onClick={start} height={m.start.h} padX={m.start.px} padY={m.start.py} style={{ marginBottom: portOverhang }} />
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

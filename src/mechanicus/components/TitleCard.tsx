// Start scene companion (WOZZLE "TitleOverlay" pattern): the original Mechanicus logo, the port
// credit, the sound bar (MUSIC | SOUND | FX) and INTRO / SCORES / START. The original title menu
// itself stays fully visible — the card is docked in the free space next to (or under) the C64
// screen, or shrinks to a slim strip over the border when there is no free space.
//
// In MODERN HD the strip leaves the pixel look behind: modern type, icon switches, a bronze
// hairline over the painting's own dark bottom band — the overlay blends into the artwork
// instead of repeating the classic screen.

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import logoUrl from '../assets/mechanicus-logo.png';
import { sidAudio } from '../audio/sidAudio';
import { mechanicusBridge, type MechanicusSnapshot } from '../phaser/MechanicusBridge';
import { C64BitmapText } from './C64BitmapText';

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

// ---------------------------------------------------------------- modern bits (MODERN HD)
function Ico({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const IconMusic = () => (
  <Ico>
    <path d="M6 12.4V4.1l7-1.7v8.2" />
    <circle cx="4.4" cy="12.4" r="1.7" />
    <circle cx="11.4" cy="10.6" r="1.7" />
  </Ico>
);
const IconSound = () => (
  <Ico>
    <path d="M3 6.2h2.4L8.8 3.3v9.4L5.4 9.8H3z" fill="currentColor" stroke="none" />
    <path d="M10.8 6.1a3.3 3.3 0 0 1 0 3.8" />
    <path d="M12.6 4.4a6 6 0 0 1 0 7.2" />
  </Ico>
);
const IconFx = () => (
  <Ico>
    <path d="M9.2 1.6 3.8 9h3.7l-.6 5.4L12.4 7H8.4z" fill="currentColor" stroke="none" />
  </Ico>
);
const IconPlay = () => (
  <Ico>
    <path d="M4.8 2.9v10.2L13 8z" fill="currentColor" stroke="none" />
  </Ico>
);

/** Modern overlay type: system sans, uppercase, tracked — nothing of the C64 bitmap font. */
function HdText({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`font-sans font-semibold uppercase tracking-[0.16em] ${className}`}>{children}</span>
  );
}

function PortedBy({ height = 8, hd }: { height?: number; hd?: boolean }) {
  const cls =
    'flex items-center justify-center rounded hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#75cec8]';
  if (hd) {
    return (
      <a href="https://loleus.itch.io/" target="_blank" rel="noopener noreferrer" title="loleus.itch.io" className={cls}>
        <HdText className="text-[10px] tracking-[0.22em] text-slate-400">Ported by Lukami · 2026</HdText>
      </a>
    );
  }
  return (
    <a href="https://loleus.itch.io/" target="_blank" rel="noopener noreferrer" title="loleus.itch.io" className={cls}>
      <C64BitmapText text="PORTED BY LUKAMI (c)2026" height={height} palette="muted" />
    </a>
  );
}

function Toggle({
  label, on, title, onClick, large, hd, icon,
}: {
  label: string; on: boolean; title: string; onClick: () => void; large?: boolean; hd?: boolean;
  icon: ReactNode;
}) {
  if (hd) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={`${label} ${on ? 'On' : 'Off'}`}
        aria-pressed={on}
        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-md border transition ${
          large ? 'px-3 py-2' : 'px-2.5 py-1.5'
        } ${on ? 'border-[#75cec8]/80 bg-[#163644]/85 text-[#75cec8]' : 'border-white/15 bg-black/45 text-slate-400 hover:border-white/35 hover:text-slate-200'}`}
      >
        {icon}
        <HdText className="text-[11px]">{label}</HdText>
        <HdText className={`text-[9px] tracking-[0.1em] ${on ? 'text-[#75cec8]/90' : 'text-slate-500'}`}>
          {on ? 'On' : 'Off'}
        </HdText>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={`${label} ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
      className={`flex min-w-0 flex-1 items-center justify-center rounded-md border transition ${large ? 'px-3 py-2.5' : 'px-2 py-2'} ${
        on ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
      }`}
    >
      {/* "ON " keeps the width of "OFF": the bar does not jump when switching. */}
      <C64BitmapText text={`${label} ${on ? 'ON ' : 'OFF'}`} height={large ? 13 : 10} palette={on ? 'cyan' : 'muted'} />
    </button>
  );
}

/**
 * The master switch has its own colours (red when off, green when on) and a double border, so it
 * never looks like MUSIC / FX next to it.
 */
function SoundSwitch({ on, onClick, large, ownRow, hd }: { on: boolean; onClick: () => void; large?: boolean; ownRow?: boolean; hd?: boolean }) {
  if (hd) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Master sound (browser audio)"
        aria-label={`Sound ${on ? 'On' : 'Off'}`}
        aria-pressed={on}
        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-md border-2 outline outline-1 outline-offset-2 transition ${
          ownRow ? 'order-first basis-full' : 'flex-[1.35]'
        } ${large ? 'px-3 py-1.5' : 'px-2.5 py-1'} ${
          on
            ? 'border-[#89e581] bg-[#143020]/85 outline-[#89e581]/50 hover:bg-[#193d28]'
            : 'border-[#ff8a8a]/80 bg-[#2a0f14]/85 outline-[#ff8a8a]/40 hover:bg-[#3a1419]'
        }`}
      >
        <IconSound />
        <HdText className={`text-[11px] ${on ? 'text-[#89e581]' : 'text-[#ff8a8a]'}`}>Sound</HdText>
        <HdText className={`text-[9px] tracking-[0.1em] ${on ? 'text-[#89e581]/90' : 'text-[#ff8a8a]/90'}`}>
          {on ? 'On' : 'Off'}
        </HdText>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title="Master sound (browser audio)"
      aria-label={`Sound ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
      className={`flex min-w-0 items-center justify-center rounded-md border-2 outline ${ownRow ? 'order-first basis-full' : 'flex-[1.35]'} outline-1 outline-offset-2 transition ${large ? 'px-3 py-2' : 'px-2 py-1.5'} ${
        on
          ? 'border-[#89e581] bg-[#143020] outline-[#89e581]/50 hover:bg-[#193d28]'
          : 'border-[#ff8a8a]/80 bg-[#2a0f14] outline-[#ff8a8a]/40 hover:bg-[#3a1419]'
      }`}
    >
      <C64BitmapText text={`SOUND ${on ? 'ON ' : 'OFF'}`} height={large ? 13 : 10} palette={on ? 'green' : 'red'} />
    </button>
  );
}

/**
 * | MUSIC - SOUND - FX | as in the WOZZLE menu: one clearly framed container around the three
 * switches, the wider master SOUND in the middle set apart by dividers.
 */
function AudioBar({ music, sound, fx, onMusic, onSound, onFx, large, stacked, hd, className = '' }: {
  music: boolean; sound: boolean; fx: boolean; onMusic: () => void; onSound: () => void; onFx: () => void; large?: boolean;
  /** Narrow card: SOUND on its own full-width row, MUSIC and FX below it. */
  stacked?: boolean; hd?: boolean; className?: string;
}) {
  const divider = stacked ? null : (
    <div className={`my-1 w-px shrink-0 ${hd ? 'bg-white/15' : 'bg-slate-600'}`} aria-hidden="true" />
  );
  return (
    <div
      className={`flex items-stretch rounded-lg ${hd ? 'border border-[#c9a26a]/35 bg-black/40' : 'border-2 border-slate-500/80 bg-[#060a14]'} ${stacked ? 'flex-wrap' : ''} ${large ? 'gap-2.5 p-2' : 'gap-2 p-1.5'} ${className}`}
      role="group"
      aria-label="Audio"
    >
      <Toggle label="MUSIC" on={music} title="Menu F1: music in the menu and highscore screens" onClick={onMusic} large={large} hd={hd} icon={<IconMusic />} />
      {divider}
      <SoundSwitch on={sound} onClick={onSound} large={large} ownRow={stacked} hd={hd} />
      {divider}
      <Toggle label="FX" on={fx} title="Menu F3: sound effects while playing" onClick={onFx} large={large} hd={hd} icon={<IconFx />} />
    </div>
  );
}

function StartButton({ onClick, large, hd, className = '' }: { onClick: () => void; large?: boolean; hd?: boolean; className?: string }) {
  if (hd) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Start game (SPACE)"
        aria-label="Start"
        className={`flex min-w-0 items-center justify-center gap-2 rounded-md border border-[#edf171]/60 bg-[#2e2c9b]/90 text-[#edf171] transition hover:bg-[#3f3dc4] ${large ? 'px-5 py-2' : 'px-4 py-1.5'} ${className}`}
      >
        <IconPlay />
        <HdText className="text-[12px]">Start</HdText>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title="Start game (SPACE)"
      aria-label="Start"
      className={`flex min-w-0 items-center justify-center rounded-md border-2 border-[#edf171]/70 bg-[#2e2c9b] transition hover:bg-[#3f3dc4] ${large ? 'px-6 py-3' : 'px-4 py-2.5'} ${className}`}
    >
      <C64BitmapText text="START" height={large ? 14 : 11} palette="yellow" />
    </button>
  );
}

export function TitleCard({ snapshot, dock, style, large = true }: { snapshot: MechanicusSnapshot; dock: TitleCardDock; style?: CSSProperties; large?: boolean }) {
  const { settings, music, fx } = snapshot;
  const hd = settings.visualStyle === 'hd';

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
    // MODERN HD: the bar drops the pixel logo and font, sits as one modern row on a bronze
    // hairline over the painting's own quiet bottom band.
    return (
      <div className="pointer-events-none fixed inset-x-0 z-[12] flex justify-center px-2 pb-[env(safe-area-inset-bottom)]" style={style}>
        <div
          className={`pointer-events-auto flex max-w-full flex-wrap items-center justify-center rounded-xl shadow-lg ${
            hd
              ? 'gap-x-4 gap-y-1 border border-[#c9a26a]/40 bg-[#070b10]/90 px-4 py-1.5 backdrop-blur-[2px]'
              : `border border-[#706deb]/80 bg-[#0b1021]/90 ${large ? 'gap-x-5 gap-y-1 px-3 py-1' : 'gap-x-3 gap-y-1 px-2 py-1'}`
          }`}
          role="region"
          aria-label="Mechanicus title"
        >
          {hd ? (
            <PortedBy hd />
          ) : (
            /* The logo takes exactly the width of the credit line under it. */
            <div className="grid grid-cols-[max-content] justify-items-stretch gap-0.5">
              <MechanicusLogo style={{ width: 0, minWidth: '100%' }} />
              <PortedBy height={large ? 12 : 8} />
            </div>
          )}
          <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} large={large} hd={hd} />
          <StartButton onClick={start} large={large} hd={hd} />
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed z-[12] flex items-center justify-center p-2" style={style}>
      <div
        className={`pointer-events-auto w-full rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.7)] ${
          hd
            ? `border border-[#c9a26a]/40 bg-[#070b10]/92 ${dock === 'side' ? 'max-w-[300px] p-3' : 'max-w-md p-2.5'}`
            : `border-2 border-[#706deb] bg-[#0b1021]/95 ${dock === 'side' ? 'max-w-[300px] p-3' : 'max-w-md p-2.5'}`
        }`}
        role="region"
        aria-label="Mechanicus title"
      >
        <div className="flex flex-col items-center gap-1.5">
          {!hd && <MechanicusLogo className="w-full" />}
          <PortedBy hd={hd} />
        </div>

        <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} stacked={dock === 'below'} hd={hd} className="mt-3" />

        <StartButton onClick={start} hd={hd} className="mt-2 w-full" />

        {dock === 'side' && (
          <div className="mt-2 flex justify-center">
            {hd ? (
              <HdText className="text-[10px] text-[#75cec8]">
                Players {snapshot.players} · Table {snapshot.table}
              </HdText>
            ) : (
              <C64BitmapText text={`PLAYERS ${snapshot.players}  TABLE ${snapshot.table}`} height={8} palette="cyan" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

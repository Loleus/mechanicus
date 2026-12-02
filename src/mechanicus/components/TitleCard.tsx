// Start scene companion (WOZZLE "TitleOverlay" pattern): the original Mechanicus logo, the port
// credit, the sound bar (MUSIC | SOUND | FX) and INTRO / SCORES / START. The original title menu
// itself stays fully visible — the card is docked in the free space next to (or under) the C64
// screen, or shrinks to a slim strip over the border when there is no free space.

import { useEffect, useRef, type CSSProperties } from 'react';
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

function Toggle({ label, on, title, onClick, large }: { label: string; on: boolean; title: string; onClick: () => void; large?: boolean }) {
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
function SoundSwitch({ on, onClick, large, ownRow }: { on: boolean; onClick: () => void; large?: boolean; ownRow?: boolean }) {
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
function AudioBar({ music, sound, fx, onMusic, onSound, onFx, large, stacked, className = '' }: {
  music: boolean; sound: boolean; fx: boolean; onMusic: () => void; onSound: () => void; onFx: () => void; large?: boolean;
  /** Narrow card: SOUND on its own full-width row, MUSIC and FX below it. */
  stacked?: boolean; className?: string;
}) {
  const divider = stacked ? null : <div className="my-1 w-px shrink-0 bg-slate-600" aria-hidden="true" />;
  return (
    <div
      className={`flex items-stretch rounded-lg border-2 ${stacked ? 'flex-wrap' : ''} border-slate-500/80 bg-[#060a14] ${large ? 'gap-2.5 p-2' : 'gap-2 p-1.5'} ${className}`}
      role="group"
      aria-label="Audio"
    >
      <Toggle label="MUSIC" on={music} title="Menu F1: music in the menu and highscore screens" onClick={onMusic} large={large} />
      {divider}
      <SoundSwitch on={sound} onClick={onSound} large={large} ownRow={stacked} />
      {divider}
      <Toggle label="FX" on={fx} title="Menu F3: sound effects while playing" onClick={onFx} large={large} />
    </div>
  );
}

function StartButton({ onClick, large, className = '' }: { onClick: () => void; large?: boolean; className?: string }) {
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
    return (
      <div className="pointer-events-none fixed inset-x-0 z-[12] flex justify-center px-2 pb-[env(safe-area-inset-bottom)]" style={style}>
        <div
          className={`pointer-events-auto flex max-w-full flex-wrap items-center justify-center rounded-xl border border-[#706deb]/80 bg-[#0b1021]/90 shadow-lg ${large ? 'gap-x-5 gap-y-1 px-3 py-1' : 'gap-x-3 gap-y-1 px-2 py-1'}`}
          role="region"
          aria-label="Mechanicus title"
        >
          {/* The logo takes exactly the width of the credit line under it. */}
          <div className="grid grid-cols-[max-content] justify-items-stretch gap-0.5">
            <MechanicusLogo style={{ width: 0, minWidth: '100%' }} />
            <PortedBy height={large ? 12 : 8} />
          </div>
          <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} large={large} />
          <StartButton onClick={start} large={large} />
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

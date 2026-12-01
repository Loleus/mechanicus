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

function Toggle({ label, on, title, onClick, tone, large, main }: { label: string; on: boolean; title: string; onClick: () => void; tone: 'cyan' | 'green'; large?: boolean; main?: boolean }) {
  const onCls = tone === 'green' ? 'border-[#89e581] bg-[#143020] hover:bg-[#193d28]' : 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]';
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={`${label} ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
      className={`flex min-w-0 items-center justify-center rounded-md border transition ${main ? 'flex-[1.35]' : 'flex-1'} ${large ? 'px-2.5 py-2' : 'px-1 py-1.5'} ${on ? onCls : 'border-slate-700 bg-slate-900 hover:bg-slate-800'}`}
    >
      {/* "ON " keeps the width of "OFF": the bar does not jump when switching. */}
      <C64BitmapText text={`${label} ${on ? 'ON ' : 'OFF'}`} height={large ? 12 : 8} palette={on ? tone : 'muted'} />
    </button>
  );
}

/**
 * | MUSIC - SOUND - FX | as in WOZZLE: the three switches sit in their own inner container, and the
 * master SOUND switch in the middle is wider and set apart by dividers.
 */
function AudioBar({ music, sound, fx, onMusic, onSound, onFx, large, className = '' }: {
  music: boolean; sound: boolean; fx: boolean; onMusic: () => void; onSound: () => void; onFx: () => void; large?: boolean; className?: string;
}) {
  return (
    <div className={`flex items-stretch gap-1.5 rounded-lg border border-slate-800 bg-[#060a14] ${className}`} role="group" aria-label="Audio">
      <Toggle label="MUSIC" on={music} tone="cyan" title="Menu F1: music in the menu and highscore screens" onClick={onMusic} large={large} />
      <div className="my-1 w-px shrink-0 bg-slate-700/80" aria-hidden="true" />
      <Toggle label="SOUND" on={sound} tone="green" title="Master sound (browser audio)" onClick={onSound} large={large} main />
      <div className="my-1 w-px shrink-0 bg-slate-700/80" aria-hidden="true" />
      <Toggle label="FX" on={fx} tone="cyan" title="Menu F3: sound effects while playing" onClick={onFx} large={large} />
    </div>
  );
}

function ActionButton({ label, keyName, onClick, primary, large }: { label: string; keyName: string; onClick: () => void; primary?: boolean; large?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${label} (${keyName})`}
      aria-label={label}
      className={`flex min-w-0 flex-1 items-center justify-center rounded-md border transition ${large ? 'px-3 py-2' : 'px-1 py-2'} ${
        primary ? 'border-[#edf171]/70 bg-[#2e2c9b] hover:bg-[#3f3dc4]' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
      }`}
    >
      <C64BitmapText text={label} height={large ? 12 : primary ? 10 : 9} palette={primary ? 'yellow' : 'white'} />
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
  const intro = () => mechanicusBridge.send({ type: 'show_intro' });
  const scores = () => mechanicusBridge.send({ type: 'tap_key', key: 'H', frames: 3 });
  const start = () => mechanicusBridge.send({ type: 'tap_key', key: 'SPACE', frames: 3 });

  if (dock === 'strip') {
    // No free space around the screen: one bar over the (empty) lower border of the title menu.
    return (
      <div className="pointer-events-none fixed inset-x-0 z-[12] flex justify-center px-2 pb-[env(safe-area-inset-bottom)]" style={style}>
        <div
          className={`pointer-events-auto flex max-w-full flex-wrap items-center justify-center rounded-xl border border-[#706deb]/80 bg-[#0b1021]/90 shadow-lg ${large ? 'gap-x-3 gap-y-1 px-3 py-0.5' : 'gap-x-2 gap-y-1 px-2 py-1'}`}
          role="region"
          aria-label="Mechanicus title"
        >
          {/* The logo takes exactly the width of the credit line under it. */}
          <div className="grid grid-cols-[max-content] justify-items-stretch gap-0.5">
            <MechanicusLogo style={{ width: 0, minWidth: '100%' }} />
            <PortedBy height={large ? 12 : 8} />
          </div>
          <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} large={large} />
          <div className="flex items-stretch gap-1.5">
            <ActionButton label="INTRO" keyName="I" onClick={intro} large={large} />
            <ActionButton label="SCORES" keyName="H" onClick={scores} large={large} />
            <ActionButton label="START" keyName="SPACE" onClick={start} primary large={large} />
          </div>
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

        <AudioBar music={music} sound={settings.soundEnabled} fx={fx} onMusic={toggleMusic} onSound={toggleSound} onFx={toggleFx} className="mt-3" />

        <div className="mt-2 flex gap-1.5">
          <ActionButton label="INTRO" keyName="I" onClick={intro} />
          <ActionButton label="SCORES" keyName="H" onClick={scores} />
          <ActionButton label="START" keyName="SPACE" onClick={start} primary />
        </div>

        {dock === 'side' && (
          <div className="mt-2 flex justify-center">
            <C64BitmapText text={`PLAYERS ${snapshot.players}  TABLE ${snapshot.table}`} height={8} palette="cyan" />
          </div>
        )}
      </div>
    </div>
  );
}

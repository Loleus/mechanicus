import { C64BitmapText, type C64FontPalette } from './C64BitmapText';

/** Same text size as the RULES page in WOZZLE. */
const TEXT_H = 10;

const ROWS: ReadonlyArray<readonly [string, string]> = [
  ['LEFT SHIFT / Z / LEFT', 'LEFT FLIPPER'],
  ['RIGHT SHIFT / / / RIGHT', 'RIGHT FLIPPER'],
  ['F1 F3 F5 F7 / UP', 'LAUNCH BALL'],
  ['SPACE / DOWN', 'NUDGE THE TABLE'],
  ['ESC', 'RESTORE: BACK TO MENU'],
];

const MENU: ReadonlyArray<readonly [string, string]> = [
  ['SPACE', 'START GAME'],
  ['F1', 'MUSIC ON/OFF'],
  ['F3', 'FX (TABLE SOUND) ON/OFF'],
  ['F5', 'NUMBER OF PLAYERS'],
  ['F7', 'SELECT TABLE 1-3'],
  ['H', 'BEST TEN SCORES'],
  ['I', 'ORIGINAL INTRO'],
  ['SPACE / ESC', 'CLOSE INTRO / SCORES'],
  ['F9 / F10', 'PAUSE / OPTIONS'],
];

function Table({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="space-y-2">
      {rows.map(([k, v]) => (
        // On narrow phones the description moves under the key instead of overflowing.
        <div key={k} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" aria-label={`${k}: ${v}`}>
          <C64BitmapText text={k} height={TEXT_H} palette="cyan" />
          <span className="ml-auto"><C64BitmapText text={v} height={TEXT_H} palette="white" /></span>
        </div>
      ))}
    </div>
  );
}

/** A word-wrapped paragraph in the C64 font, as the WOZZLE rules. */
function Paragraph({ segments }: { segments: ReadonlyArray<readonly [string, C64FontPalette]> }) {
  return (
    <p aria-label={segments.map(([t]) => t).join(' ')} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {segments.flatMap(([text, palette], i) => text.split(' ').map((word, j) => (
        <span key={`${i}-${j}`} aria-hidden="true"><C64BitmapText text={word} height={TEXT_H} palette={palette} /></span>
      )))}
    </p>
  );
}

export function HelpOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
      <div
        className="options-scrollbar max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border-2 border-[#706deb] bg-[#0b1021] p-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Controls"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <C64BitmapText text="CONTROLS" height={16} palette="yellow" />
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700"
            aria-label="Close Controls"
          >
            <C64BitmapText text="CLOSE" height={10} palette="white" />
          </button>
        </div>
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <div className="mb-2 flex justify-center"><C64BitmapText text="ON THE TABLE" height={12} palette="yellow" /></div>
            <Table rows={ROWS} />
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <div className="mb-2 flex justify-center"><C64BitmapText text="MENU" height={12} palette="yellow" /></div>
            <Table rows={MENU} />
          </div>
          <div className="space-y-2 rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <Paragraph segments={[
              ['MECHANICUS (1991):', 'cyan'],
              ['CODE', 'muted'], ['ANDREW MILLER,', 'white'],
              ['GRAPHICS', 'muted'], ['TOHI,', 'white'],
              ['MUSIC', 'muted'], ['MARKUS MULLER / SIDBUSTERS,', 'white'],
              ['HITECH STUDIO FOR', 'muted'], ['CP VERLAG.', 'white'],
            ]} />
            <Paragraph segments={[
              ['WEB PORT:', 'cyan'],
              ['THE ORIGINAL TABLE LOGIC, TRANSLATED ROUTINE BY ROUTINE INTO TYPESCRIPT, RUNS AT', 'muted'],
              ['50 FRAMES PER SECOND;', 'white'],
              ['KEYS REACH THE GAME IN THE NEXT FRAME.', 'muted'],
            ]} />
          </div>
        </div>
      </div>
    </div>
  );
}

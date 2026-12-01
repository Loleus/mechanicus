import { C64BitmapText } from './C64BitmapText';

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
    <div className="space-y-1.5">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-3">
          <C64BitmapText text={k} height={8} palette="cyan" />
          <C64BitmapText text={v} height={8} palette="white" />
        </div>
      ))}
    </div>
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
          <C64BitmapText text="CONTROLS" height={18} palette="yellow" />
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700"
            aria-label="Close Controls"
          >
            <C64BitmapText text="CLOSE" height={9} palette="white" />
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
          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5 text-[11px] leading-snug text-slate-300">
            Mechanicus (1991) — Andrew Miller (code), Tohi (graphics), Markus Müller / Sidbusters (music),
            Hitech Studio for CP Verlag. Native web port: the original table logic, translated routine by
            routine into TypeScript, runs at 50 frames per second; keys reach the game in the next frame.
          </div>
        </div>
      </div>
    </div>
  );
}

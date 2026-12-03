// On-screen buttons for touch devices. Each button presses the ORIGINAL C64 key(s) in the
// keyboard matrix read by the game for as long as it is held — the game itself is untouched.

import { forwardRef, useCallback, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { C64Key } from '../input/c64Keys';
import { mechanicusBridge, type MechanicusSnapshot } from '../phaser/MechanicusBridge';
import { C64BitmapText } from './C64BitmapText';

function HoldButton({
  keys,
  label,
  sub,
  className = '',
  children,
}: {
  keys: readonly C64Key[];
  label: string;
  sub?: string;
  className?: string;
  children?: ReactNode;
}) {
  const down = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    for (const key of keys) mechanicusBridge.send({ type: 'key_down', key });
  }, [keys]);
  const up = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    for (const key of keys) mechanicusBridge.send({ type: 'key_up', key });
  }, [keys]);
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto flex select-none touch-none flex-col items-center justify-center gap-1 rounded-xl border border-slate-600 bg-slate-900/85 active:scale-95 active:border-[#75cec8] active:bg-[#163644] ${className}`}
    >
      {children ?? <C64BitmapText text={label} height={10} palette="white" />}
      {sub && <C64BitmapText text={sub} height={7} palette="muted" />}
    </button>
  );
}

const LEFT_FLIPPER: readonly C64Key[] = ['LSHIFT'];
const RIGHT_FLIPPER: readonly C64Key[] = ['RSHIFT'];
/** Stable single-key arrays (keeps HoldButton callbacks memoised). */
const KEYS_CACHE = new Map<C64Key, readonly C64Key[]>();
const one = (k: C64Key): readonly C64Key[] => {
  let v = KEYS_CACHE.get(k);
  if (!v) { v = [k]; KEYS_CACHE.set(k, v); }
  return v;
};

function PlayingControls() {
  return (
    <div className="flex w-full items-end justify-between gap-2">
      <HoldButton keys={LEFT_FLIPPER} label="LEFT" sub="L-SHIFT" className="h-24 flex-1 max-w-[9rem]" />
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex gap-1.5">
          <HoldButton keys={one('F7')} label="F7" className="h-11 w-11" />
          <HoldButton keys={one('F5')} label="F5" className="h-11 w-11" />
          <HoldButton keys={one('F3')} label="F3" className="h-11 w-11" />
        </div>
        <div className="flex gap-1.5">
          <HoldButton keys={one('F1')} label="LAUNCH" sub="F1" className="h-12 w-[6.3rem]" />
          <HoldButton keys={one('SPACE')} label="NUDGE" sub="SPACE" className="h-12 w-[4.2rem]" />
        </div>
      </div>
      <HoldButton keys={RIGHT_FLIPPER} label="RIGHT" sub="R-SHIFT" className="h-24 flex-1 max-w-[9rem]" />
    </div>
  );
}

/**
 * Touch menu options the title strip does NOT cover: PLAYERS / TABLE / HIGHSCORES. MUSIC / FX /
 * START are duplicated by the strip's buttons, so the old full shortcut grid is gone — these
 * three live inside the mobile title layout (portrait band / landscape side column) instead.
 */
export function MenuOptionsRow({ snapshot }: { snapshot: MechanicusSnapshot }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
      <HoldButton keys={one('F5')} label="F5" sub={`PLAYERS ${snapshot.players}`} className="h-11" />
      <HoldButton keys={one('F7')} label="F7" sub={`TABLE ${snapshot.table}`} className="h-11" />
      <HoldButton keys={one('H')} label="H" sub="HIGHSCORES" className="h-11" />
    </div>
  );
}

const KEY_ROWS: ReadonlyArray<ReadonlyArray<C64Key>> = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'DEL'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'PERIOD', 'SPACE', 'RETURN'],
];
const KEY_LABEL: Partial<Record<C64Key, string>> = { PERIOD: '.', SPACE: 'SPC', RETURN: 'RET', DEL: 'DEL' };

/** On-screen keyboard for typing a highscore name. */
function KeyboardControls() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-1">
      {KEY_ROWS.map((row, i) => (
        <div key={i} className="grid grid-cols-10 gap-1">
          {row.map((k) => (
            <HoldButton key={k} keys={one(k)} label={KEY_LABEL[k] ?? k} className="h-9 rounded-md" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Space hold button for closing the highscore screen (intro uses the header CLOSE instead). */
export function ContinueButton({ className = 'h-12 w-48' }: { className?: string }) {
  return <HoldButton keys={one('SPACE')} label="CONTINUE" sub="SPACE / RETURN" className={className} />;
}

/**
 * Landscape touch play: every button lives on a black side strip beside the picture (never over
 * it) — F-keys + LAUNCH/NUDGE stacked above the flipper on each side, compact enough to fit the
 * gutter. The picture keeps the full-height layout because this variant reserves no bottom space.
 */
function SideStrips({ gutter }: { gutter?: number }) {
  const w = Math.max(56, Math.min(Math.round(gutter || 96), 148));
  return (
    <>
      <div
        className="pointer-events-none fixed inset-y-0 left-0 z-20 flex flex-col items-center justify-center gap-1.5 px-1.5"
        style={{ width: w }}
      >
        <HoldButton keys={one('F7')} label="F7" className="h-9 w-full" />
        <HoldButton keys={one('F5')} label="F5" className="h-9 w-full" />
        <HoldButton keys={one('F3')} label="F3" className="h-9 w-full" />
        <HoldButton keys={LEFT_FLIPPER} label="LEFT" sub="L-SHIFT" className="mt-2 h-24 w-full" />
      </div>
      <div
        className="pointer-events-none fixed inset-y-0 right-0 z-20 flex flex-col items-center justify-center gap-1.5 px-1.5"
        style={{ width: w }}
      >
        <HoldButton keys={one('F1')} label="LAUNCH" sub="F1" className="h-11 w-full" />
        <HoldButton keys={one('SPACE')} label="NUDGE" sub="SPACE" className="h-11 w-full" />
        <HoldButton keys={RIGHT_FLIPPER} label="RIGHT" sub="R-SHIFT" className="mt-2 h-24 w-full" />
      </div>
    </>
  );
}

export const TouchControls = forwardRef<
  HTMLDivElement,
  { snapshot: MechanicusSnapshot; mobile?: boolean; sides?: boolean; gutter?: number }
>(function TouchControls({ snapshot, mobile, sides, gutter }, ref) {
  const { mode } = snapshot;
  // Landscape playing: the side-strip variant (ref on the left column keeps the measuring
  // observer anchored; App ignores its height while sideStrips is active).
  if (mode === 'playing' && sides) {
    return (
      <div ref={ref} className="contents">
        <SideStrips gutter={gutter} />
      </div>
    );
  }
  let content: ReactNode = null;
  if (mode === 'playing') content = <PlayingControls />;
  else if (mode === 'highscores' && snapshot.nameEntry) content = <KeyboardControls />;
  // Intro has no touch button at all (the header CLOSE exits), so the picture keeps the full
  // screen; on mobile the highscore CONTINUE floats on the black side bar (rendered by App).
  else if (mode === 'highscores' && !mobile) content = <ContinueButton />;
  if (!content) return null;
  return (
    <div
      ref={ref}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))]"
    >
      {content}
    </div>
  );
});

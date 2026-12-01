import { wozzleBridge } from '../phaser/WozzleBridge';

export function MobileDpad() {
  const btn =
    'flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 bg-slate-900/90 font-mono text-base font-bold text-slate-100 active:bg-[#2e2c9b] active:scale-95 select-none touch-manipulation';

  return (
    <div className="fixed bottom-0 inset-x-0 z-20 flex items-center justify-between px-5 py-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] pointer-events-none">
      {/* 4-Way D-Pad */}
      <div className="grid grid-cols-3 gap-1 pointer-events-auto">
        <div />
        <button
          type="button"
          className={btn}
          onPointerDown={(e) => {
            e.preventDefault();
            wozzleBridge.send({ type: 'move_cursor', dx: 0, dy: -1 });
          }}
          aria-label="Up"
        >
          ▲
        </button>
        <div />
        <button
          type="button"
          className={btn}
          onPointerDown={(e) => {
            e.preventDefault();
            wozzleBridge.send({ type: 'move_cursor', dx: -1, dy: 0 });
          }}
          aria-label="Left"
        >
          ◀
        </button>
        <div className="h-11 w-11 rounded-lg bg-slate-950/60 border border-slate-800/60" />
        <button
          type="button"
          className={btn}
          onPointerDown={(e) => {
            e.preventDefault();
            wozzleBridge.send({ type: 'move_cursor', dx: 1, dy: 0 });
          }}
          aria-label="Right"
        >
          ▶
        </button>
        <div />
        <button
          type="button"
          className={btn}
          onPointerDown={(e) => {
            e.preventDefault();
            wozzleBridge.send({ type: 'move_cursor', dx: 0, dy: 1 });
          }}
          aria-label="Down"
        >
          ▼
        </button>
        <div />
      </div>

      {/* FIRE Button */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          wozzleBridge.send({ type: 'fire' });
        }}
        className="pointer-events-auto flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#edf171] bg-gradient-to-b from-[#c46c71] to-[#813338] font-pixel text-xs text-white shadow-[0_0_24px_rgba(196,108,113,0.45)] active:scale-95 select-none touch-manipulation"
      >
        FIRE
      </button>
    </div>
  );
}

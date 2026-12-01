import { useCallback, useEffect, useState } from 'react';
import { sidAudio } from './wozzle/audio/sidAudio';
import { createWozzleGame } from './wozzle/phaser/createWozzleGame';
import { wozzleBridge, type WozzleSnapshot } from './wozzle/phaser/WozzleBridge';
import { TitleOverlay } from './wozzle/components/TitleOverlay';
import { EditorToolbar } from './wozzle/components/EditorToolbar';
import { MobileDpad } from './wozzle/components/MobileDpad';
import { SettingsModal } from './wozzle/components/SettingsModal';
import { WozzleIntroOverlay } from './wozzle/components/WozzleIntroOverlay';
import { C64BitmapText, WozzleIntroLogo } from './wozzle/components/C64BitmapText';

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

const CANVAS_HOST_ID = 'wozzle-phaser-host';

export function App() {
  const [snapshot, setSnapshot] = useState<WozzleSnapshot | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const canFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement.requestFullscreen ||
        (document.documentElement as FullscreenElement).webkitRequestFullscreen,
    );

  // Mount Phaser game once
  useEffect(() => {
    const unsub = wozzleBridge.onState(setSnapshot);
    const game = createWozzleGame(CANVAS_HOST_ID);

    return () => {
      unsub();
      game.destroy(true);
    };
  }, []);

  // Portal SDKs use a small DOM signal; no external SDK is needed in normal builds.
  useEffect(() => {
    if (!snapshot) return;
    const scene = settingsOpen || introOpen || userPaused ? 'PausedScene'
      : snapshot.mode === 'title' ? 'TitleScene'
      : snapshot.mode === 'playing' || snapshot.mode === 'draining' ? 'GameScene'
      : snapshot.mode === 'editor' ? 'EditorScene' : 'PausedScene';
    document.documentElement.dataset.scene = scene;
    window.dispatchEvent(new CustomEvent('wozzle:scene', { detail: scene }));
  }, [snapshot?.mode, settingsOpen, introOpen, userPaused]);

  // Auto-clear user pause whenever leaving active gameplay (e.g. Title, Banner, Game Over, Editor)
  useEffect(() => {
    if (snapshot && snapshot.mode !== 'shuffling' && snapshot.mode !== 'playing' && snapshot.mode !== 'draining') {
      setUserPaused(false);
    }
  }, [snapshot?.mode]);

  // Pause Phaser board & countdown timer while user paused OR Options modal is open
  // (SID music & SFX clicks keep running normally!)
  useEffect(() => {
    wozzleBridge.send({ type: 'set_paused', paused: userPaused || settingsOpen });
  }, [userPaused, settingsOpen]);

  // Keyboard shortcuts during active gameplay: 'P' to pause, 'R' to retry current level
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (settingsOpen || introOpen) return;
      if (!snapshot || (snapshot.mode !== 'shuffling' && snapshot.mode !== 'playing' && snapshot.mode !== 'draining')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyP') {
        e.preventDefault();
        sidAudio.sfxUiClick();
        setUserPaused((p) => !p);
      } else if (e.code === 'KeyR' && !snapshot.isTestPlay &&
        (snapshot.mode === 'playing' || snapshot.mode === 'shuffling')) {
        e.preventDefault();
        sidAudio.sfxUiClick();
        setUserPaused(false);
        wozzleBridge.send({ type: 'restart_level' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, introOpen, snapshot]);

  // Track Fullscreen state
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
      } else {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted browsers
    }
  }, []);

  const isPlaying =
    snapshot !== null &&
    (snapshot.mode === 'shuffling' || snapshot.mode === 'playing' ||
      snapshot.mode === 'draining' ||
      snapshot.mode === 'banner');

  const canPause =
    snapshot !== null &&
    (snapshot.mode === 'shuffling' || snapshot.mode === 'playing' || snapshot.mode === 'draining');

  const showDpad =
    snapshot !== null &&
    snapshot.mode === 'playing' &&
    !userPaused &&
    !settingsOpen &&
    snapshot.settings.showDpad === 'on';

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-[#05070d] text-white select-none">
      {/* Phaser Fullscreen Responsive Canvas */}
      <div
        id={CANVAS_HOST_ID}
        className="h-full w-full touch-none"
        aria-label="Wozzle Game Board"
      />

      {/* Floating Transparent Top Controls (buttons keep their own solid backgrounds) */}
      {snapshot && (
        <header className="pointer-events-none fixed top-0 inset-x-0 z-[35] flex h-11 items-center justify-between bg-transparent px-2 pt-[env(safe-area-inset-top)]">
          <div className="pointer-events-auto flex items-center gap-1.5 min-w-0">
            {snapshot.mode !== 'title' && (
              <button
                type="button"
                onClick={() => {
                  sidAudio.sfxUiClick();
                  setUserPaused(false);
                  wozzleBridge.send({ type: 'return_title' });
                }}
                className="flex items-center rounded border border-slate-700 bg-slate-900/95 px-1.5 py-1 shadow-md hover:border-[#706deb]"
                title="Return to Title Screen (ESC)"
                aria-label="Return to Title Screen"
              >
                <WozzleIntroLogo className="h-[16px] w-auto" />
              </button>
            )}

            {(snapshot.mode === 'playing' || snapshot.mode === 'shuffling' || snapshot.mode === 'draining') && (
              <button
                type="button"
                disabled={!snapshot.canUndo || userPaused || settingsOpen}
                onClick={() => wozzleBridge.send({ type: 'undo_move' })}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900/95 text-slate-200 shadow-md hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-35"
                title="Undo last move"
                aria-label="Undo last move"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 4 3 10l6 6" />
                  <path d="M3 10h11a6 6 0 0 1 0 12" />
                </svg>
              </button>
            )}

            {snapshot.mode === 'editor' && (
              <span className="truncate rounded border border-[#706deb]/60 bg-[#2e2c9b]/95 px-2 py-0.5 font-mono text-[10px] font-bold text-[#75cec8] shadow-md">
                WOZZEDIT • LVL {String(snapshot.levelNumber).padStart(3, '0')}
              </span>
            )}

            {snapshot.isTestPlay && snapshot.mode !== 'editor' && (
              <button
                type="button"
                onClick={() => {
                  sidAudio.sfxUiClick();
                  setUserPaused(false);
                  wozzleBridge.send({ type: 'editor_stop_test_play' });
                }}
                className="rounded bg-amber-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white shadow-md hover:bg-amber-500"
              >
                ← EDITOR
              </button>
            )}

            {snapshot.isBonus && snapshot.mode === 'playing' && (
              <span className="truncate rounded bg-rose-700/95 px-2 py-0.5 font-mono text-[10px] font-bold text-[#edf171] shadow-md">
                BONUS • 2×2 (+1)
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1">
            {isPlaying && (
              <button
                type="button"
                disabled={!canPause}
                onClick={() => {
                  if (!canPause) return;
                  sidAudio.sfxUiClick();
                  setUserPaused((p) => !p);
                }}
                className={`inline-flex h-7 w-7 items-center justify-center rounded border shadow-md transition ${
                  !canPause
                    ? 'cursor-not-allowed border-slate-900 bg-slate-950/90 text-slate-700'
                    : userPaused
                      ? 'border-[#edf171] bg-[#2e2c9b] text-[#edf171] hover:bg-[#3a38b5]'
                      : 'border-slate-700 bg-slate-900/95 text-slate-200 hover:bg-slate-800'
                }`}
                title={userPaused ? 'Resume Game (P)' : 'Pause Game (P)'}
                aria-label={userPaused ? 'Resume Game' : 'Pause Game'}
                aria-pressed={userPaused}
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <rect x="3" y="2.5" width="3.5" height="11" rx="0.8" />
                  <rect x="9.5" y="2.5" width="3.5" height="11" rx="0.8" />
                </svg>
              </button>
            )}

            {isPlaying && !snapshot.isTestPlay && (
              <button
                type="button"
                onClick={() => {
                  sidAudio.sfxUiClick();
                  setUserPaused(false);
                  wozzleBridge.send({ type: 'restart_level' });
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-900/95 text-slate-200 shadow-md transition hover:bg-slate-800"
                title="Retry level (R)"
                aria-label="Retry level (R)"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
              </button>
            )}

            {canFullscreen && (
              <button
                type="button"
                onClick={() => {
                  sidAudio.sfxUiClick();
                  void toggleFullscreen();
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-900/95 font-mono text-[11px] text-slate-200 shadow-md hover:bg-slate-800"
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              >
                {isFullscreen ? '⤢' : '⛶'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                sidAudio.sfxUiClick();
                setSettingsOpen(true);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-900/95 text-slate-200 shadow-md transition hover:bg-slate-800"
              title="Options & Trainer"
              aria-label="Options & Trainer"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .69.4 1.31 1.02 1.59.16.07.33.11.5.11H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
            </button>
          </div>
        </header>
      )}

      {/* Pause Overlay — blocks gameplay board while keeping floating top controls & music active */}
      {userPaused && !settingsOpen && canPause && (
        <div
          className="fixed inset-0 z-[15] flex items-center justify-center  p-4 "
          role="dialog"
          aria-label="Game Paused"
        >
          <div className="w-full max-w-xs rounded-xl border-2 border-[#706deb] bg-[#0b1021] px-6 py-5 text-center">
            <div className="flex justify-center">
              <C64BitmapText text="PAUSED" height={20} palette="yellow" />
            </div>
            <div className="mt-2.5 flex justify-center">
              <C64BitmapText text="TIMER FROZEN" height={9} palette="cyan" />
            </div>
            <button
              type="button"
              onClick={() => {
                sidAudio.sfxUiClick();
                setUserPaused(false);
              }}
              className="mt-4 flex w-full items-center justify-center rounded-lg border border-[#edf171]/70 bg-[#2e2c9b] py-2.5 hover:bg-[#3f3dc4] transition"
              aria-label="Resume Game"
            >
              <C64BitmapText text="RESUME" height={12} palette="yellow" />
            </button>
            <div className="mt-3 font-mono text-[10px] uppercase tracking-widest text-slate-400">
              PRESS P OR TAP PAUSE TO RESUME
            </div>
          </div>
        </div>
      )}

      {/* Banner / Intermission Overlay (Level Clear, Timeout, Bonus Intro, Access Code Reveal) */}
      {snapshot?.mode === 'banner' && snapshot.banner && (
        <div
          onClick={() => wozzleBridge.send({ type: 'continue_banner' })}
          className="fixed inset-0 z-25 flex cursor-pointer items-center justify-center  p-4"
        >
          <div className="w-full max-w-sm rounded-xl border-2 border-[#edf171] bg-[#0b1021] px-6 py-5 text-center">
            <div className="flex justify-center">
              <C64BitmapText
                text={snapshot.banner.title}
                height={18}
                palette={snapshot.banner.kind === 'timeout' ? 'red' : 'yellow'}
              />
            </div>
            {snapshot.banner.subtitle && (
              <div className="mt-2.5 flex justify-center">
                <C64BitmapText
                  text={snapshot.banner.subtitle}
                  height={11}
                  palette="cyan"
                />
              </div>
            )}
            {snapshot.banner.accessCode && (
              <div className="mt-3 flex justify-center rounded-lg border border-[#706deb] bg-[#050811] py-2.5">
                <C64BitmapText
                  text={snapshot.banner.accessCode}
                  height={18}
                  palette="white"
                />
              </div>
            )}
            <div className="mt-4 font-mono text-[10px] uppercase tracking-widest text-slate-400">
              TAP OR PRESS SPACE TO CONTINUE
            </div>
          </div>
        </div>
      )}

      {/* Game Over / Victory Overlay */}
      {snapshot && (snapshot.mode === 'gameover' || snapshot.mode === 'victory') && (
        <div className="fixed inset-0 z-30 flex items-center justify-center  p-4">
          <div className="w-full max-w-sm rounded-xl border-2 border-[#706deb] bg-[#0b1021] p-6 text-center">
            <div className="flex justify-center">
              <C64BitmapText
                text={
                  snapshot.banner?.title ??
                  (snapshot.mode === 'victory' ? 'CONGRATULATIONS!' : 'GAME OVER')
                }
                height={18}
                palette={snapshot.mode === 'victory' ? 'yellow' : 'red'}
              />
            </div>
            {snapshot.banner?.subtitle && (
              <div className="mt-2 flex justify-center">
                <C64BitmapText text={snapshot.banner.subtitle} height={11} palette="cyan" />
              </div>
            )}

            <div className="my-4 rounded-lg border border-slate-800 bg-[#050811] p-3 space-y-1.5">
              <div className="flex items-center justify-between py-0.5">
                <C64BitmapText text="PLAYER" height={10} palette="muted" />
                <C64BitmapText text={snapshot.playerName} height={11} palette="white" />
              </div>
              <div className="flex items-center justify-between py-0.5">
                <C64BitmapText text="FINAL SCORE" height={10} palette="muted" />
                <C64BitmapText
                  text={String(snapshot.score).padStart(5, '0')}
                  height={11}
                  palette="yellow"
                />
              </div>
              <div className="flex items-center justify-between py-0.5">
                <C64BitmapText text="REACHED LEVEL" height={10} palette="muted" />
                <C64BitmapText text={String(snapshot.levelNumber)} height={11} palette="cyan" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  wozzleBridge.send({
                    type: 'start_game',
                    stageIndex: snapshot.mode === 'victory' ? 0 : snapshot.stageIndex,
                    resumeProgress: true,
                    playerName: snapshot.playerName,
                  })
                }
                className="flex items-center justify-center rounded-lg bg-[#2e2c9b] py-2.5 hover:bg-[#3f3dc4]"
                aria-label="Play Again"
              >
                <C64BitmapText text="PLAY AGAIN" height={11} palette="yellow" />
              </button>
              <button
                type="button"
                onClick={() => wozzleBridge.send({ type: 'return_title' })}
                className="flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 py-2.5 hover:bg-slate-800"
                aria-label="Title Screen"
              >
                <C64BitmapText text="TITLE" height={11} palette="white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Title Screen Overlay (hidden while Options is open to avoid overlapping windows) */}
      {snapshot?.mode === 'title' && (
        <div className={settingsOpen ? 'hidden' : undefined}>
          <TitleOverlay
            playerName={snapshot.playerName}
            highScores={snapshot.highScores}
            settings={snapshot.settings}
            progress={snapshot.progress}
            onOpenIntro={() => {
              sidAudio.sfxUiClick();
              setIntroOpen(true);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      )}

      {/* Full-screen Authentic 1992 C64 Wozzle Intro */}
      {introOpen && snapshot && (
        <WozzleIntroOverlay
          settings={snapshot.settings}
          onClose={() => setIntroOpen(false)}
        />
      )}

      {/* Full WOZZEDIT Level Editor Toolbar */}
      {snapshot?.mode === 'editor' && <EditorToolbar snapshot={snapshot} />}

      {/* Optional On-Screen Mobile C64 D-Pad */}
      {showDpad && <MobileDpad />}

      {/* Options & Trainer Modal */}
      {settingsOpen && snapshot && (
        <SettingsModal
          settings={snapshot.settings}
          progress={snapshot.progress}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

export default App;

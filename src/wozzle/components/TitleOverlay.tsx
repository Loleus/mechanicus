import { useEffect, useRef, useState } from 'react';
import {
  ACCESS_CODES,
  STAGE_PROGRESSION,
  type HighScoreEntry,
} from '../data/originalLevels';
import {
  getMaxUnlockedStageIndex,
  getStartStageLabelForIndex,
  isStageUnlocked,
  lookupAccessCode,
  type WozzleProgress,
  type WozzleSettings,
} from '../logic/wozzleEngine';
import { sidAudio } from '../audio/sidAudio';
import { wozzleBridge } from '../phaser/WozzleBridge';
import { WozzleScoresOverlay } from './WozzleScoresOverlay';
import { C64BitmapText, WozzleIntroLogo } from './C64BitmapText';

interface TitleOverlayProps {
  playerName: string;
  highScores: HighScoreEntry[];
  settings: WozzleSettings;
  progress: WozzleProgress;
  onOpenIntro: () => void;
  onOpenSettings: () => void;
}

type SubTab = 'main' | 'code' | 'scores' | 'help';

function formatStageOptionBase(stageIndex: number): string {
  const st = STAGE_PROGRESSION[stageIndex];
  if (!st) return 'LVL 001/100';
  return st.kind === 'bonus'
    ? `BONUS ${String(st.index + 1).padStart(2, '0')}/19`
    : `LVL ${String(st.index + 1).padStart(3, '0')}/100`;
}

export function TitleOverlay({
  playerName,
  highScores,
  settings,
  progress,
  onOpenIntro,
  onOpenSettings,
}: TitleOverlayProps) {
  const [tab, setTab] = useState<SubTab>('main');
  const [nameInput, setNameInput] = useState(() => {
    const clean = playerName.trim().toUpperCase();
    return clean === 'PLAYER' || clean === 'YOUR NAME' ? '' : clean;
  });
  const [nameFocused, setNameFocused] = useState(false);
  const [levelDropdownOpen, setLevelDropdownOpen] = useState(false);
  const levelDropdownRef = useRef<HTMLDivElement | null>(null);
  const selectedOptionRef = useRef<HTMLButtonElement | null>(null);

  const [codeInput, setCodeInput] = useState('WOZZEDIT');
  const [codeError, setCodeError] = useState('');
  const [codeDropdownOpen, setCodeDropdownOpen] = useState(false);
  const codeDropdownRef = useRef<HTMLDivElement | null>(null);

  const maxUnlockedStage = getMaxUnlockedStageIndex(progress);

  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(() =>
    Math.min(progress.stageIndex, maxUnlockedStage),
  );

  // Sync selected level whenever progress is reset or Unlock All Levels is toggled
  useEffect(() => {
    const clamped = isStageUnlocked(progress.stageIndex, progress)
      ? progress.stageIndex
      : maxUnlockedStage;
    setSelectedStageIndex(clamped);
  }, [progress.stageIndex, progress.maxUnlockedStageIndex, progress.allLevelsUnlocked, maxUnlockedStage]);

  // Always keep the background board preview synchronized with the currently selected START stage
  useEffect(() => {
    wozzleBridge.send({ type: 'preview_stage', stageIndex: selectedStageIndex });
  }, [selectedStageIndex]);

  // Close custom level dropdown on outside click or Escape, and scroll active item into view when opened
  useEffect(() => {
    if (!levelDropdownOpen) return;
    selectedOptionRef.current?.scrollIntoView({ block: 'nearest' });

    const onPointerDown = (ev: MouseEvent) => {
      if (
        levelDropdownRef.current &&
        !levelDropdownRef.current.contains(ev.target as Node)
      ) {
        setLevelDropdownOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setLevelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [levelDropdownOpen]);

  useEffect(() => {
    if (!codeDropdownOpen) return;
    const close = (event: MouseEvent) => {
      if (!codeDropdownRef.current?.contains(event.target as Node)) setCodeDropdownOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCodeDropdownOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [codeDropdownOpen]);

  const startLabel = getStartStageLabelForIndex(selectedStageIndex);

  const handleSelectStage = (nextIdx: number) => {
    if (!isStageUnlocked(nextIdx, progress)) return;
    setSelectedStageIndex(nextIdx);
    setLevelDropdownOpen(false);
    sidAudio.sfxUiClick();
  };

  const handleStart = () => {
    wozzleBridge.send({
      type: 'start_game',
      stageIndex: selectedStageIndex,
      resumeProgress: true,
      playerName: nameInput.trim() || 'YOUR NAME',
    });
  };

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const match = lookupAccessCode(codeInput);
    if (!match) {
      setCodeError('INVALID ACCESS CODE');
      return;
    }
    setCodeError('');
    if (match.isEditor) {
      wozzleBridge.send({ type: 'enter_editor', stageIndex: 0 });
    } else {
      wozzleBridge.send({
        type: 'start_game',
        stageIndex: match.stageIndex,
        playerName: nameInput.trim() || 'YOUR NAME',
      });
    }
  };

  if (tab === 'scores') {
    return <WozzleScoresOverlay settings={settings} highScores={highScores} onClose={() => setTab('main')} />;
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-3">
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto options-scrollbar rounded-xl border-2 border-[#706deb] bg-[#0b1021] p-4 sm:p-6">
        {tab === 'main' && (
          <>
        {/* Authentic C64 Intro WOZZLE Logo ($2800-$2FFF / $3028-$313F) + 8 Animated Intro Sparkle Sprites ($C8-$D7) */}
        <div className="mb-8 flex flex-col items-center text-center">
          {/* Exclude the sparkle canvas's transparent 8px sides / 12px top
              from layout: the 296x56 artwork aligns with the START button. */}
          <div className="relative w-full aspect-[296/56]">
            <WozzleIntroLogo
              sparkles
              className="absolute left-[-2.702703%] top-[-21.428571%] w-[105.405405%] max-w-none h-auto"
            />
          </div>
          <a
            href="https://loleus.itch.io/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#75cec8] hover:brightness-110"
          >
            <C64BitmapText
              text="PORTED BY LUKAMI (c)2026"
              height={12}
              palette="cyan"
            />
          </a>
        </div>

          </>
        )}

        {tab === 'main' && (
          <div className="flex flex-col gap-3">
            {/* Player Name input + Custom Level dropdown side-by-side in authentic C64 bitmap font */}
            <div className="grid grid-cols-2 gap-2">
              <div
                className={`relative flex min-h-[42px] items-center rounded-lg border bg-[#050811] px-2.5 py-2 transition ${
                  nameFocused ? 'border-[#75cec8]' : 'border-slate-700 hover:border-slate-500'
                }`}
              >
                <input
                  type="text"
                  maxLength={10}
                  value={nameInput}
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  onChange={(e) =>
                    setNameInput(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''))
                  }
                  placeholder="YOUR NAME"
                  aria-label="Your Name"
                  className="absolute inset-0 h-full w-full cursor-text opacity-0"
                />
                <div className="pointer-events-none flex w-full min-w-0 items-center overflow-hidden">
                  {nameInput.length > 0 ? (
                    <>
                      <C64BitmapText
                        text={nameInput}
                        height={11}
                        palette="yellow"
                      />
                      {nameInput.endsWith(' ') && <span className="inline-block w-2 shrink-0" />}
                      {nameFocused && (
                        <span className="ml-0.5 inline-block h-3.5 w-1.5 shrink-0 animate-pulse bg-[#fff49c]" />
                      )}
                    </>
                  ) : nameFocused ? (
                    <>
                      <span className="inline-block h-3.5 w-1.5 shrink-0 animate-pulse bg-[#fff49c]" />
                      <C64BitmapText
                        text="YOUR NAME"
                        height={11}
                        palette="muted"
                        className="ml-1 opacity-40"
                      />
                    </>
                  ) : (
                    <C64BitmapText
                      text="YOUR NAME"
                      height={11}
                      palette="yellow"
                      className="opacity-60"
                    />
                  )}
                </div>
              </div>

              <div ref={levelDropdownRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={levelDropdownOpen}
                  aria-label="Select unlocked level"
                  onClick={() => {
                    setLevelDropdownOpen((v) => !v);
                    sidAudio.sfxUiClick();
                  }}
                  className={`flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg border bg-[#050811] px-2.5 py-2 transition ${
                    levelDropdownOpen
                      ? 'border-[#75cec8]'
                      : 'border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 items-center overflow-hidden">
                    <C64BitmapText
                      text={formatStageOptionBase(selectedStageIndex)}
                      height={11}
                      palette="yellow"
                    />
                  </span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-xs font-bold leading-none text-[#fff49c]"
                  >
                    {levelDropdownOpen ? '▲' : '▼'}
                  </span>
                </button>

                {levelDropdownOpen && (
                  <div
                    role="listbox"
                    aria-label="Level list"
                    className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[212px] overflow-y-auto rounded-lg border-2 border-[#706deb] bg-[#070b18] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.88)]"
                  >
                    {STAGE_PROGRESSION.map((_, idx) => {
                      const unlocked = isStageUnlocked(idx, progress);
                      const isSelected = idx === selectedStageIndex;
                      const label = formatStageOptionBase(idx);
                      return (
                        <button
                          key={idx}
                          ref={isSelected ? selectedOptionRef : undefined}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          aria-label={unlocked ? label : `${label} LOCKED`}
                          disabled={!unlocked}
                          onClick={() => handleSelectStage(idx)}
                          className={`flex h-[25px] w-full items-center justify-between gap-1.5 rounded-md px-2 text-left transition ${
                            isSelected
                              ? 'bg-[#2e2c9b] border border-[#75cec8]/60'
                              : unlocked
                                ? 'hover:bg-[#161c36] cursor-pointer'
                                : 'cursor-not-allowed opacity-45'
                          }`}
                        >
                          <span className="flex min-w-0 items-center overflow-hidden">
                            <C64BitmapText
                              text={label}
                              height={10}
                              palette={unlocked ? 'white' : 'muted'}
                            />
                          </span>
                          {!unlocked && (
                            <C64BitmapText
                              text="LOCKED"
                              height={7}
                              palette="muted"
                              className="opacity-70"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Single-row audio bar: | MUSIC - SOUND ON/OFF - FX | (mutually exclusive MUSIC / FX) */}
            <div className="flex items-stretch gap-1.5 rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
              <button
                type="button"
                disabled={!settings.soundEnabled}
                onClick={() => {
                  if (!settings.soundEnabled) return;
                  sidAudio.unlockFromUserGesture();
                  const nextMusic = !settings.musicEnabled;
                  wozzleBridge.send({
                    type: 'update_settings',
                    patch: nextMusic
                      ? { musicEnabled: true, sfxEnabled: false }
                      : { musicEnabled: false },
                  });
                }}
                className={`flex flex-1 min-w-0 items-center justify-center rounded-md border py-2 px-1 transition ${
                  !settings.soundEnabled
                    ? 'border-slate-800 bg-slate-950/70 opacity-45 cursor-not-allowed'
                    : settings.musicEnabled
                      ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                      : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`Music ${settings.soundEnabled && settings.musicEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled && settings.musicEnabled}
              >
                <C64BitmapText
                  text="MUSIC"
                  height={9}
                  palette={settings.soundEnabled && settings.musicEnabled ? 'cyan' : 'muted'}
                />
              </button>

              <div className="my-1 w-px shrink-0 bg-slate-700/80" aria-hidden="true" />

              <button
                type="button"
                onClick={() => {
                  const next = !settings.soundEnabled;
                  if (next) sidAudio.unlockFromUserGesture();
                  wozzleBridge.send({
                    type: 'update_settings',
                    patch: { soundEnabled: next },
                  });
                }}
                className={`flex flex-[1.35] min-w-0 items-center justify-center rounded-md border py-2 px-1 transition ${
                  settings.soundEnabled
                    ? 'border-[#89e581] bg-[#143020] hover:bg-[#193d28]'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`Sound ${settings.soundEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled}
              >
                <C64BitmapText
                  text={`SOUND ${settings.soundEnabled ? 'ON' : 'OFF'}`}
                  height={9}
                  palette={settings.soundEnabled ? 'green' : 'muted'}
                />
              </button>

              <div className="my-1 w-px shrink-0 bg-slate-700/80" aria-hidden="true" />

              <button
                type="button"
                disabled={!settings.soundEnabled}
                onClick={() => {
                  if (!settings.soundEnabled) return;
                  sidAudio.unlockFromUserGesture();
                  const nextSfx = !settings.sfxEnabled;
                  wozzleBridge.send({
                    type: 'update_settings',
                    patch: nextSfx
                      ? { sfxEnabled: true, musicEnabled: false }
                      : { sfxEnabled: false },
                  });
                }}
                className={`flex flex-1 min-w-0 items-center justify-center rounded-md border py-2 px-1 transition ${
                  !settings.soundEnabled
                    ? 'border-slate-800 bg-slate-950/70 opacity-45 cursor-not-allowed'
                    : settings.sfxEnabled
                      ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                      : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`FX ${settings.soundEnabled && settings.sfxEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled && settings.sfxEnabled}
              >
                <C64BitmapText
                  text="FX"
                  height={9}
                  palette={settings.soundEnabled && settings.sfxEnabled ? 'cyan' : 'muted'}
                />
              </button>
            </div>


            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTab('code')}
                className="flex items-center justify-center rounded-lg border border-slate-700 bg-[#050811] px-1.5 py-2.5 hover:bg-[#172c38] active:scale-[0.98] transition"
                aria-label="Access Codes"
              >
                <C64BitmapText text="CODE" height={13} palette="white" />
              </button>
              <button
                type="button"
                onClick={() => setTab('help')}
                className="flex items-center justify-center rounded-lg border border-slate-700 bg-[#050811] px-1.5 py-2.5 hover:bg-[#172c38] active:scale-[0.98] transition"
                aria-label="Rules"
              >
                <C64BitmapText text="RULES" height={13} palette="white" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex items-center justify-center rounded-lg border border-slate-700 bg-[#050811] px-1.5 py-2.5 hover:bg-[#172c38] active:scale-[0.98] transition"
                aria-label="Options & Trainer"
              >
                <C64BitmapText text="OPTIONS" height={13} palette="white" />
              </button>
            </div>


            {(settings.trainer.infiniteLives || settings.trainer.infiniteTime) && (
              <div className="flex items-center justify-center rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-1.5">
                <C64BitmapText
                  text={`TRAINER: ${[
                    settings.trainer.infiniteLives ? 'INF LIVES' : '',
                    settings.trainer.infiniteTime ? 'INF TIME' : '',
                  ]
                    .filter(Boolean)
                    .join(' + ')}`}
                  height={12}
                  palette="yellow"
                />
              </div>
            )}


            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={onOpenIntro}
                className="flex min-w-0 items-center justify-center rounded border border-[#426c72] bg-[#101e2a] px-1 py-2 hover:bg-[#172c38] active:scale-[0.98] transition">
                <C64BitmapText text="INTRO" height={9} palette="yellow" />
              </button>
              <button type="button" onClick={() => setTab('scores')}
                className="flex min-w-0 items-center justify-center rounded border border-[#426c72] bg-[#101e2a] px-1 py-2 hover:bg-[#172c38] active:scale-[0.98] transition">
                <C64BitmapText text="SCORES" height={9} palette="yellow" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleStart}
              className="flex w-full items-center justify-center rounded-lg border border-[#426c72] bg-[#101e2a] py-3 active:scale-[0.98] transition hover:bg-[#172c38]"
              aria-label={startLabel}
            >
              <C64BitmapText
                text={startLabel}
                height={startLabel.includes('BONUS') ? 17 : 18}
                palette="yellow"
              />
            </button>
          </div>
        )}

        {tab === 'code' && (
          <div className="space-y-3">
            <div className="mb-3 flex items-center justify-between gap-3">
              <C64BitmapText text="CODE" height={16} palette="cyan" />
              <button
                type="button"
                onClick={() => {
                  setCodeDropdownOpen(false);
                  setTab('main');
                }}
                className="flex items-center justify-center rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700"
                aria-label="Close Code"
              >
                <C64BitmapText text="CLOSE" height={10} palette="white" />
              </button>
            </div>
            <form onSubmit={handleCodeSubmit} className="space-y-2.5">
              <div className="grid grid-cols-2 items-stretch gap-2">
                <button type="submit" aria-label="Enter Code"
                  className="flex min-h-[42px] min-w-0 items-center justify-center rounded-lg border border-slate-700 bg-[#101628] px-2 py-2 hover:bg-slate-800 transition">
                  <C64BitmapText text="ENTER CODE" height={11} palette="white" />
                </button>
                <div ref={codeDropdownRef} className="relative min-w-0">
                  <button
                    type="button"
                    aria-label="Access Code"
                    aria-haspopup="listbox"
                    aria-expanded={codeDropdownOpen}
                    onClick={() => setCodeDropdownOpen((open) => !open)}
                    className="flex min-h-[42px] w-full items-center justify-between gap-1 rounded-lg border border-slate-700 bg-[#050811] px-2.5 py-2 hover:border-[#706deb]"
                  >
                    <span className="flex min-w-0 flex-col items-start gap-1">
                      <C64BitmapText text={codeInput} height={11} palette="white" />
                      <C64BitmapText text={ACCESS_CODES.find((entry) => entry.code === codeInput)?.label ?? ''}
                        height={8} palette="muted" />
                    </span>
                    <span className="text-slate-400" aria-hidden="true">▾</span>
                  </button>
                  {codeDropdownOpen && (
                    <div role="listbox" aria-label="Access Codes"
                      className="absolute right-0 top-full z-50 mt-1 w-[calc(200%+0.5rem)] max-h-[min(15rem,40dvh)] overflow-y-auto options-scrollbar rounded-lg border-2 border-[#706deb] bg-[#070b18] p-1">
                      {ACCESS_CODES.map(({ code, label }) => (
                        <button key={code} type="button" role="option" aria-selected={codeInput === code}
                          onClick={() => {
                            setCodeInput(code);
                            setCodeError('');
                            setCodeDropdownOpen(false);
                            sidAudio.sfxUiClick();
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md border px-2 py-2 ${codeInput === code
                            ? 'border-[#75cec8]/60 bg-[#2e2c9b]'
                            : 'border-transparent hover:bg-[#161c36]'}`}
                        >
                          <C64BitmapText text={code} height={10} palette="white" />
                          <C64BitmapText text={label} height={9} palette="muted" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

              </div>
              {codeError && (
                <div className="flex justify-center">
                  <C64BitmapText text={codeError} height={13} palette="red" />
                </div>
              )}
            </form>

            {/* Original C64 Wozzle Credits (Dark Mights / CP-Verlag 1992) in authentic C64 2x2 bitmap font */}
            <div className="mt-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-3 space-y-2">
              <div className="flex flex-col items-center gap-1 pb-2 border-b border-slate-800/80">
                <C64BitmapText text="A NEW DARK MIGHTS" height={13} palette="yellow" />
                <C64BitmapText text="PRODUCTION" height={13} palette="yellow" />
              </div>

              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <C64BitmapText text="IDEA:" height={12} palette="cyan" />
                  <C64BitmapText text="ROLF NEUMANN" height={12} palette="blue" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <C64BitmapText text="CODE:" height={12} palette="cyan" />
                  <C64BitmapText text="ROLF NEUMANN" height={12} palette="blue" />
                </div>
                <div className="flex items-start justify-between gap-2">
                  <C64BitmapText text="GRAPHIC:" height={12} palette="cyan" />
                  <div className="flex flex-col items-end gap-1">
                    <C64BitmapText text="MARC SCHMITT" height={12} palette="blue" />
                    <C64BitmapText text="ROLF NEUMANN" height={12} palette="blue" />
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <C64BitmapText text="MUSIC:" height={12} palette="cyan" />
                  <div className="flex flex-col items-end gap-1">
                    <C64BitmapText text="LARS HUTZELMANN" height={12} palette="blue" />
                    <C64BitmapText text="TBN.DOS" height={12} palette="purple" />
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center gap-1 pt-2 border-t border-slate-800/80">
                <C64BitmapText text="COPYRIGHT BY" height={12} palette="blue" />
                <C64BitmapText text="CP-VERLAG" height={13} palette="cyan" />
                <C64BitmapText text="IN 1992" height={12} palette="blue" />
              </div>
            </div>
          </div>
        )}

        {tab === 'help' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <C64BitmapText text="RULES" height={16} palette="cyan" />
              <button type="button" onClick={() => setTab('main')} aria-label="Close Rules"
                className="flex items-center justify-center rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700">
                <C64BitmapText text="CLOSE" height={10} palette="white" />
              </button>
            </div>
            {([
              [
                ['GOAL:', 'cyan'],
                ['ROTATE THE PIECES ON THE', 'muted'],
                ['PLAY BOARD', 'cyan'],
                ['UNTIL IT FORMS THE EXACT', 'muted'],
                ['MIRROR IMAGE', 'white'],
                ['OF THE', 'muted'],
                ['TARGET BOARD.', 'cyan'],
              ],
              [
                ['OPPOSITE ROTATION RULE:', 'cyan'],
                ['TAPPING A PIECE (OR PRESSING', 'muted'],
                ['SPACE)', 'white'],
                ['ROTATES THAT PIECE', 'muted'],
                ['90 DEGREES COUNTER-CLOCKWISE', 'white'],
                ['- WHILE EVERY NEIGHBOR THAT ITS ARMS POINT TOWARD ROTATES', 'muted'],
                ['90 DEGREES CLOCKWISE!', 'cyan'],
              ],
              [
                ['BONUS ROUNDS:', 'cyan'],
                ['EVERY 5 LEVELS, MATCH THE', 'muted'],
                ['2X2 PATTERN', 'white'],
                ['ANYWHERE ON THE BOARD TO CLEAR IT AND WIN EXTRA LIVES', 'muted'],
                ['(+1 LIFE),', 'cyan'],
                ['THEN RECEIVE YOUR', 'muted'],
                ['8-LETTER ACCESS CODE!', 'white'],
              ],
              [
                ['LEVEL EDITOR:', 'cyan'],
                ['USE ACCESS CODE', 'muted'],
                ['WOZZEDIT', 'cyan'],
                ['TO DESIGN, TEST-PLAY, AND SAVE LEVEL SLOTS IN THIS BROWSER AND EXPORT/IMPORT', 'muted'],
                ['.JSON', 'white'],
                ['LEVEL PACKS.', 'muted'],
              ],
              [['OPTIONS:', 'cyan']],
              [
                ['LOCK BLUE-VIOLET:', 'cyan'],
                ['KEEPS CLASSIC C64 BLUE-VIOLET BOARD COLORS ON EVERY STAGE.', 'muted'],
              ],
              [
                ['ANIMATE SHUFFLE:', 'cyan'],
                ['SHOWS 256 SHUFFLE SELECTIONS OVER 5.12 SECONDS BEFORE EACH STAGE IN C64 AND HD. CHANGES APPLY ON THE NEXT START.', 'muted'],
              ],
              [
                ['NEIGHBOR HINTS:', 'cyan'],
                ['HIGHLIGHTS THE NEIGHBORS THAT WILL ROTATE CLOCKWISE WHEN YOU ROTATE THE SELECTED PIECE.', 'muted'],
              ],
              [
                ['FAST BONUS TIMER:', 'cyan'],
                ['USES THE ORIGINAL C64 BONUS TIME OF ABOUT 10 SECONDS. OFF GIVES ABOUT 20 SECONDS.', 'muted'],
              ],
              [
                ['INFINITE LIVES:', 'cyan'],
                ['PREVENTS LOSING A LIFE WHEN TIME RUNS OUT.', 'muted'],
              ],
              [
                ['INFINITE TIME:', 'cyan'],
                ['FREEZES THE COUNTDOWN BAR DURING PLAY.', 'muted'],
              ],
              [
                ['UNLOCK ALL LEVELS:', 'cyan'],
                ['ALLOWS SELECTING ALL 100 LEVELS AND 19 BONUS ROUNDS WITHOUT CHANGING YOUR EARNED PROGRESS.', 'muted'],
              ],
            ] as const).map((segments, paragraphIndex) => (
              <p key={paragraphIndex} aria-label={segments.map(([text]) => text).join(' ')}
                className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {segments.flatMap(([text, palette], segmentIndex) => text.split(' ').map((word, wordIndex) => (
                  <span key={`${segmentIndex}-${wordIndex}`} aria-hidden="true">
                    <C64BitmapText text={word} height={10} palette={palette} />
                  </span>
                )))}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

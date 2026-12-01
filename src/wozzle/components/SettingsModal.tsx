import { useEffect, useState } from 'react';
import { CRT_MODE_DEFAULTS, type WozzleProgress, type WozzleSettings } from '../logic/wozzleEngine';
import { sidAudio } from '../audio/sidAudio';
import { wozzleBridge } from '../phaser/WozzleBridge';
import { C64BitmapText, type C64FontPalette } from './C64BitmapText';

interface SettingsModalProps {
  settings: WozzleSettings;
  progress: WozzleProgress;
  onClose: () => void;
}

function ToggleRow({
  label,
  checked,
  disabled,
  palette = 'blue',
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  palette?: C64FontPalette;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-3 py-1 last:pb-0 ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      }`}
    >
      <div className="min-w-0">
        <div className="mb-0.5 flex items-center">
          <C64BitmapText
            text={label}
            height={13}
            palette={disabled ? 'muted' : checked ? palette : 'white'}
          />
        </div>
      </div>
      <input
        type="checkbox"
        checked={disabled ? false : checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-[#706deb]"
      />
    </label>
  );
}

export function SettingsModal({ settings, progress, onClose }: SettingsModalProps) {
  const activeSidProfile = settings.sidProfile === '6581-r4' || settings.sidProfile === '8580'
    ? settings.sidProfile : '6581-r2';
  const [confirmResetMaps, setConfirmResetMaps] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  useEffect(() => {
    if (!confirmResetAll) return;
    const t = window.setTimeout(() => setConfirmResetAll(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmResetAll]);

  useEffect(() => {
    if (!confirmResetMaps) return;
    const timer = window.setTimeout(() => setConfirmResetMaps(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmResetMaps]);

  const update = (patch: Partial<WozzleSettings>) => {
    wozzleBridge.send({ type: 'update_settings', patch });
  };

  const handleResetAllProgress = () => {
    if (!confirmResetAll) {
      sidAudio.sfxUiClick();
      setConfirmResetAll(true);
      return;
    }
    setConfirmResetAll(false);
    wozzleBridge.send({ type: 'reset_progress' });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center  p-3">
      <div className="w-full max-w-lg rounded-xl border-2 border-[#706deb] bg-[#0b1021] p-4 max-h-[90dvh] overflow-y-auto options-scrollbar">
        <div className="mb-3 flex items-center justify-between gap-2">
          <C64BitmapText text="OPTIONS" height={20} palette="yellow" />
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700"
            aria-label="Close Options"
          >
            <C64BitmapText text="CLOSE" height={10} palette="white" />
          </button>
        </div>

        <div className="space-y-2">
          {/* Visual Style */}
          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <div className="mb-2 flex items-center justify-center">
              <C64BitmapText text="GRAPHIC" height={16} palette="cyan" />
            </div>
            <div className="my-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => update({ visualStyle: 'c64', crtEnabled: true })}
                className={`flex items-center justify-center rounded-md px-1 py-2 border transition ${
                  settings.visualStyle === 'c64'
                    ? 'border-[#edf171] bg-[#2e2c9b]'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label="Authentic C64 Graphics"
              >
                <C64BitmapText
                  text="AUTHENTIC C64"
                  height={9}
                  palette={settings.visualStyle === 'c64' ? 'yellow' : 'muted'}
                />
              </button>
              <button
                type="button"
                onClick={() => update({ visualStyle: 'hd', crtEnabled: false })}
                className={`flex items-center justify-center rounded-md px-1 py-2 border transition ${
                  settings.visualStyle === 'hd'
                    ? 'border-[#edf171] bg-[#2e2c9b]'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label="Modern HD Graphics"
              >
                <C64BitmapText
                  text="INDUSTRIAL HD"
                  height={9}
                  palette={settings.visualStyle === 'hd' ? 'yellow' : 'muted'}
                />
              </button>
            </div>

            <ToggleRow
              label="LOCK BLUE-VIOLET"
              checked={settings.lockBlueViolet}
              palette="blue"
              onChange={(lockBlueViolet) => update({ lockBlueViolet })}
            />

            <ToggleRow
              label="ANIMATE SHUFFLE"
              checked={settings.animateShuffle}
              palette="cyan"
              onChange={(animateShuffle) => update({ animateShuffle })}
            />

            {/* CRT Raster Shader Controls */}
            <div className="mt-1.5 space-y-1.5">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="mb-0.5 flex items-center">
                    <C64BitmapText
                      text="CRT RASTER SHADER"
                      height={13}
                      palette={settings.crtEnabled ? 'blue' : 'white'}
                    />
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.crtEnabled}
                  onChange={(e) => update({ crtEnabled: e.target.checked })}
                  className="h-4 w-4 shrink-0 accent-[#706deb]"
                />
              </label>

              {settings.crtEnabled && (
                <div className="space-y-2 pt-1.5 border-t border-slate-800/80">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <C64BitmapText text="ANTIALIASING" height={10} palette="white" />
                    <input
                      type="checkbox"
                      checked={settings.crtAntialiasing}
                      onChange={(e) => update({ crtAntialiasing: e.target.checked })}
                      className="h-4 w-4 shrink-0 accent-[#706deb]"
                    />
                  </label>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <C64BitmapText text="RASTER WIDTH" height={10} palette="white" />
                      <C64BitmapText
                        text={`${settings.crtRasterWidth.toFixed(1)}X`}
                        height={10}
                        palette="cyan"
                      />
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.1}
                      value={settings.crtRasterWidth}
                      onChange={(e) => update({ crtRasterWidth: parseFloat(e.target.value) })}
                      className="w-full accent-[#706deb] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <C64BitmapText text="CRT INTENSITY" height={10} palette="white" />
                      <C64BitmapText
                        text={`${Math.round(settings.crtIntensity * 100)}%`}
                        height={10}
                        palette="yellow"
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.crtIntensity}
                      onChange={(e) => update({ crtIntensity: parseFloat(e.target.value) })}
                      className="w-full accent-[#706deb] cursor-pointer"
                    />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="CRT display color">
                    {(['color', 'bw', 'mono'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={settings.crtColorMode === mode}
                        onClick={() => update({ crtColorMode: mode, ...CRT_MODE_DEFAULTS[mode] })}
                        className={`flex min-w-0 items-center justify-center rounded-md border px-1 py-2 transition ${
                          settings.crtColorMode === mode
                            ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                            : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                        }`}
                      >
                        <C64BitmapText text={mode === 'bw' ? 'B/W' : mode.toUpperCase()} height={10}
                          palette={settings.crtColorMode === mode ? 'cyan' : 'muted'} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Audio Controls: single container, one row — | MUSIC - SOUND ON/OFF - FX | */}
          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <div className="mb-1.5 flex items-center justify-center gap-2">
              <C64BitmapText text="AUDIO" height={16} palette="cyan" />
            </div>
            <div className="my-3 flex items-stretch gap-1.5">
              <button
                type="button"
                disabled={!settings.soundEnabled}
                onClick={() => {
                  if (!settings.soundEnabled) return;
                  const next = !settings.musicEnabled;
                  if (next) sidAudio.unlockFromUserGesture();
                  update(next ? { musicEnabled: true, sfxEnabled: false } : { musicEnabled: false });
                }}
                className={`flex flex-1 min-w-0 items-center justify-center rounded-md py-2 px-1 border transition ${
                  !settings.soundEnabled
                    ? 'border-slate-800 bg-slate-950/70 opacity-45 cursor-not-allowed'
                    : settings.musicEnabled
                      ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                      : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`SID Music ${settings.soundEnabled && settings.musicEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled && settings.musicEnabled}
              >
                <C64BitmapText
                  text="MUSIC"
                  height={9}
                  palette={settings.soundEnabled && settings.musicEnabled ? 'cyan' : 'muted'}
                />
              </button>

              <div className="w-px my-1 bg-slate-700/80 shrink-0" aria-hidden="true" />

              <button
                type="button"
                onClick={() => {
                  const next = !settings.soundEnabled;
                  if (next) sidAudio.unlockFromUserGesture();
                  update({ soundEnabled: next });
                }}
                className={`flex flex-[1.35] min-w-0 items-center justify-center rounded-md py-2 px-1 border transition ${
                  settings.soundEnabled
                    ? 'border-[#89e581] bg-[#143020] hover:bg-[#193d28]'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`Master Sound ${settings.soundEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled}
              >
                <C64BitmapText
                  text={`SOUND ${settings.soundEnabled ? 'ON' : 'OFF'}`}
                  height={9}
                  palette={settings.soundEnabled ? 'green' : 'muted'}
                />
              </button>

              <div className="w-px my-1 bg-slate-700/80 shrink-0" aria-hidden="true" />

              <button
                type="button"
                disabled={!settings.soundEnabled}
                onClick={() => {
                  if (!settings.soundEnabled) return;
                  const next = !settings.sfxEnabled;
                  if (next) sidAudio.unlockFromUserGesture();
                  update(next ? { sfxEnabled: true, musicEnabled: false } : { sfxEnabled: false });
                }}
                className={`flex flex-1 min-w-0 items-center justify-center rounded-md py-2 px-1 border transition ${
                  !settings.soundEnabled
                    ? 'border-slate-800 bg-slate-950/70 opacity-45 cursor-not-allowed'
                    : settings.sfxEnabled
                      ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                      : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                }`}
                aria-label={`Sound Effects ${settings.soundEnabled && settings.sfxEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled && settings.sfxEnabled}
              >
                <C64BitmapText
                  text="FX"
                  height={9}
                  palette={settings.soundEnabled && settings.sfxEnabled ? 'cyan' : 'muted'}
                />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="SID chip">
              {([
                ['6581-r2', 'MOS 6581 R2'],
                ['6581-r4', 'MOS 6581 R4'],
                ['8580', 'MOS 8580'],
              ] as const).map(([profile, label]) => (
                <button
                  key={profile}
                  type="button"
                  aria-label={label}
                  aria-pressed={activeSidProfile === profile}
                  onClick={() => update({ sidProfile: profile })}
                  className={`flex min-w-0 items-center justify-center rounded-md border px-1 py-2 transition ${
                    activeSidProfile === profile
                      ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]'
                      : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  <C64BitmapText
                    text={label}
                    height={9}
                    palette={activeSidProfile === profile ? 'cyan' : 'muted'}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
            <div className="mb-2 flex items-center justify-center">
              <C64BitmapText text="OTHERS" height={16} palette="cyan" />
            </div>
            <div className="flex items-center justify-between gap-2 py-1">
              <div className="min-w-0">
                <C64BitmapText text="TOUCH D-PAD" height={13} palette="white" />
              </div>
              <div className="grid shrink-0 grid-cols-3 items-stretch gap-1" role="group" aria-label="Touch D-Pad">
                {(['auto', 'on', 'off'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => update({ showDpad: mode })}
                    className={`flex items-center justify-center rounded border px-1.5 py-1 transition ${
                      settings.showDpad === mode
                        ? 'border-[#edf171] bg-[#2e2c9b]'
                        : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                    }`}
                    aria-label={`Touch D-Pad ${mode}`}
                    aria-pressed={settings.showDpad === mode}
                  >
                    <C64BitmapText
                      text={mode.toUpperCase()}
                      height={10}
                      palette={settings.showDpad === mode ? 'yellow' : 'muted'}
                    />
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="NEIGHBOR HINTS"
              checked={settings.showHints}
              palette="cyan"
              onChange={(showHints) => update({ showHints })}
            />

            <ToggleRow
              label="FAST BONUS TIMER"
              checked={settings.authenticBonusSpeed}
              palette="yellow"
              onChange={(authenticBonusSpeed) => update({ authenticBonusSpeed })}
            />

            <ToggleRow
              label="INFINITE LIVES"
              checked={settings.trainer.infiniteLives}
              palette="yellow"
              onChange={(infiniteLives) =>
                update({ trainer: { ...settings.trainer, infiniteLives } })
              }
            />
            <ToggleRow
              label="INFINITE TIME"
              checked={settings.trainer.infiniteTime}
              palette="yellow"
              onChange={(infiniteTime) =>
                update({ trainer: { ...settings.trainer, infiniteTime } })
              }
            />
            <ToggleRow
              label="UNLOCK ALL LEVELS"
              checked={progress.allLevelsUnlocked}
              palette="green"
              onChange={(unlocked) =>
                wozzleBridge.send({ type: 'set_unlock_all_levels', unlocked })
              }
            />

          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleResetAllProgress}
              className={`flex min-w-0 items-center justify-center rounded border px-1 py-2 transition ${
                confirmResetAll
                  ? 'border-rose-400 bg-rose-700/80'
                  : 'border-rose-500/40 bg-rose-950/30 hover:bg-rose-900/40'
              }`}
              title="Clears saved progress, Unlock All Levels, and High Scores / achievements"
              aria-label="Reset All Progress"
            >
              <C64BitmapText
                text={confirmResetAll ? 'CONFIRM RESET ALL?' : 'RESET ALL PROGRESS'}
                height={9}
                palette={confirmResetAll ? 'white' : 'red'}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!confirmResetMaps) {
                  setConfirmResetMaps(true);
                  return;
                }
                setConfirmResetMaps(false);
                wozzleBridge.send({ type: 'editor_reset_originals' });
              }}
              className={`flex min-w-0 items-center justify-center rounded border px-1 py-2 transition ${
                confirmResetMaps ? 'border-rose-400 bg-rose-700/80'
                  : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
              }`}
              aria-label="Reset 100 Levels to Original"
            >
              <C64BitmapText text={confirmResetMaps ? 'CONFIRM RESET MAPS?' : 'RESET 100 MAPS'} height={9} palette={confirmResetMaps ? 'white' : 'muted'} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

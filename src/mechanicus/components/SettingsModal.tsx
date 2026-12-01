import { useEffect, useState, type ReactNode } from 'react';
import { sidAudio } from '../audio/sidAudio';
import { mechanicusBridge, type MechanicusSnapshot } from '../phaser/MechanicusBridge';
import { CRT_MODE_DEFAULTS, PALETTE_NAMES, type MechanicusSettings } from '../settings';
import { C64BitmapText, type C64FontPalette } from './C64BitmapText';

interface SettingsModalProps {
  snapshot: MechanicusSnapshot;
  onClose: () => void;
}

function ToggleRow({
  label,
  checked,
  disabled,
  palette = 'cyan',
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
      <C64BitmapText text={label} height={13} palette={disabled ? 'muted' : checked ? palette : 'white'} />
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

function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
  height = 11,
}: {
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
  label: string;
  height?: number;
}) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          aria-label={text}
          onClick={() => onChange(v)}
          className={`flex min-w-0 items-center justify-center rounded-md border px-1 py-2 transition ${
            value === v ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
          }`}
        >
          <C64BitmapText text={text} height={height} palette={value === v ? 'cyan' : 'muted'} />
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#060a14] p-2.5">
      <div className="mb-2 flex items-center justify-center">
        <C64BitmapText text={title} height={16} palette="yellow" />
      </div>
      {children}
    </div>
  );
}

function SwitchButton({ label, on, title, onClick }: { label: string; on: boolean; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex flex-1 min-w-0 items-center justify-center rounded-md border px-1 py-2 transition ${
        on ? 'border-[#75cec8] bg-[#163644] hover:bg-[#1d4658]' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
      }`}
      aria-label={`${label} ${on ? 'On' : 'Off'}`}
      aria-pressed={on}
    >
      <C64BitmapText text={`${label} ${on ? 'ON' : 'OFF'}`} height={11} palette={on ? 'cyan' : 'muted'} />
    </button>
  );
}

export function SettingsModal({ snapshot, onClose }: SettingsModalProps) {
  const settings = snapshot.settings;
  const [confirmReset, setConfirmReset] = useState(false);
  const inMenu = snapshot.mode === 'menu';

  useEffect(() => {
    if (!confirmReset) return;
    const t = window.setTimeout(() => setConfirmReset(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmReset]);

  const update = (patch: Partial<MechanicusSettings>) => {
    mechanicusBridge.send({ type: 'update_settings', patch });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
      <div
        className="options-scrollbar max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border-2 border-[#706deb] bg-[#0b1021] p-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Options"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <C64BitmapText text="OPTIONS" height={20} palette="yellow" />
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center rounded border border-slate-700 bg-slate-800 px-1.5 py-1 hover:bg-slate-700"
            aria-label="Close Options"
          >
            <C64BitmapText text="CLOSE" height={11} palette="white" />
          </button>
        </div>

        <div className="space-y-2">
          <Section title="GRAPHIC">
            <div className="mb-3">
              <Choice
                label="Graphics style"
                value={settings.visualStyle}
                options={[['c64', 'AUTHENTIC C64'], ['hd', 'MODERN HD']] as const}
                onChange={(visualStyle) => update({ visualStyle })}
              />
            </div>
            {settings.visualStyle === 'c64' && (
            <div className="mb-2">
              <div className="mb-1"><C64BitmapText text="PALETTE" height={11} palette="white" /></div>
              <Choice
                label="C64 palette"
                value={settings.palette}
                options={PALETTE_NAMES.map((p) => [p, p.toUpperCase()] as const)}
                onChange={(palette) => update({ palette })}
              />
            </div>
            )}
            <ToggleRow label="FULL PAL BORDER" checked={settings.fullBorder} onChange={(fullBorder) => update({ fullBorder })} />
            {settings.visualStyle === 'c64' && (<>
            <ToggleRow label="CRT RASTER SHADER" checked={settings.crtEnabled} palette="blue" onChange={(crtEnabled) => update({ crtEnabled })} />
            {settings.crtEnabled && (
              <div className="space-y-2 border-t border-slate-800/80 pt-1.5">
                <ToggleRow label="ANTIALIASING" checked={settings.crtAntialiasing} onChange={(crtAntialiasing) => update({ crtAntialiasing })} />
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <C64BitmapText text="RASTER WIDTH" height={11} palette="white" />
                    <C64BitmapText text={`${settings.crtRasterWidth.toFixed(1)}X`} height={11} palette="cyan" />
                  </div>
                  <input
                    type="range" min={0.5} max={2.5} step={0.1} value={settings.crtRasterWidth}
                    onChange={(e) => update({ crtRasterWidth: parseFloat(e.target.value) })}
                    className="w-full cursor-pointer accent-[#706deb]" aria-label="Raster width"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <C64BitmapText text="CRT INTENSITY" height={11} palette="white" />
                    <C64BitmapText text={`${Math.round(settings.crtIntensity * 100)}%`} height={11} palette="yellow" />
                  </div>
                  <input
                    type="range" min={0} max={1} step={0.05} value={settings.crtIntensity}
                    onChange={(e) => update({ crtIntensity: parseFloat(e.target.value) })}
                    className="w-full cursor-pointer accent-[#706deb]" aria-label="CRT intensity"
                  />
                </div>
                <Choice
                  label="CRT display color"
                  height={11}
                  value={settings.crtColorMode}
                  options={[['color', 'COLOR'], ['bw', 'B/W'], ['mono', 'MONO']] as const}
                  onChange={(mode) => update({ crtColorMode: mode, ...CRT_MODE_DEFAULTS[mode] })}
                />
              </div>
            )}
            </>)}
            {settings.visualStyle === 'hd' && (
              <div className="mt-1 flex justify-center">
                <C64BitmapText text="REPAINTED REMAKE LOOK" height={10} palette="muted" />
              </div>
            )}
          </Section>

          <Section title="SOUND">
            {/* | MUSIC - SOUND - FX | as in WOZZLE: inner container, wider master SOUND between dividers. */}
            {/* On phones SOUND gets its own full-width row on top, MUSIC and FX share the row below. */}
            <div className="flex flex-wrap items-stretch gap-2 rounded-lg border-2 border-slate-500/80 bg-[#0b1021] p-1.5 sm:flex-nowrap" role="group" aria-label="Audio">
              <SwitchButton
                label="MUSIC"
                on={snapshot.music}
                title="Menu F1: music in the menu and game-over screens"
                onClick={() => mechanicusBridge.send({ type: 'set_music', on: !snapshot.music })}
              />
              <div className="my-1 hidden w-px shrink-0 bg-slate-600 sm:block" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  const next = !settings.soundEnabled;
                  if (next) sidAudio.unlockFromUserGesture();
                  update({ soundEnabled: next });
                }}
                className={`order-first flex min-w-0 basis-full items-center justify-center rounded-md border-2 px-1 py-2 outline sm:order-none sm:flex-[1.35] sm:basis-auto outline-1 outline-offset-2 transition ${
                  settings.soundEnabled
                    ? 'border-[#89e581] bg-[#143020] outline-[#89e581]/50 hover:bg-[#193d28]'
                    : 'border-[#ff8a8a]/80 bg-[#2a0f14] outline-[#ff8a8a]/40 hover:bg-[#3a1419]'
                }`}
                aria-label={`Sound ${settings.soundEnabled ? 'On' : 'Off'}`}
                aria-pressed={settings.soundEnabled}
              >
                <C64BitmapText text={`SOUND ${settings.soundEnabled ? 'ON' : 'OFF'}`} height={11} palette={settings.soundEnabled ? 'green' : 'red'} />
              </button>
              <div className="my-1 hidden w-px shrink-0 bg-slate-600 sm:block" aria-hidden="true" />
              <SwitchButton
                label="FX"
                on={snapshot.fx}
                title="Menu F3: sound effects while playing a table"
                onClick={() => mechanicusBridge.send({ type: 'set_fx', on: !snapshot.fx })}
              />
            </div>
            <div className="mt-3">
              <Choice
                label="SID chip"
                value={settings.sidProfile}
                options={[['6581-r2', 'MOS 6581 R2'], ['6581-r4', 'MOS 6581 R4'], ['8580', 'MOS 8580']] as const}
                onChange={(sidProfile) => update({ sidProfile })}
              />
            </div>
          </Section>

          <Section title="MENU">
            <div className={inMenu ? '' : 'pointer-events-none opacity-45'} aria-disabled={!inMenu}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <C64BitmapText text="PLAYERS (F5)" height={11} palette="white" />
              </div>
              <Choice
                label="Players"
                value={String(snapshot.players) as '1' | '2' | '3' | '4'}
                options={[['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] as const}
                onChange={(v) => mechanicusBridge.send({ type: 'set_players', count: Number(v) })}
              />
              <div className="mt-2 mb-1 flex items-center justify-between gap-2">
                <C64BitmapText text="TABLE (F7)" height={11} palette="white" />
              </div>
              <Choice
                label="Table"
                value={String(snapshot.table) as '1' | '2' | '3'}
                options={[['1', 'TABLE 1'], ['2', 'TABLE 2'], ['3', 'TABLE 3']] as const}
                onChange={(v) => mechanicusBridge.send({ type: 'set_table', table: Number(v) })}
              />
            </div>
            <div className={`mt-3 ${inMenu ? '' : 'pointer-events-none opacity-45'}`}>
              <button
                type="button"
                onClick={() => mechanicusBridge.send({ type: 'reset_highscores' })}
                className="flex w-full items-center justify-center rounded-md border border-slate-700 bg-slate-900 py-2 transition hover:bg-slate-800"
                aria-label="Reset highscores"
                title="Restore the original best ten scores"
              >
                <C64BitmapText text="RESET HIGHSCORES" height={11} palette="red" />
              </button>
            </div>
            {!inMenu && (
              <div className="mt-2 flex justify-center">
                <C64BitmapText text="CHANGEABLE IN THE MENU" height={10} palette="muted" />
              </div>
            )}
          </Section>

          <Section title="CONTROLS">
            {/* Wraps onto two lines on narrow phones instead of clipping the OFF button. */}
            <div className="flex flex-wrap items-center justify-between gap-2 py-1">
              <C64BitmapText text="TOUCH BUTTONS" height={13} palette="white" />
              <div className="ml-auto w-44 shrink-0">
                <Choice
                  label="Touch buttons"
                  value={settings.touchControls}
                  options={[['auto', 'AUTO'], ['on', 'ON'], ['off', 'OFF']] as const}
                  onChange={(touchControls) => update({ touchControls })}
                />
              </div>
            </div>
          </Section>

          <Section title="TRAINER">
            <ToggleRow
              label="INFINITE BALLS"
              checked={settings.trainer.infiniteBalls}
              palette="yellow"
              onChange={(infiniteBalls) => update({ trainer: { ...settings.trainer, infiniteBalls } })}
            />
            <ToggleRow
              label="INFINITE TIME"
              checked={settings.trainer.infiniteTime}
              palette="yellow"
              onChange={(infiniteTime) => update({ trainer: { ...settings.trainer, infiniteTime } })}
            />
          </Section>

          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (!confirmReset) { setConfirmReset(true); return; }
                setConfirmReset(false);
                mechanicusBridge.send({ type: 'reset_machine' });
                onClose();
              }}
              className={`flex min-w-0 items-center justify-center rounded border px-1 py-2 transition ${
                confirmReset ? 'border-rose-400 bg-rose-700/80' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
              }`}
              aria-label="Restart game"
            >
              <C64BitmapText text={confirmReset ? 'CONFIRM?' : 'RESTART GAME'} height={11} palette={confirmReset ? 'white' : 'muted'} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

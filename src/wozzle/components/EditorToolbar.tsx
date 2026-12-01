import { useEffect, useRef, useState } from 'react';
import {
  exportLevelsJson,
  importLevelsJson,
} from '../logic/wozzleEngine';
import { wozzleBridge, type WozzleSnapshot } from '../phaser/WozzleBridge';
import { PieceIcon } from './PieceIcon';

interface EditorToolbarProps {
  snapshot: WozzleSnapshot;
}

export function EditorToolbar({ snapshot }: EditorToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const reportSize = () => wozzleBridge.send({
      type: 'editor_toolbar_height', height: Math.ceil(toolbar.getBoundingClientRect().height),
    });
    const observer = new ResizeObserver(reportSize);
    observer.observe(toolbar);
    reportSize();
    return () => observer.disconnect();
  }, []);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportJson = () => {
    const bank = wozzleBridge.getLevelBank();
    if (!bank) return;
    const blob = new Blob([exportLevelsJson(bank)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wozzle-levels.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    try {
      const imported = importLevelsJson(await file.text());
      if (!imported) {
        setImportError('Invalid Wozzle JSON: expected 100 boards of 64 masks (0–15).');
        return;
      }
      wozzleBridge.send({ type: 'editor_import_levels', levels: imported });
    } catch {
      setImportError('Could not read the JSON file.');
    }
  };

  return (
    <div ref={toolbarRef} className="fixed bottom-0 inset-x-0 z-20 border-t border-slate-700/80 bg-[#070b16]/96 px-2 py-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-4xl flex-col gap-1.5">
        {/* Row 1: Level navigation + Primary Editor Actions */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {/* Level stepper */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_step_level', delta: -5 })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              title="Prev 5 levels ([)"
            >
              -5
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_step_level', delta: -1 })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              title="Prev level (-)"
            >
              -1
            </button>
            <select
              value={snapshot.levelNumber - 1}
              onChange={(e) =>
                wozzleBridge.send({
                  type: 'editor_jump_level',
                  levelIndex: Number(e.target.value),
                })
              }
              className="rounded border border-slate-700 bg-[#050811] px-1.5 py-1 font-mono text-[11px] font-bold text-[#edf171]"
            >
              {Array.from({ length: 100 }, (_, i) => (
                <option key={i} value={i}>
                  LVL {String(i + 1).padStart(3, '0')}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_step_level', delta: 1 })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              title="Next level (+)"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_step_level', delta: 5 })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              title="Next 5 levels (])"
            >
              +5
            </button>
          </div>

          {/* Core WOZZEDIT Actions */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_restore_level' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-amber-300 hover:bg-slate-700"
              title="Restore this level from its source (imported JSON or C64); SAVE LVL to keep"
            >
              RESTORE
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_rotate_piece' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700"
              title="Rotate piece (Space)"
            >
              ROT
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_copy_piece' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700"
              title="Copy piece to buffer (^)"
            >
              CPY
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_paste_piece' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700"
              title="Set piece from buffer (Enter)"
            >
              SET
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_delete_piece' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-rose-300 hover:bg-slate-700"
              title="Delete piece (Del)"
            >
              DEL
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_copy_level' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700"
              title="Copy entire level (Shift+M)"
            >
              CPY LVL
            </button>
            <button
              type="button"
              disabled={!snapshot.editorHasLevelClipboard}
              onClick={() => wozzleBridge.send({ type: 'editor_paste_level' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              title="Paste entire level (Shift+C)"
            >
              PST LVL
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_clear_board' })}
              className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-amber-300 hover:bg-slate-700"
              title="Clear board (Home)"
            >
              CLR
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_save_level' })}
              className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                snapshot.editorDirty
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-emerald-900/60 text-emerald-300'
              }`}
              title="Overwrite this level slot in this browser (F1)"
            >
              SAVE LVL{snapshot.editorDirty ? '*' : ''}
            </button>
            <button
              type="button"
              onClick={() => wozzleBridge.send({ type: 'editor_test_play' })}
              className="rounded bg-[#2e2c9b] px-2.5 py-1 font-mono text-[11px] font-bold text-[#edf171] hover:bg-[#3f3dc2]"
              title="Test play this level (P)"
            >
              TEST PLAY
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-[#75cec8] hover:bg-slate-800"
              title="Download a JSON copy including current edits without saving the level slot"
            >
              EXP .JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-[#75cec8] hover:bg-slate-800"
              title="Replace all 100 level slots with a Wozzle JSON file"
            >
              IMP .JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
          </div>
        </div>

        {importError && <div role="alert" className="font-mono text-xs text-rose-300">{importError}</div>}

        {/* Row 2: Touch-friendly 16-piece Brush Palette (plus Cycle mode) */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => wozzleBridge.send({ type: 'editor_set_brush', mask: null })}
            className={`shrink-0 rounded border px-2 py-1 font-mono text-[10px] font-bold ${
              snapshot.editorBrushMask === null
                ? 'border-[#edf171] bg-[#2e2c9b] text-[#edf171]'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            CYCLE
          </button>
          {Array.from({ length: 16 }, (_, mask) => (
            <button
              key={mask}
              type="button"
              onClick={() => {
                wozzleBridge.send({ type: 'editor_set_brush', mask });
                wozzleBridge.send({ type: 'editor_set_piece', mask });
              }}
              className={`shrink-0 rounded border p-0.5 transition ${
                snapshot.editorBrushMask === mask
                  ? 'border-[#edf171] bg-[#2e2c9b]/60 scale-105'
                  : 'border-slate-800 bg-[#050811] hover:border-slate-600'
              }`}
              title={`Piece #${mask} ($${(0x20 + mask).toString(16)})`}
            >
              <PieceIcon mask={mask} size={24} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

import type { AccessCodeEntry, HighScoreEntry } from '../data/originalLevels';
import type { WozzleProgress, WozzleSettings } from '../logic/wozzleEngine';

export type WozzleMode =
  | 'title'
  | 'shuffling'
  | 'playing'
  | 'draining'
  | 'banner'
  | 'editor'
  | 'gameover'
  | 'victory';

export type BannerKind =
  | 'level_complete'
  | 'timeout'
  | 'bonus_intro'
  | 'access_code'
  | 'gameover'
  | 'victory';

export interface BannerInfo {
  kind: BannerKind;
  title: string;
  subtitle: string;
  accessCode?: string;
  nextLabel?: string;
  pointsEarned?: number;
}

export interface WozzleSnapshot {
  mode: WozzleMode;
  stageIndex: number; // 0..118
  levelNumber: number; // 1..100 (or bonus 1..19)
  isBonus: boolean;
  isTestPlay: boolean;
  themeIndex: number;
  score: number;
  lives: number;
  canUndo: boolean;
  timerTicks: number;
  timerMaxTicks: number;
  cursorX: number;
  cursorY: number;
  selectedCellMask: number;
  editorBufferPiece: number;
  editorHasLevelClipboard: boolean;
  editorDirty: boolean;
  editorBrushMask: number | null; // null = cursor/cycle mode, 0..15 = paint brush
  banner: BannerInfo | null;
  playerName: string;
  highScores: HighScoreEntry[];
  settings: WozzleSettings;
  progress: WozzleProgress;
  isPortrait: boolean;
  lastAccessCodeUnlocked: AccessCodeEntry | null;
}

export type WozzleCommand =
  | { type: 'start_game'; stageIndex?: number; playerName?: string; resumeProgress?: boolean }
  | { type: 'preview_stage'; stageIndex: number }
  | { type: 'set_unlock_all_levels'; unlocked: boolean }
  | { type: 'reset_progress' }
  | { type: 'enter_editor'; stageIndex?: number }
  | { type: 'apply_access_code'; code: string }
  | { type: 'return_title' }
  | { type: 'continue_banner' }
  | { type: 'restart_level' }
  | { type: 'move_cursor'; dx: number; dy: number }
  | { type: 'fire' }
  | { type: 'undo_move' }
  | { type: 'set_paused'; paused: boolean }
  | { type: 'update_settings'; patch: Partial<WozzleSettings> }
  // Editor commands (100% C64 WOZZEDIT parity)
  | { type: 'editor_cycle_piece' } // Z
  | { type: 'editor_set_piece'; mask: number } // direct brush / palette pick
  | { type: 'editor_set_brush'; mask: number | null }
  | { type: 'editor_copy_piece' } // ^
  | { type: 'editor_paste_piece' } // RETURN
  | { type: 'editor_delete_piece' } // DEL
  | { type: 'editor_rotate_piece' } // SPACE
  | { type: 'editor_clear_board' } // CLR
  | { type: 'editor_copy_level' } // Shift+M
  | { type: 'editor_paste_level' } // Shift+C
  | { type: 'editor_toolbar_height'; height: number }
  | { type: 'editor_restore_level' }
  | { type: 'editor_save_level' } // F1
  | { type: 'editor_step_level'; delta: number } // +, -, [, ]
  | { type: 'editor_jump_level'; levelIndex: number } // direct 0..99 jump
  | { type: 'editor_test_play' } // P
  | { type: 'editor_stop_test_play' }
  | { type: 'editor_reset_originals' }
  | { type: 'editor_import_levels'; levels: number[][] };

type StateListener = (snapshot: WozzleSnapshot) => void;
type CommandListener = (cmd: WozzleCommand) => void;

class WozzleBridge {
  private stateListeners = new Set<StateListener>();
  private commandListeners = new Set<CommandListener>();
  private latestSnapshot: WozzleSnapshot | null = null;
  private levelBankGetter: (() => number[][]) | null = null;

  public emitState(snapshot: WozzleSnapshot): void {
    this.latestSnapshot = snapshot;
    for (const fn of this.stateListeners) {
      fn(snapshot);
    }
  }

  public onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    if (this.latestSnapshot) {
      listener(this.latestSnapshot);
    }
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public send(cmd: WozzleCommand): void {
    for (const fn of this.commandListeners) {
      fn(cmd);
    }
  }

  public onCommand(listener: CommandListener): () => void {
    this.commandListeners.add(listener);
    return () => {
      this.commandListeners.delete(listener);
    };
  }

  public registerLevelBankGetter(fn: () => number[][]): void {
    this.levelBankGetter = fn;
  }

  public getLevelBank(): number[][] | null {
    return this.levelBankGetter ? this.levelBankGetter() : null;
  }
}

export const wozzleBridge = new WozzleBridge();

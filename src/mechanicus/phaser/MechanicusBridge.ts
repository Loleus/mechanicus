// Tiny pub/sub between the React shell and the Phaser scene that owns the game engine.

import type { C64Key } from '../input/c64Keys';
import type { GameMode } from '../logic/mechanicusEngine';
import type { MechanicusSettings } from '../settings';

export interface MechanicusSnapshot {
  /** Which screen is shown. */
  mode: GameMode;
  paused: boolean;
  /** Table selected in the menu (1..3) — also the table being played. */
  table: number;
  players: number;
  /** Original menu switches: F1 = MUSIC (menu / highscores), F3 = FX (all sound during play). */
  music: boolean;
  fx: boolean;
  /** Highscore list: a name is being typed (touch devices get an on-screen keyboard). */
  nameEntry: boolean;
  settings: MechanicusSettings;
}

export type MechanicusCommand =
  | { type: 'key_down'; key: C64Key }
  | { type: 'key_up'; key: C64Key }
  | { type: 'tap_key'; key: C64Key; frames?: number }
  | { type: 'restore' }
  | { type: 'set_paused'; paused: boolean }
  | { type: 'reset_machine' }
  /** Title menu: show the original intro again. */
  | { type: 'show_intro' }
  /** Restore the original highscore table (TYGER 100000 ...). */
  | { type: 'reset_highscores' }
  | { type: 'set_music'; on: boolean }
  | { type: 'set_fx'; on: boolean }
  /** Original menu F5 / F7 — only accepted while the menu is shown. */
  | { type: 'set_players'; count: number }
  | { type: 'set_table'; table: number }
  | { type: 'set_reserved'; top: number; bottom: number }
  | { type: 'update_settings'; patch: Partial<MechanicusSettings> };

type StateListener = (snapshot: MechanicusSnapshot) => void;
type CommandListener = (cmd: MechanicusCommand) => void;

class MechanicusBridge {
  private stateListeners = new Set<StateListener>();
  private commandListeners = new Set<CommandListener>();
  private latest: MechanicusSnapshot | null = null;
  /** Last value of "state-like" commands, replayed to late subscribers (the scene boots async). */
  private sticky = new Map<MechanicusCommand['type'], MechanicusCommand>();

  public emitState(snapshot: MechanicusSnapshot): void {
    this.latest = snapshot;
    for (const fn of this.stateListeners) fn(snapshot);
  }

  public onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    if (this.latest) listener(this.latest);
    return () => { this.stateListeners.delete(listener); };
  }

  public send(cmd: MechanicusCommand): void {
    if (cmd.type === 'set_paused' || cmd.type === 'set_reserved') this.sticky.set(cmd.type, cmd);
    for (const fn of this.commandListeners) fn(cmd);
  }

  public onCommand(listener: CommandListener): () => void {
    this.commandListeners.add(listener);
    for (const cmd of this.sticky.values()) listener(cmd);
    return () => { this.commandListeners.delete(listener); };
  }
}

export const mechanicusBridge = new MechanicusBridge();

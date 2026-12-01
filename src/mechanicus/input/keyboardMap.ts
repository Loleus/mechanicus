// PC keyboard → C64 keyboard matrix. Positional where it matters for the game (both SHIFT keys
// are the flippers), symbolic for letters and digits (highscore name entry).

import type { C64Key } from '../emu/c64';
import type { MachineMode } from '../emu/mechanicusMachine';

/** Special actions that are not plain C64 keys. */
export type SpecialAction = 'restore';

const BASE: Record<string, readonly C64Key[]> = {
  Space: ['SPACE'],
  Enter: ['RETURN'],
  NumpadEnter: ['RETURN'],
  Backspace: ['DEL'],
  Delete: ['DEL'],
  ShiftLeft: ['LSHIFT'],
  ShiftRight: ['RSHIFT'],
  F1: ['F1'],
  F3: ['F3'],
  F5: ['F5'],
  F7: ['F7'],
  F2: ['RSHIFT', 'F1'],
  F4: ['RSHIFT', 'F3'],
  F6: ['RSHIFT', 'F5'],
  F8: ['RSHIFT', 'F7'],
  Backquote: ['LEFTARROW'],
  Tab: ['CTRL'],
  ControlLeft: ['CTRL'],
  Home: ['HOME'],
  Minus: ['MINUS'],
  Equal: ['PLUS'],
  BracketLeft: ['AT'],
  BracketRight: ['ASTERISK'],
  Semicolon: ['COLON'],
  Quote: ['SEMICOLON'],
  Backslash: ['EQUALS'],
  Comma: ['COMMA'],
  Period: ['PERIOD'],
  Slash: ['SLASH'],
  ArrowDown: ['CRSR_DN'],
  ArrowRight: ['CRSR_RT'],
  ArrowUp: ['RSHIFT', 'CRSR_DN'],
  ArrowLeft: ['RSHIFT', 'CRSR_RT'],
};
for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') BASE[`Key${ch}`] = [ch as C64Key];
for (const d of '0123456789') {
  BASE[`Digit${d}`] = [d as C64Key];
  BASE[`Numpad${d}`] = [d as C64Key];
}

/** Extra comfort keys while a table is being played (letters are not used by the game there). */
const PLAYING: Record<string, readonly C64Key[]> = {
  ArrowLeft: ['LSHIFT'], // left flipper
  ArrowRight: ['RSHIFT'], // right flipper
  KeyZ: ['LSHIFT'],
  Slash: ['RSHIFT'],
  ArrowUp: ['F1'], // launch (full power)
  ArrowDown: ['SPACE'], // nudge
};

export function mapKeyboardCode(code: string, mode: MachineMode): readonly C64Key[] | null {
  if (mode === 'playing' && PLAYING[code]) return PLAYING[code];
  return BASE[code] ?? null;
}

export function mapSpecialCode(code: string): SpecialAction | null {
  return code === 'Escape' || code === 'PageUp' ? 'restore' : null;
}

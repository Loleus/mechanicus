// Commodore 64 keyboard matrix positions used by the original Mechanicus key scans.

/** C64 keyboard matrix positions [column (PA bit), row (PB bit)]. */
export const C64_KEYS = {
  DEL: [0, 0], RETURN: [0, 1], CRSR_RT: [0, 2], F7: [0, 3], F1: [0, 4], F3: [0, 5], F5: [0, 6], CRSR_DN: [0, 7],
  '3': [1, 0], W: [1, 1], A: [1, 2], '4': [1, 3], Z: [1, 4], S: [1, 5], E: [1, 6], LSHIFT: [1, 7],
  '5': [2, 0], R: [2, 1], D: [2, 2], '6': [2, 3], C: [2, 4], F: [2, 5], T: [2, 6], X: [2, 7],
  '7': [3, 0], Y: [3, 1], G: [3, 2], '8': [3, 3], B: [3, 4], H: [3, 5], U: [3, 6], V: [3, 7],
  '9': [4, 0], I: [4, 1], J: [4, 2], '0': [4, 3], M: [4, 4], K: [4, 5], O: [4, 6], N: [4, 7],
  PLUS: [5, 0], P: [5, 1], L: [5, 2], MINUS: [5, 3], PERIOD: [5, 4], COLON: [5, 5], AT: [5, 6], COMMA: [5, 7],
  POUND: [6, 0], ASTERISK: [6, 1], SEMICOLON: [6, 2], HOME: [6, 3], RSHIFT: [6, 4], EQUALS: [6, 5], UPARROW: [6, 6], SLASH: [6, 7],
  '1': [7, 0], LEFTARROW: [7, 1], CTRL: [7, 2], '2': [7, 3], SPACE: [7, 4], CBM: [7, 5], Q: [7, 6], RUNSTOP: [7, 7],
} as const satisfies Record<string, readonly [number, number]>;
export type C64Key = keyof typeof C64_KEYS;

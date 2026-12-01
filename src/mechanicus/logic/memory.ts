// Memory and call table shared by the translated Mechanicus routines (logic/generated/*).
//
// The original data keeps its original addresses (bitmap at $4000, edge tables at $5400/$7200,
// bounce tables at $8c00, variables in page zero ...), so the translated routines and the
// renderer read exactly the bytes the 1991 code was written for.

import { Hardware } from './hardware';

export interface Regs {
  a: number;
  x: number;
  y: number;
  p: number;
}

/** Thrown when the table code leaves the table (menu, game over, next table). */
export class TableExit extends Error {
  constructor(readonly target: number) {
    super(`table exit to $${target.toString(16)}`);
  }
}

export type Routine = () => void;

export class GameMemory {
  readonly m = new Uint8Array(0x10000);
  readonly io = new Hardware();
  readonly stack: number[] = [];
  readonly regs: Regs = { a: 0, x: 0, y: 0, p: 0x24 };
  /** Trainer switches consulted by the translated code at the original patch points. */
  readonly trainer = { balls: false, time: false };
  private readonly routines = new Map<number, Routine>();

  /** Registers the routines of a translated module under their original addresses. */
  install(table: Record<number, Routine>): void {
    for (const [addr, fn] of Object.entries(table)) this.routines.set(Number(addr), fn);
  }

  clearRoutines(): void {
    this.routines.clear();
  }

  has(addr: number): boolean {
    return this.routines.has(addr);
  }

  /** Cross-module call (e.g. table code -> music player). */
  call(addr: number): void {
    const fn = this.routines.get(addr);
    if (!fn) throw new TableExit(addr);
    fn();
  }
}

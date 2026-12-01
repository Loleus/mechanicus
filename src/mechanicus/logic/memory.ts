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

/** Thrown when original code leaves its module (menu, game start, highscores, next table ...). */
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
  /**
   * Entry points of the original program that switch screens (loader, menu, highscores, table
   * re-entry). A call or jump to one of them unwinds to the engine as a `TableExit`, exactly
   * where the 1991 code would have left the running module.
   */
  readonly exits = new Set<number>();
  /** Set by a translated main flow when it reaches a wait loop (see tools/recomp.mjs `yields`). */
  yieldPc = -1;
  /** Main flows that can be resumed at a wait loop: root -> resume(pc). */
  readonly resumers = new Map<number, (pc: number) => void>();
  private readonly routines = new Map<number, Routine>();

  /** Registers the routines of a translated module under their original addresses. */
  install(table: Record<number, Routine>): void {
    for (const [addr, fn] of Object.entries(table)) this.routines.set(Number(addr), fn);
  }

  clearRoutines(): void {
    this.routines.clear();
    this.resumers.clear();
  }

  has(addr: number): boolean {
    return this.routines.has(addr);
  }

  /** Cross-module call (e.g. table code -> music player). */
  call(addr: number): void {
    if (this.exits.has(addr)) throw new TableExit(addr);
    this.run(addr);
  }

  /** Engine entry into a module (bypasses `exits`). */
  run(addr: number): void {
    const fn = this.routines.get(addr);
    if (!fn) throw new TableExit(addr);
    fn();
  }

  /**
   * Runs (or continues) a main flow with wait loops: returns true while it is waiting for the
   * next frame, false when it has returned.
   */
  runMain(root: number, resumeAt: number): boolean {
    this.yieldPc = -1;
    if (resumeAt >= 0) {
      const r = this.resumers.get(root);
      if (!r) throw new Error(`no resumable flow at $${root.toString(16)}`);
      r(resumeAt);
    } else this.run(root);
    return this.yieldPc >= 0;
  }
}

// Build-time 6502 -> TypeScript translator (static recompiler) for the Mechanicus port.
//
// Every original subroutine becomes a plain TypeScript function; branches inside a routine
// become a `switch` state machine, `jsr` becomes a function call and `rts`/`rti` a `return`.
// There is NO instruction interpreter at run time: the generated code is ordinary TS that the
// game engine (src/mechanicus/logic) calls 50 times per second.
//
// Registers live in closure variables of the generated module; they are synchronised with the
// shared `Regs` object only when control crosses into another module (e.g. level -> music).
// Memory is the original 64 KB layout (tables, bitmap, variables stay at their addresses), the
// I/O block $d000-$dfff goes through `io.r/io.w` (VIC registers, colour RAM, SID, keyboard).

import { OPCODES, SIZE } from './recomp-opcodes.mjs';

const hex = (v, w = 4) => v.toString(16).padStart(w, '0');
const H = (v) => `0x${hex(v, v < 0x100 ? 2 : 4)}`;

/**
 * Follows all reachable code from `roots` (jsr/jmp/branches plus the IRQ-vector setter
 * pattern `lda #lo / sta $fffe / lda #hi / sta $ffff`).
 */
export function traceCode(mem, roots, inRange, stops = new Set()) {
  const ins = new Map(); // addr -> {mn, mode, v, len}
  const fnRoots = new Set(roots);
  const work = [...roots];
  while (work.length) {
    let pc = work.pop();
    let prevBranch = false;
    while (inRange(pc) && !ins.has(pc)) {
      const op = OPCODES[mem[pc]];
      // data after an always-taken branch pair (e.g. `beq x / bne y`) is dead code
      if (!op && prevBranch) break;
      if (!op) throw new Error(`illegal opcode $${hex(mem[pc], 2)} at $${hex(pc)}`);
      const [mn, mode] = op;
      const len = SIZE[mode];
      const v = len === 2 ? mem[pc + 1] : len === 3 ? mem[pc + 1] | (mem[pc + 2] << 8) : 0;
      ins.set(pc, { mn, mode, v, len });
      if (mn === 'lda' && mode === 'imm' && mem[pc + 2] === 0x8d && mem[pc + 3] === 0xfe && mem[pc + 4] === 0xff
        && mem[pc + 5] === 0xa9 && mem[pc + 7] === 0x8d && mem[pc + 8] === 0xff) {
        const t = v | (mem[pc + 6] << 8);
        if (!fnRoots.has(t)) { fnRoots.add(t); work.push(t); }
      }
      if (mode === 'rel') work.push((pc + 2 + ((v ^ 0x80) - 0x80)) & 0xffff);
      prevBranch = mode === 'rel';
      if (mn === 'jsr') { fnRoots.add(v); work.push(v); }
      if (mn === 'jmp') { if (mode === 'abs' && !stops.has(v)) work.push(v); break; }
      if (mn === 'rts' || mn === 'rti' || mn === 'brk') break;
      pc += len;
    }
  }
  return { ins, fnRoots };
}

/**
 * @param {object} o
 * @param {Uint8Array} o.mem      memory image the code is taken from
 * @param {number[]} o.roots      entry points (IRQ handlers, init, main-loop body ...)
 * @param {(a:number)=>boolean} o.inRange  addresses that belong to this module
 * @param {Set<number>} [o.stops] jump targets that end the routine (`return` to the engine)
 * @param {Record<number,(def:string)=>string>} [o.hooks] instruction replacements (trainers)
 * @param {Record<number,string>} [o.names] readable names for routines
 * @param {number[]} [o.yields] wait-loop heads inside main flows: reaching one returns to the
 *                  engine (`bus.yieldPc`); the engine resumes there next frame (bus.resumers)
 * @param {string} o.exportName   name of the generated bind function
 * @param {string} o.header       comment header
 */
export function translate(o) {
  const { mem, inRange, exportName } = o;
  const stops = o.stops ?? new Set();
  const hooks = o.hooks ?? {};
  const names = o.names ?? {};
  const yields = new Set(o.yields ?? []);
  const { ins, fnRoots } = traceCode(mem, o.roots, inRange, stops);
  const roots = [...fnRoots].filter(inRange).sort((p, q) => p - q);
  const rootSet = new Set(roots);
  const fname = (a) => `f${hex(a)}`;
  const codeBytes = new Set();
  for (const [a, i] of ins) for (let k = 0; k < i.len; k++) codeBytes.add(a + k);

  const isIo = (a) => a >= 0xd000 && a <= 0xdfff;
  const smc = [];
  // Self-modifying code: the music player patches 16-bit operands of some instructions.
  // Such operands are read from memory at run time instead of being baked in.
  const opcodeAt = new Set(ins.keys());
  const smcTargets = new Set();
  for (const [, i] of ins) {
    if ((i.mn === 'sta' || i.mn === 'stx' || i.mn === 'sty') && (i.mode === 'abs' || i.mode === 'zp') && codeBytes.has(i.v)) {
      if (opcodeAt.has(i.v)) throw new Error(`store into opcode byte $${hex(i.v)}`);
      smcTargets.add(i.v);
    }
  }
  const dynamic = (pc, i) => (i.len === 3 && (smcTargets.has(pc + 1) || smcTargets.has(pc + 2)))
    || (i.len === 2 && smcTargets.has(pc + 1));

  // ---- operand helpers ------------------------------------------------------------------
  // Returns {pre, rd, wr(val)} for a memory operand.
  function operand(i, pc) {
    const v = i.v;
    if (dynamic(pc, i)) {
      const base = i.len === 3 ? `(m[${H(pc + 1)}] | (m[${H(pc + 2)}] << 8))` : `m[${H(pc + 1)}]`;
      switch (i.mode) {
        case 'imm': return { rd: base };
        case 'abs': case 'zp': return { pre: `t = ${base};`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})` };
        case 'absx': return { pre: `t = (${base} + x) & 0xffff;`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})` };
        case 'absy': return { pre: `t = (${base} + y) & 0xffff;`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})` };
        default: throw new Error(`patched operand with mode ${i.mode} at $${hex(pc)}`);
      }
    }
    switch (i.mode) {
      case 'imm': return { rd: H(v) };
      case 'zp': return { rd: `m[${H(v)}]`, wr: (e) => `m[${H(v)}] = ${e}`, addr: v };
      case 'zpx': case 'zpy': {
        const r = i.mode === 'zpx' ? 'x' : 'y';
        return { pre: `t = (${H(v)} + ${r}) & 0xff;`, rd: 'm[t]', wr: (e) => `m[t] = ${e}` };
      }
      case 'abs':
        if (isIo(v)) return { rd: `io.r(${H(v)})`, wr: (e) => `io.w(${H(v)}, ${e})`, addr: v };
        return { rd: `m[${H(v)}]`, wr: (e) => `m[${H(v)}] = ${e}`, addr: v };
      case 'absx': case 'absy': {
        const r = i.mode === 'absx' ? 'x' : 'y';
        const idx = v + 0xff > 0xffff ? `(${H(v)} + ${r}) & 0xffff` : `${H(v)} + ${r}`;
        if (v + 0xff >= 0xd000 && v <= 0xdfff) {
          return { pre: `t = ${idx};`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})`, range: [v, v + 0xff] };
        }
        return { pre: `t = ${idx};`, rd: 'm[t]', wr: (e) => `m[t] = ${e}`, range: [v, v + 0xff] };
      }
      case 'indy':
        return { pre: `t = ((m[${H(v)}] | (m[${H((v + 1) & 0xff)}] << 8)) + y) & 0xffff;`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})`, ind: true };
      case 'indx':
        return { pre: `t = m[(${H(v)} + x) & 0xff] | (m[(${H(v)} + x + 1) & 0xff] << 8);`, rd: 'rd(t)', wr: (e) => `wr(t, ${e})`, ind: true };
      default: throw new Error(`mode ${i.mode} at $${hex(pc)}`);
    }
  }

  // ---- control-flow helpers -------------------------------------------------------------
  function jumpTo(t, members) {
    if (stops.has(t)) return 'return;';
    if (members.has(t) && !(rootSet.has(t) && members.root !== t)) return `{ pc = ${H(t)}; continue; }`;
    if (rootSet.has(t)) return `{ ${fname(t)}(); return; }`;
    return `{ ext(${H(t)}); return; }`;
  }
  function callTo(t) {
    if (rootSet.has(t)) return `${fname(t)}();`;
    return `ext(${H(t)});`;
  }

  // ---- per-instruction emission -----------------------------------------------------------
  function emit(pc, i, members) {
    const { mn, mode } = i;
    const lines = [];
    const op = mode === 'imp' || mode === 'acc' || mode === 'rel' || mn === 'jmp' || mn === 'jsr' ? null : operand(i, pc);
    if (op?.pre) lines.push(op.pre);
    const store = (e) => {
      if (op.addr !== undefined && codeBytes.has(op.addr) && !smcTargets.has(op.addr)) smc.push(pc);
      lines.push(`${op.wr(e)};`);
    };
    const rmw = (body) => { // body: expression on `t2` producing new value, flags set inside
      lines.push(`u = ${op.rd};`, body, `${op.wr('u')};`);
    };
    const branchT = mode === 'rel' ? (pc + 2 + ((i.v ^ 0x80) - 0x80)) & 0xffff : 0;
    switch (mn) {
      case 'lda': lines.push(`a = n = z = ${op.rd};`); break;
      case 'ldx': lines.push(`x = n = z = ${op.rd};`); break;
      case 'ldy': lines.push(`y = n = z = ${op.rd};`); break;
      case 'sta': store('a'); break;
      case 'stx': store('x'); break;
      case 'sty': store('y'); break;
      case 'tax': lines.push('x = n = z = a;'); break;
      case 'tay': lines.push('y = n = z = a;'); break;
      case 'txa': lines.push('a = n = z = x;'); break;
      case 'tya': lines.push('a = n = z = y;'); break;
      case 'tsx': lines.push('x = n = z = (0xff - st.length) & 0xff;'); break;
      case 'txs': lines.push('st.length = 0;'); break;
      case 'inx': lines.push('x = n = z = (x + 1) & 0xff;'); break;
      case 'iny': lines.push('y = n = z = (y + 1) & 0xff;'); break;
      case 'dex': lines.push('x = n = z = (x - 1) & 0xff;'); break;
      case 'dey': lines.push('y = n = z = (y - 1) & 0xff;'); break;
      case 'inc': rmw('u = n = z = (u + 1) & 0xff;'); break;
      case 'dec': rmw('u = n = z = (u - 1) & 0xff;'); break;
      case 'and': lines.push(`a = n = z = a & ${op.rd};`); break;
      case 'ora': lines.push(`a = n = z = a | ${op.rd};`); break;
      case 'eor': lines.push(`a = n = z = a ^ ${op.rd};`); break;
      case 'adc': lines.push(`adc(${op.rd});`); break;
      case 'sbc': lines.push(`sbc(${op.rd});`); break;
      case 'cmp': lines.push(`t = a - ${op.rd}; c = t >= 0 ? 1 : 0; n = z = t & 0xff;`); break;
      case 'cpx': lines.push(`t = x - ${op.rd}; c = t >= 0 ? 1 : 0; n = z = t & 0xff;`); break;
      case 'cpy': lines.push(`t = y - ${op.rd}; c = t >= 0 ? 1 : 0; n = z = t & 0xff;`); break;
      case 'bit': lines.push(`u = ${op.rd}; n = u; v = (u >> 6) & 1; z = a & u;`); break;
      case 'asl':
        if (mode === 'acc') lines.push('c = a >> 7; a = n = z = (a << 1) & 0xff;');
        else rmw('c = u >> 7; u = n = z = (u << 1) & 0xff;');
        break;
      case 'lsr':
        if (mode === 'acc') lines.push('c = a & 1; a = n = z = a >> 1;');
        else rmw('c = u & 1; u = n = z = u >> 1;');
        break;
      case 'rol':
        if (mode === 'acc') lines.push('u = (a << 1) | c; c = u >> 8; a = n = z = u & 0xff;');
        else rmw('u = (u << 1) | c; c = u >> 8; u = n = z = u & 0xff;');
        break;
      case 'ror':
        if (mode === 'acc') lines.push('u = a | (c << 8); c = u & 1; a = n = z = u >> 1;');
        else rmw('u = u | (c << 8); c = u & 1; u = n = z = u >> 1;');
        break;
      case 'clc': lines.push('c = 0;'); break;
      case 'sec': lines.push('c = 1;'); break;
      case 'cld': lines.push('d = 0;'); break;
      case 'sed': lines.push('d = 1;'); break;
      case 'clv': lines.push('v = 0;'); break;
      case 'cli': case 'sei': case 'nop': break;
      case 'pha': lines.push('st.push(a);'); break;
      case 'pla': lines.push('a = n = z = st.pop() ?? 0;'); break;
      case 'php': lines.push('st.push(getP());'); break;
      case 'plp': lines.push('setP(st.pop() ?? 0);'); break;
      case 'bcc': lines.push(`if (!c) ${jumpTo(branchT, members)}`); break;
      case 'bcs': lines.push(`if (c) ${jumpTo(branchT, members)}`); break;
      case 'beq': lines.push(`if (z === 0) ${jumpTo(branchT, members)}`); break;
      case 'bne': lines.push(`if (z !== 0) ${jumpTo(branchT, members)}`); break;
      case 'bmi': lines.push(`if (n & 0x80) ${jumpTo(branchT, members)}`); break;
      case 'bpl': lines.push(`if (!(n & 0x80)) ${jumpTo(branchT, members)}`); break;
      case 'bvc': lines.push(`if (!v) ${jumpTo(branchT, members)}`); break;
      case 'bvs': lines.push(`if (v) ${jumpTo(branchT, members)}`); break;
      case 'jsr': lines.push(callTo(i.v)); break;
      case 'jmp':
        if (mode !== 'abs') throw new Error(`indirect jmp at $${hex(pc)}`);
        lines.push(jumpTo(i.v, members));
        break;
      case 'rts': case 'rti': lines.push('return;'); break;
      case 'brk': lines.push(`throw new Error('BRK at $${hex(pc)}');`); break;
      default: throw new Error(`unhandled ${mn} at $${hex(pc)}`);
    }
    return lines.join(' ');
  }

  function asmText(pc, i) {
    const v = i.v;
    const t = i.mode === 'rel' ? `$${hex((pc + 2 + ((v ^ 0x80) - 0x80)) & 0xffff)}` : ({
      imp: '', acc: 'a', imm: `#$${hex(v, 2)}`, zp: `$${hex(v, 2)}`, zpx: `$${hex(v, 2)},x`, zpy: `$${hex(v, 2)},y`,
      abs: `$${hex(v)}`, absx: `$${hex(v)},x`, absy: `$${hex(v)},y`, ind: `($${hex(v)})`, indx: `($${hex(v, 2)},x)`, indy: `($${hex(v, 2)}),y`,
    })[i.mode];
    return `${i.mn} ${t}`.trim();
  }

  const terminators = new Set(['rts', 'rti', 'jmp', 'brk']);
  const resumable = [];

  // ---- build each routine -----------------------------------------------------------------
  const out = [];
  for (const root of roots) {
    // members: instructions reachable from root without entering another root
    const members = new Set();
    members.root = root;
    const targets = new Set([root]);
    const work = [root];
    while (work.length) {
      let pc = work.pop();
      while (ins.has(pc) && !members.has(pc)) {
        if (pc !== root && rootSet.has(pc)) break;
        const i = ins.get(pc);
        members.add(pc);
        if (i.mode === 'rel') {
          const t = (pc + 2 + ((i.v ^ 0x80) - 0x80)) & 0xffff;
          if (!rootSet.has(t) || t === root) { targets.add(t); work.push(t); }
        }
        if (i.mn === 'jmp') {
          if (!stops.has(i.v) && ins.has(i.v) && (!rootSet.has(i.v) || i.v === root)) { targets.add(i.v); work.push(i.v); }
          break;
        }
        if (terminators.has(i.mn)) break;
        pc += i.len;
      }
    }
    const myYields = [...yields].filter((y) => members.has(y));
    for (const y of myYields) targets.add(y);
    const sorted = [...members].sort((p, q) => p - q);
    // Overlapping instruction streams (`bit $xxxx` used to skip a 2-byte instruction): the
    // fall-through address is not the next emitted instruction, so it needs its own label.
    for (let k = 0; k < sorted.length; k++) {
      const i = ins.get(sorted[k]);
      const next = sorted[k] + i.len;
      if (!terminators.has(i.mn) && sorted[k + 1] !== next && members.has(next)) targets.add(next);
    }
    const body = [];
    const needsSwitch = targets.size > 1 || [...targets].some((t) => t === root && sorted.some((p) => {
      const i = ins.get(p);
      return (i.mode === 'rel' && ((p + 2 + ((i.v ^ 0x80) - 0x80)) & 0xffff) === root) || (i.mn === 'jmp' && i.v === root);
    }));
    for (let k = 0; k < sorted.length; k++) {
      const pc = sorted[k];
      const i = ins.get(pc);
      if (needsSwitch && targets.has(pc)) {
        // explicit transition into the next label (no implicit switch fall-through)
        const prev = k > 0 ? ins.get(sorted[k - 1]) : null;
        if (prev && !terminators.has(prev.mn) && sorted[k - 1] + prev.len === pc) body.push(`        pc = ${H(pc)}; continue;`);
        body.push(`      case ${H(pc)}:`);
      }
      let code = hooks[pc] ? hooks[pc](emit(pc, i, members)) : emit(pc, i, members);
      if (yields.has(pc)) code = `if (resumed) resumed = false; else { bus.yieldPc = ${H(pc)}; return; } ${code}`;
      body.push(`        ${code} // ${hex(pc)}  ${asmText(pc, i)}`);
      if (!terminators.has(i.mn)) {
        const next = pc + i.len;
        if (sorted[k + 1] !== next) {
          if (rootSet.has(next) && next !== root) body.push(`        ${fname(next)}(); return;`);
          else if (members.has(next)) body.push(`        pc = ${H(next)}; continue;`);
          else if (!ins.has(next)) body.push(`        throw new Error('dead code reached at $${hex(next)}');`);
          else body.push(`        pc = ${H(next)}; continue;`);
        }
      }
    }
    const nm = names[root] ? ` — ${names[root]}` : '';
    out.push(`  /** $${hex(root)}${nm} */`);
    if (myYields.length) resumable.push(root);
    if (needsSwitch || myYields.length) {
      out.push(`  function ${fname(root)}(start = ${H(root)}): void {`);
      out.push('    let pc = start;');
      out.push('    for (;;) {');
      // Dev-only PC hook: assign globalThis.__pcT = (pc, a, c, m4c, vx, vy, y, x) => {...}
      // from the console/puppeteer to trace which routine runs (ball-physics diagnostics).
      out.push('      if ((globalThis as any).__pcT) (globalThis as any).__pcT(pc, a, c, m[0x4c], m[0x57], m[0x58], m[0x51], m[0x52]);');
      out.push('      switch (pc) {');
      out.push(...body.map((l) => `  ${l}`));
      out.push(`          return;`);
      out.push('        default: throw new Error(`bad pc ${pc}`);');
      out.push('      }');
      out.push('    }');
      out.push('  }');
    } else {
      out.push(`  function ${fname(root)}(): void {`);
      out.push(...body.map((l) => l.replace(/^ {8}/, '    ')));
      out.push('  }');
    }
  }
  if (smc.length) throw new Error(`self-modifying stores at ${smc.map((a) => '$' + hex(a)).join(', ')}`);

  const ts = `// AUTO-GENERATED by tools/build-data.mjs (tools/recomp.mjs) — do not edit by hand.
${o.header.split('\n').map((l) => `// ${l}`).join('\n')}
/* eslint-disable */
import type { GameMemory } from '../memory';

export function ${exportName}(bus: GameMemory): Record<number, () => void> {
  const m = bus.m;
  const io = bus.io;
  const st = bus.stack;
  let a = 0, x = 0, y = 0, c = 0, n = 0, z = 1, v = 0, d = 0, t = 0, u = 0;
  let resumed = false;
  void st; void resumed;
  const rd = (addr: number): number => ((addr & 0xf000) === 0xd000 ? io.r(addr) : m[addr]);
  const wr = (addr: number, val: number): void => { if ((addr & 0xf000) === 0xd000) io.w(addr, val); else m[addr] = val; };
  const getP = (): number => (n & 0x80) | (v << 6) | 0x30 | (d << 3) | 4 | (z === 0 ? 2 : 0) | c;
  const setP = (p: number): void => { n = p & 0x80; v = (p >> 6) & 1; d = (p >> 3) & 1; z = p & 2 ? 0 : 1; c = p & 1; };
  const ext = (addr: number): void => {
    const r = bus.regs;
    r.a = a; r.x = x; r.y = y; r.p = getP();
    bus.call(addr);
    a = r.a; x = r.x; y = r.y; setP(r.p);
  };
  void ext;
  const enter = (fn: () => void) => (): void => {
    const r = bus.regs;
    a = r.a; x = r.x; y = r.y; setP(r.p);
    fn();
    r.a = a; r.x = x; r.y = y; r.p = getP();
  };
  function adc(val: number): void {
    if (d) {
      let lo = (a & 0x0f) + (val & 0x0f) + c; let hi = (a >> 4) + (val >> 4);
      if (lo > 9) { lo += 6; hi++; }
      z = (a + val + c) & 0xff;
      n = (hi << 4) & 0x80; v = (~(a ^ val) & (a ^ (hi << 4)) & 0x80) ? 1 : 0;
      if (hi > 9) hi += 6;
      c = hi > 15 ? 1 : 0; a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const r = a + val + c;
      v = (~(a ^ val) & (a ^ r) & 0x80) ? 1 : 0; c = r > 0xff ? 1 : 0; a = n = z = r & 0xff;
    }
  }
  function sbc(val: number): void {
    const b = 1 - c;
    const bin = a - val - b;
    v = ((a ^ val) & (a ^ bin) & 0x80) ? 1 : 0; c = bin >= 0 ? 1 : 0; n = z = bin & 0xff;
    if (d) {
      let lo = (a & 0x0f) - (val & 0x0f) - b; let hi = (a >> 4) - (val >> 4);
      if (lo < 0) { lo -= 6; hi--; }
      if (hi < 0) hi -= 6;
      a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else a = bin & 0xff;
  }

${out.join('\n')}
${resumable.map((r) => `  bus.resumers.set(${H(r)}, (pc: number) => { resumed = true; enter(() => ${fname(r)}(pc))(); });`).join('\n')}

  return {
${roots.map((r) => `    ${H(r)}: enter(${fname(r)}),`).join('\n')}
  };
}
`;
  return { ts, roots, count: ins.size };
}

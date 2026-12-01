// MOS 6510 core (documented + common illegal opcodes, BCD) used to execute the original
// Mechanicus machine code. Table-driven, cycle-counted NMOS core (incl. the undocumented opcodes).
/* eslint-disable no-fallthrough */

export type ReadFn = (addr: number) => number;
export type WriteFn = (addr: number, value: number) => void;

const MODES = ["imp", "acc", "imm", "zp", "zpx", "zpy", "abs", "absx", "absy", "ind", "indx", "indy", "rel"] as const;
const M_IMP = 0;
const M_ACC = 1;
const M_IMM = 2;
const M_ZP = 3;
const M_ZPX = 4;
const M_ZPY = 5;
const M_ABS = 6;
const M_ABSX = 7;
const M_ABSY = 8;
const M_IND = 9;
const M_INDX = 10;
const M_INDY = 11;
const M_REL = 12;
const OP_NAMES = ['ADC', 'AND', 'ASL', 'BCC', 'BCS', 'BEQ', 'BMI', 'BNE', 'BPL', 'BVC', 'BVS', 'BIT', 'BRK', 'CLC', 'CLD', 'CLI', 'CLV', 'CMP', 'CPX', 'CPY', 'DEC', 'DEX', 'DEY', 'EOR', 'INC', 'INX', 'INY', 'JMP', 'JSR', 'LDA', 'LDX', 'LDY', 'LSR', 'NOP', 'ORA', 'PHA', 'PHP', 'PLA', 'PLP', 'ROL', 'ROR', 'RTI', 'RTS', 'SBC', 'SEC', 'SED', 'SEI', 'STA', 'STX', 'STY', 'TAX', 'TAY', 'TSX', 'TXA', 'TXS', 'TYA', 'LAX', 'SAX', 'DCP', 'ISC', 'SLO', 'RLA', 'SRE', 'RRA', 'ANC', 'ALR', 'ARR', 'SBX', 'LAS', 'XAA', 'SHA', 'SHX', 'SHY', 'TAS', 'JAM'];

interface OpInfo { n: number; m: number; c: number; p: boolean }

const OPTAB: OpInfo[] = new Array(256);
const TABLE = `
69:ADC:imm:2 65:ADC:zp:3 75:ADC:zpx:4 6d:ADC:abs:4 7d:ADC:absx:4:p 79:ADC:absy:4:p 61:ADC:indx:6 71:ADC:indy:5:p
29:AND:imm:2 25:AND:zp:3 35:AND:zpx:4 2d:AND:abs:4 3d:AND:absx:4:p 39:AND:absy:4:p 21:AND:indx:6 31:AND:indy:5:p
0a:ASL:acc:2 06:ASL:zp:5 16:ASL:zpx:6 0e:ASL:abs:6 1e:ASL:absx:7
90:BCC:rel:2 b0:BCS:rel:2 f0:BEQ:rel:2 30:BMI:rel:2 d0:BNE:rel:2 10:BPL:rel:2 50:BVC:rel:2 70:BVS:rel:2
24:BIT:zp:3 2c:BIT:abs:4 00:BRK:imp:0
18:CLC:imp:2 d8:CLD:imp:2 58:CLI:imp:2 b8:CLV:imp:2
c9:CMP:imm:2 c5:CMP:zp:3 d5:CMP:zpx:4 cd:CMP:abs:4 dd:CMP:absx:4:p d9:CMP:absy:4:p c1:CMP:indx:6 d1:CMP:indy:5:p
e0:CPX:imm:2 e4:CPX:zp:3 ec:CPX:abs:4 c0:CPY:imm:2 c4:CPY:zp:3 cc:CPY:abs:4
c6:DEC:zp:5 d6:DEC:zpx:6 ce:DEC:abs:6 de:DEC:absx:7 ca:DEX:imp:2 88:DEY:imp:2
49:EOR:imm:2 45:EOR:zp:3 55:EOR:zpx:4 4d:EOR:abs:4 5d:EOR:absx:4:p 59:EOR:absy:4:p 41:EOR:indx:6 51:EOR:indy:5:p
e6:INC:zp:5 f6:INC:zpx:6 ee:INC:abs:6 fe:INC:absx:7 e8:INX:imp:2 c8:INY:imp:2
4c:JMP:abs:3 6c:JMP:ind:5 20:JSR:abs:6
a9:LDA:imm:2 a5:LDA:zp:3 b5:LDA:zpx:4 ad:LDA:abs:4 bd:LDA:absx:4:p b9:LDA:absy:4:p a1:LDA:indx:6 b1:LDA:indy:5:p
a2:LDX:imm:2 a6:LDX:zp:3 b6:LDX:zpy:4 ae:LDX:abs:4 be:LDX:absy:4:p
a0:LDY:imm:2 a4:LDY:zp:3 b4:LDY:zpx:4 ac:LDY:abs:4 bc:LDY:absx:4:p
4a:LSR:acc:2 46:LSR:zp:5 56:LSR:zpx:6 4e:LSR:abs:6 5e:LSR:absx:7
ea:NOP:imp:2
09:ORA:imm:2 05:ORA:zp:3 15:ORA:zpx:4 0d:ORA:abs:4 1d:ORA:absx:4:p 19:ORA:absy:4:p 01:ORA:indx:6 11:ORA:indy:5:p
48:PHA:imp:3 08:PHP:imp:3 68:PLA:imp:4 28:PLP:imp:4
2a:ROL:acc:2 26:ROL:zp:5 36:ROL:zpx:6 2e:ROL:abs:6 3e:ROL:absx:7
6a:ROR:acc:2 66:ROR:zp:5 76:ROR:zpx:6 6e:ROR:abs:6 7e:ROR:absx:7
40:RTI:imp:6 60:RTS:imp:6
e9:SBC:imm:2 eb:SBC:imm:2 e5:SBC:zp:3 f5:SBC:zpx:4 ed:SBC:abs:4 fd:SBC:absx:4:p f9:SBC:absy:4:p e1:SBC:indx:6 f1:SBC:indy:5:p
38:SEC:imp:2 f8:SED:imp:2 78:SEI:imp:2
85:STA:zp:3 95:STA:zpx:4 8d:STA:abs:4 9d:STA:absx:5 99:STA:absy:5 81:STA:indx:6 91:STA:indy:6
86:STX:zp:3 96:STX:zpy:4 8e:STX:abs:4 84:STY:zp:3 94:STY:zpx:4 8c:STY:abs:4
aa:TAX:imp:2 a8:TAY:imp:2 ba:TSX:imp:2 8a:TXA:imp:2 9a:TXS:imp:2 98:TYA:imp:2
a7:LAX:zp:3 b7:LAX:zpy:4 af:LAX:abs:4 bf:LAX:absy:4:p a3:LAX:indx:6 b3:LAX:indy:5:p ab:LAX:imm:2
87:SAX:zp:3 97:SAX:zpy:4 8f:SAX:abs:4 83:SAX:indx:6
c7:DCP:zp:5 d7:DCP:zpx:6 cf:DCP:abs:6 df:DCP:absx:7 db:DCP:absy:7 c3:DCP:indx:8 d3:DCP:indy:8
e7:ISC:zp:5 f7:ISC:zpx:6 ef:ISC:abs:6 ff:ISC:absx:7 fb:ISC:absy:7 e3:ISC:indx:8 f3:ISC:indy:8
07:SLO:zp:5 17:SLO:zpx:6 0f:SLO:abs:6 1f:SLO:absx:7 1b:SLO:absy:7 03:SLO:indx:8 13:SLO:indy:8
27:RLA:zp:5 37:RLA:zpx:6 2f:RLA:abs:6 3f:RLA:absx:7 3b:RLA:absy:7 23:RLA:indx:8 33:RLA:indy:8
47:SRE:zp:5 57:SRE:zpx:6 4f:SRE:abs:6 5f:SRE:absx:7 5b:SRE:absy:7 43:SRE:indx:8 53:SRE:indy:8
67:RRA:zp:5 77:RRA:zpx:6 6f:RRA:abs:6 7f:RRA:absx:7 7b:RRA:absy:7 63:RRA:indx:8 73:RRA:indy:8
0b:ANC:imm:2 2b:ANC:imm:2 4b:ALR:imm:2 6b:ARR:imm:2 cb:SBX:imm:2 bb:LAS:absy:4:p 8b:XAA:imm:2
93:SHA:indy:6 9f:SHA:absy:5 9e:SHX:absy:5 9c:SHY:absx:5 9b:TAS:absy:5
1a:NOP:imp:2 3a:NOP:imp:2 5a:NOP:imp:2 7a:NOP:imp:2 da:NOP:imp:2 fa:NOP:imp:2
80:NOP:imm:2 82:NOP:imm:2 89:NOP:imm:2 c2:NOP:imm:2 e2:NOP:imm:2
04:NOP:zp:3 44:NOP:zp:3 64:NOP:zp:3 14:NOP:zpx:4 34:NOP:zpx:4 54:NOP:zpx:4 74:NOP:zpx:4 d4:NOP:zpx:4 f4:NOP:zpx:4
0c:NOP:abs:4 1c:NOP:absx:4:p 3c:NOP:absx:4:p 5c:NOP:absx:4:p 7c:NOP:absx:4:p dc:NOP:absx:4:p fc:NOP:absx:4:p
02:JAM:imp:2 12:JAM:imp:2 22:JAM:imp:2 32:JAM:imp:2 42:JAM:imp:2 52:JAM:imp:2 62:JAM:imp:2 72:JAM:imp:2 92:JAM:imp:2 b2:JAM:imp:2 d2:JAM:imp:2 f2:JAM:imp:2
`;
for (const s of TABLE.trim().split(/\s+/)) {
  const [hex, n, m, c, p] = s.split(':');
  OPTAB[parseInt(hex, 16)] = { n: OP_NAMES.indexOf(n), m: (MODES as readonly string[]).indexOf(m), c: +c, p: p === 'p' };
}
for (let i = 0; i < 256; i++) if (!OPTAB[i]) throw new Error(`missing opcode ${i.toString(16)}`);

export class CPU6502 {
  public read: ReadFn;
  public write: WriteFn;
  public a = 0; public x = 0; public y = 0; public sp = 0xfd; public pc = 0;
  public c = 0; public z = 0; public i = 1; public d = 0; public v = 0; public n = 0;
  public cycles = 0;
  public jammed = false;

  constructor(read: ReadFn, write: WriteFn) {
    this.read = read;
    this.write = write;
  }

  getP(): number { return (this.n << 7) | (this.v << 6) | 0x20 | (this.d << 3) | (this.i << 2) | (this.z << 1) | this.c; }
  setP(p: number): void { this.n = (p >> 7) & 1; this.v = (p >> 6) & 1; this.d = (p >> 3) & 1; this.i = (p >> 2) & 1; this.z = (p >> 1) & 1; this.c = p & 1; }
  push(v: number): void { this.write(0x100 | this.sp, v & 0xff); this.sp = (this.sp - 1) & 0xff; }
  pull(): number { this.sp = (this.sp + 1) & 0xff; return this.read(0x100 | this.sp); }
  nz(v: number): number { this.z = (v & 0xff) === 0 ? 1 : 0; this.n = (v >> 7) & 1; return v & 0xff; }
  irq(): boolean { if (this.i) return false; this.interrupt(0xfffe, 0); return true; }
  nmi(): void { this.interrupt(0xfffa, 0); }
  interrupt(vec: number, brk: number): void {
    this.push(this.pc >> 8); this.push(this.pc); this.push(this.getP() | (brk ? 0x10 : 0));
    this.i = 1; this.pc = this.read(vec) | (this.read(vec + 1) << 8); this.cycles += 7;
  }
  rd16(a: number): number { return this.read(a) | (this.read((a + 1) & 0xffff) << 8); }
  rd16zp(a: number): number { return this.read(a & 0xff) | (this.read((a + 1) & 0xff) << 8); }
  fetch(): number { const v = this.read(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetch16(): number { const v = this.rd16(this.pc); this.pc = (this.pc + 2) & 0xffff; return v; }
  adc(v: number): void {
    if (this.d) {
      let lo = (this.a & 0x0f) + (v & 0x0f) + this.c; let hi = (this.a >> 4) + (v >> 4);
      if (lo > 9) { lo += 6; hi++; }
      const bin = this.a + v + this.c;
      this.z = (bin & 0xff) === 0 ? 1 : 0;
      this.n = (hi >> 3) & 1; this.v = (~(this.a ^ v) & (this.a ^ (hi << 4)) & 0x80) ? 1 : 0;
      if (hi > 9) hi += 6;
      this.c = hi > 15 ? 1 : 0; this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const r = this.a + v + this.c;
      this.v = (~(this.a ^ v) & (this.a ^ r) & 0x80) ? 1 : 0; this.c = r > 0xff ? 1 : 0; this.a = this.nz(r);
    }
  }
  sbc(v: number): void {
    if (this.d) {
      const bin = this.a - v - (1 - this.c);
      let lo = (this.a & 0x0f) - (v & 0x0f) - (1 - this.c); let hi = (this.a >> 4) - (v >> 4);
      if (lo < 0) { lo -= 6; hi--; }
      if (hi < 0) hi -= 6;
      this.v = ((this.a ^ v) & (this.a ^ bin) & 0x80) ? 1 : 0; this.c = bin >= 0 ? 1 : 0; this.nz(bin);
      this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const r = this.a - v - (1 - this.c);
      this.v = ((this.a ^ v) & (this.a ^ r) & 0x80) ? 1 : 0; this.c = r >= 0 ? 1 : 0; this.a = this.nz(r);
    }
  }
  cmp(r: number, v: number): void { const t = r - v; this.c = t >= 0 ? 1 : 0; this.nz(t); }
  branch(cond: number | boolean): void {
    const o = this.fetch();
    if (cond) { const t = (this.pc + ((o << 24) >> 24)) & 0xffff; this.cycles += ((t ^ this.pc) & 0xff00) ? 2 : 1; this.pc = t; }
  }

  step(): void {
    if (this.jammed) { this.cycles += 2; return; }
    const op = this.fetch();
    const info = OPTAB[op];
    const m = info.m;
    let addr = 0;
    switch (m) {
      case M_IMP: case M_ACC: case M_REL: break;
      case M_IMM: addr = this.pc; this.pc = (this.pc + 1) & 0xffff; break;
      case M_ZP: addr = this.fetch(); break;
      case M_ZPX: addr = (this.fetch() + this.x) & 0xff; break;
      case M_ZPY: addr = (this.fetch() + this.y) & 0xff; break;
      case M_ABS: addr = this.fetch16(); break;
      case M_ABSX: { const b = this.fetch16(); addr = (b + this.x) & 0xffff; if (info.p && ((b ^ addr) & 0xff00)) this.cycles++; break; }
      case M_ABSY: { const b = this.fetch16(); addr = (b + this.y) & 0xffff; if (info.p && ((b ^ addr) & 0xff00)) this.cycles++; break; }
      case M_IND: { const p = this.fetch16(); addr = this.read(p) | (this.read((p & 0xff00) | ((p + 1) & 0xff)) << 8); break; }
      case M_INDX: addr = this.rd16zp(this.fetch() + this.x); break;
      case M_INDY: { const b = this.rd16zp(this.fetch()); addr = (b + this.y) & 0xffff; if (info.p && ((b ^ addr) & 0xff00)) this.cycles++; break; }
    }
    this.cycles += info.c;
    switch (info.n) {
      case 29: /* LDA */ this.a = this.nz(this.read(addr)); break;
      case 30: /* LDX */ this.x = this.nz(this.read(addr)); break;
      case 31: /* LDY */ this.y = this.nz(this.read(addr)); break;
      case 47: /* STA */ this.write(addr, this.a); break;
      case 48: /* STX */ this.write(addr, this.x); break;
      case 49: /* STY */ this.write(addr, this.y); break;
      case 0: /* ADC */ this.adc(this.read(addr)); break;
      case 43: /* SBC */ this.sbc(this.read(addr)); break;
      case 1: /* AND */ this.a = this.nz(this.a & this.read(addr)); break;
      case 34: /* ORA */ this.a = this.nz(this.a | this.read(addr)); break;
      case 23: /* EOR */ this.a = this.nz(this.a ^ this.read(addr)); break;
      case 17: /* CMP */ this.cmp(this.a, this.read(addr)); break;
      case 18: /* CPX */ this.cmp(this.x, this.read(addr)); break;
      case 19: /* CPY */ this.cmp(this.y, this.read(addr)); break;
      case 11: /* BIT */ { const v = this.read(addr); this.z = (this.a & v) === 0 ? 1 : 0; this.n = (v >> 7) & 1; this.v = (v >> 6) & 1; break; }
      case 2: /* ASL */ if (m === M_ACC) { this.c = this.a >> 7; this.a = this.nz(this.a << 1); } else { let v = this.read(addr); this.write(addr, v); this.c = v >> 7; v = this.nz(v << 1); this.write(addr, v); } break;
      case 32: /* LSR */ if (m === M_ACC) { this.c = this.a & 1; this.a = this.nz(this.a >> 1); } else { let v = this.read(addr); this.write(addr, v); this.c = v & 1; v = this.nz(v >> 1); this.write(addr, v); } break;
      case 39: /* ROL */ if (m === M_ACC) { const c = this.c; this.c = this.a >> 7; this.a = this.nz((this.a << 1) | c); } else { let v = this.read(addr); this.write(addr, v); const c = this.c; this.c = v >> 7; v = this.nz((v << 1) | c); this.write(addr, v); } break;
      case 40: /* ROR */ if (m === M_ACC) { const c = this.c; this.c = this.a & 1; this.a = this.nz((this.a >> 1) | (c << 7)); } else { let v = this.read(addr); this.write(addr, v); const c = this.c; this.c = v & 1; v = this.nz((v >> 1) | (c << 7)); this.write(addr, v); } break;
      case 24: /* INC */ { let v = this.read(addr); this.write(addr, v); v = this.nz(v + 1); this.write(addr, v); break; }
      case 20: /* DEC */ { let v = this.read(addr); this.write(addr, v); v = this.nz(v - 1); this.write(addr, v); break; }
      case 25: /* INX */ this.x = this.nz(this.x + 1); break;
      case 26: /* INY */ this.y = this.nz(this.y + 1); break;
      case 21: /* DEX */ this.x = this.nz(this.x - 1); break;
      case 22: /* DEY */ this.y = this.nz(this.y - 1); break;
      case 50: /* TAX */ this.x = this.nz(this.a); break;
      case 51: /* TAY */ this.y = this.nz(this.a); break;
      case 53: /* TXA */ this.a = this.nz(this.x); break;
      case 55: /* TYA */ this.a = this.nz(this.y); break;
      case 52: /* TSX */ this.x = this.nz(this.sp); break;
      case 54: /* TXS */ this.sp = this.x; break;
      case 35: /* PHA */ this.push(this.a); break;
      case 36: /* PHP */ this.push(this.getP() | 0x10); break;
      case 37: /* PLA */ this.a = this.nz(this.pull()); break;
      case 38: /* PLP */ this.setP(this.pull()); break;
      case 13: /* CLC */ this.c = 0; break; case 44: /* SEC */ this.c = 1; break;
      case 15: /* CLI */ this.i = 0; break; case 46: /* SEI */ this.i = 1; break;
      case 14: /* CLD */ this.d = 0; break; case 45: /* SED */ this.d = 1; break;
      case 16: /* CLV */ this.v = 0; break;
      case 8: /* BPL */ this.branch(!this.n); break; case 6: /* BMI */ this.branch(this.n); break;
      case 9: /* BVC */ this.branch(!this.v); break; case 10: /* BVS */ this.branch(this.v); break;
      case 3: /* BCC */ this.branch(!this.c); break; case 4: /* BCS */ this.branch(this.c); break;
      case 7: /* BNE */ this.branch(!this.z); break; case 5: /* BEQ */ this.branch(this.z); break;
      case 27: /* JMP */ this.pc = addr; break;
      case 28: /* JSR */ { const r = (this.pc - 1) & 0xffff; this.push(r >> 8); this.push(r); this.pc = addr; break; }
      case 42: /* RTS */ { const lo = this.pull(); const hi = this.pull(); this.pc = (((hi << 8) | lo) + 1) & 0xffff; break; }
      case 41: /* RTI */ { this.setP(this.pull()); const lo = this.pull(); const hi = this.pull(); this.pc = (hi << 8) | lo; break; }
      case 12: /* BRK */ this.pc = (this.pc + 1) & 0xffff; this.interrupt(0xfffe, 1); break;
      case 33: /* NOP */ if (m !== M_IMP && m !== M_IMM) this.read(addr); break;
      // illegal
      case 56: /* LAX */ this.a = this.x = this.nz(this.read(addr)); break;
      case 57: /* SAX */ this.write(addr, this.a & this.x); break;
      case 58: /* DCP */ { const v = (this.read(addr) - 1) & 0xff; this.write(addr, v); this.cmp(this.a, v); break; }
      case 59: /* ISC */ { const v = (this.read(addr) + 1) & 0xff; this.write(addr, v); this.sbc(v); break; }
      case 60: /* SLO */ { let v = this.read(addr); this.c = v >> 7; v = (v << 1) & 0xff; this.write(addr, v); this.a = this.nz(this.a | v); break; }
      case 61: /* RLA */ { let v = this.read(addr); const c = this.c; this.c = v >> 7; v = ((v << 1) | c) & 0xff; this.write(addr, v); this.a = this.nz(this.a & v); break; }
      case 62: /* SRE */ { let v = this.read(addr); this.c = v & 1; v >>= 1; this.write(addr, v); this.a = this.nz(this.a ^ v); break; }
      case 63: /* RRA */ { let v = this.read(addr); const c = this.c; this.c = v & 1; v = (v >> 1) | (c << 7); this.write(addr, v); this.adc(v); break; }
      case 64: /* ANC */ this.a = this.nz(this.a & this.read(addr)); this.c = this.n; break;
      case 65: /* ALR */ this.a &= this.read(addr); this.c = this.a & 1; this.a = this.nz(this.a >> 1); break;
      case 66: /* ARR */ { this.a &= this.read(addr); this.a = this.nz((this.a >> 1) | (this.c << 7)); this.c = (this.a >> 6) & 1; this.v = ((this.a >> 6) ^ (this.a >> 5)) & 1; break; }
      case 67: /* SBX */ { const t = (this.a & this.x) - this.read(addr); this.c = t >= 0 ? 1 : 0; this.x = this.nz(t); break; }
      case 68: /* LAS */ { const v = this.read(addr) & this.sp; this.a = this.x = this.sp = this.nz(v); break; }
      case 69: /* XAA */ this.a = this.nz((this.a | 0xee) & this.x & this.read(addr)); break;
      case 70: /* SHA */ this.write(addr, this.a & this.x & (((addr >> 8) + 1) & 0xff)); break;
      case 71: /* SHX */ this.write(addr, this.x & (((addr >> 8) + 1) & 0xff)); break;
      case 72: /* SHY */ this.write(addr, this.y & (((addr >> 8) + 1) & 0xff)); break;
      case 73: /* TAS */ this.sp = this.a & this.x; this.write(addr, this.sp & (((addr >> 8) + 1) & 0xff)); break;
      case 74: /* JAM */ this.jammed = true; this.pc = (this.pc - 1) & 0xffff; break;
      default: throw new Error(`unimplemented opcode ${op.toString(16)}`);
    }
  }
}

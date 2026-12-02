#!/usr/bin/env python3
"""Minimal KickAssembler-subset assembler for the Restore64 disassemblies in asm/.
Produces a 64K memory image (+ coverage mask) so the original data can be extracted."""
import re, sys, json

OPS = {}
def add(m, modes):
    for mode, op in modes.items(): OPS[(m, mode)] = op
# mode keys: imp, acc, imm, zp, zpx, zpy, abs, absx, absy, ind, indx, indy, rel
tbl = """
adc imm69 zp65 zpx75 abs6d absx7d absy79 indx61 indy71
and imm29 zp25 zpx35 abs2d absx3d absy39 indx21 indy31
asl acc0a zp06 zpx16 abs0e absx1e
bcc rel90
bcs relb0
beq relf0
bit zp24 abs2c
bmi rel30
bne reld0
bpl rel10
brk imp00
bvc rel50
bvs rel70
clc imp18
cld impd8
cli imp58
clv impb8
cmp immc9 zpc5 zpxd5 abscd absxdd absyd9 indxc1 indyd1
cpx imme0 zpe4 absec
cpy immc0 zpc4 abscc
dec zpc6 zpxd6 absce absxde
dex impca
dey imp88
eor imm49 zp45 zpx55 abs4d absx5d absy59 indx41 indy51
inc zpe6 zpxf6 absee absxfe
inx impe8
iny impc8
jmp abs4c ind6c
jsr abs20
lda imma9 zpa5 zpxb5 absad absxbd absyb9 indxa1 indyb1
ldx imma2 zpa6 zpyb6 absae absybe
ldy imma0 zpa4 zpxb4 absac absxbc
lsr acc4a zp46 zpx56 abs4e absx5e
nop impea
ora imm09 zp05 zpx15 abs0d absx1d absy19 indx01 indy11
pha imp48
php imp08
pla imp68
plp imp28
rol acc2a zp26 zpx36 abs2e absx3e
ror acc6a zp66 zpx76 abs6e absx7e
rti imp40
rts imp60
sbc imme9 zpe5 zpxf5 absed absxfd absyf9 indxe1 indyf1
sec imp38
sed impf8
sei imp78
sta zp85 zpx95 abs8d absx9d absy99 indx81 indy91
stx zp86 zpy96 abs8e
sty zp84 zpx94 abs8c
tax impaa
tay impa8
tsx impba
txa imp8a
txs imp9a
tya imp98
"""
for line in tbl.strip().splitlines():
    p = line.split(); m = p[0]
    for t in p[1:]:
        t = t.lower()
        mm = re.match(r'([a-z]+?)([0-9a-f]{2})$', t)
        mode, op = mm.group(1), int(mm.group(2), 16)
        OPS[(m, mode)] = op
OPS[('cpy','abs')] = 0xcc
OPS[('sbc','imm')] = 0xe9
OPS[('sbc','abs')] = 0xed
SIZE = {'imp':1,'acc':1,'imm':2,'zp':2,'zpx':2,'zpy':2,'abs':3,'absx':3,'absy':3,'ind':3,'indx':2,'indy':2,'rel':2}

def enc_text(s, enc):
    out = []
    for ch in s:
        c = ord(ch)
        if enc == 'screencode_mixed':
            if ch == '@': c = 0
            elif 'a' <= ch <= 'z': c = c - 96
        out.append(c)
    return out

def strip_comment(line):
    res = []; q = False; i = 0
    while i < len(line):
        ch = line[i]
        if ch == '"': q = not q
        if not q and line.startswith('//', i): break
        res.append(ch); i += 1
    return ''.join(res).rstrip()

def assemble(path):
    lines = open(path, encoding='utf-8', errors='replace').read().splitlines()
    labels = {}
    for npass in range(3):
        mem = bytearray(65536); cov = bytearray(65536)
        pc = 0; enc = None; scope = []
        undefined = set()
        def val(expr):
            expr = expr.strip()
            m = re.fullmatch(r'([<>]?)(.*)', expr); pre, e = m.group(1), m.group(2).strip()
            mm = re.fullmatch(r'(.+?)\s*([+-])\s*(\$?[0-9a-fA-F]+)', e)
            off = 0
            if mm and not e.startswith('$'):
                e, sgn, o = mm.group(1), mm.group(2), mm.group(3)
                off = int(o[1:],16) if o.startswith('$') else int(o)
                if sgn == '-': off = -off
            if e.startswith('$'): v = int(e[1:], 16)
            elif e.startswith('%'): v = int(e[1:], 2)
            elif re.fullmatch(r'\d+', e): v = int(e)
            elif e == '*': v = pc
            else:
                key = None
                for sc in reversed(scope):
                    if sc + '.' + e in labels: key = sc + '.' + e; break
                if key is None: key = e
                if key in labels: v = labels[key]
                else: undefined.add(e); v = 0x1000  # assume abs in early pass
            v += off
            if pre == '<': v &= 0xff
            if pre == '>': v = (v >> 8) & 0xff
            return v
        def emit(b):
            nonlocal pc
            mem[pc & 0xffff] = b & 0xff; cov[pc & 0xffff] = 1; pc += 1
        for ln, raw in enumerate(lines, 1):
            line = strip_comment(raw).strip()
            if not line: continue
            m = re.match(r'\.pc\s*=\s*(\$[0-9a-fA-F]+)', line)
            if m: pc = int(m.group(1)[1:], 16); continue
            m = re.match(r'\.encoding\s+"([^"]+)"', line)
            if m: enc = m.group(1); continue
            m = re.match(r'\.label\s+(\w+)\s*=\s*\*\s*([+-])\s*(\d+)', line)
            if m:
                labels[m.group(1)] = pc + (int(m.group(3)) if m.group(2)=='+' else -int(m.group(3))); continue
            m = re.match(r'(\w+):\s*\{$', line)
            if m: labels[m.group(1)] = pc; scope.append(m.group(1)); continue
            if line == '}': scope.pop(); continue
            m = re.match(r'(\w+):$', line)
            if m:
                name = m.group(1)
                labels[(scope[-1] + '.' + name) if scope else name] = pc
                continue
            if line.startswith('.byte'):
                for t in line[5:].split(','): emit(val(t))
                continue
            if line.startswith('.word'):
                for t in line[5:].split(','):
                    v = val(t); emit(v); emit(v >> 8)
                continue
            if line.startswith('.fill'):
                a, b = line[5:].split(','); n = val(a); v = val(b)
                for _ in range(n): emit(v)
                continue
            m = re.match(r'\.text\s+"(.*)"$', line)
            if m:
                for b in enc_text(m.group(1), enc): emit(b)
                continue
            if line.startswith('.'):
                raise SystemExit(f'{path}:{ln}: unknown directive {line}')
            # instruction
            m = re.match(r'([a-z]{3})(\.abs)?\s*(.*)$', line)
            if not m: raise SystemExit(f'{path}:{ln}: cannot parse {line}')
            mn, force_abs, opnd = m.group(1), bool(m.group(2)), m.group(3).strip()
            if mn in ('bcc','bcs','beq','bmi','bne','bpl','bvc','bvs'):
                t = val(opnd); d = t - (pc + 2)
                if npass == 2 and not -128 <= d <= 127: raise SystemExit(f'{path}:{ln}: branch out of range')
                emit(OPS[(mn,'rel')]); emit(d & 0xff); continue
            if opnd == '':
                mode = 'acc' if (mn,'acc') in OPS else 'imp'; v = None
            elif opnd == 'a': mode = 'acc'; v = None
            elif opnd.startswith('#'): mode = 'imm'; v = val(opnd[1:])
            elif re.fullmatch(r'\((.+),\s*x\)', opnd): mode='indx'; v = val(re.fullmatch(r'\((.+),\s*x\)', opnd).group(1))
            elif re.fullmatch(r'\((.+)\),\s*y', opnd): mode='indy'; v = val(re.fullmatch(r'\((.+)\),\s*y', opnd).group(1))
            elif re.fullmatch(r'\((.+)\)', opnd): mode='ind'; v = val(opnd[1:-1])
            else:
                mm = re.fullmatch(r'(.+?),\s*([xy])', opnd)
                if mm: v = val(mm.group(1)); idx = mm.group(2)
                else: v = val(opnd); idx = ''
                zp = (v < 0x100) and not force_abs and (mn, 'zp'+idx) in OPS
                mode = ('zp' if zp else 'abs') + idx
            if (mn, mode) not in OPS: raise SystemExit(f'{path}:{ln}: bad mode {mn} {mode} {line}')
            emit(OPS[(mn, mode)])
            if SIZE[mode] == 2: emit(v)
            elif SIZE[mode] == 3: emit(v); emit(v >> 8)
    if undefined: print('undefined labels:', sorted(undefined)[:20], file=sys.stderr)
    return mem, cov, labels

if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    mem, cov, labels = assemble(src)
    open(out, 'wb').write(bytes(mem))
    open(out + '.cov', 'wb').write(bytes(cov))
    json.dump(labels, open(out + '.labels.json', 'w'), indent=0)
    used = [i for i in range(65536) if cov[i]]
    print(src, 'covered bytes', len(used), 'range %04x-%04x' % (used[0], used[-1]))

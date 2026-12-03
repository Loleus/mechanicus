import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
for (const tn of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(tn); e.step(); e.startTable();
  for (let i = 0; i < 10; i++) e.step();
  const m = e.mem.m;
  const hits = [];
  for (let p = 0x3000; p < 0x4000; p++) {
    if (m[p] === 0xdd) {
      const lo = m[p+1], hi = m[p+2];
      if (hi === 0x3e || hi === 0x3d) hits.push(`@${p.toString(16)}=$${hi.toString(16)}${lo.toString(16)}`);
    }
  }
  console.log(`t${tn} $5f=${m[0x5f]} $60=${m[0x60]} dd3e/3d:`, hits.join(' '));
  // dump around likely bases
  for (const base of [0x3e2c, 0x3d2c, 0x3f2c, 0x3c2c]) {
    const y0 = m[base], y1 = m[base+5];
    if (y1 > y0 && y0 > 40 && y1 < 250) {
      const a = [m[base+10], m[base+15]], b = [m[base+20], m[base+25]];
      console.log(`  base $${base.toString(16)}: y=${y0}-${y1} A=${a} B=${b}`);
    }
  }
}

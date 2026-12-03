import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  for (let i=0;i<5;i++) e.step();
  const m = e.mem.m;
  console.log(`t${t} $51=$${m[0x51].toString(16)} $52=$${m[0x52].toString(16)} seat=(${m[0x51]},${m[0x52]})`);
}

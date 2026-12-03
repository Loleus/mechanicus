import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
for (let i = 0; i < 15; i++) e.step();
const m = e.mem.m;
console.log('$5f=', m[0x5f], '$60=', m[0x60]);
console.log('$3e2c..$3e50:');
for(let a=0x3e2c;a<=0x3e50;a++) process.stdout.write(`$${a.toString(16)}=${m[a].toString(16).padStart(2,'0')} `);
console.log();
// Also $3d00-3d80 where the dd instructions live - already know
// Dump candidate flipper sprite/bitmap positions
// Search for more dd hits with hi=3e/3d
for(let p=0x3b00;p<0x3f80;p++){
  if(m[p]===0xdd && (m[p+2]===0x3e||m[p+2]===0x3d)){
    console.log(`dd @${p.toString(16)}: $${m[p+2].toString(16)}${m[p+1].toString(16)}`);
  }
}

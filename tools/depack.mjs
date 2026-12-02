// Native JS implementation of the original Mechanicus table decruncher (GP $0ab8-$0bee).
//
// The game loads a packed LEVEL file to $1c00 and calls the decruncher with A=$1c. The packed
// stream is read backwards; the result is written backwards to the destination stored in the
// 8-byte header. Used at build time only (tools/build-data.mjs) to obtain the unpacked tables.

/**
 * @param {Uint8Array} mem 64 KB memory image (main program already in place), packed file at `page`*256
 * @param {number} page high byte of the load address ($1c)
 */
export function depack(mem, page = 0x1c) {
  const z = new Uint8Array(0x12); // zero page $00-$11 used by the routine
  const base = page << 8;
  const limit = page;
  // header: two bytes at $1c00 are relocated, then six bytes go to $04-$09
  z[0x0c] = mem[base];
  z[0x0d] = (page + mem[base + 1]) & 0xff;
  const hdr = (z[0x0d] << 8) | z[0x0c];
  mem[base] = mem[hdr];
  mem[base + 1] = mem[hdr + 1];
  for (let y = 2; y < 8; y++) z[2 + y] = mem[(hdr + y) & 0xffff];
  z[0x07] = (z[0x07] + page) & 0xff;
  z[0x09] = (z[0x09] + page) & 0xff;
  z[0x0c] = 0;
  z[0x11] = 0;

  const w16 = (lo) => (z[lo + 1] << 8) | z[lo];
  const s16 = (lo, v) => { z[lo] = v & 0xff; z[lo + 1] = (v >> 8) & 0xff; };
  const progress = () => { if (z[0x0c] < z[0x05]) z[0x0c]++; };

  class End extends Error {}
  const getByte = () => {
    s16(0x06, (w16(0x06) - 1) & 0xffff);
    if (z[0x07] < limit) throw new End();
    const v = mem[w16(0x06)];
    z[0x0a] = v;
    return v;
  };
  const copy = () => {
    let r = z[0x08] - z[0x10];
    z[0x08] = r & 0xff;
    if (r < 0) { progress(); z[0x09] = (z[0x09] - 1) & 0xff; }
    r = z[0x0e] - z[0x10];
    z[0x0e] = r & 0xff;
    if (r < 0) z[0x0f] = (z[0x0f] - 1) & 0xff;
    let y = z[0x10];
    for (;;) {
      if ((y | z[0x11]) === 0) return;
      if (y === 0) {
        z[0x11] = (z[0x11] - 1) & 0xff;
        z[0x0f] = (z[0x0f] - 1) & 0xff;
        progress();
        z[0x09] = (z[0x09] - 1) & 0xff;
      }
      y = (y - 1) & 0xff;
      mem[(w16(0x08) + y) & 0xffff] = mem[(w16(0x0e) + y) & 0xffff];
    }
  };

  try {
    let state = 'literal';
    z[0x10] = z[0x04];
    for (;;) {
      if (state === 'literal') {
        // $0afb: copy z10 (+256*z11) literal bytes from the stream
        z[0x0e] = z[0x06]; z[0x0f] = z[0x07];
        copy();
        z[0x06] = z[0x0e]; z[0x07] = z[0x0f];
      }
      // $0b0e
      const b = getByte();
      if (b === 0) { z[0x11] = 1; z[0x10] = 0; state = 'literal'; continue; }
      z[0x0b] = b;
      z[0x0e] = z[0x0d] = b & 0x3f;
      z[0x0f] = 0;
      if (!(b & 0x80)) {
        z[0x0b] = (z[0x0b] << 1) & 0xff;
        if (z[0x0b] & 0x80) { z[0x0e] = getByte(); z[0x10] = 3; } // $0b50
        else { z[0x0d] = 0; z[0x10] = 2; }
      } else {
        z[0x0b] = (z[0x0b] << 1) & 0xff;
        if (z[0x0b] & 0x80) {
          // $0b87
          if (z[0x0d] < 5) { z[0x11] = z[0x0d]; z[0x10] = getByte(); } else z[0x10] = z[0x0d];
          z[0x0d] = getByte(); // $0b68
        } else {
          z[0x10] = 4;
          if (z[0x0d] === 0x3f) z[0x0d] = getByte();
        }
        // $0b6d: offset
        z[0x0e] = getByte();
        const d = z[0x0e] - z[0x0c];
        if (d > 0) z[0x0e] = d & 0xff;
        else { z[0x0f] = z[0x0e]; z[0x0e] = getByte(); }
      }
      // $0b37: match source = destination + offset
      const src = w16(0x08) + w16(0x0e);
      s16(0x0e, src & 0xffff);
      copy();
      z[0x10] = z[0x0d];
      state = z[0x10] === 0 ? 'token' : 'literal';
    }
  } catch (e) {
    if (!(e instanceof End)) throw e;
  }
  return mem;
}

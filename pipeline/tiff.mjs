// Minimal reader for uncompressed, single-band float32 (or int16/uint8) TIFFs as returned by 3DEP exportImage.
export function readTiff(buf) {
  const le = buf.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const ifd = u32(4);
  const n = u16(ifd);
  const tags = {};
  const sz = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const o = ifd + 2 + i * 12;
    const tag = u16(o), type = u16(o + 2), count = u32(o + 4);
    const bytes = (sz[type] ?? 1) * count;
    const vo = bytes <= 4 ? o + 8 : u32(o + 8);
    const vals = [];
    if (type === 3 || type === 4) for (let k = 0; k < count && k < 100000; k++) vals.push(type === 3 ? u16(vo + 2 * k) : u32(vo + 4 * k));
    tags[tag] = vals;
  }
  const width = tags[256][0], height = tags[257][0], bps = tags[258][0], comp = (tags[259] ?? [1])[0];
  const fmt = (tags[339] ?? [1])[0]; // 3 = float
  if (comp !== 1) throw new Error('unsupported TIFF compression ' + comp);
  const bpp = bps / 8;
  const data = new Float32Array(width * height);
  const rd = (o) => (fmt === 3 ? (le ? buf.readFloatLE(o) : buf.readFloatBE(o)) : bps === 16 ? buf.readInt16LE(o) : buf[o]);
  if (tags[322]) { // tiled
    const tw = tags[322][0], th = tags[323][0], offs = tags[324], across = Math.ceil(width / tw);
    offs.forEach((off, t) => {
      const tx = (t % across) * tw, ty = Math.floor(t / across) * th;
      for (let y = 0; y < th && ty + y < height; y++) for (let x = 0; x < tw && tx + x < width; x++) data[(ty + y) * width + tx + x] = rd(off + (y * tw + x) * bpp);
    });
  } else {
    const offs = tags[273], cnts = tags[279]; let p = 0;
    for (let s = 0; s < offs.length; s++) for (let o = offs[s]; o < offs[s] + cnts[s] && p < data.length; o += bpp) data[p++] = rd(o);
  }
  return { width, height, data };
}

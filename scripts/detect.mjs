import fs from 'node:fs'
import zlib from 'node:zlib'
function decode(path) {
  const buf = fs.readFileSync(path)
  let off = 8, w = 0, h = 0, colorType = 0
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    if (type === 'IHDR') { w = buf.readUInt32BE(off + 8); h = buf.readUInt32BE(off + 12); colorType = buf[off + 17] }
    else if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len))
    else if (type === 'IEND') break
    off += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const bpp = colorType === 6 ? 4 : 3
  const stride = w * bpp
  const out = Buffer.alloc(h * stride)
  let pos = 0
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++]
    const row = out.subarray(y * stride, (y + 1) * stride)
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null
    for (let x = 0; x < stride; x++) {
      const v = raw[pos + x]
      const a = x >= bpp ? row[x - bpp] : 0
      const b = prev ? prev[x] : 0
      const c = prev && x >= bpp ? prev[x - bpp] : 0
      let r
      if (filter === 0) r = v
      else if (filter === 1) r = v + a
      else if (filter === 2) r = v + b
      else if (filter === 3) r = v + ((a + b) >> 1)
      else {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      }
      row[x] = r & 255
    }
    pos += stride
  }
  return { w, h, bpp, data: out }
}
for (const f of process.argv.slice(2)) {
  const { w, h, bpp, data } = decode(f)
  let asphalt = 0, sky = 0, skin = 0, green = 0, white = 0, n = 0, dark = 0
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
    const i = (y * w + x) * bpp
    const r = data[i], g = data[i + 1], b = data[i + 2]
    n++
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    const sat = mx - mn
    if (r > 150 && r - b > 18 && g > 90 && g < r && b < g && sat > 12 && sat < 90) skin++
    if (b > r + 8 && b > 120 && g > 100) sky++
    if (g > r + 12 && g > b + 8 && g > 60) green++
    if (mx > 200 && sat < 25) white++
    if (mx < 70) dark++
    if (mx < 95 && sat < 22) asphalt++
  }
  const pct = (v) => ((100 * v) / n).toFixed(1) + '%'
  console.log(f, 'asphalt-dark=' + pct(asphalt), 'sky=' + pct(sky), 'skin=' + pct(skin), 'green=' + pct(green), 'white=' + pct(white), 'verydark=' + pct(dark))
}

import fs from 'node:fs'
import zlib from 'node:zlib'
function decode(path) {
  const buf = fs.readFileSync(path)
  let off = 8
  let w = 0, h = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    if (type === 'IHDR') {
      w = buf.readUInt32BE(off + 8)
      h = buf.readUInt32BE(off + 12)
      bitDepth = buf[off + 16]
      colorType = buf[off + 17]
    } else if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len))
    else if (type === 'IEND') break
    off += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1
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
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      }
      row[x] = r & 255
    }
    pos += stride
  }
  return { w, h, bpp, data: out }
}
const stats = (img) => {
  const { w, h, bpp, data } = img
  const px = (x, y) => {
    const i = (y * w + x) * bpp
    return [data[i], data[i + 1], data[i + 2]]
  }
  let sum = 0, n = 0
  const grid = []
  for (let gy = 0; gy < 6; gy++) {
    const row = []
    for (let gx = 0; gx < 8; gx++) {
      let s = 0, c = 0
      for (let y = gy * h / 6 | 0; y < (gy + 1) * h / 6; y += 7)
        for (let x = gx * w / 8 | 0; x < (gx + 1) * w / 8; x += 7) {
          const [r, g, b] = px(x, y)
          s += (r + g + b) / 3
          c++
        }
      row.push(Math.round(s / c))
      sum += s; n += c
    }
    grid.push(row)
  }
  // colour variety: count distinct quantised colours in a sample
  const seen = new Set()
  for (let y = 0; y < h; y += 13) for (let x = 0; x < w; x += 13) {
    const [r, g, b] = px(x, y)
    seen.add(`${r >> 4},${g >> 4},${b >> 4}`)
  }
  return { avg: Math.round(sum / n), grid, colors: seen.size, corner: px(5, 5), mid: px(w >> 1, h >> 1) }
}
for (const f of process.argv.slice(2)) {
  const img = decode(f)
  const s = stats(img)
  console.log(f, `${img.w}x${img.h}`, 'avg=' + s.avg, 'colors=' + s.colors, 'corner=' + s.corner.join(','), 'mid=' + s.mid.join(','))
  console.log('  grid:', JSON.stringify(s.grid))
}

// detectors appended

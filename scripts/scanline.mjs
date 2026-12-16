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
const img = decode(process.argv[2])
const y = parseInt(process.argv[3] || '400')
const x0 = parseInt(process.argv[4] || '0')
const x1 = parseInt(process.argv[5] || String(img.w))
const px = (x, yy) => { const i = (yy * img.w + x) * img.bpp; return [img.data[i], img.data[i+1], img.data[i+2]] }
let out = []
for (let x = x0; x < x1; x += 8) out.push(`${x}:${px(x, y).join(',')}`)
console.log(out.join(' '))

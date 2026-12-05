// QR code encoder: byte mode, error correction level M, versions 1–10 (up to 213 bytes, enough for
// a LAN address with a project id). Follows ISO/IEC 18004; the structure mirrors Project Nayuki's
// reference encoder. Small on purpose: it only has to draw the "open on your phone" link.

/** Codewords for error correction, per block, and number of blocks, for level M, versions 1–10. */
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
const MAX_VERSION = 10

/** Every module of the symbol, `true` = dark. Rows first: `modules[y][x]`. No quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const data = new TextEncoder().encode(text)
  let version = 1
  for (; version <= MAX_VERSION; version++) {
    const countBits = version <= 9 ? 8 : 16
    if (4 + countBits + data.length * 8 <= dataCodewords(version) * 8) break
  }
  if (version > MAX_VERSION) throw new Error('text too long for a QR code here')

  // mode, length, bytes, terminator, then pad bytes up to capacity
  const bits: number[] = []
  const push = (value: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  push(0b0100, 4)
  push(data.length, version <= 9 ? 8 : 16)
  for (const b of data) push(b, 8)
  const capacity = dataCodewords(version) * 8
  push(0, Math.min(4, capacity - bits.length))
  push(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8)
  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) codewords.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))

  const q = new QrSymbol(version)
  q.drawCodewords(interleave(version, codewords))
  q.applyBestMask()
  return q.modules
}

function rawModules(version: number): number {
  let n = (16 * version + 128) * version + 64
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2
    n -= (25 * align - 10) * align - 55
    if (version >= 7) n -= 36
  }
  return n
}
const totalCodewords = (version: number) => Math.floor(rawModules(version) / 8)
const dataCodewords = (version: number) => totalCodewords(version) - ECC_PER_BLOCK[version - 1] * BLOCKS[version - 1]

/** Splits the data into blocks, adds Reed–Solomon codes to each, and interleaves them. */
function interleave(version: number, data: number[]): number[] {
  const blocks = BLOCKS[version - 1], eccLen = ECC_PER_BLOCK[version - 1]
  const total = totalCodewords(version)
  const shortBlocks = blocks - (total % blocks)
  const shortLen = Math.floor(total / blocks)
  const divisor = rsDivisor(eccLen)
  const out: number[][] = []
  for (let i = 0, k = 0; i < blocks; i++) {
    const len = shortLen - eccLen + (i < shortBlocks ? 0 : 1)
    const block = data.slice(k, k + len)
    k += len
    const ecc = rsRemainder(block, divisor)
    if (i < shortBlocks) block.push(0) // placeholder so every block has the same shape
    out.push([...block, ...ecc])
  }
  const result: number[] = []
  for (let i = 0; i < out[0].length; i++) {
    out.forEach((block, j) => { if (i !== shortLen - eccLen || j >= shortBlocks) result.push(block[i]) })
  }
  return result
}

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}
function rsDivisor(degree: number): number[] {
  const result: number[] = Array.from({ length: degree }, () => 0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root)
      if (j + 1 < degree) result[j] ^= result[j + 1]
    }
    root = gfMul(root, 2)
  }
  return result
}
function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((c, i) => { result[i] ^= gfMul(c, factor) })
  }
  return result
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

class QrSymbol {
  readonly size: number
  readonly version: number
  modules: boolean[][]
  private fixed: boolean[][]

  constructor(version: number) {
    this.version = version
    const n = (this.size = version * 4 + 17)
    this.modules = Array.from({ length: n }, () => Array.from({ length: n }, () => false))
    this.fixed = Array.from({ length: n }, () => Array.from({ length: n }, () => false))
    for (let i = 0; i < n; i++) { this.set(6, i, i % 2 === 0); this.set(i, 6, i % 2 === 0) } // timing
    for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) this.finder(x, y)
    const align = this.alignmentPositions()
    for (const ay of align) {
      for (const ax of align) {
        const onFinder = (ax === 6 && ay === 6) || (ax === 6 && ay === n - 7) || (ax === n - 7 && ay === 6)
        if (!onFinder) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
    this.drawFormat(0) // reserves the format area; redrawn with the chosen mask
    if (version >= 7) {
      let rem = version
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
      const bits = (version << 12) | rem
      for (let i = 0; i < 18; i++) {
        const dark = ((bits >>> i) & 1) === 1
        const a = n - 11 + (i % 3), b = Math.floor(i / 3)
        this.set(a, b, dark); this.set(b, a, dark)
      }
    }
  }

  private set(x: number, y: number, dark: boolean) { this.modules[y][x] = dark; this.fixed[y][x] = true }

  private finder(cx: number, cy: number) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || y < 0 || x >= this.size || y >= this.size) continue
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        this.set(x, y, d !== 2 && d !== 4)
      }
    }
  }

  private alignmentPositions(): number[] {
    if (this.version === 1) return []
    const count = Math.floor(this.version / 7) + 2
    const step = Math.floor((this.version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2
    const result = [6]
    for (let pos = this.size - 7; result.length < count; pos -= step) result.splice(1, 0, pos)
    return result
  }

  /** Format information: level M (00) and the mask, BCH-protected, written twice. */
  private drawFormat(mask: number) {
    const data = mask // level M is 00 in the two high bits
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    const bit = (i: number) => ((bits >>> i) & 1) === 1
    const n = this.size
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(i))
    this.set(8, 7, bit(6)); this.set(8, 8, bit(7)); this.set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(i))
    this.set(8, n - 8, true) // the dark module
  }

  drawCodewords(data: number[]) {
    const n = this.size
    let i = 0
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5 // skip the vertical timing column
      for (let v = 0; v < n; v++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j
          const y = ((right + 1) & 2) === 0 ? n - 1 - v : v
          if (!this.fixed[y][x] && i < data.length * 8) {
            this.modules[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1
            i++
          }
        }
      }
    }
  }

  private mask(m: number) {
    const f = MASKS[m]
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) if (!this.fixed[y][x] && f(x, y)) this.modules[y][x] = !this.modules[y][x]
  }

  /** Tries the eight masks and keeps the one a scanner reads best (fewest long runs, blocks, imbalance). */
  applyBestMask() {
    let best = 0, bestScore = Infinity
    for (let m = 0; m < 8; m++) {
      this.mask(m); this.drawFormat(m)
      const s = this.penalty()
      if (s < bestScore) { best = m; bestScore = s }
      this.mask(m) // masking twice undoes it
    }
    this.mask(best); this.drawFormat(best)
  }

  private penalty(): number {
    const n = this.size, M = this.modules
    let score = 0, dark = 0
    for (let a = 0; a < n; a++) {
      for (const line of [(i: number) => M[a][i], (i: number) => M[i][a]]) {
        let run = 1
        for (let i = 1; i <= n; i++) {
          if (i < n && line(i) === line(i - 1)) run++
          else { if (run >= 5) score += run - 2; run = 1 }
        }
      }
    }
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const c = M[y][x]
        if (c === M[y][x + 1] && c === M[y + 1][x] && c === M[y + 1][x + 1]) score += 3
      }
    }
    for (const row of M) for (const c of row) if (c) dark++
    const k = Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1
    return score + k * 10
  }
}

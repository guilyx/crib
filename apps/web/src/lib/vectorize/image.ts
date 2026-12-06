// The handful of OpenCV operations the plan vectoriser needs, on plain typed arrays so they run
// in a worker, in Node and in tests without any dependency.
//
// Where it costs nothing, each one reproduces OpenCV's arithmetic rather than an equivalent: the
// fixed-point Gaussian, the morphology anchor, the label order of connected components, where a
// contour starts and which way it turns, approxPolyDP's split order. That keeps the browser reading
// a plan the same way the Python backend (crib/pipeline/vectorize.py) did.

/** 8-bit single-channel image, row-major, like a CV_8UC1 Mat. */
export interface Gray {
  w: number
  h: number
  data: Uint8Array
}

export const blank = (w: number, h: number): Gray => ({ w, h, data: new Uint8Array(w * h) })

/** OpenCV's cvRound (and Python's round()): halves go to the even neighbour. */
export function roundHalfEven(v: number): number {
  const r = Math.round(v)
  return r - v === 0.5 && r % 2 !== 0 ? r - 1 : r
}

// ---- resampling ---------------------------------------------------------------------------------

/** Area-averaging downscale: cv::resize with INTER_AREA and fx = fy = scale < 1, float32 sums and
 *  all, so a large plan shrinks to the same pixels as on the backend. */
export function resizeArea(src: Gray, scale: number): Gray {
  const dw = roundHalfEven(src.w * scale), dh = roundHalfEven(src.h * scale), f = Math.fround
  if (Number.isInteger(1 / scale)) return resizeAreaFast(src, 1 / scale, dw, dh)
  const xt = areaTable(src.w, dw, 1 / scale), yt = areaTable(src.h, dh, 1 / scale)
  const out = blank(dw, dh), hrow = new Float32Array(dw), acc = new Float32Array(dw)
  let cached = -1
  for (let e = 0; e < yt.d.length; e++) {
    const dy = yt.d[e], sy = yt.s[e], wy = yt.k[e]
    if (sy !== cached) { // each source row feeds at most two output rows
      hrow.fill(0)
      const row = sy * src.w, sd = src.data, xd = xt.d, xs = xt.s, xk = xt.k
      for (let i = 0; i < xd.length; i++) hrow[xd[i]] += f(sd[row + xs[i]] * xk[i])
      cached = sy
    }
    if (e === 0 || yt.d[e - 1] !== dy) for (let x = 0; x < dw; x++) acc[x] = wy * hrow[x]
    else for (let x = 0; x < dw; x++) acc[x] += f(wy * hrow[x])
    if (e === yt.d.length - 1 || yt.d[e + 1] !== dy) {
      const o = dy * dw, od = out.data
      for (let x = 0; x < dw; x++) {
        const v = acc[x]
        let r = Math.round(v)
        if (r - v === 0.5 && (r & 1) !== 0) r-- // cvRound: halves to even
        od[o + x] = r > 255 ? 255 : r
      }
    }
  }
  return out
}

/** OpenCV's shortcut for whole-number factors: plain k×k block averages (rounded half up for 2×2,
 *  through float otherwise), partial blocks at the right and bottom edges averaged over what exists. */
function resizeAreaFast(src: Gray, k: number, dw: number, dh: number): Gray {
  const { w, h, data } = src, out = blank(dw, dh), full = Math.floor(w / k), f = Math.fround, inv = f(1 / (k * k))
  const rhe = (v: number) => { const r = Math.round(v); return r - v === 0.5 && (r & 1) !== 0 ? r - 1 : r }
  for (let dy = 0; dy < dh; dy++) {
    const sy0 = dy * k, rowsFull = sy0 + k <= h
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = dx * k
      let sum = 0, count = 0
      for (let sy = sy0; sy < Math.min(h, sy0 + k); sy++) {
        for (let sx = sx0; sx < Math.min(w, sx0 + k); sx++) { sum += data[sy * w + sx]; count++ }
      }
      out.data[dy * dw + dx] = count === 0 ? 0
        : rowsFull && dx < full ? (k === 2 ? (sum + 2) >> 2 : Math.min(255, rhe(f(sum * inv))))
        : Math.min(255, rhe(f(sum / count)))
    }
  }
  return out
}

/** Which source pixels, with what weight, make up each output pixel (OpenCV's computeResizeAreaTab). */
function areaTable(ssize: number, dsize: number, scale: number) {
  const d: number[] = [], s: number[] = [], k: number[] = []
  for (let dx = 0; dx < dsize; dx++) {
    const f1 = dx * scale, f2 = f1 + scale, cell = Math.min(scale, ssize - f1)
    const s2 = Math.min(Math.floor(f2), ssize - 1)
    const s1 = Math.min(Math.ceil(f1), s2)
    if (s1 - f1 > 1e-3) { d.push(dx); s.push(s1 - 1); k.push((s1 - f1) / cell) }
    for (let sx = s1; sx < s2; sx++) { d.push(dx); s.push(sx); k.push(1 / cell) }
    if (f2 - s2 > 1e-3) { d.push(dx); s.push(s2); k.push(Math.min(f2 - s2, 1, cell) / cell) }
  }
  return { d: Int32Array.from(d), s: Int32Array.from(s), k: Float32Array.from(k) }
}

// ---- Gaussian blur and thresholding -------------------------------------------------------------

const reflect101 = (i: number, n: number) => {
  if (n === 1) return 0
  while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i
  return i
}
const replicate = (i: number, n: number) => (i < 0 ? 0 : i >= n ? n - 1 : i)

/** cv::GaussianBlur(src, (5, 5), 0), bit-exact: OpenCV uses the fixed [1 4 6 4 1]/16 kernel both
 *  ways in 8-bit fixed point, reflect-101 border. */
export function gaussianBlur5(src: Gray): Gray {
  const { w, h, data } = src
  const H = new Uint16Array(w * h), out = blank(w, h)
  for (let y = 0; y < h; y++) {
    const o = y * w
    const p = (x: number) => data[o + reflect101(x, w)]
    for (let x = 0; x < w; x++) {
      if (x === 2 && w > 4) x = w - 2 // the interior is done below without the border lookups
      H[o + x] = p(x - 2) + 4 * (p(x - 1) + p(x + 1)) + 6 * p(x) + p(x + 2)
    }
    for (let i = o + 2; i < o + w - 2; i++) H[i] = data[i - 2] + 4 * (data[i - 1] + data[i + 1]) + 6 * data[i] + data[i + 2]
  }
  for (let y = 0; y < h; y++) {
    const a2 = reflect101(y - 2, h) * w, a1 = reflect101(y - 1, h) * w, o = y * w
    const b1 = reflect101(y + 1, h) * w, b2 = reflect101(y + 2, h) * w
    for (let x = 0; x < w; x++) {
      out.data[o + x] = (H[a2 + x] + 4 * (H[a1 + x] + H[b1 + x]) + 6 * H[o + x] + H[b2 + x] + 128) >> 8
    }
  }
  return out
}

/** cv::adaptiveThreshold(ADAPTIVE_THRESH_GAUSSIAN_C, THRESH_BINARY_INV): ink (255) wherever a pixel
 *  is at least `c` darker than the Gaussian-weighted mean of its block × block neighbourhood
 *  (replicated border, sigma from the block size, mean rounded to 8 bits as OpenCV does).
 *
 *  A 51×51 Gaussian over a whole plan would be the most expensive step of the pipeline, and most of
 *  it wasted: a pixel brighter than 255 - c can never be that much darker than any mean, and on
 *  paper that is nearly every pixel. So the mean is only computed under the dark pixels, the row
 *  pass only where a dark pixel within reach needs it, and windows of plain white paper are skipped. */
export function adaptiveThresholdInv(src: Gray, block: number, c: number): Gray {
  const { w, h, data } = src, delta = Math.floor(c), lim = 255 - delta, out = blank(w, h)
  let dark = 0
  for (let i = 0; i < data.length; i++) if (data[i] <= lim) dark++
  // a photo or a tinted scan: nearly every pixel needs its mean
  if (dark > 0.2 * data.length) return thresholdDense(src, block, delta, out)
  const r = block >> 1, sigma = 0.3 * ((block - 1) * 0.5 - 1) + 0.8
  const g = Float64Array.from({ length: r + 1 }, (_, t) => Math.exp(-(t * t) / (2 * sigma * sigma)))
  const norm = g.reduce((s, v, t) => s + (t ? 2 * v : v), 0)
  for (let t = 0; t <= r; t++) g[t] /= norm // g[t]: weight at distance t
  let white = 255 * g[0]
  for (let t = 1; t <= r; t++) white += g[t] * (255 + 255)

  // which rows hold a dark pixel, and which anything but white paper
  const rowDark = new Uint8Array(h), rowInk = new Uint8Array(h)
  for (let y = 0; y < h; y++) {
    for (let i = y * w, end = i + w; i < end; i++) {
      const v = data[i]
      if (v !== 255) { rowInk[y] = 1; if (v <= lim) { rowDark[y] = 1; break } }
    }
  }
  const H = new Float64Array(w * h), pad = new Int32Array(w + 2 * r), pre = new Int32Array(w + 2 * r + 1)
  const near = new Int32Array(w) // dark pixels within r rows, per column
  let top = 0, bot = -1, total = 0
  const count = (y: number, sign: number) => {
    if (!rowDark[y]) return
    for (let x = 0, o = y * w; x < w; x++) if (data[o + x] <= lim) { near[x] += sign; total += sign }
  }
  for (let y = 0; y < h; y++) {
    while (bot < Math.min(h - 1, y + r)) count(++bot, 1)
    while (top < y - r) count(top++, -1)
    if (total === 0) continue
    const o = y * w
    if (!rowInk[y]) {
      for (let x = 0; x < w; x++) if (near[x] !== 0) H[o + x] = white
      continue
    }
    pad.fill(data[o], 0, r)
    pad.set(data.subarray(o, o + w), r)
    pad.fill(data[o + w - 1], w + r)
    for (let i = 0; i < w + 2 * r; i++) pre[i + 1] = pre[i] + (pad[i] !== 255 ? 1 : 0)
    for (let x = 0; x < w; ) {
      if (near[x] === 0 || pre[x + 2 * r + 1] === pre[x]) {
        if (near[x] !== 0) H[o + x] = white
        x++
        continue
      }
      const s = x
      while (x < w && near[x] !== 0 && pre[x + 2 * r + 1] !== pre[x]) x++
      for (let i = s; i < x; i++) H[o + i] = g[0] * pad[i + r]
      for (let t = 1; t <= r; t++) {
        const q = g[t], lo = r - t, hi = r + t
        for (let i = s; i < x; i++) H[o + i] += q * (pad[i + lo] + pad[i + hi])
      }
    }
  }
  const acc = new Float64Array(w)
  for (let y = 0; y < h; y++) {
    if (!rowDark[y]) continue
    const o = y * w
    for (let x = 0; x < w; ) {
      if (data[o + x] > lim) { x++; continue }
      const s = x
      while (x < w && data[o + x] <= lim) x++
      for (let i = s; i < x; i++) acc[i] = g[0] * H[o + i]
      for (let t = 1; t <= r; t++) {
        const q = g[t], a = replicate(y - t, h) * w, b = replicate(y + t, h) * w
        for (let i = s; i < x; i++) acc[i] += q * (H[a + i] + H[b + i])
      }
      for (let i = s; i < x; i++) if (data[o + i] + delta <= Math.round(acc[i])) out.data[o + i] = 255
    }
  }
  return out
}

/** adaptiveThresholdInv for images where nearly every pixel needs its mean, as on a photographed
 *  plan, and the exact 51×51 sum would cost several hundred milliseconds. The mean is smooth, so it
 *  is computed at half resolution (2×2 average down, bilinear back up) with five box filters in a
 *  row standing in for the Gaussian; the widths are chosen so that the whole chain has OpenCV's
 *  sigma to within 1%. A few tenths of a percent of the ink pixels come out differently. */
function thresholdDense(src: Gray, block: number, delta: number, out: Gray): Gray {
  const { w, h, data } = src, cw = (w + 1) >> 1, ch = (h + 1) >> 1, lim = 255 - delta
  const sigma = 0.3 * ((block - 1) * 0.5 - 1) + 0.8
  // variance per box (k² - 1) / 12 in coarse pixels; going down and back up adds about 0.92 fine px²
  const base = 2 * Math.round((Math.sqrt((12 * (sigma * sigma - 0.92)) / 4 / 5 + 1) - 1) / 2) + 1
  const widths = [base - 2, base - 2, base, base, base].map((k) => Math.max(1, k))
  const R = widths.reduce((t, k) => t + ((k - 1) >> 1), 0), norm = widths.reduce((p, k) => p * k, 1)
  const rows = ch + 2 * R
  let A = new Float32Array(rows * cw), B = new Float32Array(rows * cw)
  let cur = new Float64Array(cw + 2 * R), nxt = new Float64Array(cw + 2 * R)
  for (let cy = 0; cy < ch; cy++) {
    const y0 = 2 * cy * w, y1 = Math.min(h - 1, 2 * cy + 1) * w
    for (let cx = 0; cx < cw; cx++) {
      const x0 = 2 * cx, x1 = Math.min(w - 1, x0 + 1)
      cur[R + cx] = (data[y0 + x0] + data[y0 + x1] + data[y1 + x0] + data[y1 + x1]) * 0.25
    }
    cur.fill(cur[R], 0, R)
    cur.fill(cur[R + cw - 1], R + cw)
    let lo = 0, hi = cw + 2 * R
    for (const k of widths) {
      boxRow(cur, nxt, lo, hi, k)
      lo += (k - 1) >> 1; hi -= (k - 1) >> 1
      const t = cur; cur = nxt; nxt = t
    }
    A.set(cur.subarray(R, R + cw), (cy + R) * cw)
  }
  for (let y = 0; y < R; y++) {
    A.copyWithin(y * cw, R * cw, (R + 1) * cw)
    A.copyWithin((ch + R + y) * cw, (ch + R - 1) * cw, (ch + R) * cw)
  }
  const acc = new Float64Array(cw)
  let lo = 0, hi = rows
  for (const k of widths) {
    boxColumns(A, B, acc, cw, lo, hi, k)
    lo += (k - 1) >> 1; hi -= (k - 1) >> 1
    const t = A; A = B; B = t
  }
  // back up to full resolution, thresholding on the way
  const scale = 1 / (norm * norm), ix0 = new Int32Array(w), ix1 = new Int32Array(w), ax = new Float64Array(w)
  for (let x = 0; x < w; x++) {
    const f = Math.min(cw - 1, Math.max(0, (x - 0.5) / 2))
    ix0[x] = Math.floor(f); ix1[x] = Math.min(cw - 1, ix0[x] + 1); ax[x] = f - ix0[x]
  }
  const row = new Float64Array(cw), od = out.data
  for (let y = 0; y < h; y++) {
    const f = Math.min(ch - 1, Math.max(0, (y - 0.5) / 2)), fy = Math.floor(f), ay = f - fy
    const r0 = (R + fy) * cw, r1 = (R + Math.min(ch - 1, fy + 1)) * cw, o = y * w
    for (let x = 0; x < cw; x++) row[x] = (A[r0 + x] + ay * (A[r1 + x] - A[r0 + x])) * scale
    for (let x = 0; x < w; x++) {
      const v = data[o + x]
      if (v > lim) continue
      const a = row[ix0[x]]
      // round(mean) >= v + delta, without the call
      if (a + ax[x] * (row[ix1[x]] - a) >= v + delta - 0.5) od[o + x] = 255
    }
  }
  return out
}

/** One box filter along a row as a running sum: dst[i] = sum of src[i - r .. i + r], i in [lo + r, hi - r). */
function boxRow(src: Float64Array, dst: Float64Array, lo: number, hi: number, k: number): void {
  const r = (k - 1) >> 1
  let s = 0
  for (let i = lo; i < lo + k; i++) s += src[i]
  dst[lo + r] = s
  for (let i = lo + r + 1; i < hi - r; i++) {
    s += src[i + r] - src[i - r - 1]
    dst[i] = s
  }
}

/** The same down the columns, a whole row of running sums at a time. */
function boxColumns(src: Float32Array, dst: Float32Array, acc: Float64Array, w: number, lo: number, hi: number, k: number): void {
  const r = (k - 1) >> 1
  acc.fill(0)
  for (let y = lo; y < lo + k; y++) for (let x = 0, o = y * w; x < w; x++) acc[x] += src[o + x]
  dst.set(acc, (lo + r) * w)
  for (let y = lo + r + 1; y < hi - r; y++) {
    const a = (y + r) * w, b = (y - r - 1) * w, o = y * w
    for (let x = 0; x < w; x++) {
      const v = acc[x] + src[a + x] - src[b + x]
      acc[x] = v
      dst[o + x] = v
    }
  }
}

// ---- binary morphology ---------------------------------------------------------------------------
// Every mask here is 0/255, so erosion and dilation by a rectangle reduce to run lengths: O(1) per
// pixel whatever the kernel size. The window is OpenCV's: anchor at k/2 (rounded down) for erosion
// and dilation alike, and pixels outside the image never change the result.

/** 32-bit view of a mask, to skip blank or solid stretches four pixels at a time. */
const view32 = (d: Uint8Array) => (d.byteOffset % 4 === 0 ? new Uint32Array(d.buffer, d.byteOffset, d.length >> 2) : null)

/** First index in [i, end) holding a set pixel, or end. */
function nextSet(d: Uint8Array, q: Uint32Array | null, i: number, end: number): number {
  if (q) {
    while (i < end && (i & 3) !== 0) { if (d[i] !== 0) return i; i++ }
    while (i + 4 <= end && q[i >> 2] === 0) i += 4
  }
  while (i < end && d[i] === 0) i++
  return i
}

/** First index in [i, end) holding a clear pixel, or end. */
function nextClear(d: Uint8Array, q: Uint32Array | null, i: number, end: number): number {
  if (q) {
    while (i < end && (i & 3) !== 0) { if (d[i] === 0) return i; i++ }
    while (i + 4 <= end && q[i >> 2] === 0xffffffff) i += 4
  }
  while (i < end && d[i] !== 0) i++
  return i
}

function rowPass(src: Uint8Array, w: number, h: number, k: number, erode: boolean): Uint8Array {
  // along a row the result is just each run of set pixels shrunk or grown by the window
  const out = new Uint8Array(w * h), a = k >> 1, b = k - 1 - a, q = view32(src) // window [x - a, x + b]
  for (let y = 0; y < h; y++) {
    const o = y * w, end = o + w
    for (let i = o; ; ) {
      i = nextSet(src, q, i, end)
      if (i >= end) break
      const s = i - o
      i = nextClear(src, q, i, end)
      const e = i - 1 - o
      const lo = erode ? (s === 0 ? 0 : s + a) : Math.max(0, s - b)
      const hi = erode ? (e === w - 1 ? e : e - b) : Math.min(w - 1, e + a)
      if (lo <= hi) out.fill(255, o + lo, o + hi + 1)
    }
  }
  return out
}

function colPass(src: Uint8Array, w: number, h: number, k: number, erode: boolean): Uint8Array {
  if (k === 3 && h > 1) return colPass3(src, w, h, erode)
  // down a column: erosion holds where the run of set pixels ending at the window's last row reaches
  // its first row; dilation where the last set pixel seen is inside the window
  const out = new Uint8Array(w * h), a = k >> 1, b = k - 1 - a, st = new Int32Array(w)
  if (!erode) st.fill(-1 << 30)
  for (let y = 0, r = -1; y < h; y++) {
    const last = Math.min(h - 1, y + b), first = Math.max(0, y - a), o = y * w
    while (r < last) {
      const q = ++r * w
      if (erode) for (let x = 0; x < w; x++) st[x] = src[q + x] !== 0 ? st[x] + 1 : 0
      else for (let x = 0; x < w; x++) if (src[q + x] !== 0) st[x] = r
    }
    if (erode) {
      const need = last - first + 1
      for (let x = 0; x < w; x++) if (st[x] >= need) out[o + x] = 255
    } else for (let x = 0; x < w; x++) if (st[x] >= first) out[o + x] = 255
  }
  return out
}

/** The common 3-row case: a pixel and its neighbours above and below, AND-ed or OR-ed, a word at a
 *  time when rows are word-aligned. */
function colPass3(src: Uint8Array, w: number, h: number, erode: boolean): Uint8Array {
  const out = new Uint8Array(w * h)
  const sq = w % 4 === 0 ? view32(src) : null, oq = sq && view32(out)
  const [s, d, step, n] = sq && oq ? [sq, oq, w >> 2, (w * h) >> 2] : [src, out, w, w * h]
  const last = n - step
  for (let i = 0; i < n; i++) {
    const up = i >= step ? s[i - step] : erode ? s[i] : 0, down = i < last ? s[i + step] : erode ? s[i] : 0
    d[i] = erode ? up & s[i] & down : up | s[i] | down
  }
  return out
}

function morph(src: Gray, kw: number, kh: number, erode: boolean): Gray {
  let d = src.data
  if (kw > 1) d = rowPass(d, src.w, src.h, kw, erode)
  if (kh > 1) d = colPass(d, src.w, src.h, kh, erode)
  return { w: src.w, h: src.h, data: d === src.data ? d.slice() : d }
}

export const erode = (src: Gray, kw: number, kh: number) => morph(src, kw, kh, true)
export const dilate = (src: Gray, kw: number, kh: number) => morph(src, kw, kh, false)
export const open = (src: Gray, kw: number, kh: number) => dilate(erode(src, kw, kh), kw, kh)
export const close = (src: Gray, kw: number, kh: number) => erode(dilate(src, kw, kh), kw, kh)

/** Four pixels at a time when the buffers allow it. */
function words(n: number, ...arrs: Uint8Array[]): Uint32Array[] | null {
  return n % 4 === 0 && arrs.every((d) => d.byteOffset % 4 === 0)
    ? arrs.map((d) => new Uint32Array(d.buffer, d.byteOffset, n / 4)) : null
}

export function or(a: Gray, b: Gray): Gray {
  const out = blank(a.w, a.h), n = out.data.length, q = words(n, out.data, a.data, b.data)
  if (q) for (let i = 0; i < n / 4; i++) q[0][i] = q[1][i] | q[2][i]
  else for (let i = 0; i < n; i++) out.data[i] = a.data[i] | b.data[i]
  return out
}

export function not(a: Gray): Gray {
  const out = blank(a.w, a.h), n = out.data.length, q = words(n, out.data, a.data)
  if (q) for (let i = 0; i < n / 4; i++) q[0][i] = ~q[1][i]
  else for (let i = 0; i < n; i++) out.data[i] = 255 - a.data[i]
  return out
}

// ---- connected components ----------------------------------------------------------------------

export interface Components {
  /** number of labels, background (0) included, as connectedComponentsWithStats counts them */
  n: number
  /** per label: left, top, width, height, area; label 0 is left at zero */
  stats: Int32Array
  labels?: Int32Array
}

/** Connected components of the non-zero pixels, with bounding boxes and areas.
 *
 *  Works on horizontal runs rather than pixels: plans are made of long strokes, so there are few
 *  runs, and union-find over runs is a single pass. Labels come out in OpenCV's order (raster order
 *  of each component's first pixel for 4-connectivity; of its first 2×2 block for 8-connectivity,
 *  which is how OpenCV's block-based scan meets them) because the stitching downstream depends on it.
 */
export function components(img: Gray, connectivity: 4 | 8, withLabels: true): Required<Components>
export function components(img: Gray, connectivity: 4 | 8, withLabels?: boolean): Components
export function components(img: Gray, connectivity: 4 | 8, withLabels = false): Components {
  const { w, h, data } = img
  let cap = 4096, n = 0
  let rs = new Int32Array(cap), re = new Int32Array(cap), ry = new Int32Array(cap), parent = new Int32Array(cap)
  const grow = () => {
    cap *= 2
    const g = (a: Int32Array) => { const b = new Int32Array(cap); b.set(a); return b }
    rs = g(rs); re = g(re); ry = g(ry); parent = g(parent)
  }
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const d = connectivity === 8 ? 1 : 0, q = view32(data)
  let prev = 0
  for (let y = 0; y < h; y++) {
    const o = y * w, first = n
    for (let i = o, end = o + w; ; ) {
      i = nextSet(data, q, i, end)
      if (i >= end) break
      const s = i - o
      i = nextClear(data, q, i, end)
      if (n === cap) grow()
      rs[n] = s; re[n] = i - 1 - o; ry[n] = y; parent[n] = n
      n++
    }
    // join each run to the runs above it that touch it; the smaller index stays the root
    let j = prev
    for (let i = first; i < n; i++) {
      const s = rs[i] - d, e = re[i] + d
      while (j < first && re[j] < s) j++
      for (let k = j; k < first && rs[k] <= e; k++) {
        const a = find(i), b = find(k)
        if (a < b) parent[b] = a
        else if (b < a) parent[a] = b
      }
    }
    prev = first
  }

  const lab = new Int32Array(n)
  let count = 0
  for (let i = 0; i < n; i++) lab[i] = parent[i] === i ? ++count : lab[find(i)]
  if (connectivity === 8 && count > 1) {
    const bw = (w + 1) >> 1, key = new Float64Array(count + 1).fill(Infinity)
    for (let i = 0; i < n; i++) key[lab[i]] = Math.min(key[lab[i]], (ry[i] >> 1) * bw + (rs[i] >> 1))
    const order = Array.from({ length: count }, (_, i) => i + 1).sort((a, b) => key[a] - key[b])
    const rank = new Int32Array(count + 1)
    order.forEach((l, i) => { rank[l] = i + 1 })
    for (let i = 0; i < n; i++) lab[i] = rank[lab[i]]
  }

  const stats = new Int32Array((count + 1) * 5), right = new Int32Array(count + 1), bottom = new Int32Array(count + 1)
  for (let l = 1; l <= count; l++) { stats[l * 5] = w; stats[l * 5 + 1] = h }
  for (let i = 0; i < n; i++) {
    const b = lab[i] * 5
    if (rs[i] < stats[b]) stats[b] = rs[i]
    if (ry[i] < stats[b + 1]) stats[b + 1] = ry[i]
    if (re[i] > right[lab[i]]) right[lab[i]] = re[i]
    bottom[lab[i]] = ry[i]
    stats[b + 4] += re[i] - rs[i] + 1
  }
  for (let l = 1; l <= count; l++) {
    stats[l * 5 + 2] = right[l] - stats[l * 5] + 1
    stats[l * 5 + 3] = bottom[l] - stats[l * 5 + 1] + 1
  }
  const res: Components = { n: count + 1, stats }
  if (withLabels) {
    const labels = new Int32Array(w * h)
    for (let i = 0; i < n; i++) labels.fill(lab[i], ry[i] * w + rs[i], ry[i] * w + re[i] + 1)
    res.labels = labels
  }
  return res
}

// ---- contours and polygons -----------------------------------------------------------------------

const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, -1, -1, -1, 0, 1, 1, 1]

/** Outer border of the component `label` that starts at its first pixel in raster order, as
 *  findContours(RETR_EXTERNAL, CHAIN_APPROX_SIMPLE) returns it: same start, same (counter-clockwise
 *  on screen) direction, only the corners where the direction changes. Flat [x0, y0, x1, y1, ...]. */
export function traceOuter(labels: Int32Array, w: number, h: number, label: number, x0: number, y0: number): number[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === label
  // Suzuki–Abe border following, ported from OpenCV's icvFetchContour
  let s = 4
  do s = (s - 1) & 7
  while (!on(x0 + DX[s], y0 + DY[s]) && s !== 4)
  if (s === 4) return [x0, y0] // a single pixel
  const x1 = x0 + DX[s], y1 = y0 + DY[s]
  const out: number[] = []
  let x3 = x0, y3 = y0, prev = s ^ 4
  for (;;) {
    let x4 = x3, y4 = y3
    for (let k = s + 1; k <= s + 8; k++) {
      const dir = k & 7
      x4 = x3 + DX[dir]; y4 = y3 + DY[dir]
      if (on(x4, y4)) { s = dir; break }
    }
    if (s !== prev) { out.push(x3, y3); prev = s }
    if (x4 === x0 && y4 === y0 && x3 === x1 && y3 === y1) break
    x3 = x4; y3 = y4
    s = (s + 4) & 7
  }
  return out
}

/** cv::approxPolyDP, ported line for line: the split order and the final clean-up decide which
 *  corners survive, and the room outlines downstream should match the backend's. Flat in and out. */
export function approxPolyDP(src: ArrayLike<number>, epsilon: number, closed: boolean): number[] {
  const count = src.length >> 1
  if (count === 0) return []
  const X = (i: number) => src[2 * i], Y = (i: number) => src[2 * i + 1]
  const eps = epsilon * epsilon
  const dst: number[] = []
  const stack: number[] = []
  let isClosed = closed, initIters = 3, le = false
  let sliceS = 0, sliceE = 0, rightS = 0, rightE = 0, pos = 0
  let sx = -1000000, sy = -1000000

  if (!isClosed) {
    rightS = count
    if (X(count - 1) !== X(0) || Y(count - 1) !== Y(0)) { sliceS = 0; sliceE = count - 1; stack.push(sliceS, sliceE) }
    else { isClosed = true; initIters = 1 }
  }
  if (isClosed) {
    // 1. find two roughly opposite points to split the closed curve at
    rightS = 0
    for (let i = 0; i < initIters; i++) {
      let maxDist = 0
      pos = (pos + rightS) % count
      sx = X(pos); sy = Y(pos)
      if (++pos >= count) pos = 0
      for (let j = 1; j < count; j++) {
        const dx = X(pos) - sx, dy = Y(pos) - sy
        if (++pos >= count) pos = 0
        const dist = dx * dx + dy * dy
        if (dist > maxDist) { maxDist = dist; rightS = j }
      }
      le = maxDist <= eps
    }
    if (!le) {
      rightE = sliceS = pos % count
      sliceE = rightS = (rightS + sliceS) % count
      stack.push(rightS, rightE, sliceS, sliceE)
    } else dst.push(sx, sy)
  }
  // 2. split each slice at its farthest point until every point is within epsilon of its chord
  while (stack.length) {
    sliceE = stack.pop()!; sliceS = stack.pop()!
    const ex = X(sliceE), ey = Y(sliceE)
    pos = sliceS
    sx = X(pos); sy = Y(pos)
    if (++pos >= count) pos = 0
    if (pos !== sliceE) {
      let maxDist = 0
      const dx = ex - sx, dy = ey - sy
      while (pos !== sliceE) {
        const dist = Math.abs((Y(pos) - sy) * dx - (X(pos) - sx) * dy)
        if (++pos >= count) pos = 0
        if (dist > maxDist) { maxDist = dist; rightS = (pos + count - 1) % count }
      }
      le = maxDist * maxDist <= eps * (dx * dx + dy * dy)
    } else le = true
    if (le) dst.push(sx, sy)
    else {
      rightE = sliceE
      sliceE = rightS
      stack.push(rightS, rightE, sliceS, sliceE)
    }
  }
  if (!isClosed) dst.push(X(count - 1), Y(count - 1))

  // 3. drop points that sit on an (almost) straight diagonal run
  const n = dst.length >> 1
  let newCount = n
  const read = (p: number): [number, number, number] => [dst[2 * p], dst[2 * p + 1], p + 1 >= n ? 0 : p + 1]
  let rp = closed ? n - 1 : 0
  let [ax, ay, next] = read(rp)
  rp = next
  let wpos = rp
  let [px, py, next2] = read(rp)
  rp = next2
  const open = closed ? 0 : 1
  for (let i = open; i < n - open && newCount > 2; i++) {
    const [bx, by, nx] = read(rp)
    rp = nx
    const dx = bx - ax, dy = by - ay
    const dist = Math.abs((px - ax) * dy - (py - ay) * dx)
    const inner = (px - ax) * (bx - px) + (py - ay) * (by - py)
    if (dist * dist <= 0.5 * eps * (dx * dx + dy * dy) && dx !== 0 && dy !== 0 && inner >= 0) {
      newCount--
      dst[2 * wpos] = ax = bx; dst[2 * wpos + 1] = ay = by
      if (++wpos >= n) wpos = 0
      const r = read(rp)
      px = r[0]; py = r[1]; rp = r[2]
      i++
      continue
    }
    dst[2 * wpos] = ax = px; dst[2 * wpos + 1] = ay = py
    if (++wpos >= n) wpos = 0
    px = bx; py = by
  }
  if (!closed) { dst[2 * wpos] = px; dst[2 * wpos + 1] = py }
  return dst.slice(0, 2 * newCount)
}

// ---- drawing -------------------------------------------------------------------------------------

/** cv::line with thickness >= 2: a rectangle ceil(t/2) either side of the segment with round caps of
 *  the same radius, i.e. every pixel within that distance of it (exact for axis-aligned walls). */
export function drawLine(img: Gray, x0: number, y0: number, x1: number, y1: number, value: number, thickness: number): void {
  const r = thickness <= 1 ? 0.5 : (thickness + (thickness & 1)) / 2
  const r2 = r * r, dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy
  const xa = Math.max(0, Math.floor(Math.min(x0, x1) - r)), xb = Math.min(img.w - 1, Math.ceil(Math.max(x0, x1) + r))
  const ya = Math.max(0, Math.floor(Math.min(y0, y1) - r)), yb = Math.min(img.h - 1, Math.ceil(Math.max(y0, y1) + r))
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      let t = len2 > 0 ? ((x - x0) * dx + (y - y0) * dy) / len2 : 0
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const ex = x - x0 - t * dx, ey = y - y0 - t * dy
      if (ex * ex + ey * ey <= r2) img.data[y * img.w + x] = value
    }
  }
}

// ---- rotation ------------------------------------------------------------------------------------

/** 2×3 affine matrix, row-major: [a, b, c, d, e, f] maps (x, y) to (ax + by + c, dx + ey + f). */
export type Affine = [number, number, number, number, number, number]

/** cv::getRotationMatrix2D: rotate by `deg` about (cx, cy), anticlockwise as displayed. */
export function rotationMatrix(cx: number, cy: number, deg: number): Affine {
  const a = (deg * Math.PI) / 180, al = Math.cos(a), be = Math.sin(a)
  return [al, be, (1 - al) * cx - be * cy, -be, al, be * cx + (1 - al) * cy]
}

export function invertAffine(m: Affine): Affine {
  let d = m[0] * m[4] - m[1] * m[3]
  d = d !== 0 ? 1 / d : 0
  const a11 = m[4] * d, a22 = m[0] * d, a12 = -m[1] * d, a21 = -m[3] * d
  return [a11, a12, -a11 * m[2] - a12 * m[5], a21, a22, -a21 * m[2] - a22 * m[5]]
}

/** cv::warpAffine(INTER_LINEAR, BORDER_REPLICATE) as OpenCV 5 computes it: float32 source
 *  coordinates and fused multiply-adds, rounded to nearest even. */
export function warpAffine(src: Gray, m: Affine): Gray {
  const { w, h, data } = src, f = Math.fround, out = blank(w, h)
  const [m0, m1, m2, m3, m4, m5] = invertAffine(m).map(f)
  for (let y = 0; y < h; y++) {
    const rx = f(f(m1 * y) + m2), ry = f(f(m4 * y) + m5), o = y * w
    for (let x = 0; x < w; x++) {
      // a float32 times a small integer is exact in a double, so one fround is one fused rounding
      const sx = f(m0 * x + rx), sy = f(m3 * x + ry)
      const ix = Math.floor(sx), iy = Math.floor(sy), ax = sx - ix, ay = sy - iy
      let p00, p01, p10, p11
      if (ix >= 0 && iy >= 0 && ix < w - 1 && iy < h - 1) {
        const i = iy * w + ix
        p00 = data[i]; p01 = data[i + 1]; p10 = data[i + w]; p11 = data[i + w + 1]
      } else {
        const xa = ix < 0 ? 0 : ix >= w ? w - 1 : ix, xb = ix + 1 < 0 ? 0 : ix + 1 >= w ? w - 1 : ix + 1
        const ya = (iy < 0 ? 0 : iy >= h ? h - 1 : iy) * w, yb = (iy + 1 < 0 ? 0 : iy + 1 >= h ? h - 1 : iy + 1) * w
        p00 = data[ya + xa]; p01 = data[ya + xb]; p10 = data[yb + xa]; p11 = data[yb + xb]
      }
      if (p00 === p01 && p00 === p10 && p00 === p11) { out.data[o + x] = p00; continue } // plain paper
      const v0 = f(ax * (p01 - p00) + p00), v1 = f(ax * (p11 - p10) + p10)
      const v = f(ay * f(v1 - v0) + v0)
      let r = Math.round(v)
      if (r - v === 0.5 && (r & 1) !== 0) r--
      out.data[o + x] = r < 0 ? 0 : r > 255 ? 255 : r
    }
  }
  return out
}

// ---- deskew --------------------------------------------------------------------------------------

/** Dominant deviation of the strokes from horizontal/vertical, in degrees, within ±8°.
 *
 *  The backend asks Hough for long segments and takes their median angle. A projection profile
 *  answers the same question more cheaply: rotate the ink by a trial angle and bin it by row and by
 *  column; when the walls line up with the axes their pixels pile into few bins and the sum of
 *  squared bin counts peaks. Rows and columns together make the answer modulo 90°. */
export function deskewAngle(bw: Gray): number {
  const { w, h, data } = bw
  let n = 0
  for (let i = 0; i < data.length; i++) if (data[i] !== 0) n++
  if (n === 0) return 0
  const xs = new Int32Array(n), ys = new Int32Array(n), cx = w >> 1, cy = h >> 1
  n = 0
  for (let y = 0; y < h; y++) {
    const o = y * w
    for (let x = 0; x < w; x++) if (data[o + x] !== 0) { xs[n] = x - cx; ys[n] = y - cy; n++ }
  }
  const off = Math.ceil(Math.hypot(w, h) / 2) + 2, bins = 2 * off + 1
  const rows = new Int32Array(bins), cols = new Int32Array(bins)

  const profile = (deg: number, step: number) => {
    const a = (deg * Math.PI) / 180, c = Math.round(Math.cos(a) * 65536), s = Math.round(Math.sin(a) * 65536)
    rows.fill(0); cols.fill(0)
    for (let i = 0; i < n; i += step) {
      const x = xs[i], y = ys[i]
      rows[((y * c - x * s) >> 16) + off]++
      cols[((x * c + y * s) >> 16) + off]++
    }
  }
  const score = (deg: number, step: number) => {
    profile(deg, step)
    let sum = 0
    for (let i = 0; i < bins; i++) sum += rows[i] * rows[i] + cols[i] * cols[i]
    return sum
  }
  // coarse to fine, each round on more of the ink; ties go to the smaller angle
  const sample = (most: number) => Math.max(1, Math.ceil(n / most))
  let best = 0
  for (const [span, by, step] of [[8, 0.5, sample(40000)], [0.5, 0.1, sample(80000)], [0.1, 0.02, sample(200000)]]) {
    const lo = Math.max(-8, best - span), hi = Math.min(8, best + span)
    let top = best, topScore = -1
    for (let k = 0; lo + k * by <= hi + 1e-9; k++) {
      const a = Math.round((lo + k * by) * 1000) / 1000, sc = score(a, step)
      if (sc > topScore || (sc === topScore && Math.abs(a) < Math.abs(top))) { top = a; topScore = sc }
    }
    best = top
  }
  // a parabola through the peak for the last bit of precision
  const fine = sample(200000), s0 = score(best - 0.02, fine), s1 = score(best, fine), s2 = score(best + 0.02, fine)
  const den = s0 - 2 * s1 + s2
  const angle = den < 0 ? best + (0.01 * (s0 - s2)) / den : best

  // like the backend's "at least 8 long segments": without long strokes there is nothing to square up
  profile(angle, 1)
  const minLen = Math.max(60, Math.floor(w / 12))
  let long = 0
  for (let i = 0; i < bins; i++) long += (rows[i] >= minLen ? 1 : 0) + (cols[i] >= minLen ? 1 : 0)
  return long < 8 ? 0 : angle + 0 // no -0
}

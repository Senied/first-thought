// The search. The same language model, the same weights and the same order as in the iPhone app.
// Everything is worked out on this device.

// ---- Small numbers ----

const half = (() => {
  // Every 16-bit number and its value, worked out once.
  let t
  return () => {
    if (t) return t
    t = new Float32Array(65536)
    for (let h = 0; h < 65536; h++) {
      const s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, f = h & 1023
      t[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15)
    }
    return t
  }
})()

/** Turns 16-bit numbers into ordinary ones. */
export function halves(buffer, at, n) {
  const t = half(), src = new Uint16Array(buffer.slice(at, at + n * 2)), out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = t[src[i]]
  return out
}

export function unit(v) {
  let s = 0
  for (const x of v) s += x * x
  const l = Math.sqrt(s)
  return l > 0 ? v.map(x => x / l) : v
}

export function dot(a, b, oa = 0, ob = 0, n = b.length) {
  let s = 0
  for (let i = 0; i < n; i++) s += a[oa + i] * b[ob + i]
  return s
}

const erf = x => {
  const a = Math.abs(x), t = 1 / (1 + 0.3275911 * a)
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a)
  return x < 0 ? -y : y
}

// ---- The language model ----

const PAGE = 65536, LONGEST = 256

export class Encoder {
  /** `file` is encoder.bin, `kernel` the bytes of kernel.wasm. Without the kernel it works too, only slower. */
  static async open(file, kernel) {
    const e = new Encoder(file)
    try { if (kernel) await e.speed(kernel) } catch { e.fast = null }
    if (!e.fast) e.plain()
    e.file = null
    return e
  }

  constructor(file) {
    const v = new DataView(file)
    if (file.byteLength < 40 || String.fromCharCode(...new Uint8Array(file, 0, 4)) !== 'FTE3') throw new Error('not the language model')
    let at = 4
    const u32 = () => { at += 4; return v.getUint32(at - 4, true) }, align = () => { at += (16 - at % 16) % 16 }
    const list = n => { at += n * 2; return halves(file, at - n * 2, n) }
    const [count, dim, depth, heads, wide, longest, bits, words] = Array.from({ length: 8 }, u32)
    this.unknown = v.getFloat32(at, true) - 10; at += 4
    this.dim = dim; this.heads = heads; this.wide = wide; this.longest = Math.min(longest, LONGEST); this.bits = bits; this.words = words
    const start = at
    at += words * 4
    const letters = u32()
    at += words * 8
    this.starts = new Uint32Array(file.slice(start, start + (words + 1) * 4))
    this.ids = new Uint32Array(file.slice(start + (words + 1) * 4, start + (2 * words + 1) * 4))
    this.scores = new Float32Array(file.slice(start + (2 * words + 1) * 4, start + (3 * words + 1) * 4))
    this.letters = new Uint8Array(file.slice(at, at + letters)); at += letters
    align()
    this.scale = new Float32Array(file.slice(at, at + count * 4)); at += count * 4; align()
    this.table = new Uint8Array(file.slice(at, at + count * dim * bits / 8)); at += count * dim * bits / 8; align()
    this.positions = list(longest * dim)
    const norm = () => ({ g: list(dim), b: list(dim) })
    const dense = (rows, cols) => { const d = { at, rows, cols }; at += rows * 4 + rows * cols; d.b = list(rows); return d }
    this.first = norm()
    this.layers = Array.from({ length: depth }, () => ({ q: dense(dim, dim), k: dense(dim, dim), v: dense(dim, dim), o: dense(dim, dim), n1: norm(), up: dense(wide, dim), down: dense(dim, wide), n2: norm() }))
    if (at !== file.byteLength) throw new Error('the language model is not complete')
    this.file = file
  }

  get tables() { return this.layers.flatMap(l => [l.q, l.k, l.v, l.o, l.up, l.down]) }

  /** The stored 8-bit numbers of one table as ordinary ones. */
  unpack(d, out) {
    const s = new Float32Array(this.file.slice(d.at, d.at + d.rows * 4)), w = new Int8Array(this.file, d.at + d.rows * 4, d.rows * d.cols)
    for (let r = 0, i = 0; r < d.rows; r++) for (let c = 0; c < d.cols; c++, i++) out[i] = w[i] * s[r]
  }

  plain() { for (const d of this.tables) { d.w = new Float32Array(d.rows * d.cols); this.unpack(d, d.w) } }

  async speed(kernel) {
    const all = this.tables.reduce((n, d) => n + d.rows * d.cols, 0) * 4, room = LONGEST * this.wide * 4
    const memory = new WebAssembly.Memory({ initial: Math.ceil((all + 2 * room) / PAGE) + 1 })
    const { instance } = await WebAssembly.instantiate(kernel, { e: { m: memory } })
    let at = 2 * room
    for (const d of this.tables) { d.p = at; this.unpack(d, new Float32Array(memory.buffer, at, d.rows * d.cols)); at += d.rows * d.cols * 4 }
    this.fast = { mul: instance.exports.mul, in: new Float32Array(memory.buffer, 0, room / 4), out: new Float32Array(memory.buffer, room, room / 4), outAt: room }
  }

  apply(d, x, n) {
    const size = n * d.rows, f = this.fast, out = f ? f.out : new Float32Array(size)
    for (let r = 0; r < n; r++) out.set(d.b, r * d.rows)
    if (f) { f.in.set(x); f.mul(0, d.p, f.outAt, n, d.rows, d.cols); return f.out.slice(0, size) }
    for (let r = 0; r < n; r++) for (let j = 0; j < d.rows; j++) {
      let s = 0
      for (let i = 0, a = r * d.cols, b = j * d.cols; i < d.cols; i++) s += x[a + i] * d.w[b + i]
      out[r * d.rows + j] += s
    }
    return out
  }

  /** Best way to cut a text into known pieces. */
  tokens(text) {
    const flat = text.normalize('NFKC').split(/\s+/u).filter(Boolean).join('\u2581')
    const s = new TextEncoder().encode('\u2581' + flat), n = s.length, { starts, letters, scores, ids } = this
    const best = new Float32Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), id = new Int32Array(n + 1).fill(3)
    best[0] = 0
    const first = (lo, hi, place, b) => {
      while (lo < hi) {
        const mid = (lo + hi) >> 1, o = starts[mid] + place
        if ((o < starts[mid + 1] ? letters[o] : -1) < b) lo = mid + 1; else hi = mid
      }
      return lo
    }
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue
      const one = s[i] < 0x80 ? 1 : s[i] < 0xe0 ? 2 : s[i] < 0xf0 ? 3 : 4
      let lo = 0, hi = this.words, single = false
      for (let j = i; j < n; j++) {
        lo = first(lo, hi, j - i, s[j]); hi = first(lo, hi, j - i, s[j] + 1)
        if (lo === hi) break
        if (starts[lo + 1] - starts[lo] !== j - i + 1) continue
        if (j - i + 1 === one) single = true
        const v = Math.fround(best[i] + scores[lo])
        if (v > best[j + 1]) { best[j + 1] = v; from[j + 1] = i; id[j + 1] = ids[lo] }
      }
      const next = i + one
      if (!single && Math.fround(best[i] + this.unknown) > best[next]) { best[next] = best[i] + this.unknown; from[next] = i; id[next] = 3 }
    }
    const out = []
    for (let p = n; p > 0; p = from[p]) if (!(id[p] === 3 && out.at(-1) === 3)) out.push(id[p])
    return [0, ...out.reverse().slice(0, this.longest - 2), 2]
  }

  vector(text) {
    const ids = this.tokens(text), n = ids.length, d = this.dim, h = d / this.heads
    let x = new Float32Array(n * d)
    ids.forEach((id, r) => {
      const s = this.scale[id], at = id * d * this.bits / 8
      for (let c = 0; c < d; c++) {
        const v = this.bits === 8 ? this.table[at + c] << 24 >> 24 : (c & 1 ? this.table[at + (c >> 1)] >> 4 : this.table[at + (c >> 1)] & 15) - 8
        x[r * d + c] = v * s + this.positions[r * d + c]
      }
    })
    this.normalize(x, this.first, n)
    const scale = 1 / Math.sqrt(h), a = new Float32Array(n)
    for (const l of this.layers) {
      const q = this.apply(l.q, x, n), k = this.apply(l.k, x, n), v = this.apply(l.v, x, n), mixed = new Float32Array(n * d)
      for (let o = 0; o < d; o += h) for (let r = 0; r < n; r++) {
        let top = -Infinity, sum = 0
        for (let i = 0; i < n; i++) { a[i] = scale * dot(q, k, r * d + o, i * d + o, h); if (a[i] > top) top = a[i] }
        for (let i = 0; i < n; i++) { a[i] = Math.exp(a[i] - top); sum += a[i] }
        for (let i = 0; i < n; i++) { const w = a[i] / sum; for (let c = 0, m = r * d + o, y = i * d + o; c < h; c++) mixed[m + c] += w * v[y + c] }
      }
      const o = this.apply(l.o, mixed, n)
      for (let i = 0; i < x.length; i++) x[i] += o[i]
      this.normalize(x, l.n1, n)
      const wide = this.apply(l.up, x, n)
      for (let i = 0; i < wide.length; i++) wide[i] = 0.5 * wide[i] * (1 + erf(wide[i] * 0.70710678))
      const down = this.apply(l.down, wide, n)
      for (let i = 0; i < x.length; i++) x[i] += down[i]
      this.normalize(x, l.n2, n)
    }
    const mean = new Float32Array(d)
    for (let r = 0; r < n; r++) for (let c = 0; c < d; c++) mean[c] += x[r * d + c]
    return unit(mean)
  }

  normalize(x, norm, n) {
    const d = this.dim
    for (let r = 0, o = 0; r < n; r++, o += d) {
      let mean = 0, variance = 0
      for (let c = 0; c < d; c++) mean += x[o + c]
      mean /= d
      for (let c = 0; c < d; c++) { const t = x[o + c] - mean; variance += t * t }
      const k = 1 / Math.sqrt(variance / d + 1e-12)
      for (let c = 0; c < d; c++) x[o + c] = (x[o + c] - mean) * k * norm.g[c] + norm.b[c]
    }
  }
}

// ---- Shared rare words ----

const COMMON = new Set('the a an and or of to in for is it that this with on as are be by from at we you i not but which if so can have has was will do our their its into than then they how what when der die das und ist ein eine nicht ich mit von zu auf den dem wie che di il la un la per non con del'.split(' '))
const ENDINGS = ['ations', 'ation', 'ings', 'ing', 'ies', 'ed', 'es', 's']

export function stems(text) {
  const out = []
  for (const [w] of text.toLowerCase().matchAll(/[\p{Alphabetic}\p{N}][\p{Alphabetic}\p{N}\p{M}]*/gu)) {
    const count = [...w.normalize('NFC')].length
    if (count < 3 || COMMON.has(w)) continue
    const end = ENDINGS.find(e => count > e.length + 3 && w.endsWith(e))
    out.push(end ? w.slice(0, -end.length) : w)
  }
  return out
}

const tally = list => { const m = new Map(); for (const w of list) m.set(w, (m.get(w) ?? 0) + 1); return m }

export class Words {
  constructor(ideas, other = {}) {
    const docs = ideas.map(i => stems([i.title, i.title, i.text, i.quote ?? '', i.name, i.name, i.gist, ...(other[i.id] ?? [])].join(' ')))
    this.tf = docs.map(tally)
    this.length = docs.map(d => d.length)
    this.average = Math.max(1, this.length.reduce((a, b) => a + b, 0) / Math.max(1, docs.length))
    const df = new Map(), n = docs.length
    for (const t of this.tf) for (const w of t.keys()) df.set(w, (df.get(w) ?? 0) + 1)
    this.idf = new Map([...df].map(([w, c]) => [w, Math.log(1 + (n - c + 0.5) / (c + 0.5))]))
    this.unseen = Math.log(1 + n / 0.5)
  }
  weight(w) { return this.idf.get(w) ?? this.unseen }
  most(q) { let s = 0; for (const w of q) s += this.weight(w); return s * 2.2 }
  sum(q, counts, length) {
    const norm = 1.2 * (0.25 + 0.75 * length / this.average)
    let s = 0
    for (const w of q) { const f = counts.get(w); if (f) s += this.weight(w) * f * 2.2 / (f + norm) }
    return s
  }
  scores(text) { const q = new Set(stems(text)), most = this.most(q); return this.tf.map((t, i) => most > 0 ? this.sum(q, t, this.length[i]) / most : 0) }
  score(counts, text) { const q = new Set(stems(text)), most = this.most(q); return most > 0 ? this.sum(q, counts, this.average) / most : 0 }
}

// ---- The closest earlier ideas ----

const WORDS = 0.5, QUOTE = 0.2, OTHER = 0.6, FAIR = 1.2, FLOOR = 0.25, SURE = 0.30

export class Matcher {
  /**
   * `ideas` oldest first. `pack` holds what came with the notes file: the ids in their order, three rows for each note and one row for how it sounds in other words.
   * `average` holds the average note and the average spoken sentence. `brought` holds two rows for each note from another app.
   */
  constructor({ ideas, words, encoder, average, pack, brought }) {
    const d = encoder.dim, n = ideas.length, place = new Map((pack?.ids ?? []).map((id, i) => [id, i]))
    const all = new Float32Array(n * 3 * d), others = new Float32Array(n * d)
    ideas.forEach((idea, i) => {
      const p = place.get(idea.id), v = brought?.get(idea.id)
      if (p !== undefined) { all.set(pack.vectors.subarray(3 * p * d, (3 * p + 3) * d), 3 * i * d); if (pack.other) others.set(pack.other.subarray(p * d, (p + 1) * d), i * d) }
      else if (v?.length === 2 * d) all.set(v, 3 * i * d)
    })
    const some = (a, o) => { for (let c = 0; c < d; c++) if (a[o + c] !== 0) return true; return false }
    const has = Array.from({ length: n * 3 }, (_, r) => some(all, r * d))
    let mean = average.subarray(0, d)
    if (n >= 30) {
      const count = has.filter(Boolean).length
      mean = new Float64Array(d)
      has.forEach((h, r) => { if (h) for (let c = 0; c < d; c++) mean[c] += all[r * d + c] / count })
    }
    has.forEach((h, r) => {
      if (!h) return
      let s = 0
      for (let c = 0; c < d; c++) { all[r * d + c] -= mean[c]; s += all[r * d + c] ** 2 }
      s = Math.sqrt(s) || 1
      for (let c = 0; c < d; c++) all[r * d + c] /= s
    })
    Object.assign(this, { ideas, words, encoder, dim: d, rows: all, other: others, spoken: average.subarray(d, 2 * d), hasQuote: ideas.map((_, i) => has[3 * i + 2]), hasOther: ideas.map((_, i) => some(others, i * d)) })
  }

  static rows(i, encoder) {
    const a = encoder.vector(`passage: ${i.name}. ${i.gist}`), b = encoder.vector(`passage: ${i.text}`), out = new Float32Array(a.length * 2)
    out.set(a); out.set(b, a.length)
    return out
  }

  question(text) { const v = this.encoder.vector(`query: ${text}`); return unit(v.map((x, i) => x - this.spoken[i])) }

  /** `mine`: your own words, as { id, text, row }. */
  closest(text, mine, keep) {
    const q = this.question(text), s = this.similarity(q), w = this.words.scores(text), d = this.dim
    const score = this.ideas.map((_, i) => (this.hasOther[i] ? this.blend(s, i) * (1 - OTHER) + dot(this.other, q, i * d, 0, d) * OTHER : this.blend(s, i) * FAIR) + WORDS * w[i])
    const best = new Map()
    for (const o of mine) best.set(o.id, Math.max(best.get(o.id) ?? -1, dot(o.row, q) + WORDS * this.words.score(tally(stems(o.text)), text)))
    const own = [...best].filter(([, v]) => v >= FLOOR).sort((a, b) => b[1] - a[1])
    return { own: own.map(([k]) => k), sure: own.filter(([, v]) => v >= SURE).map(([k]) => k), notes: order(score).slice(0, keep).map(i => this.ideas[i].id) }
  }

  neighbors(id, keep) {
    const i = this.ideas.findIndex(x => x.id === id), d = this.dim
    if (i < 0) return []
    const s = this.similarity(this.rows.subarray(3 * i * d, (3 * i + 1) * d))
    return order(this.ideas.map((_, j) => this.blend(s, j))).filter(j => j !== i).slice(0, keep).map(j => this.ideas[j].id)
  }

  /** Notes from different months that may be the same idea, the closest first. */
  pairs(days = 60, keep = 60) {
    const all = this.ideas, n = all.length, d = this.dim, floor = n < 30 ? 1.1 : 0.6, found = [], on = all.map(i => Date.parse(i.date + 'T12:00:00Z') / 864e5)
    for (let i = 0; i < n; i++) {
      if (all[i].quiet) continue
      for (let j = i + 1; j < n; j++) {
        if (all[j].quiet || on[j] - on[i] < days) continue
        const s = dot(this.rows, this.rows, 3 * i * d, 3 * j * d, 2 * d)
        if (s <= floor || (all[i].state === 'closed' && all[j].state === 'closed') || (all[i].twins ?? []).includes(all[j].id)) continue
        found.push([s / 2 + 0.01 * Math.min(6, (on[j] - on[i]) / 365), i, j])
      }
    }
    const used = new Set(), out = []
    for (const [, i, j] of found.sort((a, b) => b[0] - a[0])) {
      if (out.length >= keep) break
      if (used.has(i) || used.has(j)) continue
      used.add(i).add(j); out.push([all[i].id, all[j].id])
    }
    return out
  }

  similarity(q) { const d = this.dim, s = new Float32Array(this.ideas.length * 3); for (let r = 0; r < s.length; r++) s[r] = dot(this.rows, q, r * d, 0, d); return s }
  blend(s, i) { const both = (s[3 * i] + s[3 * i + 1]) / 2; return this.hasQuote[i] ? both * (1 - QUOTE) + s[3 * i + 2] * QUOTE : both }
}

const order = score => score.map((_, i) => i).sort((a, b) => score[b] - score[a])

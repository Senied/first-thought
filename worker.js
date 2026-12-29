// The search works here, beside the page, so the page never waits for it.
import { Encoder, Matcher, Words } from './search.js'
import { mark } from './core.js'
import * as store from './store.js'

// Changes with the language model, so old rows are never mixed with new ones.
const MODEL = 'e5-small-46', SIZE = 45591696
let encoder, words, matcher, ideas = [], pack, packed = new Set(), average, brought = new Map(), rows, fresh = new Map(), loading

const numbers = async (name, make) => make(await (await fetch(name)).arrayBuffer())

/** The language model is large, so its loading is shown. It comes once and is kept for later, also without internet. */
async function model() {
  const shelf = await self.caches?.open('model-' + MODEL).catch(() => null), hit = await shelf?.match('encoder.bin'), r = hit ?? await fetch('encoder.bin')
  if (!r.ok) throw new Error('model ' + r.status)
  const all = new Uint8Array(SIZE), from = r.body.getReader()
  let at = 0, told = 0
  for (;;) {
    const { done, value } = await from.read()
    if (done) break
    if (at + value.length > SIZE) throw new Error('model too long')
    all.set(value, at); at += value.length
    if (at - told > 1e6) { told = at; postMessage({ loading: at / SIZE }) }
  }
  if (at !== SIZE) { if (hit) await shelf.delete('encoder.bin'); throw new Error('model cut off') }
  // Only a complete file is kept.
  if (!hit) await shelf?.put('encoder.bin', new Response(new Blob([all]))).catch(() => {})
  return Encoder.open(all.buffer, await numbers('kernel.wasm', b => b).catch(() => null))
}

const row = name => rows.get(name)
async function keep() { const now = [...fresh]; fresh = new Map(); if (now.length) await store.putAll('rows', now).catch(() => {}) }

const jobs = {
  /** The word search is ready at once. */
  words(m) { ideas = m.ideas; pack = m.pack; packed = new Set(pack?.ids); words = new Words(ideas, pack?.words); matcher = null },

  /** Loads the language model and prepares the search by meaning. */
  async meaning() {
    loading ??= (async () => {
      // The small file first: when it is missing, the large one does not go on loading for nothing.
      average = await numbers('average.bin', b => new Float32Array(b)); encoder = await model()
      rows = await store.all('rows').catch(() => new Map())
      if (rows.get('model') !== MODEL) { rows = new Map(); fresh.set('model', MODEL) }
    })()
    try { await loading } catch (e) { loading = null; throw e }
    match()
  },

  /** Works out what the search needs for every note that did not come with a notes file, and tells how far it is. */
  async prepare() {
    const left = ideas.filter(i => !packed.has(i.id) && !row(i.id))
    let last = performance.now()
    for (const [n, i] of left.entries()) {
      const v = Matcher.rows(i, encoder)
      rows.set(i.id, v); fresh.set(i.id, v)
      if (performance.now() - last > 150) { last = performance.now(); postMessage({ preparing: (n + 1) / left.length }); if (fresh.size >= 40) await keep(); await new Promise(f => setTimeout(f)) }
    }
    await keep()
    if (left.length) match()
  },

  near({ text, mine, keep: n }) {
    if (!matcher) {
      const s = words?.scores(text) ?? []
      return { own: [], sure: [], notes: s.map((_, i) => i).filter(i => s[i] > 0).sort((a, b) => s[b] - s[a]).slice(0, n).map(i => ideas[i].id) }
    }
    const own = mine.map(o => {
      const name = mark(o.text)
      if (!row(name)) { const v = matcher.question(o.text); rows.set(name, v); fresh.set(name, v) }
      return { ...o, row: row(name) }
    })
    keep()
    return matcher.closest(text, own, n)
  },

  neighbors({ id, keep }) { return matcher?.neighbors(id, keep) ?? [] },
  pairs() { return matcher?.pairs() ?? [] },
}

function match() {
  for (const i of ideas) if (!packed.has(i.id) && row(i.id)) brought.set(i.id, row(i.id))
  matcher = new Matcher({ ideas, words, encoder, average, pack, brought })
}

let line = Promise.resolve()
onmessage = ({ data: { id, job, with: w } }) => {
  // One after the other, except the loading of the model and a search, so a search never waits for the notes being prepared.
  const run = async () => { try { postMessage({ id, ok: await jobs[job](w ?? {}) }) } catch (e) { postMessage({ id, error: String(e?.message ?? e) }) } }
  if ((job === 'meaning' && !encoder) || job === 'near' || job === 'neighbors') run(); else line = line.then(run)
}

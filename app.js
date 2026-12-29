// The pages of First Thought in the browser.
import { alike, brief, D, Day, entryId, eventText, foldIdea, fold, isYes, key, label, lang, Library, LANGUAGES, lookup, mark, moment, newEntry, noteBrief, noteIdea, notesOf, pickLanguage, PLACES, question, readBackup, readBook, readNotes, said, speak, t, when, wordings, whole, writeBook, year } from './core.js'
import * as store from './store.js'
import { canvas, dots, sea, symbol, torn, yearCanvas, pattern } from './art.js'

// ---- Making a page ----

function h(tag, props = {}, ...inside) {
  const [name, ...classes] = tag.split('.'), e = document.createElement(name || 'div')
  if (classes.length) e.className = classes.join(' ')
  if (name === 'button') e.type = 'button'
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f)
    else if (k === 'style') for (const [n, x] of Object.entries(v)) n.startsWith('--') ? e.style.setProperty(n, x) : e.style[n] = x
    else if (k === 'value' || k === 'disabled' || k === 'inert') e[k] = v
    else e.setAttribute(k, v === true ? '' : v)
  }
  e.append(...inside.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== ''))
  return e
}
const root = document.getElementById('app')
/** The condensed letters have no slanted version, so every word leans by itself. Lines keep their left edge. */
const headline = (text, cls = '') => h('h1.headline' + cls, { 'aria-label': text }, text.split(' ').flatMap((w, i) => [i ? ' ' : null, h('span', { 'aria-hidden': 'true' }, w)]))
const heading = text => h('h2.heading', {}, text)
const quiet = (text, tag = 'p') => h(tag + '.quiet', {}, text)
const button = (text, look, act, more = {}) => h('button.press' + (look ? '.' + look : ''), { on: { click: act }, ...more }, text)
const link = (text, act, cls = '') => h('button.link' + cls, { on: { click: act } }, text)
const chevron = on => symbol('down', on ? 'turned' : '')

// ---- What the app knows ----

let library, notes = [], pack = null, archive = [], index = new Map(), folded = [], candidates = [], problem = null, aside = null, done = null
let meaning = false, loading = null, preparing = null, joined = null, before = null, joinedPair = null, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, install = null
const counted = new Set(), now = () => new Date(), iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || ('standalone' in navigator && navigator.maxTouchPoints > 1)

const waiting = new Map()
let worker = null, asked = 0
const ask = (job, with_) => new Promise((yes, no) => { worker ??= hire(); const id = ++asked; waiting.set(id, [yes, no]); worker.postMessage({ id, job, with: with_ }) })
function hire() {
  const w = new Worker('worker.js', { type: 'module' })
  w.onmessage = ({ data: m }) => {
    if (m.id) { const [yes, no] = waiting.get(m.id) ?? []; waiting.delete(m.id); m.error ? no?.(new Error(m.error)) : yes?.(m.ok) }
    if (m.loading !== undefined) { loading = m.loading; for (const e of document.querySelectorAll('.loading')) e.style.setProperty('--part', loading) }
    if (m.preparing !== undefined) { preparing = m.preparing; for (const e of document.querySelectorAll('.preparing')) e.style.setProperty('--part', preparing) }
  }
  // It could not be loaded. Nothing waits for it any longer, and the next question starts a new one.
  w.onerror = () => { w.terminate(); worker = null; meaning = false; for (const [, no] of waiting.values()) no(new Error('no worker')); waiting.clear() }
  return w
}

// ---- Saving ----

const channel = 'BroadcastChannel' in self ? new BroadcastChannel('first-thought') : null
// `written`: the new idea whose words are still kept as the draft, until it is on the disk.
let saving = Promise.resolve(), copied = null, written = null
function save(book) {
  const draft = written
  saving = saving.then(async () => {
    let ok = false
    try {
      await store.put('main', 'book', writeBook(book)); ok = true
      if (draft && draft === written) { written = null; localStorage.removeItem('draft') }
      channel?.postMessage('saved')
      if (problem) { problem = null; render() }
      // The last good state of an earlier day.
      const today = Day.plain(now())
      if (copied !== today) { copied = today; await store.put('main', 'copy', writeBook(book)); navigator.storage?.persist?.() }
    } catch { problem = t('Not saved. This device may be full.'); render() }
    return ok
  })
}
async function openBook() {
  const raw = await store.get('main', 'book')
  let book
  try { book = readBook(raw ?? {}) } catch {
    const name = 'unreadable ' + moment(now())
    await store.put('main', name, raw)
    const copy = await store.get('main', 'copy')
    try { book = readBook(copy ?? {}) } catch { book = readBook({}) }
    aside = copy ? t('The file with your ideas was damaged. The app went back to its last good copy.') : t('The file with your ideas could not be read.')
  }
  if (book.strange.length) aside = t('%lld ideas were saved by a newer version. They are kept, but cannot be shown.', book.strange.length)
  library = new Library(book, save, now)
}
// Another window has saved something, or has brought or removed notes.
channel?.addEventListener('message', async ({ data }) => { if (data === 'notes') { await stored().catch(() => {}); prepare(); if (!typing()) render(); return } const raw = await store.get('main', 'book').catch(() => null); if (raw && !alike(raw, writeBook(library.book))) { library.book = readBook(raw); if (!typing()) render() } })
const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')

// ---- Notes and the search ----

function arrange() {
  const all = [...(pack?.ideas ?? []), ...notes.map(noteIdea)].map((x, i) => [x, i]).sort(([a, i], [b, j]) => a.date < b.date ? -1 : a.date > b.date ? 1 : i - j)
  archive = all.map(([x]) => x); index = new Map(archive.map(i => [i.id, i])); folded = archive.map(foldIdea)
}
/** What is on the disk, because another window may have brought or removed notes. */
async function stored() { notes = await store.get('main', 'notes') ?? []; pack = await store.get('main', 'pack') ?? null; arrange() }
let search = Promise.resolve(), first = null
/** The word search is there at once. The search by meaning follows. */
function prepare() {
  candidates = []
  ask('words', { ideas: archive, pack: pack && { ids: pack.ideas.map(i => i.id), vectors: pack.vectors, other: pack.other, words: pack.words } }).catch(() => {})
  return search = (async () => {
    try {
      loading ??= 0
      // In Safari itself nobody stays: the app is opened from the Home Screen. So the large file waits for the first idea.
      if (iOS && !standalone && !library.entries.length) await new Promise(f => { first = f })
      await ask('meaning'); meaning = true; loading = null
      if (notes.length) { preparing = 0; await ask('prepare'); preparing = null }
      candidates = await ask('pairs')
    } catch (e) { meaning = false; loading = null; preparing = null; console.warn(e.message) }
    const top = path.at(-1)
    // The opening page stays as it is, also when its two halves have just been pushed together.
    if (!typing() && !opening() && (!top || (top.page === 'compare' && top.s.near?.coarse && !top.s.open))) { if (top) top.s.asked = null; render() }
  })()
}

/** Once more, when the last try has ended without the language model. */
const again = () => search.then(() => { if (!meaning && loading === null && preparing === null) prepare() })

const idea = id => { if (index.has(id)) return index.get(id); const u = entryId(id), e = u && library.get(u); return e?.text ? own(e, e.text, D(e.made)) : null }
const own = (e, words, on) => ({ id: key(e), date: Day.plain(on), name: words, gist: '', title: words, text: words, model: e.question, voice: 'none', said: true, twins: [], kin: [] })

/** Everything confirmed as the same idea, followed through notes and your own ideas. */
function cluster(start, without) {
  const seen = new Set(), todo = [...start]
  while (todo.length) {
    const id = todo.pop()
    if (seen.has(id)) continue
    seen.add(id); todo.push(...(index.get(id)?.twins ?? []))
    for (const p of library.book.pairs) if (p.same) { if (p.a === id) todo.push(p.b); else if (p.b === id) todo.push(p.a) }
    for (const e of library.entries) if (e.id !== without && (key(e) === id || notesOf(e).includes(id))) todo.push(...notesOf(e), key(e))
  }
  return seen
}
const holding = (family, except) => library.entries.find(e => e.id !== except && (family.has(key(e)) || notesOf(e).some(n => family.has(n))))

/** What may be the same idea: the closest one said here, then the closest notes. */
async function near(text, id, keep = 3) {
  const mine = library.entries.filter(e => e.id !== id).flatMap(e => wordings(e).map(text => ({ id: e.note ?? key(e), text }))), coarse = !meaning || preparing !== null
  const found = await ask('near', { text, mine, keep: keep * 6 }), seen = new Set()
  const apart = ids => ids.map(k => { const i = !seen.has(k) && idea(k); if (!i) return null; for (const x of cluster([k], id)) seen.add(x); return i }).filter(Boolean)
  const ownIdeas = apart(found.own), written = apart(found.notes), top = written.length ? 1 : keep, sure = ownIdeas[0] && found.sure.includes(ownIdeas[0].id), close = ownIdeas.slice(0, top), first = written.slice(0, keep)
  return { first: sure ? [...close, ...first] : [...first, ...close], more: [...ownIdeas.slice(top), ...written.slice(keep)].slice(0, 5), coarse }
}

/** Every earlier time you had this idea, oldest first. */
function times(e) {
  const out = [...cluster(notesOf(e), e.id)].map(idea).filter(Boolean)
  if (e.sayings?.length) out.push(...[{ on: e.made, text: e.text }, ...e.sayings].filter(s => s.text).sort((a, b) => D(a.on) - D(b.on)).slice(0, -1).map(s => own(e, s.text, D(s.on))))
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
}
const title = e => (e.note && index.get(e.note)?.name) || e.text || t('Recording from %@', Day.long(D(e.made)))
const firstYear = e => { const f = times(e)[0]; return f ? year(f) : D(e.made).getFullYear() }
function since(e) { const all = times(e); if (!all.length) return null; const n = all.length + (e.note ? 0 : 1), s = t('First time: %@', when(all[0])); return n > 2 ? s + '. ' + t('%lld times so far', n) : s }

/** You said it is the same. If that idea already has its own page, the new words join it. Returns the idea to show next. */
function confirm(id, note) {
  const was = library.get(id)
  if (!was || was.same.includes(note)) return was ? id : joined ?? id
  const old = holding(cluster([note], id), id)
  before = { fresh: structuredClone(was), old: old && structuredClone(old) }
  library.change(id, e => { e.same.push(note); e.compared = true; e.question = idea(note)?.model ?? e.question })
  if (!old || !library.join(id, old.id)) return id
  return joined = old.id
}
function canSeparate(e) { const b = before; return !!b && (b.old ?? b.fresh).id === e.id && alike(e.looks, b.old?.looks ?? []) && e.stage === (b.old?.stage ?? 'said') }
function separate() {
  const { fresh, old } = before
  before = joined = null
  if (old) library.change(old.id, e => { if (old.sayings) e.sayings = old.sayings; else delete e.sayings; e.same = old.same })
  library.put({ ...fresh, compared: false }); counted.delete(fresh.id)
  return fresh.id
}
function pair() {
  if (!library.pairsLeft) return null
  const known = new Set(library.book.pairs.flatMap(p => [p.a + ' ' + p.b, p.b + ' ' + p.a]))
  for (const [a, b] of candidates) if (!known.has(a + ' ' + b) && index.has(a) && index.has(b) && !cluster([a]).has(b)) return [index.get(a), index.get(b)]
  return null
}
const canPart = e => !!joinedPair && !e.looks.length && notesOf(e).some(n => joinedPair.includes(n)) && library.book.pairs.some(p => p.same && joinedPair.includes(p.a) && joinedPair.includes(p.b))
const fresh = note => library.about(note) ?? newEntry(now(), { note, compared: true, question: index.get(note)?.model ?? 'M12' })

// ---- Taking things back ----

let ending
function offerBack(text, about, back) { done = { text, about, back }; clearTimeout(ending); ending = setTimeout(() => { done = null; bar() }, 6000); bar() }
function act(id, text, change) { const e = library.get(id); if (!e) return; const was = structuredClone(e); change(); offerBack(text, title(e), () => library.put(was)) }
/** "You let it rest. Undo", for a few seconds. */
function bar() {
  const place = document.getElementById('done')
  place?.replaceChildren(...(done ? [h('div.undo', {}, h('div', {}, h('b', {}, done.about ?? done.text), done.about && h('small', {}, done.text)), link(t('Undo'), () => { const d = done; if (!d) return; done = null; d.back(); render() }))] : []))
}

// ---- Moving between pages ----

let path = [], trail = [], after = null
const go = (page, args = {}) => ({ page, ...args, s: {} })
function open(page, args) { leave(); done = null; path = [...path, go(page, args)]; trail = path; history.pushState({ depth: path.length }, ''); render('push') }
function swap(page, args) { leave(); const p = go(page, args); if (!path.length) return open(page, args); path = [...path.slice(0, -1), p]; trail = path; render('swap') }
// The browser needs a moment to go back. A second tap in that moment does nothing, or it would leave the app.
let going = 0
const turnBack = n => { if (performance.now() < going) return false; going = performance.now() + 600; history.go(n); return true }
const back = () => turnBack(-1)
/** Goes home first and changes the idea when home has arrived. */
function home(change) { if (!path.length) { change?.(); return render() } if (turnBack(-path.length)) after = change }
const leave = () => path.at(-1)?.s.leave?.()
addEventListener('popstate', e => {
  going = 0
  const depth = Math.min(e.state?.depth ?? 0, trail.length), forward = depth > path.length
  leave(); path = trail.slice(0, depth)
  const a = after; after = null; a?.()
  render(forward ? 'push' : 'pop')
})

/** Safari on an iPhone or iPad keeps its own store, apart from the app on the Home Screen. So nothing begins there, but ideas already there stay in use. */
const outside = () => iOS && !standalone && !library.entries.length && !library.book.strange.length
/** The opening page is on the screen: only once, and only when a notes file brought its two halves. */
const opening = () => !path.length && !outside() && !library.book.joined && !!pack?.opening

let shown = null
function render(how = '') {
  if (!library) return
  const top = path.at(-1), old = root.querySelector('.scroll'), at = shown === (top ?? null) && !how ? old?.scrollTop : 0
  const view = (top ? pages[top.page] ?? pages.home : opening() ? pages.opening : pages.home)(top ?? { s: {} }, top?.s ?? {})
  if (!view) return back()
  shown = top ?? null
  if (how) view.classList.add(how)
  root.replaceChildren(...[problem && h('div.problem', { role: 'alert' }, problem, link(t('Try again'), () => save(library.book))), aside && h('div.aside', { role: 'status' }, aside, link(t('OK'), () => { aside = null; render() }))].filter(Boolean), view)
  const s = root.querySelector('.scroll')
  if (s) { if (at) s.scrollTop = at; watch(s, view) }
  bar()
  const field = view.querySelector('[data-first]')
  if (field) { field.focus(); field.setSelectionRange?.(field.value.length, field.value.length) } else if (how) view.focus({ preventScroll: true })
}
/** Lines at the top and the bottom show that there is more to read. */
function watch(s, view) {
  const look = () => { view.classList.toggle('above', s.scrollTop > 4); view.classList.toggle('below', s.scrollHeight - s.scrollTop - s.clientHeight > 6) }
  s.addEventListener('scroll', look, { passive: true }); new ResizeObserver(look).observe(s)
}

/** A page: back on top, the middle scrolls, the main buttons are always in reach of the thumb. */
function sheet({ inside, buttons = [], more, low, cls = '' }) {
  const b = [buttons].flat(9).filter(Boolean)
  return h('main.page' + cls, { tabindex: -1 },
    h('header.bar', {}, h('button.plain', { on: { click: back } }, symbol('back'), t('Back')), more),
    h('div.scroll' + (low ? '.low' : ''), {}, h('div.column', {}, inside)), h('div', { id: 'done', role: 'status' }), b.length ? h('footer', {}, h('div', {}, b)) : null)
}

/** A question with both answers in sight. Its first sentence is the title, the rest stands below. */
function asks(text, yes, act, no = t('Keep'), look = 'no', below = '') {
  const cut = text.indexOf('?') + 1 || text.length, rest = below || text.slice(cut).trim()
  const d = h('dialog', { 'aria-label': text }, h('h2', {}, text.slice(0, cut)), rest && h('p', {}, rest), h('div.two', {}, no && button(no, '', () => d.close()), button(yes, look, () => { d.close(); act?.() })))
  d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target === d) d.close() })
  document.body.append(d); d.showModal()
}
/** Another day for a covered idea. */
function pickDay(day, pick) {
  const i = h('input', { type: 'date', value: Day.plain(day), min: Day.plain(now()), 'aria-label': t('Another day') }), d = h('dialog', { 'aria-label': t('Another day') }, h('h2', {}, t('Another day')), i, h('div.two', {}, button(t('Cancel'), '', () => d.close()), button(t('Done'), 'main', () => { const to = Day.parse(i.value); d.close(); if (to && Day.between(now(), to) >= 0) pick(to) })))
  d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target === d) d.close() })
  document.body.append(d); d.showModal()
}
const tell = text => asks(text, t('OK'), null, null, 'main')
/** Only one sentence, when there is nothing to do here. */
const bare = text => h('main.page', { tabindex: -1 }, h('div.scroll', {}, h('div.column', {}, headline('First Thought'), h('p.idea', {}, text))))

// ---- Parts ----

// This year is plain, so an old idea jumps out.
const edge = y => h('div.edge', { 'aria-label': String(y), role: 'img' }, y !== now().getFullYear() && yearCanvas(y, 17), h('span', { 'aria-hidden': 'true' }, String(y)))
const slip = (y, inside, cls = '') => h('div.slip' + cls, {}, edge(y), h('div.body', {}, inside))
const markOf = (color, text) => h('span.mark.' + color, {}, text)
const quote = i => i.quote && h('p.quote', {}, `\u201C${i.quote}\u201D`)

function entrySlip(e, { full, dated = true, fresh } = {}) {
  const n = e.note && index.get(e.note)
  return slip(fresh ? D(e.made).getFullYear() : firstYear(e), [h('p.idea' + (full ? '' : '.six'), {}, title(e)), n?.gist && h('p', {}, n.gist), dated && h('small', {}, since(e) ?? Day.long(D(e.made))), player(e.clip)], '.moves')
}
let sound = null
function player(clip) {
  if (!clip) return null
  const b = h('button.small', { on: { click: async () => {
    if (sound?.clip === clip) { sound.audio.pause(); sound.end(); return }
    sound?.audio.pause(); sound?.end()
    const data = await store.get('recordings', clip).catch(() => null)
    if (!data) return b.replaceChildren(t('No words were recognized.'))
    const u = URL.createObjectURL(new Blob([data], { type: 'audio/mp4' })), audio = new Audio(u)
    const end = () => { URL.revokeObjectURL(u); sound = null; b.replaceChildren(symbol('play'), t('Play recording')) }
    sound = { clip, audio, end }; audio.onended = end; b.replaceChildren(symbol('stop'), t('Stop')); audio.play().catch(end)
  } } }, symbol('play'), t('Play recording'))
  return b
}

/** Share or copy a text. */
async function share(text) {
  if (navigator.share) return navigator.share({ text }).catch(() => {})
  try { await navigator.clipboard.writeText(text); offerCopied() } catch { asks(t('Share'), t('OK'), null, null, 'main', text) }
}
const offerCopied = () => { done = { text: t('Copied'), about: null, back() {} }; const p = document.getElementById('done'); p?.replaceChildren(h('div.undo', {}, h('b', {}, t('Copied')))); clearTimeout(ending); ending = setTimeout(() => { done = null; bar() }, 2500) }

function ideaMenu(e, day) {
  if (!library.get(e.id)) return null
  const remove = () => asks(e.note ? t('Delete your answers to this note?') : t('Delete this idea?'), t('Delete'), () => home(() => dropEntry(e.id)))
  const m = h('details.menu', {}, h('summary', { 'aria-label': t('More') }, symbol('dots')), h('div', {}, (e.text || e.note) && h('button', { on: { click: () => { m.open = false; share(brief(e, title(e), times(e))) } } }, t('Share'), symbol('share')), day && h('button', { on: { click: () => { m.open = false; day() } } }, t('Another day'), symbol('day')), h('button.bad', { on: { click: () => { m.open = false; remove() } } }, t('Delete'), symbol('close'))))
  return m
}
document.addEventListener('click', e => { for (const m of document.querySelectorAll('details.menu[open]')) if (!m.contains(e.target)) m.open = false })
function dropEntry(id) { const e = library.get(id); library.remove(id); for (const c of [e?.clip, ...(e?.looks ?? []).map(l => l.clip), ...(e?.sayings ?? []).map(s => s.clip)]) if (c) store.drop('recordings', c).catch(() => {}) }

/** Takes the last "Same idea" or "One idea" back, as long as nothing was answered since. */
function notTheSame(e) {
  if (canSeparate(e)) return link(t('Not the same idea'), () => swap('compare', { id: separate() }))
  if (canPart(e)) return link(t('Not the same idea'), () => { const [a, b] = joinedPair; joinedPair = null; library.unjudge(a, b); pair() ? swap('pair') : home() })
  return null
}
const saidAgain = (e, text = t('You said this again.')) => joined === e.id && h('p.idea', {}, text)
const answers = rule => [headline(t('Is this worth a week of your time?')), h('div.two', {}, button(t('No'), 'no', () => rule('no')), button(t('Yes'), 'yes', () => rule('yes')))]

const flap = (text, cls = '') => h('div.flap' + cls, {}, canvas((g, w, y) => { g.globalAlpha = 0.22; pattern(g, w, y, 2024, 26, '#192E31'); g.globalAlpha = 1 }, 'pattern'), h('span', {}, text))
const stamp = a => h('span.stamp' + (isYes(a) ? '.yes' : '.no'), {}, h('b', {}, label(a)))

const field = ({ name, hint, value, change, rows = 2, first, cls = '' }) => {
  const e = h('textarea.field' + cls, { placeholder: hint, 'aria-label': name, rows, value, 'data-first': first, autocapitalize: 'sentences', on: { input: () => { grow(); change(e.value) }, keydown: k => { if (k.key === 'Enter' && (k.metaKey || k.ctrlKey)) { k.preventDefault(); const b = root.querySelectorAll('footer .press'); if (b.length === 1) b[0].click() } } } })
  const grow = () => { e.style.height = 'auto'; e.style.height = e.scrollHeight + 4 + 'px' }
  requestAnimationFrame(grow)
  return e
}
const dayRow = (name, day, from, pick) => h('label.dayrow', {}, name, h('input', { type: 'date', value: Day.plain(day), min: Day.plain(from), on: { change: e => { const d = Day.parse(e.target.value); if (d && Day.between(from, d) >= 0) pick(d); else e.target.value = Day.plain(day) } } }))
const weeks = (chosen, pick) => h('div.two', {}, [1, 2, 4].map(n => { const d = Day.adding(n * 7, now()), on = chosen && Day.between(chosen, d) === 0; return h('button.press' + (on ? '.yes' : ''), { 'aria-pressed': chosen ? String(!!on) : undefined, on: { click: () => pick(d) } }, Day.weeks(n), h('small', {}, Day.short(d))) }))

/** The years run back to the first time you had the idea. A tap goes straight there. */
function yearsBack(first, id, ago) {
  const from = now().getFullYear(), to = first.getFullYear(), play = !counted.has(id) && to < from && !matchMedia('(prefers-reduced-motion: reduce)').matches
  let y = play ? from : to
  const word = h('span', {}, to === from ? Day.monthName(first) : String(y)), art = canvas((g, w, h) => pattern(g, w, h, y, 40), 'pattern'), box = h('div.years' + (to === from ? '.month' : ''), { role: 'img', 'aria-label': (to === from ? Day.monthName(first) : String(to)) + ', ' + ago }, art, word, h('b', {}, ago))
  const land = () => { y = to; word.textContent = to === from ? Day.monthName(first) : String(to); art.paint(); box.classList.add('down'); counted.add(id) }
  if (!play) { box.classList.add('down', 'still'); counted.add(id); return box }
  box.addEventListener('click', () => { if (!box.classList.contains('down')) land() })
  const step = () => { if (!box.isConnected || box.classList.contains('down')) return; y--; word.textContent = y; art.paint(); y > to ? setTimeout(step, Math.min(200, 900 / (from - to))) : land() }
  setTimeout(step, 300)
  return box
}

function noteRow(i) { return h('button.row', { on: { click: () => open('note', { id: i.id }) } }, h('span.top', {}, h('b', {}, i.name), h('small', {}, i.yearOnly ? String(year(i)) : Day.month(Day.parse(i.date)))), i.gist && h('span.quiet.clip', {}, i.gist)) }
function entryLine(e) {
  const b = e.back ? Day.weekday(D(e.back)) : '', last = e.events.at(-1)
  switch (e.stage) {
    case 'said': return !e.back || library.isDue(e.back) ? t('No answer yet') : t('Comes back on %@', b)
    case 'covered': return library.isReady(e.id) ? t('Answer again') : t('Covered until %@', b)
    case 'opened': return t('Work on it, or let it rest?')
    case 'working': return e.work ? library.isDue(e.work.check) ? t('Check today') : t('Check on %@', Day.weekday(D(e.work.check))) : ''
    case 'finished': return t('Finished') + ', ' + Day.long(D(last?.on ?? e.made))
    default: return last ? eventText(last) + ', ' + Day.long(D(last.on)) : ''
  }
}
const visit = e => open(e.stage === 'said' && !e.compared ? 'compare' : 'idea', { id: e.id })
const entryRow = e => h('button.row', { on: { click: () => visit(e) } }, h('b.clip', {}, title(e)), h('span.quiet.clip', {}, entryLine(e)))
const lines = (list, act) => h('div', {}, list.map(i => h('button.row.line', { on: { click: () => act(i) } }, h('span', {}, h('small', {}, when(i)), h('b.clip', {}, i.name)), symbol('right'))))

function searchField(value, change, first) {
  const e = h('input', { type: 'search', placeholder: t('Search ideas and notes'), 'aria-label': t('Search ideas and notes'), autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', value, 'data-first': first, on: { input: () => change(e.value) } })
  return h('label.search', {}, symbol('search'), e)
}

/** Two halves of paper that fit exactly. Push them together to say it is one idea. */
function tornPair(a, b, { one, tap }) {
  const box = h('div.torn'), wide = Math.min(560, innerWidth - 48), half = wide / 2, NS = 'http://www.w3.org/2000/svg'
  const outline = (d, cls) => { const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s }
  const paint = () => {
    const tall = Math.max(220, Math.min(420, box.parentElement?.clientHeight - 40 || 380))
    box.style.width = wide + 'px'; box.style.height = tall + 'px'
    box.replaceChildren(...[a, b].map((n, i) => {
      const right = i === 0, d = torn(right, half, tall), sheet = h('div.sheet', {}, h('div.words', {}, h('small', {}, when(n)), h('p.idea', {}, n.name), n.more && h('p.more', {}, n.more)), yearCanvas(year(n), 20))
      sheet.style.clipPath = `path("${torn(right, half, tall, 14)}")`
      return h('div.half' + (right ? '.left' : '.right'), { style: { width: half + 'px', height: tall + 'px' } }, outline(d, 'shade'), sheet, outline(d, 'rim'))
    }))
  }
  let start = null, pull = 0, over = false
  const set = p => { pull = p; box.style.setProperty('--apart', Math.max(0, 1 - p)) }
  const join = () => { if (over) return; over = true; box.classList.add('joined'); set(1); one() }
  box.addEventListener('pointerdown', e => { if (!over) { start = { x: e.clientX, y: e.clientY, side: e.clientX < box.getBoundingClientRect().left + half ? 1 : -1 }; box.setPointerCapture(e.pointerId); box.classList.add('held') } })
  box.addEventListener('pointermove', e => { if (start && !over) { set(Math.max(0, (e.clientX - start.x) * start.side / 110)); if (pull >= 1) { start = null; box.classList.remove('held'); join() } } })
  const end = e => { if (!start) return; const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y), side = start.side; start = null; box.classList.remove('held'); set(0); if (moved < 6 && e.type === 'pointerup') tap?.(side > 0 ? a : b) }
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end)
  requestAnimationFrame(paint)
  return { box, join }
}

// ---- The pages ----

const pages = {
  home() {
    if (outside()) return bare(t('Tap Share, then Add to Home Screen.'))
    const l = library, two = pair(), cards = l.today, empty = !cards.length && !two, first = l.entries.length === 0 && !archive.length, coming = l.coming
    const water = sea(), type = () => open('type')
    const main = h('main.page.home', { tabindex: -1, on: { pointerdown: () => water.wake() } },
      h('div.scroll', {}, h('div.column', {},
        h('header.today', {}, h('div', {}, h('small', {}, Day.weekday(now())), headline(t('Today'), '.large')), h('button.plain', { on: { click: () => open('ideas') } }, symbol('tray'), t('Ideas'))),
        iOS && !standalone && h('div.box', {}, h('b', {}, t('Tap Share, then Add to Home Screen.'))),
        cards.map(([kind, id]) => todayCard(kind, l.get(id))),
        two && h('button.card.pair', { on: { click: () => open('pair') } }, markOf('ink', t('One idea or two?')), two.map(i => h('span.half', {}, edge(year(i)), h('b.clip', {}, i.name)))),
        first ? [h('p.idea', {}, t('Say an idea, and see if you had it before.')), button(t('Bring your old notes'), '', () => open('bring'))]
          : coming.length ? h('button.plain.quiet', { on: { click: () => open('ideas') } }, empty ? t('Nothing is due today. The next idea comes back on %@.', Day.weekday(D(coming[0].back))) : t('%lld more ideas come back later', coming.length))
            : empty && quiet(t('Nothing is due today')),
        !archive.length && !first && link(t('Bring your old notes'), () => open('bring')))),
      h('div', { id: 'done', role: 'status' }),
      h('div.shore', {}, dots('--rule', 10, (x, y) => y * 1.5 - 0.42, 'print-dots'), h('button.sun', { on: { click: type } }, dots('--rule', 7, (x, y) => (x + y - 1.26) * 1.9, 'print-dots'), symbol('pen'), h('span', {}, t('Type an idea'))), water))
    setTimeout(() => water.wake())
    return main
  },

  opening() {
    const [a, b] = pack.opening.map(o => ({ date: o.date, name: o.words }))
    const start = () => library.update(k => { k.joined = true }), words = h('div.words')
    const text = (one, two, ...b) => words.replaceChildren(headline(one), h('p.idea', {}, two), ...b)
    const { box, join } = tornPair(a, b, { one: () => setTimeout(() => text(t('The same question, almost six years apart.'), t('Say an idea, and see if you had it before.'), button(t('Type an idea'), 'main', () => { start(); render(); open('type') }), link(t('Look around first'), () => { start(); render('swap') })), 350) })
    text(t('Two of your notes.'), t('Push them together.'), button(t('Push together'), 'main', () => join()))
    return h('main.page.tear', { tabindex: -1 }, h('div.table', {}, box), words)
  },

  type(p, s) {
    s.text ??= written ? '' : localStorage.getItem('draft') ?? ''
    const keep = button(t('Save idea'), 'main', () => {
      const text = s.text.trim(), e = newEntry(now(), { text })
      if (!text) return
      written = e.id; library.put(e); first?.(); s.text = ''
      swap(!archive.length && library.entries.length === 1 ? 'idea' : 'compare', { id: e.id })
    }, { disabled: !s.text.trim() })
    return sheet({ inside: [headline(t('Type an idea')), field({ name: t('Your idea'), hint: t('Write it the way you would say it.'), value: s.text, rows: 5, first: true, cls: '.idea', change: v => { s.text = v; written = null; keep.disabled = !v.trim(); localStorage.setItem('draft', v) } })], buttons: keep })
  },

  compare(p, s) {
    const e = library.get(p.id)
    if (!e) return null
    if (!e.text || s.editing) return pages.words(p, s, e)
    if (s.asked !== e.text) { s.asked = e.text; near(e.text, e.id).catch(() => ({ first: [], more: [], coarse: true })).then(n => { if (s.asked === e.text) { s.near = n; if (path.at(-1) === p && !typing()) render() } }) }
    const n = s.near, same = i => swap('idea', { id: confirm(e.id, i.id) }), hits = h('div.stack')
    const card = i => {
      const on = s.open === i.id
      return h('div.candidate' + (on ? '.on' : ''), {}, h('button.card', { 'aria-expanded': String(on), on: { click: () => { s.open = on ? null : i.id; if (s.query !== undefined) find(); render() } } }, slip(year(i), [h('small', {}, i.said ? t('Your idea, %@', when(i)) : when(i)), h('b' + (on ? '' : '.clip3'), {}, i.name), i.gist && h('span' + (on ? '' : '.quiet.clip'), {}, i.gist), on && quote(i)])), on && button(t('Same idea'), 'yes', () => same(i)))
    }
    const find = () => { const q = s.query?.trim() ?? '', found = q.length > 1 ? lookup(folded, q).slice(0, 12).map(k => archive[k]) : []; hits.replaceChildren(...(q.length > 1 && !found.length ? [quiet(t('No note contains these words'))] : found.map(card))) }
    if (s.query !== undefined) find()
    return sheet({
      more: ideaMenu(e),
      inside: [h('div', {}, h('div.top', {}, h('small', {}, t('Your idea')), link(t('Edit'), () => { s.editing = true; render('swap') }, '.teal')), h('p.idea.six', {}, e.text)),
        n && [
          n.first.length ? [headline(t('Did you have this idea before?')), n.first.map(card), s.all ? n.more.map(card) : n.more.length ? link(t('Show %lld more', n.more.length), () => { s.all = true; render() }) : null] : heading(t('No similar idea found.')),
          archive.length ? s.query === undefined ? link(t('Search all notes'), () => { s.query = ''; render() }) : [searchField(s.query, v => { s.query = v; find() }, true), hits] : null]],
      buttons: button(n?.first.length ? t('None of these') : t('Continue'), 'main', () => { library.change(e.id, x => { x.compared = true }); swap('idea', { id: e.id }) }, { disabled: !n }),
    })
  },

  /** Correct the words, or type them when only a recording is there. */
  words(p, s, e) {
    s.words ??= e.text
    const put = () => { const w = s.words?.trim(); if (w && w !== library.get(e.id)?.text) library.change(e.id, x => { x.text = w; if (!x.looks.length) { x.compared = false; x.same = [] } }) }
    s.put = () => { if (s.words?.trim()) { s.editing = true; put() } }
    s.leave = () => { s.leave = null; s.put = null; put(); s.words = undefined; s.editing = false }
    const ok = button(t('Save'), 'main', () => { s.leave(); render('swap') }, { disabled: !s.words.trim() })
    return sheet({ more: ideaMenu(e), inside: [headline(e.text ? t('Edit your idea') : t('No words were recognized.')), field({ name: t('What you said'), hint: t('Type what you said'), value: s.words, rows: 4, first: true, cls: '.idea', change: v => { s.words = v; ok.disabled = !v.trim() } }), player(e.clip)], buttons: ok })
  },

  idea(p, s) {
    const e = library.get(p.id) ?? (p.note ? s.fresh ??= fresh(p.note) : null)
    if (!e) return null
    p.id = e.id
    if (e.stage === 'said') return firstAnswer(e, s)
    if (e.stage === 'covered') return !s.stamped && library.isReady(e.id) ? secondLook(e, s) : covered(e, s)
    if (e.stage === 'opened') return opened(e, s)
    if (e.stage === 'working') return e.work && library.isDue(e.work.check) ? checkDay(e, s) : working(e)
    return rested(e)
  },

  plan(p, s) {
    const e = library.get(p.id)
    if (!e) return null
    const monday = Library.monday(now(), 1)
    if (library.working.length >= PLACES) return sheet({
      inside: [headline(t('Three ideas at most. Which one should rest?')), quiet(t('To make room for: %@', title(e))), library.working.map(w => slip(firstYear(w), [h('b.clip3', {}, title(w)), button(t('Let this one rest'), '', () => { act(w.id, t('You let it rest'), () => library.rest(w.id, 'madeRoom')); render() })]))],
      buttons: button(t('Keep all three, ask me on %@', Day.short(monday)), 'main', () => home(() => library.later(e.id))),
    })
    const usual = { first: e.work?.first ?? '', stop: e.work?.stop ?? '' }, draft = () => ({ ...usual, ...library.get(e.id).draft }), d = draft(), wanted = d.check && D(d.check), check = wanted && Day.between(now(), wanted) >= 1 ? wanted : Day.adding(14, now())
    const set = more => library.change(e.id, x => { x.draft = { first: '', stop: '', learned: '', ...usual, ...x.draft, ...more } }), ready = () => { const d = draft(); return !!d.first?.trim() && !!d.stop?.trim() }
    // A tap never does nothing: it goes to the field that is still empty.
    const start = button(t('Start'), 'yes', () => { const d = draft(); if (ready()) { done = null; return home(() => library.start(e.id, d.first, d.stop, check)) } s.asked = true; mark(); root.querySelector('.missing')?.focus() })
    const mark = () => { const d = draft(); for (const [i, f] of [...root.querySelectorAll('.asked .field')].entries()) f.classList.toggle('missing', !!s.asked && !(i ? d.stop : d.first)?.trim()) }
    return sheet({
      inside: [headline(t('Work on it')), h('p.idea.six', {}, title(e)),
        h('label.asked', {}, t('First thing to test'), field({ name: t('First thing to test'), hint: t('The cheapest test you can do this week'), value: d.first, change: v => { set({ first: v }); mark() } })),
        h('label.asked', {}, t('Stop if'), field({ name: t('Stop if'), hint: t('Imagine it failed. What did you see first?'), value: d.stop, change: v => { set({ stop: v }); mark() } })),
        h('div.asked', {}, t('Check day'), weeks(check, d => { set({ check: moment(d) }); render() }), dayRow(t('Another day'), check, Day.adding(1, now()), d => { set({ check: moment(d) }); render() }))],
      buttons: start,
    })
  },

  pair(p, s) {
    s.pair ??= pair()
    if (!s.pair) return null
    const [a, b] = s.pair, half = i => ({ id: i.id, date: i.date, yearOnly: i.yearOnly, name: i.name, more: i.gist || i.quote })
    const one = () => { library.judge(a.id, b.id, true); joinedPair = [a.id, b.id]; const e = holding(cluster([a.id, b.id])); setTimeout(() => { if (path.at(-1) === p) e ? swap('idea', { id: e.id }) : swap('idea', { note: b.id }) }, 550) }
    const { box, join } = tornPair(half(a), half(b), { one, tap: i => open('note', { id: i.id }) })
    const two = () => {
      library.judge(a.id, b.id, false)
      const again = s.pair; s.pair = null
      const next = pair()
      if (!next) home(); else { s.pair = next; render('swap') }
      offerBack(t('Two ideas'), null, () => { library.unjudge(a.id, b.id); if (path.at(-1) === p) s.pair = again; else open('pair') })
    }
    return h('main.page.tear', { tabindex: -1 }, h('header.bar', {}, h('button.plain', { on: { click: back } }, symbol('back'), t('Back'))), h('div.table', {}, box), h('div', { id: 'done', role: 'status' }),
      h('div.words', {}, headline(t('One idea or two?')), quiet(t('%@ apart', Day.span(Day.parse(a.date), Day.parse(b.date)))), h('div.two', {}, button(t('One idea'), '', join), button(t('Two ideas'), '', two))))
  },

  ideas(p, s) {
    s.open ??= new Set()
    const l = library, body = h('div'), section = (name, rows) => rows.length ? [heading(name), h('div', {}, rows)] : null
    const overview = () => {
      const due = l.today.filter(c => c[0] !== 'check').map(c => l.get(c[1])), years = Map.groupBy ? Map.groupBy(archive, year) : archive.reduce((m, i) => m.set(year(i), [...(m.get(year(i)) ?? []), i]), new Map())
      return [section(t('Waiting for your answer'), due.map(entryRow)), section(t('Working on'), l.working.map(entryRow)), section(t('Coming back'), l.coming.map(entryRow)),
        archive.length ? [heading(t('All notes')), [...years.keys()].sort((a, b) => b - a).map(y => { const on = s.open.has(y); return [h('button.shelf', { 'aria-expanded': String(on), on: { click: () => { on ? s.open.delete(y) : s.open.add(y); render() } } }, yearCanvas(y, 24), h('b', {}, String(y)), h('span', {}, t('%lld notes', years.get(y).length), chevron(on))), on && h('div', {}, [...years.get(y)].reverse().map(noteRow))] })] : null,
        l.resting.length ? [h('button.fold', { 'aria-expanded': String(!!s.resting), on: { click: () => { s.resting = !s.resting; render() } } }, heading(t('Resting')), h('span', {}, String(l.resting.length), chevron(s.resting))), s.resting && l.resting.map(entryRow)] : null]
    }
    let turn = 0
    const fill = async () => {
      const q = (s.query ?? '').trim(), mine = ++turn, put = (...x) => body.replaceChildren(...x.flat(9).filter(Boolean))
      if (q.length < 2) return put(overview())
      const words = fold(q).split(/\s+/), hits = lookup(folded, q).map(i => archive[i]).slice(0, 60), said = [...l.entries].reverse().filter(e => { const x = fold(wordings(e).join(' ')); return x && words.every(w => x.includes(w)) })
      const show = close => { const c = close.filter(i => !hits.includes(i)); put(section(t('Your ideas'), said.map(entryRow)), section(t('Contains these words'), hits.map(noteRow)), section(t('Closest in meaning'), c.map(noteRow)), !said.length && !hits.length && !c.length ? quiet(t('No note contains these words')) : null) }
      show([])
      if (q.length < 4 || !archive.length) return
      await new Promise(f => setTimeout(f, 250))
      if (mine !== turn) return
      const n = await near(q, null, 6).catch(() => null)
      if (mine === turn && n) show(n.first.filter(i => !i.said))
    }
    fill()
    return sheet({ more: h('button.plain', { on: { click: () => open('more') } }, t('More')), inside: [headline(t('Ideas')), searchField(s.query ?? '', v => { s.query = v; fill() }), body], cls: '.ideas' })
  },

  note(p, s) {
    const i = index.get(p.id)
    if (!i) return null
    const family = cluster([i.id]), mine = holding(family), others = [...family].filter(k => k !== i.id && index.has(k)).map(k => index.get(k)).sort((a, b) => a.date < b.date ? -1 : 1), kin = i.kin ?? []
    if (!s.near) { s.near = []; ask('neighbors', { id: i.id, keep: 6 }).then(n => { s.near = [...kin, ...n.filter(k => !kin.includes(k))].filter(k => !family.has(k) && index.has(k)).slice(0, 4).map(k => index.get(k)); if (path.at(-1) === p) render() }).catch(() => {}) }
    return sheet({
      more: h('button.icon', { 'aria-label': t('Share'), on: { click: () => share(noteBrief(i)) } }, symbol('share')),
      inside: [slip(year(i), [h('small', {}, when(i)), h('p.idea', {}, i.name), i.gist && h('p', {}, i.gist), quote(i), i.credit && h('small', {}, i.credit)]),
        whole(i) && [h('button.fold', { 'aria-expanded': String(!!s.full), on: { click: () => { s.full = !s.full; render() } } }, h('b', {}, t('Full note')), chevron(s.full)), s.full && h('div.full', {}, h('p', {}, whole(i)))],
        others.length ? h('div', {}, heading(t('The same idea, another day')), others.map(noteRow)) : null, s.near.length ? h('div', {}, heading(t('Closest notes')), s.near.map(noteRow)) : null],
      buttons: mine ? button(mine.looks.length ? t('Go to your answers') : t('Decide if it is worth a week'), 'main', () => open('idea', { id: mine.id })) : button(t('Decide if it is worth a week'), 'main', () => open('idea', { note: i.id })),
    })
  },

  more() {
    const row = (name, what, icon, act) => h('button.row.set', { on: { click: act } }, symbol(icon), h('span', {}, h('b', {}, name), what && h('span.quiet', {}, what))), l = library, count = notes.length + (pack?.ideas.length ?? 0)
    return sheet({ inside: [headline(t('More')), h('div', {},
      row(t('Bring your old notes'), count ? t('%lld notes', count) : null, 'bring', () => open('bring')),
      !standalone && install && row(t('Install on this device'), null, 'phone', () => { install?.prompt(); install = null }),
      row(t('Save a backup'), l.book.saved ? t('Last backup %@', Day.long(D(l.book.saved))) : null, 'save', backup), row(t('Restore a backup'), null, 'restore', restore),
      l.entries.length ? row(t('Share everything as text'), null, 'page', () => share([...l.entries].reverse().map(e => brief(e, title(e), times(e))).join('\n\n\n'))) : null),
    h('div.print', {}, h('a', { href: 'privacy.html', target: '_blank', rel: 'noopener' }, t('Privacy and help')))] })
  },

  bring(p, s) {
    const count = notes.length + (pack?.ideas.length ?? 0), found = s.found, dates = found?.pack ? found.pack.ideas.map(i => i.date) : (found?.notes ?? []).map(n => n.on), tally = new Map()
    for (const d of dates) tally.set(d.slice(0, 4), (tally.get(d.slice(0, 4)) ?? 0) + 1)
    const most = Math.max(1, ...tally.values()), choose = async () => { const f = await pick('.txt,.text,.md,.markdown,.json,text/plain,text/markdown,application/json', true); if (f.length) { s.busy = true; render(); try { s.found = await readFiles(f) } catch { s.found = { notes: [] } } s.busy = false; render() } }
    return sheet({
      inside: [headline(t('Bring your old notes')),
        preparing !== null && s.adding ? [h('p.idea', {}, t('Preparing your notes')), h('div.part.preparing', { style: { '--part': preparing } })]
          : found ? dates.length ? [h('p.idea', {}, t('%lld notes', dates.length)), h('div.bars', {}, [...tally.keys()].sort().map(y => [h('b', {}, y), h('i', { style: { width: Math.max(1, 100 * tally.get(y) / most) + '%' } }), h('small', {}, String(tally.get(y)))]))] : h('p.idea', {}, t('There are no new notes in these files.'))
            : h('p', {}, t('Choose text or Markdown files.')),
        s.failed && h('p.bad', {}, t('The notes could not be saved.')),
        count && !found ? link(t('Remove the %lld notes you brought', count), () => asks(t('Remove the notes you brought?'), t('Remove'), async () => { await forget(); render() }), '.bad') : null],
      buttons: s.busy || s.adding ? null : dates.length ? [button(t('Add %lld notes', dates.length), 'main', async () => { s.adding = true; render(); try { await add(found) } catch { s.failed = true; s.adding = false; return render() } if (found.pack || !preparing) home(); else search.then(() => { if (path.at(-1) === p) home() }); render() }), link(t('Choose other files'), choose)] : button(t('Choose files'), 'main', choose),
    })
  },
}

function todayCard(kind, e) {
  const [color, word, text] = { check: ['teal', t('Check today'), e.work && t('Stop if: %@', e.work.stop)], look: ['gold', t('Answer again'), e.looks.length ? t('You answered on %@', Day.short(D(e.looks.at(-1).on))) : ''], decide: ['ink', t('Your decision'), t('Work on it, or let it rest?')], rule: ['ink', t('No answer yet'), t('Is this worth a week of your time?')] }[kind]
  return h('button.card', { on: { click: () => visit(e) } }, slip(firstYear(e), [markOf(color, word), h('b.clip3', {}, title(e)), text && h('span.quiet.clip', {}, text)]))
}

// ---- One idea and whatever it needs now ----

function firstAnswer(e, s) {
  const all = times(e), f = all[0], day = f && Day.parse(f.date), n = all.length + (e.note ? 0 : 1), keep = () => { if (!library.get(e.id)) library.put(e) }
  const rule = a => { keep(); if (library.get(e.id).stage !== 'said') return; s.stamped = a; s.landing = true; library.rule(e.id, a); render('swap') }
  return sheet({
    low: !f, more: ideaMenu(e),
    inside: [f && [yearsBack(day, e.id, Day.between(day, now()) === 0 ? t('Earlier today') : t('%@ ago', Day.span(day, now()))), all.length > 1 && quiet(t('%lld times so far', n))],
      entrySlip(e, { full: true, dated: !f, fresh: f && !e.note }), h('div.match', {}, all.some(i => i.id !== e.note) && lines(all, i => i.said ? library.get(entryId(i.id)) && open('idea', { id: entryId(i.id) }) : open('note', { id: i.id })), notTheSame(e))],
    buttons: [answers(rule), link(t('Ask me on %@', Day.short(Library.monday(now(), 1))), () => { keep(); home(() => library.later(e.id)) })],
  })
}

function reason(e, s, turn) {
  const l = library.get(e.id)?.looks
  if (!l || l.length !== turn) return null
  if (l.at(-1).why && !s.why) return h('p.kept', {}, symbol('check'), t('Your reason is saved'))
  if (!s.why) return h('button.press', { on: { click: () => { s.why = { words: '' }; render() } } }, symbol('pen'), ' ', t('Type why'))
  const put = w => { const l = library.get(e.id)?.looks; if (l?.length === turn && l[turn - 1].why !== w) library.change(e.id, x => { x.looks[turn - 1].why = w }) }
  const keep = () => { const w = s.why; s.why = null; s.leave = null; if (w) put(w.words.trim()) }
  s.leave = keep; s.put = () => s.why && put(s.why.words.trim())
  return h('div.why', {}, field({ name: t('Because'), hint: t('Because'), value: s.why.words, rows: 3, first: true, change: v => { if (s.why) s.why.words = v; else put(v.trim()) } }), link(t('Save reason'), () => { keep(); render() }, '.teal'))
}

function covered(e, s) {
  const day = D(e.back ?? now()), just = !!s.stamped, land = s.landing && !matchMedia('(prefers-reduced-motion: reduce)').matches, cover = flap(t('Covered until %@', Day.weekday(day))), under = land && stamp(s.stamped); s.landing = false
  // Once the flap has closed, the answer is not on the page any more.
  if (under) { cover.addEventListener('animationend', () => under.remove()); setTimeout(() => under.remove(), 4000) }
  // Whoever has seen it before does not have to wait.
  const skip = c => { for (const a of c.currentTarget.getAnimations({ subtree: true })) a.finish() }
  return sheet({
    more: ideaMenu(e, () => pickDay(day, d => { library.comeBack(e.id, d); render() })),
    inside: [saidAgain(e), h('div.cover' + (land ? '.landing' : ''), { on: { click: skip } }, under, cover), entrySlip(e), just && reason(e, s, 1), notTheSame(e)],
    buttons: just && h('div.two.uneven', {}, link(t('Undo'), () => { s.stamped = null; s.why = null; s.leave = null; library.undoFirst(e.id); render('swap') }), button(t('Done'), 'main', () => { s.leave?.(); home() })),
  })
}

function secondLook(e, s) {
  const rule = a => { if (!library.isReady(e.id)) return; s.closed = true; library.ruleAgain(e.id, a); render('swap') }
  return sheet({ more: ideaMenu(e), inside: [saidAgain(e), entrySlip(e, { full: true }), notTheSame(e), h('div.cover.short', {}, flap(t('Your answer from %@', Day.short(D(e.looks.at(-1).on))))), h('p.idea', {}, question(e.question))], buttons: answers(rule) })
}

function opened(e, s) {
  const days = e.looks.length > 1 ? Day.between(D(e.looks.at(-2).on), D(e.looks.at(-1).on)) : 0
  const two = e.looks.slice(-2), hidden = s.closed && two.length === 2, no = e.looks.length && !isYes(e.looks.at(-1).answer)
  const page = sheet({
    // Sharing now would give the covered answer away.
    more: !hidden && ideaMenu(e),
    inside: [saidAgain(e), h('div', {}, headline(hidden ? t('Open your first answer.') : { yesTwice: t('You said yes both times.'), noTwice: t('You said no both times.'), changed: t('You changed your mind.') }[Library.verdict(e)] ?? t('Work on it, or let it rest?')), e.looks.length > 1 && days > 0 && quiet(t('%@ apart', t('%lld days', days)))),
      entrySlip(e, { dated: !!since(e) }), notTheSame(e),
      h('div.looks', {}, two.map((l, i) => {
        // The covered answer is not on the page at all until the flap moves.
        const cover = i === 0 && hidden, face = () => [h('small', {}, Day.short(D(l.on))), stamp(l.answer)], box = h('div.look', {}, cover ? h('small', {}, Day.short(D(l.on))) : face())
        if (cover) { const f = h('button.over', { on: { click: lift } }, flap(t('First answer'))); box.append(f); s.lift = () => { box.replaceChildren(...face().filter(Boolean), f); box.classList.add('lifting') } }
        return box
      })), hidden ? reason(e, s, e.looks.length) : two.filter(l => l.why || l.clip).map(l => h('div', {}, h('small', {}, Day.short(D(l.on))), l.why && h('p', {}, l.why), player(l.clip)))],
    buttons: hidden ? h('div.two.uneven', {}, link(t('Undo'), () => { s.closed = false; s.why = null; s.leave = null; library.undoSecond(e.id); render('swap') }), button(t('Open'), 'main', lift))
      : h('div.two', {}, button(t('Let it rest'), no ? 'main' : '', () => home(() => act(e.id, t('You let it rest'), () => library.rest(e.id)))), button(t('Work on it'), no ? '' : 'yes', () => open('plan', { id: e.id }))),
  })
  function lift() { if (!s.closed) return; s.leave?.(); s.closed = false; s.lift(); setTimeout(render, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420) }
  return page
}

const planRow = (name, text) => h('div', {}, h('small', {}, name), h('b', {}, text))
const working = e => sheet({
  more: ideaMenu(e), inside: [saidAgain(e), entrySlip(e, { full: true }), notTheSame(e), e.work && h('div.box', {}, planRow(t('First thing to test'), e.work.first), planRow(t('Stop if'), e.work.stop), planRow(t('Check day'), Day.weekday(D(e.work.check)))), historyOf(e)],
  buttons: h('div.two', {}, button(t('Let it rest'), '', () => home(() => act(e.id, t('You let it rest'), () => library.rest(e.id)))), button(t('Finished'), '', () => home(() => act(e.id, t('Finished'), () => library.finish(e.id))))),
})

function checkDay(e, s) {
  // A long sentence scrolls with the page, so it never pushes the buttons away.
  const long = e.work.stop.length > 70
  const end = (word, change) => home(() => act(e.id, word, () => { library.keepLearned(e.id); change() }))
  return sheet({
    more: ideaMenu(e), inside: [saidAgain(e), entrySlip(e), notTheSame(e), h('div.box', {}, planRow(t('You wanted to test'), e.work.first), long && planRow(t('You wanted to stop if'), e.work.stop)), h('label.asked.learned', {}, t('What did you learn?'), field({ name: t('What did you learn?'), hint: t('Optional'), value: e.draft?.learned ?? '', change: v => library.change(e.id, x => { x.draft = { first: '', stop: '', ...x.draft, learned: v } }) }))],
    buttons: s.going ? [headline(t('Check again in')), weeks(null, d => home(() => { library.keepLearned(e.id); library.keepGoing(e.id, d) })), link(t('Cancel'), () => { s.going = false; render() })]
      : [h('div', {}, !long && h('small', {}, t('You wanted to stop if')), !long && h('p.idea', {}, e.work.stop), headline(t('Did this happen?'))), h('div.two', {}, button(t('Yes, stop'), 'no', () => end(t('Stopped'), () => library.stop(e.id))), button(t('No, keep going'), 'yes', () => { s.going = true; render() })), link(t('Finished'), () => end(t('Finished'), () => library.finish(e.id)))],
  })
}

const rested = e => sheet({ more: ideaMenu(e), inside: [saidAgain(e, e.stage === 'finished' ? t('You finished this idea and said it again today.') : t('You let this idea rest and said it again today.')), entrySlip(e, { full: true }), historyOf(e), notTheSame(e)], buttons: button(t('Take it up again'), 'main', () => { library.wake(e.id); render('swap') }) })

function historyOf(e) {
  const all = [...e.looks.map(l => [l.on, label(l.answer) + (l.why ? '. ' + l.why : ''), l.clip]), ...(e.sayings ?? []).map(x => [x.on, said(t('Said again'), x.text), x.clip]), ...e.events.map(v => [v.on, eventText(v)])].map((x, i) => [x, i]).sort(([a, i], [b, j]) => D(a[0]) - D(b[0]) || i - j)
  return all.length ? h('div.history', {}, heading(t('History')), all.map(([[on, text, clip]]) => h('div', {}, h('small', {}, Day.long(D(on))), h('p', {}, text), player(clip))), e.learned && h('div', {}, h('small', {}, t('What you learned')), h('p', {}, e.learned))) : null
}

// ---- Files ----

const pick = (accept, multiple) => new Promise(yes => { const i = h('input', { type: 'file', accept, multiple, on: { change: () => yes([...i.files]), cancel: () => yes([]) } }); i.click() })
async function wordsOf(f) {
  const b = new Uint8Array(await f.arrayBuffer())
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('latin1').decode(b) }
}
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))

/** Notes from files of any kind, or a notes file made by First Thought. */
async function readFiles(files) {
  for (const f of files) if (/\.json$/i.test(f.name)) {
    const raw = JSON.parse(await f.text())
    if (raw.kind === 'first-thought-notes') return { pack: await readPack(raw) }
    if (raw.book) return { notes: readBackup(raw).notes.filter(n => !index.has(n.id)) }
  }
  const texts = []
  for (const f of files) if (!/\.json$/i.test(f.name) && f.size < 400_000) texts.push({ name: f.name, text: await wordsOf(f), changed: f.lastModified })
  return { notes: readNotes(texts, new Set(notes.map(n => n.id))) }
}
async function readPack(raw) {
  const { halves } = await import('./search.js'), wide = s => { const b = bytes(s); return halves(b.buffer, 0, b.length / 2) }
  const ideas = raw.ideas.filter(i => typeof i.id === 'string' && Day.parse(i.date)), p = { ideas, vectors: wide(raw.vectors), other: raw.other ? wide(raw.other) : null, words: raw.words ?? {}, opening: raw.opening?.length === 2 ? raw.opening : null }
  if (ideas.length !== raw.ideas.length || p.vectors.length !== ideas.length * 3 * 384) throw new Error('not complete')
  return p
}
/** The notes you have answered or joined with an idea. */
const used = () => new Set([...library.entries.flatMap(notesOf), ...library.book.pairs.filter(p => p.same).flatMap(p => [p.a, p.b])])
/** Some notes of a notes file, each with its own rows. */
function part(p, keeps) {
  const keep = p.ideas.flatMap((i, n) => keeps(i) ? [n] : []), cut = (a, w) => { const o = new Float32Array(keep.length * w); keep.forEach((n, i) => o.set(a.subarray(n * w, (n + 1) * w), i * w)); return o }
  return { ideas: keep.map(n => p.ideas[n]), vectors: cut(p.vectors, 3 * 384), other: p.other && cut(p.other, 384), words: p.words, opening: keep.length === p.ideas.length ? p.opening : null }
}
/** A new notes file takes the place of the old one. The old notes you have used stay, behind the new ones. */
function renew(old, p) {
  const have = new Set(p.ideas.map(i => i.id)), mine = used(), o = part(old, i => mine.has(i.id) && !have.has(i.id)), n = p.ideas.length
  const both = (a, b, w) => { const all = new Float32Array((n + o.ideas.length) * w); if (a) all.set(a); if (b) all.set(b, n * w); return all }
  return { ...p, ideas: [...p.ideas, ...o.ideas], vectors: both(p.vectors, o.vectors, 3 * 384), other: p.other || o.other ? both(p.other, o.other, 384) : null, words: { ...p.words, ...Object.fromEntries(o.ideas.map(i => [i.id, o.words[i.id]])) } }
}
async function add(found) {
  await stored()
  if (found.pack) {
    // A note that is in the notes file as well counts once.
    const p = pack ? renew(pack, found.pack) : found.pack, there = new Set(p.ideas.map(i => i.id)), left = notes.filter(n => !there.has(n.id))
    await store.putAll('main', [['pack', p], ['notes', left]]); pack = p; notes = left
  } else { const all = [...notes, ...found.notes.filter(n => !index.has(n.id))]; await store.put('main', 'notes', all); notes = all; preparing = 0 }
  channel?.postMessage('notes')
  arrange(); prepare()
}
/** Removes the notes, except the ones you have used and the ones another window has brought since. */
async function forget() {
  const mine = used(), here = index, keeps = i => mine.has(i.id) || !here.has(i.id)
  await stored()
  notes = notes.filter(keeps)
  if (pack) { pack = part(pack, keeps); if (!pack.ideas.length) pack = null }
  await store.put('main', 'notes', notes); await (pack ? store.put('main', 'pack', pack) : store.drop('main', 'pack')); channel?.postMessage('notes')
  arrange(); prepare()
}

const base64 = data => { const b = new Uint8Array(data); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s) }
/** The same file as the iPhone app writes, so ideas can move in both directions. */
async function backup() {
  try {
    // The used notes of a notes file go along as ordinary notes, the way their page shows them.
    const recordings = {}, mine = used(), taken = (pack?.ideas ?? []).filter(i => mine.has(i.id)).map(i => ({ id: i.id, on: i.date, text: whole(i) || (i.gist ? i.name + '\n' + i.gist : i.name) }))
    for (const [k, v] of await store.all('recordings')) recordings[k] = base64(v)
    const name = `First Thought ${Day.plain(now())}.json`, file = new File([JSON.stringify({ made: moment(now()), book: writeBook(library.book), notes: [...notes, ...taken], recordings })], name, { type: 'application/json' })
    if (iOS && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }) } catch (e) { if (e.name === 'AbortError') return; throw e } }
    else { const u = URL.createObjectURL(file); h('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 60_000) }
    library.update(b => { b.saved = moment(now()) }); render()
  } catch { tell(t('The backup could not be made.')) }
}
async function restore() {
  const [f] = await pick('.json,application/json', false)
  if (!f) return
  let b
  try { b = readBackup(JSON.parse(await f.text())) } catch { return tell(t('This file is not a First Thought backup.')) }
  const fresh = b.notes.filter(n => !index.has(n.id)), n = library.news(b.book).length + library.newPairs(b.book).length + fresh.length
  if (!n) return tell(t('Everything in this backup is already here.'))
  asks(t('This backup from %@ adds or updates %lld ideas and notes.', Day.long(D(b.made)), n), t('Add'), async () => {
    try {
      const here = new Set(await store.keys('recordings')), sounds = Object.entries(b.recordings).filter(([k]) => /^[\w-]+\.m4a$/.test(k) && !here.has(k)).map(([k, v]) => [k, bytes(v).buffer])
      if (sounds.length) await store.putAll('recordings', sounds)
      const was = library.book; library.restore(b.book)
      if (!await saving) { library.book = was; render(); throw new Error('not saved') }
      if (fresh.length) await add({ notes: fresh })
      render(); tell(t('Backup restored.'))
    } catch { tell(t('The backup could not be restored.')) }
  }, t('Cancel'), 'main')
}

// ---- Start ----

// Very large letters stay within what fits on a page.
if (parseFloat(getComputedStyle(document.documentElement).fontSize) > 26) document.documentElement.style.fontSize = '26px'
/** In a wide window the buttons stand beside the page, in a tall one right under it. Typing never moves the page around. */
let measured = 0
function measure() {
  if (innerWidth === measured && document.activeElement?.matches('input, textarea')) return
  measured = innerWidth
  const side = innerWidth >= 900 && innerWidth > innerHeight, c = document.documentElement.classList
  c.toggle('side', side); c.toggle('near', innerWidth >= 700 && !side)
}
measure(); addEventListener('resize', measure); addEventListener('focusout', () => setTimeout(measure, 400))
/** The page ends where the keyboard begins. */
const touch = matchMedia('(pointer: coarse)')
const fit = () => { const tall = visualViewport ? visualViewport.height * visualViewport.scale : innerHeight, e = document.documentElement; e.style.setProperty('--tall', tall + 'px'); if (e.classList.toggle('keys', touch.matches && tall < screen.height * 0.62)) document.activeElement?.closest('.why, .learned')?.scrollIntoView({ block: 'nearest' }) }
visualViewport?.addEventListener('resize', fit); visualViewport?.addEventListener('scroll', () => scrollTo(0, 0)); fit()
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e })
// Above a keyboard a button must not move away under the finger, so the field keeps the cursor until the tap is done.
addEventListener('mousedown', e => { if (document.documentElement.classList.contains('keys') && e.target.closest?.('button')) e.preventDefault() })
addEventListener('keydown', e => { if (e.key === 'Escape' && path.length && !document.querySelector('dialog')) back(); if (e.key === 'n' && !path.length && !outside() && !opening() && !document.querySelector('dialog') && !typing() && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); open('type') } })
let day = Day.plain(now())
/** A page left open over midnight shows the new day. */
const newDay = () => { if (library && !document.hidden && day !== Day.plain(now()) && !typing() && !opening()) { day = Day.plain(now()); render() } }
document.addEventListener('visibilitychange', () => document.hidden ? leave0() : newDay()); setInterval(newDay, 60_000)
/** Words being typed are kept when the page goes to the background. */
// The words are on the disk when the app goes away, and the field stays open.
function leave0() { path.at(-1)?.s.put?.() }

const tongue = pickLanguage(navigator.languages ?? [navigator.language])
let spoken = false
try {
  speak({ [tongue]: await (await fetch(`texts-${tongue}.json`)).json() }, [tongue]); spoken = true
  document.documentElement.lang = lang === 'pt-BR' ? 'pt-BR' : lang
  history.replaceState({ depth: 0 }, '')
  await openBook()
  await stored(); render(); prepare()
  addEventListener('online', again); document.addEventListener('visibilitychange', () => { if (!document.hidden) again() })
} catch (e) { console.warn(e); root.replaceChildren(bare(spoken ? t('Open First Thought in a normal window, not a private one.') : t('%@ could not be loaded.', 'First Thought'))) }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})

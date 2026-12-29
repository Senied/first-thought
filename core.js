// The rules of First Thought, the same as in the iPhone app: days, ideas, answers, the backup and notes from other apps.
// Nothing here touches the page, so Tools can check it without a browser. Moments are kept as text, "2026-12-28T11:00:00Z".

// ---- Words in six languages ----

let texts = {}, plurals = new Intl.PluralRules('en')
export let lang = 'en', locale = 'en-US'
export const LANGUAGES = { en: 'en-US', de: 'de', it: 'it', es: 'es', fr: 'fr', 'pt-BR': 'pt-BR' }

/** The first language on the list that the app speaks. */
export function pickLanguage(wanted) { for (const w of wanted) { const hit = Object.keys(LANGUAGES).find(k => w.toLowerCase().startsWith(k.slice(0, 2))); if (hit) return hit } return 'en' }

export function speak(all, wanted) {
  lang = pickLanguage(wanted)
  locale = LANGUAGES[lang]; texts = all[lang] ?? {}; plurals = new Intl.PluralRules(locale)
  styles.clear()
}

/** The text for a key, with its blanks filled in. A number chooses between one and many. */
export function t(key, ...blanks) {
  let s = texts[key] ?? key
  if (typeof s === 'object') {
    const n = blanks.find(b => typeof b === 'number'), form = plurals.select(n) === 'one' ? s.one : s.other
    s = s.format ? s.format.replace(/%\d\$#@n@/, form.replace('%lld', () => n.toLocaleString(locale))) : form
  }
  let i = 0
  const fill = b => typeof b === 'number' ? b.toLocaleString(locale) : b
  return s.replace(/%(?:(\d)\$)?(?:@|lld)/g, (_, n) => fill(n ? blanks[n - 1] : blanks[i++]))
}

// ---- Days ----

const styles = new Map()
// With the time zone in the key, because on a journey the days have to follow.
const show = (d, how) => { const k = new Date().getTimezoneOffset() + JSON.stringify(how); if (!styles.has(k)) styles.set(k, new Intl.DateTimeFormat(locale, { calendar: 'gregory', numberingSystem: 'latn', ...how })); return styles.get(k).format(d) }
const pad = (n, l = 2) => String(n).padStart(l, '0')

export const moment = d => new Date(Math.floor(d.getTime() / 1000) * 1000).toISOString().replace('.000Z', 'Z')
export const D = s => s instanceof Date ? s : new Date(s)

export const Day = {
  parse(s) { const m = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(s ?? ''); return m ? new Date(+m[1], m[2] - 1, +m[3], 12) : null },
  plain: d => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  long: d => show(d, { month: 'long', day: 'numeric', year: 'numeric' }),
  short: d => show(d, { month: 'long', day: 'numeric' }),
  weekday: d => show(d, { weekday: 'long', month: 'long', day: 'numeric' }),
  monthName: d => show(d, { month: 'long' }),
  month: d => show(d, { month: 'short', year: 'numeric' }),
  // Counted by the calendar, because a day is not always 24 hours long.
  between: (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5),
  adding: (n, d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds()),
  noon: d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12),
  /** "5 years and 9 months", "3 weeks", "1 day". Whole units, never rounded up. */
  span(a, b) {
    let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth()
    const on = n => { const last = new Date(a.getFullYear(), a.getMonth() + n + 1, 0).getDate(); return new Date(a.getFullYear(), a.getMonth() + n, Math.min(a.getDate(), last), 12) }
    if (Day.between(on(m), b) < 0) m--
    const y = Math.floor(m / 12), r = m % 12, d = Day.between(on(m), b)
    if (y > 0) return r > 0 ? t('%@ and %@', t('%lld years', y), t('%lld months', r)) : t('%lld years', y)
    if (r > 0) return t('%lld months', r)
    return d >= 14 ? Day.weeks(Math.floor(d / 7)) : t('%lld days', d)
  },
  weeks: n => t('%lld weeks', n),
}

// ---- Ideas ----

export const PREFIX = 'said-', NOTE = 'note-'
export const isYes = a => a === 'yes' || a === 'strongYes'
export const label = a => isYes(a) ? t('Yes') : t('No')
export const key = e => PREFIX + e.id
export const entryId = k => k.startsWith(PREFIX) ? k.slice(PREFIX.length).toUpperCase() : null
export const notesOf = e => (e.note ? [e.note] : []).concat(e.same)
export const wordings = e => [e.text, ...(e.sayings ?? []).map(s => s.text)].filter(Boolean)
export const year = i => parseInt(i.date) || 0
export const when = i => i.yearOnly ? String(year(i)) : Day.long(Day.parse(i.date) ?? new Date(0))

const ANSWERS = ['strongYes', 'yes', 'no', 'strongNo'], STAGES = ['said', 'covered', 'opened', 'working', 'resting', 'finished']
const KINDS = ['rested', 'madeRoom', 'tookUp', 'started', 'kept', 'stopped', 'finished']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const isMoment = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:?\d\d)$/.test(s) && !isNaN(new Date(s))

export const newEntry = (now, more = {}) => ({ id: crypto.randomUUID().toUpperCase(), made: moment(now), text: '', same: [], compared: false, stage: 'said', looks: [], question: 'M12', learned: '', events: [], ...more })

/** Reads one idea with care. Missing values get their usual ones. Returns null when something in it is unknown, and then it is kept untouched. */
export function readEntry(raw) {
  try {
    const need = ok => { if (!ok) throw 0 }, text = v => need(v === undefined || typeof v === 'string'), day = v => need(v === undefined || isMoment(v))
    const clean = o => { need(o && typeof o === 'object' && !Array.isArray(o)); return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)) }
    const e = clean(raw)
    need(UUID.test(e.id) && isMoment(e.made))
    e.id = e.id.toUpperCase()
    for (const k of ['text', 'clip', 'note', 'question', 'learned']) text(e[k])
    day(e.back); need(e.stage === undefined || STAGES.includes(e.stage)); need(e.same === undefined || (Array.isArray(e.same) && e.same.every(s => typeof s === 'string')))
    const list = v => { need(v === undefined || Array.isArray(v)); return (v ?? []).map(clean) }
    e.looks = list(e.looks).map(l => { need(ANSWERS.includes(l.answer) && isMoment(l.on)); text(l.why); text(l.clip); return { why: '', ...l } })
    e.events = list(e.events).map(v => { need(isMoment(v.on) && (v.kind === undefined || KINDS.includes(v.kind))); text(v.what); day(v.until); return { what: '', ...v } })
    if (e.sayings) e.sayings = list(e.sayings).map(s => { need(isMoment(s.on) && typeof s.text === 'string'); return s })
    if (e.work) { e.work = clean(e.work); need(typeof e.work.first === 'string' && typeof e.work.stop === 'string' && isMoment(e.work.check) && isMoment(e.work.since)) }
    if (e.draft) { e.draft = clean(e.draft); text(e.draft.first); text(e.draft.stop); text(e.draft.learned); day(e.draft.check) }
    return { text: '', same: [], compared: false, stage: 'said', question: 'M12', learned: '', ...e }
  } catch { return null }
}

export function readBook(raw) {
  if (!raw || typeof raw !== 'object' || (raw.entries && !Array.isArray(raw.entries))) throw new Error('not a book')
  const b = { entries: [], strange: [], joined: !!raw.joined, reminder: !!raw.reminder, reminderOffered: !!raw.reminderOffered, pairs: (raw.pairs ?? []).filter(p => p?.a && p?.b && isMoment(p.on)), ...(isMoment(raw.saved) ? { saved: raw.saved } : {}) }
  for (const r of raw.entries ?? []) { const e = readEntry(r); if (e) b.entries.push(e); else b.strange.push(r) }
  return b
}

export function writeBook(b) {
  const { entries, strange, ...rest } = b
  return { version: 2, entries: [...entries, ...strange], ...rest }
}

export function eventText(v) {
  switch (v.kind) {
    case 'rested': return t('You let it rest')
    case 'madeRoom': return t('Made room for another idea')
    case 'tookUp': return t('Taken up again')
    case 'started': return v.what ? t('Started work: %@', v.what) : t('Started work')
    case 'kept': return v.until ? t('Kept going. Next check: %@', Day.short(D(v.until))) : v.what
    case 'stopped': return t('Stopped. The condition was: %@', v.what)
    case 'finished': return t('Finished')
    default: return v.what
  }
}

const QUESTIONS = {
  M01: 'Have you looked at one real example yourself, exactly as it is?', M02: 'Can you say in one sentence what this is not?', M03: 'Can you name the best thing like this that already exists?',
  M04: 'Can you name another field where this already works?', M05: 'Can you name someone who would say no, and why?', M06: 'Do you know who will use this and what they get from it?',
  M07: 'Could a stranger continue this from your notes alone?', M08: 'Has something just become cheap that makes this possible now?', M09: 'Should this last for weeks or for decades?',
  M10: 'Could most of this run by itself, with you only checking it?', M11: 'Can you picture both the whole and one exact detail?',
}
export const question = id => t(QUESTIONS[id] ?? 'Do you already know what would make you stop?')

// ---- What you add ----

export const PLACES = 3, PAIRS_A_DAY = 3
const same2 = (p, a, b) => (p.a === a && p.b === b) || (p.a === b && p.b === a)

export class Library {
  /** `save` is called with the whole book after every change. */
  constructor(book, save = () => {}, now = () => new Date()) { this.book = book; this.save = save; this.now = now }

  update(edit) { const next = structuredClone(this.book); edit(next); this.book = next; this.save(next); return true }
  get entries() { return this.book.entries }
  get(id) { return this.book.entries.find(e => e.id === id) }
  about(note) { return this.book.entries.findLast(e => e.note === note) }
  put(e) { return this.update(b => { const i = b.entries.findIndex(x => x.id === e.id); if (i < 0) b.entries.push(structuredClone(e)); else b.entries[i] = structuredClone(e) }) }
  change(id, edit) { if (!this.get(id)) return false; return this.update(b => edit(b.entries.find(e => e.id === id))) }
  remove(id) { if (this.get(id)) this.update(b => { b.entries = b.entries.filter(e => e.id !== id) }) }

  /** Adds a new saying to the idea it repeats. One idea keeps one covered answer, however often you say it. */
  join(fresh, old) {
    const n = this.get(fresh)
    if (fresh === old || !n || !this.get(old) || n.looks.length) return false
    return this.update(b => {
      const o = b.entries.find(e => e.id === old)
      if (n.text) o.sayings = [...(o.sayings ?? []), { on: n.made, text: n.text, ...(n.clip ? { clip: n.clip } : {}), from: n.id }, ...(n.sayings ?? [])].sort((a, b) => D(a.on) - D(b.on))
      for (const k of notesOf(n)) if (k !== key(o) && !notesOf(o).includes(k)) o.same.push(k)
      b.entries = b.entries.filter(e => e.id !== fresh)
    })
  }

  /** The next Monday that is at least `least` days away. */
  static monday(today, least) { let d = Day.adding(least, today); while (d.getDay() !== 1) d = Day.adding(1, d); return Day.noon(d) }

  rule(id, answer) {
    const today = this.now(), e = this.get(id)
    if (!e || e.stage !== 'said' || e.looks.length) return
    this.change(id, e => { e.looks = [{ answer, on: moment(today), why: '' }]; e.stage = 'covered'; e.back = moment(Library.monday(today, 5)) })
  }
  undoFirst(id) { this.change(id, e => { if (e.looks.length === 1) { e.looks = []; e.stage = 'said'; delete e.back } }) }
  comeBack(id, day) { if (Day.between(this.now(), day) >= 0) this.change(id, e => { if (e.stage === 'covered') e.back = moment(Day.noon(day)) }) }
  ruleAgain(id, answer) {
    if (!this.isReady(id)) return
    const today = this.now()
    this.change(id, e => { e.looks.push({ answer, on: moment(today), why: '' }); e.stage = 'opened'; delete e.back })
  }
  undoSecond(id) { const today = this.now(); this.change(id, e => { if (e.stage === 'opened' && e.looks.length >= 2) { e.looks.pop(); e.stage = 'covered'; e.back = moment(today) } }) }
  isDue(d) { return !!d && Day.between(D(d), this.now()) >= 0 }
  isReady(id) { const e = this.get(id); return e?.stage === 'covered' && this.isDue(e.back) }

  static verdict(e) {
    if (e.looks.length < 2) return null
    const [a, b] = e.looks.slice(-2).map(l => isYes(l.answer))
    return a !== b ? 'changed' : b ? 'yesTwice' : 'noTwice'
  }

  log(e, kind, more = {}) { e.events.push({ on: moment(this.now()), what: '', kind, ...more }) }
  rest(id, kind = 'rested') { this.change(id, e => { e.stage = 'resting'; delete e.back; this.log(e, kind) }) }
  wake(id) { this.change(id, e => { e.stage = e.looks.length ? 'opened' : 'said'; delete e.back; this.log(e, 'tookUp') }) }
  later(id) { this.change(id, e => { e.back = moment(Library.monday(this.now(), 1)) }) }

  get working() { return this.entries.filter(e => e.stage === 'working' && e.work).sort((a, b) => D(a.work.check) - D(b.work.check)) }

  start(id, first, stop, check) {
    const a = first.trim(), b = stop.trim(), today = this.now(), e = this.get(id)
    if (this.working.length >= PLACES || !a || !b || Day.between(today, check) < 1 || !e || e.stage === 'working') return false
    return this.change(id, e => { e.stage = 'working'; delete e.back; delete e.draft; e.work = { first: a, stop: b, check: moment(Day.noon(check)), since: moment(today) }; this.log(e, 'started', { what: a }) })
  }
  keepGoing(id, check) { if (Day.between(this.now(), check) < 1) return false; return this.change(id, e => { if (e.work) e.work.check = moment(Day.noon(check)); this.log(e, 'kept', { until: moment(check) }) }) }
  stop(id) { this.change(id, e => { e.stage = 'resting'; delete e.back; this.log(e, 'stopped', { what: e.work?.stop ?? '' }) }) }
  finish(id) { this.change(id, e => { e.stage = 'finished'; delete e.back; this.log(e, 'finished') }) }
  keepLearned(id) { this.change(id, e => { const w = (e.draft?.learned ?? '').trim(); if (w) e.learned = e.learned ? e.learned + '\n' + w : w; delete e.draft }) }

  /** Check dates first, then second looks, then open decisions, then saved ideas without an answer. */
  get today() {
    const by = (a, b) => D(a.back ?? a.made) - D(b.back ?? b.made), of = stage => this.entries.filter(e => e.stage === stage).sort(by), free = e => !e.back || this.isDue(e.back)
    return [...this.working.filter(e => this.isDue(e.work.check)).map(e => ['check', e.id]), ...of('covered').filter(e => this.isDue(e.back)).map(e => ['look', e.id]),
      ...of('opened').filter(free).map(e => ['decide', e.id]), ...of('said').filter(free).map(e => ['rule', e.id])]
  }
  get coming() { return this.entries.filter(e => e.stage !== 'working' && e.back && !this.isDue(e.back)).sort((a, b) => D(a.back) - D(b.back)) }
  get resting() { const last = e => D(e.events.at(-1)?.on ?? e.made); return this.entries.filter(e => e.stage === 'resting' || e.stage === 'finished').sort((a, b) => last(b) - last(a)) }

  /** At most three pairs a day, and none after you found two that belong together. */
  get pairsLeft() { const now = this.book.pairs.filter(p => Day.between(D(p.on), this.now()) === 0); return now.some(p => p.same) ? 0 : Math.max(0, PAIRS_A_DAY - now.length) }
  judge(a, b, same) { const on = moment(this.now()); this.update(k => { k.pairs = [...k.pairs.filter(p => !same2(p, a, b)), { a, b, same, on }] }) }
  unjudge(a, b) { this.update(k => { k.pairs = k.pairs.filter(p => !same2(p, a, b)) }) }

  // ---- Backup: the same file as the iPhone app writes ----

  news(b) {
    const joined = new Set(this.entries.flatMap(e => (e.sayings ?? []).map(s => s.from).filter(Boolean)))
    return b.entries.filter(e => { const mine = this.get(e.id); return mine ? !alike(Library.merged(mine, e), mine) : !joined.has(e.id) })
  }

  /** Decisions about two notes that were not made here yet. */
  newPairs(b) { return b.pairs.filter(p => !this.book.pairs.some(x => same2(x, p.a, p.b))) }

  /** Two versions of one idea: the state of the one with the latest answer or event, and every answer, reason, saying and event of both. */
  static merged(mine, other) {
    const last = e => Math.max(...[e.made, ...e.looks.map(l => l.on), ...e.events.map(v => v.on), ...(e.sayings ?? []).map(s => s.on)].map(s => +D(s))) / 1000
    const near = (a, b) => Math.abs(D(a) - D(b)) < 1500, steps = e => e.looks.length + e.events.length, by = (a, b) => D(a.on) - D(b.on)
    const later = last(other) - last(mine), newer = later > 1.5 || (later > -1.5 && steps(other) > steps(mine)), o = newer ? mine : other, e = structuredClone(newer ? other : mine)
    for (const l of o.looks) {
      const hit = e.looks.find(x => near(x.on, l.on))
      if (hit) { hit.why ||= l.why; if (!hit.clip && l.clip) hit.clip = l.clip } else e.looks.push(structuredClone(l))
    }
    e.looks.sort(by)
    e.events.push(...o.events.filter(v => !e.events.some(x => near(x.on, v.on) && x.kind === v.kind)).map(v => structuredClone(v))); e.events.sort(by)
    const more = (o.sayings ?? []).filter(s => !(e.sayings ?? []).some(x => near(x.on, s.on) && x.text === s.text))
    if (more.length) e.sayings = [...(e.sayings ?? []), ...structuredClone(more)].sort(by)
    e.same.push(...o.same.filter(s => !e.same.includes(s)))
    e.text ||= o.text; e.learned ||= o.learned
    if (!e.clip && o.clip) e.clip = o.clip
    if (!e.work && o.work) e.work = structuredClone(o.work)
    // One answer alone is always a covered one, so it never opens by coming from another file.
    if (o.stage === 'covered' && e.looks.length === 1 && (e.stage === 'said' || e.stage === 'resting')) { e.stage = 'covered'; e.back = o.back }
    return e
  }

  /** Adds what is missing. Nothing already here gets lost, and restoring twice adds nothing. */
  restore(b) {
    const fresh = this.news(b), judged = this.newPairs(b)
    return this.update(me => {
      for (let e of fresh) {
        const i = me.entries.findIndex(x => x.id === e.id)
        e = i < 0 ? structuredClone(e) : Library.merged(me.entries[i], e)
        if (e.stage === 'working' && me.entries.filter(x => x.stage === 'working' && x.id !== e.id).length >= PLACES) e.stage = 'opened'
        if (i < 0) me.entries.push(e); else me.entries[i] = e
      }
      me.pairs.push(...judged)
      me.joined ||= b.joined
    })
  }
}

/** The same content, whatever the order of the parts. */
export function alike(a, b) {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  const k = o => Object.keys(o).filter(x => o[x] !== undefined)
  return k(a).length === k(b).length && k(a).every(x => alike(a[x], b[x]))
}

/** Reads a backup. Throws when it is another kind of file. */
export function readBackup(raw) {
  if (!raw?.book || !isMoment(raw.made)) throw new Error('not a backup')
  return { made: raw.made, book: readBook(raw.book), notes: (raw.notes ?? []).filter(n => typeof n?.id === 'string' && typeof n.text === 'string' && Day.parse(n.on)), recordings: raw.recordings ?? {} }
}

// ---- One idea as plain text. A covered answer is written as "covered". ----

const line = (a, b) => t('%@: %@', a, b)
export const said = (word, text) => line(word, text)

export function brief(e, title, times) {
  const s = [title, Day.long(D(e.made))]
  if (times.length) s.push(t('Earlier times') + '\n' + times.map(i => line(when(i), i.name)).join('\n'))
  if (e.stage === 'covered') s.push(t('Comes back on %@', e.back ? Day.weekday(D(e.back)) : ''))
  else if (e.looks.length) s.push(t('Is this worth a week of my time?') + '\n' + e.looks.map(l => line(Day.long(D(l.on)), label(l.answer) + (l.why ? '. ' + l.why : ''))).join('\n'))
  if (e.work) {
    s.push(t('First thing to test') + '\n' + e.work.first, t('Stop if') + '\n' + e.work.stop)
    if (e.stage === 'working') s.push(t('Check day') + '\n' + Day.long(D(e.work.check)))
  }
  if (e.learned) s.push(t('What I learned') + '\n' + e.learned)
  if (e.events.length) s.push(t('History') + '\n' + e.events.map(v => line(Day.long(D(v.on)), eventText(v))).join('\n'))
  return s.join('\n\n')
}

/** The whole text of a note you brought yourself, when the page does not show it already. */
export const whole = i => i.id.startsWith('note-') && i.text !== i.name && i.text !== i.gist ? i.text : ''

export function noteBrief(i) {
  const s = [i.name + (i.gist ? '\n' + i.gist : ''), when(i) + (i.credit ? '\n' + i.credit : '')]
  if (i.quote) s.push(`"${i.quote}"`)
  if (whole(i)) s.push(whole(i))
  return s.join('\n\n')
}

// ---- Notes from other apps ----

const short = (s, most, keep) => s.length > most ? s.slice(0, keep).split(' ').slice(0, -1).join(' ') + '\u2026' : s

/** The first line is the name, the rest is the note. */
export function noteIdea(n) {
  const text = n.text.trim(), body = n.text.replace(/^\n+/, ''), cut = body.indexOf('\n'), head = (cut < 0 ? body : body.slice(0, cut)).trim(), tail = cut < 0 ? '' : body.slice(cut + 1).trim()
  const first = head.replace(/^[#*\->_ ]+/, '').replace(/^[*_ ]+|[*_ ]+$/g, ''), rest = first.length > 90 ? text : tail
  const name = short(first, 90, 80)
  return { id: n.id, date: n.on, name, gist: short(rest, 220, 200), title: name, text, voice: 'own', model: 'M12', state: 'open', twins: [], kin: [] }
}

/** A short, stable mark, so bringing the same note twice adds nothing. */
export function mark(s) {
  let h = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n)
  return h.toString(36)
}

const valid = (y, m, d, now) => { const s = `${y}-${pad(m)}-${pad(d)}`, day = Day.parse(s); return day && Day.plain(day) === s && day <= Day.adding(1, now) ? s : null }

/** Finds "2021-03-09", "2021_03_09", "20210309", "9.3.2021" in a text. */
export function dayIn(s, now = new Date()) {
  let m = /(?:^|\D)((?:19|20)\d\d)[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(s)
  if (m) return valid(m[1], m[2], m[3], now)
  m = /(?:^|\D)(\d{1,2})\.(\d{1,2})\.((?:19|20)\d\d)(?!\d)/.exec(s)
  return m ? valid(m[3], m[2], m[1], now) : null
}

const isDayLine = l => l.length < 60 && ((l.slice(Math.max(0, l.indexOf(':'))).match(/\p{L}/gu) ?? []).length < 13) && /^\W*(?:date|created|datum|erstellt|data|creat[ao]|fecha|cread[ao]|créée?|criad[ao])(?![\p{L}\p{N}_])[^:]{0,20}:/iu.test(l) && dayIn(l)

/** `files`: { name, text, changed }. One file is one note. */
export function readNotes(files, known = new Set(), now = new Date(), limit = 5000) {
  const seen = new Set(known), out = []
  for (const f of files) {
    if (out.length >= limit) break
    const raw = f.text.replaceAll('\r\n', '\n').replaceAll('\uFEFF', ''), end = raw.startsWith('---\n') ? raw.indexOf('\n---', 3) : -1, name = f.name.replace(/\.[^.]+$/, '')
    let head = end < 0 ? '' : raw.slice(0, end), text = end < 0 ? raw : raw.slice(end + 4)
    if (!head) { const l = text.split('\n').filter(Boolean).slice(0, 4).find(isDayLine); if (l) { head = l; text = text.replace(l, () => '') } }
    if (text.trim().length < 12) continue
    const dated = head.toLowerCase().split('\n').filter(l => dayIn(l, now)), pick = dated.find(l => l.includes('creat')) ?? dated.find(l => l.startsWith('date') && !l.includes('modif'))
    const on = (pick && dayIn(pick, now)) ?? dayIn(head, now) ?? dayIn(name, now) ?? Day.plain(new Date(Math.min(f.changed ?? now, now)))
    const titled = text.trim().includes('\n') || text.length < 200 ? text.trim() : name + '\n' + text.trim(), id = NOTE + mark(on + titled)
    if (!seen.has(id)) { seen.add(id); out.push({ id, on, text: titled }) }
  }
  return out.sort((a, b) => a.on < b.on ? -1 : a.on > b.on ? 1 : a.id < b.id ? -1 : 1)
}

export const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const stem = w => { for (const [end, least] of [['ing', 7], ['ed', 6], ['s', 5]]) if (w.length >= least && w.endsWith(end) && !w.endsWith('ss')) return w.slice(0, -end.length); return w }

/** Positions of the notes that hold every typed word: in the name, then exact words, then other endings, each newest first. */
export function lookup(folded, query) {
  const q = fold(query).split(/\s+/).filter(Boolean), stems = q.map(stem), named = [], exact = [], close = []
  if (q.length) for (let i = folded.length - 1; i >= 0; i--) { if (q.every(w => folded[i].includes(w))) { const name = folded[i].split('\n', 1)[0]; (q.every(w => name.includes(w)) ? named : exact).push(i) } else if (stems.every(w => folded[i].includes(w))) close.push(i) }
  return [...named, ...exact, ...close]
}
export const foldIdea = i => fold([i.name, i.gist, whole(i), i.quote ?? '', year(i)].join('\n'))

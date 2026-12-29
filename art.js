// The printed look: patterns for the years, the sea, the dots. Drawn, not loaded.

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Draws on a canvas in its real size, and again when its size or the light changes. */
const drawn = new Set(), sized = new ResizeObserver(all => { for (const e of all) e.target.paint?.() })
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { for (const c of drawn) if (c.isConnected) c.paint(); else drawn.delete(c) })
export function canvas(draw, cls = '') {
  const c = document.createElement('canvas')
  c.className = cls; c.setAttribute('aria-hidden', 'true')
  c.paint = () => {
    const w = c.clientWidth, h = c.clientHeight, s = Math.min(3, devicePixelRatio || 1)
    if (!w || !h) return
    if (c.width !== Math.round(w * s) || c.height !== Math.round(h * s)) { c.width = Math.round(w * s); c.height = Math.round(h * s) }
    const g = c.getContext('2d')
    g.setTransform(s, 0, 0, s, 0, 0); g.clearRect(0, 0, w, h)
    draw(g, w, h)
  }
  drawn.add(c); sized.observe(c)
  return c
}

const circle = (p, x, y, r) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, 2 * Math.PI) }
const poly = (p, pts) => { pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath() }

/** One traditional print pattern for each year. The same year always looks the same. */
export function pattern(g, w, h, year, u = 17, color = css('--ink')) {
  const line = u * 0.085, p = new Path2D(), even = n => n % 2 === 0
  const each = (dx, dy, f) => { for (let r = -1; r <= Math.floor(h / dy) + 2; r++) for (let c = -1; c <= Math.floor(w / dx) + 2; c++) f(c, r, c * dx, r * dy) }
  g.fillStyle = g.strokeStyle = color; g.lineWidth = line
  switch (year) {
    case 2016: // waves
      for (let r = 0; r <= h / (u * 0.3) + 3; r++) for (let c = -1; c <= w / u + 3; c++) for (const k of [1, 0.66, 0.33]) {
        const q = new Path2D(); circle(q, (c + (even(r) ? 0 : 0.5)) * u * 1.2, r * u * 0.3, u * 0.6 * k)
        if (k === 1) { g.fillStyle = css('--sand'); g.fill(q) }
        g.stroke(q)
      }
      return
    case 2017: { // hemp leaf
      const a = u * 1.3, b = a * 0.866
      each(a, b, (c, r, ox, y) => { const x = ox + (even(r) ? 0 : a / 2); for (const s of [-1, 1]) { const t = [[x, y], [x + a, y], [x + a / 2, y + s * b]], m = [x + a / 2, y + s * b / 3]; poly(p, t); for (const v of t) { p.moveTo(...m); p.lineTo(...v) } } })
      g.lineWidth = line * 0.8; g.stroke(p); return
    }
    case 2018: each(u * 0.6, u * 0.6, (c, r, x, y) => { if (even(c + r)) circle(p, x, y, u * 0.6) }); g.stroke(p); return // seven treasures
    case 2019: each(u * 0.55, u * 0.55, (c, r, x, y) => { if (even(c + r)) p.rect(x, y, u * 0.55, u * 0.55) }); g.fill(p); return // checks
    case 2020: each(u * 0.8, u * 0.7, (c, r, x, y) => poly(p, [[x, y + u * 0.7], [x + u * 0.8, y + u * 0.7], [x + u * 0.4, y]])); g.fill(p); return // scales
    case 2021: { // arrow feathers
      const a = u * 0.62, b = u * 1.3, d = a * 0.7
      each(a, b, (c, r, x, oy) => { const up = even(c), y = oy + (up ? 0 : b / 2); poly(p, [[x, y + (up ? 0 : d)], [x + a, y + (up ? d : 0)], [x + a, y + b / 2 + (up ? d : 0)], [x, y + b / 2 + (up ? 0 : d)]]) })
      g.fill(p); return
    }
    case 2022: { // tortoise shell
      const a = u * 0.5, b = a * Math.sqrt(3)
      each(b, a * 1.5, (c, r, ox, y) => { const x = ox + (even(r) ? 0 : b / 2); for (const k of [1, 0.45]) poly(p, [0, 1, 2, 3, 4, 5].map(i => [x + a * k * Math.sin(i * Math.PI / 3), y + a * k * Math.cos(i * Math.PI / 3)])) })
      g.stroke(p); return
    }
    case 2023: // rising steam
      for (let c = -1; c <= (w / u + 3) * 2; c++) { const x = c * u * 0.6, s = even(c) ? 1 : -1; p.moveTo(x, -u); for (let y = -u; y < h + u; y += 2) p.lineTo(x + s * Math.sin(y / u * Math.PI / 1.1) * u * 0.2, y) }
      g.lineWidth = line * 1.7; g.stroke(p); return
    case 2024: each(u * 0.36, u * 0.31, (c, r, x, y) => circle(p, x + (even(r) ? 0 : u * 0.18), y, u * 0.09)); g.fill(p); return // sharkskin
    case 2025: // cypress weave
      each(u * 0.5, u * 0.5, (c, r, x, y) => { if (!even(c + r)) return; const s = even(r) ? 1 : -1; for (const k of [-1, 0, 1]) { const q = k * u * 0.17; p.moveTo(x - u * 0.36, y - s * u * 0.36 + q); p.lineTo(x + u * 0.36, y + s * u * 0.36 + q) } })
      g.stroke(p); return
    default: // speed lines
      for (let y = -w, k = 0; y < h + w; k++) { const t = [0.10, 0.04, 0.20, 0.06, 0.13, 0.03][k % 6] * u; poly(p, [[0, y + w * 0.6], [w, y], [w, y + t], [0, y + t + w * 0.6]]); y += t + [0.20, 0.13, 0.24, 0.16][k % 4] * u }
      g.fill(p)
  }
}
export const yearCanvas = (year, u, color) => canvas((g, w, h) => pattern(g, w, h, year, u, color && css(color)), 'pattern')

/** A printed dot screen. `level` from 0 to 1 sets how dense it is at a point. */
export const dots = (color, step, level, cls) => canvas((g, w, h) => {
  const p = new Path2D()
  for (let y = 0, r = 0; y < h + step; y += step * 0.866, r++) for (let x = r % 2 ? step / 2 : 0; x < w + step; x += step) { const q = Math.max(0, Math.min(1, level(x / w, y / h))) * step * 0.62; if (q > 0.4) circle(p, x, y, q) }
  g.fillStyle = css(color); g.fill(p)
}, cls)

// ---- The sea ----

const still = matchMedia('(prefers-reduced-motion: reduce)')
/** The printed sea under the sun. It lies still a few seconds after the last touch. */
export function sea() {
  let time = 2.2, last = 0, until = 0, running = false
  const c = canvas((g, w, h) => waves(g, w, h, time), 'sea')
  const step = now => {
    if (!c.isConnected || now > until || document.hidden || still.matches) { running = false; last = 0; return }
    if (now - last > 30) { time += last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; c.paint() }
    requestAnimationFrame(step)
  }
  c.wake = () => { until = performance.now() + 6000; if (!running) { running = true; requestAnimationFrame(step) } }
  return c
}

const AIR = 16
function waves(g, w, h, time) {
  const swell = 0.3, below = 40, [seaColor, paper, ink] = ['--sea', '--paper', '--ink'].map(css)
  for (let r = 0; r < 5; r++) {
    // A wide screen gets more waves, not bigger ones.
    const f = r / 4, unit = Math.min(w, 480) / (6.2 - 2.6 * f), base = AIR + (h - AIR - below) * (0.16 + 0.17 * r), even = r % 2 === 0, lead = even ? 1 : -1, line = 2 + 1.1 * f
    const high = unit * (0.13 + 0.36 * swell * (0.65 + 0.35 * Math.sin(time * 2.1 + r * 1.7))), shift = (time * (9 + 13 * f) * (even ? 1 : -0.8)) % unit
    const tips = [], top = new Path2D(), trace = (p, dy) => {
      let x = -2 * unit + shift
      p.moveTo(x, base + dy)
      for (; x < w + 2 * unit; x += unit) {
        const tx = x + unit * (0.5 + 0.17 * lead), ty = base - high + dy, y = base + dy
        p.bezierCurveTo(x + unit * 0.24, y + high * 0.12, x + unit * (0.36 + 0.06 * lead), y - high, tx, ty)
        p.bezierCurveTo(x + unit * (0.56 + 0.08 * lead), y - high * 0.35, x + unit * 0.78, y + high * 0.12, x + unit, y)
        if (!dy) tips.push([tx, ty])
      }
      return x
    }
    const body = new Path2D(), end = trace(body, 0)
    body.lineTo(end, h + 9); body.lineTo(-2 * unit, h + 9); body.closePath()
    g.fillStyle = even ? seaColor : paper; g.fill(body)
    const inner = new Path2D(); trace(inner, unit * 0.085); trace(inner, unit * 0.17)
    g.strokeStyle = even ? paper : seaColor; g.lineWidth = line * 0.55; g.stroke(inner)
    tips.length = 0; trace(top, 0)
    g.strokeStyle = ink; g.lineWidth = line; g.lineJoin = 'round'; g.stroke(top)
    const foam = new Path2D()
    for (const [x, y] of tips) [0.030, 0.022, 0.014].forEach((q, k) => circle(foam, x + lead * unit * (0.05 + 0.06 * k), y - unit * 0.04 * (k + 1) * Math.min(1, high / unit * 4), unit * q))
    g.fillStyle = paper; g.fill(foam); g.lineWidth = line * 0.5; g.stroke(foam)
  }
}

// ---- Torn paper ----

const BITES = [0, 7, -4, 9, 2, -8, 5, -2, 10, -6, 3, -9, 6, 1, -5, 8, -3, 4, -7, 9, 0, -6, 7, -1, 5, -8, 2, 0]
/** The outline of one half. The two halves of the same tear fit exactly. */
export function torn(right, w, h, over = 0) {
  const edge = right ? w : over, flat = right ? 0 : w + over
  return `M${flat} 0` + BITES.map((b, i) => `L${edge + b} ${(h * i / (BITES.length - 1)).toFixed(1)}`).join('') + `L${flat} ${h}Z`
}

// ---- Symbols ----

const SYMBOLS = {
  back: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  search: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L21 21', pen: 'M4 20l1-4.5L16.5 4a2.1 2.1 0 013 0l.5.5a2.1 2.1 0 010 3L8.500 19 4 20zM14 6.500l3.500 3.500',
  tray: 'M3 13l3-8h12l3 8v6H3v-6zM3 13h5.500l1.500 3h4l1.500-3H21', dots: 'M5 12h.01M12 12h.01M19 12h.01', share: 'M12 15V3.500M8 7l4-4 4 4M7 10.500H5V21h14V10.500h-2',
  bring: 'M12 3v11M8 10.500l4 4 4-4M4 14v6h16v-6', save: 'M12 15V4M8 7.500l4-4 4 4M4 14v6h16v-6', restore: 'M4 12a8 8 0 108-8 8.500 8.500 0 00-6 2.500L4 8.500M4 4v4.500h4.500', page: 'M6 3h8l4 4v14H6zM9 11h6M9 15h6',
  day: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500V7M15.500 3.500V7', play: 'M7 4.500v15l12-7.500z', stop: 'M6 6h12v12H6z', phone: 'M7 2.500h10v19H7zM11 18.500h2',
}
export function symbol(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `symbol i-${name} ${cls}`); s.setAttribute('aria-hidden', 'true')
  p.setAttribute('d', SYMBOLS[name]); s.append(p)
  return s
}

// Variable-width stroke geometry for InkChat.
// Pointer samples -> stabilized centerline -> pressure/speed width -> SVG ribbon.
// The parameter model mirrors the recovered GoodNotes pen config; rendering is
// InkChat's own SVG path pipeline (no GoodNotes runtime assets).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const fmt = (v) => Math.round(v * 100) / 100

function inputPoint(sample) {
  const x = num(sample && sample.x)
  const y = num(sample && sample.y)
  const t = num(sample && sample.t, 0)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return {
    x,
    y,
    t,
    pressure: clamp(num(sample && sample.pressure, 0), 0, 1),
    tiltX: num(sample && sample.tiltX, 0),
    tiltY: num(sample && sample.tiltY, 0),
    pointerType: (sample && sample.pointerType) || 'mouse'
  }
}

/**
 * Incremental stroke builder. Keep one instance per pointer gesture.
 */
export class InkStroke {
  constructor(config = {}) {
    this.cfg = {
      thickness: Math.max(0.1, num(config.thickness, 4)),
      pressureSensitivity: clamp(Math.round(num(config.pressureSensitivity, 2)), 0, 4),
      stabilization: clamp(num(config.stabilization, 0), 0, 100),
      sharpness: clamp(Math.round(num(config.sharpness, 2)), 0, 4),
      speedSensing: config.speedSensing !== false,
      adjustPressureBySpeed: config.adjustPressureBySpeed !== false,
      pencilThicknessExponent: clamp(num(config.pencilThicknessExponent, 0.5), 0.2, 1.2),
      penType: num(config.penType, 0)
    }
    this.points = []
    this._lastRaw = null
    this._sx = 0
    this._sy = 0
  }

  get length() {
    return this.points.length
  }

  add(sample) {
    const p = inputPoint(sample)
    if (!p) return false

    const cfg = this.cfg
    if (!this._lastRaw) {
      this._sx = p.x
      this._sy = p.y
    } else {
      const dt = Math.max(1, p.t - this._lastRaw.t)
      const stab = cfg.stabilization / 100
      // Time-based EMA: short bursts still converge, slow handwriting gets
      // stronger smoothing at the same slider value.
      const tau = 0.5 + 55 * stab
      const alpha = 1 - Math.exp(-dt / tau)
      this._sx += alpha * (p.x - this._sx)
      this._sy += alpha * (p.y - this._sy)
      const maxLag = 1 + 6 * stab
      const lag = Math.hypot(p.x - this._sx, p.y - this._sy)
      if (lag > maxLag) {
        const k = maxLag / lag
        this._sx = p.x - (p.x - this._sx) * k
        this._sy = p.y - (p.y - this._sy) * k
      }
    }

    let speedFactor = 1
    if (this._lastRaw) {
      const dtSec = Math.max(1, p.t - this._lastRaw.t) / 1000
      const dist = Math.hypot(p.x - this._lastRaw.x, p.y - this._lastRaw.y)
      const speed = dist / dtSec // px/s
      if (cfg.speedSensing && cfg.adjustPressureBySpeed) {
        speedFactor = clamp(Math.pow(1 + 0.0015 * speed, -0.35), 0.45, 1)
      }
    }

    // A mouse/touch has no useful pressure signal: treat it as full pressure
    // so the configured thickness remains the nominal width.
    let rawPressure = p.pointerType === 'pen' ? p.pressure : 1
    const sens = cfg.pressureSensitivity / 4
    let pressure = 1 - sens + sens * rawPressure
    if (cfg.adjustPressureBySpeed && cfg.speedSensing) pressure *= speedFactor
    pressure = clamp(pressure, 0.05, 1)

    let width
    if (cfg.penType === 1) {
      width = cfg.thickness * Math.pow(pressure, cfg.pencilThicknessExponent)
    } else {
      width = cfg.thickness * pressure
    }
    width = Math.max(0.12, width)

    this.points.push({
      x: this._sx,
      y: this._sy,
      width,
      pressure,
      t: p.t,
      tiltX: p.tiltX,
      tiltY: p.tiltY
    })
    this._lastRaw = p
    return true
  }

  /**
   * Per-point render widths including the end taper chosen by sharpness.
   */
  widths() {
    const pts = this.points
    const n = pts.length
    if (!n) return []
    const out = new Array(n)
    for (let i = 0; i < n; i++) out[i] = pts[i].width
    const sharp = clamp(this.cfg.sharpness, 0, 4) / 4
    if (sharp <= 0 || n < 3) return out

    const taperLen = Math.max(2, this.cfg.thickness * 2.5)
    const minFactor = 1 - 0.88 * sharp
    const factors = new Float64Array(n)
    factors.fill(1)

    let acc = 0
    for (let i = 1; i < n; i++) {
      const dx = pts[i].x - pts[i - 1].x
      const dy = pts[i].y - pts[i - 1].y
      acc += Math.hypot(dx, dy)
      const ramp = clamp(acc / taperLen, 0, 1)
      factors[i] *= minFactor + (1 - minFactor) * ramp
    }
    acc = 0
    for (let i = n - 2; i >= 0; i--) {
      const dx = pts[i + 1].x - pts[i].x
      const dy = pts[i + 1].y - pts[i].y
      acc += Math.hypot(dx, dy)
      const ramp = clamp(acc / taperLen, 0, 1)
      factors[i] *= minFactor + (1 - minFactor) * ramp
    }
    // Apply both end tapers to the first/last point as well.
    out[0] *= minFactor
    out[n - 1] *= minFactor
    for (let i = 1; i < n - 1; i++) out[i] *= factors[i]
    for (let i = 0; i < n; i++) out[i] = Math.max(0.12, out[i])
    return out
  }

  outline() {
    const pts = this.points
    const n = pts.length
    if (!n) return []
    const widths = this.widths()
    if (n === 1) {
      const r = Math.max(widths[0] * 0.5, 0.35)
      const poly = []
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2
        poly.push([pts[0].x + Math.cos(a) * r, pts[0].y + Math.sin(a) * r])
      }
      return poly
    }

    const normals = new Array(n)
    for (let i = 0; i < n; i++) {
      let a = pts[i === 0 ? 0 : i - 1]
      let b = pts[i === n - 1 ? n - 1 : i + 1]
      let dx = b.x - a.x
      let dy = b.y - a.y
      let len = Math.hypot(dx, dy)
      if (len < 1e-4) {
        // Degenerate run of identical points: search forward then backward.
        for (let j = i + 1; j < n && len < 1e-4; j++) {
          dx = pts[j].x - pts[i].x
          dy = pts[j].y - pts[i].y
          len = Math.hypot(dx, dy)
        }
        for (let j = i - 1; j >= 0 && len < 1e-4; j--) {
          dx = pts[i].x - pts[j].x
          dy = pts[i].y - pts[j].y
          len = Math.hypot(dx, dy)
        }
      }
      normals[i] = len < 1e-4 ? [0, 1] : [-dy / len, dx / len]
    }

    const left = []
    const right = []
    for (let i = 0; i < n; i++) {
      const r = Math.max(widths[i] * 0.5, 0.1)
      const nx = normals[i][0]
      const ny = normals[i][1]
      left.push([pts[i].x + nx * r, pts[i].y + ny * r])
      right.push([pts[i].x - nx * r, pts[i].y - ny * r])
    }

    const poly = left.slice()
    const endTheta = Math.atan2(normals[n - 1][1], normals[n - 1][0])
    const endR = Math.max(widths[n - 1] * 0.5, 0.1)
    for (let s = 1; s <= 5; s++) {
      const a = endTheta - (s * Math.PI) / 6
      poly.push([pts[n - 1].x + Math.cos(a) * endR, pts[n - 1].y + Math.sin(a) * endR])
    }
    for (let i = n - 1; i >= 0; i--) poly.push(right[i])

    const startTheta = Math.atan2(normals[0][1], normals[0][0])
    const startR = Math.max(widths[0] * 0.5, 0.1)
    for (let s = 1; s <= 5; s++) {
      const a = startTheta + Math.PI - (s * Math.PI) / 6
      poly.push([pts[0].x + Math.cos(a) * startR, pts[0].y + Math.sin(a) * startR])
    }
    return poly
  }

  pathD() {
    const poly = this.outline()
    if (!poly.length) return ''
    let d = `M${fmt(poly[0][0])} ${fmt(poly[0][1])}`
    for (let i = 1; i < poly.length; i++) d += `L${fmt(poly[i][0])} ${fmt(poly[i][1])}`
    return d + 'Z'
  }
}

/** Convenience for tests and offline batch rendering. */
export function strokePath(samples, config) {
  const s = new InkStroke(config)
  for (const sample of samples || []) s.add(sample)
  return { points: s.points, d: s.pathD() }
}

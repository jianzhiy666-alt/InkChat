// GoodNotes web ink_engine pen configuration.
// Field order and quantizers recovered from `web-D1XsXAVT.js`; this module
// carries only the configuration semantics, not any GoodNotes assets.

export const PEN_CONFIG_SLOTS = 29

export const PenKind = Object.freeze({
  FOUNTAIN_PEN: 0,
  PENCIL: 1,
  HIGHLIGHTER: 2,
  BRUSH: 3,
  TAPE: 4,
  BALL_PEN: 5
})

export const BlendMode = Object.freeze({
  NORMAL: 1,
  MULTIPLY: 2
})

export const LineStyle = Object.freeze({
  SOLID: 0,
  DASHED: 1,
  DOTTED: 2
})

export const EndCap = Object.freeze({
  ROUND: 0,
  SLIGHTLY_FLAT: 1,
  MEDIUM_FLAT: 2,
  ALMOST_FLAT: 3
})

const clampInt = (v, lo, hi, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(lo, Math.min(hi, Math.round(n)))
}

/** Slider 0..1 -> integer band 0..4 (GoodNotes `Lu`). */
export function quantize4(value, fallback = 2) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return clampInt(n * 4, 0, 4, fallback)
}

/** Stabilization slider 0..1 -> 0..100 (`Ru`). */
export function quantizeStabilization(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return clampInt(n * 100, 0, 100, 0)
}

/** Fountain-pen flatness slider -> 0..3 bands (`zu`). */
export function quantizeFlatness(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  if (n < 0.165) return 0
  if (n < 0.495) return 1
  if (n < 0.83) return 2
  return 3
}

// UI order and defaults for the four pen families available in InkChat.
export const PEN_STYLES = Object.freeze({
  fountain: { label: '钢笔', penType: PenKind.FOUNTAIN_PEN, pressure: 3, stabilization: 35, sharpness: 2, speedSensing: true, adjustPressureBySpeed: true, exponent: 0.5, flatness: 0 },
  ballpoint: { label: '圆珠', penType: PenKind.BALL_PEN, pressure: 0, stabilization: 20, sharpness: 0, speedSensing: false, adjustPressureBySpeed: false, exponent: 0.5, flatness: 0 },
  brush: { label: '毛笔', penType: PenKind.BRUSH, pressure: 3, stabilization: 40, sharpness: 3, speedSensing: true, adjustPressureBySpeed: true, exponent: 0.5, flatness: 0 },
  pencil: { label: '铅笔', penType: PenKind.PENCIL, pressure: 2, stabilization: 30, sharpness: 2, speedSensing: true, adjustPressureBySpeed: true, exponent: 0.55, flatness: 0 }
})

export function defaultPenStyle(kind) {
  return PEN_STYLES[kind] || PEN_STYLES.fountain
}

function hexToRgba(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return { r: 0, g: 0, b: 0, a: 1 }
  return {
    r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255,
    b: parseInt(hex.slice(5, 7), 16) / 255,
    a: 1
  }
}

/**
 * Build the plain JS config consumed by ink-core.
 * `kind` is one of PEN_STYLES; `opts` carries live UI values.
 */
export function makePenConfig(kind, opts = {}) {
  const base = defaultPenStyle(kind)
  const color = opts.color || '#235ad2'
  const config = {
    kind: PEN_STYLES[kind] ? kind : 'fountain',
    penType: base.penType,
    color: hexToRgba(color),
    thickness: Number.isFinite(Number(opts.thickness)) ? Number(opts.thickness) : 4,
    blendMode: BlendMode.NORMAL,
    lineStyle: LineStyle.SOLID,
    pressureSensitivity: clampInt(opts.pressureSensitivity, 0, 4, base.pressure),
    stabilization: clampInt(opts.stabilization, 0, 100, base.stabilization),
    sharpness: clampInt(opts.sharpness, 0, 4, base.sharpness),
    speedSensing: opts.speedSensing == null ? base.speedSensing : !!opts.speedSensing,
    adjustPressureBySpeed: opts.adjustPressureBySpeed == null ? base.adjustPressureBySpeed : !!opts.adjustPressureBySpeed,
    pencilThicknessExponent: Number.isFinite(Number(opts.pencilThicknessExponent)) ? Number(opts.pencilThicknessExponent) : base.exponent,
    flatnessLevel: clampInt(opts.flatnessLevel, 0, 3, base.flatness),
    endCapAngleRad: 0,
    endCapAngleOverridden: false,
    rotationSensing: false,
    strokeToShape: false,
    shapeFillColor: false,
    snapToShapes: false,
    drawAndHoldEnabled: false,
    strokeToLine: false,
    scribbleToEraseEnabled: false,
    scribbleShapesAndHighlighter: false,
    tapeStyle: 0,
    forceStraightenTape: false,
    autoStraightenLines: false,
    shapeToolFillAlpha: 0.25
  }
  return config
}

/**
 * Flatten to the 29-slot GoodNotes `webengine_setPenConfig` array order.
 * Kept for parity checks against the recovered web bundle and for future
 * import/export work.
 */
export function toGoodNotesSlots(config) {
  const b = (v) => (v ? 1 : 0)
  const c = config.color || { r: 0, g: 0, b: 0, a: 1 }
  return [
    config.penType | 0,
    c.r, c.g, c.b, c.a,
    config.thickness,
    config.blendMode || BlendMode.NORMAL,
    config.tapeStyle || 0,
    config.lineStyle || 0,
    b(config.forceStraightenTape),
    b(config.autoStraightenLines),
    config.shapeToolFillAlpha == null ? 0.25 : config.shapeToolFillAlpha,
    b(config.adjustPressureBySpeed),
    config.sharpness | 0,
    config.pressureSensitivity | 0,
    config.stabilization | 0,
    b(config.rotationSensing),
    b(config.speedSensing),
    b(config.strokeToShape),
    b(config.shapeFillColor),
    b(config.snapToShapes),
    b(config.drawAndHoldEnabled),
    config.flatnessLevel | 0,
    config.endCapAngleRad || 0,
    b(config.endCapAngleOverridden),
    b(config.strokeToLine),
    config.pencilThicknessExponent == null ? 0.5 : config.pencilThicknessExponent,
    b(config.scribbleToEraseEnabled),
    b(config.scribbleShapesAndHighlighter)
  ]
}

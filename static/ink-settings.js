// 书写设置：持久化 + 统一事件；供笔、橡皮与 AI 笔读取。
export const SETTINGS_KEY = 'inkchat.ink.settings.v1'
export const DEFAULTS = Object.freeze({ eraserSize: 11, aiDelayMs: 1800 })
const BOUNDS = { eraserSize: [6, 28], aiDelayMs: [1000, 4000] }

function clamp(key, raw) {
  const [lo, hi] = BOUNDS[key]
  const n = Number(raw)
  if (!Number.isFinite(n)) return DEFAULTS[key]
  return Math.max(lo, Math.min(hi, Math.round(n)))
}

function read() {
  let d = {}
  try { d = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {} } catch (_) {}
  if (!d || typeof d !== 'object') d = {}
  return {
    eraserSize: clamp('eraserSize', d.eraserSize ?? DEFAULTS.eraserSize),
    aiDelayMs: clamp('aiDelayMs', d.aiDelayMs ?? DEFAULTS.aiDelayMs)
  }
}

let state = read()
function write() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state)) } catch (_) {}
}

export function getSetting(key) {
  return key in state ? state[key] : DEFAULTS[key]
}
export function getSettings() { return { ...state } }
export function setSetting(key, value) {
  if (!(key in DEFAULTS)) return getSetting(key)
  const next = clamp(key, value)
  if (state[key] === next) return next
  state[key] = next
  write()
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('inkchat:settings-change', { detail: { key, value: next } }))
  }
  return next
}
export function resetSettings() {
  const prev = state
  state = { ...DEFAULTS }
  write()
  if (typeof document !== 'undefined') {
    for (const key of Object.keys(DEFAULTS)) {
      if (prev[key] !== state[key]) {
        document.dispatchEvent(new CustomEvent('inkchat:settings-change', { detail: { key, value: state[key] } }))
      }
    }
  }
  return { ...state }
}

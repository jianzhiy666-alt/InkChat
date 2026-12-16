import {PEN_STYLES, makePenConfig} from './ink-spec.js?v=gnink1'

const KEY = 'inkchat.brush.v1'
const PEN = { color: '#235ad2', width: 1.5, kind: 'fountain', pressure: 3, stabilization: 35 }
const MARK = { color: '#ffca1c', width: 19 }
const PEN_SWATCHES = ['#111111', '#555b66', '#235ad2', '#0d9488', '#16a34a', '#c2410c', '#d92027', '#7c3aed', '#8b5a2b', '#0ea5e9', '#ffffff']
const MARK_SWATCHES = ['#111111', '#555b66', '#ffca1c', '#fde047', '#86efac', '#7dd3fc', '#f9a8d4', '#fdba74', '#c4b5fd', '#a3e635', '#fb7185']
const PEN_W = [1.5, 3, 5]
const MARK_W = [9, 19, 29]
const PEN_GLYPH = { fountain: 'gn-fountain', ballpoint: 'gn-ballpoint', brush: 'gn-brush', pencil: 'gn-pencil' }
const KIND_SAMPLE = {
  fountain: { d: 'M5 7.2C17 2.4 24 10 38 5.6 46 3.4 50 5.4 53 6.8', w: 2.1 },
  ballpoint: { d: 'M5 6.4H53', w: 1.15 },
  brush: { d: 'M5 7.4C15 2.8 22 10.2 35 5.8 43 3.2 48 5.6 53 6.6', w: 3 },
  pencil: { d: 'M5 6.8C17 3.2 24 9.6 38 5.8 45 4.1 49 5.2 53 6.4', w: 1.5, dash: '1.2 1.5' }
}
function kindSample(kind) {
  const s = KIND_SAMPLE[kind] || KIND_SAMPLE.fountain
  return `<svg class="gn-kind-sample" viewBox="0 0 58 12" aria-hidden="true"><path d="${s.d}" fill="none" stroke="currentColor" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/></svg>`
}
const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null
const num = (v, lo, hi) => { const n = Number(v); return isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null }
function defaultPenProfiles() {
  const out = {}
  for (const [key, def] of Object.entries(PEN_STYLES)) out[key] = { width: 1.5, pressure: def.pressure, stabilization: def.stabilization }
  return out
}
function ensurePenProfiles() {
  if (!state.pen.profiles || typeof state.pen.profiles !== 'object') state.pen.profiles = defaultPenProfiles()
  for (const [key, def] of Object.entries(PEN_STYLES)) {
    if (!state.pen.profiles[key] || typeof state.pen.profiles[key] !== 'object') {
      state.pen.profiles[key] = { width: 1.5, pressure: def.pressure, stabilization: def.stabilization }
    }
  }
  return state.pen.profiles
}
function setPenProfile(field, value) {
  const profiles = ensurePenProfiles()
  const kind = PEN_STYLES[state.pen.kind] ? state.pen.kind : 'fountain'
  profiles[kind][field] = value
}
function rememberColor(value) {
  const h = hex(value)
  if (!h) return
  state.recent = [h, ...(Array.isArray(state.recent) ? state.recent : []).filter(x => x !== h)].slice(0, 6)
}
let state = { pen: { ...PEN, profiles: defaultPenProfiles() }, mark: { ...MARK }, recent: [] }
let current = 'pen'
let pop = null, opener = null, coloris = null
let api = { applyMode: null, tool: null, getMode: () => '', onOverlay: null }

function rgba(h, a) {
  const c = hex(h) || '#000000'
  return `rgba(${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)},${a})`
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return
    const d = JSON.parse(raw)
    if (!d || typeof d !== 'object') return
    if (Array.isArray(d.recent)) state.recent = d.recent.map(hex).filter(Boolean).slice(0, 6)
    const mark = d.mark
    if (mark && typeof mark === 'object') {
      const c = hex(mark.color), w = num(mark.width, 0.5, 60)
      if (c) state.mark.color = c
      if (w) state.mark.width = w
    }
    const t = d.pen
    if (!t || typeof t !== 'object') return
    if (typeof t.kind === 'string' && PEN_STYLES[t.kind]) state.pen.kind = t.kind
    const c = hex(t.color)
    if (c) state.pen.color = c
    const profiles = ensurePenProfiles()
    const hasProfiles = t.profiles && typeof t.profiles === 'object'
    if (hasProfiles) {
      for (const key of Object.keys(PEN_STYLES)) {
        const src = t.profiles[key]
        if (!src || typeof src !== 'object') continue
        const w = num(src.width, 0.5, 60), pr = Number(src.pressure), st = Number(src.stabilization)
        if (w) profiles[key].width = w
        if (Number.isFinite(pr)) profiles[key].pressure = Math.max(0, Math.min(4, Math.round(pr)))
        if (Number.isFinite(st)) profiles[key].stabilization = Math.max(0, Math.min(100, Math.round(st)))
      }
    } else {
      const kind = PEN_STYLES[state.pen.kind] ? state.pen.kind : 'fountain'
      const w = num(t.width, 0.5, 60)
      if (w) profiles[kind].width = Math.abs(w - 1.95) < 0.001 ? 1.5 : w
      const pr = Number(t.pressure), st = Number(t.stabilization)
      if (Number.isFinite(pr)) profiles[kind].pressure = Math.max(0, Math.min(4, Math.round(pr)))
      if (Number.isFinite(st)) profiles[kind].stabilization = Math.max(0, Math.min(100, Math.round(st)))
    }
    const prof = profiles[state.pen.kind] || profiles.fountain
    state.pen.width = prof.width
    state.pen.pressure = prof.pressure
    state.pen.stabilization = prof.stabilization
  } catch (_) {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch (_) {}
}

export function brushStyle(mode) {
  if (mode === 'mark') return { color: rgba(state.mark.color, 0.40), width: state.mark.width }
  const p = state.pen
  const kind = PEN_STYLES[p.kind] ? p.kind : 'fountain'
  return {
    color: p.color,
    width: p.width,
    ink: makePenConfig(kind, {
      color: p.color,
      thickness: p.width,
      pressureSensitivity: p.pressure,
      stabilization: p.stabilization
    })
  }
}
function currentMode() {
  try { return api.getMode ? api.getMode() : '' } catch (_) { return '' }
}
function syncMode() {
  try { if (api.applyMode) api.applyMode() } catch (_) {}
}
function ensureMode(m) {
  if (currentMode() !== m && api.tool) {
    try { api.tool(m) } catch (_) {}
  }
}
function pickMode() {
  const cm = currentMode()
  if (cm === 'pen' || cm === 'mark') return cm
  if (cm === 'ai') return current
  if (api.tool) {
    try { api.tool(current) } catch (_) {}
  }
  return current
}
function onBrushChange() {
  syncMode()
  updateSamples()
  updatePreview()
}

function sample(el) {
  if (!el) return
  el.style.background = current === 'pen' ? state.pen.color : rgba(state.mark.color, 0.40)
}

function updateToolGlyph() {
  const el = document.getElementById('brush-tool-glyph')
  if (!el) return
  if (current === 'mark') {
    el.className = 'brush-tool-glyph i-gn-highlighter'
    el.style.color = state.mark.color
    return
  }
  const kind = PEN_STYLES[state.pen.kind] ? state.pen.kind : 'fountain'
  el.className = 'brush-tool-glyph i-' + (PEN_GLYPH[kind] || 'gn-fountain')
  el.style.color = state.pen.color
}

function updateSamples() {
  for (const el of document.querySelectorAll('.brush-sample')) sample(el)
  updateToolGlyph()
}

function close(full) {
  if (!pop) return
  if (full === false) { updateSamples(); return }
  if (coloris) { try { (window.Coloris && window.Coloris.close ? window.Coloris.close() : coloris.close()) } catch (_) {} coloris = null }
  pop.remove()
  pop = null
  if (opener) opener.setAttribute('aria-expanded', 'false')
  opener = null
  document.removeEventListener('pointerdown', onDocDown, true)
  document.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', place)
  try { if (api.onOverlay) api.onOverlay(false) } catch (_) {}
}
function place() {
  if (!pop || !opener) return
  const r = opener.getBoundingClientRect()
  const vw = window.innerWidth, vh = window.innerHeight
  const pr = pop.getBoundingClientRect()
  pop.style.left = ''
  pop.style.top = ''
  const rightDock = opener.closest('.dock-right')
  let left, top
  if (rightDock) {
    left = r.left - pr.width - 16
    top = r.top + r.height / 2 - pr.height / 2
  } else {
    const cx = r.left + r.width / 2
    left = cx - pr.width / 2
    top = r.bottom + 8
  }
  if (left < 8) left = 8
  if (left + pr.width > vw - 8) left = Math.max(8, vw - pr.width - 8)
  if (top < 8) top = 8
  if (top + pr.height > vh - 8) top = Math.max(8, vh - pr.height - 8)
  pop.style.left = Math.round(left) + 'px'
  pop.style.top = Math.round(top) + 'px'
  const picker = document.querySelector('.clr-picker')
  if (picker && picker.classList.contains('clr-open') && coloris && typeof coloris.updatePosition === 'function') {
    try { coloris.updatePosition() } catch (_) {}
  }
}
function onDocDown(e) {
  if (!pop) return
  if (pop.contains(e.target) || (opener && opener.contains(e.target))) return
  if (e.target && e.target.closest && e.target.closest('.clr-picker')) return
  if (document.querySelector('.clr-picker.clr-open')) return
  close()
}
function onKey(e) { if (e.key === 'Escape') { close(); } }

function swatchBtn(color, active) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'brush-swatch' + (active ? ' active' : '')
  b.dataset.color = color
  b.style.background = color
  b.setAttribute('aria-label', color)
  b.setAttribute('aria-pressed', active ? 'true' : 'false')
  return b
}

function sliderRow({label, id, min, max, step, value, format, onInput}) {
  const row = document.createElement('div')
  row.className = 'brush-row brush-range-row brush-slider-row'
  const lab = document.createElement('span')
  lab.className = 'brush-range-label'
  lab.textContent = label
  const range = document.createElement('input')
  range.type = 'range'
  range.id = id
  range.min = String(min)
  range.max = String(max)
  range.step = String(step)
  range.value = value
  range.setAttribute('aria-label', label)
  const val = document.createElement('span')
  val.className = 'brush-range-val'
  val.textContent = format(value)
  range.oninput = () => {
    const n = Number(range.value)
    if (!Number.isFinite(n)) return
    val.textContent = format(n)
    onInput(n)
  }
  row.append(lab, range, val)
  return row
}

function render() {
  if (!pop) return
  updateSamples()
  const isPen = current === 'pen'
  const st = isPen ? state.pen : state.mark
  pop.innerHTML = ''
  const head = document.createElement('div')
  head.className = 'brush-head'
  const tabPen = document.createElement('button')
  tabPen.type = 'button'; tabPen.dataset.tab = 'pen'; tabPen.className = 'brush-tab' + (isPen ? ' active' : '')
  tabPen.innerHTML = '<span class="brush-tab-icon i-gn-fountain" aria-hidden="true"></span><span>笔</span>'
  tabPen.onclick = () => { setCurrent('pen'); ensureMode('pen'); render() }
  const tabMark = document.createElement('button')
  tabMark.type = 'button'; tabMark.dataset.tab = 'mark'; tabMark.className = 'brush-tab' + (!isPen ? ' active' : '')
  tabMark.innerHTML = '<span class="brush-tab-icon i-gn-highlighter" aria-hidden="true"></span><span>荧光笔</span>'
  tabMark.onclick = () => { setCurrent('mark'); ensureMode('mark'); render() }
  head.append(tabPen, tabMark)
  pop.append(head)

  if (isPen) {
    const kindCap = document.createElement('div')
    kindCap.className = 'brush-section-label'
    kindCap.textContent = '笔尖'
    pop.append(kindCap)
    const kinds = document.createElement('div')
    kinds.className = 'brush-kinds'
    const activeKind = PEN_STYLES[st.kind] ? st.kind : 'fountain'
    for (const [key, def] of Object.entries(PEN_STYLES)) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'brush-kind' + (activeKind === key ? ' active' : '')
      b.dataset.inkKind = key
      b.innerHTML = `<span class="gn-kind-icon i-${PEN_GLYPH[key] || 'gn-fountain'}" aria-hidden="true"></span>${kindSample(key)}<span class="gn-kind-label">${def.label}</span>`
      b.title = def.label + '笔'
      b.setAttribute('aria-label', def.label + '笔')
      b.setAttribute('aria-pressed', activeKind === key ? 'true' : 'false')
      b.onclick = () => {
        const profiles = ensurePenProfiles()
        st.kind = key
        const pr = profiles[key] || { width: 1.5, pressure: def.pressure, stabilization: def.stabilization }
        st.width = pr.width
        st.pressure = pr.pressure
        st.stabilization = pr.stabilization
        save()
        render()
        onBrushChange()
      }
      kinds.append(b)
    }
    pop.append(kinds)
  }

  const colorCap = document.createElement('div')
  colorCap.className = 'brush-section-label'
  colorCap.textContent = '颜色'
  pop.append(colorCap)
  const sw = document.createElement('div')
  sw.className = 'brush-palette'
  for (const c of (isPen ? PEN_SWATCHES : MARK_SWATCHES)) {
    const b = swatchBtn(c, hex(st.color) === c)
    b.onclick = () => { st.color = c; rememberColor(c); save(); render(); onBrushChange() }
    sw.append(b)
  }

  const useColoris = !!(window.Coloris && typeof window.Coloris === 'function')
  const custom = document.createElement('input')
  custom.id = 'brush-custom'
  const curColor = hex(st.color) || (isPen ? PEN.color : MARK.color)
  if (useColoris) {
    custom.type = 'text'
    custom.readOnly = true
    custom.inputMode = 'none'
    custom.value = curColor
    custom.dataset.coloris = ''
    custom.setAttribute('aria-label', '自定义取色')
  } else {
    custom.type = 'color'
    custom.value = curColor
    custom.oninput = () => { const c = hex(custom.value); if (c) { st.color = c; rememberColor(c); save(); onBrushChange() } }
  }
  const customWrap = document.createElement('label')
  customWrap.className = 'brush-custom-btn'
  customWrap.title = '自定义取色'
  customWrap.setAttribute('aria-label', '自定义取色')
  const dot = document.createElement('span')
  dot.className = 'brush-custom-dot'
  dot.style.background = isPen ? st.color : rgba(st.color, 0.40)
  customWrap.append(dot, custom)
  sw.append(customWrap)
  pop.append(sw)

  const recent = (Array.isArray(state.recent) ? state.recent : []).map(hex).filter(Boolean).slice(0, 6)
  if (recent.length) {
    const rec = document.createElement('div')
    rec.className = 'brush-recent'
    const lab = document.createElement('span')
    lab.className = 'brush-recent-label'
    lab.textContent = '最近'
    rec.append(lab)
    for (const c of recent) {
      const b = swatchBtn(c, hex(st.color) === c)
      b.classList.add('brush-recent-swatch')
      b.onclick = () => { st.color = c; rememberColor(c); save(); render(); onBrushChange() }
      rec.append(b)
    }
    pop.append(rec)
  }

  if (useColoris) {
    try {
      coloris = window.Coloris({
        el: '#brush-custom', wrap: false, alpha: false, themeMode: 'light', format: 'hex',
        onChange: (c) => {
          const h = hex(c)
          if (h) {
            st.color = h
            rememberColor(h)
            save()
            const d = pop && pop.querySelector('.brush-custom-dot')
            if (d) d.style.background = current === 'pen' ? h : rgba(h, 0.40)
            onBrushChange()
          }
        }
      })
    } catch (_) { coloris = null }
  }

  const widthCap = document.createElement('div')
  widthCap.className = 'brush-section-label'
  widthCap.textContent = '粗细'
  pop.append(widthCap)
  const widths = isPen ? PEN_W : MARK_W
  const wRow = document.createElement('div')
  wRow.className = 'brush-widths'
  for (const w of widths) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'brush-wbtn' + (Math.abs(st.width - w) < 0.01 ? ' active' : '')
    const d = document.createElement('span')
    d.className = 'brush-wdot'
    d.style.height = Math.min(5, Math.max(1.5, Math.round(w / 3 * 10) / 10)) + 'px'
    d.style.width = '22px'
    b.append(d)
    b.setAttribute('aria-label', w + 'px')
    b.onclick = () => { st.width = w; if (isPen) setPenProfile('width', w); save(); render(); onBrushChange() }
    wRow.append(b)
  }
  pop.append(wRow)

  const rangeRow = document.createElement('div')
  rangeRow.className = 'brush-row brush-range-row'
  const range = document.createElement('input')
  range.type = 'range'
  range.id = 'brush-width'
  range.min = isPen ? '1' : '6'
  range.max = isPen ? '12' : '40'
  range.step = '0.5'
  range.value = st.width
  const val = document.createElement('span')
  val.className = 'brush-width-val'
  val.textContent = st.width + 'px'
  range.oninput = () => {
    const w = num(range.value, Number(range.min), Number(range.max))
    if (!w) return
    st.width = w
    if (isPen) setPenProfile('width', w)
    val.textContent = w + 'px'
    save(); onBrushChange()
    for (const b of pop.querySelectorAll('.brush-wbtn')) b.classList.remove('active')
  }
  rangeRow.append(range, val)
  pop.append(rangeRow)

  if (isPen) {
    pop.append(sliderRow({
      label: '压感', id: 'brush-pressure', min: 0, max: 4, step: 1, value: st.pressure,
      format: (v) => String(v),
      onInput: (v) => { st.pressure = v; setPenProfile('pressure', v); save(); onBrushChange() }
    }))
    pop.append(sliderRow({
      label: '稳定', id: 'brush-stab', min: 0, max: 100, step: 5, value: st.stabilization,
      format: (v) => v + '%',
      onInput: (v) => { st.stabilization = v; setPenProfile('stabilization', v); save(); onBrushChange() }
    }))
  }

  const preview = document.createElement('div')
  preview.className = 'brush-preview'
  preview.innerHTML = '<svg viewBox="0 0 180 34" aria-hidden="true"><path class="brush-preview-path" d="M8 22 C44 4 70 32 104 16 S150 8 172 20" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  pop.append(preview)

  const settings = document.createElement('button')
  settings.type = 'button'
  settings.className = 'brush-settings-btn'
  settings.textContent = '书写设置…'
  settings.title = '橡皮大小、手指书写、AI 笔停笔延迟'
  settings.onclick = () => {
    close()
    document.dispatchEvent(new CustomEvent('inkchat:open-settings'))
  }
  pop.append(settings)
  updatePreview()
}
function updatePreview() {
  if (!pop) return
  const p = pop.querySelector('.brush-preview-path')
  if (!p) return
  const isPen = current === 'pen'
  const st = isPen ? state.pen : state.mark
  p.setAttribute('stroke', isPen ? st.color : rgba(st.color, 0.40))
  p.setAttribute('stroke-width', st.width)
}
function setCurrent(m) {
  current = m
  state[m] = state[m] || { ...(m === 'pen' ? PEN : MARK) }
}

function open(btn) {
  if (pop) { close(); return }
  opener = btn
  btn.setAttribute('aria-expanded', 'true')
  document.dispatchEvent(new Event('inkchat:close-panels'))
  pickMode()
  pop = document.createElement('div')
  pop.id = 'brush-pop'
  pop.className = 'brush-pop'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', '笔与荧光笔设置')
  document.body.append(pop)
  try { if (api.onOverlay) api.onOverlay(true) } catch (_) {}
  render(); place()
  document.addEventListener('pointerdown', onDocDown, true)
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', place)
}

export function initBrush(opts) {
  api = {
    applyMode: opts.applyMode || null,
    tool: opts.tool || null,
    getMode: opts.getMode || (() => ''),
    onOverlay: opts.onOverlay || null
  }
  load()
  const btn = document.getElementById('brush-toggle')
  if (btn) {
    btn.setAttribute('aria-expanded', 'false')
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (currentMode() === 'ai') return
      open(btn)
    })
    if (currentMode() === 'ai') btn.disabled = true
  }
  for (const el of document.querySelectorAll('.brush-sample')) sample(el)
  document.addEventListener('inkchat:close-panels', () => { close() })
  document.addEventListener('inkchat:mode-change', () => {
    const m = currentMode()
    if (m === 'pen' || m === 'mark') setCurrent(m === 'mark' ? 'mark' : 'pen')
    if (btn) btn.disabled = (m === 'ai')
    if (pop) {
      for (const b of pop.querySelectorAll('.brush-tab')) b.classList.toggle('active', b.dataset.tab === (current === 'mark' ? 'mark' : 'pen'))
    }
    updateSamples()
  })
  updateSamples()
}

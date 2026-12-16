// GoodNotes 风格的橡皮擦选项盘：控制局部/整笔模式与精细橡皮大小。
import {getSetting, setSetting} from './ink-settings.js?v=gnink1'

const MODES = [
  {key: 'partial', icon: 'i-erase', label: '精细擦除', hint: '擦掉划过的部分'},
  {key: 'erase', icon: 'i-trash', label: '整笔擦除', hint: '划过即删整条'}
]

export function initEraserUI({getMode, tool}) {
  let pop = null, opener = null

  function currentMode() {
    try { return getMode ? getMode() : '' } catch (_) { return '' }
  }

  function sizeText(n) { return n + ' px' }

  function isAI() { return currentMode() === 'ai' }

  function refresh() {
    if (!pop) return
    const aiActive = isAI()
    const m = aiActive ? 'partial' : currentMode()
    for (const b of pop.querySelectorAll('.eraser-mode')) {
      const mode = b.dataset.eraserMode
      const disabled = aiActive && mode === 'erase'
      const on = mode === m
      b.classList.toggle('active', on)
      b.disabled = disabled
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
      if (disabled) b.setAttribute('aria-disabled', 'true')
      else b.removeAttribute('aria-disabled')
      const small = b.querySelector('.eraser-mode-text small')
      if (small) small.textContent = disabled ? '仅处理待发笔迹，不支持此模式' : (MODES.find(x => x.key === mode) || {}).hint || ''
    }
    const title = pop.querySelector('.eraser-head strong')
    if (title) title.textContent = aiActive ? 'AI 精细擦除' : '橡皮擦'
    const note = pop.querySelector('.eraser-note')
    if (note) note.textContent = aiActive
      ? '仅处理待发笔迹，不会销毁已有内容；关闭面板不会自动发送。'
      : '圆环大小 = 精细橡皮半径；整笔擦除不受此影响。'
    const range = pop.querySelector('#eraser-size')
    const val = pop.querySelector('#eraser-size-val')
    const n = getSetting('eraserSize')
    if (range) range.value = String(n)
    if (val) val.textContent = sizeText(n)
  }

  function build() {
    const d = document.createElement('div')
    d.id = 'eraser-pop'
    d.className = 'eraser-pop'
    d.setAttribute('role', 'dialog')
    d.setAttribute('aria-label', '橡皮擦选项')

    const head = document.createElement('div')
    head.className = 'eraser-head'
    const title = document.createElement('strong')
    title.textContent = '橡皮擦'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'eraser-close'
    closeBtn.setAttribute('aria-label', '关闭橡皮擦选项')
    closeBtn.title = '关闭'
    closeBtn.innerHTML = '<span class="i-x" aria-hidden="true"></span>'
    closeBtn.onclick = close
    head.append(title, closeBtn)
    d.append(head)

    const modes = document.createElement('div')
    modes.className = 'eraser-modes'
    for (const m of MODES) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'eraser-mode'
      b.dataset.eraserMode = m.key
      b.setAttribute('aria-pressed', 'false')
      const icon = document.createElement('span')
      icon.className = m.icon + ' eraser-mode-icon'
      icon.setAttribute('aria-hidden', 'true')
      const text = document.createElement('span')
      text.className = 'eraser-mode-text'
      const strong = document.createElement('strong')
      strong.textContent = m.label
      const small = document.createElement('small')
      small.textContent = m.hint
      text.append(strong, small)
      b.append(icon, text)
      b.onclick = () => {
        if (isAI()) return
        if (tool) tool(m.key)
        refresh()
      }
      modes.append(b)
    }
    d.append(modes)

    const size = document.createElement('div')
    size.className = 'eraser-size'
    const row = document.createElement('div')
    row.className = 'eraser-size-row'
    const label = document.createElement('label')
    label.htmlFor = 'eraser-size'
    label.textContent = '精细橡皮大小'
    const val = document.createElement('span')
    val.id = 'eraser-size-val'
    val.className = 'eraser-size-val'
    row.append(label, val)
    const range = document.createElement('input')
    range.type = 'range'
    range.id = 'eraser-size'
    range.min = '6'
    range.max = '28'
    range.step = '1'
    range.value = String(getSetting('eraserSize'))
    range.setAttribute('aria-label', '精细橡皮大小')
    range.oninput = () => {
      const n = setSetting('eraserSize', Number(range.value))
      val.textContent = sizeText(n)
    }
    size.append(row, range)
    d.append(size)

    const note = document.createElement('div')
    note.className = 'eraser-note'
    note.textContent = '圆环大小 = 精细橡皮半径；整笔擦除不受此影响。'
    d.append(note)

    const settings = document.createElement('button')
    settings.type = 'button'
    settings.className = 'eraser-settings-link'
    settings.textContent = '书写设置…'
    settings.onclick = () => {
      close()
      document.dispatchEvent(new CustomEvent('inkchat:open-settings'))
    }
    d.append(settings)

    refresh()
    return d
  }

  function place() {
    if (!pop || !opener) return
    const r = opener.getBoundingClientRect()
    const vw = window.innerWidth, vh = window.innerHeight
    const p = pop.getBoundingClientRect()
    let left, top
    const rightDock = opener.closest('.dock-right')
    if (rightDock) {
      left = r.left - p.width - 12
      top = r.top + r.height / 2 - p.height / 2
    } else {
      left = r.left + r.width / 2 - p.width / 2
      top = r.bottom + 8
      if (top + p.height > vh - 8) top = r.top - p.height - 8
    }
    left = Math.max(8, Math.min(vw - p.width - 8, left))
    top = Math.max(8, Math.min(vh - p.height - 8, top))
    pop.style.left = Math.round(left) + 'px'
    pop.style.top = Math.round(top) + 'px'
  }

  function onDocDown(e) {
    if (!pop) return
    if (pop.contains(e.target) || (opener && opener.contains(e.target))) return
    close()
  }
  function onKey(e) { if (e.key === 'Escape') close() }

  function close() {
    if (!pop) return
    pop.remove()
    pop = null
    opener = null
    document.removeEventListener('pointerdown', onDocDown, true)
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('resize', place)
  }

  function open(anchor) {
    if (pop && opener === anchor) { close(); return }
    close()
    opener = anchor || null
    pop = build()
    document.body.append(pop)
    refresh()
    place()
    document.addEventListener('pointerdown', onDocDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', place)
  }

  document.addEventListener('inkchat:settings-change', e => {
    if (pop && e.detail && e.detail.key === 'eraserSize') refresh()
  })
  document.addEventListener('inkchat:mode-change', () => { if (pop) { refresh(); place() } })
  document.addEventListener('inkchat:close-panels', close)

  return {open, close, refresh}
}

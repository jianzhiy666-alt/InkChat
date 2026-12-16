// 书写设置弹窗：从「更多菜单」或笔/橡皮面板进入，集中调橡皮大小、手指书写与 AI 笔延迟。
import {getSetting, setSetting, resetSettings} from './ink-settings.js?v=gnink1'

const FINGER_KEY = 'inkchat.fingerInk.v1'

function readFinger() {
  try { return localStorage.getItem(FINGER_KEY) === '1' } catch (_) { return false }
}

function applyFinger(on) {
  const box = document.getElementById('finger-ink')
  if (box) {
    box.checked = !!on
    box.dispatchEvent(new Event('change', { bubbles: true }))
    return
  }
  try { localStorage.setItem(FINGER_KEY, on ? '1' : '0') } catch (_) {}
  document.documentElement.classList.toggle('finger-ink-on', !!on)
}

export function initInkSettingsUI() {
  const dialog = document.createElement('dialog')
  dialog.id = 'ink-settings'
  dialog.className = 'ink-set-dialog'
  dialog.setAttribute('aria-labelledby', 'ink-set-title')
  dialog.innerHTML = `
    <div class="ink-set-head">
      <strong id="ink-set-title" tabindex="-1">书写设置</strong>
      <span class="grow"></span>
      <button type="button" id="ink-set-close" class="ink-set-close" aria-label="关闭书写设置" title="关闭"><span class="i-x" aria-hidden="true"></span></button>
    </div>
    <div class="ink-set-body">
      <section class="ink-set-section" aria-labelledby="ink-set-eraser-h">
        <h3 id="ink-set-eraser-h">橡皮擦</h3>
        <div class="ink-set-row"><label for="ink-set-eraser-size">精细橡皮大小</label><span id="ink-set-eraser-val" class="ink-set-val"></span></div>
        <input type="range" id="ink-set-eraser-size" min="6" max="28" step="1" aria-label="精细橡皮大小">
        <p class="ink-set-hint">圆环大小 = 精细橡皮半径；精细擦除只擦掉划过的部分。</p>
      </section>
      <section class="ink-set-section" aria-labelledby="ink-set-writing-h">
        <h3 id="ink-set-writing-h">书写</h3>
        <label class="ink-set-check">
          <input type="checkbox" id="ink-set-finger">
          <span><strong>手指书写</strong><small>开启后手指可落笔；关闭时手指只滚动页面，笔照常书写。</small></span>
        </label>
      </section>
      <section class="ink-set-section" aria-labelledby="ink-set-ai-h">
        <h3 id="ink-set-ai-h">AI 笔</h3>
        <div class="ink-set-row"><label for="ink-set-ai-delay">停笔自动提问延迟</label></div>
        <select id="ink-set-ai-delay" aria-label="停笔自动提问延迟">
          <option value="1200">1.2 秒</option>
          <option value="1800">1.8 秒</option>
          <option value="2500">2.5 秒</option>
        </select>
        <p class="ink-set-hint">停笔后等待多久自动发送手写提问；切到手动模式不受影响。</p>
      </section>
      <div class="ink-set-foot">
        <button type="button" id="ink-set-reset">恢复默认</button>
        <button type="button" id="ink-set-done" class="primary">完成</button>
      </div>
      <p id="ink-set-status" class="ink-set-status" role="status" aria-live="polite"></p>
    </div>`
  document.body.append(dialog)

  const sizeInput = dialog.querySelector('#ink-set-eraser-size')
  const sizeVal = dialog.querySelector('#ink-set-eraser-val')
  const finger = dialog.querySelector('#ink-set-finger')
  const delay = dialog.querySelector('#ink-set-ai-delay')
  const status = dialog.querySelector('#ink-set-status')
  let statusTimer = 0

  function note(text) {
    status.textContent = text
    clearTimeout(statusTimer)
    if (text) statusTimer = setTimeout(() => { status.textContent = '' }, 2200)
  }

  function sync() {
    const n = getSetting('eraserSize')
    sizeInput.value = String(n)
    sizeVal.textContent = n + ' px'
    const d = getSetting('aiDelayMs')
    const has = [...delay.options].some(o => Number(o.value) === d)
    if (!has) {
      const o = document.createElement('option')
      o.value = String(d)
      o.textContent = (d / 1000).toFixed(1) + ' 秒'
      delay.append(o)
    }
    delay.value = String(d)
    finger.checked = readFinger()
  }

  function open() {
    if (dialog.open) return
    sync()
    note('')
    try { dialog.showModal() } catch (_) { dialog.setAttribute('open', '') }
    const title = dialog.querySelector('#ink-set-title')
    if (title) { try { title.focus() } catch (_) {} }
  }
  function close() { if (dialog.open) dialog.close() }

  dialog.querySelector('#ink-set-close').onclick = close
  dialog.querySelector('#ink-set-done').onclick = close
  dialog.querySelector('#ink-set-reset').onclick = () => {
    resetSettings()
    applyFinger(false)
    sync()
    note('已恢复默认书写设置')
  }
  sizeInput.oninput = () => {
    const n = setSetting('eraserSize', Number(sizeInput.value))
    sizeVal.textContent = n + ' px'
  }
  finger.onchange = () => applyFinger(finger.checked)
  delay.onchange = () => setSetting('aiDelayMs', Number(delay.value))

  dialog.addEventListener('pointerdown', e => {
    if (e.target === dialog) close()
  })
  document.addEventListener('inkchat:open-settings', open)
  document.addEventListener('inkchat:settings-change', () => {
    if (dialog.open) sync()
  })

  const nativeFinger = document.getElementById('finger-ink')
  if (nativeFinger) nativeFinger.addEventListener('change', () => { if (dialog.open) finger.checked = readFinger() })

  const menuBtn = document.getElementById('ink-settings-open')
  if (menuBtn) {
    menuBtn.addEventListener('click', e => {
      e.preventDefault()
      e.stopPropagation()
      const menu = document.getElementById('more-menu')
      if (menu) menu.hidden = true
      const more = document.getElementById('more')
      if (more) more.setAttribute('aria-expanded', 'false')
      open()
    })
  }

  return {open, close, dialog}
}

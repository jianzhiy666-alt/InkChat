// AI 笔浮动工具条的独立模块：引用选择、自动/手动发送、暂停倒计时与待引用预览。
// 不修改 #aibar 里的旧按钮与旧状态 span（旧 span 隐藏），只追加新面板；
// 定时器全部由本模块内部管理，外部只调用 schedule/stop/reset/pick/refresh。
import {getSetting} from './ink-settings.js?v=gnink1'

const MODE_KEY = 'inkchat.ai.mode.v1'
let PAUSE = getSetting('aiDelayMs')
const DEBOUNCE = 420
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const esc = s => String(s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
))

export function createAIBar({ getSheet, getBox, nearestPick, flatText, nearby, submit }) {
  const bar = document.getElementById('aibar')
  if (!bar) return { schedule() {}, stop() {}, reset() {}, pick() { return null }, refresh() {}, setDraftState() {} }

  let paused = false
  try { paused = localStorage.getItem(MODE_KEY) === 'manual' } catch { }

  let aiTimer = 0, debTimer = 0, left = 0, startedAt = 0
  let draftState = ''          // '' | 'paused' | 'sending' | 'failure'（由 main 的草稿状态机驱动）
  let sheet = null            // 本次待发笔迹所属对象
  let options = []            // [{quote, context}]
  let chosen = -1             // -1 = 自动引用（最近正文行）
  let pinned = null           // 用户手动选定的引用（quote），随回答保留
  let open = false            // 下拉已展开 = 暂停本次发送
  let expanded = false        // 面板是否已展开引用行
  let lastBox = null

  // 设置弹窗改了停笔延迟：正在倒计时则按新延迟重新计时。
  document.addEventListener('inkchat:settings-change', e => {
    if (!e.detail || e.detail.key !== 'aiDelayMs') return
    PAUSE = e.detail.value
    if (aiTimer) {
      const s = sheet
      stopTimer()
      if (s && count() && !paused && !open) arm()
      else paint()
    } else paint()
  })

  // ── 旧状态 span 隐藏，保留旧按钮不动 ─────────────────────────────
  for (const sp of bar.querySelectorAll('span')) sp.hidden = true

  const style = document.createElement('style')
  style.textContent = `
#aibar{flex-wrap:wrap;gap:8px}
.ai-panel{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;min-width:0;flex:1 1 auto;
  font-size:13px;line-height:1.3;color:#1f2a33}
.ai-dot{width:8px;height:8px;border-radius:50%;background:#126459;flex:0 0 auto}
.ai-dot.warn{background:#c8892a}
.ai-dot.off{background:#9aa6ad}
.ai-state{flex:1 1 auto;min-width:60px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-time{font-variant-numeric:tabular-nums;font-weight:600;flex:0 0 auto;min-width:34px;text-align:right;color:#126459}
#ai-pause{flex:0 0 auto;font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid #c9d6d2;
  background:#fff;color:#126459;cursor:pointer}
#ai-pause[aria-pressed="true"]{background:#126459;border-color:#126459;color:#fff}
.ai-row{display:flex;align-items:center;gap:6px;flex:1 1 100%;min-width:0}
.ai-row[hidden]{display:none}
#ai-source{flex:1 1 auto;min-width:0;max-width:100%;font-size:12px;padding:4px 6px;border-radius:8px;
  border:1px solid #d6e0dd;background:#fff;color:#1f2a33}
.ai-tag{flex:0 0 auto;font-size:11px;color:#4a5a63;border:1px solid #dde6e3;border-radius:999px;padding:1px 7px;background:#f5f9f8;white-space:nowrap}
@media (max-width:430px){
  .ai-panel{flex-wrap:wrap;gap:6px;font-size:12px}
  .ai-time{min-width:28px}
  #ai-pause{padding:3px 8px}
  #ai-source{font-size:11px;padding:3px 5px}
}
`
  document.head.appendChild(style)

  const panel = document.createElement('div')
  panel.className = 'ai-panel'
  panel.hidden = false
  panel.innerHTML =
    '<i class="ai-dot"></i><span class="ai-state"></span><span class="ai-time"></span>' +
    '<button id="ai-pause" type="button" aria-pressed="false">暂停自动</button>'
  const dot = panel.querySelector('.ai-dot')
  const state = panel.querySelector('.ai-state')
  const timeEl = panel.querySelector('.ai-time')
  const pauseBtn = panel.querySelector('#ai-pause')

  const row = document.createElement('div')
  row.className = 'ai-row'
  row.hidden = true
  const sel = document.createElement('select')
  sel.id = 'ai-source'
  sel.setAttribute('aria-label', '选择引用的原文')
  const tag = document.createElement('span')
  tag.className = 'ai-tag'
  tag.textContent = '引用'
  row.append(tag, sel)

  bar.insertBefore(panel, bar.querySelector('.grow') || bar.firstChild)
  bar.appendChild(row)

  // ── 计数与状态显示 ────────────────────────────────────────────────
  function count() { return sheet && sheet.ai ? sheet.ai.size : 0 }

  function paintAuto() {
    pauseBtn.textContent = paused ? '开启自动' : '暂停自动'
    pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false')
    pauseBtn.title = paused ? ('点击恢复停笔 ' + (PAUSE / 1000).toFixed(1) + ' 秒自动提问') : '点击暂停，切换手动模式（会记住）'
  }
  function paintState() {
    const n = count()
    if (draftState === 'sending') {
      dot.className = 'ai-dot'
      state.textContent = '正在发送手写问题…'
      timeEl.textContent = '发送中'
    } else if (draftState === 'failure') {
      dot.className = 'ai-dot warn'
      state.textContent = '发送失败 · 草稿已保留，点「发送」重试'
      timeEl.textContent = n ? n + ' 笔' : ''
    } else if (draftState === 'paused') {
      dot.className = 'ai-dot off'
      state.textContent = n ? '已暂停 · 草稿已保留，点「继续写」或「发送」' : '已暂停'
      timeEl.textContent = n ? n + ' 笔' : ''
    } else if (open) {
      dot.className = 'ai-dot warn'
      state.textContent = '已展开引用，选好后点「提问」'
      timeEl.textContent = '暂停'
    } else if (paused) {
      dot.className = 'ai-dot off'
      state.textContent = n ? '已暂停 · 点提问发送' : '手动模式 · 在回答上手写问题'
      timeEl.textContent = n ? n + ' 笔' : ''
    } else if (aiTimer) {
      dot.className = 'ai-dot'
      state.textContent = '停笔后自动提问'
      timeEl.textContent = (left / 1000).toFixed(1) + 's'
    } else if (n) {
      dot.className = 'ai-dot warn'
      state.textContent = '已暂停 · 点提问发送'
      timeEl.textContent = n + ' 笔'
    } else {
      dot.className = 'ai-dot off'
      state.textContent = '在回答上手写问题'
      timeEl.textContent = ''
    }
  }
  function paintRow() {
    const list = options
    if (!list.length) {
      chosen = -1
      row.hidden = true
      return
    }
    row.hidden = false
    const sig = String(list.length) + '|' + list.map(o => o.quote).join('\u0001')
    if (sel.dataset.sig !== sig) {
      const frag = document.createDocumentFragment()
      list.forEach((o, i) => {
        const opt = document.createElement('option')
        opt.value = String(i)
        const label = o.quote.replace(/\s+/g, ' ').trim()
        opt.textContent = LETTERS[i] ? LETTERS[i] + ' ' + label.slice(0, 26) : label.slice(0, 28)
        frag.appendChild(opt)
      })
      sel.replaceChildren(frag)
      sel.dataset.sig = sig
    }
    if (pinned) {
      chosen = list.findIndex(o => o.quote === pinned)
    } else {
      chosen = -1
    }
    const idx = chosen >= 0 && list[chosen] ? chosen : 0
    sel.value = String(idx)
  }
  function paint() { paintAuto(); paintState(); paintRow() }

  // ── 引用候选：最近正文行 + 同一回答的其它原文行 ─────────────────
  function buildOptions(s, box) {
    const out = []
    if (!s || !s.text) return out
    const auto = s && s.text ? nearestPick(s, box || getBox(s)) : null
    if (auto) out.push({ quote: auto.quote, context: auto.context || '' })
    let text = ''
    let map = null
    try { const flat = flatText(s.text); text = flat.text || ''; map = flat.map } catch { text = '' }
    const lines = []
    let a = 0
    for (let i = 0; i <= text.length; i++) {
      if (i === text.length || text[i] === '\n') {
        const quote = text.slice(a, i).trim()
        if (quote) lines.push({ quote, a: a, b: i })
        a = i + 1
      }
    }
    // 找出离笔迹最近的原文行，优先给出就近的其它行（长文时避免只取开头无关行）
    let nearestLine = -1, bestDist = Infinity
    try {
      const b = box || getBox(s)
      const walk = document.createTreeWalker(s.text, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      const hx0 = b.left, hy0 = b.top, hx1 = b.right, hy1 = b.bottom
      let node
      while ((node = walk.nextNode())) {
        if (!node.length || !node.data.trim() || !map || map.get(node) === undefined) continue
        const off = map.get(node)
        let n = 0
        for (let i = 0; i < node.length && n < 8; i++) {
          if (!node.data[i].trim()) continue
          n++
          range.setStart(node, i); range.setEnd(node, i + 1)
          const r = range.getBoundingClientRect()
          if (!r.width && !r.height) continue
          const dx = r.left > hx1 ? r.left - hx1 : hx0 > r.right ? hx0 - r.right : 0
          const dy = r.top > hy1 ? r.top - hy1 : hy0 > r.bottom ? hy0 - r.bottom : 0
          const same = r.bottom > hy0 && r.top < hy1
          const d = same ? dx * 0.25 : dy * 2 + dx
          if (d < bestDist) {
            bestDist = d
            const pos = off + i
            let idx = -1
            for (let k = 0; k < lines.length; k++) { if (pos >= lines[k].a && pos < lines[k].b) { idx = k; break } }
            if (idx < 0 && pos >= 0) {
              for (let k = lines.length - 1; k >= 0; k--) { if (lines[k].a <= pos) { idx = k; break } }
            }
            nearestLine = idx
          }
        }
      }
    } catch { }
    const order = []
    if (nearestLine >= 0) {
      for (let k = nearestLine; k < lines.length; k++) order.push(k)
      for (let k = nearestLine - 1; k >= 0; k--) order.push(k)
    } else {
      for (let k = 0; k < lines.length; k++) order.push(k)
    }
    const seen = new Set(out.map(o => o.quote))
    for (const k of order) {
      if (out.length >= 24) break
      const l = lines[k]
      if (l.quote.length > 240 || seen.has(l.quote)) continue
      seen.add(l.quote)
      let context = ''
      try { context = nearby(text, l.a, l.b) || '' } catch { context = '' }
      out.push({ quote: l.quote, context })
    }
    return out
  }

  // ── 定时器 ────────────────────────────────────────────────────────
  function stopTimer() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = 0 }
    stopTicker()
    left = 0
  }
  function stopDebounce() {
    if (debTimer) { clearTimeout(debTimer); debTimer = 0 }
  }
  function fire() {
    stopTimer()
    if (open || paused || !count()) { paint(); return }
    try { submit(sheet) } catch (e) { }
    paint()
  }
  function arm() {
    stopTimer()
    if (!sheet || !count() || paused || open) { paint(); return }
    left = PAUSE
    startedAt = Date.now()
    aiTimer = setTimeout(fire, PAUSE)
    startTicker()
    paint()
  }

  // 倒计时刷新：仅在 arm 开始后运行，stopTimer 一并停止
  let ticker = 0
  function startTicker() {
    if (ticker) return
    ticker = setInterval(() => {
      if (!aiTimer) { stopTicker(); return }
      const rest = Math.max(0, PAUSE - (Date.now() - startedAt))
      left = rest
      timeEl.textContent = (rest / 1000).toFixed(1) + 's'
    }, 100)
  }
  function stopTicker() {
    if (ticker) { clearInterval(ticker); ticker = 0 }
  }

  // ── 交互 ─────────────────────────────────────────────────────────
  pauseBtn.addEventListener('click', () => {
    paused = !paused
    try { localStorage.setItem(MODE_KEY, paused ? 'manual' : 'auto') } catch { }
    if (paused) stopTimer()
    else if (sheet && count() && !open) {
      const eraseBtn = document.getElementById('ai-erase')
      if (!eraseBtn || eraseBtn.textContent !== '继续写') arm()
    }
    paint()
  })

  sel.addEventListener('focus', () => { open = true; stopTimer(); expanded = true; paint() })
  sel.addEventListener('pointerdown', () => { open = true; stopTimer(); expanded = true; paint() })
  sel.addEventListener('change', () => {
    chosen = Number(sel.value)
    const cur = options[chosen]
    if (cur) pinned = cur.quote
    open = false
    expanded = true
    paint()
  })
  sel.addEventListener('blur', () => {
    // 失焦后收起下拉抢占，但保持手动状态直到用户点「提问」
    if (open) { open = false; paint() }
  })

  // ── 对外接口 ─────────────────────────────────────────────────────
  function schedule(s) {
    if (!s || !s.ai || !s.ai.size) { stopTimer(); paint(); return }
    if (sheet !== s) { chosen = -1; options = []; expanded = false }   // 换回答才重置手动选择
    sheet = s
    stopTimer()
    stopDebounce()
    open = false
    paint()
    // 短防抖后取引用预览，避免停笔瞬间频繁测量
    debTimer = setTimeout(() => {
      debTimer = 0
      lastBox = null
      try { lastBox = getBox(sheet) } catch { lastBox = null }
      options = buildOptions(sheet, lastBox)
      if (chosen >= options.length) chosen = -1
      if (open) { open = false }
      paint()
      // 已展开过引用行时维持展开，方便纠正选择
    }, DEBOUNCE)
    arm()
  }

  function stop() {
    stopTimer()
    stopDebounce()
    open = false
    if (sel !== document.activeElement) { expanded = expanded && !!options.length }
    paint()
  }

  function reset() {
    stopTimer()
    stopDebounce()
    sheet = null
    options = []
    chosen = -1
    pinned = null
    open = false
    expanded = false
    lastBox = null
    row.hidden = true
    paint()
  }

  function pick(s, box) {
    const target = s || sheet
    if (!target) return null
    if (options.length && chosen >= 0 && options[chosen]) {
      return { quote: options[chosen].quote, context: options[chosen].context || '' }
    }
    if (options.length && pinned) {
      const found = options.find(o => o.quote === pinned)
      if (found) return { quote: found.quote, context: found.context || '' }
    }
    const auto = nearestPick(target, box || (lastBox || getBox(target)))
    return auto ? { quote: auto.quote, context: auto.context || '' } : null
  }

  function setDraftState(state) {
    draftState = state || ''
    paint()
  }

  function refresh(s) {
    // 仅更新待引用预览，不发送、不计时
    if (s) sheet = s
    if (!sheet || !sheet.ai || !sheet.ai.size) { options = []; paint(); return }
    try { lastBox = getBox(sheet) } catch { lastBox = null }
    options = buildOptions(sheet, lastBox)
    if (chosen >= options.length) chosen = -1
    paint()
  }

  paint()
  return { schedule, stop, reset, pick, refresh, setDraftState }
}

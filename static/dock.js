// InkChat 浮动工具栏：顶部居中 / 右侧竖排吸附、拖动、记忆，AI 笔合并菜单。
const doc = document
const dock = doc.querySelector('.main > nav.tools')
const mainEl = doc.querySelector('.main')
const grip = doc.getElementById('dock-grip')
const aiBtn = doc.getElementById('ai-menu-toggle')
const aiMenu = doc.getElementById('ai-mode-menu')
const STORE_KEY = 'inkchat.dock.pos'
const GAP = 8
const MIN_TOP_INSET = 56

if(dock && grip && aiBtn && aiMenu && mainEl){
  let pos = { mode: 'top', top: null, rightTop: null }
  try{ const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); if(s && (s.mode === 'top' || s.mode === 'right')) pos = { mode: s.mode, top: null, rightTop: typeof s.rightTop === 'number' ? s.rightTop : null } }catch{}
  const save = () => { try{ localStorage.setItem(STORE_KEY, JSON.stringify({ mode: pos.mode, rightTop: pos.rightTop })) }catch{} }

  // ── 顶部/右侧位置计算 ──
  function mainMetrics(){
    const r = mainEl.getBoundingClientRect()
    return { left: Math.max(0, r.left), right: Math.min(window.innerWidth, r.right), width: Math.max(0, r.width) }
  }
  function headerBottom(){
    const h = doc.querySelector('.main > .top')
    if(!h) return 52
    const r = h.getBoundingClientRect()
    return r.bottom
  }
  function clearDragInline(){
    dock.style.removeProperty('left')
    dock.style.removeProperty('right')
    dock.style.removeProperty('transform')
  }
  function applyTop(){
    clearDragInline()
    const m = mainMetrics()
    const w = Math.min(dock.scrollWidth || 400, m.width - GAP * 2)
    let center = (m.left + m.right) / 2
    const half = w / 2
    center = Math.max(m.left + half + GAP, Math.min(m.right - half - GAP, center))
    dock.style.setProperty('--dock-left', center + 'px')
    const top = Math.max(MIN_TOP_INSET, headerBottom() + 10)
    dock.style.top = top + 'px'
    dock.classList.remove('dock-right')
    dock.classList.add('dock-top')
  }
  function rightReserve(){
    // 底栏、右页别针预留
    const bar = doc.querySelector('#aibar')
    const barH = bar && !bar.hidden ? bar.getBoundingClientRect().height + 12 : 0
    const composer = doc.querySelector('.main > .composer')
    const compH = composer ? composer.getBoundingClientRect().height : 0
    const reserve = Math.max(barH, compH ? 0 : 0)
    const pin = doc.querySelector('.pin-reading')
    return reserve
  }
  function applyRight(){
    clearDragInline()
    const m = mainMetrics()
    const w = 48
    dock.classList.add('dock-right')
    dock.classList.remove('dock-top')
    dock.style.setProperty('--dock-left', '0px')
    const maxTop = window.innerHeight - (dock.offsetHeight || 300) - 78
    const minTop = Math.max(72, headerBottom() + 8)
    let t = pos.rightTop
    if(typeof t !== 'number') t = 84
    t = Math.max(minTop, Math.min(Math.max(minTop, maxTop), t))
    dock.style.top = t + 'px'
    const left = m.right - w - GAP
    dock.style.left = Math.max(m.left + GAP, left) + 'px'
    dock.style.right = 'auto'
    dock.style.transform = 'none'
  }
  function apply(){
    if(pos.mode === 'right') applyRight()
    else applyTop()
    if(!aiMenu.hidden) placeMenu()
  }

  // ── 拖动（interact 1.10.29）──
  let dragging = false, dragStart = null, baseLeft = 0, baseTop = 0, dragClientX = 0, suppressClick = false
  if(window.interact){
    window.interact(grip).draggable({
      inertia: false,
      modifiers: [
        window.interact.modifiers.restrictRect({ restriction: 'window', endOnly: false, margin: 6 })
      ],
      listeners: {
        start(ev){
          dragging = true
          dragStart = { x: ev.clientX ?? ev.interaction.pointerX, y: ev.clientY ?? ev.interaction.pointerY }
          dragClientX = dragStart.x
          const r = dock.getBoundingClientRect()
          baseLeft = r.left; baseTop = r.top
          dock.classList.add('dock-dragging')
          closeMenu()
        },
        move(ev){
          const dx = ev.clientX ?? ev.interaction.pointerX
          const dy = ev.clientY ?? ev.interaction.pointerY
          dragClientX = dx
          const ox = dx - dragStart.x, oy = dy - dragStart.y
          const r = dock.getBoundingClientRect()
          const w = r.width, h = r.height
          const m = mainMetrics()
          let nx = baseLeft + ox, ny = baseTop + oy
          nx = Math.max(GAP, Math.min(window.innerWidth - w - GAP, nx))
          ny = Math.max(6, Math.min(window.innerHeight - h - 6, ny))
          pos.mode = 'top'
          dock.classList.remove('dock-right')
          dock.classList.add('dock-top')
          dock.style.left = (nx + w / 2) + 'px'
          dock.style.top = ny + 'px'
          dock.style.right = 'auto'
          dock.style.transform = 'translateX(-50%)'
        },
        end(ev){
          dragging = false
          dragClientX = ev.clientX ?? ev.interaction?.pointerX ?? dragClientX
          dock.classList.remove('dock-dragging')
          const r = dock.getBoundingClientRect()
          const m = mainMetrics()
          if(dragClientX > m.right - m.width * 0.28){
            pos.mode = 'right'
            pos.rightTop = Math.round(r.top)
          } else {
            pos.mode = 'top'
          }
          save()
          apply()
          suppressClick = true
          setTimeout(() => { suppressClick = false }, 0)
        }
      }
    })
  }

  // ── 点按抓手切换两处 ──
  grip.addEventListener('click', e => {
    e.stopPropagation()
    if(dragging || suppressClick) return
    pos.mode = pos.mode === 'right' ? 'top' : 'right'
    if(pos.mode === 'right') pos.rightTop = null
    save()
    apply()
  })
  grip.addEventListener('keydown', e => {
    if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); grip.click() }
  })

  // ── AI 笔合并菜单 ──
  function closeMenu(){
    if(aiMenu.hidden) return
    aiMenu.hidden = true
    aiBtn.setAttribute('aria-expanded', 'false')
  }
  function placeMenu(){
    aiMenu.hidden = false
    aiBtn.setAttribute('aria-expanded', 'true')
    const br = aiBtn.getBoundingClientRect()
    const mw = aiMenu.offsetWidth || 160
    const mh = aiMenu.offsetHeight || 96
    let left, top
    if(dock.classList.contains('dock-right')){
      left = br.left - mw - 8
      top = br.top
    } else {
      left = br.left + br.width / 2 - mw / 2
      top = br.bottom + 8
    }
    left = Math.max(GAP, Math.min(window.innerWidth - mw - GAP, left))
    if(top + mh > window.innerHeight - GAP){
      top = dock.classList.contains('dock-right') ? Math.max(GAP, window.innerHeight - mh - GAP) : Math.max(GAP, br.top - mh - 8)
    }
    aiMenu.style.left = left + 'px'
    aiMenu.style.top = top + 'px'
  }
  function openMenu(){
    if(!aiMenu.hidden){ closeMenu(); return }
    doc.dispatchEvent(new CustomEvent('inkchat:close-panels', { bubbles: true }))
    placeMenu()
  }
  function syncActive(){
    let cur = null
    for(const btn of aiMenu.querySelectorAll('[data-mode]')){
      const on = btn.classList.contains('active')
      btn.setAttribute('aria-checked', on ? 'true' : 'false')
      if(on) cur = btn.dataset.mode
    }
    aiBtn.classList.toggle('active', !!cur)
    const lasso = cur === 'lasso'
    const text = lasso ? '圈选提问' : cur === 'ai' ? 'AI 笔' : 'AI 笔'
    aiBtn.setAttribute('aria-label', lasso ? '圈选提问' : 'AI 笔选项')
    aiBtn.title = lasso ? '圈选提问' : 'AI 笔选项'
    const ic = aiBtn.querySelector('.i-spark, .i-lasso')
    if(ic){
      ic.classList.toggle('i-spark', !lasso)
      ic.classList.toggle('i-lasso', lasso)
    }
    const lab = aiBtn.querySelector('.ai-menu-label')
    if(lab && lab.textContent !== text) lab.textContent = text
  }
  aiBtn.addEventListener('click', e => { e.stopPropagation(); openMenu() })
  aiMenu.addEventListener('click', e => {
    const b = e.target.closest('[data-mode]')
    if(!b) return
    closeMenu()
    setTimeout(syncActive, 0)
  })
  // 同步原有 .active 状态
  const obs = new MutationObserver(syncActive)
  obs.observe(dock, { subtree: true, attributes: true, attributeFilter: ['class'] })
  obs.observe(aiMenu, { subtree: true, attributes: true, attributeFilter: ['class'] })
  syncActive()

  doc.addEventListener('pointerdown', e => {
    if(aiMenu.hidden) return
    if(e.target.closest('#ai-mode-menu') || e.target.closest('#ai-menu-toggle')) return
    closeMenu()
  })
  doc.addEventListener('keydown', e => { if(e.key === 'Escape' && !aiMenu.hidden){ closeMenu(); aiBtn.focus() } })
  doc.addEventListener('inkchat:close-panels', e => { if(e.target === doc || e.target === aiMenu) closeMenu() })
  doc.addEventListener('inkchat:close-panels', e => { if(dock.querySelector('.brush-panel:not([hidden])')) closeMenu() })

  // ── 位置响应 ──
  const rerender = () => { if(!dragging) apply() }
  window.addEventListener('resize', rerender)
  window.addEventListener('orientationchange', () => setTimeout(rerender, 120))
  if(window.ResizeObserver){
    const ro = new ResizeObserver(rerender)
    ro.observe(mainEl)
    ro.observe(dock)
  }
  new MutationObserver(rerender).observe(doc.body, { attributes: true, attributeFilter: ['class'] })
  requestAnimationFrame(apply)
}

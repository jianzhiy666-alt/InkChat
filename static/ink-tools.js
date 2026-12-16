// 手指书写与局部橡皮预览：import 即生效。
// 1) input#finger-ink 开关（单独 localStorage，默认关闭）：开启后 touch 可书写，
//    关闭时在 document 捕获阶段拦截 .sheet svg 上的 touch，避免下层画笔收到掌压；
//    笔/鼠标指针透传；笔一落下立即停止已开始的手指滚动，直到全部手指抬起。
// 2) previewStart/previewPoint/clearPreview：局部橡皮用临时 SVG mask 做增量预览，
//    不走 getBBox，不向 target 内插入节点，只在 target.style 上设 mask。
const FINGER_KEY = 'inkchat.fingerInk.v1'
const SVGNS = 'http://www.w3.org/2000/svg'

const fingerBox = document.getElementById('finger-ink')
let fingerOn = false
try { fingerOn = localStorage.getItem(FINGER_KEY) === '1' } catch {}
if (fingerBox) fingerBox.checked = fingerOn
function applyFingerOn(){
  document.documentElement.classList.toggle('finger-ink-on', fingerOn)
}
applyFingerOn()

// 已拦截的触摸：pointerId -> {startY,lastY,target}；以及已开始滚动的触摸集合。
const blockedTouches = new Map()
let penDown = 0
function cleanupTouch(){ blockedTouches.clear() }

if (fingerBox) fingerBox.addEventListener('change', () => {
  fingerOn = !!fingerBox.checked
  try { localStorage.setItem(FINGER_KEY, fingerOn ? '1' : '0') } catch {}
  applyFingerOn()
  if (!fingerOn) cleanupTouch()
})

function inSheetSvg(target){
  return !!(target && target.closest && target.closest('.sheet svg'))
}

function onPointerDownCapture(e){
  const t = e.target
  if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
    if (e.pointerType === 'pen' && e.type === 'pointerdown') {
      penDown++
      // 笔落下：立即停止已开始的手指滚动，且这些触摸继续被屏蔽到抬起。
      for (const id of [...blockedTouches.keys()]) blockedTouches.get(id).scroll = false
    }
    return
  }
  if (e.pointerType !== 'touch') return
  if (!inSheetSvg(t)) return
  // 开启手指书写：touch 作为画笔透传，不拦截。
  if (fingerOn && !penDown && !blockedTouches.size) return
  // 关闭手指书写（或笔正在书写/已有被拦截触摸）：立即拦截，避免下层画笔收到。
  e.stopImmediatePropagation()
  e.preventDefault()
  if (e.type === 'pointerdown') {
    blockedTouches.set(e.pointerId, { startY: e.clientY, lastY: e.clientY, scroll: !fingerOn && penDown === 0, target: t })
  } else if (blockedTouches.has(e.pointerId)) {
    blockedTouches.get(e.pointerId).scroll = false
  }
}

function onPointerMoveCapture(e){
  if (e.pointerType !== 'touch') return
  const rec = blockedTouches.get(e.pointerId)
  if (!rec) {
    // 非追踪中的 touch 移动：若在 sheet svg 上且不放行，则屏蔽。
    if (!inSheetSvg(e.target)) return
    if (fingerOn && !penDown) return
    e.stopImmediatePropagation(); e.preventDefault(); return
  }
  e.stopImmediatePropagation(); e.preventDefault()
  if (rec.scroll) {
    const dy = rec.lastY - e.clientY
    if (dy) window.scrollBy(0, dy)
    rec.lastY = e.clientY
  }
}

function onPointerUpCapture(e){
  if (e.pointerType === 'pen') {
    if (e.type === 'pointerup' || e.type === 'pointercancel') penDown = Math.max(0, penDown - 1)
    return
  }
  if (e.pointerType !== 'touch') return
  const rec = blockedTouches.get(e.pointerId)
  if (rec) {
    e.stopImmediatePropagation(); e.preventDefault()
    blockedTouches.delete(e.pointerId)
  }
}

document.addEventListener('pointerdown', onPointerDownCapture, true)
document.addEventListener('pointermove', onPointerMoveCapture, true)
document.addEventListener('pointerup', onPointerUpCapture, true)
document.addEventListener('pointercancel', onPointerUpCapture, true)

window.addEventListener('blur', () => { cleanupTouch(); penDown = 0 })
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cleanupTouch(); penDown = 0; clearPreview() }
})

// ── 局部橡皮预览：临时 SVG mask ────────────────────────────────────────────
const previews = new Set()   // 每个正在预览的 {target, partEl, mask, defs, path, rect, raf, pending, radius}
let previewBound = false
function bindPreviewCleanup(){
  if (previewBound) return
  previewBound = true
  const clearAll = () => { for (const p of [...previews]) clearOne(p) }
  window.addEventListener('pagehide', clearAll)
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAll() })
  window.addEventListener('beforeprint', clearAll)
}

function clearOne(p){
  if (!p) return
  previews.delete(p)
  if (p.raf) { cancelAnimationFrame(p.raf); p.raf = 0 }
  try { p.target.style.mask = ''; p.target.style.webkitMask = '' } catch {}
  if (p.path && p.path.parentNode) p.path.remove()
  if (p.rect && p.rect.parentNode) p.rect.remove()
  if (p.defs && p.defs.parentNode) p.defs.remove()
  p.target = p.partEl = p.mask = p.defs = p.path = p.rect = null
}

function setupMask(p){
  const w = p.target.clientWidth || 1, h = p.target.clientHeight || 1
  const defs = document.createElementNS(SVGNS, 'defs')
  const mask = document.createElementNS(SVGNS, 'mask')
  mask.setAttribute('id', p.maskId)
  mask.setAttribute('maskUnits', 'userSpaceOnUse')
  mask.setAttribute('maskContentUnits', 'userSpaceOnUse')
  mask.setAttribute('x', '0'); mask.setAttribute('y', '0')
  mask.setAttribute('width', String(w)); mask.setAttribute('height', String(h))
  const rect = document.createElementNS(SVGNS, 'rect')
  rect.setAttribute('x', '0'); rect.setAttribute('y', '0')
  rect.setAttribute('width', String(w)); rect.setAttribute('height', String(h))
  rect.setAttribute('fill', '#fff')
  const path = document.createElementNS(SVGNS, 'path')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', '#000')
  path.setAttribute('stroke-width', String(p.radius * 2))
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  mask.append(rect, path)
  defs.append(mask)
  p.partEl.appendChild(defs)
  p.defs = defs; p.mask = mask; p.rect = rect; p.path = path
  const url = 'url(#' + p.maskId + ')'
  p.target.style.mask = url
  p.target.style.webkitMask = url
}

function ensurePreview(target, partEl, radius){
  let p = null
  for (const q of previews) if (q.target === target) { p = q; break }
  if (!p) {
    bindPreviewCleanup()
    p = {
      target, partEl, radius,
      maskId: 'ink-erase-mask-' + Math.random().toString(36).slice(2, 10),
      path: null, rect: null, mask: null, defs: null,
      d: '', raf: 0, pending: null
    }
    previews.add(p)
  }
  if (!p.defs) setupMask(p)
  return p
}

export function previewStart(target, partEl, radius){
  if (!target || !partEl) return
  const p = ensurePreview(target, partEl, radius || 11)
  p.d = ''
  if (p.path) p.path.setAttribute('d', '')
  p.pending = null
}

function appendPoint(p, pt){
  if (!p || !p.path) return
  const x = pt[0], y = pt[1]
  if (!p.d) {
    p.d = 'M' + x + ' ' + y + 'L' + (x + 0.01) + ' ' + (y + 0.01)
  } else {
    p.d += 'L' + x + ' ' + y
  }
}

export function previewPoint(pt){
  if (!pt) return
  for (const p of previews) {
    if (!p.path) continue
    appendPoint(p, pt)
    p.pending = p.d
    if (!p.raf) {
      p.raf = requestAnimationFrame(() => {
        p.raf = 0
        if (p.path && p.pending != null) p.path.setAttribute('d', p.pending)
      })
    }
  }
}

export function clearPreview(){
  for (const p of [...previews]) clearOne(p)
}

// InkChat 界面壳：侧栏/目录/搜索、工具条、更多菜单、输入框增强、发送中状态、代码复制。
// 只做外壳与表现，不改 main.js 的问答、画笔、AI 逻辑与本地数据结构。
import {store} from './store.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const feed = $('#feed')

// ───── 侧栏开合：宽屏可开关，跨断点自动切换，窄屏默认关闭 ─────
const mqWide = window.matchMedia('(min-width:1100px)')
let sideOff = !mqWide.matches
function applySide(){
  document.body.classList.toggle('side-off', sideOff)
  const scrim = $('#scrim')
  if(scrim) scrim.hidden = mqWide.matches || sideOff
}
function closeSide(){ sideOff = true; applySide() }
function openSide(){ sideOff = false; applySide() }
applySide()
$('#side-hide')?.addEventListener('click', closeSide)
$('#side-show')?.addEventListener('click', openSide)
$('#scrim')?.addEventListener('click', closeSide)
mqWide.addEventListener('change', () => { sideOff = !mqWide.matches; applySide() })

// ───── 工具条折叠：默认全部展开 ─────
const foldBtn = $('#tools-fold')
function setFolded(folded){
  document.body.classList.toggle('tools-folded', folded)
  if(!foldBtn) return
  foldBtn.setAttribute('aria-expanded', String(!folded))
  foldBtn.setAttribute('aria-label', folded ? '展开工具栏' : '收起工具栏')
  foldBtn.title = folded ? '展开工具栏' : '收起工具栏'
}
setFolded(false)
foldBtn?.addEventListener('click', () => setFolded(!document.body.classList.contains('tools-folded')))

// ───── 更多菜单 ─────
const more = $('#more'), menu = $('#more-menu')
function closeMenu(){ if(menu) menu.hidden = true; more?.setAttribute('aria-expanded', 'false') }
more?.addEventListener('click', e => {
  if(!menu) return
  e.stopPropagation()
  const open = menu.hidden
  menu.hidden = !open
  more.setAttribute('aria-expanded', String(open))
})
document.addEventListener('pointerdown', e => {
  if(menu && !menu.hidden && !e.target.closest('.more-wrap')) closeMenu()
})
document.addEventListener('keydown', e => {
  if(e.key === 'Escape'){
    closeMenu()
    if(document.body.classList.contains('streaming')){          // 生成中按 Esc = 停止
      const stop = document.getElementById('stop')
      if(stop) stop.click()
      return
    }
    const decks = document.getElementById('decks')
    if(decks && decks.open) decks.close()
    return
  }
  if((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k'){
    const q = document.getElementById('search-q')
    if(!q) return
    e.preventDefault()
    if(sideOff) openSide()   // 侧栏隐藏时先把侧栏叫出来
    q.focus(); q.select()
  }
})
$('#print-2')?.addEventListener('click', () => { closeMenu(); $('#print')?.click() })
$('#reset-2')?.addEventListener('click', () => { closeMenu(); $('#reset')?.click() })

// ───── 上传 / AI 捷径 ─────
$('#load-btn')?.addEventListener('click', () => {
  $('#load')?.click()
  if(!mqWide.matches) closeSide()
})
const homeHints = $$('.home-hint')
for(const btn of homeHints) btn.addEventListener('click', () => {
  if(!prompt || prompt.value || window.inkchat?.busy) return
  const chip = $('#img-chip')
  if(chip && !chip.hidden && chip.querySelector('img')?.src) return
  prompt.value = btn.dataset.homeTip || ''
  prompt.dispatchEvent(new Event('input', { bubbles: true }))
  prompt.focus()
  autosize()
})
const aiShortcut = $('#ai-shortcut')
aiShortcut?.addEventListener('click', e => {
  e.preventDefault()
  const target = document.querySelector('#ai-mode-menu [data-mode="ai"]')
  if(target) target.click()
})

// ───── 回到最新消息：仅在向上翻看长对话、阅读模式且无弹窗时出现 ─────
const toLatest = $('#to-latest')
const feedEnd = $('#feed-end')
const toLatestMq = window.matchMedia('(min-width:700px)')
let awayFromEnd = false
const syncToLatest = () => { if(toLatest) toLatest.hidden = !awayFromEnd || !toLatestMq.matches }
if(toLatest && feedEnd && 'IntersectionObserver' in window){
  const footObserver = new IntersectionObserver(entries => {
    awayFromEnd = !entries[entries.length - 1].isIntersecting
    syncToLatest()
  }, { rootMargin: '0px 0px 130px 0px' })
  footObserver.observe(feedEnd)
} else if(toLatest){
  toLatest.hidden = true
}
if(toLatest){
  const onMqChange = () => syncToLatest()
  if(toLatestMq.addEventListener) toLatestMq.addEventListener('change', onMqChange)
  else if(toLatestMq.addListener) toLatestMq.addListener(onMqChange)
  syncToLatest()
}
toLatest?.addEventListener('click', e => {
  const reduce = window.matchMedia('(prefers-reduced-motion:reduce)').matches
  const instant = reduce || e.detail === 0
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: instant ? 'instant' : 'smooth' })
})

// ───── 输入条高度：同步到底部留白与 #snack 位置 ─────
const composerEl = $('.composer'), aiBarEl = $('#aibar')
if('ResizeObserver' in window){
  let lastDock = ''
  const dockHeights = new WeakMap()
  let dockFrame = 0
  const dockObserver = new ResizeObserver(entries => {
    for(const e of entries){
      const t = e.target
      if(t.hidden || getComputedStyle(t).display === 'none'){ dockHeights.set(t, 0); continue }
      const box = e.borderBoxSize?.[0]
      const h = box ? box.blockSize : (t.getBoundingClientRect().height)
      dockHeights.set(t, h || 0)
    }
    if(dockFrame) return
    dockFrame = requestAnimationFrame(() => {
      dockFrame = 0
      let dock = 0
      if(composerEl) dock = Math.max(dock, dockHeights.get(composerEl) || 0)
      if(aiBarEl) dock = Math.max(dock, dockHeights.get(aiBarEl) || 0)
      const prevDock = lastDock === '' ? null : parseFloat(lastDock)
      const next = String(Math.round(dock * 100) / 100)
      if(next !== lastDock){
        const atBottom = document.documentElement.scrollHeight - window.scrollY - window.innerHeight <= 56
        const reading = document.querySelector('nav.tools [data-mode="read"].active')
        const grew = prevDock !== null && prevDock > 0 && dock > prevDock && (dockHeights.get(composerEl) || 0) > prevDock
        const promptFocused = document.activeElement?.id === 'prompt'
        lastDock = next
        document.documentElement.style.setProperty('--dock-height', next + 'px')
        if(grew && reading && document.querySelector('#feed article') && toLatestMq.matches && promptFocused && atBottom){
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
        }
      }
    })
  })
  if(composerEl) dockObserver.observe(composerEl)
  if(aiBarEl) dockObserver.observe(aiBarEl)
}

// ───── 输入框：自动增高、Enter 发送、中文输入法兼容 ─────
const form = $('#send'), prompt = $('#prompt'), sendBtn = form?.querySelector('.send-btn')
function autosize(){
  if(!prompt) return
  prompt.style.height = 'auto'
  prompt.style.height = Math.min(prompt.scrollHeight, Math.round(window.innerHeight * 0.34)) + 'px'
}
function canSend(){ return !!sendBtn && !sendBtn.disabled }
// 草稿按会话存：输入停下来 300ms 再写，切会话/刷新由 main.js 的 remount 读回来（同一个 key）。
const DRAFT_KEY = 'inkchat.drafts.v1'
let draftTimer = 0
function beforeSwitch(){
  if(window.inkchat?.busy){ note('等当前回答结束或先点停止再切换对话。'); return false }
  if(window.inkchat?.confirmLeaveDraft && !window.inkchat.confirmLeaveDraft()) return false
  clearTimeout(draftTimer)
  try {
    const id = store.current().id
    const map = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {}
    if(prompt && prompt.value) map[id] = prompt.value; else delete map[id]
    localStorage.setItem(DRAFT_KEY, JSON.stringify(map))
  } catch {}
  return true
}
function saveDraft(){
  const id = store.current().id
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    try {
      const map = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {}
      if(prompt.value) map[id] = prompt.value; else delete map[id]
      localStorage.setItem(DRAFT_KEY, JSON.stringify(map))
    } catch {}
  }, 300)
}
if(prompt){
  prompt.addEventListener('input', () => { autosize(); saveDraft() })
  prompt.addEventListener('compositionstart', () => prompt.dataset.ime = '1')
  prompt.addEventListener('compositionend', () => { delete prompt.dataset.ime; autosize() })
  prompt.addEventListener('keydown', e => {
    if(e.key !== 'Enter' || e.shiftKey || e.isComposing || prompt.dataset.ime === '1') return
    e.preventDefault()
    if(form && canSend()) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  })
}
// 只阻止默认导航，不吞事件，不碰 disabled（由 main.js 管理）
form?.addEventListener('submit', e => { e.preventDefault() }, true)
autosize()

// ───── 发送中状态：在同步 onsubmit 置灰后插入临时占位 ─────
let pendingNode = null, failedQuestion = ''
function clearWaiting(){
  if(pendingNode){ pendingNode.remove(); pendingNode = null }
  for(const old of $$('#feed > .waiting')) old.remove()
}
function showWaiting(text){
  clearWaiting()
  const node = document.createElement('div')
  node.className = 'user pending'
  node.textContent = text
  const dots = document.createElement('div')
  dots.className = 'waiting'
  const lab = document.createElement('span'); lab.textContent = '正在思考'
  const d = document.createElement('span'); d.className = 'dots'
  for(let i = 0; i < 3; i++) d.append(document.createElement('i'))
  dots.append(lab, d)
  node.append(dots)
  feed.append(node)
  pendingNode = node
  dots.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
let submitPending = false, publishQuestion = ''
form?.addEventListener('submit', e => {
  if(e.target !== form) return
  if(submitPending) return
  const q = (prompt?.value || '').trim()
  if(!q) return
  submitPending = true
  failedQuestion = q
  publishQuestion = q
  setTimeout(() => {
    submitPending = false
  }, 0)
}, true)
if(sendBtn){
  let wasDisabled = sendBtn.disabled
  new MutationObserver(() => {
    const dis = sendBtn.disabled
    if(dis && !wasDisabled){
      sendBtn.classList.add('busy')
      sendBtn.setAttribute('aria-label', '发送中')
      if(submitPending && publishQuestion && (!pendingNode || pendingNode.firstChild?.textContent !== publishQuestion)){
        // 流式回答已经把问题落进记录时不再重复插占位卡片
        const us = $$('#feed > .user:not(.pending)')
        const last = us[us.length - 1]
        if(!(last && (last.textContent || '').trim() === publishQuestion)) showWaiting(publishQuestion)
      }
    } else if(!dis && wasDisabled){
      sendBtn.classList.remove('busy')
      sendBtn.setAttribute('aria-label', '发送')
      clearWaiting()
      autosize()
      queueMicrotask(() => { rebuildToc(); enhanceCode() })
    }
    wasDisabled = dis
  }).observe(sendBtn, { attributes: true, attributeFilter: ['disabled', 'class'] })
}

// ───── 观察 #feed 直接子节点（不监听子树） ─────
if(feed){
  new MutationObserver(muts => {
    let changed = false
    for(const m of muts){
      for(const n of m.addedNodes) if(n.nodeType === 1 && !n.matches('.pending, .waiting, .err')) changed = true
      for(const n of m.removedNodes) if(n.nodeType === 1 && !n.matches('.pending, .waiting, .err')) changed = true
    }
    if(changed){ enhanceCode(); rebuildToc() }
  }).observe(feed, { childList: true })
}

// ───── 代码块复制按钮（局域网 HTTP 可用，图标按钮，不污染正文） ─────
function fallbackCopy(text){
  const ta = document.createElement('textarea')
  ta.value = text; ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
  document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length)
  let ok = false
  try{ ok = document.execCommand('copy') }catch(_){}
  ta.remove()
  return ok
}
function copyText(text){
  if(navigator.clipboard && window.isSecureContext){
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text))
  }
  return Promise.resolve(fallbackCopy(text))
}
const tintGroups = new WeakMap()
let hljsPromise = null
function loadHljs(){
  if(!hljsPromise) hljsPromise = Promise.all([
    import('./vendor/hljs/core.min.js'),
    import('./vendor/hljs/languages/python.min.js'),
    import('./vendor/hljs/languages/javascript.min.js')
  ]).then(([core, py, js]) => {
    const hljs = core.default || core
    hljs.registerLanguage('python', py.default || py)
    hljs.registerLanguage('javascript', js.default || js)
    return hljs
  })
  return hljsPromise
}
async function tintCode(){
  if(!globalThis.CSS?.highlights || !globalThis.Highlight) return
  const hljs = await loadHljs()
  const codes = $$('#feed pre>code')
  const marks = { 'ink-key': new Highlight(), 'ink-value': new Highlight(), 'ink-comment': new Highlight() }
  const kindOf = name => name === 'hljs-keyword' || name === 'hljs-built_in' ? 'ink-key'
    : name === 'hljs-number' || name === 'hljs-string' || name === 'hljs-literal' ? 'ink-value'
    : name === 'hljs-comment' ? 'ink-comment' : ''
  for(const code of codes.slice(0, 12)){
    const first = code.firstChild
    if(!first || first.nodeType !== 3 || first.nextSibling) continue
    let groups = tintGroups.get(code)
    if(!groups){
      groups = []
      const text = first.data.slice(0, 4000)
      try{
        const tpl = document.createElement('template')
        tpl.innerHTML = hljs.highlightAuto(text, ['python', 'javascript']).value
        if(tpl.content.textContent === text){
          tpl.content.normalize()
          const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT)
          let offset = 0
          for(let n = walker.nextNode(); n; n = walker.nextNode()){
            const cls = n.parentElement?.closest('span')?.className || ''
            const kind = cls.split(/\s+/).map(kindOf).find(Boolean)
            if(kind) groups.push([kind, offset, offset + n.data.length])
            offset += n.data.length
          }
        }
      }catch{}
      tintGroups.set(code, groups)
    }
    for(const [kind, start, end] of groups){
      const r = document.createRange()
      r.setStart(first, start)
      r.setEnd(first, end)
      marks[kind].add(r)
    }
  }
  for(const name of ['ink-key', 'ink-value', 'ink-comment']) CSS.highlights.set(name, marks[name])
}
// 代码行宽估算：非 ASCII 保守算双格，tab 算 8 格；只在每行都很短时才展示语言。
const CODE_LANGS = new Set(['Python','JavaScript','TypeScript','C++','Java','Kotlin','Swift','Go','Rust','C','C#','Objective-C','JSON','YAML','TOML','SQL','HTML','XML','SVG','CSS','SCSS','Sass','Less','Shell','PowerShell','Markdown','Ruby','PHP','Perl','Lua','R','Dart','Scala','Dockerfile','Makefile','Diff','INI','Text'])
function codeFitsLang(text){
  let n=0
  for(const ch of String(text||'')){
    if(ch==='\t'){n+=8-n%8}
    else if(ch==='\n'){n=0}
    else n+=ch.charCodeAt(0)>127?2:1
    if(n>52)return false
  }
  return true
}
function enhanceCode(){
  tintCode().catch(() => {})
  for(const pre of $$('#feed pre')){
    if(pre.querySelector(':scope > .code-copy')) continue
    const code = pre.querySelector('code')
    if(!code) continue
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'code-copy'
    btn.setAttribute('aria-label', '复制代码')
    btn.title = '复制代码'
    const rawLang = String(pre.getAttribute('title') || '').trim()
    const lang = pre.closest('.sheet') && pre.closest('.v2.v3') && CODE_LANGS.has(rawLang) ? rawLang : ''
    if(lang && codeFitsLang(code.textContent || '')){
      btn.dataset.lang = lang
      btn.setAttribute('aria-label', '复制代码（' + lang + '）')
    }
    btn.onclick = async e => {
      e.stopPropagation()
      const ok = await copyText(code.textContent || '')
      btn.classList.toggle('done', ok)
      btn.classList.toggle('fail', !ok)
      const lbl = btn.dataset.lang
      btn.title = ok ? '已复制' : '复制失败'
      clearTimeout(btn._ct)
      btn._ct = setTimeout(() => { btn.classList.remove('done', 'fail'); btn.title = '复制代码' }, 1800)
      if(lbl) btn.setAttribute('aria-label', '复制代码（' + lbl + '）')
    }
    pre.style.position = 'relative'
    pre.append(btn)
  }
}

// ───── 标题目录：来自用户消息，点击定位 ─────
let tocItems = []
function rebuildToc(){
  const toc = $('#toc')
  if(!toc) return
  toc.textContent = ''
  tocItems = []
  $$('#feed > .user:not(.pending)').forEach((el, i) => {
    const text = (el.textContent || '').trim()
    if(!text) return
    const isDeck = el.classList.contains('deck') || /页文字$/.test(text)
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'side-item' + (isDeck ? ' cur' : '')
    const n = document.createElement('span'); n.className = 'n'; n.textContent = isDeck ? '' : String(i + 1)
    const t = document.createElement('span'); t.className = 't'; t.textContent = text.slice(0, 80)
    b.append(n, t)
    b.title = text.slice(0, 120)
    b.onclick = () => {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' })
      for(const x of toc.querySelectorAll('.side-item')) x.classList.remove('on')
      b.classList.add('on')
      if(!mqWide.matches) closeSide()
    }
    toc.append(b)
    tocItems.push({ el, btn: b, text })
  })
  const tocSec = $('#toc-sec')
  if(tocSec){
    const plain = tocItems.filter(x => !/页文字$/.test(x.text) && !x.el.classList.contains('deck')).length
    tocSec.hidden = plain < 2
  }
  if(!tocItems.length){
    const p = document.createElement('div'); p.className = 'side-h'; p.textContent = '还没有消息'
    toc.append(p)
  }
  if(curSearch) runSearch($('#search-q')?.value || '')
}
let scrollTick = 0
window.addEventListener('scroll', () => {
  if(scrollTick || !tocItems.length) return
  scrollTick = requestAnimationFrame(() => {
    scrollTick = 0
    let active = null
    for(const it of tocItems){
      const r = it.el.getBoundingClientRect()
      if(r.top < window.innerHeight * 0.45) active = it
    }
    for(const it of tocItems) it.btn.classList.toggle('on', active === it)
  })
}, { passive: true })

// ───── 搜索全部对话（跨会话；点结果先切会话再定位到那条消息） ─────
let curSearch = ''
const sq = $('#search-q')
function messageNode(i){
  return feed?.querySelectorAll(':scope > .user:not(.pending), :scope > article')[i] || null
}
function jumpToHit(h){
  if(h.sessionId !== store.current().id){
    if(!beforeSwitch()) return
    store.select(h.sessionId)
    window.inkchat?.remount()
  }
  requestAnimationFrame(() => {
    const node = messageNode(h.i)
    if(!node) return
    if(h.kind === 'note-q' || h.kind === 'note-a'){
      const d = node.querySelectorAll('.notes details')[h.noteIdx]
      if(d) d.open = true
    }
    node.scrollIntoView({ block: 'center', behavior: 'smooth' })
    node.animate?.([{ background: '#fff7cf' }, { background: 'transparent' }], { duration: 1200 })
    if(!mqWide.matches) closeSide()
  })
}
function runSearch(q){
  curSearch = (q || '').trim()
  const sec = $('#search-sec'), list = $('#search-list')
  if(!sec || !list) return
  list.textContent = ''
  if(!curSearch){ sec.hidden = true; return }
  const hits = store.search(curSearch, 40)
  hits.forEach((h, i) => {
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'side-item'
    const n = document.createElement('span'); n.className = 'n'; n.textContent = String(i + 1)
    const t = document.createElement('span'); t.className = 't'
    t.textContent = (h.sessionId === store.current().id ? '' : h.title + ' · ') + h.snippet
    b.title = h.title + ' · ' + h.snippet
    b.append(n, t)
    b.onclick = () => jumpToHit(h)
    list.append(b)
  })
  if(!hits.length){
    const p = document.createElement('div'); p.className = 'side-h'; p.textContent = '没有找到匹配内容'
    list.append(p)
  }
  sec.hidden = false
}
let searchTimer = 0
sq?.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => runSearch(sq.value), 120) })

// ───── 状态同步到侧栏 ─────
const mainStatus = $('#status'), sideSt = $('#status')
function syncStatus(){
  if(!sideSt) return
  const txt = (mainStatus?.textContent || '').trim()
  const wrap = sideSt.closest('.state')
  if(!wrap) return
  wrap.classList.remove('on', 'off', 'bad')
  if(/离线/.test(txt)) wrap.classList.add('off')
  else if(/未连接|失败/.test(txt)) wrap.classList.add('bad')
  else if(/DeepSeek|Go|已配置/.test(txt)) wrap.classList.add('on')
}
if(mainStatus){
  syncStatus()
  new MutationObserver(syncStatus).observe(mainStatus, { childList: true, characterData: true, subtree: true })
}
prompt && new MutationObserver(autosize).observe(prompt, { attributes: true, attributeFilter: ['placeholder'] })

// 初始补目录与代码按钮
rebuildToc(); enhanceCode(); syncStatus()

// ───── 多会话列表：新建 / 切换 / 重命名 / 删除，存的是同一份 localStorage ─────
let noteTimer = 0
function note(text){
  const n = $('#snack'); if(!n) return
  n.hidden = false; n.textContent = text
  clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.hidden = true }, 3500)
}
const sessionsEl = $('#sessions')
function fmtWhen(t){
  if(!t) return ''
  const d = new Date(t), now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const p = x => String(x).padStart(2, '0')
  return sameDay ? p(d.getHours()) + ':' + p(d.getMinutes()) : (d.getMonth() + 1) + '/' + d.getDate()
}
function renderSessions(){
  closeSessMenu()
  if(!sessionsEl) return
  const cur = store.current()
  sessionsEl.textContent = ''
  for(const s of store.list()){
    const row = document.createElement('div')
    row.className = 'sess' + (s.id === cur.id ? ' on' : '')
    row.setAttribute('role', 'listitem')
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'sess-item'; b.title = s.title
    const t = document.createElement('span'); t.className = 't'; t.textContent = s.title
    const sub = document.createElement('span'); sub.className = 's'
    sub.textContent = (s.messages.length ? s.messages.length + ' 条 · ' : '') + fmtWhen(s.updatedAt)
    b.append(t, sub)
    b.onclick = () => {
      if(s.id !== store.current().id){
        if(!beforeSwitch()) return
        store.select(s.id)
        window.inkchat?.remount()
      }
      if(!mqWide.matches) closeSide()
    }
    const tools = document.createElement('div'); tools.className = 'sess-tools'
    const moreBtn = document.createElement('button')
    moreBtn.type = 'button'; moreBtn.className = 'sess-more'
    moreBtn.setAttribute('aria-label', '对话操作'); moreBtn.setAttribute('aria-haspopup', 'menu')
    moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.title = '更多操作'
    const ic = document.createElement('span'); ic.className = 'i-ellipsis'
    moreBtn.append(ic)
    moreBtn.onclick = e => { e.stopPropagation(); openSessMenu(moreBtn, s) }
    tools.append(moreBtn)
    row.append(b, tools)
    sessionsEl.append(row)
  }
  const sizeEl = $('#store-size')
  if(sizeEl){
    const kb = store.size() / 1024
    sizeEl.textContent = kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb.toFixed(0) + ' KB'
  }
}
$('#new-chat')?.addEventListener('click', () => {
  if(!beforeSwitch()) return
  store.create()
  window.inkchat?.remount()
  renderSessions()
  $('#prompt')?.focus()
  if(!mqWide.matches) closeSide()
})
window.addEventListener('inkchat:saved', renderSessions)
window.addEventListener('inkchat:session', renderSessions)

// 单会话操作菜单：常驻一个 … 按钮，菜单挂 body 避免被列表裁剪
let sessMenu = null, sessAnchor = null
function closeSessMenu(refocus){
  if(!sessMenu) return
  const menu = sessMenu, trigger = sessAnchor
  sessMenu = null; sessAnchor = null
  menu.remove()
  if(trigger && trigger.isConnected){
    trigger.setAttribute('aria-expanded', 'false')
    if(refocus) trigger.focus()
  }
}
function openSessMenu(trigger, s){
  if(closeMenu) closeMenu()
  if(sessMenu && sessAnchor === trigger){ closeSessMenu(); return }
  closeSessMenu()
  const menu = document.createElement('div'); menu.className = 'sess-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true
  const mk = (label, icon, fn) => {
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'sess-menu-item'; bt.setAttribute('role', 'menuitem')
    const ic = document.createElement('span'); ic.className = 'icon i-' + icon
    const lb = document.createElement('span'); lb.textContent = label
    bt.append(ic, lb); bt.onclick = e => { e.stopPropagation(); closeSessMenu(); fn() }
    menu.append(bt)
  }
  mk('重命名', 'pen-line', () => {
    const v = window.prompt('对话标题', s.title)
    if(v !== null && store.rename(s.id, v)) renderSessions()
  })
  mk('删除对话', 'trash-2', () => {
    if(!beforeSwitch()) return
    if(!window.confirm('删除对话「' + s.title + '」？删除后不可撤销，可以先「导出备份」。')) return
    store.remove(s.id)
    window.inkchat?.remount()
    renderSessions()
  })
  document.body.append(menu); menu.hidden = false
  sessMenu = menu; sessAnchor = trigger
  trigger.setAttribute('aria-expanded', 'true')
  layoutSessMenu()
  const first = menu.querySelector('button')
  if(first) first.focus({ preventScroll: true })
}
function layoutSessMenu(){
  if(!sessMenu || !sessAnchor) return
  const r = sessAnchor.getBoundingClientRect(), m = sessMenu.getBoundingClientRect()
  const pad = 8, vw = window.innerWidth, vh = window.innerHeight
  let left = r.right - m.width
  if(left < pad) left = pad
  if(left + m.width > vw - pad) left = vw - pad - m.width
  let top = r.bottom + 6
  if(r.bottom + m.height + 4 > vh) top = Math.max(pad, r.top - m.height - 6)
  sessMenu.style.left = Math.round(left) + 'px'; sessMenu.style.top = Math.round(top) + 'px'
}
const onSessMenuOutside = e => {
  if(!sessMenu) return
  if(sessMenu.contains(e.target) || e.target.closest('.sess-tools')) return
  closeSessMenu()
}
document.addEventListener('pointerdown', onSessMenuOutside)
document.addEventListener('scroll', () => { if(sessMenu) closeSessMenu() }, true)
document.addEventListener('focusin', e => {
  if(sessMenu && !sessMenu.contains(e.target) && e.target !== sessAnchor) closeSessMenu()
})
window.addEventListener('resize', () => { if(sessMenu){ closeSessMenu() } })
window.addEventListener('orientationchange', () => { if(sessMenu) closeSessMenu() })
document.addEventListener('keydown', e => {
  if(!sessMenu) return
  if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeSessMenu(true); return }
  if(e.key === 'Tab'){ closeSessMenu(); return }
  const items = [...sessMenu.querySelectorAll('button')]
  const idx = items.indexOf(document.activeElement)
  if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
    e.preventDefault(); e.stopPropagation()
    if(!items.length) return
    const next = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
    items[next].focus()
  }
}, true)

// ───── 备份：整库导出成一个 JSON；导入时合并，同 id 的会话跳过 ─────
$('#backup')?.addEventListener('click', () => {
  closeMenu()
  try{
    const data = store.exportData()
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    const d = new Date(), p = x => String(x).padStart(2, '0')
    a.href = URL.createObjectURL(blob)
    a.download = 'inkchat-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json'
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    note('已导出 ' + data.sessions.length + ' 个对话的备份')
  }catch(e){ note('导出失败：' + (e && e.message ? e.message : '未知错误')) }
})
$('#restore')?.addEventListener('click', () => { closeMenu(); $('#restore-file')?.click() })
$('#restore-file')?.addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0]
  e.target.value = ''
  if(!file) return
  if(file.size > 8 * 1024 * 1024) return note('备份文件太大（8 MB 以内）。')
  try{
    const text = await file.text()
    if(!beforeSwitch()) return
    const r = store.importData(text)
    if(!r.ok) return note('这不是 InkChat 的备份文件。')
    window.inkchat?.remount()
    renderSessions()
    note('导入完成：新增 ' + r.added + ' 个对话' + (r.skipped ? '，' + r.skipped + ' 个已存在' : '') + (r.invalid ? '，' + r.invalid + ' 个格式不对' : ''))
  }catch(err){ note('导入失败：' + (err && err.message ? err.message : '文件读不出来')) }
})

store.subscribe(renderSessions)
renderSessions()
if(window.inkchat?.booted?.error) note(window.inkchat.booted.error)

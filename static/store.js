// InkChat 本地多会话存储（v2）。纯数据逻辑，不碰 DOM，可在 node 里单测。
//
// 结构：
//   {version:2, currentId:'s…', sessions:[{id,title,titleLocked,createdAt,updatedAt,messages:[…]}]}
// messages 沿用 v1 的条目格式（{user:true,text} / {text} / {user:true,deck:true,text,material}），
// 所以旧版历史（inkchat.demo.v1）整段搬进一个会话即可，批注 svg、notes、追问都随条目走。
export const K_V1 = 'inkchat.demo.v1'
export const K_V2 = 'inkchat.v2'
export const K_V1_BACKUP = 'inkchat.v1.backup'   // 迁移前的原始副本，只增不删
export const K_V2_CORRUPT = 'inkchat.v2.corrupt' // 损坏的 v2 原文，留作手工恢复
export const DEMO_TITLE = '循环与取值范围'
export const DEMO_MESSAGES = [
  {user: true, text: '帮我复习 Python 循环，举一个例子。'},
  {text: '## range 的终点算不算？\n\n下面的循环从 1 开始，每次增加 1。先猜一下，最后一个输出的数字是多少？\n\n~~~python\nfor i in range(1, 6):\n    print(i)\n~~~\n\n输出结果为 **1、2、3、4、5**，循环一共执行了五次。\n\n**试一试**　要让程序打印到 6，该改哪一个数？'},
]

const clip = (s, n) => (s.length > n ? s.slice(0, n) : s)

/** 会话标题：优先第一条用户提问，其次课件名，最后兜底。 */
export function autoTitle(messages, fallback = '新对话') {
  for (const m of messages || []) {
    if (m && m.user && !m.deck && typeof m.text === 'string' && m.text.trim()) return clip(m.text.trim(), 26)
  }
  for (const m of messages || []) {
    if (m && m.deck && typeof m.text === 'string' && m.text.trim()) {
      return clip(m.text.replace(/\s*·\s*\d+\s*页文字.*$/, '').replace(/\.[A-Za-z0-9]+$/, '').trim() || m.text.trim(), 26)
    }
  }
  return fallback
}

function clean(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null
  // 生成中被刷新/关掉会留下空的回答占位 {text:''}；下次打开直接丢掉，不留空白卡片。
  const empty = typeof m.text !== 'string' || !m.text.trim()
  if (!m.user && !m.deck && empty && !(m.notes && m.notes.length) && !m.svg) return null
  return m
}

/** 把任意来源的会话对象规整成 v2 会话；结构不对返回 null。 */
function cleanSession(raw, makeId, now) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.messages)) return null
  const messages = raw.messages.map(clean).filter(Boolean)
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId(),
    title: (typeof raw.title === 'string' && raw.title.trim()) || autoTitle(messages),
    titleLocked: !!raw.titleLocked,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now(),
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now(),
    messages,
  }
}

function cleanState(raw, makeId, now) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sessions)) return null
  const seen = new Set()
  const sessions = []
  for (const s of raw.sessions) {
    const c = cleanSession(s, makeId, now)
    if (!c || seen.has(c.id)) continue
    seen.add(c.id)
    sessions.push(c)
  }
  if (!sessions.length) return null
  const currentId = sessions.some(s => s.id === raw.currentId) ? raw.currentId : sessions[0].id
  return {version: 2, currentId, sessions}
}

export function createStore(storage, opts = {}) {
  const now = opts.now || (() => Date.now())
  const makeId = opts.id || (() => 's' + now().toString(36) + Math.random().toString(36).slice(2, 7))
  const subs = new Set()
  let state = null

  const get = k => { try { return storage.getItem(k) } catch { return null } }
  const put = (k, v) => { try { storage.setItem(k, v); return true } catch { return false } }

  function emit() { for (const fn of [...subs]) { try { fn() } catch (e) { console.error(e) } } }

  function newSession(messages = [], title) {
    const t = now()
    const msgs = messages.map(clean).filter(Boolean)
    return {id: makeId(), title: title || autoTitle(msgs), titleLocked: false, createdAt: t, updatedAt: t, messages: msgs}
  }

  /**
   * 读取本地数据。顺序：v2 → v1 迁移 → 默认示例。
   * v1 永远不删：迁移前把它原样复制到 inkchat.v1.backup，写完 v2 再读回来核对条目数。
   * 返回 {migrated, error}：error 非空时调用方应提示用户旧数据未能迁移但已保留副本。
   */
  function init() {
    const raw2 = get(K_V2)
    if (raw2) {
      try {
        const st = cleanState(JSON.parse(raw2), makeId, now)
        if (st) { state = st; return {migrated: false, error: ''} }
      } catch {}
      put(K_V2_CORRUPT, raw2)          // 损坏的 v2 先留底，再尝试 v1
    }
    const raw1 = get(K_V1)
    if (raw1 != null && raw1 !== '') {
      put(K_V1_BACKUP, raw1)            // 先备份，再碰任何数据
      let msgs = null
      try { const arr = JSON.parse(raw1); if (Array.isArray(arr)) msgs = arr.map(clean).filter(Boolean) } catch {}
      if (msgs && msgs.length) {
        const session = newSession(msgs, autoTitle(msgs, DEMO_TITLE))
        const candidate = {version: 2, currentId: session.id, sessions: [session]}
        const wrote = put(K_V2, JSON.stringify(candidate))
        let verified = false
        if (wrote) {
          try {
            const back = JSON.parse(get(K_V2) || 'null')
            verified = !!back && back.version === 2 && back.currentId === session.id &&
              back.sessions.length === 1 && back.sessions[0].messages.length === msgs.length
          } catch {}
        }
        state = candidate
        if (verified) return {migrated: true, error: ''}
        return {migrated: false, error: '旧记录已备份，但迁移校验未通过；本次仅在本页使用旧记录，刷新后仍从原记录重试。'}
      }
      state = {version: 2, currentId: '', sessions: [newSession(DEMO_MESSAGES, DEMO_TITLE)]}
      state.currentId = state.sessions[0].id
      put(K_V2, JSON.stringify(state))
      return {migrated: false, error: '旧记录不是有效的对话数组，已保留原始副本并载入示例。'}
    }
    const s = newSession(DEMO_MESSAGES, DEMO_TITLE)
    state = {version: 2, currentId: s.id, sessions: [s]}
    put(K_V2, JSON.stringify(state))
    return {migrated: false, error: ''}
  }

  function ensure() {
    if (!state) init()
    return state
  }

  const sessions = () => ensure().sessions

  function byId(id) {
    return sessions().find(s => s.id === id) || null
  }

  function current() {
    const st = ensure()
    return st.sessions.find(s => s.id === st.currentId) || st.sessions[0]
  }

  /** 最近更新在前。 */
  function list() {
    return [...sessions()].sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt))
  }

  function save() {
    if (!state) return {ok: false, error: '未初始化', bytes: 0}
    let json = ''
    try { json = JSON.stringify(state) } catch { return {ok: false, error: '数据无法序列化', bytes: 0} }
    try {
      storage.setItem(K_V2, json)
      return {ok: true, error: '', bytes: json.length}
    } catch {
      return {ok: false, error: '浏览器存储已满', bytes: json.length}
    }
  }

  function size() {
    try { return JSON.stringify(ensure()).length } catch { return 0 }
  }

  function emitSave() { return save() && emit() }

  function subscribe(fn) { subs.add(fn); return () => subs.delete(fn) }

  function create(title) {
    const st = ensure()
    const s = newSession([], title || '新对话')
    s.titleLocked = false
    st.sessions.push(s)
    st.currentId = s.id
    save()
    emit()
    return s
  }

  function select(id) {
    const st = ensure()
    if (!byId(id) || st.currentId === id) return false
    st.currentId = id
    save()
    emit()
    return true
  }

  function rename(id, title) {
    const s = byId(id)
    const t = (title || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!s || !t) return false
    s.title = t
    s.titleLocked = true
    save()
    emit()
    return true
  }

  function remove(id) {
    const st = ensure()
    const i = st.sessions.findIndex(s => s.id === id)
    if (i < 0) return null
    st.sessions.splice(i, 1)
    if (!st.sessions.length) {
      const s = newSession([], '新对话')
      st.sessions.push(s)
      st.currentId = s.id
    } else if (st.currentId === id) {
      st.currentId = list()[0].id
    }
    save()
    emit()
    return st.currentId
  }

  /** 消息写进会话后调用：刷新 updatedAt，未手动改名时同步自动标题。 */
  function touch(id) {
    const s = byId(id)
    if (!s) return
    s.updatedAt = Math.max(now(), (s.updatedAt || 0) + 1)
    if (!s.titleLocked) s.title = autoTitle(s.messages, s.title || '新对话')
  }

  function touchCurrent() { touch(current().id) }

  /** 导出：完整状态 + 说明字段，可直接作为导入文件。 */
  function exportData() {
    const st = ensure()
    return {app: 'inkchat', version: 2, exportedAt: new Date(now()).toISOString(), currentId: st.currentId, sessions: st.sessions}
  }

  /**
   * 导入：接受 v2 导出文件，或裸 v1 消息数组。
   * 同 id 会话视为已存在并跳过（重复导入不会翻倍）；结构损坏的会话单独计数。
   */
  function importData(data) {
    const st = ensure()
    let raw = data
    if (typeof raw === 'string') { try { raw = JSON.parse(raw) } catch { return {added: 0, skipped: 0, invalid: 1, ok: false} } }
    let incoming = null
    if (Array.isArray(raw)) incoming = [{id: undefined, title: autoTitle(raw.map(clean).filter(Boolean), DEMO_TITLE), messages: raw}]
    else if (raw && Array.isArray(raw.sessions)) incoming = raw.sessions
    if (!incoming) return {added: 0, skipped: 0, invalid: 1, ok: false}
    let added = 0, skipped = 0, invalid = 0
    for (const item of incoming) {
      const c = cleanSession(item, makeId, now)
      if (!c) { invalid++; continue }
      if (byId(c.id)) { skipped++; continue }
      st.sessions.push(c)
      added++
    }
    if (added) save()
    emit()
    return {added, skipped, invalid, ok: true}
  }

  /** 跨会话搜索：返回 {sessionId, title, i, kind, noteIdx, snippet}。 */
  function search(q, limit = 40) {
    const needle = (q || '').trim().toLowerCase()
    if (!needle) return []
    const hits = []
    const push = (s, i, kind, text, noteIdx) => {
      const at = text.toLowerCase().indexOf(needle)
      if (at < 0) return
      const flat = text.replace(/\s+/g, ' ')
      const from = Math.max(0, flat.toLowerCase().indexOf(needle) - 20)
      hits.push({sessionId: s.id, title: s.title, i, kind, noteIdx, snippet: (from > 0 ? '…' : '') + flat.slice(from, from + 68)})
    }
    for (const s of list()) {
      for (let i = 0; i < s.messages.length && hits.length < limit; i++) {
        const m = s.messages[i]
        if (typeof m.text === 'string') push(s, i, m.user ? 'user' : 'text', m.text)
        for (let k = 0; k < (m.notes || []).length && hits.length < limit; k++) {
          const n = m.notes[k] || {}
          if (typeof n.q === 'string') push(s, i, 'note-q', n.q, k)
          if (typeof n.answer === 'string') push(s, i, 'note-a', n.answer, k)
        }
      }
      if (hits.length >= limit) break
    }
    return hits
  }

  return {
    init, current, byId, list, create, select, rename, remove, touch, touchCurrent,
    save, size, subscribe, exportData, importData, search, newSession,
    get state() { return ensure() },
    get sessions() { return sessions() },
  }
}

export const store = createStore(typeof localStorage !== 'undefined' ? localStorage : null)

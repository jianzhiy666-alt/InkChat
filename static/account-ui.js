// 左下角账号 / 设置：本地登录外壳 + 模型与密钥、书写设置入口。
// 账号只写入浏览器 localStorage，不连接账号服务器。
import {openProviders} from './providers.js?v=p1'

const KEY = 'inkchat.account.v1'
const $ = (s) => document.querySelector(s)

let me = null
let pop = null
let opener = null
let loginDlg = null

function readMe() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw)
    if (!v || typeof v !== 'object') return null
    const name = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 24) : ''
    const account = typeof v.account === 'string' ? v.account.trim().slice(0, 80) : ''
    return name ? {name, account} : null
  } catch (_) {
    return null
  }
}
function writeMe() {
  try {
    if (me) localStorage.setItem(KEY, JSON.stringify(me))
    else localStorage.removeItem(KEY)
  } catch (_) {}
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]))
}
function initial(name) {
  const a = Array.from(String(name || '访').trim())
  return (a[0] || '访').toUpperCase()
}
function normalizeName(value) {
  return Array.from(String(value == null ? '' : value).trim()).slice(0, 24).join('')
}
function modelDesc() {
  const t = ($('#status')?.textContent || '').trim()
  return t || '切换服务商与模型'
}

function renderBtn() {
  for (const [avatarId, nameId, subId] of [
    ['account-avatar', 'account-name', 'account-sub'],
    ['account-fab-avatar', 'account-fab-name', 'account-fab-sub']
  ]) {
    const avatar = document.getElementById(avatarId)
    const name = document.getElementById(nameId)
    const sub = document.getElementById(subId)
    if (avatar) {
      avatar.textContent = initial(me ? me.name : '访')
      avatar.classList.toggle('is-in', !!me)
    }
    if (name) name.textContent = me ? me.name : '本机昵称'
    if (sub) sub.textContent = me ? '本机资料 · 设置' : '本机昵称 / 设置'
  }
}

function renderPop() {
  if (!pop) return
  const name = me ? esc(me.name) : '未设置昵称'
  const sub = me ? '本机资料 · 仅此设备' : '只在这台设备显示昵称'
  pop.innerHTML = `
    <div class="account-pop-head">
      <span class="account-avatar${me ? ' is-in' : ''}">${esc(initial(me ? me.name : '访'))}</span>
      <span class="account-pop-copy"><strong>${name}</strong><small>${sub}</small></span>
      ${me
        ? '<button type="button" class="account-mini-btn" data-act="logout">清除昵称</button>'
        : '<button type="button" class="account-mini-btn primary" data-act="login">设置昵称</button>'}
    </div>
    <div class="account-section">
      <div class="account-section-title">设置</div>
      <button type="button" class="account-row" data-act="model">
        <span class="account-row-icon i-spark" aria-hidden="true"></span>
        <span class="account-row-main"><span class="account-row-name">模型与密钥</span><span class="account-row-desc">${esc(modelDesc())}</span></span>
        <span class="account-chev" aria-hidden="true">›</span>
      </button>
      <button type="button" class="account-row" data-act="ink">
        <span class="account-row-icon i-gn-fountain" aria-hidden="true"></span>
        <span class="account-row-main"><span class="account-row-name">书写设置</span><span class="account-row-desc">笔、橡皮、手指书写与 AI 笔延迟</span></span>
        <span class="account-chev" aria-hidden="true">›</span>
      </button>
    </div>`
}

function placePop() {
  if (!pop || !opener) return
  const r = opener.getBoundingClientRect()
  const pr = pop.getBoundingClientRect()
  const vw = window.innerWidth, vh = window.innerHeight
  let left = r.left
  let top = r.top - pr.height - 8
  if (top < 8) top = r.bottom + 8
  if (left < 8) left = 8
  if (left + pr.width > vw - 8) left = Math.max(8, vw - pr.width - 8)
  if (top + pr.height > vh - 8) top = Math.max(8, vh - pr.height - 8)
  pop.style.left = Math.round(left) + 'px'
  pop.style.top = Math.round(top) + 'px'
}

function onDocDown(e) {
  if (!pop) return
  if (pop.contains(e.target) || (opener && opener.contains(e.target))) return
  closePop()
}
function onKey(e) {
  if (e.key === 'Escape' && pop) closePop()
}

function closePop() {
  if (!pop) return
  pop.remove()
  pop = null
  if (opener) opener.setAttribute('aria-expanded', 'false')
  opener = null
  document.removeEventListener('pointerdown', onDocDown, true)
  document.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', placePop)
}

function openPop(btn) {
  if (pop) { closePop(); return }
  opener = btn || $('#account-btn') || $('#account-fab')
  pop = document.createElement('div')
  pop.id = 'account-pop'
  pop.className = 'account-pop'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', '本机资料与设置')
  pop.addEventListener('click', (e) => {
    const row = e.target.closest('[data-act]')
    if (!row) return
    const act = row.dataset.act
    if (act === 'login') { closePop(); openLogin(); return }
    if (act === 'logout') {
      me = null
      writeMe()
      renderBtn()
      renderPop()
      if (pop) placePop()
      return
    }
    if (act === 'model') { closePop(); openProviders(); return }
    if (act === 'ink') {
      closePop()
      document.dispatchEvent(new CustomEvent('inkchat:open-settings'))
    }
  })
  document.body.append(pop)
  renderPop()
  placePop()
  opener?.setAttribute('aria-expanded', 'true')
  document.addEventListener('pointerdown', onDocDown, true)
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', placePop)
}

function buildLogin() {
  loginDlg = document.createElement('dialog')
  loginDlg.id = 'account-login'
  loginDlg.className = 'acct-login-dialog'
  loginDlg.setAttribute('aria-labelledby', 'acct-login-title')
  loginDlg.innerHTML = `
    <div class="acct-login-head"><strong id="acct-login-title">设置本机昵称</strong><button type="button" class="acct-login-close" aria-label="关闭">×</button></div>
    <div class="acct-login-body">
      <p class="acct-login-sub">只在这台设备显示昵称，不会同步或隔离对话。</p>
      <form id="acct-login-form">
        <div class="acct-field"><label for="acct-account">本机昵称</label><input id="acct-account" name="nickname" type="text" maxlength="24" autocomplete="off" spellcheck="false" placeholder="输入昵称（最多 24 字）"></div>
        <div class="acct-login-actions"><button type="button" class="acct-login-cancel">取消</button><button type="submit" class="primary">保存</button></div>
        <p class="acct-login-msg" role="status" aria-live="polite"></p>
      </form>
      <p class="acct-login-note">昵称只保存在当前浏览器；清除昵称不会删除任何聊天记录。</p>
    </div>`
  document.body.append(loginDlg)
  const close = () => loginDlg.close()
  loginDlg.querySelector('.acct-login-close').addEventListener('click', close)
  loginDlg.querySelector('.acct-login-cancel').addEventListener('click', close)
  loginDlg.addEventListener('click', (e) => { if (e.target === loginDlg) close() })
  loginDlg.addEventListener('close', () => {
    const msg = loginDlg?.querySelector('.acct-login-msg')
    if (msg) msg.textContent = ''
    const input = loginDlg?.querySelector('#acct-account')
    if (input) input.value = ''
  })
  loginDlg.querySelector('#acct-login-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const input = loginDlg.querySelector('#acct-account')
    const msg = loginDlg.querySelector('.acct-login-msg')
    const name = normalizeName(input.value)
    if (!name) { msg.textContent = '请输入昵称。'; input.focus(); return }
    me = {name}
    writeMe()
    renderBtn()
    loginDlg.close()
    if (pop) { renderPop(); placePop() }
  })
}

function openLogin() {
  if (!loginDlg) buildLogin()
  const msg = loginDlg.querySelector('.acct-login-msg')
  if (msg) msg.textContent = ''
  const input = loginDlg.querySelector('#acct-account')
  if (input) input.value = me ? me.name : ''
  loginDlg.showModal()
  input?.focus()
  input?.select()
}

export function initAccountUI() {
  me = readMe()
  renderBtn()
  for (const id of ['account-btn', 'account-fab']) {
    const btn = document.getElementById(id)
    if (!btn) continue
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      document.dispatchEvent(new Event('inkchat:close-panels'))
      openPop(btn)
    })
  }
  document.addEventListener('inkchat:close-panels', () => { if (pop) closePop() })
}

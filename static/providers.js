// 模型与密钥：切换服务商（OpenCode Go / DeepSeek 官方），按设备记住选择。
// 默认（从未选择）不请求 /api/providers，保证旧逻辑与离线/mock 不受影响。
// 密钥只在 Mac 本机可管理时临时输入，不落盘、不回显、不写日志。
const KEY='inkchat.provider', API='/api/providers'
const LABEL={go:'OpenCode Go',deepseek:'DeepSeek 官方'}
let cur='default'          // default | go | deepseek，本设备当前使用的服务商
let info=null              // 最近一次 /api/providers 结果
let online=false
let setStatus=()=>{}
let syncOnline=()=>{}
let editId=null            // 正在编辑密钥的服务商（与本机当前选择独立）
let editOpen=false         // 密钥输入框是否展开

export function providerField(){
  return cur==='default'?{}:{provider:cur}
}

function readChoice(){
  try{const v=localStorage.getItem(KEY);return v==='go'||v==='deepseek'?v:'default'}catch{return 'default'}
}
function saveChoice(v){
  cur=v
  try{v==='default'?localStorage.removeItem(KEY):localStorage.setItem(KEY,v)}catch{}
}

const $=s=>document.querySelector(s)
let dlg,listEl,msgEl,keyBox,keyInput,keyBtns,keyNote,closeBtn

function providerOf(){return info?.providers||[]}
function find(id){return providerOf().find(p=>p.id===id)}

function curState(){
  if(!info)return null
  const id=cur==='default'?info.current:cur
  if(!id)return null
  const p=find(id)
  return p||{id,configured:false,overridden:false,model:''}
}

function setOnline(v){
  online=!!v
  syncOnline(online)
}

function applyStatus(){
  const st=curState()
  if(!st){
    // 无可用状态：保持当前 online
    return
  }
  const label=LABEL[st.id]||st.id
  if(st.configured){
    setOnline(true)
    setStatus(`在线 · ${label}${st.overridden?' · 临时密钥':''}`,'on')
  }else{
    setOnline(false)
    setStatus(`${label} 未配置`, 'bad')
  }
}

function render(){
  if(!dlg)return
  if(!info){
    listEl.innerHTML='<p class="pv-err">未能读取服务商状态，请检查连接后重试。</p>'
    msgEl.textContent=''
    keyBox.hidden=true
    return
  }
  const list=providerOf()
  const can=!!info.canManage
  const host=location.hostname
  const local=host==='127.0.0.1'||host==='localhost'
  const canKey=can&&local
  const activeId=cur==='default'?info.current:cur
  listEl.innerHTML=''
  for(const id of ['go','deepseek']){
    const p=list.find(x=>x.id===id)||{id,configured:false,overridden:false,model:''}
    const row=document.createElement('div')
    row.className='pv-row'+(id===activeId?' is-active':'')
    row.setAttribute('role','radio')
    row.setAttribute('aria-checked', String(id===activeId))
    if(!p.configured) row.classList.add('is-off')
    row.innerHTML=`<div class="pv-main"><div class="pv-name">${LABEL[id]}${id===activeId?' <span class="pv-badge">当前</span>':''}</div>
      <div class="pv-model">${p.model?escapeHtml(p.model):'—'}</div>
      <div class="pv-state">${p.configured?(p.overridden?'已配置 · 临时密钥':'已配置'):'未配置密钥'}</div></div>`
    const toggle=document.createElement('button')
    toggle.type='button'; toggle.className='pv-btn'
    toggle.textContent=id===activeId?'已选择':'切换'
    toggle.disabled=!p.configured||id===activeId
    toggle.addEventListener('click',()=>pick(id))
    row.appendChild(toggle)
    if(canKey){
      const edit=document.createElement('button')
      edit.type='button'; edit.className='pv-btn'
      edit.textContent=p.configured?'更换密钥':'设置密钥'
      edit.addEventListener('click',()=>toggleEdit(id))
      row.appendChild(edit)
    }
    listEl.appendChild(row)
  }
  keyBox.hidden=!(canKey&&editOpen&&editId)
  if(canKey&&editOpen&&editId){
    const p=find(editId)||{id:editId,configured:false,overridden:false}
    const usingTemp=!!p.overridden
    keyNote.textContent=`正在设置 ${LABEL[editId]||editId} 的密钥。`+(usingTemp
      ?'当前使用临时密钥：仅本次服务进程有效，重启后自动清除并恢复原密钥。'
      :'输入密钥后保存为临时值：仅本次服务进程有效，重启即清除。密钥不会被保存、回显或写入日志。')
    keyInput.placeholder='为 '+LABEL[editId]+' 输入密钥'
    keyBtns[0].disabled=!keyInput.value.trim()
    keyBtns[1].disabled=!usingTemp
  }
  if(!can){
    msgEl.textContent='密钥管理仅在 Mac 本机打开 http://127.0.0.1:8000 时可用；配对后的设备只能切换已配置的服务商。'
  }else if(!local){
    msgEl.textContent='请在 Mac 本机 http://127.0.0.1:8000 打开以设置密钥。'
  }else if(msgEl.textContent&&cur!=='default'&&!find(cur)?.configured){
    msgEl.textContent='当前选择的'+ (LABEL[cur]||cur) +'未配置密钥，对话请求可能无法使用，请切换或恢复默认。'
  }
}

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

async function apiProviders(body){
  const r=await fetch(API,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{method:'GET'})
  const j=await r.json().catch(()=>({}))
  if(!r.ok)throw Error(typeof j.detail==='string'?j.detail:'操作失败')
  return j
}

async function refresh(){
  try{
    info=await apiProviders()
    msgEl&&(msgEl.textContent='')
  }catch(e){
    info=null
    render()
    return
  }
  applyStatus()
  render()
}

async function pick(id){
  if(id===cur)return
  const p=find(id)
  if(!p||!p.configured){msgEl.textContent='该服务商尚未配置密钥，无法切换。';return}
  saveChoice(id)
  msgEl.textContent=''
  applyStatus()
  render()
}

function toggleEdit(id){
  if(editOpen&&editId===id){
    editOpen=false; editId=null
  }else{
    editOpen=true; editId=id
  }
  if(keyInput)keyInput.value=''   // 切换编辑目标必须清空输入
  msgEl.textContent=''
  render()
  if(!editOpen&&keyInput)keyInput.value=''
}

async function submitKey(){
  if(!editId){msgEl.textContent='请先选择要设置密钥的服务商。';return}
  const key=keyInput.value.trim()
  if(!key){msgEl.textContent='请输入密钥。';return}
  const target=editId
  keyInput.value=''          // 立即清空，避免回显
  try{
    const j=await apiProviders({provider:target,key})
    info=j
    msgEl.textContent='临时密钥已生效。'
    applyStatus()
    editOpen=false; editId=null
    render()
  }catch(e){
    msgEl.textContent=e.message||'保存失败'
  }
}

async function restoreKey(){
  if(!editId)return
  const target=editId
  keyInput.value=''
  try{
    const j=await apiProviders({provider:target,key:''})
    info=j; msgEl.textContent='已恢复原密钥。'
    applyStatus()
    editOpen=false; editId=null
    render()
  }catch(e){msgEl.textContent=e.message||'恢复失败'}
}

function buildDialog(){
  dlg=document.createElement('dialog')
  dlg.className='pv-dialog'
  dlg.innerHTML=`<div class="pv-head"><h2>模型与密钥</h2><button type="button" class="pv-close" aria-label="关闭">×</button></div>
    <div class="pv-list" role="radiogroup" aria-label="服务商"></div>
    <div class="pv-msg" role="status"></div>
    <div class="pv-key" hidden>
      <label class="pv-key-label" for="pv-key">临时密钥</label>
      <input id="pv-key" class="pv-key-input" type="password" autocomplete="off" spellcheck="false" placeholder="输入密钥">
      <div class="pv-key-btns">
        <button type="button" data-act="save" class="pv-btn pv-btn-primary">保存临时密钥</button>
        <button type="button" data-act="restore" class="pv-btn">恢复原密钥</button>
      </div>
      <p class="pv-key-note"></p>
    </div>`
  document.body.appendChild(dlg)
  listEl=dlg.querySelector('.pv-list')
  msgEl=dlg.querySelector('.pv-msg')
  keyBox=dlg.querySelector('.pv-key')
  keyInput=dlg.querySelector('#pv-key')
  keyBtns=[...dlg.querySelectorAll('.pv-key-btns .pv-btn')]
  keyNote=dlg.querySelector('.pv-key-note')
  closeBtn=dlg.querySelector('.pv-close')

  closeBtn.addEventListener('click',()=>dlg.close())
  keyInput.addEventListener('input',()=>render())
  keyBtns[0].addEventListener('click',()=>submitKey())
  keyBtns[1].addEventListener('click',restoreKey)
  dlg.addEventListener('close',()=>{ editOpen=false; editId=null; if(keyInput)keyInput.value='' })
  dlg.addEventListener('click',e=>{ if(e.target===dlg)dlg.close() })
}

export async function openProviders(){
  if(!dlg)buildDialog()
  editOpen=false; editId=null
  if(keyInput)keyInput.value=''
  if(!dlg.open)dlg.showModal()
  render()
  await refresh()
}

export function initProviders(opts){
  if(!opts)return
  setStatus=opts.setStatus
  syncOnline=opts.sync||(()=>{})
  const choice=readChoice()
  cur=choice
  // 绑定「模型与密钥」入口
  const open=$('#provider-open')
  if(open){
    open.addEventListener('click',e=>{
      e.preventDefault();e.stopPropagation()
      if(typeof opts.closeMenu==='function')opts.closeMenu()
      const menu=$('#more-menu'); if(menu)menu.hidden=true
      openProviders()
    })
  }
  if(choice==='default'){
    // 未选择过：完全沿用 /api/status
    setOnline(opts.online)
    return false
  }
  setOnline(false)
  // 非默认：启动后验证 /api/providers；失败则保留原状态并提示
  refresh().catch(()=>{})
  return true
}

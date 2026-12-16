import {createDrauu} from './vendor/drauu.js'
import {marked} from './vendor/marked.js'
import purify from './vendor/purify.js'
import {bindPen,questionPNG} from './pen.js?v=gnink5'
import {initBrush,brushStyle} from './brush.js?v=gnink4'
import {cutInk} from './rubber.js?v=erase1'
import {createAIBar} from './ai-bar.js?v=gnink2'
import {previewStart,previewPoint,clearPreview} from './ink-tools.js'
import {getSetting} from './ink-settings.js?v=gnink1'
import {initEraserUI} from './eraser-ui.js?v=gnink5'
import {initInkSettingsUI} from './ink-settings-ui.js?v=gnink1'
import {initAccountUI} from './account-ui.js?v=acct4'
import {store} from './store.js'
import {initReview} from './review.js?v=night3'

// 兼容原因：Drauu 自带的 lineLineIntersect 用交点坐标与端点做严格比较，刷新还原后的
// 路径存在浮点误差，水平线被垂直擦过时可能判不中。改用参数交点判定并允许 1e-6 误差。
function segmentsCross(a,b){
  const dx=a.x2-a.x1,dy=a.y2-a.y1,u=b.x2-b.x1,v=b.y2-b.y1
  const D=dx*v-dy*u
  if(D===0)return false
  const x=b.x1-a.x1,y=b.y1-a.y1
  const t=(x*v-y*u)/D,w=(x*dy-y*dx)/D
  return t>=-1e-6&&t<=1.000001&&w>=-1e-6&&w<=1.000001
}
const $ = s => document.querySelector(s)
// 弹窗手写区（#pad 已由 canvas 改成 svg）与页面书写共用 pen.js 的同一支笔：
// 低延迟、主动拒绝 Palm、坐标按 svg 视口换算，不再需要 fitPad/设备像素缩放。
const padEl=$('#pad')
bindPen(padEl,{style:()=>brushStyle('pen')})
// 主动回忆练习区：独立 svg，仅本地临时笔迹，不触碰 #pad / 原回答 / 原笔迹 / 追问
const practicePadEl=document.getElementById('practice-pad')
if(practicePadEl)bindPen(practicePadEl,{style:()=>brushStyle('pen')})
function clearPracticePad(){if(practicePadEl)practicePadEl.replaceChildren()}
function setRecalling(on){
  const reveal=document.getElementById('practice-reveal')
  popup.classList.toggle('recalling',!!on)
  if(on)resetRangeVariant()
  review.setPractice(!document.getElementById('practice').hidden,!on)
  if(reveal)reveal.textContent=on?'揭晓解答':'再遮一次'
  syncRangeVariant()
}
function resetPractice(){
  const practice=document.getElementById('practice')
  const recall=document.getElementById('recall')
  if(practice)practice.hidden=true
  if(recall)recall.hidden=true
  clearPracticePad()
  resetRangeVariant()
  setRecalling(false)
}
// #recall：进入主动回忆（默写时只保留独立题干与练习区）
let recallPrevTitle=''
let reviewReturnY=null,reviewFromList=false
window.addEventListener('inkchat:review-open',()=>{reviewReturnY=window.scrollY;reviewFromList=false})
window.addEventListener('inkchat:review-entry',()=>{reviewFromList=true})
const recallBtn=document.getElementById('recall')
if(recallBtn)recallBtn.onclick=()=>{
  const practice=document.getElementById('practice')
  const title=document.getElementById('popup-title')
  if(practice)practice.hidden=false
  recallBtn.hidden=true
  clearPracticePad()
  popup.scrollTop=0
  setRecalling(true)
  if(title){recallPrevTitle=title.textContent;title.textContent='默写自测'}
  clampPopup()
}
// #practice-clear：仅清空练习 svg
const practiceClear=document.getElementById('practice-clear')
if(practiceClear)practiceClear.onclick=()=>{clearPracticePad()}
// #practice-reveal：切换遮住/揭晓，保留练习笔迹对照
const practiceReveal=document.getElementById('practice-reveal')
if(practiceReveal)practiceReveal.onclick=()=>{
  const next=!popup.classList.contains('recalling')
  setRecalling(next)
  clampPopup()
}
// #practice-end：退出回忆，还原标题与 #recall
const practiceEnd=document.getElementById('practice-end')
if(practiceEnd)practiceEnd.onclick=()=>{
  const practice=document.getElementById('practice')
  const title=document.getElementById('popup-title')
  if(practice)practice.hidden=true
  clearPracticePad()
  resetRangeVariant()
  setRecalling(false)
  if(title)title.textContent=recallPrevTitle||'解答'
  if(recallBtn)recallBtn.hidden=false
  clampPopup()
}
// ── 第 4 阶段：Python range 变式。只调用本地结构化出题，不执行任何代码 ───────────
const rangeBox=document.getElementById('range-variant')
const rangeKind=document.getElementById('range-kind')
const rangeNext=document.getElementById('range-next')
const rangeQuestion=document.getElementById('range-question')
const rangeRevealBtn=document.getElementById('range-reveal')
const rangeAnswer=document.getElementById('range-answer')
let rangeState=null
// 单调递增请求代号：resetRangeVariant() 自增使在途请求全部作废，陈旧响应不再写回/清笔迹。
let rangeReqSeq=0
function rangeEligible(n){
  const text=[n?.q,n?.promptOverride,n?.transcript,n?.answer,n?.quote,n?.context].filter(Boolean).join('\n')
  return /\brange\s*\(/.test(text)
}
function resetRangeVariant(){
  rangeReqSeq++
  rangeState=null
  if(rangeBox)rangeBox.hidden=true
  if(rangeQuestion){rangeQuestion.hidden=true;rangeQuestion.textContent=''}
  if(rangeRevealBtn)rangeRevealBtn.hidden=true
  if(rangeAnswer){rangeAnswer.hidden=true;rangeAnswer.textContent=''}
  if(rangeNext){rangeNext.hidden=false;rangeNext.disabled=false}
  popup.classList.remove('range-mode')
}
function syncRangeVariant(){
  const note=review.current?.()||null
  if(rangeState&&rangeState.note!==note)resetRangeVariant()
  const practice=document.getElementById('practice')
  const shown=!!note&&practice&&!practice.hidden&&!popup.classList.contains('recalling')&&rangeEligible(note)
  if(!shown){if(rangeBox)rangeBox.hidden=true;return}
  if(rangeState?.variant){
    if(rangeBox)rangeBox.hidden=false
    rangeQuestion.textContent=rangeState.variant.question;rangeQuestion.hidden=false
    rangeAnswer.textContent=rangeState.revealed?rangeState.variant.answer+'\n'+rangeState.variant.derivation:''
    rangeAnswer.hidden=!rangeState.revealed
    rangeRevealBtn.hidden=rangeState.revealed
    rangeNext.hidden=!rangeState.revealed
    popup.classList.toggle('range-mode',true)
    return
  }
  popup.classList.remove('range-mode')
  if(rangeBox)rangeBox.hidden=false
  if(rangeQuestion)rangeQuestion.hidden=true
  if(rangeRevealBtn)rangeRevealBtn.hidden=true
  if(rangeAnswer)rangeAnswer.hidden=true
  if(rangeNext){rangeNext.hidden=false;rangeNext.disabled=false}
}
async function rangeNextVariant(){
  const note=review.current?.()
  if(!note||!rangeEligible(note))return
  const kind=rangeKind?.value||'auto'
  const seed=(Date.now()^Math.floor(Math.random()*1e9))>>>0
  const token=++rangeReqSeq
  const practiceEl=document.getElementById('practice')
  // 陈旧判定：代号已被重置/新请求覆盖、弹窗已关、笔记已换、或已退出/重新遮答（不在已揭晓的练习模式）。
  const stale=()=>token!==rangeReqSeq||!popup.open||review.current?.()!==note||!practiceEl||practiceEl.hidden||popup.classList.contains('recalling')
  if(rangeNext)rangeNext.disabled=true
  try{
    const response=await fetch('/api/range-variant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({seed,kind,exclude:rangeState?.variant?.key||null})})
    const data=await response.json().catch(()=>({}))
    // 陈旧结果一律忽略：不写 rangeState、不清练习笔迹、不提示、不改弹窗。
    if(stale()){
      if(rangeNext&&token===rangeReqSeq)rangeNext.disabled=false
      return
    }
    if(!response.ok)throw new Error(data.detail||'变式生成失败')
    rangeState={note,variant:data,revealed:false}
    clearPracticePad()
    popup.classList.add('range-mode')
    if(rangeQuestion){rangeQuestion.textContent=data.question;rangeQuestion.hidden=false}
    if(rangeAnswer){rangeAnswer.hidden=true;rangeAnswer.textContent=''}
    if(rangeRevealBtn)rangeRevealBtn.hidden=false
    if(rangeNext){rangeNext.hidden=true;rangeNext.disabled=false}
    clampPopup()
  }catch(err){
    if(stale()){
      if(rangeNext&&token===rangeReqSeq)rangeNext.disabled=false
      return
    }
    if(rangeNext)rangeNext.disabled=false
    toast('变式生成失败：'+(err?.message||'请重试'))
  }
}
rangeNext?.addEventListener('click',rangeNextVariant)
rangeRevealBtn?.addEventListener('click',()=>{
  if(!rangeState?.variant)return
  rangeState.revealed=true
  if(rangeAnswer){rangeAnswer.textContent=rangeState.variant.answer+'\n'+rangeState.variant.derivation;rangeAnswer.hidden=false}
  if(rangeRevealBtn)rangeRevealBtn.hidden=true
  if(rangeNext)rangeNext.hidden=false
  clampPopup()
})
// 等价封装：清空、判空、导出裁剪后的 PNG（只栅格化本层路径，白底深色笔）。
const pad={
  clear(){padEl.replaceChildren()},
  isEmpty(){return !padEl.childElementCount},
  toDataURL(){return pad.isEmpty()?'':questionPNG([...padEl.children])}
}
// ── 局部橡皮：UI 与状态接线，几何/裁剪全部交给现成库 rubber.js 的 cutInk() ──────────
// 独立覆盖层 svg.part 只在橡皮模式接管指针（画笔模式零开销）；只在覆盖层显示跟笔圆环，
// 不画白线、不改底层文字与旧批注。普通橡皮只擦 .ink，一次手势一条历史（空擦不入栈）。
let RUB_R=getSetting('eraserSize')
const SVGNS='http://www.w3.org/2000/svg'
function rubRing(s,pt){                      // 跟笔圆环（尺寸=橡皮半径，逻辑坐标）
  let c=s.ring
  if(!c){
    c=document.createElementNS(SVGNS,'circle')
    c.setAttribute('r',RUB_R);c.setAttribute('fill','none');c.setAttribute('stroke','#126459')
    c.setAttribute('stroke-width','1.5');c.setAttribute('stroke-opacity','.6')
    c.setAttribute('pointer-events','none');c.setAttribute('visibility','hidden')
    s.partEl.appendChild(c);s.ring=c
  }
  c.setAttribute('r',RUB_R)
  if(!pt){c.setAttribute('visibility','hidden');return}
  c.setAttribute('cx',pt[0]);c.setAttribute('cy',pt[1]);c.setAttribute('visibility','visible')
}
function rubHideAll(){for(const s of sheets)if(s.ring)rubRing(s,null)}
// 普通局部橡皮：用 ink 自己的节点/历史接口替换原笔迹，committed 负责全局撤销栈与持久化。
function rubInkCommit(s,map){
  const ink=s.ink, changes=[...map.entries()]
  for(const [orig,frags] of changes){
    ink._removeNode(orig)
    for(const f of frags)ink._appendNode(f)
  }
  ink.commit({
    undo(){for(const [orig,frags] of changes){for(const f of frags)ink._removeNode(f);ink._restoreNode(orig)}},
    redo(){for(const [orig,frags] of changes){ink._removeNode(orig);for(const f of frags)ink._appendNode(f)}}
  })
}
function rubInk(s,trail){
  if(!trail.length)return
  const map=cutInk([...s.ink.el.children],trail,RUB_R)
  if(map.size)rubInkCommit(s,map)            // 没擦到东西：不提交、不入历史
}
// AI 局部橡皮：只改 s.ai 与 s.live（当次待发笔迹），绝不碰 .ink 里的旧批注。
function rubAI(s,trail){
  if(!trail.length||!s.ai.size)return
  const map=cutInk([...s.ai],trail,RUB_R)
  if(!map.size)return
  const live=s.live, changes=[]
  for(const [orig,frags] of map){
    const next=orig.nextSibling
    orig.remove();s.ai.delete(orig)
    for(const f of frags){live.insertBefore(f,next);s.ai.add(f)}
    changes.push({orig,frags,next})
  }
  aiOps.push({undo(){
    for(const c of changes){
      for(const f of c.frags){f.remove();s.ai.delete(f)}
      live.insertBefore(c.orig,c.next&&c.next.parentNode===live?c.next:null)
      s.ai.add(c.orig)
    }
  }})
  if(!s.ai.size)aiClearTimer()               // 全部擦空：不再自动发送
  aiUpdateBar()
  if(aiBar)aiBar.refresh(s)
}
// ── AI 直接书写：连续多笔暂存在 s.live，停笔 1.8s 自动提问 ──────────────────
// 发送时只用 questionPNG([...s.live.children]) 裁出当次手写，不带历史笔迹/材料；
// 切工具、换回答、点取消或页面隐藏都会清掉未发内容和定时器，已提交的批注不受影响。
let aiBar=null, aiSheet=null, direct=null
const aiOps=[]        // 待发区的操作栈（落笔 / 一次局部擦除），供 #ai-undo 逐步回退
let aiErase=false     // AI 局部擦除子状态：暂停自动发送，只动 s.ai 与 s.live
let aiPaused=false    // 页面隐藏、切工具、失败或换笔后暂停；草稿仍留在页面内
let aiPauseReason=''  // hidden / tool / erase / failure / pagehide
let aiSending=false   // 发送在途锁：双击、计时器与手动发送互斥
let aiDraftState=''   // '' | 'paused' | 'sending' | 'failure'，交给 ai-bar 显示
let aiDraftToken=0    // 每次清空或提交后递增；旧请求回来时不得再提交或清掉新草稿
function aiClearTimer(){if(aiBar)aiBar.stop()}
const pendSheet=()=>aiSheet&&aiSheet.ai.size?aiSheet:sheets.find(s=>s.ai.size)
function aiHasPending(){return !!(aiSheet&&aiSheet.ai.size||aiOps.length)}
function aiSetState(){
  aiUpdateBar()
  if(mode==='ai')applyMode()
}
function aiPause(reason='pause'){
  if(!aiSheet||!aiSheet.ai.size||aiSending){aiUpdateBar();return}
  aiPaused=true;aiPauseReason=reason
  aiClearTimer()
  aiUpdateBar()
  if(aiBar)aiBar.setDraftState(reason==='failure'?'failure':'paused')
}
function aiResumeWriting(){
  if(!aiSheet||!aiSheet.ai.size)return
  aiPaused=false;aiPauseReason='';aiDraftState=''
  aiErase=false;aiClearTimer()          // 只恢复书写入口，不立刻再计时
  aiSetState()
}
function confirmDiscardDraft(what='继续操作'){
  if(!aiHasPending())return true
  return window.confirm('当前回答还有未发送的手写草稿，'+what+'会将它丢弃。继续？')
}
function aiUpdateBar(){
  const n=aiSheet?aiSheet.ai.size:0
  $('#ai-ask').disabled=!n||aiSending
  $('#ai-ask').textContent=(aiPaused||aiErase)?'发送':'提问'
  $('#ai-undo').disabled=!n&&!aiOps.length
  $('#ai-erase').disabled=!n&&!aiErase&&!aiPaused
  $('#ai-erase').textContent=(aiErase||aiPaused)?'继续写':'橡皮擦'
  const hasPending=!!(n||aiOps.length||aiErase||aiPaused)
  $('#ai-cancel').textContent=hasPending?'丢弃':'退出'
  $('#aibar span').textContent=aiSending?'✧ 正在发送手写问题…':aiErase?'✎ 橡皮擦只擦待发笔迹，暂停自动发送':aiPaused?'已暂停 · 草稿保留在页面内，点「继续写」或「发送」':('✧ 停笔 '+(getSetting('aiDelayMs')/1000).toFixed(1)+' 秒后自动提问')
  if(aiBar)aiBar.setDraftState(aiSending?'sending':aiPaused?(aiPauseReason==='failure'?'failure':'paused'):'')
}
function aiSchedule(s){
  aiBar.stop()
  if(!s||!s.ai.size)return aiUpdateBar()
  aiSheet=s
  aiUpdateBar()
  if(aiPaused||aiSending||aiErase)return aiBar.setDraftState(aiPaused?'paused':'')
  aiBar.schedule(s)
}
function aiStart(s){
  aiClearTimer()                       // 落笔立刻取消倒计时，计时期间可继续写
  if(aiSending)return false
  if(aiSheet&&aiSheet!==s){
    if(!confirmDiscardDraft('切换到另一条回答'))return false
    clearAI()                           // 用户确认后才丢弃上一条未发笔迹
  }
  aiSheet=s
  aiErase=false
  aiPaused=false;aiPauseReason='';aiDraftState=''
  aiUpdateBar()
  return true
}
function aiFinish(s,path){
  if(aiSending){path.remove();return}
  // 自动发送前忽略单个误触点：只有还没有任何笔画时才丢弃外接框几乎为 0 的孤立点；
  // 已有笔画时保留小点（如英文问号下面的点）。
  let b=null;try{b=path.getBBox()}catch(_){}
  if(b&&b.width<1.5&&b.height<1.5&&!s.ai.size){
    path.remove()
    if(s.ai.size)aiSchedule(s);else{aiClearTimer();aiUpdateBar()}
    return
  }
  s.ai.add(path)
  aiOps.push({undo(){s.ai.delete(path);path.remove()}})
  aiSheet=s
  aiSchedule(s)
}
function aiCancel(s){
  // 笔被系统取消（掌压/指针丢失）时只重置倒计时，已写好的笔迹保留待停顿后发送。
  aiClearTimer()
  if(aiSheet===s&&s.ai.size&&!aiPaused&&!aiSending&&!aiErase)aiSchedule(s)
  else aiUpdateBar()
}
function clearAI(){
  aiClearTimer()
  if(aiBar)aiBar.reset()
  aiDraftToken++
  aiSheet=null;aiErase=false;aiPaused=false;aiPauseReason='';aiSending=false;aiDraftState='';aiOps.length=0
  direct=null
  for(const s of sheets){
    for(const p of s.ai)p.remove()
    s.ai.clear()
  }
  aiUpdateBar()
  if(mode==='ai')applyMode()          // 退出 AI 橡皮时把书写层还给 AI 笔
}
// 当次手写笔迹的屏幕外接框（用于就近取正文与摆放浮窗）。
function aiBox(s){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const p of s.ai){
    const r=p.getBoundingClientRect()
    if(!r.width&&!r.height)continue
    left=Math.min(left,r.left);top=Math.min(top,r.top)
    right=Math.max(right,r.right);bottom=Math.max(bottom,r.bottom)
  }
  if(!isFinite(left))return s.live.getBoundingClientRect()
  return {left,top,right,bottom,width:right-left,height:bottom-top}
}
// 从书写位置最近的正文行/段取 quote（空白处也可）：按真实 DOM 距离，
// 同一行只按水平间距优先，其次紧邻代码；上下文复用 nearby 的有限窗口。
function nearestPick(s,box){
  const {text,map}=flatText(s.text)
  if(!text.trim())return null
  const walk=document.createTreeWalker(s.text,NodeFilter.SHOW_TEXT)
  const range=document.createRange()
  const hx0=box.left,hy0=box.top,hx1=box.right,hy1=box.bottom
  let best=null,node
  while((node=walk.nextNode())){
    const off=map.get(node)
    if(!node.length||off===undefined||!node.data.trim())continue
    const inCode=!!(node.parentElement&&node.parentElement.closest('pre,code'))
    for(let i=0;i<node.length;i++){
      if(!node.data[i].trim())continue
      range.setStart(node,i);range.setEnd(node,i+1)
      const r=range.getBoundingClientRect()
      if(!r.width&&!r.height)continue
      const dx=r.left>hx1?r.left-hx1:hx0>r.right?hx0-r.right:0
      const dy=r.top>hy1?r.top-hy1:hy0>r.bottom?hy0-r.bottom:0
      const same=r.bottom>hy0&&r.top<hy1
      let score=same?dx*0.25:dy*2+dx
      if(inCode)score*=0.85
      if(!best||score<best.score)best={score,off:off+i}
    }
  }
  if(!best)return null
  let a=text.lastIndexOf('\n',best.off-1)+1, b=text.indexOf('\n',best.off)
  if(b<0)b=text.length
  let start=a,end=b
  if(end-start>240){                   // 长段只取命中位置附近的一行，避免 quote 过长
    start=Math.max(a,Math.min(best.off-120,end-240))
    end=Math.min(b,start+240)
  }
  const quote=text.slice(start,end).trim()
  if(!quote)return null
  return {quote,context:nearby(text,a,b)}
}
// 停笔计时到点或点「提问」：在笔迹附近打开 #popup，复用 #ask 的提交流程直接解释。
function aiSend(s){
  aiClearTimer()
  if(!s||!s.ai.size||aiSending)return
  const box=aiBox(s),pick=aiBar.pick(s,box)
  if(!pick){toast('没找到附近的正文，请写在回答文字旁边再试。');return}
  selected={s,quote:pick.quote,context:pick.context}
  $('#quote').textContent=pick.quote
  $('#question').value=''
  $('#error').textContent='';$('#result').textContent='正在解释…'
  $('#compose').hidden=true
  direct=s
  aiPaused=false;aiPauseReason='';aiDraftState=''
  pad.clear()
  openPopup(box)
  syncAsk()
  $('#ask').click()
}
// 记录本次「圈选」的原始指针范围：Drauu 平滑后的 getBBox 会多框住邻近字符。
function trackLasso(loop){
  const svg=loop.el, at=svg.createSVGPoint()
  let id=null, box=null
  const local=e=>{
    const m=svg.getScreenCTM()
    if(!m)return null
    at.x=e.clientX; at.y=e.clientY
    const p=at.matrixTransform(m.inverse())
    return {x:p.x,y:p.y}
  }
  const grow=p=>{
    if(!box)box={left:p.x,right:p.x,top:p.y,bottom:p.y}
    box.left=Math.min(box.left,p.x);box.right=Math.max(box.right,p.x)
    box.top=Math.min(box.top,p.y);box.bottom=Math.max(box.bottom,p.y)
  }
  const down=e=>{
    if(id!==null&&id!==e.pointerId)return
    id=e.pointerId; box=null
    const p=local(e); if(p)grow(p)
  }
  const move=e=>{ if(id===null||id!==e.pointerId)return; const p=local(e); if(p)grow(p) }
  const up=e=>{ if(id===e.pointerId)id=null }
  svg.addEventListener('pointerdown',down)
  window.addEventListener('pointermove',move,{passive:true})
  window.addEventListener('pointerup',up)
  window.addEventListener('pointercancel',up)
  return {take(){
    const b=box; box=null; id=null
    if(!b||!(b.right-b.left)||!(b.bottom-b.top))return null
    // 与 node.getBBox() 同一形状，供 hitTest 直接使用。
    return {x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top}
  }}
}
const popup=$('#popup'), feed=$('#feed')
const sheets=[], undo=[], redo=[]
document.addEventListener('inkchat:settings-change', e => {
  if (!e.detail || e.detail.key !== 'eraserSize') return
  RUB_R = e.detail.value
  for (const s of sheets) if (s.ring) s.ring.setAttribute('r', RUB_R)
})
let selected, mode='read', toastTimer, online=false
// 多会话：对话记录存在 store.js 的 v2 结构里（旧版 inkchat.demo.v1 会整段迁进一个会话）。
// log 始终指向「当前会话」的 messages 数组，后面的读写都沿用这一份引用。
const boot=store.init()
let sessionId=store.current().id
let log=store.current().messages
const review=initReview({getLog:()=>log,getState:()=>store.state,getSessionId:()=>sessionId,save,clampPopup,onAgain:()=>{clearPracticePad();setRecalling(true);clampPopup()},onKnown:()=>toast('已标记为已掌握，可点“撤销”恢复'),openItem:openReviewItem})
function toast(s){
  $('#snack').hidden=false; $('#snack').textContent=s;clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#snack').hidden=true,3500)
}
const VERSION_FIELDS=['layout','materialPages','materialHits','materialExcerpts','sourceStatus','materialTruncated','materialChars'];
let stableSeq=0
function makeStableId(prefix){
  stableSeq+=1
  return prefix+Date.now().toString(36)+stableSeq.toString(36)
}
function ensureStableIds(){
  const st=store.state
  for(const session of st.sessions||[]){
    for(const m of session.messages||[]){
      if(!m)continue
      if(Array.isArray(m.versions)&&m.versions.length>=2&&(!Array.isArray(m.versionData)||m.versionData.length<m.versions.length))ensureVersionData(m)
      if(!m.id)m.id=makeStableId('m')
      for(const n of m.notes||[])if(n&&!n.id)n.id=makeStableId('n')
      if(Array.isArray(m.versionData))for(const d of m.versionData){
        for(const n of d?.notes||[])if(n&&!n.id)n.id=makeStableId('n')
      }
    }
  }
}
function versionSnapshotFromMessage(m,notes){
  const snap={svg:m.svg||'',notes:Array.isArray(notes)?notes.slice():(Array.isArray(m.notes)?m.notes.slice():[])};
  for(const k of VERSION_FIELDS)if(m[k]!==undefined)snap[k]=m[k]
  return snap
}
function captureVersion(st){
  const m=st.m
  const svg=(dirtySheets.has(st)?st.ink.dump():m.svg)||''
  const snap=versionSnapshotFromMessage(m)
  snap.svg=svg
  return snap
}
function ensureVersionData(m){
  if(!Array.isArray(m.versions)||m.versions.length<2)return
  const versions=m.versions.length
  const current=Math.max(0,Math.min(versions-1,Number(m.v)||0))
  const data=Array.isArray(m.versionData)?m.versionData.slice():[]
  const notes=Array.isArray(m.notes)?m.notes:[]
  const currentNotes=notes.filter(n=>n&&(n.pinVersion==null||(Number(n.pinVersion)||0)===current))
  for(let i=0;i<versions;i++){
    if(data[i])continue
    if(i===current){
      data[i]={...versionSnapshotFromMessage(m),notes:currentNotes,svg:m.svg||'',legacy:false}
    }else{
      const oldNotes=notes.filter(n=>n&&(Number(n.pinVersion)||0)===i)
      data[i]={svg:'',notes:oldNotes,legacy:true}
    }
  }
  m.versionData=data
  m.notes=currentNotes
  if(data[current])data[current].notes=currentNotes
}
function applyVersionState(m,index){
  const d=Array.isArray(m.versionData)?m.versionData[index]:null
  if(!d){
    m.svg='';m.notes=[]
    for(const k of VERSION_FIELDS)delete m[k]
    m.sourceStatus='version_unavailable'
    return
  }
  m.svg=String(d.svg||'')
  m.notes=Array.isArray(d.notes)?d.notes:[]
  for(const k of VERSION_FIELDS){
    if(d[k]===undefined)delete m[k]
    else m[k]=d[k]
  }
  if(d.legacy){
    for(const k of ['materialPages','materialHits','materialExcerpts','materialTruncated','materialChars'])delete m[k]
    m.sourceStatus='version_unavailable'
  }
}
function save(){
  ensureStableIds()
  for(const s of sheets){
    const m=s.m
    if(!m||!Array.isArray(m.versions)||m.versions.length<2)continue
    ensureVersionData(m)
    const v=Math.max(0,Math.min(m.versions.length-1,Number(m.v)||0))
    if(s.version!==v)continue                 // 切换/重建中的旧 DOM 不覆盖新版本快照
    m.versionData[v]=captureVersion(s)
  }
  store.touch(sessionId)
  syncTitle()
  const r=store.save()
  if(!r.ok)toast('浏览器存储已满，请先「导出备份」，或删掉不用的旧对话。')
  window.dispatchEvent(new Event('inkchat:saved'))
  return r.ok
}
// Stable message/note ids survive reload so cross-session review entries keep their identity.
ensureStableIds();store.save()
// ── 输入框草稿：按会话 id 各存一份（独立于会话数据），切会话/刷新不串、不丢 ──
const DRAFT_KEY='inkchat.drafts.v1'
function draftMap(){try{const o=JSON.parse(localStorage.getItem(DRAFT_KEY)||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{}}catch{return {}}}
function clearDraft(){const d=draftMap();if(sessionId in d){delete d[sessionId];try{localStorage.setItem(DRAFT_KEY,JSON.stringify(d))}catch{}}}
function restoreDraft(){const ta=$('#prompt');if(!ta)return;ta.value=String(draftMap()[sessionId]||'');ta.dispatchEvent(new Event('input',{bubbles:true}))}
let askBusyCount=0
async function request(url,data,signal=null){
  const options=data instanceof FormData?{body:data}:{body:JSON.stringify(data&&!data.stream&&url==='ask'?{...data,...providerField()}:data),headers:{'Content-Type':'application/json'}}
  if(signal)options.signal=signal
  const own=url==='ask'&&!(data&&data.stream)
  if(own)askBusyCount++
  try{
    const r=await fetch('/api/'+url,{method:'POST',...options})
    const result=await r.json()
    if(!r.ok)throw Error(typeof result.detail==='string'?result.detail:'请求失败，请缩短输入或重新上传。')
    return result
  }finally{if(own)askBusyCount--}
}
const tips={read:'选择「AI 笔」在回答上直接写问题，停笔后自动提问；也可用「批注」书写或「圈选」提问。',pen:'在白色回答区域书写。切回「浏览」即可滚动。',mark:'划过一段文字来高亮。',erase:'横穿一条笔迹，整笔擦除；再点一次「整笔擦除」打开橡皮选项。',partial:'拖动橡皮擦，只擦掉划过的局部笔迹；再点一次「橡皮擦」可调大小与切换模式。',ai:'在回答上直接写问题，停笔后自动提问。',lasso:'圈住一段文字，抬笔后在浮窗里手写或打字提问。'}
let lastMode='read'
// 所有工具/橡皮状态都只通过这里刷新 UI 与各层指针归属（画笔模式下 svg.part 不接管指针）。
function applyMode(){
  const ai=mode==='ai'
  const rub=mode==='partial'||(ai&&aiErase)
  $('#aibar').hidden=!ai
  document.body.classList.toggle('ai-mode',ai)   // 隐藏原 footer，但不改布局
  document.body.classList.toggle('pin-reading',mode==='read')
  if(ai)aiUpdateBar()
  $('#tip').textContent=ai&&aiErase?'橡皮擦只擦待发的 AI 笔迹，旧批注不受影响；点「继续写」回到书写。':tips[mode]
  for(const btn of document.querySelectorAll('[data-mode]')){
    const d=btn.dataset.mode
    const on=d==='partial'?(mode==='partial'||(ai&&aiErase)):d==='ai'?(ai&&!aiErase):mode===d
    btn.classList.toggle('active',on)
    btn.setAttribute('aria-pressed',on?'true':'false')
  }
  const penSt=brushStyle('pen'),markSt=brushStyle('mark')
  for(const s of sheets){
    s.live.classList.toggle('on',(mode==='pen'||ai)&&!aiErase)   // AI 局部擦除时书写层让位给橡皮层
    s.ink.el.classList.toggle('on',mode==='mark'||mode==='erase')   // .ink 仅 荧光笔 / 整笔擦除
    s.loop.el.classList.toggle('on',mode==='lasso')
    s.partEl.classList.toggle('on',rub)                          // 局部橡皮覆盖层
    s.ink.mode=mode==='erase'?'eraseLine':mode==='mark'?'draw':'stylus'
    s.ink.brush.color=mode==='mark'?markSt.color:penSt.color
    s.ink.brush.size=mode==='mark'?markSt.width:penSt.width
  }
  if(!rub){rubHideAll();clearPreview()}
  document.dispatchEvent(new Event('inkchat:mode-change'))
}
function tool(m){
  if(m!=='ai'&&aiHasPending())aiPause('tool')  // 切工具只暂停，不丢未发草稿
  if(m!=='ai')aiErase=false
  lastMode=mode=m
  applyMode()
}
const eraserUI=initEraserUI({getMode:()=>mode,tool})
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{
  const d=b.dataset.mode
  if(((d==='partial'||d==='erase')&&mode===d)||(d==='partial'&&mode==='ai'&&aiErase)){eraserUI.open(b);return}
  if(d==='pen'&&mode==='pen'||d==='mark'&&mode==='mark'){const t=document.getElementById('brush-toggle');if(t)t.click();return}
  // AI 笔有待发笔迹时，顶部「橡皮擦」进入 AI 局部擦除；无待发笔迹则按普通局部橡皮走。
  if(b.dataset.mode==='partial'&&mode==='ai'){
    if(aiErase)return
    if(pendSheet())return aiEraseOn()
  }
  tool(b.dataset.mode)
}
function move(from,to,cmd){
  const s=from.pop()
  if(!s)return toast('本次没有可操作的笔迹。')
  s.ink[cmd](); to.push(s); persist(s);tool(mode)
}
$('#undo').onclick=()=>move(undo,redo,'undo')
$('#redo').onclick=()=>move(redo,undo,'redo')
// AI 笔浮动工具条：立即提问 / 局部橡皮（继续写）/ 撤销（含撤销一次擦除）/ 取消并清掉未发笔迹。
function aiEraseOn(){
  const s=pendSheet()
  if(!s)return toast('还没有待发的 AI 笔迹。')
  aiSheet=s;aiErase=true;aiPaused=true;aiPauseReason='erase';aiClearTimer()   // 暂停自动发送，笔迹原样保留
  aiUpdateBar();applyMode()
}
function aiEraseOff(){                     // 继续写：不立刻重新计时，等下一笔抬起才恢复
  if(!aiErase&&!aiPaused)return
  aiErase=false;aiPaused=false;aiPauseReason='';aiDraftState='';aiClearTimer()
  aiSetState()
}
$('#ai-ask').onclick=()=>{const s=aiSheet;if(!s||!s.ai.size||aiSending)return;aiClearTimer();aiSend(s)}
$('#ai-erase').onclick=()=>{
  if(aiErase){aiEraseOff();return}
  if(aiPaused){aiResumeWriting();return}
  aiEraseOn()
}
$('#ai-undo').onclick=()=>{
  if(aiSending)return                       // 发送在途：忽略撤销，不改动已提交的草稿
  const op=aiOps.pop()
  if(!op)return
  op.undo()                                 // 撤销最近一次落笔或最近一次局部擦除
  aiSheet=pendSheet()||null                 // 擦空后回退可能又有笔迹了，按实际残留重算
  if(!aiHasPending()){                      // 完全撤销、一点草稿都不剩：才重置暂停/橡皮状态
    const wasErase=aiErase
    aiErase=false;aiPaused=false;aiPauseReason='';aiDraftState=''
    aiClearTimer();aiUpdateBar()
    if(wasErase&&mode==='ai')applyMode()    // 离开橡皮时把书写层还给 AI 笔
    return
  }
  if(aiPaused||aiErase){                    // 本来就在暂停（隐藏/失败/切工具/橡皮）：保持暂停与暂停原因，
    aiClearTimer()                          // 只清计时并刷新界面，绝不重新启动自动发送
    aiUpdateBar()
    if(aiBar&&aiSheet)aiBar.refresh(aiSheet)
    return
  }
  aiPaused=false;aiPauseReason='';aiDraftState=''
  if(aiSheet&&!aiErase&&!aiSending)aiSchedule(aiSheet)
  else{aiClearTimer();aiUpdateBar()}
  if(aiBar&&aiSheet)aiBar.refresh(aiSheet)
}
$('#ai-cancel').onclick=()=>{
  const hasPending=!!((aiSheet?aiSheet.ai.size:0)||aiOps.length||aiErase||aiPaused)
  if(!hasPending){
    tool('read')
    return
  }
  const wasAuto=!!(popup.open&&direct)
  direct=null;clearAI()                     // 清掉待发笔迹、操作栈与 AI 橡皮状态
  if(wasAuto)popup.close()
}
// 持久化延后合并：抬笔只登记脏 sheet，合并到一次序列化 + 一次写入，
// 避免每写一笔都把整份 SVG 历史同步 dump 一遍；离开/隐藏页面时立即冲刷。
const dirtySheets=new Set()
let flushTimer=0
function flush(){
  clearTimeout(flushTimer);flushTimer=0
  if(!dirtySheets.size)return
  for(const s of dirtySheets)s.m.svg=s.ink.dump()   // 只存已提交到 .ink 的批注
  dirtySheets.clear();save()
}
function persist(s){
  if(s)dirtySheets.add(s)
  if(!flushTimer)flushTimer=setTimeout(flush,700)
}
window.addEventListener('pagehide',()=>{flush();if(aiHasPending()&&!aiSending)aiPause('pagehide')})
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){flush();if(aiHasPending()&&!aiSending)aiPause('hidden')}
  else if(aiSheet&&aiSheet.ai.size)aiUpdateBar()
})
window.addEventListener('beforeunload',flush)
// 窄屏（<=700px）：解释卡片固定在底部，给正文留出空间，高度受限且可滚动。
const narrowSheet=document.createElement('style')
narrowSheet.textContent='@media (max-width:700px){#popup{position:fixed!important;left:0!important;right:0!important;top:auto!important;bottom:0!important;margin:0!important;width:auto!important;max-height:60vh!important;overflow:auto!important;border-radius:14px 14px 0 0;}}'
document.head.append(narrowSheet)
// 追问一轮的显示：纯 textContent，放在 form 之前，随 details 一起显示/打印。
function apiSlides(deck){
  return (Array.isArray(deck&&deck.slides)?deck.slides:[]).slice(0,300).map(x=>({n:Number(x.n??x.page),text:String(x.text||'').slice(0,2000)}))
}
function pageStatusText(status,page,total){
  const n=Number(page)||0,t=Number(total)||0
  if(status==='page_blank')return n?`第 ${n} 页没有可提取的文字。`:'这一页没有可提取的文字。'
  if(status==='page_out_of_range')return n?`课件没有第 ${n} 页${t?'（共 '+t+' 页）':''}。`:'提问的页码超出课件范围。'
  if(status==='page_beyond_candidates')return n?`第 ${n} 页不在本次可检索的前 300 页内。`:'这一页不在本次可检索范围内。'
  return ''
}
// 特定文本问题先检索命中页；整份课件的概览问题仍走原来的完整材料。
function isOverviewQuestion(q){
  const t=String(q||'').trim()
  if(!t)return false
  if(/第\s*\d+\s*页|[Ss]lide\s*\d+|\bp\s*\d+/i.test(t))return false
  return /(总结|概括|概览|大纲|目录|全文|整份|整个课件|全部内容|这门课|课程重点|复习|梳理|框架|主要讲|讲了什么|讲什么|内容是什么|有哪些内容|overview|summar)/i.test(t)
}
async function findSourcesForDeck(deck,quote,question,signal=null){
  if(!signal){
    const d=deadlineSignal(null)
    try{
      return await findSourcesForDeck(deck,quote,question,d.signal)
    }catch(ex){
      if(d.timedOut())return {title:deck?.text,hits:[],failed:true,status:'timeout'}
      throw ex
    }finally{d.cancel()}
  }
  if(!deck||!deck.material||!Array.isArray(deck.slides)||!deck.slides.length)return null
  const q=((quote||'')+' '+(question||'')).trim().slice(0,2600)
  if(!q)return null
  const slides=apiSlides(deck)
  try{
    const total=Number(deck.slidesTotal||0)||0
    const blank=Array.isArray(deck.blank)?deck.blank.slice(0,1000):[]
    const res=await request('related',{query:q,slides,total,blank},signal)
    if(!res||!Array.isArray(res.hits))return null
    const hits=res.hits.filter(h=>h&&h.excerpt&&slides.some(x=>x.n===Number(h.n)&&x.text.includes(String(h.excerpt)))).slice(0,2).map(h=>({n:Number(h.n),excerpt:String(h.excerpt||'')}))
    return {title:deck.text,hits,status:String(res.status||''),page:Number(res.page)||0,total:Number(res.total||total)||0}
  }catch(ex){
    if(ex&&ex.name==='AbortError')throw ex
    return {title:deck.text,hits:[],failed:true,status:/超时|timeout/i.test(String(ex&&ex.message||''))?'timeout':'related_failed'}
  }
}
async function findSources(s,quote,question){
  return findSourcesForDeck(sourceDeck(s&&s.m),quote,question)
}
async function composeSourceMaterial(deck,hits,signal=null){
  if(!deck||!Array.isArray(hits)||!hits.length)return null
  try{
    const res=await request('material',{
      material:String(deck.material||''),
      hits:hits.slice(0,2).map(h=>({n:Number(h.n),excerpt:String(h.excerpt||'')})),
      slides:apiSlides(deck),
      input_truncated:!!deck.truncated
    },signal)
    if(!res||typeof res.material!=='string')return null
    return res
  }catch(ex){
    if(ex&&ex.name==='AbortError')throw ex
    return {failed:true,status:/超时|timeout/i.test(String(ex&&ex.message||''))?'timeout':'material_failed'}
  }
}
// 主对话：特定问题用命中页 + 原课件组合实际发送材料；概览/无课件沿用旧路径。
// sourceStatus 让回答下面能给出不同的降级说明：命中 / 没匹配 / 检索失败 / 材料组合失败。
const RETRIEVAL_BUDGET_MS=Math.max(50,Number(window.INKCHAT_RETRIEVAL_BUDGET_MS)||9000)
function deadlineSignal(signal,ms=RETRIEVAL_BUDGET_MS){
  const ctrl=new AbortController();let timedOut=false,timer=0
  const onAbort=()=>ctrl.abort()
  if(signal){if(signal.aborted)ctrl.abort();else signal.addEventListener('abort',onAbort,{once:true})}
  timer=setTimeout(()=>{timedOut=true;ctrl.abort()},ms)
  return {signal:ctrl.signal,cancel(){clearTimeout(timer);if(signal)signal.removeEventListener('abort',onAbort)},timedOut:()=>timedOut}
}
async function materialForMainAsk(deck,question,signal=null){
  const base={material:(deck&&deck.material)||'',materialTruncated:!!(deck&&deck.truncated),hits:[],hitExcerpts:[],pages:[],hitPages:[],page:0,total:0,mode:'plain',sourceStatus:'plain'}
  if(!deck||!deck.material||!question||isOverviewQuestion(question))return base
  // One wall-clock deadline covers /api/related and /api/material together.
  const d=deadlineSignal(signal)
  try{
    const src=await findSourcesForDeck(deck,'',question,d.signal)
    if(!src)return {...base,sourceStatus:'noslides'}               // 课件没有分页文字，无法本地检索
    if(src.failed)return {...base,sourceStatus:src.status==='timeout'?'retrieval_timeout':'related_failed'}
    if(!src.hits||!src.hits.length){
      const pageStatus=['page_blank','page_out_of_range','page_beyond_candidates'].includes(src.status)
      return {...base,sourceStatus:pageStatus?src.status:'nomatch',page:src.page||0,total:src.total||0}
    }
    const comp=await composeSourceMaterial(deck,src.hits,d.signal)
    if(!comp||comp.failed)return {...base,sourceStatus:comp&&comp.status==='timeout'?'retrieval_timeout':'material_failed',page:src.page||0,total:src.total||0}
    const ex=Array.isArray(comp.hitExcerpts)?comp.hitExcerpts:[]   // 只用接口真正报告的片段；空数组不拿 src.hits 顶替，免得冒称实际发送
    return {material:comp.material,materialTruncated:!!comp.inputTruncated,hits:src.hits,hitExcerpts:ex,
      pages:comp.pages||[],hitPages:comp.hitPages||[],chars:comp.chars||0,mode:comp.mode||'retrieved',
      page:src.page||0,total:src.total||0,
      sourceStatus:ex&&ex.length?'hits':'nomatch'}
  }catch(ex){
    if(ex&&ex.name==='AbortError'){
      if(d.timedOut()&&!(signal&&signal.aborted))return {...base,sourceStatus:'retrieval_timeout'}
      throw ex
    }
    return {...base,sourceStatus:'related_failed'}
  }finally{d.cancel()}
}
function roundEl(r){
  const box=document.createElement('div'),q=document.createElement('p'),a=document.createElement('p')
  box.style.cssText='margin-top:8px;padding-top:8px;border-top:1px solid #e5e5e7'
  q.style.cssText='margin:0 0 2px;color:#626267;font-size:12.5px;font-weight:500'
  q.textContent='追问：'+r.q; a.textContent=r.a
  a.className='round-a'
  box.append(q,a);return box
}
// 追问上下文：只含该选区当初附近的正文、最初的一问一答与最近几轮追问。
// 绝不夹带旧图、课件材料或主记录；总长上限 6000 字符。
// 固定预算：最初问 500、最初答 900、附近正文 1000、最近 4 轮问答 3400；
// 每段与整体都从尾部截断，保证最新的追问不被挤掉。选区本身已随 selected 单传，这里不再重复。
function askContext(n){
  const clip=(t,cap)=>t.length>cap?t.slice(-cap):t
  const q=clip(n.q||'',500)
  const answer=clip(n.answer||'',900)
  const local=clip(n.context||'',1000)     // 截断时留下最靠近选区的尾部
  const recent=clip((n.follow||[]).slice(-4).map(r=>'问：'+(r.q||'')+'\n答：'+(r.a||'')).join('\n'),3400)
  const core='【最初的提问】'+q+'\n【最初的回答】'+answer+(recent?'\n【此前追问】\n'+recent:'')
  const head=local?'【选区附近原文】\n'+local+'\n':''
  const out=head+core
  return out.length>6000?out.slice(-6000):out
}
function renderRound(box,answer,isAnswer){
  const a=isAnswer?box.querySelector('.round-a'):box
  if(!a)return
  a.innerHTML=mdHTML(answer||'');wireLinks(a)
}
function showSources(parent,n){
  if(!parent||!n||!n.sources)return
  const src=n.sources
  if(Array.isArray(src.hits)&&src.hits.length){
    const isRes=parent.id==='result'
    const d=document.createElement(isRes?'details':'div'),sm=document.createElement(isRes?'summary':'strong')
    d.className='pen-sources'
    const pages=src.hits.map(h=>h.n).join('、')
    sm.textContent='相关原文 · '+(src.title||'课件')+' · 第 '+pages+' 页'
    d.append(sm)
    for(const h of src.hits){
      const p=document.createElement('p')
      p.textContent='第 '+h.n+' 页：'+String(h.excerpt||'')
      d.append(p)
    }
    if(isRes)d.addEventListener('toggle',()=>clampPopup())
    parent.append(d)
  }else{
    const p=document.createElement('p')
    p.className='pen-miss'
    const pageNote=pageStatusText(src.status,src.page,src.total)
    p.textContent=src.failed?'暂时无法查阅课件':(pageNote||'课件摘录中未匹配到相关原文')
    parent.append(p)
  }
}
function addNote(s,n){
  if(n&&!n.id){ensureStableIds();if(!n.id)n.id=makeStableId('n')}
  const d=document.createElement('details'), title=document.createElement('summary'),txt=document.createElement('p')
  if(n?.id)d.dataset.noteId=n.id
  title.textContent='✧  '+(n.quote||'').slice(0,80)+'  ·  '+n.q
  txt.textContent=n.answer
  // 文字追问：form > input + button（样式内联；打印时由 print.js 的 .notes form 规则隐藏）
  const form=document.createElement('form'),input=document.createElement('input'),btn=document.createElement('button'),err=document.createElement('p')
  form.style.cssText='display:flex;gap:6px;margin:8px 0 2px'
  input.type='text';input.autocomplete='off';input.placeholder='就这段文字继续追问…'
  input.maxLength=500                            // 追问不宜过长，与服务端上下文预算匹配
  input.setAttribute('aria-label','就这段文字继续追问')
  input.style.cssText='flex:1;min-width:0;font-size:14px;padding:6px 10px'
  btn.type='submit';btn.textContent='追问';btn.style.cssText='font-size:13px;padding:6px 12px'
  err.style.cssText='color:#9b351d;font-size:13px;margin:6px 0 0;white-space:pre-wrap';err.hidden=true
  form.append(input,btn)
  d.append(title,txt,err,form)
  if(n.sources)showSources(d,n)
  for(const r of n.follow||[]){const el=roundEl(r);renderRound(el,r.a,true);d.insertBefore(el,err)}
  if(n.answer){txt.innerHTML=mdHTML(n.answer);wireLinks(txt)}
  let busy=false
  form.onsubmit=async e=>{
    e.preventDefault()
    if(busy)return                                   // 防重复提交
    const question=input.value.trim()
    if(!question)return
    const typed=input.value                            // 记下提交时的原文
    busy=true;btn.disabled=true;btn.textContent='…';err.hidden=true;err.textContent=''
    try{
      const deck=sourceDeck(s&&s.m)
      const materialGone=!!n.sources&&(!deck||!deck.material||!Array.isArray(deck.slides)||!deck.slides.length)
      const sources=n.sources
      const extra=!!(sources&&sources.hits&&sources.hits.length)
      const material=extra&&!materialGone?'\n检索资料：'+sources.hits.map(h=>'[Slide '+h.n+']\n'+h.excerpt).join('\n'):''
      const answer=online
        ?(await request('ask',Object.assign({selected:n.quote,question,context:askContext(n)},extra&&material?{evidence:material}:{}))).answer
        :(extra
          ?'【离线阅读 · 未调用 AI】展开下方相关原文，对照相关原文复习。'
          :'【离线示例 · 未调用 AI】已记下对「'+(n.quote||'').slice(0,24)+'」的追问：配置 DeepSeek 密钥后可进行真实追问。')
      const round={q:question,a:answer}
      ;(n.follow??=[]).push(round)                   // 存在该批注上，随 save() 落盘
      const rEl=roundEl(round);renderRound(rEl,answer,true)
      if(err.parentNode===d)d.insertBefore(rEl,err);else d.append(rEl)
      const follow=document.getElementById('popup-follow')
      if(follow&&!follow.hidden&&form.parentNode===follow){
        clearCopyFeedback()
        lastAnswer=answer
        const clone=rEl.cloneNode(true)
        clone.className='local-round'
        const q=clone.querySelector('p')
        clone.style.cssText=''
        if(q){q.style.color='';q.style.borderTop=''}
        const res=document.getElementById('result')
        if(res)res.append(clone)
        requestAnimationFrame(()=>{
          if(clone.isConnected&&popup.open)popup.scrollTop=popup.scrollHeight
        })
      }
      if(input.value===typed)input.value=''          // 成功后才清空；期间又改了输入就保留
      d.open=true;save()
    }catch(ex){err.textContent=ex.message;err.hidden=false}   // 失败保留输入，可直接重试
    finally{busy=false;btn.disabled=false;btn.textContent='追问'}
  }
  s.notes.append(d)
  if(Number.isFinite(n.pinY)&&n.pinVersion===(s.m.v||0)){
    const b=document.createElement('button');b.className='pin-jump'
    if(n.id)b.dataset.noteId=n.id
    b.textContent=String(s.m.notes.indexOf(n)+1)
    b.setAttribute('aria-label','跳转笔记：'+n.quote)
    const host=s.text.parentElement
    const h=host.offsetHeight
    const min=21,max=Math.max(21,h-21)
    const clampY=v=>Math.min(max,Math.max(min,v))
    const px=n.pinY*h
    const used=Array.from(host.querySelectorAll('.pin-jump')).filter(x=>x!==b).map(x=>{
      const t=x.style.top||''
      if(t.endsWith('%'))return parseFloat(t||'0')/100*h
      return parseFloat(t||'0')||0
    })
    const free=v=>!used.some(u=>Math.abs(u-v)<42)
    let top=clampY(px)
    if(!free(top)){
      let best=null,bestD=Infinity
      for(let k=1;k<=200;k++){
        for(const c of [px+k,px-k]){
          if(c<min||c>max)continue
          if(free(c)&&Math.abs(c-px)<bestD){best=c;bestD=Math.abs(c-px)}
        }
        if(best!==null)break
      }
      if(best===null){
        const step=Math.max(1,Math.floor((max-min)/200))
        for(let v=min;v<=max;v+=step){
          if(free(v)&&Math.abs(v-px)<bestD){best=v;bestD=Math.abs(v-px)}
        }
      }
      top=best!==null?best:clampY(px)
    }
    b.style.top=(h>0?top/h*100:0)+'%'
    b.title='轻点回看，长按自测'
    b.setAttribute('aria-label','跳转笔记：'+n.quote+'，轻点回看，长按自测')
    let downAt=0,isLong=false
    b.onpointerdown=e=>{downAt=e.timeStamp;isLong=false}
    b.onpointerup=e=>{if(downAt&&e.timeStamp-downAt>=450)isLong=true;downAt=0}
    b.onpointercancel=()=>{downAt=0;isLong=false}
    b.oncontextmenu=e=>e.preventDefault()
    b.onclick=()=>{
      direct=null;selected={s,quote:n.quote,context:n.context}
      $('#compose').hidden=true;$('#quote').textContent=n.quote
      openPopup(b.getBoundingClientRect(),b)
      $('#popup-title').textContent='笔记 · '+(s.m.notes.indexOf(n)+1)
      const res=$('#result');res.innerHTML=mdHTML(n.answer);wireLinks(res);showSources(res,n)
      for(const r of n.follow||[]){
        const el=roundEl(r);el.className='local-round';el.removeAttribute('style');renderRound(el,r.a,true);res.append(el)
      }
      lastAnswer=n.follow?.at(-1)?.a||n.answer
      $('#copy-local').hidden=false
      review.show(n)
      startFollow({d,form,input,btn,err});clampPopup()
      if(isLong){isLong=false;$('#recall').click()}
    }
    host.append(b);review.register(n,b)
  }
  return {d,form,input,btn,err}
}
// 选区与上下文都基于同一份纯文本：文本节点起始偏移用于定位，换行按块级元素补齐。
const blocks=new Set(['P','PRE','DIV','LI','OL','UL','BLOCKQUOTE','H1','H2','H3','H4','TR','SECTION','ARTICLE','BR','TD','TH'])
function flatText(root){
  const map=new Map()
  let text=''
  const walk=node=>{
    for(const child of node.childNodes){
      if(child.nodeType===3){map.set(child,text.length);text+=child.data}
      else if(child.nodeType===1){
        const math=child.classList&&child.classList.contains('katex')
        const ann=math&&child.querySelector('annotation[encoding="application/x-tex"]')
        if(ann){
          const start=text.length
          text+=ann.textContent
          const leaf=child.querySelector('.katex-html')||child
          for(const t of leaf.querySelectorAll('*')){for(const c of t.childNodes)if(c.nodeType===3)map.set(c,start)}
          if(leaf.nodeType===3)map.set(leaf,start)
        }else{
          walk(child)
        }
        if(blocks.has(child.tagName))text+='\n'
      }
    }
  }
  walk(root)
  return {text,map}
}
// 上下文取自本次 hitTest 实际命中的位置，重复短语不会再命中前面那段。
function nearby(text,start,end){
  if(!text)return ''
  const from=Math.max(0,start-1600)
  return text.slice(from,Math.min(text.length,Math.max(end,start)+1200,from+5000)).trim()
}
function hitTest(s,box){
  const base=s.text.getBoundingClientRect(),scale=base.width/s.text.offsetWidth
  if(!base.width||!scale)return null
  const {text,map}=flatText(s.text)
  const walk=document.createTreeWalker(s.text,NodeFilter.SHOW_TEXT)
  const range=document.createRange(),hits=[],x0=box.x,y0=box.y,x1=box.x+box.width,y1=box.y+box.height
  let node
  while((node=walk.nextNode())){
    const off=map.get(node)
    if(!node.length||off===undefined)continue
    range.selectNodeContents(node)
    const nb=range.getBoundingClientRect()
    if(!nb.width)continue
    // 整段先粗筛，避免对文档外的每个字都测量一次。
    if((nb.right-base.left)/scale<x0||(nb.left-base.left)/scale>x1||(nb.bottom-base.top)/scale<y0||(nb.top-base.top)/scale>y1)continue
    for(let i=0;i<node.length;i++){
      range.setStart(node,i);range.setEnd(node,i+1)
      const r=range.getBoundingClientRect()
      const x=(r.x+r.width/2-base.left)/scale, y=(r.y+r.height/2-base.top)/scale
      if(!r.width||x<x0||x>x1||y<y0||y>y1)continue
      hits.push({ch:node.data[i],off:off+i,y})
    }
  }
  let a=0,b=hits.length
  while(a<b&&!hits[a].ch.trim())a++
  while(b>a&&!hits[b-1].ch.trim())b--
  if(a>=b)return null
  let quote='',lastY=-100,end=hits[a].off+1
  for(let i=a;i<b;i++){
    const h=hits[i]
    if(quote&&Math.abs(h.y-lastY)>10)quote+='\n'
    quote+=h.ch;lastY=h.y;end=h.off+1
    if(quote.length>=2000)break
  }
  return {quote,text,start:hits[a].off,end}
}
// 整理圈选结果：去掉开头误圈标点（仅后接汉字且非代码），补回紧邻的？/！，截断到 2000。
function tidyPick(pick){
  if(!pick)return pick
  const re=/^[，、,][ \t\u3000]*(?=[\u4e00-\u9fff])/
  if(re.test(pick.quote)){const r=pick.quote.replace(re,'');if(r&&!r.startsWith('```')){pick.quote=r}}
  const tail=pick.quote.slice(-1),nxt=pick.text[pick.end]
  if(nxt&&/[\u4e00-\u9fff]/.test(tail)&&(nxt==='？'||nxt==='！')){pick.quote+=nxt;pick.end++}
  if(pick.quote.length>2000)pick.quote=pick.quote.slice(0,2000)
  return pick
}
// 浮窗定位：优先贴在笔迹/选区旁边，放不下就退回默认居中。
function pinFromRect(s,rect){
  const tr=s.text.getBoundingClientRect()
  let y=((rect.top+rect.bottom)/2-tr.top)/tr.height
  y=Math.min(1,Math.max(0,y))
  selected.pinY=y
}
let popupReturnFocus=null,popupAutoY=null,popupCloseY=null,popupSeq=0,popupRestoreRaf=0
function cancelPopupRestore(){
  if(popupRestoreRaf){cancelAnimationFrame(popupRestoreRaf);popupRestoreRaf=0}
}
function openPopup(rect,opener=null){
  popupSeq++;popupCloseY=null;cancelPopupRestore()
  popup.style.cssText=''
  restoreFollow();resetPopupTransient()
  if(!popup.open){
    const ae=document.activeElement
    popupReturnFocus=opener||(ae&&ae!==document.body&&!popup.contains(ae)?ae:null)
    popup.showModal()
  }
  popup.scrollTop=0
  if(rect&&selected)pinFromRect(selected.s,rect)
  // 弹窗固定在底部阅读区上方；若它会盖住当前笔迹/选区，先把锚点滚到视口上部。
  popupAutoY=null
  if(!rect)return
  const box=popup.getBoundingClientRect()
  if(rect.bottom>box.top-10){
    popupAutoY=window.scrollY
    window.scrollBy(0,rect.top-110)
  }
}
// 回答正文只允许这些标签：流式逐段重绘与整条渲染共用同一份白名单。
const MD_TAGS=['h1','h2','h3','h4','p','pre','code','strong','em','ol','ul','li','br','b','i','blockquote','a','table','thead','tbody','tr','th','td','hr']
// 公式：复用 Marked 的 inline tokenizer/extensions，只在真实正文里识别四种数学写法。
// 标记先生成纯文本随机 ID 放进正文（不是 HTML 标签），因此能顺利通过 DOMPurify 白名单；
// 消毒后再只遍历文本节点（排除 pre/code）把标记换回 KaTeX HTML，绝不碰链接属性。
const MATH=[];
const mathEsc=s=>String(s).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));
const MATH_END='$';
const mathId=()=>'IKMATH'+Date.now().toString(36)+Math.random().toString(36).slice(2,10)+MATH_END;
const mathTok=(tex,display)=>{const id=mathId();MATH.push({id,tex,display});return id}
const inlineMath={
  name:'math',
  level:'inline',
  start(src){
    const m=/\$\$|\\\[|\\\(|\$(?!\s)/.exec(src)
    return m?m.index:undefined
  },
  tokenizer(src){
    let m
    if((m=/^\$\$([\s\S]+?)\$\$/.exec(src))||(m=/^\\\[([\s\S]+?)\\\]/.exec(src))){
      return {type:'math',raw:m[0],text:mathTok(m[1],true),display:true}
    }
    if((m=/^\\\((.+?)\\\)/.exec(src))){
      return {type:'math',raw:m[0],text:mathTok(m[1],false),display:false}
    }
    if((m=/^\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<![\\\s])\$/.exec(src))){
      return {type:'math',raw:m[0],text:mathTok(m[1],false),display:false}
    }
  },
  renderer(token){return token.text}
}
marked.use({
  extensions:[{
    name:'mathBlock',
    level:'block',
    start(src){
      const m=/^\$\$|^\\\[/.exec(src)
      return m?m.index:undefined
    },
    tokenizer(src){
      let m
      if((m=/^\$\$([\s\S]+?)\$\$[ \t]*(\n+|$)/.exec(src))||(m=/^\\\[([\s\S]+?)\\\][ \t]*(\n+|$)/.exec(src))){
        return {type:'mathBlock',raw:m[0],text:mathTok(m[1],true)}
      }
    },
    renderer(token){return '<p>'+token.text+'</p>'}
  },inlineMath]
})
function katexHTML(tex,display){
  if(typeof katex==='undefined')return '<code>'+mathEsc(tex)+'</code>';
  try{return katex.renderToString(tex,{displayMode:!!display,throwOnError:false,strict:'ignore',trust:false})}
  catch(e){return '<code>'+mathEsc(tex)+'</code>'}
}
function swapMath(root){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{
    acceptNode(n){
      const p=n.parentElement
      return p&&p.closest('pre,code')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
    }
  })
  const hits=[]
  let n
  while((n=walker.nextNode())){if(n.data.includes('IKMATH'))hits.push(n)}
  for(const node of hits){
    const re=/IKMATH[0-9a-z]+\$/g
    let last=0,m,out=[],changed=false
    while((m=re.exec(node.data))){
      const x=MATH.find(e=>e.id===m[0])
      if(!x)continue
      changed=true
      if(m.index>last)out.push(document.createTextNode(node.data.slice(last,m.index)))
      const span=document.createElement('span')
      span.innerHTML=katexHTML(x.tex,x.display)||''
      out.push(span)
      last=m.index+m[0].length
    }
    if(!changed)continue
    if(last<node.data.length)out.push(document.createTextNode(node.data.slice(last)))
    const frag=document.createDocumentFragment()
    for(const o of out)frag.append(o)
    node.replaceWith(frag)
  }
}
// 代码语言短名：仅闭合白名单，供复制按钮读取；不改净化配置、不改 code 内容。
const CODE_LANGS=new Map([
  ['python','Python'],['py','Python'],['python3','Python'],['python2','Python'],
  ['javascript','JavaScript'],['js','JavaScript'],['jsx','JavaScript'],['mjs','JavaScript'],['cjs','JavaScript'],['node','JavaScript'],
  ['typescript','TypeScript'],['ts','TypeScript'],['tsx','TypeScript'],
  ['cpp','C++'],['c++','C++'],['cc','C++'],['cxx','C++'],['hpp','C++'],
  ['java','Java'],['kotlin','Kotlin'],['kt','Kotlin'],['swift','Swift'],['go','Go'],['golang','Go'],['rust','Rust'],['rs','Rust'],
  ['c','C'],['csharp','C#'],['cs','C#'],['c#','C#'],['objc','Objective-C'],['objective-c','Objective-C'],
  ['json','JSON'],['jsonc','JSON'],['yaml','YAML'],['yml','YAML'],['toml','TOML'],
  ['sql','SQL'],['mysql','SQL'],['postgresql','SQL'],['sqlite','SQL'],
  ['html','HTML'],['htm','HTML'],['xml','XML'],['svg','SVG'],['css','CSS'],['scss','SCSS'],['sass','Sass'],['less','Less'],
  ['sh','Shell'],['bash','Shell'],['zsh','Shell'],['shell','Shell'],['console','Shell'],['powershell','PowerShell'],['ps1','PowerShell'],
  ['markdown','Markdown'],['md','Markdown'],['ruby','Ruby'],['rb','Ruby'],['php','PHP'],['perl','Perl'],['lua','Lua'],['r','R'],
  ['dart','Dart'],['scala','Scala'],['dockerfile','Dockerfile'],['docker','Dockerfile'],['makefile','Makefile'],['make','Makefile'],
  ['diff','Diff'],['ini','INI'],['text','Text'],['txt','Text'],['plaintext','Text']
])
const codeLangRaw=token=>{
  const s=String(token&&token.lang||'').trim().toLowerCase()
  return s.split(/\s+/)[0]||''
}
// 只把已验证的短标签写进 pre 的 title 属性（净化白名单已允许 title，且是写死映射结果）。
// marked 默认渲染器输出与 v18 完全一致；非白名单语言原样走默认分支。
const codeRenderer=new marked.Renderer()
const defaultCode=codeRenderer.code.bind(codeRenderer)
marked.use({renderer:{code(token){
  const html=defaultCode(token)
  const raw=codeLangRaw(token)
  const label=CODE_LANGS.get(raw)
  if(!label)return html
  return html.replace(/^<pre(\s|>)/,'<pre title="'+label+'"$1')
}}})
function mdHTML(t){
  MATH.length=0
  const dom=purify.sanitize(marked.parse(String(t||'')||' '),{ALLOWED_TAGS:MD_TAGS,ALLOWED_ATTR:['href','title'],RETURN_DOM_FRAGMENT:true})
  swapMath(dom)
  const box=document.createElement('div');box.append(dom)
  return box.innerHTML
}
// 链接在新标签打开：iPad 上不把正在进行的对话顶掉；rel 丢掉 window.opener。
function wireLinks(root){for(const a of root.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer'}}
function render(m){
  if(m.user){
    const el=document.createElement('div');el.className='user'
    if(m.img){const im=document.createElement('img');im.className='att';im.src=m.img;im.alt='附图';el.append(im)}
    el.append(document.createTextNode(m.text));feed.append(el);return
  }
  ensureVersionData(m)
  const card=document.createElement('article')
  // 新的回答排版只给没有手写批注的回答用；有墨迹的旧回答保持原字号行高，批注坐标才不会错位。
  // 已有布局版本的沿用；旧数据未带版本且已带 svg 的回答保持旧排版，保证批注坐标不变。
  if(m.layout===4){
    // v4：仅用于本轮升级后新产生的回答；旧回答仍走 v3，批注坐标不变。
    m.v2=true;card.classList.add('v2','v3','v4')
  }else if(m.layout===3){
    // 精细排版一旦确定就永久保持 v2 v3 两个类，哪怕之后写了笔迹。
    m.v2=true;card.classList.add('v2','v3')
  }else if(!m.svg){
    m.layout=3;m.v2=true;card.classList.add('v2','v3')
  }else{
    // 有笔迹但没有 layout=3 的旧回答：保持原有 v2 判断行为，不加 v3。
    if(typeof m.v2!=='boolean')m.v2=false
    if(m.v2)card.classList.add('v2')
  }
  card.innerHTML='<div class="wrap"><div class="sheet"><div class="text"></div><svg class="ink"></svg><svg class="lasso"></svg><svg class="live"></svg><svg class="part"></svg></div></div><div class="notes"></div>'
  feed.append(card)
  const text=card.querySelector('.text'), sheet=card.querySelector('.sheet'),wrap=card.querySelector('.wrap')
  text.innerHTML=mdHTML(m.text);wireLinks(text)
  const resize=()=>{const k=wrap.clientWidth/sheet.offsetWidth;sheet.style.transform='scale('+k+')';wrap.style.height=sheet.offsetHeight*k+'px'}
  resize();const observer=new ResizeObserver(()=>requestAnimationFrame(resize));observer.observe(wrap);observer.observe(sheet)
  const ink=createDrauu({el:card.querySelector('.ink'),brush:{mode:'stylus',color:'#235ad2',size:3}})
  ink._models.eraseLine.lineLineIntersect=segmentsCross   // 用参数交点判定替代严格坐标比较
  const loop=createDrauu({el:card.querySelector('.lasso'),brush:{mode:'draw',color:'#784ac8',size:2.5,dasharray:'6 4'}})
  const live=card.querySelector('.live')
  const partEl=card.querySelector('.part')
  const s={ink,loop,live,partEl,m,text,ai:new Set(),notes:card.querySelector('.notes'),card,resize,version:Number(m.v)||0};sheets.push(s)
  // 局部橡皮：独立覆盖层共用 pen.js 的同一支笔（低延迟、拒绝掌压、坐标换算一致）。
  // 移动中只挪跟笔圆环做即时预览，抬笔才调用现成库 cutInk 一次性提交。
  let rubTrail=[]
  bindPen(partEl,{
    start(){
      rubTrail=[]
      if(mode!=='partial'&&!(mode==='ai'&&aiErase))return false
      const target=mode==='ai'?s.live:s.ink.el
      previewStart(target,partEl,RUB_R)
      return true
    },
    point(pt){rubTrail.push(pt);previewPoint(pt);rubRing(s,pt)},
    finish(path){
      const trail=rubTrail;rubTrail=[]
      clearPreview()
      path.remove()                       // 清掉本次隐藏辅助路径，避免每次擦除堆积隐藏 path
      rubRing(s,null)
      if(mode==='ai'&&aiErase)rubAI(s,trail)
      else if(mode==='partial')rubInk(s,trail)
    },
    cancel(){clearPreview();rubTrail=[];rubRing(s,null)}
  })
  // 鼠标悬停（未落笔）时才需要圆环：拖动中由 point 钩子更新，这里不重复读布局。
  partEl.addEventListener('pointermove',e=>{
    if(rubTrail.length)return
    if(mode!=='partial'&&!(mode==='ai'&&aiErase))return
    const r=partEl.getBoundingClientRect()
    if(!r.width)return
    const k=(partEl.clientWidth||r.width)/r.width
    rubRing(s,[(e.clientX-r.left)*k,(e.clientY-r.top)*k])
  },{passive:true})
  partEl.addEventListener('pointerleave',()=>{if(!rubTrail.length)rubRing(s,null)})
  // 最上层的 live 独立接管笔：批注抬笔即并入 .ink 的 Drauu 历史（撤销/重做照旧），
  // AI 笔抬笔交给 aiFinish。普通批注不发任何请求。
  let stroke=''
  bindPen(live,{
    style:()=>stroke==='pen'||stroke==='ai'?brushStyle('pen'):null,
    start(){
      stroke=mode
      const ok=stroke==='ai'?aiStart(s)!==false:stroke==='pen'
      return ok
    },
    finish(path){
      if(stroke==='ai'){stroke='';aiFinish(s,path);return}
      stroke=''
      path.remove()
      s.ink._appendNode(path)
      s.ink.commit({undo:()=>s.ink._removeNode(path),redo:()=>s.ink._restoreNode(path)})
    },
    cancel(){
      const was=stroke;stroke=''
      if(was==='ai')aiCancel(s)
    }
  })
  const track=trackLasso(loop)
  if(m.svg){
    const safe=purify.sanitize('<svg>'+m.svg+'</svg>',{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:['svg','path','g'],ALLOWED_ATTR:['stroke','stroke-width','stroke-linecap','stroke-linejoin','fill','d','data-drauu_index','opacity']})
    ink.load(safe.querySelector("svg")?.innerHTML || "")
    // Re-index restored paths via the board's own operation tracker.
    if(typeof ink._appendNode==='function')for(const el of [...ink.el.children])ink._appendNode(el)
  }
  ink.on('committed',()=>{undo.push(s);redo.length=0;persist(s)})
  loop.on('committed',node=>{
    if(!node)return
    // 优先用本次原始指针范围，指针缺失时退回平滑路径外接框。
    const pick=hitTest(s,track.take()||node.getBBox())
    if(!pick){setTimeout(()=>loop.clear(),0);toast('没有圈中文字，请把圈画大一些。');return}
    tidyPick(pick)
    selected={s,quote:pick.quote,context:nearby(pick.text,pick.start,pick.end)}
    $('#quote').textContent=pick.quote;$('#question').value='';$('#result').textContent='';$('#error').textContent=''
    $('#compose').hidden=false;pad.clear();direct=null
    openPopup(node.getBoundingClientRect())
    syncAsk()
  })
  for(const n of m.notes||[])addNote(s,n)
  if(m.text){renderSourceLine(s);addActions(s)}   // 刷新/切换对话后仍能看课件来源、核对页码、复制与删除
  return s
}
log.forEach(render);tool('read')
aiBar=createAIBar({getSheet:()=>aiSheet,getBox:aiBox,nearestPick,flatText,nearby,submit:aiSend})
function append(m){
  if(m&&!m.user&&!m.deck&&m.layout===undefined)m.layout=4
  for(const x of document.querySelectorAll('.msg-fail'))x.remove()   // 新消息进来，旧的失败卡片让位
  if(aiHasPending()&&!aiSending)aiPause('append')   // 追加新消息不丢弃旧回答上的手写草稿
  log.push(m);render(m);tool('read');renderSuggests();flush();save();window.scrollTo(0,document.body.scrollHeight)
}
// 弹层内追问：把当前笔记的 err+form 移入 #popup-follow，关闭时归还。
let followCtx=null
function restoreFollow(){
  if(!followCtx)return
  const {note,form,input,err,oldPlaceholder,oldId}=followCtx
  followCtx=null
  const d=note.d
  if(d){
    if(form.parentNode!==d)d.append(err,form)
  }
  input.placeholder=oldPlaceholder
  if(oldId)input.id=oldId;else input.removeAttribute('id')
  input.setAttribute('aria-label','就这段文字继续追问')
  const follow=document.getElementById('popup-follow')
  if(follow)follow.hidden=true
  const btn=form.querySelector('button[type=submit]')
  if(btn)btn.removeAttribute('aria-label')
}
function startFollow(note){
  restoreFollow()
  const follow=document.getElementById('popup-follow')
  if(!follow||!note)return
  const form=note.form,input=note.input,err=note.err,btn=note.btn
  const oldPlaceholder=input.placeholder,oldId=input.id
  followCtx={note,form,input,err,oldPlaceholder,oldId}
  follow.append(err,form)
  err.hidden=!err.textContent
  err.setAttribute('role','alert')
  input.id='continue-note';input.placeholder='继续追问…'
  btn.setAttribute('aria-label','发送追问')
  follow.hidden=false
  const recall=document.getElementById('recall')
  if(recall)recall.hidden=false
}
popup.addEventListener('beforetoggle',e=>{
  if(e.newState==='closed'){popupSeq++;popupCloseY=window.scrollY;cancelPopupRestore()}
})
popup.onclose=()=>{
  direct=null
  const back=popupReturnFocus;popupReturnFocus=null
  if(aiHasPending()&&!aiSending)aiPause('popup')   // 关闭浮窗只暂停，不丢 AI 手写草稿
  selected?.s.loop.clear();pad.clear();tool('read');restoreFollow();resetPopupTransient();syncAsk()
  cancelPopupRestore()
  const seq=++popupSeq
  const closeY=popupCloseY!=null?popupCloseY:window.scrollY
  popupCloseY=null
  const stale=popup.open||window.scrollY!==closeY
  const scheduleRestore=y=>{
    if(stale)return
    popupRestoreRaf=requestAnimationFrame(()=>{
      popupRestoreRaf=0
      if(seq!==popupSeq||popup.open||window.scrollY!==closeY)return
      window.scrollTo(0,y)
    })
  }
  // 从待复习列表进入时列表曾把页面滚到笔记位置；关闭后回到打开列表前的阅读位置。
  if(reviewFromList&&reviewReturnY!=null){
    const y=reviewReturnY;reviewFromList=false;reviewReturnY=null;popupAutoY=null
    scheduleRestore(y)
  }else if(popupAutoY!=null){
    const y=popupAutoY;popupAutoY=null
    scheduleRestore(y)
  }
  if(back)requestAnimationFrame(()=>{if(back.isConnected)back.focus({preventScroll:true})})
}
$('#close').onclick=()=>popup.close()
$('#clear').onclick=()=>(pad.clear(),syncAsk())
// 显示与提交保持一致：有手写、direct 或打字时为发送，否则为直接解释；同时控制清空按钮显隐。
function syncAsk(){
  const hasInk=!pad.isEmpty(),typed=$('#question').value.trim()!=='',isDirect=direct!==null
  const ask=$('#ask')
  ask.textContent=(hasInk||isDirect||typed)?'发送':'直接解释'
  $('#clear').hidden=!hasInk
}
new MutationObserver(syncAsk).observe(padEl,{childList:true})
$('#question').addEventListener('input',syncAsk)
$('#question').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!$('#ask').disabled){e.preventDefault();$('#ask').click()}}
// 弹窗瞬态 UI 重置：标题、复制、追问区、忙碌态、滚动。
let lastAnswer='',copyTimer=0
function clearCopyFeedback(){
  clearTimeout(copyTimer);copyTimer=0
  const copy=document.getElementById('copy-local')
  if(!copy)return
  copy.classList.remove('copied')
  copy.setAttribute('aria-label','复制回答');copy.title='复制回答'
}
function resetPopupTransient(){
  resetPractice()
  review.reset()
  clearCopyFeedback()
  syncAsk()
  const title=document.getElementById('popup-title')
  if(title)title.textContent='局部提问'
  const copy=document.getElementById('copy-local')
  if(copy){copy.hidden=true;copy.classList.remove('copied');copy.setAttribute('aria-label','复制回答')}
  const follow=document.getElementById('popup-follow')
  if(follow)follow.hidden=true
  lastAnswer=''
  popup.classList.remove('is-busy','recalling');popup.setAttribute('aria-busy','false')
  const res=document.getElementById('result')
  if(res){res.textContent='';res.scrollTop=0}
  const err=document.getElementById('error')
  if(err)err.textContent=''
}
// 视口变化时把弹窗拉回可见范围（仅 popup.open 时）；不抢焦点、不影响 iPad 键盘。
function clampPopup(){
  if(!popup.open||innerWidth<=700)return
  const left=parseFloat(popup.style.left),top=parseFloat(popup.style.top)
  if(Number.isNaN(left))return
  popup.style.maxHeight=Math.max(100,innerHeight-24)+'px'
  const w=popup.offsetWidth,h=popup.offsetHeight
  popup.style.left=Math.max(8,Math.min(innerWidth-w-8,left))+'px'
  const t=Math.max(8,Math.min((innerHeight||0)-h-12,Number.isNaN(top)?8:top))
  popup.style.top=t+'px'
  popup.style.maxHeight=((innerHeight||0)-t-12)+'px'
}
addEventListener('orientationchange',clampPopup)
addEventListener('resize',clampPopup)
const copyLocal=document.getElementById('copy-local')
if(copyLocal)copyLocal.onclick=async()=>{
  if(!lastAnswer)return
  clearCopyFeedback()
  const current=followCtx,text=lastAnswer
  const ok=await copyAnswer(text)
  if(copyLocal.isConnected&&popup.open&&current===followCtx&&text===lastAnswer){
    if(ok){
      copyLocal.classList.add('copied')
      copyLocal.setAttribute('aria-label','已复制')
    }else{
      copyLocal.setAttribute('title','复制失败，请长按回答文字手动选择复制')
      copyLocal.setAttribute('aria-label','复制失败，请长按选择')
    }
    copyTimer=setTimeout(clearCopyFeedback,1500)
  }
}
$('#ask').onclick=async()=>{
  const {s,quote}=selected,question=$('#question').value.trim()
  const auto=direct===s   // AI 自动提问：只取当次暂存在 s.ai 的剩余笔迹
  if(auto&&aiSending)return
  const draftToken=auto?aiDraftToken:0
  if(auto){aiSending=true;aiPaused=false;aiPauseReason='';aiDraftState='sending';aiClearTimer();aiUpdateBar()}
  const ink=auto?questionPNG([...s.ai]):(!pad.isEmpty()?pad.toDataURL():'')
  const title=document.getElementById('popup-title')
  $('#ask').disabled=true;$('#close').disabled=true;$('#clear').disabled=true;$('#question').disabled=true;popup.oncancel=e=>e.preventDefault()
  popup.classList.add('is-busy');popup.setAttribute('aria-busy','true')
  if(title)title.textContent='正在解答'
  $('#error').textContent='';$('#result').textContent=auto?'正在解释…':'正在处理…'
  try{
    const sources=await findSources(s,quote,question)
    const extra=sources&&sources.hits&&sources.hits.length
    const material=extra?'\n检索资料：'+sources.hits.map(h=>'[Slide '+h.n+']\n'+h.excerpt).join('\n'):''
    const response=online?await request('ask',Object.assign({selected:quote,context:selected.context||'',question:question||(!ink?'解释这段':''),ink},extra&&material?{evidence:material}:{})):null
    const answer=response?response.answer:
      (extra
        ?'【离线阅读 · 未调用 AI】展开下方相关原文，对照课件复习。'
        :'【离线示例 · 未调用 AI】'+(/range|循环|print|6/.test(quote)?'range(1, 6) 不包含终点 6。要输出 6，把终点改为 7。':'已选中上方原文。配置 DeepSeek 密钥后可进行真实问答。'))
    if(auto&&draftToken!==aiDraftToken)return   // 发送期间草稿已被丢弃/替换：旧响应不落到新状态
    // 把选区当初附近的正文一并存在批注上，供后续文字追问复用（不带旧图/材料/主记录）。
    const n={quote,q:question||(ink?'手写问题':'解释'),answer,context:selected.context||''}
    n.sources=sources;n.pinY=selected.pinY;n.pinVersion=s.m.v||0
    if(ink&&response&&typeof response.transcript==='string'&&response.transcript.trim())n.transcript=response.transcript.slice(0,160)
    ;(s.m.notes??=[]).push(n);const note=addNote(s,n);save()
    $('#result').innerHTML=mdHTML(answer);wireLinks($('#result'));$('#compose').hidden=true
    showSources($('#result'),n)
    lastAnswer=answer
    if(title)title.textContent='解答'
    const copy=document.getElementById('copy-local')
    if(copy)copy.hidden=false
    review.show(n)
    startFollow(note)
    clampPopup()
    if(auto&&draftToken===aiDraftToken){direct=null;clearAI()}   // 已提交：清掉当次临时笔迹，不再带入下一次
    syncAsk()
  }catch(e){
    if(title)title.textContent='局部提问'
    $('#error').textContent=e.message;$('#result').textContent=''
    const copy=document.getElementById('copy-local')
    if(copy)copy.hidden=true
    // AI 自动提问失败：保留当次笔迹，停在可重试状态，展开 #compose。
    if(auto){
      if(draftToken===aiDraftToken){
        aiSending=false;aiPaused=true;aiPauseReason='failure';aiDraftState='failure'
        aiUpdateBar();if(aiBar&&aiSheet)aiBar.setDraftState('failure')
      }
      $('#compose').hidden=false
    }
    syncAsk()
  }
  finally{
    if(auto&&draftToken===aiDraftToken){aiSending=false;aiUpdateBar()}
    $('#ask').disabled=false;$('#close').disabled=false;$('#clear').disabled=false;$('#question').disabled=false;popup.oncancel=null
    popup.classList.remove('is-busy');popup.setAttribute('aria-busy','false')
    syncAsk()
  }
}
$('#reset').onclick=()=>{
  if(window.inkchat.busy)return toast('等当前回答结束或先点停止再清空。')
  if(confirm('清除这个浏览器的全部对话记录，恢复初始示例？')){   // 只清聊天的记录
    dirtySheets.clear();clearTimeout(flushTimer);flushTimer=0   // 避免 reload 时把旧状态写回
    for(const k of ['inkchat.v2','inkchat.v1.backup','inkchat.demo.v1','inkchat.v2.corrupt'])localStorage.removeItem(k)
    location.reload()
  }
}
// 课件分界：log 仍是 v1 数组，分界条目形如 {user:true,deck:true,text,material}。
// 旧分界只保留标题作为历史，不再携带材料；刷新后恢复最后一个分界的标题与材料。
const deckIndex=()=>{for(let i=log.length-1;i>=0;i--)if(log[i].deck)return i;return -1}
const afterDeck=()=>log.slice(deckIndex()+1)
let material='', uploading=false
const deckTitle=$('h1')
// 当前会话的课件：取最后一个课件分界的标题与材料；切会话、导入备份后都要重新取。
function syncTitle(){
  const i=deckIndex()
  deckTitle.textContent=i>=0?(log[i].text||'课件'):(store.current().title||'新对话')
}
function hydrateDeck(){
  material=''
  const i=deckIndex()
  if(i>=0)material=log[i].material||''
  syncTitle()
}
hydrateDeck()
// ── 多课件库：库里 = 还带着材料的课件分界（同一课件按 deckId 去重，靠后的那条算数）；当前课件 = 最后一个分界 ──
const deckKey=m=>m&&(m.deckId||('t:'+m.text))
function deckLib(){
  const by=new Map()
  for(const m of log)if(m.deck&&m.material)by.set(deckKey(m),m)
  return [...by.values()].reverse()                 // 最近上传/切换的在前
}
function switchDeck(key){
  const d=deckLib().find(x=>deckKey(x)===key);if(!d)return
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再切换课件。')
  append({user:true,deck:true,deckId:d.deckId,text:d.text,material:d.material,
    slides:d.slides,slidesTotal:d.slidesTotal,blank:Array.isArray(d.blank)?d.blank:[],truncated:!!d.truncated})
  hydrateDeck()
  toast('已切换到「'+d.text+'」，后面的提问按这份课件回答。')
}
function removeDeck(key){
  const d=deckLib().find(x=>deckKey(x)===key);if(!d)return
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再移除课件。')
  if(!confirm('从课件库移除「'+d.text+'」？已有的回答、批注和页码核对都不受影响。'))return
  for(const m of log)if(m.deck&&deckKey(m)===key)delete m.material   // 标题留在历史里，材料不再参与
  save();hydrateDeck();renderDeckLib()
  toast('已移除课件「'+d.text+'」'+(material?'':'，当前没有课件。'))
}
function renderDeckLib(){
  const box=$('#deck-list');if(!box)return
  box.textContent=''
  const lib=deckLib(),cur=log[deckIndex()],curKey=cur&&cur.material?deckKey(cur):''
  if(!lib.length){
    const p=document.createElement('p');p.className='deck-empty';p.textContent='还没有课件。点输入框左边的 ＋ 上传 .pptx。'
    box.append(p);return
  }
  for(const d of lib){
    const key=deckKey(d)
    const row=document.createElement('div');row.className='deck-row'+(key===curKey?' on':'')
    const info=document.createElement('div');info.className='deck-info'
    const name=document.createElement('strong');name.textContent=d.text
    const meta=document.createElement('span');meta.className='deck-meta'
    const pages=d.slidesTotal||(d.slides||[]).length||0
    meta.textContent=pages+' 页 · '+String(d.material||'').length+' 字'+(d.truncated?' · 已截断（只读前 16000 字）':'')
    info.append(name,meta);row.append(info)
    const act=document.createElement('div');act.className='deck-act'
    const mk=(label,cls,fn)=>{const b=document.createElement('button');b.type='button';b.className='act'+(cls?' '+cls:'');b.textContent=label;b.onclick=fn;return b}
    if(key===curKey){const on=document.createElement('span');on.className='deck-cur';on.textContent='当前';act.append(on)}
    else act.append(mk('切换','',()=>{$('#decks')?.close();switchDeck(key);renderDeckLib()}))
    act.append(mk('移除','danger',()=>{removeDeck(key)}))
    row.append(act);box.append(row)
  }
}
$('#deck-lib')?.addEventListener('click',()=>{
  const menu=$('#more-menu');if(menu)menu.hidden=true
  $('#more')?.setAttribute('aria-expanded','false')
  renderDeckLib();$('#decks')?.showModal()
})
$('#decks-close')?.addEventListener('click',()=>$('#decks')?.close())
// ── 多会话切换：冲一遍当前日志，清掉 DOM 与画笔状态，再铺新会话 ──
function remount(){
  if(store.current().id!==sessionId)setPendingImg('')
  flush();clearAI()
  sheets.length=0;undo.length=0;redo.length=0
  feed.textContent=''
  selected=undefined
  sessionId=store.current().id
  log=store.current().messages
  hydrateDeck()
  for(const m of log)render(m)
  renderSuggests()
  restoreDraft()
  tool('read')
  window.scrollTo(0,0)
  window.dispatchEvent(new CustomEvent('inkchat:session'))
}
// ── 导出本会话 Markdown：问题、回答、页码核对、手写批注 PNG（内联 data URL）、局部提问 ──
function deckBefore(i){for(let k=i-1;k>=0;k--)if(log[k].deck)return log[k];return null}
function sourceDeck(m){
  const i=log.indexOf(m)
  if(m&&m.sourceDeckId===null)return null
  if(m&&m.sourceDeckId!=null){
    for(let k=i-1;k>=0;k--){
      const d=log[k]
      if(d.deck&&d.deckId===m.sourceDeckId)return d
    }
    return null
  }
  return deckBefore(i)
}
function slideText(deck,page){
  const arr=deck&&Array.isArray(deck.slides)?deck.slides:[]
  const hit=arr.find(x=>Number(x.n??x.page)===Number(page))
  return hit?String(hit.text||'').replace(/\s+/g,' ').trim():''
}
function exportMarkdown(){
  const cur=store.current(),now=new Date(),p=n=>String(n).padStart(2,'0')
  const out=[],bySheet=new Map()
  for(const s of sheets)if(s.m&&!bySheet.has(s.m))bySheet.set(s.m,s)
  const pushAns=m=>{
    const deck=sourceDeck(m)
    out.push('**答：**','',String(m.text||'').trim(),'')
    const pages=deck?citedPages(m.text||''):[]
    if(pages.length){
      const total=deck.slidesTotal||(deck.slides||[]).length||0
      out.push('**页码核对：**','')
      for(const n of pages){
        const where='（'+String(deck.text||'').replace(/\s+/g,' ').trim()+'）'
        if(!total||n>total){out.push('- 第 '+n+' 页：超出课件页数'+where);continue}
        const t=slideText(deck,n)
        if(!t){out.push('- 第 '+n+' 页：'+(deck.truncated?'课件被截断，这一页没进上下文':'没有这一页的原文')+where);continue}
        out.push('- 第 '+n+' 页：'+t.slice(0,120)+where)
      }
      out.push('')
    }
    const s=bySheet.get(m),png=s&&s.ink&&s.ink.el.childElementCount?questionPNG([...s.ink.el.children]):''
    if(png)out.push('**手写批注：**','','![批注.png]('+png+')','')
    for(const n of m.notes||[]){
      out.push('**局部提问：**','','> '+String(n.quote||'').replace(/\n/g,'\n> '),'','**问：** '+String(n.q||''),'','**答：**','',String(n.answer||'').trim(),'')
      if(n.sources&&Array.isArray(n.sources.hits)&&n.sources.hits.length){
        out.push('**相关原文：**','')
        for(const h of n.sources.hits)out.push('- '+(n.sources.title||'课件')+' 第 '+h.n+' 页：'+String(h.excerpt||''))
        out.push('')
      }
    }
  }
  const title=String((cur&&cur.title)||'会话').replace(/[\\/:*?"<>|\s]+/g,'-').slice(0,40)||'会话'
  out.push('# '+title,'','_导出于 '+now.getFullYear()+'-'+p(now.getMonth()+1)+'-'+p(now.getDate())+' '+p(now.getHours())+':'+p(now.getMinutes())+'_','')
  let round=0
  for(const m of log){
    if(m.deck){
      out.push('---','','## 课件：'+String(m.text||'课件'),'')
      if(m.slidesTotal)out.push('_共 '+m.slidesTotal+' 页文字'+(m.truncated?'，已截断读取前 16000 字':'')+'_','')
      continue
    }
    if(m.user){round++;out.push('---','','## 第 '+round+' 轮','','**问：**','',String(m.text||'').trim(),'');if(m.img)out.push('![附图]('+m.img+')','');continue}
    pushAns(m)
  }
  if(!log.length)out.push('_本会话还没有内容。_','')
  const blob=new Blob([out.join('\n').trim()+'\n'],{type:'text/markdown;charset=utf-8'})
  const a=document.createElement('a');a.href=URL.createObjectURL(blob)
  a.download='inkchat-'+title+'-'+now.getFullYear()+p(now.getMonth()+1)+p(now.getDate())+'-'+p(now.getHours())+p(now.getMinutes())+'.md'
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  toast('已导出本会话 Markdown')
}
$('#export-md')?.addEventListener('click',()=>{
  const menu=$('#more-menu');if(menu)menu.hidden=true
  $('#more')?.setAttribute('aria-expanded','false')
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束或先点停止再导出。')
  exportMarkdown()
})
window.inkchat={remount,get sessionId(){return sessionId},get booted(){return boot},
  confirmLeaveDraft(){return confirmDiscardDraft('离开当前回答')},
  get hasAIDraft(){return aiHasPending()},
  get aiDraftState(){return {paused:aiPaused,sending:aiSending,reason:aiPauseReason,count:aiSheet?aiSheet.ai.size:0}},
  get busy(){return uploading||document.body.classList.contains('streaming')||askBusyCount>0}}
// 四空格缩进的 Markdown 代码块：逐行保留原文与缩进。
const codeBlock=t=>t.split('\n').map(line=>'    '+line).join('\n')
$('#load').onclick=()=>{
  if($('#send button').disabled)return toast('请等回复完成后再导入课件。')
  $('#slides').click()
}
$('#slides').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  const data=new FormData();data.append('file',file)
  const beforeTitle=deckTitle.textContent,loadBtn=$('#load')
  uploading=true;$('#send button').disabled=true
  if(loadBtn)loadBtn.disabled=true
  deckTitle.textContent='正在读取课件…';deckTitle.setAttribute('aria-busy','true')
  const sid=sessionId
  let ready=false
  try{
    const r=await request('materials',data);if(sessionId!==sid)return
    ready=true
    material=r.text
    deckTitle.textContent=file.name+' · 已就绪 · '+r.pages+' 页文字'
    // 旧分界的材料保留在记录里不动：多课件库据此列出「还在库里的课件」，切换时把它再追加为新的分界。
    // 课件分界上顺手存下页码→原文的映射（只在本地，不发给模型），供回答后的页码核对用。
    append({user:true,deck:true,deckId:'d'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),
      text:deckTitle.textContent,material,
      slides:Array.isArray(r.slides)?r.slides:[],slidesTotal:r.total||r.pages||0,
      blank:Array.isArray(r.blank)?r.blank:[],truncated:!!r.truncated})
    $('#prompt').value='学习这份课件：按「第 N 页」标出每个依据的页码，并给出可直接运行的代码示例。'
    toast(r.truncated?'已读取前 16000 字。':'已读取，点击发送开始学习。')
  }catch(e){if(sessionId===sid)deckTitle.textContent=beforeTitle;toast(e.message)}
  finally{
    uploading=false;$('#send button').disabled=false;if(loadBtn)loadBtn.disabled=false
    deckTitle.removeAttribute('aria-busy')
    if(!ready&&sessionId===sid&&deckTitle.textContent==='正在读取课件…')deckTitle.textContent=beforeTitle
    e.target.value='';renderSuggests()
  }
}
// ── 页码核对：回答里提到的页码 → 课件原文片段；超页数 / 没进上下文都单独标出 ──
function deckMeta(){for(let i=log.length-1;i>=0;i--)if(log[i].deck)return log[i];return null}
const ZH={'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10}
function citedPages(text){
  const out=[],add=n=>{if(Number.isFinite(n)&&n>0&&!out.includes(n))out.push(n)}
  for(const m of text.matchAll(/第\s*(\d{1,3}|[一二三四五六七八九十]{1,3})\s*页/g)){
    const raw=m[1]
    if(/^\d+$/.test(raw)){add(Number(raw));continue}
    if(raw.length===1)add(ZH[raw]||0)
    else if(raw[0]==='十')add(10+(ZH[raw[1]]||0))
    else if(raw[1]==='十')add((ZH[raw[0]]||0)*10+(ZH[raw[2]]||0))
  }
  for(const m of text.matchAll(/[Ss]lide\s*(\d{1,3})/g))add(Number(m[1]))
  return out
}
function pageExcerpt(t){
  const x=(t||'').replace(/\s+/g,' ').trim()
  return x.length>140?x.slice(0,140)+'…':x
}

// 把已经校验的“本轮实际发送摘录”和“回答提到的页码”合成一行可展开来源；
// .deck-src / .cites 两个类都保留，旧的证据与回归脚本仍能取证。
function mergeSourceLine(st){
  if(!st?.card)return
  const cites=st.card.querySelector('.cites')
  const deck=st.card.querySelector('.deck-src')
  if(!cites&&!deck)return
  if(!cites){
    if(deck.querySelector('.deck-src-note')){deck.classList.add('src-note');return}
    const d=document.createElement('details');d.className='cites src-line'
    const sum=document.createElement('summary')
    const n=deck.querySelectorAll('.deck-src-hit').length
    sum.textContent='来源 · 本轮发送 '+n+' 页课件原文'
    d.append(sum,deck);st.notes.before(d);return
  }
  cites.classList.add('src-line')
  if(deck){
    const n=deck.querySelectorAll('.deck-src-hit').length
    const cited=cites.querySelectorAll('ol>li').length
    const sm=cites.querySelector('summary')
    if(sm)sm.textContent='来源 · 本轮发送 '+n+' 页 · 回答引用 '+cited+' 页'
    const sent=document.createElement('div');sent.className='src-sent'
    sent.append(deck)                         // 保留 .deck-src，移动进统一折叠块
    cites.insertBefore(sent,cites.querySelector('ol')||null)
    const label=document.createElement('p');label.className='src-cited-label';label.textContent='回答提到的页码'
    cites.insertBefore(label,cites.querySelector('ol')||null)
  }else{
    const sm=cites.querySelector('summary')
    const cited=cites.querySelectorAll('ol>li').length
    if(sm)sm.textContent='来源 · 回答引用 '+cited+' 页'
  }
}
function renderSourceLine(st){renderMatchSources(st);renderCites(st);mergeSourceLine(st)}

function renderCites(st){
  if(st.card)for(const x of st.card.querySelectorAll('.cites'))x.remove()
  if(st.m?.sourceStatus==='version_unavailable')return
  const deck=sourceDeck(st.m)
  if(!deck||!Array.isArray(deck.slides)||!deck.slides.length)return
  const pages=citedPages(st.m.text||'')
  if(!pages.length)return
  const by=new Map(deck.slides.map(x=>[x.n,x]))
  const total=deck.slidesTotal||Math.max(...deck.slides.map(x=>x.n))
  // 本轮实际发送的页（materialPages）优先；没有这一轮记录时才沿用原来的 inContext 判断。
  const roundPages=Array.isArray(st.m.materialPages)?st.m.materialPages:null
  const box=document.createElement('details');box.className='cites'
  const sum=document.createElement('summary')
  sum.textContent='页码核对 · 回答提到 '+pages.length+' 页，点开看课件原文'+(deck.text?'（'+deck.text+'）':'')
  box.append(sum)
  const ol=document.createElement('ol')
  for(const n of pages){
    const sl=by.get(n),li=document.createElement('li'),head=document.createElement('strong')
    const src=document.createElement('span');src.className='src'
    head.textContent='第 '+n+' 页'
    if(!sl){
      if(n>total){
        li.className='warn';head.textContent='第 '+n+' 页 · 没有这一页（课件共 '+total+' 页）'
        src.textContent='这个页码超出了课件的总页数，请回原文核对。'
      }else{
        li.className='warn';head.textContent='第 '+n+' 页 · 本页无提取文字'
        src.textContent='这一页存在，但本页没有提取到文字，请回原文核对。'
      }
    }else{
      const inSent=roundPages?roundPages.includes(n):sl.inContext!==false
      if(!inSent){
        li.className='warn';head.textContent='第 '+n+' 页 · 文字没进上下文'
        src.textContent='这一页没有文字，或超出了 16000 字的读取上限'+(deck.truncated?'（本次课件被截断）':'')+'，无法核对原文。'
      }else{
      src.textContent=pageExcerpt(sl.text)||'（这一页没有可读文字）'
      }
    }
    li.append(head,src);ol.append(li)
  }
  box.append(ol)
  if(deck.truncated){
    const tip=document.createElement('p');tip.className='warn'
    const got=Array.isArray(st.m.materialPages)&&st.m.materialPages.length
    tip.textContent='提示：课件超过 16000 字，只读取了前面的部分页。'+(got?' 本轮已按问题取回相关页。':'')
    box.append(tip)
  }
  st.notes.before(box)
}

// ── 课件匹配来源：与 .cites 页码核对分开的独立区块，回答里没写页码也会显示。
// 只显示被校验过的原文片段与页号（全部 textContent）；rerender 先清旧的，不会重复。
// 说明文案放在函数内，避免模块顶层求值顺序（log.forEach(render)）早于常量初始化。
function renderMatchSources(st){
  const SRC_NOTES={
    nomatch:'这次没在课件里找到和问题直接相关的原文，将使用已读取的课件内容回答。',
    related_failed:'这次没能定位到相关页，将使用已读取的课件内容回答。',
    failed:'本地检索这次没能完成，将使用已读取的课件内容回答。',
    material_failed:'相关页这次没整理好，将使用已读取的课件内容回答。',
    retrieval_timeout:'本地检索超时，已改用已读取的课件内容回答。',
    noslides:'这份课件没有可检索的文字，找不到相关页，将使用已读取的课件内容回答。',
    version_unavailable:'旧版本没有保存独立的来源记录，无法恢复当时的课件摘录。',
  }
  if(!st||!st.card)return
  for(const x of st.card.querySelectorAll('.deck-src'))x.remove()
  const m=st.m
  if(!m||m.user||m.deck)return
  const ex=(Array.isArray(m.materialExcerpts)?m.materialExcerpts:[]).filter(h=>h&&Number.isFinite(Number(h.n))&&String(h.excerpt||'')).slice(0,2)
  const status=String(m.sourceStatus||'')
  const deck=sourceDeck(m)
  const box=document.createElement('div');box.className='deck-src'
  if(ex.length){
    const off=status.startsWith('offline_')
    const head=document.createElement('p');head.className='deck-src-head'
    head.textContent=(off?'本地检索命中的课件原文':'课件匹配来源')
      +(deck&&deck.text?' · '+deck.text:'')+' · 第 '+ex.map(h=>Number(h.n)).join('、')+' 页'
      +(off?' · 未调用 AI':' · 本轮实际发送给模型')
    box.append(head)
    for(const h of ex){
      const p=document.createElement('p');p.className='deck-src-hit'
      p.textContent='第 '+Number(h.n)+' 页：'+String(h.excerpt||'')
      box.append(p)
    }
  }else{
    const rawStatus=status.replace(/^offline_/,'')
    const pageNote=pageStatusText(rawStatus,m.sourcePage,m.sourceTotal)
    let note=pageNote||SRC_NOTES[rawStatus]||SRC_NOTES[status]
    if(rawStatus==='nomatch')note='本次未检索到可直接引用的课件原文。'
    if(rawStatus==='noslides')note='课件没有可检索的文字。'
    if(note&&!status.startsWith('offline_')){
      const p=document.createElement('p');p.className='deck-src-note'
      p.textContent=note
      box.append(p)
    }
  }
  if(!box.children.length)return
  st.notes.before(box)
}

// ── 流式提问：边生成边显示；「停止」用 AbortController 中断并保留已收到的内容 ──
let askAbort=null
$('#stop')?.addEventListener('click',()=>{askAbort?.abort()})

const ASK_FIRST_TIMEOUT=180000,ASK_IDLE_TIMEOUT=90000
async function askStream(payload,onDelta,signal){
  const ac=new AbortController()
  let timedOut=false,gotDelta=false,timer=0
  const clearTimer=()=>{if(timer){clearTimeout(timer);timer=0}}
  const arm=ms=>{clearTimer();timer=setTimeout(()=>{timedOut=true;try{ac.abort()}catch{}},ms)}
  const onAbort=()=>{clearTimer();try{ac.abort()}catch{}}
  if(signal){
    if(signal.aborted)onAbort()
    else if(typeof signal.addEventListener==='function')signal.addEventListener('abort',onAbort,{once:true})
  }
  arm(ASK_FIRST_TIMEOUT)
  try{
    await askStreamInner(payload,d=>{
      if(typeof d==='string'&&d){gotDelta=true;arm(ASK_IDLE_TIMEOUT)}
      onDelta(d)
    },ac.signal)
  }catch(err){
    if(timedOut){
      const e=new Error(gotDelta?'回答生成超时：长时间没有新内容，已停止等待，请重试。':'等待回答超时：模型长时间没有响应，请稍后重试。')
      e.name='TimeoutError'
      throw e
    }
    throw err
  }finally{
    clearTimer()
    if(signal&&typeof signal.removeEventListener==='function')signal.removeEventListener('abort',onAbort)
  }
}
async function askStreamInner(payload,onDelta,signal){
  const r=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...payload,stream:true,...providerField()}),signal})
  if(!r.ok){
    let msg='请求失败，请缩短输入或重新上传。'
    try{const j=await r.json();if(typeof j.detail==='string')msg=j.detail}catch{}
    throw Error(msg)
  }
  const type=r.headers.get('content-type')||''
  if(!type.includes('text/event-stream')){          // 代理/测试整段返回 JSON：退回一次性显示
    const j=await r.json()
    if(j&&j.error)throw Error(j.error)
    if(j&&typeof j.answer==='string'&&j.answer)onDelta(j.answer)
    return
  }
  const reader=r.body.getReader(),dec=new TextDecoder('utf-8')
  let buf='',full='',finished=false
  const handle=block=>{
    for(const line of block.replace(/\r\n?/g,'\n').split('\n')){
      if(!line.startsWith('data:'))continue
      const raw=line.slice(5).trim()
      if(!raw||raw==='[DONE]')continue
      let ev;try{ev=JSON.parse(raw)}catch{continue}
      if(ev.error)throw Error(ev.error)
      if(typeof ev.delta==='string'&&ev.delta){full+=ev.delta;onDelta(ev.delta)}
      if(ev.done)finished=true
    }
  }
  try{
    while(!finished){
      const {value,done}=await reader.read()
      if(done)break
      buf+=dec.decode(value,{stream:true})
      let i
      while((i=buf.indexOf('\n\n'))>=0||(i=buf.indexOf('\r\n\r\n'))>=0){
        const sep=buf.indexOf('\r\n\r\n'),lf=buf.indexOf('\n\n')
        if(sep>=0&&(lf<0||sep<lf)){handle(buf.slice(0,sep));buf=buf.slice(sep+4)}
        else{handle(buf.slice(0,lf));buf=buf.slice(lf+2)}
        if(finished)break
      }
    }
    if(!finished&&buf.trim())handle(buf)
  }finally{try{await reader.cancel()}catch{}}
  if(!finished)throw Error(full?'回答未正常结束，已保留收到的内容，请重试。':'模型没有返回内容，请重试。')
  if(!full)throw Error('模型没有返回内容，请重试。')
}

// 上下文只取最后一个课件分界之后、到第 i 条消息为止的四条消息，分界本身不进入上下文。
function contextBefore(i){
  let d=-1
  for(let k=i-1;k>=0;k--)if(log[k].deck){d=k;break}
  return log.slice(d+1,i).slice(-4).map(m=>(m.user?'User: ':'AI: ')+m.text).join('\n').slice(-6000)
}
$('#send').onsubmit=async e=>{
  e.preventDefault()
  const btn=$('#send button')
  const img=pendingImg
  let q=$('#prompt').value.trim()
  if(btn.disabled)return
  if(!q&&!img)return
  if(uploading)return toast('课件正在读取，请稍候再发送。')
  if(!online&&!material)return toast('离线示例仅演示圈选与批注，真实对话需设置密钥。')
  if(!q)q='讲解这张图片。'
  const context=contextBefore(log.length)            // 发问前取样，别把这条问题自己也塞进上下文
  append({user:true,text:q,...(img?{img}:{})})      // 问题（和附图）先落进记录，回答紧接在下面
  setPendingImg('')                                  // 附图已进记录，待发区清空
  clearDraft()                                       // 发出去了，草稿作废
  if(!online){                                       // 离线：概览走本机预览，其余文字问题只用本地检索，都不发模型请求
    const deck=deckBefore(log.length)
    if(img||isOverviewQuestion(q)||!deck||!Array.isArray(deck.slides)||!deck.slides.length){
      append({text:'## 离线课件预览 · 未调用 AI\n\n'+codeBlock(material.slice(0,2000)),sourceDeckId:deck?.deckId??null})
      if($('#prompt').value.trim()===q)$('#prompt').value=''
      return
    }
    const sid=sessionId,at=log.length
    btn.disabled=true;askBusyCount++
    try{
      const src=await findSourcesForDeck(deck,'',q)
      if(sessionId!==sid||log.length!==at)return  // 会话或记录已变：过期结果不落库
      if(!src)append({text:'离线课件检索 · 未调用 AI\n\n这份课件没有可检索的分页文字，没能在本地定位原文。可以改用概览式问题（例如「总结整份课件」）走离线预览。',sourceStatus:'offline_noslides',sourceDeckId:deck?.deckId??null})
      else if(src.failed)append({text:'离线课件检索 · 未调用 AI\n\n'+(src.status==='timeout'?'本地检索超时（未调用 AI）。':'本地检索这次没能完成（未调用 AI）。')+'请稍后重试，或改用概览式问题走离线预览。',sourceStatus:src.status==='timeout'?'offline_retrieval_timeout':'offline_failed',sourceDeckId:deck?.deckId??null})
      else if(!src.hits||!src.hits.length){
        const note=pageStatusText(src.status,src.page,src.total)
        const pageStatus=['page_blank','page_out_of_range','page_beyond_candidates'].includes(src.status)
        append({text:'离线课件检索 · 未调用 AI\n\n'+(note||'这次没在课件里找到和问题直接相关的原文（未调用 AI）。可以换个问法，或改用概览式问题走离线预览。'),
          sourceStatus:pageStatus?'offline_'+src.status:'offline_nomatch',
          sourcePage:src.page||0,sourceTotal:src.total||0,sourceDeckId:deck?.deckId??null})
      }
      else append({text:'离线课件检索 · 未调用 AI',materialExcerpts:src.hits,sourceStatus:'offline_hits',sourceDeckId:deck?.deckId??null})
    }finally{askBusyCount--;btn.disabled=false}
    if($('#prompt').value.trim()===q)$('#prompt').value=''
    return
  }
  await runAsk(q,context,img)
}
async function runAsk(q,context,img='',target=null,deck=deckBefore(log.length)){
  const btn=$('#send button')
  btn.disabled=true;btn.textContent='处理中…'
  document.body.classList.add('streaming')           // CSS 把发送键换成停止键
  let msg,st,card
  if(target){                                        // 重新生成：原地换一版，问题不重发，旧版进版本栈
    st=target;card=st.card;msg=st.m
    st.actions?.remove();st.actions=null
    st.verNav?.remove();st.verNav=null
    for(const x of st.notes.querySelectorAll('.stopped,.err-restart'))x.remove()
  }else{
    msg={text:'',sourceDeckId:deck?deck.deckId:null,layout:4}
    log.push(msg)
    st=render(msg);card=st.card
  }
  card.classList.add('streaming')
  const wait=document.createElement('div');wait.className='stream-wait sk';wait.setAttribute('aria-label','正在生成回答')
  wait.innerHTML='<i></i><i></i><i></i>'                       // 三段骨架条，首个字到了就撤掉
  st.text.append(wait)
  let acc='',raf=0,first=true
  const nearBottom=()=>document.body.scrollHeight-(innerHeight+scrollY)<240
  const paint=()=>{
    raf=0
    if(first){wait.remove();first=false}
    const follow=nearBottom()
    st.text.innerHTML=mdHTML(acc);wireLinks(st.text)
    st.resize()
    if(follow)window.scrollTo(0,document.body.scrollHeight)
  }
  const onDelta=d=>{acc+=d;if(!raf)raf=requestAnimationFrame(paint)}
  const ac=new AbortController();askAbort=ac
  let stopped=false,failure='',abortedBeforeAsk=false
  let material=deck?.material||'',materialTruncated=!!deck?.truncated
  let packedPages=null,packedHits=null
  let packedStatus='',packedExcerpts=null        // 本轮检索/材料组合的状态与实际发送片段，只在本轮成功时写进 msg
  // 检索与材料组合在模型请求之前完成；点停止会中断这里的 fetch，模型一次都不会被调用。
  try{
    const packed=await materialForMainAsk(deck,q,ac.signal)
    material=packed.material
    materialTruncated=!!packed.materialTruncated
    if(packed.hits&&packed.hits.length){packedPages=packed.pages||[];packedHits=packed.hitPages||[]}
    packedStatus=String(packed.sourceStatus||'')
    packedExcerpts=Array.isArray(packed.hitExcerpts)?packed.hitExcerpts:[]
  }catch(err){
    if(err&&err.name==='AbortError'){stopped=true;abortedBeforeAsk=true}
    // 检索失败用原课件材料继续，不把一次本地检索故障变成一道空回答。
  }
  if(ac.signal.aborted){stopped=true;abortedBeforeAsk=true}
  if(!abortedBeforeAsk){
    try{await askStream({question:q,context,material,material_truncated:materialTruncated,...(img?{image:img}:{})},onDelta,ac.signal)}
    catch(err){
      if(err&&err.name==='AbortError')stopped=true
      else failure=(err&&err.message)||'请求失败'
    }
  }
  askAbort=null
  if(raf){cancelAnimationFrame(raf);paint()}
  if(first){wait.remove();first=false}
  if(abortedBeforeAsk){
    if(target){card.classList.remove('streaming');st.text.innerHTML=mdHTML(msg.text||'');wireLinks(st.text);st.resize();addActions(st)}
    else{card.remove();const mi=log.indexOf(msg);if(mi>=0)log.splice(mi,1)}
    toast('已停止，未发送给模型。')
    save();document.body.classList.remove('streaming');btn.disabled=false;btn.textContent='发送 ↑'
    return
  }
  if(failure&&!acc){                                 // 一个字都没收到：不留空回答，但把问题留住并可重试
    if(target){                                      // 重新生成失败：旧版本原样留着
      card.classList.remove('streaming')
      st.text.innerHTML=mdHTML(msg.text||'');wireLinks(st.text);st.resize()
      const p=document.createElement('p');p.className='err-restart';p.textContent='重新生成没成功：'+failure
      st.notes.after(p);addActions(st)
    }else{
      card.remove();const mi=log.indexOf(msg)
      if(mi>=0)log.splice(mi,1)
      showFailure(q,context,failure,img)
    }
  }else{
    const oldVersion=target?captureVersion(st):null
    const prev=target?(msg.text||''):''
    msg.text=acc
    if(packedPages){msg.materialPages=packedPages;msg.materialHits=packedHits||[]}
    else{delete msg.materialPages;delete msg.materialHits}
    // 来源说明随本轮结果整体覆盖：本轮没有（或没跑检索）就删掉旧值，重新生成不留过期来源。
    if(packedStatus&&packedStatus!=='plain')msg.sourceStatus=packedStatus
    else delete msg.sourceStatus
    if(packedExcerpts&&packedExcerpts.length)msg.materialExcerpts=packedExcerpts
    else delete msg.materialExcerpts
    msg.materialTruncated=materialTruncated
    msg.materialChars=material.length
    if(target&&prev){
      msg.layout=4                                     // 新版回答进入新阅读列；旧版快照保留原 layout
      addVersion(st,oldVersion,prev,acc)               // 旧版快照与新版本隔离，下面 addActions 长出翻页条
      st.card.classList.remove('v2','v3','v4');st.card.classList.add('v2','v3','v4')
      st.resize?.()
    }
    if(stopped){
      const p=document.createElement('p');p.className='stopped';p.textContent='已停止生成 · 保留已输出的内容'
      st.notes.before(p)
    }
    if(failure){
      const p=document.createElement('p');p.className='err-restart'
      p.textContent='连接中断：'+failure+(failure.includes('已保留收到的内容')?'':'已保留收到的内容。')
      st.notes.before(p)
    }
    renderSourceLine(st);addActions(st)
    save()
    if($('#prompt').value.trim()===q)$('#prompt').value=''
  }
  document.body.classList.remove('streaming')
  card.classList.remove('streaming')
  btn.disabled=false;btn.textContent='发送 ↑'
}
// ── 学习快捷指令：刚传完课件、还没发问时，在聊天区给三个可点的提示 ────────────────
const SUGGESTS=[
  ['按页讲解','按页讲解这份课件：每页用一段话概括，并标出「第 N 页」。','每页一段话，标出页码'],
  ['出 3 道练习题','根据这份课件出 3 道练习题并给出答案，每题标出依据的「第 N 页」。','三道题，附答案与依据'],
  ['总结要点','用 5 条要点总结这份课件，每条标出依据的「第 N 页」。','五条要点，可对照原文'],
]
function renderSuggests(){
  const old=document.getElementById('suggests');if(old)old.remove()
  const i=deckIndex()
  if(i<0||i!==log.length-1||uploading)return     // 只在最后一条是课件（还没发问）时出现
  const box=document.createElement('div');box.id='suggests'
  box.setAttribute('role','group');box.setAttribute('aria-label','学习提示')
  for(const [label,q,desc] of SUGGESTS){
    const card=document.createElement('button');card.type='button';card.className='sugg-card'
    const b=document.createElement('span');b.className='sugg';b.textContent=label
    card.onclick=()=>{
      if(document.body.classList.contains('streaming'))return toast('等当前回答结束再提问。')
      const p=$('#prompt');p.value=q;p.dispatchEvent(new Event('input',{bubbles:true}));$('#send').requestSubmit()
    }
    const d=document.createElement('span');d.className='sugg-desc';d.textContent=desc||''
    card.append(b,d);box.append(card)
  }
  feed.append(box)
}
// ── 一个字都没收到时的失败卡片：写明原因，问题留在记录里，点重试原样再发 ──────────
function showFailure(q,context,reason,img=''){
  for(const x of document.querySelectorAll('.msg-fail'))x.remove()
  const box=document.createElement('div');box.className='msg-fail'
  const p=document.createElement('p');p.textContent='这一问没成功：'+reason
  const b=document.createElement('button');b.type='button';b.className='act';b.textContent='重试'
  b.onclick=()=>{
    if(document.body.classList.contains('streaming'))return toast('等当前回答结束再重试。')
    box.remove();runAsk(q,context,img)
  }
  box.append(p,b);feed.append(box);window.scrollTo(0,document.body.scrollHeight)
}
// ── 回答操作条：复制、重新生成、删除这一轮 ─────────────────────────────
function copyAnswer(text){
  if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(text).then(()=>true).catch(()=>fallbackCopy(text))
  return Promise.resolve(fallbackCopy(text))
}
function fallbackCopy(text){
  const ta=document.createElement('textarea')
  ta.value=text;ta.setAttribute('readonly','')
  ta.style.cssText='position:fixed;left:-9999px;top:0;opacity:0'
  const host=popup.open?popup:document.body
  host.append(ta)
  try{ta.focus();ta.select();ta.setSelectionRange(0,text.length)}catch{}
  let ok=false;try{ok=document.execCommand('copy')}catch{}
  ta.remove();return ok
}
function closeActMenus(except=null){
  document.querySelectorAll('.act-menu').forEach(m=>{if(m!==except&&!m.hidden){m.hidden=true;const b=m.parentElement?.querySelector('.act-more');b?.setAttribute('aria-expanded','false')}})
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.act-more-wrap'))closeActMenus()})
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeActMenus()})
function addActions(st){
  if(st.actions||!st.m||st.m.user||st.m.deck||!(st.m.text||'').trim())return
  const bar=document.createElement('div');bar.className='act-row'
  const mk=(label,cls,fn)=>{const b=document.createElement('button');b.type='button';b.className='act'+(cls?' '+cls:'');b.textContent=label;b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b}
  const moreWrap=document.createElement('div');moreWrap.className='act-more-wrap'
  const menu=document.createElement('div');menu.className='act-menu';menu.hidden=true;menu.setAttribute('role','menu')
  const del=document.createElement('button');del.type='button';del.className='act act-menu-item danger';del.textContent='删除这一轮';del.setAttribute('role','menuitem');del.onclick=()=>{menu.hidden=true;more.setAttribute('aria-expanded','false');delTurn(st)}
  menu.append(del)
  const more=mk('更多','act-more',e=>{
    e.stopPropagation();const willOpen=menu.hidden;closeActMenus(menu);menu.hidden=!willOpen
    e.currentTarget.setAttribute('aria-expanded',String(willOpen));if(willOpen)del.focus()
  })
  more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false')
  moreWrap.append(more,menu)
  bar.append(
    mk('复制','act-copy',async e=>{const btn=e.currentTarget;const ok=await copyAnswer(st.m.text||'');toast(ok?'已复制这条回答':'复制没成功，长按正文手动选。');btn.classList.toggle('copied',ok);clearTimeout(btn._ct);btn._ct=setTimeout(()=>btn.classList.remove('copied'),1800)}),
    mk('重新生成','act-regen',()=>regenAnswer(st)),
    moreWrap)
  st.card.querySelector('.wrap').after(bar)
  st.actions=bar
  addVersionNav(st)
}
// 这条回答对应的问题：往前找最近一条非课件的用户消息。
function questionFor(i){
  let j=i-1
  while(j>=0&&(log[j].deck||!log[j].user))j--
  return j>=0?log[j]:null
}
function openReviewNoteFallback(st,n){
  if(!st||!n)return
  direct=null;selected={s:st,quote:n.quote||'',context:n.context||''}
  $('#compose').hidden=true;$('#quote').textContent=n.quote||''
  openPopup()
  $('#popup-title').textContent='笔记'
  const res=$('#result');res.innerHTML=mdHTML(n.answer||'');wireLinks(res);showSources(res,n)
  for(const r of n.follow||[]){
    const el=roundEl(r);el.className='local-round';el.removeAttribute('style');renderRound(el,r.a,true);res.append(el)
  }
  lastAnswer=n.follow?.at(-1)?.a||n.answer||''
  $('#copy-local').hidden=false
  review.show(n)
  clampPopup()
  $('#recall')?.click()
}
async function openReviewItem(item){
  if(!item||!item.note)return
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再打开复习条目。')
  if(item.sessionId!==sessionId){
    if(aiHasPending()&&!confirmDiscardDraft('切换会话'))return
    store.select(item.sessionId);remount()
  }
  let msg=log.find(m=>m&&m.id===item.messageId)||log[item.messageIndex]||null
  if(!msg)return toast('这条复习记录已不在当前会话中。')
  if(Array.isArray(msg.versions)&&msg.versions.length>1){
    const idx=Math.max(0,Math.min(msg.versions.length-1,Number(item.version)||0))
    if((Number(msg.v)||0)!==idx){
      const st=sheets.find(s=>s.m===msg)
      if(st){
        if(aiHasPending()&&!confirmDiscardDraft('切换回答版本'))return
        flush();ensureVersionData(msg)
        const oldV=Math.max(0,Math.min(msg.versions.length-1,Number(msg.v)||0))
        if(Array.isArray(msg.versionData))msg.versionData[oldV]=captureVersion(st)
        msg.v=idx;msg.text=msg.versions[idx]
        applyVersionState(msg,idx)
        remount();save()
      }
    }
  }
  let st=sheets.find(s=>s.m===msg)||null
  let note=(msg.notes||[]).find(n=>n&&n.id===item.noteId)||null
  if(!note&&Array.isArray(msg.versionData)){
    for(const d of msg.versionData){note=(d?.notes||[]).find(n=>n&&n.id===item.noteId)||null;if(note)break}
  }
  if(!note)return toast('这条复习记录已不在当前会话中。')
  if(st&&!st.m.notes.includes(note)){
    st.m.notes.push(note);remount();save();st=sheets.find(s=>s.m===msg)||null
  }
  let pin=null
  if(st)for(const b of st.card.querySelectorAll('.pin-jump')){if(b.dataset.noteId===item.noteId){pin=b;break}}
  if(pin){
    pin.click()
    $('#recall')?.click()
    return
  }
  openReviewNoteFallback(st,note)
}
function regenAnswer(st){
  if(!online)return toast('离线模式下请重新输入问题检索课件。')
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再重新生成。')
  if(aiSheet===st&&aiSheet.ai.size){
    if(!confirmDiscardDraft('重新生成这条回答'))return
    clearAI()
  }
  const i=log.indexOf(st.m),u=questionFor(i)
  if(i<0||!u)return
  runAsk(u.text,contextBefore(i),u.img||'',st,sourceDeck(st.m))      // 原地再生成：上下文与第一次发问时一致，旧版可翻回
}
// ── 版本栈：同一问的多版回答都留着，回答下面出现 ‹ 第 2 / 3 版 › ─────────────
function addVersion(st,oldSnap,prev,next){
  const m=st.m
  const vs=Array.isArray(m.versions)&&m.versions.length?m.versions.slice():[prev]
  const oldV=Math.max(0,Math.min(vs.length-1,Number(m.v)||0))
  if(!Array.isArray(m.versionData))m.versionData=[]
  m.versionData[oldV]=oldSnap||versionSnapshotFromMessage(m)
  vs.push(next);m.versions=vs;m.v=vs.length-1
  m.notes=[];m.svg=''
  m.versionData[m.v]=versionSnapshotFromMessage(m)
  if(st.ink&&typeof st.ink.clear==='function')st.ink.clear()
  st.loop?.clear?.()
  st.notes.replaceChildren()
  st.card.querySelectorAll('.pin-jump').forEach(x=>x.remove())
  st.version=m.v
}
function addVersionNav(st){
  st.verNav?.remove();st.verNav=null
  const vs=st.m.versions||[];if(vs.length<2)return
  const i=Math.max(0,Math.min(vs.length-1,st.m.v|0))
  const nav=document.createElement('div');nav.className='ver-nav'
  const mk=(t,fn,dis,label)=>{const b=document.createElement('button');b.type='button';b.className='vbtn';b.textContent=t;
    b.onclick=fn;b.disabled=!!dis;b.setAttribute('aria-label',label);b.title=label;return b}
  const lab=document.createElement('span');lab.className='ver-lab';lab.textContent='第 '+(i+1)+' / '+vs.length+' 版'
  nav.append(mk('‹',()=>setVersion(st,i-1),i<=0,'上一版回答'),lab,mk('›',()=>setVersion(st,i+1),i>=vs.length-1,'下一版回答'))
  if(st.actions)st.actions.after(nav);else st.card.append(nav)
  st.verNav=nav
}
function setVersion(st,i){
  const m=st.m,vs=m.versions||[]
  if(i<0||i>=vs.length||i===m.v)return
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再翻版本。')
  if(aiHasPending()&&!confirmDiscardDraft('切换回答版本'))return
  flush()
  ensureVersionData(m)
  const oldV=Math.max(0,Math.min(vs.length-1,Number(m.v)||0))
  if(Array.isArray(m.versionData))m.versionData[oldV]=captureVersion(st)
  m.v=i;m.text=vs[i]
  applyVersionState(m,i)
  remount()
  save()
}
function delTurn(st){
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再删除。')
  if(aiHasPending()&&!confirmDiscardDraft('删除这一轮问答'))return
  const i=log.indexOf(st.m),u=questionFor(i)
  if(i<0||!confirm('删除这一轮问答？这条回答上的批注与追问也会一起删掉。'))return
  log.splice(i,1)
  if(u){const j=log.indexOf(u);if(j>=0)log.splice(j,1)}
  save();remount()
}
// ── 主输入框的附图：选图或直接粘贴，压到 1280px 内的 JPEG，随问题一起发；没图时请求体不变 ──
let pendingImg=''
const IMG_MAX=1280,IMG_MAXLEN=700000
function shrinkImage(file){
  return new Promise((res,rej)=>{
    if(!/^image\/(png|jpeg|webp)$/.test(file.type))return rej(Error('支持 PNG / JPEG / WebP 图片'))
    const url=URL.createObjectURL(file),im=new Image()
    im.onload=()=>{
      URL.revokeObjectURL(url)
      const k=Math.min(1,IMG_MAX/Math.max(im.naturalWidth,im.naturalHeight))
      const w=Math.max(1,Math.round(im.naturalWidth*k)),h=Math.max(1,Math.round(im.naturalHeight*k))
      const c=document.createElement('canvas');c.width=w;c.height=h
      const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(im,0,0,w,h)
      const out=c.toDataURL('image/jpeg',0.85)
      if(out.length>IMG_MAXLEN)return rej(Error('图片压缩后仍太大，请换一张小一些的图'))
      res(out)
    }
    im.onerror=()=>{URL.revokeObjectURL(url);rej(Error('这张图读不出来'))}
    im.src=url
  })
}
function setPendingImg(u){
  pendingImg=u||''
  const chip=$('#img-chip'),im=$('#img-chip img')
  if(!chip||!im)return
  if(pendingImg){im.src=pendingImg;chip.hidden=false}else{im.removeAttribute('src');chip.hidden=true}
  const ta=$('#prompt');if(ta)ta.required=!pendingImg   // 只发图不打字也行；没图时仍要求问题
}
$('#img-pick')?.addEventListener('click',()=>{
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再加图。')
  $('#img-file')?.click()
})
$('#img-file')?.addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value=''
  if(!f)return
  const sid=sessionId
  try{const u=await shrinkImage(f);if(sessionId!==sid)return;setPendingImg(u);toast('图片已附上，发送时一起带上。')}catch(err){toast(err.message)}
})
$('#img-drop')?.addEventListener('click',()=>setPendingImg(''))
document.addEventListener('paste',async e=>{
  const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'))
  const f=item&&item.getAsFile();if(!f)return
  e.preventDefault()
  if(document.body.classList.contains('streaming'))return toast('等当前回答结束再加图。')
  const sid=sessionId
  try{const u=await shrinkImage(f);if(sessionId!==sid)return;setPendingImg(u);toast('已附上粘贴的图片，发送时一起带上。')}catch(err){toast(err.message)}
})
$('#print').onclick=()=>window.print()
initBrush({applyMode,tool,getMode:()=>mode})
initInkSettingsUI()
initAccountUI()
import './print.js?v=print2'
import {initProviders,providerField} from './providers.js?v=p1'
;(function initStatusFallback(){
const box=$('#status')?.parentElement
function setStatus(text,cls){
  const s=$('#status');if(s)s.textContent=text
  const b=s?.parentElement||box
  if(b){b.classList.remove('on','off','bad');b.classList.add(cls)}
}
fetch('/api/status').then(r=>r.json()).then(r=>{
  if(initProviders({socket:r,targets:{status:$('#status'),prompt:$('#prompt')},online:r.configured,r:r,providerField,setStatus,sync:v=>{
    online=!!v
    setStatus(online
      ?(r.provider==='go'?'在线 · Go / DeepSeek V4.1 Flash':'在线 · DeepSeek')
      :'离线示例',online?'on':'off')
    const p=$('#prompt')
    if(p)p.placeholder=online?'':'离线模式 · 可以试用 AI 笔或导入课件预览'
  }}))return
  online=r.configured
  setStatus(online
    ?(r.provider==='go'?'在线 · Go / DeepSeek V4.1 Flash':'在线 · DeepSeek')
    :'离线示例',online?'on':'off')
  const p=$('#prompt')
  if(p)p.placeholder=online?'':'离线模式 · 可以试用 AI 笔或导入课件预览'
}).catch(()=>{
  setStatus('服务未连接','bad')
})
})()

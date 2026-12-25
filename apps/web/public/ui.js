import {workspace} from './data.js'
const $=s=>document.querySelector(s), root=$('#root'), modal=$('#modal')
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const date=t=>t?new Date(Number(t)).toLocaleString('zh-TW',{hour12:false}):'—'
const labels={healthy:'運作中',stopped:'已停止',failed:'失敗',building:'建置中',queued:'排隊中',running:'處理中',
  stopping:'停止中',deploying:'部署中',succeeded:'完成',cancelled:'已取消',pending:'待審核',active:'已啟用',suspended:'已停權',revoked:'已撤銷',
  create:'建立專案',deploy:'重新部署',stop:'停止',start:'啟動',restart:'重啟',delete:'刪除',rename:'變更網域',push:'Git 推送'}
const status=s=>`<span class="state ${esc(s)}">${esc(labels[s]||s)}</span>`
const mark=`<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M3 21 16 5l13 16-13-7z" fill="currentColor"/><path d="m8 26 8-6 8 6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`
const brand=`<div class="brand"><div class="mark">${mark}</div>WF Launch</div>`
const sky=`<svg class="sky" viewBox="0 0 600 540" fill="none" aria-hidden="true">
  <g transform="rotate(-26 432 452)" stroke="#8bbcff" stroke-opacity=".38">
  <ellipse cx="432" cy="452" rx="498" ry="156"/><ellipse cx="432" cy="452" rx="416" ry="120"/>
  <ellipse cx="432" cy="452" rx="338" ry="89"/><ellipse cx="432" cy="452" rx="258" ry="58"/>
  <circle cx="320" cy="301" r="6" fill="#9ae8ff"/><circle cx="462" cy="332" r="4" fill="white"/>
  </g><path d="M112 546 Q448 407 507 101" stroke="#a4ebff" stroke-width="2" stroke-dasharray="4 8"/>
  <path d="m479 120 32-46 11 55-19-18z" fill="white"/>
  <circle cx="197" cy="372" r="2.5" fill="#afe1ff"/><circle cx="363" cy="188" r="2" fill="white"/>
</svg>`
let setupTimer, me, info, projects=[], active, timer, toastTimer, generation=0
async function api(path,method='GET',body={}) {
  const opts=method==='GET'?{}:{method,headers:{'Content-Type':'application/json','X-WF-Request':'1','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(body)}
  const r=await fetch('/api/'+path,opts)
  const result=await r.json()
  if(r.status===401 && path.startsWith('data/') && path!=='data/login') {
    sessionStorage.removeItem('wfd')
    modal.close()
    login(true)
  } else if(r.status===401 && path!=='login' && path!=='data/login' && !path.startsWith('admin/data/')) { me=null; modal.close(); login() }
  if(!r.ok) throw new Error(result.error||'請稍後再試')
  return result
}
function notify(text) {
  const error=modal.open?modal.querySelector('.error'):null
  if(error) {error.textContent=text;error.scrollIntoView({block:'nearest'});return}
  const n=$('#notice')
  n.textContent=text
  n.hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>n.hidden=true,4000)
}
const button=(action,text,cls='',value='')=>`<button type="button" data-do="${action}" data-value="${esc(value)}" class="${cls}">${text}</button>`
const input=(name,title,value='',attrs='required')=>`<label>${title}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
const submit=label=>`<button class="primary" type="submit">${label}</button>`
const select=(name,values,value)=>`<select name="${name}">${values.map(([v,t])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(t)}</option>`).join('')}</select>`
function dialog(title,html,task,label='儲存') {
  modal.innerHTML=`<div class="between"><h2>${title}</h2>${button('close','關閉','ghost')}</div>
    <form class="form" data-task="${task}">${html}<div class="error" role="alert"></div>
    ${task?`<div class="actions end">${button('close','取消')}${submit(label)}</div>`:''}</form>`
  modal.showModal()
}
modal.addEventListener('close',()=>modal.replaceChildren())
const dataUI=workspace({$,root,modal,esc,input,select,button,submit,api,dialog,frame,go,notify,brand,refresh})
function login(developer=false) {
  clearTimeout(setupTimer)
  const dataMode=info.hasData && developer
  clearTimeout(timer)
  const roles=[['developer','開發者','建立與管理測試專案'],['admin','管理員','審核申請、配額與稽核'],['pending','申請者','查看審核進度'],['other','第二位開發者','測試帳號之間的專案隔離']]
  root.innerHTML=`<div class="login"><aside class="hero">${brand}<div><small class="eyebrow">萬芳啟航</small>
    <h1>From Code<br>to Cloud.</h1><p>連結 GitHub，讓每個想法都有自己的網址。</p></div>
    ${sky}<small>WF Launch　 / 　開發者服務平台</small></aside>
    <section><div class="box stack"><div class="eyebrow">Developer Portal</div>
    ${info.hasData?`<div class="actions">${button('nav',info.portalOnly?'管理員':'WF Launch',dataMode?'':'primary','projects')}${button('nav','WF Data 開發者',dataMode?'primary':'','data')}</div>`:''}
    <h1>${dataMode?'WF Data｜資料工作台':info.closed?'萬芳啟航':info.demo?'選擇試用身分':'登入萬芳啟航'}</h1>
    ${dataMode?dataUI.signIn():info.demo?`<p class="muted">這是本機模擬環境。關閉伺服器後會清除所有資料。</p><div class="form">${roles.map(([id,t,d],i)=>button('login',`<span>${t}<small>${d}</small></span><b>→</b>`,'choice '+(i?'':'primary'),id)).join('')}</div>`:
    info.closed?`<p class="muted">開發者管理平台準備中，暫未開放登入。</p><div id="readiness">正在檢查平台連線…</div>`:
    info.portalOnly?`<p class="muted">限已核准的管理員。請使用既有的 Supabase 測試環境帳號登入。</p>
    <form class="form" data-task="login"><input type="hidden" name="step" value="password">
    ${input('email','電子信箱','','type="email" required autocomplete="username"')}
    ${input('password','密碼','','type="password" required autocomplete="current-password" maxlength="512"')}
    ${submit('繼續 →')}</form>`:
    `<form class="form" data-task="login">${input('email','電子信箱','','type="email" required autocomplete="email"')}
    <div class="form" id="codes" hidden></div>${submit('寄送一次性驗證碼')}</form><p class="muted">首次驗證後將送出開發者資格申請。</p>`}
    <small>僅供低風險測試，請勿使用真實病人資料。</small></div></section></div>`
  if(info.closed) api('health').then(()=>{if($('#readiness')) $('#readiness').innerHTML='<span class="state healthy">平台連線正常</span>'})
    .catch(()=>{if($('#readiness')) $('#readiness').textContent='連線暫時無法使用，請稍後再試。'})
}
function frame(body,page='projects') {
  const pages=[['projects','專案'],...(me.role==='admin'?[['users','開發者'],...(info.hasData?[['data-admin','WF Data']]:[]),['audit','稽核紀錄']]:[])]
  root.innerHTML=`<header><nav>${brand}<div class="tabs">${me.status==='active'?pages.map(([id,t])=>button('nav',t,page===id?'active':'',id)).join(''):''}</div>
    <div class="identity"><div class="avatar">${esc(me.email[0].toUpperCase())}</div><span>${esc(me.email)}</span>${button('logout','登出','ghost')}</div></nav></header>
    <div class="shell stack">${me.demo?'<div class="banner"><b>本機模擬</b>　使用範例 GitHub 儲存庫，部署與網址均為模擬。請勿填入真實密鑰。</div>':''}
    ${info.portalOnly?'<div class="banner">管理入口已啟用。開發者部署功能尚未開放。</div>':me.paused?'<div class="banner">管理員已暫停新部署，仍可停止或移除服務。</div>':''}${body}</div>`
}
function list() {
  const search=$('#search').value.toLowerCase(), state=$('[name=state]').value
  const items=projects.filter(p=>(!state||p.state===state)&&[p.name,p.repo,p.slug,p.owner].some(v=>v.toLowerCase().includes(search)))
  $('#items').innerHTML=items.map(p=>`<button data-do="project" data-value="${p.id}" class="item">
    <div class="row"><div class="tile">${esc(p.name[0].toUpperCase())}</div><span><strong>${esc(p.name)}</strong>
    <small>${esc(p.slug+'.'+me.domain)}</small></span></div>
    <span class="mono">${esc(p.repo)}<small>${esc(p.branch)} · ${esc(p.sha.slice(0,7))}</small></span>
    <time>${date(p.updated)}</time>${status(p.state)} ›</button>`).join('')||
    (info.portalOnly?`<div class="empty">${mark}<h2>${projects.length?'沒有符合的專案':'目前沒有部署專案'}</h2><p class="muted">可在上方查看開發者與稽核紀錄。</p></div>`:
    `<div class="empty">${mark}<h2>${projects.length?'沒有符合的專案':'建立第一個專案'}</h2>
      <p class="muted">${projects.length?'試試看其他名稱或狀態。':'選擇儲存庫、建置模板和專屬網址，即可開始部署。'}</p>
      ${projects.length?'':button('new','＋ 建立專案','primary')}</div>`)
}
function dashboard() {
  const admin=me.role==='admin', used=projects.filter(p=>p.owner===me.id).length
  frame(`<div class="between wrap"><div class="title"><h1>${admin?'所有專案':'我的專案'}</h1><p>管理應用程式、網址與部署進度</p></div>
    ${info.portalOnly?'':`<div class="actions">${admin?button('pause',me.paused?'恢復部署':'暫停新部署','danger'):''}
    ${me.demo?'':`<a class="button" href="/api/github/connect">${me.connected?'重新授權':'連結'} GitHub</a>`}
    ${button('new','＋ 新增專案','primary')}</div>`}</div>
    <div class="stats"><div class="stat">我的配額<b>${used} <small>/ ${me.quota} 個</small></b><progress max="${me.quota||1}" value="${used}"></progress></div>
    <div class="stat">運作中<b>${projects.filter(p=>p.state==='healthy').length}</b><small>共 ${projects.length} 個專案</small></div>
    <div class="stat">需要處理<b>${projects.filter(p=>p.revoked||p.state==='failed').length}</b><small>部署或授權異常</small></div></div>
    <section class="panel stack"><div class="between wrap"><h2>專案列表</h2><div class="row filter">
    <input id="search" type="search" aria-label="搜尋專案" placeholder="搜尋名稱、網址或儲存庫">
    ${select('state',[['','所有狀態'],...Array.from(new Set(projects.map(p=>p.state))).map(s=>[s,labels[s]])])}
    ${button('refresh','重新整理','ghost')}</div></div><div id="items"></div></section>`)
  $('#search').oninput=list
  $('[name=state]').onchange=list
  list()
}
const path=()=> 'projects/'+active.id
const logs=items=>`<div class="logs">${items.map(([t,msg])=>`<div><time>${date(t)}</time>${esc(msg)}</div>`).join('')}</div>`
function detail(p,jobs,envs,lines) {
  const mine=p.owner===me.id, admin=me.role==='admin', host=esc(p.slug+'.'+me.domain)
  const working=['building','deploying','stopping','queued'].includes(p.state)
  frame(`<div>${button('nav','← 專案列表','ghost','projects')}</div><div class="between wrap">
    <div class="title"><div class="row"><h1>${esc(p.name)}</h1>${status(p.state)}</div><p>${esc(p.description)}</p></div>
    <div class="actions">${!working&&!p.frozen?button('action',p.state==='stopped'?'啟動':'重新部署','primary',p.state==='stopped'?'start':'deploy'):''}
    ${p.state==='healthy'?button('action','重啟','','restart'):''}${!p.frozen && p.state!=='stopped'?button('action','停止','danger','stop'):''}
    ${button('action',p.frozen?'重試刪除':'刪除','danger','delete')}</div></div>
    ${p.revoked?'<div class="banner">原 GitHub 授權已撤銷，請重新授權後再部署。</div>':''}
    <div class="split"><div class="stack"><section class="panel stack"><div class="between"><h2>最新工作</h2>${status(jobs[0].state)}</div>
    <p>${labels[jobs[0].action]} · <code>${esc(jobs[0].sha.slice(0,10))}</code> · ${date(jobs[0].created)}</p>${logs(lines)}</section>
    <section class="panel stack"><h2>部署紀錄</h2><div class="scroll"><table><tbody>${jobs.map(j=>`<tr><td>${labels[j.action]}<br><time>${date(j.created)}</time></td>
      <td><code>${esc(j.sha.slice(0,7))}</code></td><td>${status(j.state)}</td><td>${button('logs','日誌','ghost',j.id)}</td></tr>`).join('')}</tbody></table></div></section></div>
    <div class="stack"><section class="panel stack"><div class="between"><h2>專案設定</h2>${mine&&!working?button('settings','編輯'):''}</div>
    <dl><dt>網址</dt><dd>${!me.demo&&p.state==='healthy'?`<a href="https://${host}" target="_blank" rel="noopener noreferrer">${host} ↗</a>`:host}</dd>
    ${p.pending?`<dt>待切換</dt><dd>${esc(p.pending)}</dd>`:''}
    <dt>來源</dt><dd>${esc(p.repo)}<br>${esc(p.branch)}</dd><dt>建置</dt><dd>${p.template==='node'?'Node.js':'Static'} · ${p.port} · /${esc(p.root)}</dd>
    <dt>自動部署</dt><dd>${p.auto?'開啟':'關閉'}</dd><dt>試用方案</dt><dd>0.5 vCPU · 512 MB</dd><dt>使用量</dt><dd>尚無資料</dd>
    ${admin?`<dt>擁有者</dt><dd>${esc(p.owner)}</dd>`:''}</dl></section>
    <section class="panel stack"><div class="between"><h2>環境變數</h2>${mine&&!working?button('env','＋ 新增'):''}</div>
    ${envs.map(e=>`<div><code>${esc(e.name)}</code> · ${e.scope==='build'?'建置':'執行'} · ••••••
    ${mine&&!working?`<div>${button('env','更新','ghost',e.name)}${button('remove','移除','ghost danger',e.name)}</div>`:''}</div>`).join('')}
    <small>值只寫入，不回顯。變更會在下次部署生效。</small></section></div></div>`)
  if(working) schedule()
}
function users(rows) {
  frame(`<h1>開發者管理</h1><section class="panel scroll"><table><thead><tr><th>帳號</th><th>狀態</th><th>專案上限</th><th>資格審核</th></tr></thead>
    <tbody>${rows.filter(u=>u.role!=='admin').map(u=>`<tr><td>${esc(u.email)}<br><small>${esc(u.id)}</small></td><td>${status(u.status)}</td>
    <td>${button('quota',u.quota+' 個 · 修改','',u.id)}</td><td><div class="actions">
    ${['active','suspended','revoked'].filter(s=>s!==u.status).map(s=>button('review',({active:'核准',suspended:'停權',revoked:'撤銷'})[s],s==='active'?'primary':'danger',JSON.stringify([u.id,u.email,s]))).join('')}</div></td></tr>`).join('')}</tbody></table></section>`,'users')
}
function audit(rows) {
  frame(`<h1>稽核紀錄</h1><section class="panel scroll"><table><thead><tr><th>時間</th><th>執行者</th><th>操作</th><th>對象</th><th>結果</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${date(r.created)}<br><small>${esc(r.id)}</small></td><td>${esc(r.actor)}</td><td>${esc(r.action)}</td><td>${esc(r.target)}</td><td>${esc(r.result)}</td></tr>`).join('')}</tbody></table></section>`,'audit')
}
function schedule() {
  timer=setTimeout(()=>modal.open||document.hidden||$('#search')?.value||$('[name=state]')?.value?schedule():refresh().catch(e=>notify(e.message)),1800)
}
async function refresh() {
  clearTimeout(timer)
  const n=++generation
  const [page,id]=location.hash.slice(1).split('/')
  if(!info) info=await api('info')
  if(n!==generation) return
  if(info.hasData && page==='data') {
    if(!sessionStorage.getItem('wfd')) return login(true)
    return dataUI.render(id,()=>n===generation)
  }
  if(info.closed || (!me && !sessionStorage.getItem('wf'))) return login()
  me=await api('me')
  if(me.status!=='active') return frame(`<div class="panel empty">${status(me.status)}<h2>${me.status==='pending'?'申請已送出，等待管理員審核':'目前無法使用開發者服務'}</h2>${button('refresh','重新查詢')}</div>`)
  if(n!==generation) return
  if(info.hasData && page==='data-admin' && me.role==='admin') return dataUI.admin(()=>n===generation)
  if(page==='users'||page==='audit') {
    if(me.role!=='admin') return go('projects')
    const rows=await api('admin/'+page)
    if(n===generation) (page==='users'?users:audit)(rows)
  } else if(page==='project'&&/^[a-f0-9-]{36}$/.test(id)) {
    const base='projects/'+id
    const [p,jobs,envs]=await Promise.all([api(base),api(base+'/deployments'),api(base+'/env')]).catch(e=>{
      if(n===generation) go('projects')
      throw e
    })
    const lines=await api('deployments/'+jobs[0].id+'/logs')
    if(n===generation){active=p;detail(p,jobs,envs,lines)}
  } else {
    const rows=await api('projects')
    if(n!==generation) return
    projects=rows
    dashboard()
    if(rows.some(p=>['queued','building','deploying','stopping'].includes(p.state))) schedule()
  }
}
function go(page) {
  history.replaceState(null,'','#'+page)
  return refresh()
}

function basic(p={}) {
  return `${input('name','專案名稱',p.name,'required maxlength="80"')}${input('description','說明（選填）',p.description,'maxlength="300"')}
    <label>子網域<div class="suffix"><input name="slug" value="${esc(p.pending||p.slug)}" required maxlength="63" pattern="[a-z0-9\\-]+" placeholder="my-project">.${esc(me.domain)}</div></label>
    <small id="availability">限小寫英數及連字號</small>
    <label class="check"><input type="checkbox" name="auto" ${p.auto!==0?'checked':''} ${p.linked===false?'disabled':''}>推送至指定分支時自動部署</label>`
}
function domainCheck() {
  const el=$('[name=slug]')
  el.onchange=async()=>{
    const value=el.value, hint=$('#availability')
    if(!value || (modal.querySelector('form').dataset.task==='settings' && value===active.slug)) return
    try {
      const result=await api('domains/availability?slug='+encodeURIComponent(value))
      if(value===el.value) hint.textContent=result.available?'可申請，送出後才會保留':'名稱已被使用或仍在保留期'
    } catch(e) {hint.textContent=e.message}
  }
}
const envFields=k=>`${input('key','變數名稱',k,k?'readonly':'required placeholder="API_KEY"')}
  ${input('value','新值','','type="password" required autocomplete="new-password"')}
  <label>作用階段${select('scope',[['runtime','執行時'],['build','建置時']])}</label>`
async function create() {
  const repos=await api('github/repositories').catch(e=>{notify(e.message); return []})
  dialog('建立專案',`${!me.demo?`<div class="row"><a href="${esc(me.install)}" target="_blank" rel="noopener">安裝 GitHub App ↗</a><a href="/api/github/connect">連結或重新授權</a></div>`:''}
    <label>已授權儲存庫${select('repo',[['','使用核准的公開網址'],...repos.map(r=>[r.name,r.name+(r.private?' · 私有':'')])],repos[0]?.name)}</label>
    <div class="row"> <input aria-label="GitHub 網址" type="url" name="repository" required placeholder="https://github.com/owner/repo">
    ${button('branches','讀取分支')}</div>
    <label>部署分支<select required name="branch"></select></label>
    <div class="grid"><label>建置模板${select('template',[['static','Static 靜態網站'],['node','Node.js']])}</label>
    <label>容器埠<select name="port"><option>80</option></select></label></div>
    ${input('root','根目錄（選填）','','placeholder="例如 frontend，留白使用根目錄"')}
    ${basic()}<details><summary>初始環境變數（選填）</summary><div id="vars" class="form"></div>${button('addVar','＋ 加入變數')}</details>
    <small>試用方案 · 限制存取 · 0.5 vCPU · 512 MB</small>
    <label class="check"><input type="checkbox" required>僅用於低風險測試，不含病人資料</label>`,'create','建立並部署')
  domainCheck()
  const f=modal.querySelector('form').elements
  f.template.onchange=()=>f.port.innerHTML=f.template.value==='node'?'<option>3000</option><option>8080</option>':'<option>80</option>'
  f.repository.oninput=()=>f.branch.replaceChildren()
  f.repo.onchange=()=>{
    f.repository.value=f.repo.value?'https://github.com/'+f.repo.value:''
    f.branch.replaceChildren()
    if(f.repo.value) branches().catch(e=>notify(e.message))
  }
  f.repo.onchange()
}
async function branches() {
  const f=modal.querySelector('form').elements, url=f.repository.value
  f.branch.replaceChildren()
  const repo=await api('github/repositories?url='+encodeURIComponent(url))
  if(f.repository.value!==url) return
  f.branch.innerHTML=repo.branches.map(b=>`<option ${b.name===repo.branch?'selected':''}>${esc(b.name)}</option>`).join('')
  f.auto.disabled=!repo.installation
  f.auto.checked=!!repo.installation
  if(!repo.installation) $('#availability').textContent='公開網址模式僅支援手動部署'
}
// Keep enrollment material in the current page only. No online QR service.
async function setupAuthenticator(panel,raw,remaining) {
  const canvas=panel.querySelector('canvas')
  const manual=panel.querySelector('details')
  const hint=panel.querySelector('p')
  const secret=raw.replace(/\s/g,'').replace(/=+$/,'').toUpperCase()
  manual.querySelector('code').textContent=raw
  const expire=()=>{
    if(!panel.isConnected) return
    login()
    notify('驗證器設定已逾時，請重新登入。')
  }
  clearTimeout(setupTimer)
  setupTimer=setTimeout(expire,Math.max(0,Math.min(300000,remaining)))
  try {
    if(!/^[A-Z2-7]{16,256}$/.test(secret)) throw Error()
    const {default:qrcode}=await import('/totp-qr.js')
    if(!panel.isConnected) return
    const qr=qrcode(0,'M')
    qr.addData('otpauth://totp/WF%20Launch:Admin?secret='+secret+'&issuer=WF%20Launch&algorithm=SHA1&digits=6&period=30','Byte')
    qr.make()
    const n=qr.getModuleCount(), scale=6, margin=4
    canvas.width=canvas.height=(n+margin*2)*scale
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle='#000'
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
      if(qr.isDark(y,x)) ctx.fillRect((x+margin)*scale,(y+margin)*scale,scale,scale)
    }
    canvas.hidden=false
  } catch {
    hint.textContent='無法顯示 QR Code，請使用下方金鑰手動設定。'
    manual.open=true
  }
}
window.addEventListener('pagehide',()=>{
  if($('#totp-setup')) login()
})
async function signin(data) {
  const started=Date.now()
  const r=await api('login','POST',data)
  if(r.next) {
    const box=$('.box')
    if(!box) return
    const setup=!!r.secret
    box.innerHTML=`<div class="eyebrow">WF Launch</div><h1>${r.next==='enroll'?'設定雙重驗證':setup?'掃描 QR Code':'驗證身分'}</h1>
    <form class="form" data-task="login"><input type="hidden" name="step" value="${esc(r.next)}">
    ${r.next==='enroll'?`<p>首次登入需要在這個 Supabase 帳號新增驗證器，也會影響使用相同帳號的其他服務。請先準備好手機上的驗證器 App。</p>
    ${submit('同意並建立驗證器')}`:` ${setup?`<div id="totp-setup">
      <p>開啟手機驗證器 App，點「＋」選擇「掃描 QR Code」，再輸入 WF Launch 的六位數代碼。</p>
      <canvas hidden role="img" aria-label="WF Launch 驗證器設定 QR Code"></canvas>
      <details><summary>無法掃描？手動輸入金鑰</summary>
        <small>帳號填 WF Launch，類型選「以時間為準」。</small>
        <code class="mono" dir="ltr"></code>
      </details>
      <small>QR Code 和金鑰僅供本人設定，請勿分享或截圖傳送。</small>
    </div>`:''}
    ${input('mfa','驗證器的六位數代碼','','required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"')}
    ${submit('驗證並登入')}`}
    ${button('back-login','返回登入','ghost')}</form><small>請於五分鐘內完成。</small>`
    if(setup) await setupAuthenticator($('#totp-setup'),r.secret,(r.expiresIn??300000)-(Date.now()-started))
    return
  }
  if(r.sent) {
    $('#codes').hidden=false
    $('#codes').innerHTML=input('code','信箱驗證碼','','required inputmode="numeric" autocomplete="one-time-code"')+
      input('mfa','多因素驗證碼（管理員必填）','','inputmode="numeric"')
    $('button[type=submit]').textContent='驗證並登入'
    return notify('請查看信箱取得驗證碼')
  }
  clearTimeout(setupTimer)
  $('#totp-setup')?.remove()
  sessionStorage.setItem('wf','1')
  return go('projects')
}
async function click(action,value,el) {
  if(action.startsWith('data-')) return dataUI.click(action,value,el)
  switch(action) {
    case 'back-login': return login()
    case 'login': return signin({account:value})
    case 'logout':
      await api('logout','POST')
      sessionStorage.removeItem('wf')
      me=active=null
      projects=[]
      return go('projects')
    case 'nav': return go(value)
    case 'refresh': return refresh()
    case 'project': return go('project/'+value)
    case 'new': return create()
    case 'branches': return branches()
    case 'addVar': return $('#vars').insertAdjacentHTML('beforeend',`<fieldset class="form">${envFields('')}${button('dropVar','移除')}</fieldset>`)
    case 'dropVar': return el.closest('fieldset').remove()
    case 'close': return modal.close()
    case 'logs': return dialog('工作日誌',logs(await api('deployments/'+value+'/logs')),'')
    case 'settings': dialog('編輯專案',basic(active),'settings'); return domainCheck()
    case 'env': return dialog('寫入環境變數',envFields(value),'env')
    case 'remove':
      if(!confirm('移除 '+value+'？下次部署生效。')) return
      await api(path()+'/env/'+value,'DELETE')
      break
    case 'action': {
      const p=active
      if(value==='delete'||value==='stop'||me.role==='admin') {
        const verified=prompt('確認「'+labels[value]+'」？請輸入子網域 '+p.slug)
        if(verified===null) return
        if(verified!==p.slug) throw Error('子網域不符')
      }
      await api(path()+(value==='delete'?'':'/'+value),value==='delete'?'DELETE':'POST',{confirm:p.slug})
      break
    }
    case 'review': {
      const [id,email,status]=JSON.parse(value)
      if(!confirm('確認將 '+email+' 設為「'+labels[status]+'」？'+(status==='active'?'':'所有專案將排隊停止。'))) return
      await api('admin/users/'+id,'PATCH',{status,confirm:email})
      break
    }
    case 'quota': {
      const v=prompt('設定專案上限（0–10）')
      if(!v?.trim()) return
      await api('admin/users/'+value+'/quota','PUT',{quota:Number(v)})
      break
    }
    case 'pause':
      if(!confirm(me.paused?'確定恢復部署？':'確定暫停所有新部署？')) return
      await api('admin/pause','PUT',{paused:!me.paused})
      break
  }
  return refresh()
}
async function save(form) {
  const data=Object.fromEntries(new FormData(form)), task=form.dataset.task
  if(task?.startsWith('data-')) return dataUI.save(task,data,form)
  if(task==='login') return signin(data)
  if(task==='create') {
    const {repo,key,value,scope,...rest}=data
    const variables=[...form.querySelectorAll('fieldset')].map(f=>Object.fromEntries([...f.elements].filter(x=>x.name).map(x=>[x.name,x.value])))
    const r=await api('projects','POST',{...rest,port:Number(rest.port),auto:!!rest.auto,purpose:'test',variables})
    modal.close()
    return go('project/'+r.project)
  }
  if(task==='settings') await api(path(),'PATCH',{...data,auto:!!data.auto})
  if(task==='env') await api(path()+'/env','PUT',data)
  modal.close()
  await refresh()
  notify(task==='env'?'已寫入，重新部署後生效':'已更新設定')
}
async function run(el,fn) {
  el.disabled=true
  try {await fn()} catch(e) { notify(e.message) } finally {el.disabled=false}
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-do]')
  if(btn) run(btn,()=>click(btn.dataset.do,btn.dataset.value,btn))
})
document.addEventListener('submit',e=>{
  e.preventDefault()
  run(e.submitter||e.target,()=>save(e.target))
})
window.addEventListener('hashchange',()=>refresh().catch(e=>notify(e.message)))
refresh().catch(e=>notify(e.message))

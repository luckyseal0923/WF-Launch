const types=[['text','文字'],['integer','整數'],['number','數值'],['date','日期'],['boolean','是非']]
const states=[['todo','待處理'],['doing','進行中'],['done','已完成']]
const names={title:'標題',notes:'說明',status:'狀態'}
export function workspace({$,root,modal,esc,input,select,button,submit,api,dialog,frame,go,notify,brand,refresh}) {
  let profile,table,rows=[],offset=0,editing,code,accounts=[]
  const endpoint=()=> 'data/tables/'+table.id+'/rows'
  const caption=c=>table.id==='starter'?names[c.name]:c.name
  function signIn(){
    return `<p class="muted">使用管理員開通的 supabase-learning 帳號。</p>
      <form class="form" data-task="data-login">
      ${input('email','電子信箱','','required autocomplete="username" type="email"')}
      ${input('password','密碼','','required autocomplete="current-password" type="password" maxlength="512"')}
      ${submit('進入工作台 →')}</form>`
  }
  async function admin(current) {
    const users=await api('admin/data/users')
    if(!current()) return
    accounts=users
    frame(`<div class="wfd-tool"><div><small class="eyebrow">supabase-learning</small><h1>WF Data｜資料工作台</h1></div>
      <div class="actions">${button('data-link','複製開發者入口')}${button('data-account','開通帳號','primary')}</div></div>
      <section class="panel stack"><h2>資料工作台帳號 · ${users.length}</h2>
      <p>此處管理獨立的資料庫帳號。停用會立即停止資料存取，保留既有資料。部署權限請至「開發者」管理。</p>
      ${users.length?`<div class="wfd-wrap"><table><thead><tr><th>姓名</th><th>電子信箱</th><th>狀態</th><th>最近登入</th><th>操作</th></tr></thead>
      <tbody>${users.map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${u.paused?'已停用':'使用中'}</td>
      <td>${u.last?esc(new Date(u.last).toLocaleString('zh-TW')):'尚未登入'}</td><td>${button('data-toggle',u.paused?'恢復':'停用','',u.id)}</td></tr>`).join('')}</tbody></table></div>`:
      '<p class="muted">目前沒有開發者帳號。點選「開通帳號」即可新增。</p>'}</section>`,'data-admin')
  }
  function example(p,t) {
    return `import { createClient } from '@supabase/supabase-js'

const client = createClient(${JSON.stringify(p.url)}, ${JSON.stringify(p.key)})

// 從登入表單取得帳密，請勿把密碼寫在程式中
export async function loadRows(email, password) {
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  const result = await client.from(${JSON.stringify(t.api_name)})
    .select('*').order('created_at', { ascending: false }).limit(25)
  if (result.error) throw result.error
  return result.data
}`
  }
  function connection() {
    code=example(profile,table)
    return `<section class="panel stack"><div class="wfd-tool"><h2>網站串接 · ${esc(table.name)}</h2>${button('data-copy','複製程式碼','primary','code')}</div>
      <p>先安裝 <code>npm install @supabase/supabase-js</code>。公開金鑰只用來辨識服務，仍須以開發者帳號登入才能讀寫自己的資料。</p>
      ${[['url','Supabase URL',profile.url],['key','公開金鑰（anon）',profile.key],['table','API 表名',table.api_name]].map(([id,title,v])=>
      `<div><div class="wfd-tool"><b>${title}</b>${button('data-copy','複製','ghost',id)}</div><code class="wfd-clip">${esc(v)}</code></div>`).join('')}
      <pre class="wfd-code">${esc(code)}</pre><small>避免將開發者帳密交給網站訪客或上傳 GitHub。多使用者網站需要另外設計個人權限。</small></section>`
  }
  const cell=(r,c)=>{
    const value=r[c.name]
    if(value==null) return '—'
    if(table.id==='starter'&&c.name==='status') return Object.fromEntries(states)[value]||'—'
    return esc(typeof value==='boolean'?(value?'是':'否'):value)
  }
  function records(more) {
    return `<section class="panel stack"><div class="wfd-tool"><h2>${esc(table.name)}</h2>
      <div class="actions">${button('refresh','重新整理')}${button('data-add','新增資料','primary')}</div></div>
      <div class="wfd-wrap"><table><thead><tr>${table.columns.map(c=>`<th>${esc(caption(c))} · ${Object.fromEntries(types)[c.type]}</th>`).join('')}<th>操作</th></tr></thead>
      <tbody>${rows.map(r=>`<tr>${table.columns.map(c=>`<td>${cell(r,c)}</td>`).join('')}<td><div class="actions">${button('data-edit','編輯','',r.id)}${button('data-delete','刪除','ghost',r.id)}</div></td></tr>`).join('')}</tbody></table></div>
      ${!rows.length?'<p class="muted">這一頁沒有資料。可新增一筆測試資料。</p>':''}
      <div class="wfd-tool"><small>第 ${1+offset/25} 頁　每頁 25 筆</small><div class="actions">${offset?button('data-prev','上一頁'):''}${more?button('data-next','下一頁'):''}</div></div>
      </section>`
  }
  async function render(id,current) {
    const [,,view,skip]=location.hash.split('/')
    const p=await api('data/me')
    if(!current()) return
    const t=p.tables.find(x=>x.id===id)||p.tables[0]
    if(id && id!==t.id) return go('data')
    const start=/^\d{1,6}$/.test(skip)&&Number(skip)%25===0?Number(skip):0
    const connect=view==='connect'
    let result
    try {result=connect?{rows:[]}:await api('data/tables/'+t.id+'/rows?offset='+start)}
    catch(error) {
      if(current() && sessionStorage.getItem('wfd')) {
        root.innerHTML=`<div class="shell stack"><h1>WF Data｜資料工作台</h1><p>${esc(error.message)}</p><div class="actions">${button('refresh','重新整理','primary')}${button('nav','回到範例清單','','data')}${button('data-logout','登出')}</div></div>`
      }
      throw error
    }
    if(!current()) return
    profile=p
    table=t
    offset=start
    rows=result.rows
    root.innerHTML=`<header><nav>${brand}<div class="identity"><span>${esc(p.email)}</span>${button('data-logout','登出','ghost')}</div></nav></header>
      <div class="shell stack"><div class="wfd-tool"><div><small class="eyebrow">supabase-learning</small><h1>WF Data｜資料工作台</h1></div>
      <div class="actions">${button('nav','瀏覽資料',connect?'':'primary','data/'+t.id)}${button('nav','網站串接',connect?'primary':'','data/'+t.id+'/connect')}</div></div>
      <div class="banner">僅限開發測試。請使用虛構資料，勿輸入病歷、個資或正式服務密鑰。</div>
      <div class="wfd-grid"><aside class="panel"><b>我的資料表 · ${p.tables.length-1}/10</b>
      ${p.tables.map(x=>button('nav',esc(x.name),x.id===t.id?'primary':'','data/'+x.id+(connect?'/connect':''))).join('')}
      ${p.tables.length<=10?button('data-new','＋ 建立資料表'):''}</aside>
      ${connect?connection():records(result.more)}</div></div>`
  }
  const identifier='required pattern="[a-z][a-z0-9_]{0,39}" maxlength="40"'
  const field=()=>`<fieldset class="wfd-field">${input('col','欄位名稱','',identifier)}<label>類型${select('type',types,'text')}</label>${button('data-drop','移除')}</fieldset>`
  function rowEditor(r) {
    editing=r?.id
    const content=table.columns.map(c=>{
      const name='v_'+c.name,v=r?.[c.name]??'',title=esc(caption(c))
      if(table.id==='starter') {
        if(c.name==='status') return `<label>狀態${select(name,states,v||'todo')}</label>`
        return input(name,title,v,c.name==='title'?'required maxlength="100"':'maxlength="1000"')
      }
      if(c.type==='boolean') return `<label>${title}${select(name,[['','未填'],['true','是'],['false','否']],String(v))}</label>`
      return input(name,title,v,({text:'maxlength="2000"',integer:'type="number" step="1"',number:'type="number" step="any"',date:'type="date"'})[c.type])
    }).join('')
    dialog(r?'編輯資料':'新增資料',content,'data-row')
  }
  async function click(action,value,el) {
    switch(action){
      case 'data-link':
        await navigator.clipboard.writeText(location.origin+'/#data')
        return notify('已複製開發者入口')
      case 'data-copy':
        await navigator.clipboard.writeText(({code,url:profile.url,key:profile.key,table:table.api_name})[value])
        return notify('已複製')
      case 'data-account':
        return dialog('開通 WF Data 帳號',input('name','顯示名稱','','required maxlength="60"')+
          input('email','開發者信箱','','required type="email" autocomplete="off"')+
          input('password','初始密碼','','required minlength="12" type="password" autocomplete="new-password"')+
          '<small>請先核對使用者身分。系統不會寄信驗證，密碼至少 12 字元，請透過安全管道交付。</small>','data-account','開通帳號')
      case 'data-toggle': {
        const user=accounts.find(x=>x.id===value)
        if(!confirm('確定'+(user.paused?'恢復':'停用')+' '+user.email+' 的 WF Data 帳號？')) return
        await api('admin/data/users/'+user.id,'PATCH',{paused:!user.paused,confirm:user.email})
        return refresh()
      }
      case 'data-logout':
        await api('data/logout','POST')
        sessionStorage.removeItem('wfd')
        profile=table=code=null
        rows=[]
        return go('data')
      case 'data-new':
        return dialog('建立資料表',input('name','表名','',identifier)+
          '<small>表名和欄位請用小寫英文開頭，可加數字、底線。建立後無法在此修改結構或刪表。</small><div class="form" id="wfd-fields">'+field()+'</div>'+
          button('data-field','＋ 加入欄位（最多 12 個）'),'data-create','建立')
      case 'data-field':
        if($('#wfd-fields').children.length>=12) return notify('最多 12 個欄位')
        return $('#wfd-fields').insertAdjacentHTML('beforeend',field())
      case 'data-drop':
        if($('#wfd-fields').children.length===1) return notify('請保留至少一個欄位')
        return el.closest('fieldset').remove()
      case 'data-next': case 'data-prev':
        return go('data/'+table.id+'/rows/'+(offset+(action==='data-next'?25:-25)))
      case 'data-add': return rowEditor()
      case 'data-edit': return rowEditor(rows.find(r=>r.id===value))
      case 'data-delete':
        if(!confirm('確定刪除此筆資料？刪除後無法復原。')) return
        await api(endpoint()+'/'+value,'DELETE')
        return offset && rows.length===1?go('data/'+table.id+'/rows/'+(offset-25)):refresh()
    }
  }
  async function save(task,data,form) {
    if(task==='data-login'){
      await api('data/login','POST',data)
      sessionStorage.setItem('wfd','1')
      form.reset()
      return go('data')
    }
    if(task==='data-account') await api('admin/data/users','POST',data)
    if(task==='data-create'){
      const columns=Array.from(form.querySelectorAll('fieldset'),f=>({name:f.elements.col.value,type:f.elements.type.value}))
      const t=await api('data/tables','POST',{name:data.name,columns})
      modal.close()
      notify('資料表已建立。若同步中，請稍後重新整理。')
      return go('data/'+t.id)
    }
    if(task==='data-row'){
      const row=Object.fromEntries(table.columns.map(c=>{
        const v=data['v_'+c.name]
        return [c.name, v==='' && table.id!=='starter'?null:c.type==='boolean'?v==='true':['integer','number'].includes(c.type)?Number(v):v]
      }))
      await api(endpoint()+(editing?'/'+editing:''),editing?'PATCH':'POST',row)
      if(!editing && offset) {modal.close();return go('data/'+table.id)}
    }
    modal.close()
    return refresh()
  }
  return {signIn,admin,render,click,save}
}

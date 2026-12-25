import {check,fields,label,token,hash,Problem} from '../../packages/policy.mjs'
import {definition,validateRow} from './schema.mjs'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const initial={id:'starter',name:'範例清單',api_name:'wf_data_items',columns:[
  {name:'title',type:'text'},{name:'notes',type:'text'},{name:'status',type:'text'}
]}
const managed=u=>u?.app_metadata?.wf_data_role==='developer' && !u.deleted_at
const paused=u=>Date.parse(u.banned_until)>Date.now()
const safeUser=u=>({id:u.id,email:u.email,name:u.app_metadata.wf_data_name||u.email,paused:paused(u),created:u.created_at,last:u.last_sign_in_at})
export function dataService(env,request=fetch) {
  const {DATA_ORIGIN:origin,DATA_PUBLIC_KEY:publicKey,DATA_SERVER_KEY:serverKey}=env
  check(origin==='https://supabase-learning.wfhai.org' && publicKey && serverKey && serverKey!==publicKey,'未設定開發者後端')
  for(const [key,role] of [[publicKey,'anon'],[serverKey,'service_role']]) {
    const body=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString())
    check(body.role===role,'後端憑證類型不符')
  }
  // Only explicit account management and validated DDL use service credentials.
  async function call(path,method='GET',body,access,admin=false) {
    const key=admin?serverKey:publicKey
    const headers={apikey:key,Authorization:'Bearer '+(access||key),'Content-Type':'application/json'}
    if(path.startsWith('/rest/') && method!=='GET') headers.Prefer='return=representation'
    let response
    try {
      response=await request(origin+path,{method,headers,body:body?JSON.stringify(body):undefined,
        redirect:'error',signal:AbortSignal.timeout(10000)})
    } catch { throw new Problem('開發者後端連線逾時',503) }
    const value=response.status===204?null:await response.json().catch(()=>null)
    if(!response.ok) {
      const code=value?.code||value?.error_code
      if(code==='23505') throw new Problem('這個名稱已在使用中',409)
      if(code==='P0001') throw new Problem('每位開發者最多建立 10 張資料表',409)
      if(response.status===422) throw new Problem('無法開通，請檢查信箱是否重複或密碼是否符合規則',422)
      if(response.status===401 || path.includes('/token?')) throw new Problem('請確認帳號、密碼或重新登入',401)
      if(response.status===403 || code==='42501') throw new Problem('目前沒有操作權限',403)
      if(code==='PGRST205') throw new Problem('新表正在同步，請稍後重新整理',503)
      throw new Problem('操作未完成，請檢查欄位與服務狀態',response.status>=500?503:400)
    }
    return value
  }
  const privileged=(path,method,body)=>call(path,method,body,undefined,true)
  const sessions=new Map()
  function purge(id) {
    for(const [k,v] of sessions) if(v.id===id||v.expiry<Date.now()) sessions.delete(k)
  }
  async function manage(method,id,b) {
    const path='/auth/v1/admin/users'
    if(!id && method==='GET') {
      const list=[]
      for(let page=1;page<=50;page++) {
        const result=await privileged(path+'?per_page=100&page='+page)
        list.push(...result.users.filter(managed).map(safeUser))
        if(result.users.length<100) break
      }
      return list
    }
    if(!id && method==='POST') {
      fields(b,'name email password')
      const name=label(b.name,60),email=label(b.email,254).toLowerCase()
      check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'請輸入有效電子信箱')
      check(typeof b.password==='string' && b.password.trim().length>=12 && Buffer.byteLength(b.password)<=72,'密碼至少 12 字元，最多 72 個位元組')
      const created=await privileged(path,'POST',{email,password:b.password,email_confirm:true,
        app_metadata:{wf_data_role:'developer',wf_data_name:name}})
      check(managed(created),'帳號狀態未確認',502)
      return safeUser(created)
    }
    check(uuid.test(id)&&method==='PATCH','找不到帳號',404)
    fields(b,'paused confirm')
    const user=await privileged(path+'/'+id)
    check(managed(user)&& user.id===id && b.confirm===user.email && typeof b.paused==='boolean','請確認指定開發者',403)
    const next=await privileged(path+'/'+id,'PUT',{ban_duration:b.paused?'876000h':'none'})
    purge(id)
    check(paused(next)===b.paused,'帳號狀態未更新',502)
    return safeUser(next)
  }
  return async function handle({route,method,body:b={},sid,offset=0,admin=false}) {
    const [area,id,sub,row,...others]=route.split('/')
    check(!others.length,'無效路徑',404)
    if(admin) {
      check(area==='users'&&!sub&&!row,'未授權的管理操作',403)
      return manage(method,id,b)
    }
    if(route==='login' && method==='POST') {
      fields(b,'email password')
      check(typeof b.email==='string' && typeof b.password==='string' && b.email.length<=254 && b.password.length<=512)
      const v=await call('/auth/v1/token?grant_type=password','POST',{email:b.email.trim().toLowerCase(),password:b.password})
      check(v.access_token && managed(v.user) && !paused(v.user) && v.user.email_confirmed_at,'請使用已開通的 WF Data 開發者帳號',403)
      const key=token()
      purge()
      sessions.delete(hash(sid||''))
      sessions.set(hash(key),{id:v.user.id,jwt:v.access_token,expiry:Date.now()+Math.min(3600,Number(v.expires_in)||300)*1000})
      return {ticket:key}
    }
    const k=hash(sid||'')
    if(route==='logout' && method==='POST') {sessions.delete(k);return {ok:true}}
    const s=sessions.get(k)
    check(s && s.expiry>Date.now(),'請重新登入 WF Data',401)
    const current=await call('/auth/v1/user','GET',null,s.jwt)
    check(managed(current) && s.id===current.id && !paused(current),'帳號未啟用',401)
    const rest=(p,m,b)=>call('/rest/v1/'+p,m,b,s.jwt)
    const inventory=async()=>[initial,...await rest('wf_data_tables?select=id,name,api_name,columns,created_at&order=created_at.desc')]
    if(route==='me' && method==='GET') return {email:current.email,name:current.app_metadata.wf_data_name,
      tables:await inventory(),url:origin,key:publicKey}
    check(area==='tables','找不到資料表',404)
    if(!id && method==='POST') {
      definition(b)
      const created=await privileged('/rest/v1/rpc/wf_data_create_table','POST',{
        p_owner:s.id,p_name:b.name,p_columns:b.columns.map(({name,type})=>({name,type}))})
      return {id:created.id}
    }
    check(sub==='rows' && (id==='starter'||uuid.test(id)) && (!row||uuid.test(row)),'無效資料表或資料列',404)
    const table=(await inventory()).find(t=>t.id===id)
    check(table && (id==='starter'||/^wf_rows_[a-f0-9]{32}$/.test(table.api_name)),'找不到資料表',404)
    const name=table.api_name
    if(!row && method==='GET') {
      check(Number.isSafeInteger(offset)&&offset>=0&&offset<=1000000)
      const rows=await rest(name+'?select=id,created_at,'+table.columns.map(c=>c.name).join(',')+
        '&order=created_at.desc,id.desc&limit=26&offset='+offset)
      return {rows:rows.slice(0,25),more:rows.length>25}
    }
    check((row&&['DELETE','PATCH'].includes(method))||(!row&&method==='POST'),'不支援這個操作',405)
    if(method!=='DELETE') validateRow(table,b)
    const rows=await rest(name+(row?'?id=eq.'+row:''),method,method==='DELETE'?undefined:b)
    check(rows?.length===1,'資料已異動，請重新整理',409)
    return {ok:true}
  }
}

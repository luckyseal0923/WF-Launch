import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {dataRequest} from '../apps/web/data.mjs'
import {portal} from '../apps/web/api.mjs'
import {definition,validateRow} from '../apps/data/schema.mjs'
import {dataService} from '../apps/data/service.mjs'
import {workspace} from '../apps/web/public/data.js'

const key=role=>'test.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.test'
const env={DATA_ORIGIN:'https://supabase-learning.wfhai.org',DATA_PUBLIC_KEY:key('anon'),
  DATA_SERVER_KEY:key('service_role'),DATA_BRIDGE_KEY:'Z'.repeat(64)}
const cfg={env,origin:'https://launch.wfhai.org',portalOnly:true,admin:'platform-admin'}
const developer={id:randomUUID(),email:'dev@example.invalid',email_confirmed_at:'2026-01-01',app_metadata:{wf_data_role:'developer'}}
const table={id:randomUUID(),api_name:'wf_rows_'+randomUUID().replaceAll('-',''),name:'demo',columns:[{name:'note',type:'text'}]}
const login={route:'login',method:'POST',body:{email:developer.email,password:'test-only'}}
test('reject control host, swapped key types, system columns and malformed values',()=>{
  assert.throws(()=>dataService({...env,DATA_ORIGIN:'https://wrong.example.invalid'}))
  assert.throws(()=>dataService({...env,DATA_PUBLIC_KEY:key('authenticated')}))
  definition(tableDefinition())
  for(const name of ['id','owner_id','demo;','ctid','constructor']) {
    assert.throws(()=>definition({...tableDefinition(),columns:[{name,type:'text'}]}))
  }
  assert.throws(()=>definition({name:'tasks',columns:Array(13).fill(table.columns[0])}))
  assert.throws(()=>validateRow(table,{owner_id:developer.id}))
  assert.throws(()=>validateRow({columns:[{name:'day',type:'date'}]},{day:'2026-02-29'}))
  validateRow({columns:[{name:'day',type:'date'}]},{day:'2024-02-29'})
})
function tableDefinition(){return {name:table.name,columns:table.columns}}

test('developer data uses caller JWT, server key limited to management and controlled creation',async()=>{
  const calls=[]
  const service=dataService(env,async(url,{method,headers,body})=>{
    const path=url.slice(env.DATA_ORIGIN.length)
    calls.push({path,method,headers})
    if(path.includes('/token?')) return Response.json({access_token:'developer-token',user:developer})
    if(path.startsWith('/rest/v1/rpc/')) {
      assert.equal(JSON.parse(body).p_owner,developer.id)
      assert.equal(headers.apikey,env.DATA_SERVER_KEY)
      return Response.json(table)
    }
    assert.equal(headers.Authorization,'Bearer developer-token')
    assert.equal(headers.apikey,env.DATA_PUBLIC_KEY)
    if(path==='/auth/v1/user') return Response.json(developer)
    if(path.startsWith('/rest/v1/wf_data_tables?')) return Response.json([table])
    if(path.startsWith('/rest/v1/'+table.api_name)) return Response.json(method==='GET'?Array(26).fill({note:'mine'}):[{}])
    throw Error('unexpected request')
  })
  const {ticket:sid}=await service(login)
  const get=route=>service({route,method:'GET',sid})
  const me=await get('me')
  assert.equal(me.key,env.DATA_PUBLIC_KEY)
  assert.equal(JSON.stringify(me).includes(env.DATA_SERVER_KEY),false)
  assert.equal(JSON.stringify(me).includes('developer-token'),false)
  await assert.rejects(get('users'))
  await assert.rejects(get('tables/'+randomUUID()+'/rows'))
  const route='tables/'+table.id+'/rows'
  const page=await get(route)
  assert.equal(page.rows.length,25)
  assert.equal(page.more,true)
  await assert.rejects(service({sid,method:'POST',route,body:{owner_id:randomUUID()}}))
  await service({sid,method:'POST',route,body:{note:'hello'}})
  await service({sid,method:'PATCH',route:route+'/'+randomUUID(),body:{note:'edited'}})
  await service({sid,method:'DELETE',route:route+'/'+randomUUID()})
  await service({sid,method:'POST',route:'tables',body:tableDefinition()})
  assert.equal(calls.filter(c=>c.headers.apikey===env.DATA_SERVER_KEY).length,1)
  await service({sid,method:'POST',route:'logout'})
  await assert.rejects(get('me'),{status:401})
})

test('admin list filters unrelated users, suspension needs exact email and invalidates session',async()=>{
  let count=0
  const service=dataService(env,async(url,{method,headers})=>{
    if(url.includes('/token?')) return Response.json({user:developer,access_token:'user'})
    assert.equal(headers.apikey,env.DATA_SERVER_KEY)
    if(url.includes('?per_page')) return Response.json({users:[developer,{id:randomUUID()}]})
    if(method==='PUT') {count++;return Response.json({...developer,banned_until:'2199-01-01'})}
    return Response.json(developer)
  })
  const {ticket:sid}=await service(login)
  assert.equal((await service({route:'users',admin:true,method:'GET'})).length,1)
  const pause=confirm=>service({route:'users/'+developer.id,method:'PATCH',admin:true,body:{confirm,paused:true}})
  await assert.rejects(pause('wrong@example.invalid'))
  assert.equal(count,0)
  await pause(developer.email)
  assert.equal(count,1)
  await assert.rejects(service({route:'me',sid,method:'GET'}),{status:401})
  await assert.rejects(dataService(env,async()=>Response.json({access_token:'test',user:{...developer,app_metadata:{}}}))(login),{status:403})
})

test('proxy protects admin endpoints and never returns tickets in JSON',async()=>{
  const db={tx:fn=>fn({one:async()=>({id:'dev',role:'developer',status:'active'})})}
  const handle=portal(db,cfg,{})
  const run=(url,method='GET')=>handle({url,method,headers:{}},Buffer.from('{}'),{})
  await assert.rejects(run('/api/admin/data/users'),{status:403})
  await assert.rejects(run('/api/data/login','POST'),{status:403})
  await assert.rejects(run('/api/projects','POST'),{status:403})
  const url=new URL('/api/data/login',cfg.origin)
  const req={headers:{},method:'POST'}
  let cookie
  const result=await dataRequest(cfg,url,req,{setHeader:(_,v)=>cookie=v},{admin:true},false,async(host,opt)=>{
    assert.equal(host,'http://wfdata:3200/')
    assert.equal(JSON.parse(opt.body).admin,false)
    return Response.json({ticket:'d'.repeat(64)})
  })
  assert.deepEqual(result,{ok:true})
  assert.match(cookie,/^__Host-wfd=.*HttpOnly; Secure; SameSite=Strict/)
  await assert.rejects(dataRequest(cfg,new URL('/api/data/users',cfg.origin),req,{},{}),{status:404})
})

test('developer UI escapes text, renders scoped JS examples and admin account list',async()=>{
  globalThis.location={hash:'#data/'+table.id}
  const root={}
  let panel,lastPath
  const ui=workspace({root,brand:'WF Launch',button:()=>'',esc:s=>String(s).replaceAll('<','&lt;'),
    frame:html=>panel=html,api:async path=>(lastPath=path)==='admin/data/users'?[developer]:path==='data/me'?
    {email:developer.email,tables:[table],url:env.DATA_ORIGIN,key:env.DATA_PUBLIC_KEY}:{rows:[{note:'<script>'}]}})
  await ui.render(table.id,()=>true)
  assert.match(root.innerHTML,/&lt;script>/)
  location.hash='#data/'+table.id+'/rows/25'
  await ui.render(table.id,()=>true)
  assert.equal(lastPath,'data/tables/'+table.id+'/rows?offset=25')
  location.hash='#data/'+table.id+'/connect'
  await ui.render(table.id,()=>true)
  assert.ok(root.innerHTML.includes(table.api_name))
  assert.ok(!root.innerHTML.includes(env.DATA_SERVER_KEY))
  await ui.admin(()=>true)
  assert.ok(panel.includes(developer.email))
  delete globalThis.location
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID,createHmac } from 'node:crypto'
import { once } from 'node:events'
import { database } from '../packages/database/index.mjs'
import { config, Problem, project } from '../packages/policy.mjs'
import { server } from '../apps/web/server.mjs'
import { tick } from '../apps/worker/index.mjs'
import { simulator, coolify } from '../packages/coolify.mjs'

const sample={name:'Course',repository:'https://github.com/wf-demo/atlas-web',branch:'main',
  template:'static',slug:'course',purpose:'test'}
async function fixture(t) {
  const pg=process.env.TEST_DATABASE_URL
  const db=await database(pg||':memory:')
  if(pg) {
    // Only a disposable local CI database is allowed.
    const url=new URL(pg)
    assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/wf_ci')
    await db.migrate()
    await db.tx(q=>q.all('TRUNCATE profiles,webhook_deliveries,audit_events CASCADE'))
  }
  const c=config({},true)
  const app=server(db,c)
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  c.origin='http://127.0.0.1:'+app.address().port
  t.after(async()=>{app.close();await db.close()})
  async function client(account) {
    let cookie=''
    async function api(path,method='GET',body={},status=200,extra={}) {
      const r=await fetch(c.origin+'/api/'+path,{method,
        headers:{cookie,origin:c.origin,'X-WF-Request':'1','Content-Type':'application/json','Idempotency-Key':randomUUID(),...extra},
        body:method==='GET'?undefined:JSON.stringify(body)})
      if(r.headers.has('set-cookie')) cookie=r.headers.get('set-cookie').split(';')[0]
      const data=await r.json()
      assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(data))
      return data
    }
    if(account) await api('login','POST',{account})
    return api
  }
  const a=await client('developer'), b=await client('other'), admin=await client('admin')
  const create=(opts={},api=a,code=202,headers={})=>api('projects','POST',{...sample,...opts},code,headers)
  const run=(provider=simulator(0))=>tick(db,c,provider)
  return {db,c,client,a,b,admin,create,run}
}

test('reject arbitrary deployment configuration and reserved names',()=>{
  for(const bad of [{slug:'api'},{slug:'launch'},{slug:'-test'},{slug:'a.b'},{root:'../etc'},
    {root:'/etc'},{port:22},{auto:'true'},{template:'dockerfile'},{server_uuid:'server'},
    {repository:'https://github.com/x/..'},{repository:'https://github.com.evil/t/r'},
    {access:'public'},{variables:[{key:'PATH',value:'a',scope:'runtime'}]}]) {
    assert.throws(()=>project({...sample,...bad},config({},true)),Problem)
  }
})
test('AC02: approval, CSRF, revocation and logout are server enforced',async t=>{
  const {client,admin,create,a}=await fixture(t)
  const pending=await client('pending')
  await create({},pending,403)
  await create({},a,403,{origin:'https://elsewhere.test'})
  await a('admin/users','GET',{},403)
  await admin('admin/users/pending','PATCH',{status:'active',confirm:'pending@example.test'})
  await create({},pending)
  await admin('admin/users/pending','PATCH',{status:'suspended',confirm:'pending@example.test'})
  await pending('projects','GET',{},401)
  assert.ok((await admin('admin/audit')).some(r=>r.action==='suspended'))
  await a('logout','POST')
  await a('me','GET',{},401)
})
test('AC04/13: projects, jobs, logs and secrets scoped to owner',async t=>{
  const {a,b,db,create,run}=await fixture(t)
  const secret='unlogged_example', v={key:'API_KEY',value:secret,scope:'runtime'}
  const {project:id,id:job}=await create({variables:[v]})
  await run()
  for(const path of ['projects/'+id,'projects/'+id+'/env','projects/'+id+'/deployments','jobs/'+job,'deployments/'+job+'/logs'])
    await b(path,'GET',{},404)
  await b('projects/'+id+'/deploy','POST',{},404)
  assert.deepEqual(await b('projects'),[])
  const path='projects/'+id+'/env'
  assert.equal((await a(path))[0].name,v.key)
  const data=[await a(path),await a('projects'),await a('deployments/'+job+'/logs'),
    await db.tx(q=>q.all('SELECT * FROM env_metadata')),await db.tx(q=>q.all('SELECT * FROM audit_events'))]
  assert.ok(!JSON.stringify(data).includes(secret))
  await a(path,'PUT',{...v,value:'second'})
  await a(path+'/API_KEY','DELETE')
  assert.deepEqual(await a(path),[])
})
test('AC05/06/11: atomic name reservation, idempotency and quota rollback',async t=>{
  const {create,a,b,db}=await fixture(t)
  const h={'Idempotency-Key':randomUUID()}
  const pair=await Promise.all([create({},a,202,h),create({},a,202,h)])
  assert.deepEqual(pair[0],pair[1])
  await create({},b,409)
  const results=await Promise.allSettled([create({slug:'race'}),create({slug:'race'},b)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.match(results.find(x=>x.status==='rejected').reason.message,/已被使用/)
  const winner=results[0].status==='fulfilled'?a:b
  if(winner===b) await create({slug:'second'},b)
  await create({slug:'over'},winner,409)
  assert.equal((await db.tx(q=>q.all("SELECT * FROM projects WHERE slug='over'"))).length,0)
  await create({slug:'launch'},a,400)
})
test('AC03/07/08: push signature, replay, branch, installation and removal',async t=>{
  const {a,c,run,create}=await fixture(t)
  const {project:id}=await create()
  await run()
  const p=await a('projects/'+id)
  const payload={installation:{id:901},repository:{id:101,full_name:p.repo},ref:'refs/heads/main',after:p.sha}
  function send(b,event='push',delivery=randomUUID(),bad=false) {
    const mac=createHmac('sha256',c.webhook).update(JSON.stringify(b)).digest('hex')
    return a('github/webhook','POST',b,bad?401:200,{'X-GitHub-Event':event,'X-GitHub-Delivery':delivery,
      'X-Hub-Signature-256':'sha256='+(bad?'invalid':mac)})
  }
  await send(payload,'push',randomUUID(),true)
  assert.equal((await send({...payload,ref:'refs/heads/preview'})).queued,0)
  assert.equal((await send({...payload,installation:{id:902}})).queued,0)
  const delivery=randomUUID()
  assert.equal((await send(payload,'push',delivery)).queued,1)
  assert.equal((await send(payload,'push',delivery)).duplicate,true)
  await send({...payload,action:'removed',repositories_removed:[{id:101}]},'installation_repositories')
  await run()
  assert.equal((await a('projects/'+id)).state,'failed')
  assert.equal((await send(payload)).queued,0)
})
test('AC09/10/15: retry, lease recovery, one worker and fail-closed probe',async t=>{
  const {a,db,create,run}=await fixture(t)
  const {project:id,id:job}=await create()
  await run({run(){throw new Problem('unavailable',503)}})
  assert.equal((await a('jobs/'+job)).state,'queued')
  await db.tx(q=>q.all("UPDATE deployment_jobs SET state='running',lease=1 WHERE id=?",job))
  const results=await Promise.all([run({run(){throw new Problem('TLS failed',504)}}),run()])
  assert.equal(results.filter(Boolean).length,1)
  assert.equal((await a('projects/'+id)).state,'failed')
  assert.equal((await a('jobs/'+job)).attempts,2)
})
test('AC14: rename, quarantine, stop, restart, deletion confirmation and cleanup',async t=>{
  const {a,create,run}=await fixture(t)
  const {project:id}=await create()
  const path='projects/'+id
  await run()
  await a(path,'PATCH',{slug:'changed'},202)
  assert.equal((await a(path)).slug,'course')
  await run()
  assert.equal((await a(path)).slug,'changed')
  await create({},a,409)
  await a(path+'/stop','POST',{},202)
  await run()
  assert.equal((await a(path)).state,'stopped')
  await a(path+'/start','POST',{},202)
  await run()
  assert.equal((await a(path)).state,'healthy')
  await a(path,'DELETE',{confirm:'wrong'},400)
  await a(path,'DELETE',{confirm:'changed'},202)
  await run()
  assert.deepEqual(await a('projects'),[])
  assert.equal((await a('domains/availability?slug=changed')).available,false)
})
test('AC01 contract: private mapping, no early deploy, SHA pin and secret-free HTTPS probe',async t=>{
  const {a,c,run,create}=await fixture(t)
  const {project:id}=await create({repository:'https://github.com/wf-demo/shift-api',template:'node',port:3000})
  const p=await a('projects/'+id)
  const cfg={...c,env:{ISOLATION_VERIFIED:'yes',COOLIFY_URL:'https://control.test',COOLIFY_TOKEN:'secret',
    COOLIFY_PROJECT:'project',COOLIFY_ENV:'test',COOLIFY_SERVER:'server',COOLIFY_INSTALLATIONS:'{"901":"installation"}'}}
  const calls=[]
  const remote=async(url,opts)=>{
    calls.push({url,...opts})
    const ok=v=>Response.json(v)
    if(url.includes('apps.example.test')) return ok({})
    if(url.endsWith('/applications')) return ok([])
    if(url.endsWith('/private-github-app')) return ok({uuid:'exampleapp'})
    if(url.endsWith('/deploy?uuid=exampleapp')) return ok({deployments:[{deployment_uuid:'deployid'}]})
    if(url.endsWith('/deployments/deployid')) return ok({status:'finished',commit:p.sha})
    return ok({name:'wf-'+id,uuid:'exampleapp',status:'running:healthy'})
  }
  await run(coolify(cfg,remote))
  assert.equal((await a('projects/'+id)).state,'healthy')
  const body=JSON.parse(calls[1].body)
  assert.equal(body.github_app_uuid,'installation')
  assert.equal(body.instant_deploy,false)
  assert.equal(body.git_commit_sha,p.sha)
  assert.equal(calls.at(-1).url,'https://course.apps.example.test/')
  assert.ok(!calls.at(-1).headers.Authorization)
})

test('locked portal checks PostgreSQL readiness, refuses login, and never accepts demo identities',async t=>{
  const c=config({ORIGIN:'https://launch.example.test',WF_PORTAL_ONLY:'yes',VAULT_KEY:Buffer.alloc(32,2).toString('base64'),DATABASE_URL:'postgres://db/platform'})
  assert.ok(c.closed && !c.demo && c.portalOnly)
  assert.throws(()=>config({...c.env,WF_LOGIN_ENABLED:'yes'}),Problem)
  const run=async usr=>{
    const db={tx:fn=>fn({one:async s=>s.includes('current_user')?{usr,ns:'wf_launch'}:{val:'0'}})}
    const app=server(db,c)
    app.listen(0,'127.0.0.1')
    await once(app,'listening')
    t.after(()=>app.close())
    c.origin='http://127.0.0.1:'+app.address().port
    const endpoint=c.origin+'/api/'
    assert.equal((await fetch(endpoint+'health')).status,usr==='wf_launch_app'?200:503)
    assert.equal((await (await fetch(endpoint+'info')).json()).closed,true)
    for(const path of ['login','github/webhook','projects']) {
      const r=await fetch(endpoint+path,{method:'POST',headers:{origin:c.origin,'X-WF-Request':'1','Content-Type':'application/json'},body:'{"account":"admin"}'})
      assert.equal(r.status,403)
    }
  }
  await run('postgres')
  await run('wf_launch_app')
})

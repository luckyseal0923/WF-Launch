import { setTimeout as sleep } from 'node:timers/promises'
import { Problem, check } from '../../packages/policy.mjs'
import { github } from '../../packages/providers.mjs'
import { paused } from '../../packages/jobs.mjs'

const lease=90000
const append=(j,msg)=>JSON.stringify([...JSON.parse(j.logs),[Date.now(),msg]].slice(-80))
async function claim(q) {
  const now=Date.now()
  const running=await q.one("SELECT * FROM deployment_jobs WHERE state='running'")
  if(running && running.lease>now) return
  const job=running||await q.one(`SELECT * FROM deployment_jobs j WHERE state='queued' AND available<=?
    AND NOT EXISTS (SELECT 1 FROM deployment_jobs prior WHERE prior.project=j.project AND prior.state='queued'
      AND prior.created<j.created)
    ORDER BY CASE WHEN action IN ('stop','delete') THEN 0 ELSE 1 END,created LIMIT 1`,now)
  if(!job) return
  const p=await q.one('SELECT * FROM projects WHERE id=?',job.project)
  const owner=await q.one('SELECT * FROM profiles WHERE id=?',p.owner)
  const envs=await q.all('SELECT * FROM env_metadata WHERE project=?',p.id)
  job.attempts++
  await q.all("UPDATE deployment_jobs SET state='running',attempts=?,lease=? WHERE id=?",job.attempts,now+lease,job.id)
  return {job,p,owner,envs}
}

export async function tick(db,c,provider,git=github(c)) {
  const item=await db.tx(claim)
  if(!item) return false
  const {job,p,owner}=item, halt=['stop','delete'].includes(job.action)
  const start=Date.now()
  const locked=fn=>db.tx(async q=>{
    const j=await q.one("SELECT * FROM deployment_jobs WHERE id=? AND state='running' AND attempts=?",job.id,job.attempts)
    check(j,'工作已交接',409)
    await q.all('UPDATE deployment_jobs SET lease=? WHERE id=?',Date.now()+lease,j.id)
    return fn(q,j)
  })
  const guard=()=>locked(async(q,j)=>{
    check(Date.now()-start<600000,'作業逾時',504)
    check(!j.cancelled,'工作已取消',409)
    if(!halt) {
      const user=await q.one('SELECT * FROM profiles WHERE id=?',p.owner)
      const state=await q.one('SELECT * FROM projects WHERE id=?',p.id)
      const count=await q.all("SELECT id FROM projects WHERE owner=? AND state!='deleted'",p.owner)
      check(!state.revoked && !state.frozen && user.status==='active' && user.quota>=count.length &&
        user.github===owner.github && !await paused(q),'部署已暫停或授權異動',403)
    }
  })
  const log=(msg,state)=>locked(async(q,j)=>{
    await q.all('UPDATE deployment_jobs SET logs=? WHERE id=?',append(j,msg),j.id)
    if(state) await q.all('UPDATE projects SET state=?,updated=? WHERE id=?',state,Date.now(),p.id)
  })
  const save=(field,value)=>locked(async q=>{
    if(field==='app') await q.all('UPDATE projects SET app=?,creating=0 WHERE id=?',value,p.id)
    if(field==='creating') await q.all('UPDATE projects SET creating=1 WHERE id=?',p.id)
    if(field==='provider') await q.all('UPDATE deployment_jobs SET provider=? WHERE id=?',value,job.id)
  })
  let error
  try {
    check(job.attempts<=3,'已達重試上限',409)
    await guard()
    await log(c.demo?'模擬工作開始':'工作開始',halt?'stopping':'building')
    if(!halt) {
      item.source=await git.resolve(owner,p.repo,p.branch,p)
      check(item.source.sha===job.sha,'分支已有新版本，請重新部署',409)
      await guard()
    }
    await provider.run({...item,guard,log,save})
    await guard()
  } catch(e) {
    error=e instanceof Problem?e:new Problem('外部服務回應異常，請聯絡管理員',502)
    if(job.provider && job.provider!=='uncertain' && provider.cancel && [403,409,504].includes(error.status))
      await provider.cancel(job.provider).catch(()=>{})
  }
  await locked(async(q,j)=>{
    const now=Date.now(), retry=error?.status===503 && j.attempts<3 && !j.cancelled && j.provider!=='uncertain'
    const state=j.cancelled?'cancelled':retry?'queued':error?'failed':'succeeded'
    const message=j.cancelled?'工作已取消':error?error.message+(retry?'，稍後重試':''):(c.demo?'模擬完成':'工作完成')
    await q.all('UPDATE deployment_jobs SET state=?,finished=?,available=?,logs=?,lease=0 WHERE id=?',
      state,retry?null:now,now+3000*j.attempts,append(j,message),j.id)
    const success=state==='succeeded', quarantine=now+30*86400000
    if(success && job.action==='delete') {
      await q.all('DELETE FROM env_metadata WHERE project=?',p.id)
      await q.all('UPDATE domains SET release_at=? WHERE project=?',quarantine,p.id)
    }
    if(success && !halt) {
      await q.all('UPDATE projects SET sha=?,slug=?,pending=NULL WHERE id=?',j.sha,p.pending||p.slug,p.id)
      if(p.pending) await q.all('UPDATE domains SET release_at=? WHERE project=? AND slug=?',quarantine,p.id,p.slug)
    }
    const next=await q.one("SELECT 1 FROM deployment_jobs WHERE project=? AND state='queued'",p.id)
    const status=next?'queued':!success?'failed':halt?(job.action==='delete'?'deleted':'stopped'):'healthy'
    await q.all('UPDATE projects SET state=?,updated=? WHERE id=?',status,now,p.id)
    await q.audit('worker',job.action,p.id,state)
  })
  return true
}

export async function loop(db,c,adapter) {
  for(;;) {
    try { if(await tick(db,c,adapter)) continue }
    catch(e) { console.error('Worker cycle failed',e.name,e.code||'') }
    await sleep(900)
  }
}

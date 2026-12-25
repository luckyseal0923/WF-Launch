import {randomUUID} from 'node:crypto'
import {check,variable} from './policy.mjs'

export async function setVariable(q,c,id,v) {
  variable(v)
  const secret=c.vault.seal(v.value,id+':'+v.key)
  await q.all(`INSERT INTO env_metadata VALUES(?,?,?,?,?)
    ON CONFLICT(project,name) DO UPDATE SET secret=excluded.secret,scope=excluded.scope,updated=excluded.updated`,
    id,v.key,v.scope,secret,Date.now())
  check((await q.all('SELECT name FROM env_metadata WHERE project=? AND secret IS NOT NULL',id)).length<=32,'每個專案最多 32 個變數')
}
export async function available(q,s) {
  return !await q.one('SELECT 1 FROM domains WHERE slug=? AND (release_at IS NULL OR release_at>?)',s,Date.now())
}
export async function reserve(q,id,s) {
  check(await available(q,s),'此名稱已被使用或仍在保留期',409)
  await q.all('DELETE FROM domains WHERE slug=? AND release_at<=?',s,Date.now())
  await q.all('INSERT INTO domains(slug,project) VALUES(?,?)',s,id)
}
export const busy=(q,id)=>q.one("SELECT * FROM deployment_jobs WHERE project=? AND state IN ('queued','running') ORDER BY created",id)
export const paused=async q=>(await q.one("SELECT val FROM switches WHERE id='paused'")).val==='1'
export async function queue(q,p,actor,action,dedup,sha=p.sha) {
  const prior=await q.one('SELECT id,project FROM deployment_jobs WHERE dedup=?',dedup)
  if(prior) return prior
  const halt=['delete','stop'].includes(action)
  check(p.state!=='deleted' && (!p.frozen||action==='delete'),'專案已凍結',409)
  if(!halt) {
    check(!await paused(q),'管理員已暫停部署',409)
    check(!p.revoked,'GitHub 授權已失效',403)
    const owner=await q.one('SELECT * FROM profiles WHERE id=?',p.owner)
    check(owner.status==='active','帳號未啟用',403)
    const count=await q.all("SELECT id FROM projects WHERE owner=? AND state!='deleted'",p.owner)
    check(count.length<=owner.quota,'超過核准配額',409)
  }
  const current=await busy(q,p.id)
  if(current) {
    if(halt) {
      await q.all("UPDATE deployment_jobs SET cancelled=1 WHERE project=? AND state='running'",p.id)
      await q.all("UPDATE deployment_jobs SET state='cancelled',finished=? WHERE project=? AND state='queued'",Date.now(),p.id)
    } else if(action==='push' && !['stop','delete'].includes(current.action)) {
      check(!await q.one("SELECT 1 FROM deployment_jobs WHERE project=? AND state='queued' AND action IN ('stop','delete')",p.id),
        '專案正在停止',409)
      await q.all("UPDATE deployment_jobs SET state='cancelled',finished=? WHERE project=? AND state='queued' AND action='push'",Date.now(),p.id)
    } else check(false,'已有工作進行中',409)
  }
  const id=randomUUID(), now=Date.now()
  await q.all(`INSERT INTO deployment_jobs(id,project,actor,action,dedup,state,sha,created,logs)
    VALUES(?,?,?,?,?,'queued',?,?,?)`,id,p.id,actor,action,dedup,sha,now,JSON.stringify([[now,'已加入工作佇列']]))
  await q.all("UPDATE projects SET state='queued',updated=?,frozen=? WHERE id=?",now,Number(action==='delete'),p.id)
  await q.audit(actor,action,p.id,'queued',id)
  return {id,project:p.id}
}
export async function webhook(q,event,delivery,b) {
  check(typeof delivery==='string' && /^[\w-]{8,100}$/.test(delivery) &&
    ['push','installation','installation_repositories','github_app_authorization','ping'].includes(event),'不支援的事件')
  if(await q.one('SELECT 1 FROM webhook_deliveries WHERE id=?',delivery)) return {duplicate:true}
  await q.all('INSERT INTO webhook_deliveries VALUES(?,?)',delivery,Date.now())
  let queued=0
  if(event==='github_app_authorization' && b.action==='revoked' && b.sender?.id) {
    await q.all('UPDATE profiles SET github=NULL WHERE github_id=?',String(b.sender.id))
    await q.all("UPDATE projects SET revoked=1 WHERE installation<>'' AND owner IN (SELECT id FROM profiles WHERE github_id=?)",String(b.sender.id))
  }
  if(b.installation?.id) {
    const rows=await q.all("SELECT * FROM projects WHERE installation=? AND state!='deleted'",String(b.installation.id))
    for(const p of rows) {
      if((event==='installation' && ['deleted','suspend'].includes(b.action)) ||
        (event==='installation_repositories' && b.repositories_removed?.some(r=>String(r.id)===p.repo_id))) {
        await q.all('UPDATE projects SET revoked=1 WHERE id=?',p.id)
        await q.audit('github','revoke',p.id)
      }
      if(event==='push' && !b.deleted && p.auto && !p.revoked && !p.frozen &&
        String(b.repository?.id)===p.repo_id && b.repository.full_name===p.repo &&
        b.ref==='refs/heads/'+p.branch && /^[a-f0-9]{40}$/.test(b.after)) {
        try {
          await queue(q,p,'github','push','push:'+p.id+':'+delivery,b.after)
          queued++
        } catch(err) {
          if(![409,403].includes(err.status)) throw err
          await q.audit('github','push',p.id,'blocked')
        }
      }
    }
  }
  return {queued}
}

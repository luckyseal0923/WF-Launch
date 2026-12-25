import {dataRequest} from './data.mjs'
import { randomUUID } from 'node:crypto'
import { check,fields,hash,token,label,repository,project,slug } from '../../packages/policy.mjs'
import { github, auth, signed } from '../../packages/providers.mjs'
import { adminLogin } from '../../packages/admin-login.mjs'
import { busy, queue, reserve, available, setVariable, webhook, paused } from '../../packages/jobs.mjs'

const publicProject=({app,installation,creating,...rest})=>({...rest,linked:!!installation})
const publicUser=({id,email,role,status,quota,github})=>({id,email,role,status,quota,connected:!!github})
const jobView=({id,project,action,state,sha,created,finished,attempts})=>({id,project,action,state,sha,created,finished,attempts})
function parse(raw) {
  try { return JSON.parse(raw.toString()||'{}') } catch { check(false,'無效 JSON') }
}
export function portal(db,c,git=github(c)) {
  const cookie=c.demo?'wf_demo':'__Host-wf'
  const hasData=!!(!c.demo && !c.closed && c.env.DATA_BRIDGE_KEY?.length>=48)
  const verifyAdmin=adminLogin(c)
  return async function handle(req,raw,res,rid) {
    const url=new URL(req.url,c.origin), path=url.pathname, verb=req.method, h=req.headers
    const get=verb==='GET', post=verb==='POST', put=verb==='PUT', patch=verb==='PATCH', del=verb==='DELETE'
    if(get && path==='/api/info') return {hasData,demo:c.demo,domain:c.domain,closed:c.closed,portalOnly:c.portalOnly}
    check(!c.closed,'目前暫未開放登入',403)
    if(c.portalOnly) {
      check(!path.startsWith('/api/github/') && !path.startsWith('/api/domains/') &&
        (get || (hasData && (path.startsWith('/api/data/')||path.startsWith('/api/admin/data/'))) || ['/api/login','/api/logout'].includes(path) || path.startsWith('/api/admin/users/')),
        '尚未開放部署功能',403)
    }
    const sid=hash((h.cookie||'').split(/;\s*/).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1)||'')
    const setCookie=value=>res.setHeader('Set-Cookie',cookie+'='+value+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(value?28800:0)+(c.demo?'':'; Secure'))
    if(post && path==='/api/github/webhook') {
      check(signed(raw,h['x-hub-signature-256'],c.webhook),'簽章錯誤',401)
      return db.tx(q=>webhook(q,h['x-github-event'],h['x-github-delivery'],parse(raw)))
    }
    if(!get) check(h.origin===c.origin && h['content-type']==='application/json' && h['x-wf-request']==='1','請求來源無效',403)
    const b=parse(raw)
    if(hasData && path.startsWith('/api/data/')) return dataRequest(c,url,req,res,b)
    if(post && path==='/api/login') {
      let profile
      if(c.demo) {
        fields(b,'account')
        check(['developer','admin','pending','other'].includes(b.account))
        profile={id:b.account,email:b.account+'@example.test',role:b.account==='admin'?'admin':'developer'}
      } else if(c.portalOnly) {
        const nonce=h.cookie?.split(/;\s*/).find(v=>v.startsWith('__Host-wf-mfa='))?.split('=')[1]
        const result=await verifyAdmin(b,nonce)
        if(result.next) {
          res.setHeader('Set-Cookie','__Host-wf-mfa='+result.nonce+'; HttpOnly; SameSite=Strict; Path=/; Secure; Max-Age=300')
          return {next:result.next,secret:result.secret,expiresIn:result.expiresIn}
        }
        profile=result.profile
      } else {
        fields(b,'email code mfa')
        profile=await auth(c).login(b)
        if(!profile) return {sent:true}
      }
      const key=token()
      await db.tx(async q=>{
        const {id,email,role}=profile
        const status=role==='admin'||(c.demo && id!=='pending')?'active':'pending'
        await q.all(`INSERT INTO profiles(id,email,role,status) VALUES(?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET email=excluded.email,role=excluded.role`,id,email,role,status)
        await q.all('DELETE FROM sessions WHERE id=? OR expires<=?',sid,Date.now())
        if(role==='admin') await q.all('DELETE FROM sessions WHERE account=?',id)
        await q.all('INSERT INTO sessions(id,account,expires) VALUES(?,?,?)',hash(key),id,Date.now()+28800000)
        await q.audit(id,'login',id,'ok',rid)
      })
      setCookie(key)
      return {ok:true}
    }
    if(post && path==='/api/logout') {
      await db.tx(q=>q.all('DELETE FROM sessions WHERE id=?',sid))
      setCookie('')
      return {ok:true}
    }
    const session=async q=>{
      const u=await q.one('SELECT p.* FROM profiles p JOIN sessions s ON s.account=p.id WHERE s.id=? AND s.expires>?',sid,Date.now())
      check(u,'請先登入',401)
      check(u.role!=='admin'||u.id===(c.demo?'admin':c.admin),'權限已變更',403)
      if(path!=='/api/me') check(u.status==='active','帳號尚未啟用',403)
      return u
    }
    const u=await db.tx(session), admin=u.role==='admin'
    if(hasData && path.startsWith('/api/admin/data/')) {
      check(admin,'僅限平台管理員',403)
      const result=await dataRequest(c,url,req,res,b,true)
      await db.tx(q=>q.audit(u.id,'WF Data '+(get?'list':post?'create':b.paused?'pause':'resume'),result.id||'users','ok',rid))
      return result
    }
    const tx=fn=>db.tx(async q=>{
      const now=await session(q)
      check(now.id===u.id && now.role===u.role && now.github===u.github,'請重新整理後再試',409)
      return fn(q)
    })
    if(get && path==='/api/me') return tx(async q=>({...publicUser(u),connected:!!u.github||c.demo,
      demo:c.demo,domain:c.domain,paused:await paused(q),install:c.demo?null:'https://github.com/apps/'+c.env.GITHUB_APP_SLUG+'/installations/new'}))
    if(get && path==='/api/github/connect' && !c.demo) {
      res.statusCode=302
      res.setHeader('Location',await tx(q=>git.authorize(q,sid)))
      return {}
    }
    if(get && path==='/api/github/callback' && !c.demo) {
      const verifier=await tx(async q=>{
        const data=JSON.parse((await q.one('SELECT oauth FROM sessions WHERE id=?',sid)).oauth)
        check(data && data.expires>Date.now() && data.state===url.searchParams.get('state'),'授權逾時或來源不符',403)
        await q.all('UPDATE sessions SET oauth=NULL WHERE id=?',sid)
        return data.verifier
      })
      const account=await git.exchange(u,url.searchParams.get('code'),verifier)
      await tx(async q=>{
        check(!await q.one('SELECT 1 FROM profiles WHERE github_id=? AND id<>?',account.id,u.id),'此 GitHub 已連結其他帳號',409)
        await q.all('UPDATE profiles SET github=?,github_id=? WHERE id=?',account.secret,account.id,u.id)
        await q.audit(u.id,'connect',u.id,'ok',rid)
      })
      res.statusCode=302
      res.setHeader('Location','/')
      return {}
    }
    if(get && path==='/api/github/repositories') {
      const v=url.searchParams.get('url')
      return v?git.resolve(u,repository(v)):git.list(u)
    }
    if(get && path==='/api/domains/availability') {
      const s=slug(url.searchParams.get('slug'),c)
      return tx(async q=>({available:await available(q,s)}))
    }
    const parts=path.split('/').slice(2), [route,id,sub,key]=parts
    if(route==='admin') return tx(async q=>{
      check(admin,'需要管理員權限',403)
      await q.audit(u.id,verb+' '+id,sub||'platform','ok',rid)
      if(get && id==='users') return (await q.all('SELECT * FROM profiles ORDER BY email')).map(publicUser)
      if(get && id==='audit') return q.all('SELECT * FROM audit_events ORDER BY created DESC LIMIT 150')
      if(put && id==='pause') {
        fields(b,'paused')
        check(typeof b.paused==='boolean')
        await q.all("UPDATE switches SET val=? WHERE id='paused'",b.paused?'1':'0')
        return {ok:true}
      }
      if(id==='users' && sub) {
        const target=await q.one("SELECT * FROM profiles WHERE id=? AND role='developer'",sub)
        check(target,'無法修改此帳號',404)
        if(put && key==='quota') {
          fields(b,'quota')
          check(Number.isInteger(b.quota)&& b.quota>=0 && b.quota<=10)
          await q.all('UPDATE profiles SET quota=? WHERE id=?',b.quota,sub)
        } else {
          fields(b,'status confirm')
          check(patch && ['active','suspended','revoked'].includes(b.status) && b.confirm===target.email,'請確認帳號與狀態')
          await q.all('UPDATE profiles SET status=? WHERE id=?',b.status,sub)
          if(b.status!=='active') {
            await q.all('DELETE FROM sessions WHERE account=?',sub)
            await q.all('UPDATE profiles SET github=NULL WHERE id=?',sub)
            for(const p of await q.all("SELECT * FROM projects WHERE owner=? AND state!='deleted' AND frozen=0",sub))
              await queue(q,p,u.id,'stop','suspend:'+rid+':'+p.id)
          }
        }
        await q.audit(u.id,key==='quota'?'quota '+b.quota:b.status,sub)
        return {ok:true}
      }
      check(false,'找不到操作',404)
    })
    const own=async(q,pid)=>{
      const p=await q.one("SELECT * FROM projects WHERE id=? AND state!='deleted'",pid)
      check(p && (admin||p.owner===u.id),'找不到專案',404)
      return p
    }
    if(get && (route==='jobs'||route==='deployments')) return tx(async q=>{
      const job=await q.one('SELECT * FROM deployment_jobs WHERE id=?',id)
      check(job,'找不到工作',404)
      await own(q,job.project)
      if(admin) await q.audit(u.id,'read '+route,job.project,'ok',rid)
      return sub==='logs'?JSON.parse(job.logs):jobView(job)
    })
    check(route==='projects','找不到頁面',404)
    if(get && !id) return tx(async q=>{
      if(admin) await q.audit(u.id,'list','projects','ok',rid)
      const rows=await q.all("SELECT * FROM projects WHERE state!='deleted'"+(admin?'':' AND owner=?')+' ORDER BY updated DESC',...(admin?[]:[u.id]))
      return rows.map(publicProject)
    })
    const dedup=()=>{
      const k=h['idempotency-key']
      check(typeof k==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(k),'缺少 Idempotency-Key')
      res.statusCode=202
      return u.id+':'+verb+':'+path+':'+k
    }
    if(post && !id) {
      const data=project(b,c), d=dedup()
      const prior=await tx(q=>q.one('SELECT id,project FROM deployment_jobs WHERE dedup=?',d))
      if(prior) return prior
      const source=await git.resolve(u,data.repo,data.branch)
      return tx(async q=>{
        const old=await q.one('SELECT id,project FROM deployment_jobs WHERE dedup=?',d)
        if(old) return old
        const pid=randomUUID()
        await q.all(`INSERT INTO projects(id,owner,name,description,repo,repo_id,installation,branch,sha,
          template,root,port,auto,slug,state,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'queued',?)`,
          pid,u.id,data.name,data.description,data.repo,source.id,source.installation,data.branch,source.sha,
          data.template,data.root,data.port,source.installation?data.auto:0,data.slug,Date.now())
        await reserve(q,pid,data.slug)
        for(const v of data.variables) await setVariable(q,c,pid,v)
        return queue(q,await own(q,pid),u.id,'create',d)
      })
    }
    check(id && parts.length<=4,'找不到操作',404)
    const before=await tx(q=>own(q,id))
    let source
    if(post && ['deploy','start','restart'].includes(sub)) {
      const d=dedup()
      const prior=await tx(q=>q.one('SELECT id,project FROM deployment_jobs WHERE dedup=?',d))
      if(prior) return prior
      const owner=await tx(q=>q.one('SELECT * FROM profiles WHERE id=?',before.owner))
      source=await git.resolve(owner,before.repo,before.branch,before)
    }
    return tx(async q=>{
      const p=await own(q,id)
      if(admin||!get) await q.audit(u.id,verb+' '+(sub||'project'),id,'ok',rid)
      if(get && !sub) return publicProject(p)
      if(get && sub==='deployments') return (await q.all('SELECT * FROM deployment_jobs WHERE project=? ORDER BY created DESC LIMIT 50',id)).map(jobView)
      if(get && sub==='env') return q.all('SELECT name,scope,updated FROM env_metadata WHERE project=? AND secret IS NOT NULL ORDER BY name',id)
      if((del && !sub)||(post && sub==='stop')) {
        fields(b,'confirm')
        if(del||admin) check(b.confirm===p.slug,'請輸入正確的專案子網域')
        return queue(q,p,u.id,del?'delete':'stop',dedup())
      }
      check(!p.frozen && !await busy(q,id),'請等待工作完成',409)
      check(p.owner===u.id || (admin && b.confirm===p.slug),'請確認操作對象',403)
      if(source) {
        fields(b,'confirm')
        check(before.updated==p.updated && p.revoked===before.revoked,'專案已變更',409)
        await q.all('UPDATE projects SET revoked=0 WHERE id=?',id)
        return queue(q,{...p,revoked:0},u.id,sub,dedup(),source.sha)
      }
      if(patch && !sub) {
        fields(b,'name description slug auto confirm')
        const s=slug(b.slug??p.slug,c)
        check(b.auto===undefined||typeof b.auto==='boolean')
        await q.all('UPDATE projects SET name=?,description=?,auto=? WHERE id=?',label(b.name??p.name),
          label(b.description??p.description,300,0),Number(!!p.installation && (b.auto??p.auto)),id)
        if(s!==p.slug && s!==p.pending) {
          check(!p.pending,'請先重新部署完成上次變更',409)
          await reserve(q,id,s)
          await q.all('UPDATE projects SET pending=? WHERE id=?',s,id)
          return queue(q,p,u.id,'rename',dedup())
        }
        return {ok:true}
      }
      if(sub==='env' && p.owner===u.id) {
        if(put && !key) await setVariable(q,c,id,b)
        else if(del && key) await q.all('UPDATE env_metadata SET secret=NULL,updated=? WHERE project=? AND name=?',Date.now(),id,key)
        else check(false)
        return {ok:true}
      }
      check(false,'不支援此操作',404)
    })
  }
}

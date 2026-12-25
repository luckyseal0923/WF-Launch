import { setTimeout as delay } from 'node:timers/promises'
import { check, Problem } from './policy.mjs'

function uuid(s) {
  check(typeof s==='string' && /^[a-zA-Z0-9_-]{5,80}$/.test(s),'Coolify 識別碼異常',502)
  return s
}
export function coolify(c,request=fetch) {
  const e=c.env
  check(e.ISOLATION_VERIFIED==='yes' && e.COOLIFY_URL?.startsWith('https://') && e.COOLIFY_TOKEN &&
    e.COOLIFY_ENV && e.COOLIFY_SERVER && e.COOLIFY_PROJECT,'尚未核准 Coolify 測試環境')
  const installs=JSON.parse(e.COOLIFY_INSTALLATIONS||'{}')
  async function api(path,method='GET',body,allow404=false) {
    let r
    try {
      r=await request(e.COOLIFY_URL+'/api/v1'+path,{
        headers:{Authorization:'Bearer '+e.COOLIFY_TOKEN,Accept:'application/json','Content-Type':'application/json'},
        method,redirect:'error',signal:AbortSignal.timeout(12000),body:body?JSON.stringify(body):undefined})
    } catch { throw new Problem('Coolify 暫時無法連線',503) }
    if(r.status===404 && allow404) return null
    check(r.ok,'Coolify 請求失敗 (HTTP '+r.status+')',r.status>=500?503:422)
    const text=await r.text()
    return text?JSON.parse(text):{}
  }
  const address=s=>'https://'+s+'.'+c.domain
  const settings=(p,sha)=>({
    git_branch:p.branch,git_commit_sha:sha,base_directory:'/'+p.root,
    ports_exposes:String(p.port),build_pack:p.template==='static'?'static':'nixpacks',
    domains:[p.slug,p.pending].filter(Boolean).map(address).join(','),
    is_auto_deploy_enabled:false,is_preview_deployments_enabled:false,health_check_enabled:true,health_check_path:'/',
    health_check_port:String(p.port),health_check_return_code:200,limits_cpus:'0.5',limits_memory:'512m'
  })
  async function sync(app,p,envs) {
    if(!envs.length) return
    check(e.ENV_SCOPES_VERIFIED==='yes','此主機尚未驗證環境變數作用階段',422)
    const path='/applications/'+uuid(app)+'/envs'
    const list=await api(path)
    for(const v of envs) {
      const match=list.find(x=>x.key===v.name && !x.is_preview)
      if(v.secret===null) {
        if(match) await api(path+'/'+uuid(match.uuid),'DELETE')
        continue
      }
      await api(path,match?'PATCH':'POST',{
        key:v.name,value:c.vault.open(v.secret,p.id+':'+v.name),is_literal:true,is_preview:false,
        is_buildtime:v.scope==='build',is_runtime:v.scope==='runtime'
      })
    }
    const result=await api(path)
    for(const v of envs) {
      const row=result.find(x=>x.key===v.name&&!x.is_preview)
      check(v.secret===null?!row:row && row.is_buildtime===(v.scope==='build') && row.is_runtime===(v.scope==='runtime'),
        '主機回報的變數範圍不符，已阻擋部署',422)
    }
  }
  async function poll(fn,guard,attempts=60) {
    for(let i=0;i<attempts;i++) {
      await guard()
      if(await fn()) return
      await delay(3000)
    }
    throw new Problem('等待服務逾時，請檢查主機狀態',504)
  }
  async function probe(s) {
    try {
      const headers={'Cache-Control':'no-cache'}
      const r=await request(address(s)+'/',{redirect:'error',headers,signal:AbortSignal.timeout(6000)})
      await r.body?.cancel()
      return r.status===200
    } catch { return false }
  }
  return {
    cancel:deployment=>api('/deployments/'+uuid(deployment)+'/cancel','POST'),
    async run({p,job,source,envs,guard,save,log}) {
      let app=p.app
      const name='wf-'+p.id, halt=['stop','delete'].includes(job.action)
      const cfg=settings(p,job.sha)
      const inventory=!app||!halt ? await api('/applications') : []
      if(!halt) {
        const wanted=cfg.domains.split(',').map(s=>new URL(s).hostname)
        for(const other of inventory) {
          if(other.uuid===app || (!app && p.creating && other.name===name)) continue
          for(const domain of (other.fqdn||'').split(',').filter(Boolean)) {
            const hostname=new URL(domain).hostname.toLowerCase()
            check(!wanted.includes(hostname) && hostname!=='*.'+c.domain,'Coolify 上已有相同網域，已停止部署',409)
          }
        }
      }
      if(!app) {
        const matches=inventory.filter(a=>a.name===name)
        check(matches.length<=1,'應用名稱不唯一，需人工對帳',409)
        if(matches.length) {
          const a=matches[0]
          check(p.creating && [p.repo,'https://github.com/'+p.repo].includes(a.git_repository) &&
            a.git_branch===p.branch && a.fqdn?.split(',').includes(address(p.slug)),'無法核對既有資源，請管理員確認',409)
          app=uuid(a.uuid)
        } else {
          check(!p.creating,'上次建立結果不明，請先對帳',409)
          if(halt) return
          const privateApp=source.private
          if(privateApp) check(installs[p.installation],'管理員尚未對應此 GitHub App 安裝',403)
          const link=privateApp?{github_app_uuid:uuid(installs[p.installation])}:{}
          const payload={...cfg,...link,name,project_uuid:uuid(e.COOLIFY_PROJECT),
            server_uuid:uuid(e.COOLIFY_SERVER),environment_name:e.COOLIFY_ENV,
            git_repository:privateApp?p.repo:'https://github.com/'+p.repo,instant_deploy:false}
          await guard()
          await save('creating',1)
          const result=await api('/applications/'+(privateApp?'private-github-app':'public'),'POST',payload)
          app=uuid(result.uuid)
        }
        await save('app',app)
      }
      const path='/applications/'+uuid(app)
      const current=await api(path,'GET',undefined,halt)
      if(!current && halt) {
        const apps=await api('/applications')
        check(!apps.some(a=>a.uuid===app||a.name===name),'無法確認資源狀態',409)
        return
      }
      check(current.name===name && current.uuid===app,'應用資源歸屬異常',409)
      if(halt) {
        await log('正在停止服務並確認流量已中斷')
        if(!/^(exited|stopped)/.test(current.status)) await api(path+'/stop','POST')
        await poll(async()=>/^(exited|stopped)/.test((await api(path)).status),guard,25)
        if(job.action==='delete') {
          await api(path+'?delete_volumes=false&delete_backups=false&delete_connected_networks=false','DELETE')
          await poll(async()=>await api(path,'GET',undefined,true)===null,guard,20)
        }
        return
      }
      if(!job.provider) {
        await guard()
        await api(path,'PATCH',cfg)
        await sync(app,p,envs)
        await guard()
        await save('provider','uncertain')
        const started=await api('/deploy?uuid='+app,'POST')
        job.provider=uuid(started.deployments?.find(x=>x.resource_uuid===app)?.deployment_uuid ??
          (started.deployments?.length===1?started.deployments[0].deployment_uuid:null))
        await save('provider',job.provider)
      }
      check(job.provider!=='uncertain','上次部署回應不明，需先對帳',409)
      await log('等待 Coolify 建置結果')
      await poll(async()=>{
        const status=await api('/deployments/'+uuid(job.provider))
        check(!['failed','cancelled','canceled'].includes(status.status),'建置失敗或已取消',422)
        if(status.status!=='finished') return false
        check(status.commit===job.sha,'部署版本與核准的 commit 不一致',409)
        return true
      },guard,120)
      await log('正在檢查容器與 HTTPS','deploying')
      await poll(async()=>/^running[: ]+healthy$/.test((await api(path)).status) && await probe(p.pending||p.slug),guard,20)
      if(p.pending) {
        await guard()
        await api(path,'PATCH',{domains:address(p.pending)})
        await poll(async()=> (await api(path)).fqdn===address(p.pending) && await probe(p.pending),guard,15)
      }
    }
  }
}

export function simulator(ms=650) {
  return {
    async run({job,guard,log,save,p}) {
      await delay(ms)
      await guard()
      if(['delete','stop'].includes(job.action)) return
      if(!p.app) await save('app','demo-'+p.id)
      await log('模擬建置完成，正在檢查測試網址','deploying')
      await delay(ms)
      await guard()
    }
  }
}

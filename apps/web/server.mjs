import http from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {database} from '../../packages/database/index.mjs'
import {config,Problem,check} from '../../packages/policy.mjs'
import {portal} from './api.mjs'

export function server(db,c) {
  const handle=portal(db,c), limits=new Map()
  let ready,validUntil=0
  const health=()=>{
    if(Date.now()>=validUntil) {
      validUntil=Date.now()+3000
      ready=db.tx(async q=>{
        const row=await q.one("SELECT val FROM switches WHERE id='paused'")
        if(!row) return false
        if(!c.portalOnly) return true
        const identity=await q.one("SELECT current_user AS usr,current_schema() AS ns")
        return identity.usr==='wf_launch_app' && identity.ns==='wf_launch'
      }).catch(()=>false)
    }
    return ready
  }
  const assets=new Map([['/','index.html','text/html'],['/data.js','data.js','text/javascript'],['/ui.js','ui.js','text/javascript'],['/style.css','style.css','text/css']]
    .map(([path,file,type])=>[path,{type,data:readFileSync(new URL('./public/'+file,import.meta.url))}]))
  // The offline demo has no MFA and does not require npm dependencies.
  if(c.portalOnly && !c.closed) assets.set('/totp-qr.js',{
    type:'text/javascript',data:readFileSync(new URL(import.meta.resolve('qrcode-generator')))
  })
  return http.createServer({requestTimeout:20000},async(req,res)=>{
    const rid=randomUUID()
    res.setHeader('X-Request-Id',rid)
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      check(req.headers.host===new URL(c.origin).host,'不允許的主機',403)
      if(req.method==='GET' && req.url==='/api/health') {
        const ok=await health()
        res.statusCode=ok?200:503
        return res.end(JSON.stringify({ok}))
      }
      if(req.url==='/favicon.ico') { res.statusCode=204;return res.end() }
      const asset=assets.get(req.url.split('?')[0])
      if(asset && req.method==='GET') {
        res.setHeader('Content-Type',asset.type+'; charset=utf-8')
        return res.end(asset.data)
      }
      const login=['/api/login','/api/data/login'].includes(new URL(req.url,c.origin).pathname), write=req.method!=='GET'
      const group=req.socket.remoteAddress+':'+(login?'auth':write?'write':'get')
      const now=Date.now()
      if(limits.size>5000) for(const [k,v] of limits) if(v.until<now) limits.delete(k)
      if(!limits.has(group)||limits.get(group).until<now) limits.set(group,{until:now+60000,n:0})
      check(++limits.get(group).n<=(login?20:write?100:900),'操作太頻繁，請稍後重試',429)
      const chunks=[]
      let total=0
      for await(const part of req) {
        total+=part.length
        check(total<=(req.url==='/api/github/webhook'?2097152:163840),'請求過大',413)
        chunks.push(part)
      }
      const result=await handle(req,Buffer.concat(chunks),res,rid)
      res.end(JSON.stringify(result))
    } catch(e) {
      const known=e instanceof Problem
      res.statusCode=known?e.status:500
      if(!known) console.error('Internal error',rid,e.name,e.code||'')
      if(!c.closed && req.method!=='GET' && res.statusCode!==429) await db.tx(q=>q.audit('request',req.method,'api',String(res.statusCode),rid)).catch(()=>{})
      res.end(JSON.stringify({error:known?e.message:'系統暫時無法處理',request:rid}))
    }
  })
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const c=config()
  server(await database(c.env.DATABASE_URL),c).listen(Number(c.env.PORT||3100),'0.0.0.0')
}

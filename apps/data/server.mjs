import http from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {dataService} from './service.mjs'
import {Problem,check} from '../../packages/policy.mjs'

const key=Buffer.from(process.env.DATA_BRIDGE_KEY||'')
if(!key.length) {
  // Keep optional service dormant until the operator installs WF Data.
  setInterval(()=>{},86400000)
  await new Promise(()=>{})
}
check(key.length>=48,'缺少內部驗證設定')
const handle=dataService(process.env)
http.createServer({requestTimeout:15000},async(req,res)=>{
  res.setHeader('Content-Type','application/json')
  res.setHeader('Cache-Control','no-store')
  try {
    const supplied=Buffer.from(req.headers['x-wf-data']||'')
    check(req.method==='POST' && req.url==='/' && key.length===supplied.length && timingSafeEqual(key,supplied),'拒絕存取',403)
    let n=0
    const chunks=[]
    for await(const chunk of req) {
      n+=chunk.length
      check(n<=180000,'請求過大',413)
      chunks.push(chunk)
    }
    const data=await handle(JSON.parse(Buffer.concat(chunks).toString()))
    res.end(JSON.stringify(data))
  } catch(e) {
    const known=e instanceof Problem
    res.statusCode=known?e.status:500
    res.end(JSON.stringify({error:known?e.message:'WF Data 暫時無法處理'}))
  }
}).listen(3200,'0.0.0.0')

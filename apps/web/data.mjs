import {check,Problem} from '../../packages/policy.mjs'

export async function dataRequest(c,url,req,res,body,admin=false,request=fetch) {
  const prefix=admin?'/api/admin/data/':'/api/data/'
  const route=url.pathname.slice(prefix.length)
  const allowed=admin?/^users(?:\/[a-f0-9-]{36})?$/:/^(?:login|logout|me|tables(?:\/(?:starter|[a-f0-9-]{36})\/rows(?:\/[a-f0-9-]{36})?)?)$/
  check(url.pathname.startsWith(prefix)&&allowed.test(route),'無效的工作台路徑',404)
  const sid=(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith('__Host-wfd='))?.split('=')[1]||''
  const offset=Number(url.searchParams.get('offset')||'0')
  let response,result
  try {
    response=await request('http://wfdata:3200/',{
      method:'POST',headers:{'Content-Type':'application/json','X-WF-Data':c.env.DATA_BRIDGE_KEY},
      body:JSON.stringify({route,admin,method:req.method,body,sid:admin?'':sid,offset}),
      redirect:'error',signal:AbortSignal.timeout(35000)
    })
    result=await response.json()
  } catch {throw new Problem('WF Data 服務暫時無法連線',503)}
  check(response.ok,result.error||'無法完成操作',response.status)
  if(route==='login'||route==='logout') {
    const login=route==='login'
    if(login) check(/^[a-f0-9]{64}$/.test(result.ticket),'無法建立登入狀態',502)
    res.setHeader('Set-Cookie','__Host-wfd='+(login?result.ticket:'')+
      '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+(login?3600:0))
    return {ok:true}
  }
  return result
}

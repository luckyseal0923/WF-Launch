// CI-only page, served on loopback without access to real credentials.
import http from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import assert from 'node:assert/strict'

async function scenario() {
  const one=s=>document.querySelector(s)
  const must=(ok,msg)=>{if(!ok) throw Error(msg)}
  const waitFor=async selector=>{
    for(let i=0;i<100;i++){
      if(one(selector)) return one(selector)
      await new Promise(r=>setTimeout(r,10))
    }
    throw Error('Missing '+selector+' at '+location.hash+' on '+(one('form')?.dataset.task||'page')+' '+one('h1')?.textContent)
  }
  const step=async action=>{
    const el=await waitFor('[data-do="'+action+'"]')
    must(el,'Missing '+action)
    el.click()
    await new Promise(r=>setTimeout(r,20))
  }
  const set=(field,value)=>{
    const input=one('[name="'+field+'"]')
    must(input,'Missing field '+field)
    input.value=value
  }
  const submit=async()=>{
    one('[type=submit]').click()
    await new Promise(r=>setTimeout(r,20))
  }
  const starter={id:'starter',name:'範例清單',api_name:'wf_data_items',columns:[{name:'title',type:'text'}]}
  let tables=[starter],rows=[],enrolled=false
  const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
  window.confirm=()=>true
  window.fetch=async(path,opt={})=>{
    const payload=JSON.parse(opt.body||'{}')
    if(path==='/api/login' && payload.step==='password') return Response.json({next:enrolled?'verify':'enroll'})
    if(path==='/api/login' && payload.step==='enroll') return Response.json({next:'verify',secret,expiresIn:300000})
    if(path==='/api/info') return Response.json({portalOnly:true,hasData:true})
    if(path==='/api/data/login'||path==='/api/data/logout') return Response.json({ok:true})
    if(path==='/api/data/me') return Response.json({tables,email:'demo@example.invalid',url:'https://example.invalid',key:'dummy'})
    if(path==='/api/data/tables') {
      must(payload.name==='tasks'&&payload.columns[1].type==='integer','table payload')
      const t={...payload,id:crypto.randomUUID(),api_name:'wf_rows_test'}
      tables.push(t)
      return Response.json(t)
    }
    if(path.startsWith('/api/data/tables/')) {
      if(opt.method==='POST') rows=[{...payload,id:crypto.randomUUID()}]
      if(opt.method==='PATCH') rows=[{...rows[0],...payload}]
      if(opt.method==='DELETE') rows=[]
      return Response.json({rows})
    }
    throw Error('Unexpected request '+path)
  }
  try {
    history.replaceState(null,'','#data')
    await import('/ui.js')
    await waitFor('[data-task="data-login"]')
    set('email','test@example.invalid')
    set('password','dummy-password')
    await submit()
    await step('data-new')
    set('name','tasks')
    set('col','title')
    await step('data-field')
    const second=one('fieldset:last-child')
    second.querySelector('input').value='points'
    second.querySelector('select').value='integer'
    await submit()
    must(tables.length===2 && location.hash.includes(tables[1].id),'table navigation')
    await step('data-add')
    set('v_title','<strong>test</strong>')
    set('v_points','12')
    await submit()
    must(rows[0]?.points===12 && !one('td strong'),'record type or HTML escaping')
    await step('data-edit')
    set('v_points','23')
    await submit()
    must(rows[0]?.points===23,'record editing')
    await step('data-delete')
    must(rows.length===0,'delete')
    one('[data-value$="/connect"]').click()
    await new Promise(r=>setTimeout(r,20))
    must(one('pre')?.textContent.includes('wf_rows_test'),'code sample')
    await step('data-logout')
    must(one('[data-task="data-login"]'),'sign out')
    await import('/totp-qr.js')
    await step('nav')
    await waitFor('form[data-task="login"]')
    async function signIn() {
      set('email','admin@example.invalid')
      set('password','fake-admin-password')
      await submit()
    }
    await signIn()
    must(!one('canvas') && one('[name=step]').value==='enroll','explicit consent')
    await submit()
    const canvas=await waitFor('#totp-setup canvas:not([hidden])')
    must(canvas && !canvas.hidden && !one('#totp-setup details').open,'QR displayed, secret collapsed')
    const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    const scan=window.jsQR(image.data,image.width,image.height)
    must(scan,'decode rendered QR')
    const uri=new URL(scan.data)
    must(uri.protocol==='otpauth:' && uri.host==='totp' && uri.searchParams.get('secret')===secret,'TOTP key')
    must(uri.searchParams.get('issuer')==='WF Launch' && uri.searchParams.get('digits')==='6' && uri.searchParams.get('period')==='30','issuer and time step')
    must(one('#totp-setup code').textContent===secret,'manual key')
    await step('back-login')
    must(!one('canvas')&&!document.body.textContent.includes(secret),'clear enrollment')
    enrolled=true
    await signIn()
    must(one('[name=mfa]') && !one('canvas') && !one('#totp-setup'),'no QR on routine sign-in')
    document.body.dataset.test='passed'
  } catch(error) {
    document.body.dataset.test='failed'
    document.body.textContent=error.message+' '+(one('#notice')?.textContent||'')+' '+(one('.error')?.textContent||'')
  }
}
const root=new URL('../apps/web/public/',import.meta.url)
const html=(await readFile(new URL('index.html',root),'utf8')).replace('<script type="module" src="/ui.js"></script>','')
  .replace('</body>','<script src="/test-decoder.js"></script><script src="/scenario.js"></script></body>')
const server=http.createServer(async(req,res)=>{
  if(req.url==='/') {res.setHeader('Content-Type','text/html');return res.end(html)}
  if(req.url==='/scenario.js') {
    res.setHeader('Content-Type','text/javascript')
    return res.end('('+scenario.toString()+')()')
  }
  if(req.url==='/totp-qr.js'||req.url==='/test-decoder.js') {
    res.setHeader('Content-Type','text/javascript')
    return res.end(await readFile(new URL(import.meta.resolve(req.url==='/totp-qr.js'?'qrcode-generator':'jsqr'))))
  }
  if(!['/ui.js','/style.css','/data.js'].includes(req.url)) {res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/css')
  res.end(await readFile(new URL(req.url.slice(1),root)))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const {stdout}=await promisify(execFile)('google-chrome',[
    '--headless','--disable-background-networking','--disable-gpu','--no-first-run',
    '--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'
  ],{timeout:30000})
  assert.ok(stdout.includes('<body data-test="passed">'),stdout.split('<body').at(-1).slice(0,400))
  console.log('WF Data and authenticator QR scan tests passed')
} finally {server.close()}

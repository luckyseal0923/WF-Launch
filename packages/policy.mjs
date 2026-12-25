import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto'

export class Problem extends Error {
  constructor(message, status=400) { super(message); this.status = status }
}
export function check(ok, message='輸入資料不正確', status=400) {
  if (!ok) throw new Problem(message,status)
}
export function fields(obj, names='') {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype &&
    Object.keys(obj).every(k => names.split(' ').includes(k)), '欄位不符規格')
}
export const token = () => randomBytes(32).toString('hex')
export const hash = v => createHash('sha256').update(v).digest('hex')
export function vault(key) {
  const secret = Buffer.from(key,'base64')
  check(secret.length === 32, 'VAULT_KEY 必須是 32 bytes 的 Base64')
  return {
    seal(value,context) {
      const iv = randomBytes(12)
      const c = createCipheriv('aes-256-gcm', secret, iv)
      c.setAAD(Buffer.from(context))
      const data = Buffer.concat([c.update(value,'utf8'),c.final()])
      return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64')
    },
    open(value,context) {
      const buf = Buffer.from(value,'base64')
      const d = createDecipheriv('aes-256-gcm',secret,buf.subarray(0,12))
      d.setAAD(Buffer.from(context))
      d.setAuthTag(buf.subarray(12,28))
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString()
    }
  }
}
export function config(e=process.env, demo=false) {
  const list = k => (e[k] || '').toLowerCase().split(',').map(v=>v.trim()).filter(Boolean)
  const origin = demo ? 'http://127.0.0.1:' + (e.PORT || 3100) : e.ORIGIN
  const domain = demo ? 'apps.example.test' : e.APP_DOMAIN
  const portalOnly=!demo && e.WF_PORTAL_ONLY==='yes'
  const closed=portalOnly && e.WF_LOGIN_ENABLED!=='yes'
  if (portalOnly) {
    check(origin && new URL(origin).origin===origin && origin.startsWith('https://') &&
      /^postgres(ql)?:\/\//.test(e.DATABASE_URL) && e.VAULT_KEY,'平台連線設定不完整')
    if(!closed) check(e.ADMIN_ID && e.EMAIL_ALLOWLIST && e.SUPABASE_URL?.startsWith('https://') &&
      e.SUPABASE_KEY,'尚未完成身分驗證設定')
  } else if (!demo) {
    check(['ORIGIN','DATABASE_URL','VAULT_KEY','ADMIN_ID','SUPABASE_URL','SUPABASE_KEY',
      'APP_DOMAIN','GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET','GITHUB_APP_SLUG','WEBHOOK_SECRET',
      'GITHUB_OWNERS','EMAIL_ALLOWLIST','RESERVED_SLUGS'].every(k => !!e[k]),'缺少設定，請檢查 .env.example')
    check(e.DATABASE_URL !== ':memory:' && new URL(origin).origin===origin && origin.startsWith('https://') &&
      e.SUPABASE_URL.startsWith('https://') && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) &&
      e.WEBHOOK_SECRET.length >= 32 && e.RESTRICTED_INGRESS_VERIFIED === 'yes','請先完成受限網域與安全設定')
  }
  return { demo, portalOnly, closed, origin, domain, admin:e.ADMIN_ID, env:e, emails:list('EMAIL_ALLOWLIST'),
    vault:vault(demo ? randomBytes(32).toString('base64') : e.VAULT_KEY),
    owners:list('GITHUB_OWNERS'), webhook:demo ? token() : e.WEBHOOK_SECRET,
    reserved:new Set(['www','launch','admin','api','mail','coolify','auth','status','smtp','ftp','ns1','ns2',
      'dashboard','login','docs','dev','staging','cdn','shengxu',new URL(origin).hostname.split('.')[0],...list('RESERVED_SLUGS')]) }
}
export function slug(v,c) {
  check(typeof v==='string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(v) &&
    !v.startsWith('xn--') && !c.reserved.has(v),'網址名稱無效或已保留')
  return v
}
export function repository(v) {
  check(typeof v==='string' && /^https:\/\/github\.com\/[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_.-]{1,100}$/.test(v),
    '請填入 GitHub HTTPS 儲存庫網址')
  const name = v.slice(19).replace(/\.git$/i,'')
  check(!/\/\.*$/.test(name),'無效儲存庫')
  return name
}
export function label(v,max=80,min=1) {
  check(typeof v==='string' && v.trim().length>=min && v.length<=max && !/[\x00-\x1f\x7f]/.test(v),'文字長度或格式不符')
  return v.trim()
}
export function variable(v) {
  fields(v,'key value scope')
  check(typeof v.key==='string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(v.key) &&
    !/^(COOLIFY|NIXPACKS|RAILPACK|DOCKER|BUILDKIT|GIT_|LD_|WF_|SSH_|NODE_OPTIONS|NODE_PATH|PATH$|HOME$|PORT$|HOST$|USER$)/.test(v.key),
    '環境變數請使用大寫英文、數字及底線，避開系統保留名稱')
  check(typeof v.value==='string' && v.value.length>0 && v.value.length<=4096 && !/[\x00\r\n]/.test(v.value) &&
    ['build','runtime'].includes(v.scope),'請確認變數值與作用階段')
  return v
}
export function project(b,c) {
  fields(b,'name description repository branch slug template root port auto plan access variables purpose')
  check(b.purpose==='test' && (b.access??'restricted')==='restricted' && (b.plan??'trial')==='trial','僅限受控低風險測試')
  const root=b.root??'', port=b.port??(b.template==='static'?80:3000)
  check(typeof root==='string' && root.length<=128 && (!root || root.split('/').every(s=>/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(s)&&!s.includes('..'))),'請填入相對目錄')
  check((b.template==='static' && port===80) || (b.template==='node' && [3000,8080].includes(port)),'模板或連接埠未核准')
  check(typeof (b.auto??true)==='boolean')
  const variables=b.variables??[]
  check(Array.isArray(variables) && variables.length<=32 && new Set(variables.map(v=>variable(v).key)).size===variables.length)
  return {name:label(b.name),description:label(b.description??'',300,0),repo:repository(b.repository),
    branch:label(b.branch,160),slug:slug(b.slug,c),root,port,template:b.template,auto:Number(b.auto??true),variables}
}

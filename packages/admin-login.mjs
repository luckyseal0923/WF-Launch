import { check, fields, token, hash, Problem } from './policy.mjs'

// The control portal only accepts the administrator provisioned out of band.
// Supabase tokens stay server-side. A five-minute nonce is stored in a host-only cookie.
export function adminLogin(c, request=fetch) {
  const pending=new Map()
  const lifetime=300000
  async function call(path,body,bearer) {
    let response
    try {
      response=await request(c.env.SUPABASE_URL+'/auth/v1/'+path,{
        method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{apikey:c.env.SUPABASE_KEY,Authorization:'Bearer '+(bearer||c.env.SUPABASE_KEY),
          'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
    } catch { throw new Problem('登入服務暫時無法連線',503) }
    check(response.ok,path==='token?grant_type=password'?'請確認登入帳號與密碼':'驗證失敗，請確認驗證碼或重新登入',403)
    return response.json()
  }
  function identity(user) {
    check(user?.id===c.admin && user.email_confirmed_at && c.emails.includes(user.email.toLowerCase()),'此帳號未開放登入',403)
  }
  function remember(state) {
    const nonce=token()
    const key=hash(nonce)
    pending.set(key,state)
    setTimeout(()=>pending.delete(key),lifetime).unref()
    return nonce
  }
  return async function login(data,nonce) {
    fields(data,'email password step mfa')
    if(data.step==='password') {
      check(typeof data.email==='string' && c.emails.includes(data.email.trim().toLowerCase()) &&
        typeof data.password==='string' && data.password.length>0 && data.password.length<=512,'請確認登入帳號與密碼',403)
      const email=data.email.trim().toLowerCase()
      const session=await call('token?grant_type=password',{email,password:data.password})
      check(session.access_token,'請確認登入帳號與密碼',403)
      const user=await call('user',null,session.access_token)
      identity(user)
      check(user.email.toLowerCase()===email,'身分不符',403)
      const factors=(user.factors||[]).filter(f=>f.status==='verified')
      const factor=factors.find(f=>f.factor_type==='totp')
      check(!factors.length||factor,'此帳號需要其他驗證方式',403)
      const next=factor?'verify':'enroll'
      return {next,nonce:remember({jwt:session.access_token,factor:factor?.id,next,tries:0,expires:Date.now()+lifetime})}
    }
    const key=hash(nonce||''), s=pending.get(key)
    check(s && s.expires>Date.now() && s.next===data.step && s.tries<5,'驗證步驟已失效，請重新登入',403)
    pending.delete(key)
    if(data.step==='enroll') {
      const fresh=await call('user',null,s.jwt)
      identity(fresh)
      check(!fresh.factors?.some(f=>f.status==='verified'),'驗證器已變更，請重新登入',403)
      const r=await call('factors',{factor_type:'totp',friendly_name:'WF Launch '+token().slice(0,6),issuer:'WF Launch'},s.jwt)
      check(r.id && r.totp?.secret,'無法建立驗證器，請重新登入',403)
      const expiresIn=s.expires-Date.now()
      check(expiresIn>0,'驗證步驟已失效，請重新登入',403)
      return {next:'verify',secret:r.totp.secret,expiresIn,nonce:remember({...s,factor:r.id,next:'verify'})}
    }
    try {
      check(typeof data.mfa==='string' && /^\d{6}$/.test(data.mfa),'請輸入六位數驗證碼')
      const path='factors/'+s.factor
      const challenge=await call(path+'/challenge',{},s.jwt)
      const result=await call(path+'/verify',{challenge_id:challenge.id,code:data.mfa},s.jwt)
      check(result.access_token,'驗證失敗',403)
      const user=await call('user',null,result.access_token)
      identity(user)
      check(user.factors?.some(f=>f.id===s.factor && f.status==='verified' && f.factor_type==='totp'),'驗證器尚未啟用',403)
      return {profile:{id:user.id,email:user.email.toLowerCase(),role:'admin'}}
    } catch(err) {
      if(++s.tries<5 && Date.now()<s.expires) pending.set(key,s)
      throw err
    }
  }
}

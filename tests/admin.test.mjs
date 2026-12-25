import test from 'node:test'
import assert from 'node:assert/strict'
import {adminLogin} from '../packages/admin-login.mjs'

function fixture(enrolled=false) {
  const admin='demo-id',email='admin@example.test'
  const c={admin,emails:[email],env:{SUPABASE_URL:'https://auth.example.test',SUPABASE_KEY:'public'}}
  const request=async(url,opts)=>{
    const path=new URL(url).pathname.slice('/auth/v1/'.length)
    assert.ok(opts.headers.apikey)
    if(path==='token') return Response.json({access_token:'first'})
    if(path==='user') return Response.json({id:admin,email,email_confirmed_at:'today',
      factors:enrolled?[{id:'factor-id',status:'verified',factor_type:'totp'}]:[]})
    if(path==='factors') return Response.json({id:'factor-id',totp:{secret:'test-setup-value'}})
    if(path==='factors/factor-id/challenge') return Response.json({id:'test-challenge'})
    if(path==='factors/factor-id/verify' && JSON.parse(opts.body).code==='654321'){
      enrolled=true
      return Response.json({access_token:'second'})
    }
    return Response.json({},{status:400})
  }
  return {login:adminLogin(c,request),credentials:{step:'password',email,password:'test-data'}}
}
test('admin explicitly enrolls, verifies and cannot replay challenge',async()=>{
  const {login,credentials}=fixture()
  await assert.rejects(login({...credentials,email:'not-admin@example.test'}))
  const first=await login(credentials)
  assert.equal(first.next,'enroll')
  assert.equal(first.profile,undefined)
  const verify={step:'verify',mfa:'654321'}
  await assert.rejects(login(verify,first.nonce))
  const second=await login({step:'enroll'},first.nonce)
  assert.equal(second.next,'verify')
  assert.ok(second.expiresIn>0 && second.expiresIn<=300000)
  assert.equal(second.secret,'test-setup-value')
  await assert.rejects(login(verify,first.nonce))
  await assert.rejects(login({...verify,mfa:'000000'},second.nonce))
  assert.equal((await login(verify,second.nonce)).profile.role,'admin')
  await assert.rejects(login(verify,second.nonce))
})
test('verified MFA cannot be replaced by re-enrollment or skipped',async()=>{
  const {login,credentials}=fixture(true)
  const first=await login(credentials)
  assert.equal(first.next,'verify')
  assert.equal(first.secret,undefined)
  await assert.rejects(login({step:'enroll'},first.nonce))
  for(let i=0;i<5;i++) await assert.rejects(login({step:'verify',mfa:'000000'},first.nonce))
  await assert.rejects(login({step:'verify',mfa:'654321'},first.nonce))
})

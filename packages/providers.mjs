import { createHmac, timingSafeEqual } from 'node:crypto'
import { check, Problem, repository, hash, token } from './policy.mjs'

async function remote(url, method='GET', body, headers={}) {
  let r
  try {
    r=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Accept:'application/json','Content-Type':'application/json',...headers},
      body:body===undefined?undefined:JSON.stringify(body)})
  } catch { throw new Problem('外部服務連線失敗',503) }
  check(r.ok,'請確認驗證碼、授權或服務設定',r.status>=500?503:403)
  return r.status===204 ? {} : r.json()
}

export function auth(c) {
  const api=(path,data,jwt)=>remote(c.env.SUPABASE_URL+'/auth/v1/'+path,data?'POST':'GET',data,
    {apikey:c.env.SUPABASE_KEY,...(jwt?{Authorization:'Bearer '+jwt}:{})})
  return {
    async login({email,code,mfa}) {
      check(typeof email==='string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length<=254)
      email=email.toLowerCase()
      check(c.emails.includes(email)||c.emails.includes('@'+email.split('@')[1]),'此信箱尚未開放申請',403)
      if (!code) {
        await api('otp',{email,create_user:true})
        return null
      }
      check(typeof code==='string' && /^\d{6,10}$/.test(code))
      const session=await api('verify',{email,token:code,type:'email'})
      const user=await api('user',null,session.access_token)
      check(user.email_confirmed_at && user.email.toLowerCase()===email && user.id,'信箱驗證失敗',403)
      const role=user.id===c.admin ? 'admin' : 'developer'
      const factor=user.factors?.find(f=>f.factor_type==='totp'&&f.status==='verified')
      if (role==='admin'||factor) {
        check(factor && typeof mfa==='string' && /^\d{6}$/.test(mfa),'請確認已設定並填入多因素驗證碼，重新索取信箱驗證碼',403)
        const path='factors/'+factor.id
        const challenge=await api(path+'/challenge',{},session.access_token)
        const proof=await api(path+'/verify',{challenge_id:challenge.id,code:mfa},session.access_token)
        check(proof.access_token && (await api('user',null,proof.access_token)).id===user.id,'MFA 未通過',403)
      }
      return {id:user.id,email,role}
    }
  }
}

export const examples=[
  {name:'wf-demo/atlas-web',id:'101',installation:'901',private:false,branch:'main'},
  {name:'wf-demo/shift-api',id:'102',installation:'901',private:true,branch:'main'},
  {name:'wf-demo/course-kit',id:'103',installation:'901',private:false,branch:'develop'}
]
export function github(c) {
  const env=c.env, callback=c.origin+'/api/github/callback'
  const api=(p,key)=>remote('https://api.github.com'+p,'GET',undefined,key?{Authorization:'Bearer '+key}:{})
  const credential=u=>u.github ? c.vault.open(u.github,'github:'+u.id) : null
  async function pages(path,key,field) {
    const values=[]
    for(let i=1;i<=10;i++) {
      const body=await api(path+'?per_page=100&page='+i,key)
      const rows=field?body[field]:body
      values.push(...rows)
      if(rows.length<100) break
    }
    return values
  }
  async function list(u) {
    if(c.demo) return examples
    const key=credential(u)
    if(!key) return []
    const installs=await pages('/user/installations',key,'installations'), result=[]
    for(const item of installs) {
      if(item.suspended_at || !c.owners.includes(item.account.login.toLowerCase())) continue
      const repos=await pages('/user/installations/'+item.id+'/repositories',key,'repositories')
      for(const repo of repos) {
        if(repo.owner.id!==item.account.id || repo.archived || repo.disabled || !repo.permissions?.push) continue
        result.push({name:repo.full_name,id:String(repo.id),installation:String(item.id),private:repo.private,branch:repo.default_branch})
      }
    }
    return result
  }
  async function resolve(u,name,branch,expected) {
    repository('https://github.com/'+name)
    let repo, key
    if(!c.demo && !expected?.installation && (env.PUBLIC_REPOS||'').split(',').includes(name)) {
      const r=await api('/repos/'+name)
      check(!r.private && r.full_name===name && !r.archived && !r.disabled,'此儲存庫不可使用',403)
      repo={id:String(r.id),installation:'',name,branch:r.default_branch,private:false}
    } else {
      repo=(await list(u)).find(r=>r.name===name)
      if(!c.demo) key=credential(u)
    }
    check(repo && (!expected || (repo.id===expected.repo_id && repo.installation===expected.installation)),
      '未授權此儲存庫，請重新連結 GitHub 或確認寫入權限',403)
    const branches=c.demo?[repo.branch,'preview'].map(b=>({name:b,sha:hash(name+b).slice(0,40)})):
      (await pages('/repos/'+name+'/branches',key)).map(b=>({name:b.name,sha:b.commit.sha}))
    const head=branches.find(b=>b.name===(branch||repo.branch))
    check(head && /^[a-f0-9]{40}$/.test(head.sha),'分支不存在或尚無提交',409)
    return {...repo,branches,sha:head.sha}
  }
  return {list,resolve,
    async authorize(q,session) {
      const state=token(), verifier=token()
      const challenge=Buffer.from(hash(verifier),'hex').toString('base64url')
      await q.all('UPDATE sessions SET oauth=? WHERE id=?',JSON.stringify({state,verifier,expires:Date.now()+600000}),session)
      return 'https://github.com/login/oauth/authorize?'+new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,
        state,redirect_uri:callback,code_challenge:challenge,code_challenge_method:'S256'})
    },
    async exchange(user,code,verifier) {
      const res=await remote('https://github.com/login/oauth/access_token','POST',{
        client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:callback,code_verifier:verifier})
      check(res.access_token,'GitHub 授權失敗',403)
      const profile=await api('/user',res.access_token)
      check(profile.id && (!user.github_id||user.github_id===String(profile.id)),'GitHub 身分不符',403)
      return {id:String(profile.id),secret:c.vault.seal(res.access_token,'github:'+user.id)}
    }
  }
}
export function signed(raw,header,secret) {
  const digest='sha256='+createHmac('sha256',secret).update(raw).digest('hex')
  return typeof header==='string' && /^sha256=[a-f0-9]{64}$/.test(header) &&
    timingSafeEqual(Buffer.from(digest),Buffer.from(header))
}

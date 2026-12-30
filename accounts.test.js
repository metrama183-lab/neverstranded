import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createAccounts } from './accounts.js'

async function fixture(t,env={}) {
  const folder = await mkdtemp(join(tmpdir(),'neverstranded-test-'))
  const mail = []
  const server = createServer((req,res)=>accounts.handle(req,res))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const accounts = await createAccounts({origin,folder,env,send:async message=>{mail.push(message)}})
  t.after(async()=>{
    server.close()
    accounts.close()
    await rm(folder,{recursive:true,force:true})
  })
  function device(ip) {
    const cookies = new Map()
    return async (path, data={})=>{
      const response = await fetch(origin+'/api/'+path,{
        method:'POST',body:JSON.stringify(data),
        headers:{origin,'content-type':'application/json','x-forwarded-for':ip,
          cookie:Array.from(cookies,([k,v])=>`${k}=${v}`).join('; ')}
      })
      for (const cookie of response.headers.getSetCookie()) {
        const [name,value] = cookie.split(';')[0].split('=')
        if (value) cookies.set(name,value)
        else cookies.delete(name)
      }
      const json = await response.json()
      return {...json,status:response.status}
    }
  }
  return {device,mail,origin}
}

const user = () => ({name:'Test Rider', email:`${randomUUID()}@example.org`, password:randomUUID()})
const route = {network:'us',a:{name:'North',id:'101'},b:{name:'South',id:'102'},start:390,deadline:480,walk:0}

test('private routes sync across devices; reminders exclude notification permission',async t=>{
  const {device} = await fixture(t)
  const phone = device('127.0.0.1'), laptop = device('127.0.0.2'), guest = device('127.0.0.3')
  const owner = user()
  assert.equal((await phone('auth/sign-up/email',owner)).status,200)
  const initial = await phone('profile')
  assert.equal(initial.user.email,owner.email)
  const data = {expected:initial.user.id,version:0,saved:[route],routine:{...route,week:[1,3],leave:400,lead:15,notify:true}}
  assert.equal((await phone('profile/save',data)).version,1)
  assert.equal((await laptop('auth/sign-in/email',owner)).status,200)
  const copy = await laptop('profile')
  assert.deepEqual(copy.saved,[route])
  assert.equal(copy.routine.notify,undefined)
  assert.equal((await laptop('profile/save',data)).status,409)
  assert.equal((await guest('profile')).user,null)
  assert.equal((await guest('auth/sign-up/email',user())).status,200)
  assert.deepEqual((await guest('profile')).saved,[])
  assert.equal((await phone('auth/sign-out')).status,200)
  assert.equal((await phone('profile')).user,null)
  assert.equal((await laptop('profile/save',{...data,version:1,saved:[],routine:null})).status,200)
  assert.deepEqual((await laptop('profile')).saved,[])
})

test('reset email returns to the app and revokes existing sessions', async t=>{
  const {device,mail,origin} = await fixture(t)
  const app = device('127.0.0.4')
  const account = user()
  await app('auth/sign-up/email',account)
  const response = await app('auth/request-password-reset',{email:account.email,redirectTo:origin+'/'})
  assert.equal(response.status,200)
  assert.equal(mail.length,1)
  const redirect = await fetch(mail[0].url,{redirect:'manual',headers:{'x-forwarded-for':'127.0.0.4'}})
  const url = new URL(redirect.headers.get('location'))
  assert.equal(url.origin,origin)
  const newPassword = randomUUID()
  const reset = await app('auth/reset-password',{newPassword,token:url.searchParams.get('token')})
  assert.equal(reset.status,200)
  assert.equal((await app('profile')).user,null)
  assert.equal((await app('auth/sign-in/email',{email:account.email,password:newPassword})).status,200)
})

test('mail-enabled signup waits for confirmation; delivery is mocked',async t=>{
  const {device,mail,origin} = await fixture(t,{SMTP_URL:'smtp://localhost',MAIL_FROM:'test@example.org'})
  const app = device('127.0.0.5')
  const account = user()
  const signup = await app('auth/sign-up/email',{...account,callbackURL:'/?verified=1'})
  assert.equal(signup.status,200)
  assert.equal(signup.token,null)
  assert.equal((await app('profile')).user,null)
  assert.equal(mail.length,1)
  const verified = await fetch(mail[0].url,{redirect:'manual',headers:{'x-forwarded-for':'127.0.0.5'}})
  assert.equal(new URL(verified.headers.get('location'),origin).search,'?verified=1')
  assert.equal((await app('auth/sign-in/email',account)).status,200)
  assert.equal((await app('profile')).user.email,account.email)
})

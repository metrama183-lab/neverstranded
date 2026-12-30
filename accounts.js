import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID, createHmac } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import nodemailer from 'nodemailer'

function localSecret(folder) {
  const file = join(folder, 'auth.key')
  try {
    writeFileSync(file, randomBytes(48).toString('base64url'), { mode: 0o600, flag: 'wx' })
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
  }
  return readFileSync(file, 'utf8')
}

function route(input) {
  const { network, start, deadline, walk } = input
  const stop = ({ id, name }) => {
    if (typeof id !== 'string' || !/^[\w-]{1,25}$/.test(id) ||
        typeof name !== 'string' || !name.trim() || name.length > 200) throw new RangeError()
    return { id, name:name.trim() }
  }
  const a = stop(input.a), b = stop(input.b)
  if (!['it','us'].includes(network) || a.id === b.id || !Number.isInteger(start) ||
      !Number.isInteger(deadline) || start < 0 || deadline <= start || deadline >= 1440 ||
      ![0,8,12].includes(walk)) throw new RangeError()
  return { network, a, b, start, deadline, walk }
}

function profile(body) {
  if (!Array.isArray(body.saved) || body.saved.length > 50) throw new RangeError()
  const saved = body.saved.map(route)
  let routine = null
  if (body.routine !== null) {
    const { week, leave, lead } = body.routine
    if (!Array.isArray(week) || !week.length || week.length > 7 ||
        week.some(d => !Number.isInteger(d) || d < 0 || d > 6) ||
        !Number.isInteger(leave) || leave < 30 || leave >= 1440 ||
        ![5,10,15,20,30].includes(lead)) throw new RangeError()
    routine = {...route(body.routine),week:[...new Set(week)],leave,lead}
  }
  return {saved,routine}
}

export async function createAccounts({ origin, folder, env = process.env, send }) {
  const local = ['localhost','127.0.0.1'].includes(new URL(origin).hostname)
  if (!local && (!origin.startsWith('https://') || !env.SMTP_URL || !env.MAIL_FROM || !env.BETTER_AUTH_SECRET)) {
    throw Error('A public pilot requires HTTPS, SMTP_URL, MAIL_FROM and BETTER_AUTH_SECRET')
  }
  mkdirSync(folder, { recursive:true, mode:0o700 })
  const secret = env.BETTER_AUTH_SECRET || localSecret(folder)
  if (secret.length < 32) throw Error('BETTER_AUTH_SECRET must be at least 32 characters')
  const db = new DatabaseSync(join(folder, 'accounts.sqlite'))
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  const smtp = env.SMTP_URL && env.MAIL_FROM ? nodemailer.createTransport(env.SMTP_URL) : null
  const mail = send || (async ({user,url},subject) => {
    const text = `NeverStranded\n\n${subject}\n${url}\n\nSe non hai richiesto questa operazione ignora il messaggio.\nIf you did not request this, ignore this message.`
    if (smtp) {
      await smtp.sendMail({from:env.MAIL_FROM,to:user.email,subject,text})
    } else {
      const outbox = join(folder,'mail')
      mkdirSync(outbox, {recursive:true,mode:0o700})
      writeFileSync(join(outbox,`${Date.now()}-${randomUUID()}.txt`),text,{mode:0o600,flag:'wx'})
    }
  })
  const providers = {}
  for (const key of ['google','apple']) {
    const clientId = env[`${key.toUpperCase()}_CLIENT_ID`]
    const clientSecret = env[`${key.toUpperCase()}_CLIENT_SECRET`]
    if (clientId && clientSecret && (key !== 'apple' || !local)) providers[key] = {clientId,clientSecret}
  }
  const verify = !!smtp || !local
  const auth = betterAuth({
    appName:'NeverStranded', baseURL:origin, secret, database:db,
    trustedOrigins:[origin,...(providers.apple ? ['https://appleid.apple.com'] : [])],
    advanced:{cookiePrefix:'neverstranded',useSecureCookies:origin.startsWith('https://')},
    account:{accountLinking:{enabled:false}},
    socialProviders:providers,
    emailAndPassword:{
      enabled:true, minPasswordLength:12, maxPasswordLength:128, requireEmailVerification:verify,
      revokeSessionsOnPasswordReset:true, resetPasswordTokenExpiresIn:900,
      sendResetPassword:data => mail(data,'Reimposta la password / Reset password · 15 min')
    },
    emailVerification:{
      sendOnSignUp:verify, sendOnSignIn:verify, autoSignInAfterVerification:false,
      sendVerificationEmail:data => mail(data,'Conferma email / Verify email')
    },
    session:{expiresIn:7*86400, updateAge:86400},
    rateLimit:{enabled:true,window:60,max:90,customRules:{
      '/sign-up/email':{window:60,max:5}, '/sign-in/email':{window:60,max:10},
      '/request-password-reset':{window:60,max:3}
    }}
  })
  const migration = await getMigrations(auth.options)
  await migration.runMigrations()
  db.exec(`CREATE TABLE IF NOT EXISTS journeys(
    owner TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL DEFAULT '{"saved":[],"routine":null}'
  )`)
  const handleAuth = toNodeHandler(auth)
  const session = req => auth.api.getSession({headers:fromNodeHeaders(req.headers)})
  const config = {providers:Object.keys(providers),verify,localMail:!smtp}
  const read = user => {
    const row = db.prepare('SELECT version,payload FROM journeys WHERE owner=?').get(user.id)
    return {user:{id:user.id,name:user.name,email:user.email},version:row.version,...JSON.parse(row.payload)}
  }
  async function handle(req,res) {
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    const respond = (code,data) => {
      res.writeHead(code, {'Content-Type':'application/json'})
      res.end(JSON.stringify(data))
    }
    if (req.url.startsWith('/api/auth/')) return handleAuth(req,res)
    if (req.method !== 'POST' || req.headers.origin !== origin ||
        req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(403,{})
    const current = await session(req)
    if (!current) return respond(200,{...config,user:null})
    const {user} = current
    db.prepare('INSERT OR IGNORE INTO journeys(owner) VALUES (?)').run(user.id)
    if (req.url === '/api/profile') return respond(200,{...config,...read(user)})
    if (req.url !== '/api/profile/save') return respond(404,{})
    let body, data
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 131072) return respond(413,{})
        chunks.push(chunk)
      }
      body = JSON.parse(Buffer.concat(chunks).toString())
      if (body.expected !== user.id || !Number.isSafeInteger(body.version)) return respond(409,{})
      data = profile(body)
    } catch { return respond(400,{}) }
    const updated = db.prepare('UPDATE journeys SET payload=?,version=version+1 WHERE owner=? AND version=?')
      .run(JSON.stringify(data), user.id, body.version)
    if (!updated.changes) return respond(409,{})
    return respond(200,{...config,...read(user)})
  }
  async function reporter(req) {
    if (!req.headers.cookie) return null
    const current = await session(req)
    if (!current) return null
    return createHmac('sha256',secret).update('reports:' + current.user.id).digest('hex').slice(0,32)
  }
  return {handle,reporter,close:()=>db.close()}
}

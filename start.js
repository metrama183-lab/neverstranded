import { createServer, request } from 'node:http'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { createAccounts } from './accounts.js'

process.umask(0o077)
const port = Number(process.env.PORT || 4173)
const base = new URL(process.env.BETTER_AUTH_URL || `http://localhost:${port}`)
const host = process.env.HOST || '127.0.0.1'
if (['localhost','127.0.0.1'].includes(base.hostname) && host !== '127.0.0.1') {
  throw Error('Local accounts must listen on loopback. Configure an HTTPS BETTER_AUTH_URL first.')
}
const accounts = await createAccounts({origin:base.origin,folder:resolve('data/private')})
// The public listener owns cookies. Python receives only public transit requests.
const child = spawn('python3',['server.py'],{
  stdio:['ignore','pipe','inherit'],env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:'0'}
})
const lines = createInterface({input:child.stdout})
const server = createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  try {
    if (req.headers.host !== base.host) {
      if (req.method === 'GET' && req.headers.host === `127.0.0.1:${port}` && base.hostname === 'localhost') {
        res.writeHead(302,{Location:base.origin+'/'})
      } else res.writeHead(421)
      return res.end()
    }
    if (req.url.startsWith('/api/auth/') || req.url.startsWith('/api/profile')) {
      // A reverse proxy must only pass a sanitized client IP. Ignore arbitrary
      // forwarding headers on the direct development listener.
      if (base.protocol === 'http:') req.headers['x-forwarded-for'] = req.socket.remoteAddress
      return await accounts.handle(req,res)
    }
    let payload
    if (req.method === 'POST') {
      const length = Number(req.headers['content-length'])
      if (!Number.isInteger(length) || length < 1 || length > 16384 ||
          req.headers['content-type']?.split(';')[0] !== 'application/json' ||
          (req.headers.origin && req.headers.origin !== base.origin)) {
        res.writeHead(400)
        return res.end()
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      payload = Buffer.concat(chunks)
      if (req.url === '/api/reports') {
        const id = await accounts.reporter(req)
        if (id) payload = Buffer.from(JSON.stringify({...JSON.parse(payload.toString()),device:id}))
      }
    }
    const proxy = request({
      hostname:'127.0.0.1',port:internalPort,path:req.url,method:req.method,
      headers:payload ? {'Content-Type':'application/json','Content-Length':payload.length} : {}
    }, reply => {
      res.writeHead(reply.statusCode,reply.headers)
      reply.pipe(res)
    })
    proxy.on('error',()=>{ if (!res.headersSent) res.writeHead(502); res.end() })
    proxy.end(payload)
  } catch {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})

let internalPort
lines.once('line',line => {
  internalPort = Number(line.split(':').at(-1))
  if (!internalPort) throw Error('Transit server failed to bind')
  server.listen(port,host,()=>console.log(`NeverStranded • ${base.origin}`))
})
child.once('exit',code=>{server.close(); accounts.close(); process.exitCode = code ?? 0})
process.once('exit',()=>child.kill())
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill())

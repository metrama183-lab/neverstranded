import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

await mkdir('dist', { recursive: true })
await cp('public', 'dist', { recursive: true })
const { metafile } = await build({
  entryPoints: ['app.js'], bundle: true, minify: true, outdir: 'dist', metafile: true,
  external: ['/bus.svg'],
  loader: { '.woff2': 'file', '.png': 'file' }, assetNames: 'assets/[name]-[hash]'
})
const files = [...(await readdir('public')).map(f => '/' + f), ...Object.keys(metafile.outputs).map(f => f.slice(4))]
const hash = createHash('sha256')
for (const file of files) hash.update(await readFile('dist' + file))
const version = hash.digest('hex').slice(0, 12)
const assets = ['/', ...files]
await writeFile('dist/sw.js', `
const name = 'neverstranded-${version}'
const assets = ${JSON.stringify(assets)}
self.addEventListener('install', e => e.waitUntil(
  caches.open(name).then(cache => cache.addAll(assets)).then(() => self.skipWaiting())
))
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('neverstranded-') && k !== name)
    .map(k => caches.delete(k)))).then(() => self.clients.claim())
))
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows =>
    windows.length ? windows[0].focus() : self.clients.openWindow('/')
  ))
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || !assets.includes(url.pathname)) return
  e.respondWith(caches.open(name).then(cache => cache.match(url.pathname)).then(hit => hit || fetch(e.request)))
})`)

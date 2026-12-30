// Guest journeys are local. Signed-in journeys live on the server and in
// memory only: never fall back to the guest namespace on a failed save.
export const local = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem('ns.' + key)) ?? fallback } catch { return fallback }
  },
  set(key, value) {
    try { localStorage.setItem('ns.' + key, JSON.stringify(value)); return true } catch { return false }
  }
}
export const account = { user:null, providers:[], ready:false }
export const saved = []
const memory = new Map()
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ns.account') : null
let initialized = false, writing = false, revision = 0

export const storage = {
  get(key, fallback) {
    if (!account.user || ['device','lang'].includes(key)) return local.get(key,fallback)
    if (key === 'learning' || key === 'notify') return local.get(`${key}.${account.user.id}`,fallback)
    return memory.get(key) ?? fallback
  },
  set(key, value) {
    if (!account.user || ['device','lang'].includes(key)) return local.set(key,value)
    if (key === 'learning' || key === 'notify') return local.set(`${key}.${account.user.id}`,value)
    memory.set(key,value)
    return true
  }
}

export async function request(path, data = {}) {
  const response = await fetch('/api/'+path, {
    method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store',
    body:JSON.stringify(data), signal:AbortSignal.timeout(15000)
  })
  const payload = await response.json()
  if (!response.ok) throw Error(payload.code || String(response.status))
  return payload
}

function apply(data) {
  Object.assign(account,data,{ready:true})
  saved.splice(0,saved.length,...(data.user ? data.saved : local.get('saved',[])))
  if (data.user) memory.set('routine',data.routine && {...data.routine,notify:storage.get('notify',false)})
}

export async function refreshProfile() {
  if (writing) return false
  const check = ++revision
  try {
    const data = await request('profile')
    if (check !== revision) return false
    if (initialized && data.user?.id !== account.user?.id) {
      location.replace('/')
      return false
    }
    const changed = !account.ready || data.version !== account.version || data.user?.name !== account.user?.name
    if (changed) apply(data)
    return changed
  } catch {
    if (!initialized) saved.push(...local.get('saved',[]))
    account.ready = false
    return true
  } finally { initialized = true }
}

export async function savePrivate(changes) {
  if (!account.user) {
    for (const [key,value] of Object.entries(changes)) {
      if (!local.set(key,value)) throw Error('storage')
    }
    if (changes.saved) saved.splice(0,saved.length,...changes.saved)
    return
  }
  if (writing) throw Error('busy')
  writing = true
  revision++
  try {
    const data = await request('profile/save',{
      expected:account.user.id,version:account.version,saved,routine:account.routine,...changes
    })
    if (!data.user) throw Error('expired')
    if ('routine' in changes) storage.set('notify',Boolean(changes.routine?.notify))
    apply(data)
    channel?.postMessage('update')
  } catch (error) {
    writing = false
    if (error.message === '409' || error.message === 'expired') await refreshProfile()
    throw error
  } finally { writing = false }
}

export function sessionChanged() {
  channel?.postMessage('session')
  location.replace('/?profile=1')
}

export function watchProfile(render) {
  async function check() {
    if (!document.hidden && await refreshProfile()) render()
  }
  if (channel) channel.onmessage = e => e.data === 'session' ? location.replace('/') : check()
  window.addEventListener('online',check)
  document.addEventListener('visibilitychange',check)
  window.addEventListener('pageshow',e=>{ if (e.persisted) check() })
  setInterval(()=>{ if (account.user) check() },45000)
}

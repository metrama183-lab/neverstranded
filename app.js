import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './style.css'
import { $, api, button, circle, dialog, html as h, icon, modal, storage, t, toast, toggleLanguage, saveError } from './ui.js'
import { account, refreshProfile, saved, savePrivate, watchProfile } from './profile.js'
import { handleReturn, showAccount } from './account-ui.js'
import { example, hhmm, localTime, rank, rides } from './planner.js'
import { search } from './search.js'
import { answer } from './assistant.js'
import { scenario } from './history.js'
import { dashboard } from './insights.js'
import { checkReminder, exportCalendar, forget, install, learn, nextQuery, recommended, routine, routineCard, setup } from './routine-ui.js'
import { details, header, journey, labels, networkName, reportButtons, route, tag } from './views.js'

const device = storage.get('device', Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join(''))
storage.set('device', device)
let trip, state, result, page, map, busy = false
const same = item => item.network === trip.network && item.a.id === trip.a.id && item.b.id === trip.b.id && item.start === trip.start
const keys = () => [...new Set(trip.plans.flatMap(p => rides(p).map(l => l.key)))]
const inWindow = l => trip.demo || (Date.now()/1000 >= Number(l.key.split('.')[1])-900 && Date.now()/1000 <= Number(l.key.split('.')[1])+2700)
const err = () => t('Aggiornamento non riuscito. Riprova.', 'Update failed. Please retry.')

function openTrip(data, cached = false) {
  trip = data
  state = { reports: {}, live: {}, filter: 'all', blocked: [], cached, deadline: trip.deadline, actions: [],
    history:trip.demo ? scenario() : [], period:'all' }
  if (!cached) learn(trip)
  if (!trip.demo && !cached && !storage.set('last', data)) toast(t('Salvataggio offline non riuscito.', 'Could not save offline.'))
  page = 'trip'
  render()
  window.scrollTo(0,0)
  sync()
}

function render() {
  const {day, now} = localTime(trip.network)
  state.today = day
  state.now = trip.demo ? trip.now : day === trip.day ? now : day < trip.day ? trip.start : 1440
  result = rank(trip.plans, state)
  header(page)
  $('main').innerHTML = checkReminder(trip,result,state.history) + (page === 'trip' ? journey(trip, state, result, saved.some(same)) :
    page === 'reports' ? reportsPage() : page === 'insights' ? dashboard(trip,state) : savedPage())
}

async function sync() {
  if (!trip) return
  checkReminder(trip,result,state.history)
  if (trip.demo || document.hidden || state.syncing) return
  const original = state
  state.syncing = true
  const watch = trip.network === 'us' && trip.day === localTime('us').day
  const ids = [...new Set(trip.plans.flatMap(p => rides(p).map(l => l.trip)))].slice(0,20)
  const refreshHistory = !state.historyAt || Date.now()-state.historyAt > 300000
  const [reports, vehicles, history] = await Promise.allSettled([
    api('reports', { keys: keys(), device }), watch ? api('live', {trips:ids}) : {},
    refreshHistory ? api('insights',{network:trip.network}) : state.history
  ])
  if (original !== state) return
  state.history = history.value || []
  state.historyError = !history.value
  if (refreshHistory && history.value) state.historyAt = Date.now()
  state.syncing = false
  state.live = vehicles.value || {}
  if (reports.value && !busy && !state.ignorePending) state.reports = reports.value
  state.ignorePending = false
  state.error = !reports.value || !vehicles.value
  if (!reports.value) {
    for (const [key, group] of Object.entries(state.reports)) {
      if (group.expires * 1000 <= Date.now()) delete state.reports[key]
    }
  }
  if (!dialog.open && !busy) render()
}

function reportsPage() {
  const seen = new Set()
  const incidents = Object.values(state.reports)
  const sum = kind => incidents.reduce((n,r) => n + (r.counts[kind] || 0), 0)
  const rows = result.list.map((p, i) => {
    const l = p.first, report = l.report
    if (seen.has(l.key)) return ''
    seen.add(l.key)
    return `<article class="card report">
      <div class="line"><h2>${tag(l)} ${hhmm(l.scheduled)}</h2>
      ${report.mine ? button(`report:${i}:undo`, t('Ritira', 'Withdraw'), 'undo', 'text') : ''}</div>
      <p>${h(l.origin)} → ${h(l.destination)}</p>
      <p>${Object.entries(report.counts || {}).map(([k,n]) => `${h(labels()[k])} × ${n}`).join(' · ') ||
        t('Nessuna segnalazione recente', 'No recent reports')}</p>
      ${inWindow(l) ? reportButtons(i) : `<small>${t('Segnalazioni da 15 min prima a 45 min dopo la partenza.', 'Reporting opens 15 min before and closes 45 min after departure.')}</small>`}
    </article>`
  }).join('')
  return `<div class="intro"><h1>${t('Segnalazioni','Reports')}</h1>${button('trip', t('Torna al viaggio','Back to trip'), 'trip','outline')}</div>
    <p>${networkName(trip)} · ${trip.demo ? t('Esempio privato','Private demo') : t('Segnalazioni anonime per la tua fermata. Scadono dopo 15 minuti.', 'Anonymous boarding-stop reports. Expire after 15 minutes.')}</p>
    <div class="summary">${icon('full')} ${t('Pieno','Full')}: ${sum('full')} · ${t('Non arrivato','No show')}: ${sum('missing')} · ${t('Ultimi 15 min','Last 15 min')}</div>
    <div class="tiles">${rows}</div>`
}

function savedPage() {
  return `<div class="intro"><h1>${t('Viaggi salvati', 'Saved journeys')}</h1>${button('search', t('Nuovo viaggio','New trip'),'plus','outline')}</div>
    ${routineCard()}
    ${account.user ? `<div class="notice">${icon('cloud')}${account.ready ? t('Sincronizzato','Synced') : t('Offline','Offline')} · ${h(account.user.name)}
      ${button('account',t('Profilo','Profile'),'account','text')}</div>` :
      `<section class="card guest-offer"><div><h2>${icon('lock')}${t('Porta le tratte con te','Take your routes with you')}</h2>
      <p class="note">${t('Come ospite salvi solo qui. Accedi per sincronizzare i preferiti.', 'Guests save here only. Sign in to sync bookmarks.')}</p></div>
      <div>${button('account',t('Accedi','Sign in'),'','outline')}${button('register',t('Registrati','Sign up'),'','primary')}</div></section>`}
    <div class="tiles">${saved.map((s,i) => `<article class="card report"><div class="line">
      <small>${networkName(s)} · ${hhmm(s.start)} – ${hhmm(s.deadline)}</small>${circle('delete:'+i,'trash',t('Elimina','Delete'))}</div>
      <h2>${route(s)}</h2>${button('load:'+i,t('Pianifica','Plan trip'),'trip','text')}</article>`).join('') ||
    `<article class="card empty">${icon('saved',30)}<p>${t('Dopo una ricerca, usa il segnalibro per salvare la tratta.', 'After a search, bookmark the route to save it here.')}</p></article>`}</div>`
}

async function vote(l, kind) {
  if (busy) return
  if (kind === 'missing' && !trip.demo && Date.now()/1000 < Number(l.key.split('.')[1])) {
    dialog.close()
    toast(t('Attendi l’orario di partenza per segnalare una corsa non arrivata.', 'Wait until departure before reporting a no-show.'))
    return
  }
  if (!inWindow(l)) {
    toast(t('Puoi segnalare da 15 min prima a 45 min dopo la partenza.', 'Report from 15 min before to 45 min after departure.'))
    return
  }
  busy = true
  const original = state
  try {
    const run = l.key
    if (trip.demo) {
      if (kind === 'undo') delete state.reports[run]
      else state.reports[run] = { counts: { [kind]: 1 }, mine: kind }
    } else {
      const reports = await api('reports', { keys: keys(), device, kind, run, ticket: l.ticket })
      if (original !== state) return
      state.ignorePending = state.syncing
      state.reports = reports
    }
    state.actions = state.actions.filter(a => a.vote?.key !== l.key)
    if (kind !== 'undo') state.actions.push({vote:l})
    dialog.close()
    render()
    toast(kind === 'undo' ? t('Segnalazione ritirata', 'Report withdrawn') :
      trip.demo ? t('Simulazione · nessun dato inviato', 'Demo · no data sent') : t('Segnalazione inviata', 'Report sent'))
  } catch {
    dialog.close()
    toast(t('Non inviata. Aggiorna la ricerca o usa il piano B privato.', 'Not sent. Refresh or use the private backup.'))
  } finally { busy = false }
}

function showDetails(p) {
  map?.remove()
  map = null
  const tracks = p.legs.filter(l => l.path?.length)
  const options = [...new Set([result.primary, result.backup, p].filter(Boolean))]
  modal(t('Percorso e fermate','Route and stops'), `
    <div class="segments compare">${options.map(o=>button(`detail:${result.list.indexOf(o)}`,
      `${h(o.first.line)} · ${hhmm(o.leave)}`, o.first.mode, o===p?'selected':'')).join('')}</div>
    <p class="line"><b>${hhmm(p.leave)} → ${hhmm(p.arrival)}</b><small>${p.arrival-p.leave} min</small></p>
    ${tracks.length ? `<div id="map"></div>
      ${tracks.map((l,i) => l.names ? `<details><summary>${h(l.line)} · ${l.names.length} ${t('fermate','stops')}</summary>
        <div class="stop-list">${l.names.map((n,j)=>button(`point:${i}:${j}`,h(n),'pin','text')).join('')}</div></details>`:'').join('')}` :
      `<div class="schematic">
        ${p.before ? `<div>${icon('walk')}${h(trip.a.name)} · ${p.before} min</div>`:''}
        ${p.legs.map(l=>`<div>${icon(l.mode)}${hhmm(l.dep)} · ${h(l.origin)}</div>`).join('')}
        <div>${icon('pin')}${hhmm(p.legs.at(-1).arr)} · ${h(p.legs.at(-1).destination)}</div>
      </div>
      ${trip.demo?'':`<p class="note">${t('FSE non fornisce coordinate in questa ricerca. Verifica la fermata su','No stop coordinates in this FSE search. Check the stop on')}
        <a href="https://www.openstreetmap.org/search?query=${encodeURIComponent(p.first.origin + ', Puglia, Italia')}" target="_blank" rel="noreferrer">OpenStreetMap</a>.</p>`}`}
    ${p.before ? `<p>${p.before} min ${t('a piedi alla fermata','walk to stop')}</p>` : ''}
    ${details(p)}
    ${p.after ? `<p>${p.after} min ${t('a piedi alla destinazione','walk to destination')}</p>` : ''}
    ${tracks.length ? `<p class="note">${t('Linea schematica tra fermate. I tempi a piedi sono stime in linea d’aria con margine. Controlla gli attraversamenti.', 'Schematic stop connections. Walking times use buffered straight-line estimates. Check crossings.')}</p>` : ''}
    ${p !== result.primary ? button('prefer:'+result.list.indexOf(p),t('Usa questa corsa','Use this ride'),'check','primary wide'):''}
    ${button('share:'+result.list.indexOf(p),t('Condividi','Share'),'share','outline wide')}`)
  if (!tracks.length) return
  for (const el of dialog.querySelectorAll('.stop-list button')) el.onclick=()=>{
    const [,i,j] = el.dataset.action.split(':')
    const point = tracks[i].path[j]
    $('#map').scrollIntoView({block:'nearest'})
    map.setView(point,16)
    L.popup().setLatLng(point).setContent(h(tracks[i].names[j])).openOn(map)
  }
  map = L.map('map', { scrollWheelZoom:false })
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map)
  map.fitBounds(tracks.flatMap(l => l.path), { padding:[22,22], maxZoom:16 })
  for (const [i,l] of tracks.entries()) {
    const color = i ? '#a24323' : '#176e60'
    L.polyline(l.path,{color,weight:4}).addTo(map)
    l.path.forEach((point,j) => {
      const end = j === 0 || j === l.path.length-1
      const dot = L.circleMarker(point,{radius:end?7:3,weight:2,color,fillColor:'white',fillOpacity:1}).addTo(map)
      if (l.names?.[j]) dot.bindPopup(h(l.names[j]))
    })
    if (l.vehicle?.lat) L.circleMarker([l.vehicle.lat,l.vehicle.lon],{radius:9,color:'#122533',fillOpacity:1,fillColor:'#bafb75'})
      .addTo(map).bindTooltip(h(l.line) + ' · MBTA', {permanent:true})
  }
}

function rescue(p, id) {
  const alt = rank(trip.plans, {...state, filter:'all', blocked:[...state.blocked,p.first.key]}).primary
  modal(t('Sono rimasto a piedi','I’m stranded'), `
    <p>${tag(p.first)} ${hhmm(p.first.scheduled)} · ${h(p.first.origin)}</p>
    ${alt ? `<div class="solution"><h2>${t('Parti alle','Leave at')} ${hhmm(alt.leave)} · ${t('arrivi alle','arrive at')} ${hhmm(alt.arrival)}</h2>
      ${alt.before ? `<p>${alt.before} min ${t('a piedi','walk')}</p>` : ''}${details(alt)}
      ${alt.after ? `<p>${alt.after} min ${t('a piedi','walk')}</p>` : ''}
      ${alt.late ? `<p>+${alt.late} min · ${t('Avvisa la scuola','Notify school')}</p>` : ''}</div>` :
      `<p>${t('Nessuna alternativa trovata. Rimani in un posto sicuro e contatta una persona di fiducia.', 'No alternative found. Stay somewhere safe and contact someone you trust.')}</p>`}
    ${button(`skip:${id}`, alt ? t('Usa il piano B in privato','Use backup privately') : t('Escludi questa corsa','Skip this ride'), 'rescue','primary wide')}
    <p>${trip.demo ? t('Oppure simula una segnalazione','Or simulate a report') : t('Oppure avvisa chi aspetta alla stessa fermata','Or alert people at the same stop')}</p>
    ${reportButtons(id,false)}`)
}

function assistant() {
  modal(t('Assistente di viaggio', 'Travel assistant'), `
    <p>${networkName(trip)} · ${route(trip)}</p>
    <div class="prompts">${[t('Quando devo partire?', 'When should I leave?'), t('Bus pieno?', 'Full bus?'),
      t('Quanto posso aspettare?', 'How long can I wait?'), t('Arrivo entro le 08:10?', 'Arrive by 08:10?')]
      .map(q => button('prompt', q, '', 'outline')).join('')}</div>
    <form id="ask" class="actions"><input required maxlength="140" aria-label="${t('Domanda','Question')}" placeholder="${t('Chiedi della tua tratta…','Ask about your journey…')}">
      <button class="circle" aria-label="${t('Invia','Send')}">${icon('send')}</button></form>
    <p id="answer" role="status"></p>
    <p class="note">${t('Classificazione locale, senza inviare il testo. Usa solo le corse del viaggio aperto. Non invia segnalazioni.',
      'On-device classification. Only uses your open trip. Does not send text or reports.')}</p>`)
  const input = $('#ask input')
  $('#ask').onsubmit = e => {
    e.preventDefault()
    render()
    $('#answer').textContent = answer(input.value,trip,state,t)
  }
  for (const prompt of dialog.querySelectorAll('.prompts button')) {
    prompt.onclick = () => { input.value = prompt.textContent.trim(); $('#ask').requestSubmit() }
  }
}

function info() {
  modal(t('Informazioni e privacy','About and privacy'), `
    <p>${t('Il piano B confronta le corse trovate con il tuo orario limite, includendo i cambi e il tempo a piedi. Non garantisce un posto o l’arrivo del mezzo.',
      'Plan B checks the available results against your deadline including transfers and walks. It cannot guarantee a seat or that a bus will arrive.')}</p>
    <p>${t('Una segnalazione avvisa. Due dispositivi concordi, o il tuo, escludono una corsa piena, passata o non arrivata. Non è una cancellazione ufficiale.',
      'One report warns. Two devices in agreement, or your own, exclude a full, passed or missing service. This is not an official cancellation.')}</p>
    <p><a href="https://www.fssudest.it/" target="_blank" rel="noopener">FS Sud Est</a> · ${t('Risultati Trenitalia, senza GPS dei mezzi. Copertura parziale.', 'Trenitalia results, no vehicle GPS. Partial coverage.')}</p>
    <p><a href="https://www.mbta.com/developers/gtfs" target="_blank" rel="noopener">MBTA</a> · ${t('Autobus, fino a un cambio. Previsioni e posizione se disponibili.', 'Buses, up to one transfer. Predictions and positions when available.')}</p>
    <p class="note">${t('Niente GPS del telefono. Le ricerche italiane passano per Trenitalia, le mappe usano OpenStreetMap. I voti sono pseudonimi per corsa, uno per account o dispositivo ospite.',
      'No phone GPS. Italian searches use Trenitalia, maps use OpenStreetMap. Votes are pseudonymous per departure, one per account or guest device.')}</p>
    <p class="note">${t('In modalità ospite i viaggi restano sul dispositivo. Con un account il server conserva nome, email, preferiti e promemoria. I dati ospite non vengono importati automaticamente.',
      'Guest trips stay on this device. For accounts, the server stores name, email, bookmarks and reminder. Guest data is not imported automatically.')}</p>
    <p class="note">${t('I voti sono visibili 15 minuti. Alla chiusura della finestra di voto vengono eliminati gli identificativi al successivo accesso. I conteggi per corsa restano per 28 giorni.',
      'Votes are visible for 15 minutes. Device references are pruned on the first request after voting closes. Per-trip counts are retained for 28 days.')}</p>
    ${button('install',t('Installa l’app','Install app'),'install','primary wide')}
    ${button('demo', t('Apri demo','Open demo'),'trip','outline wide')}
    ${account.user ? button('account',t('Gestisci profilo','Manage profile'),'account','text wide') :
      button('clear', t('Cancella viaggi dal dispositivo','Clear journeys on this device'),'trash','text wide')}`)
}

async function share(p) {
  const text = `${networkName(trip)} ${trip.day || ''} · ${trip.a.name} → ${trip.b.name}\n${hhmm(p.leave)} – ${hhmm(p.arrival)} · ${rides(p).map(l=>l.line).join(' → ')}`
  try {
    if (navigator.share) await navigator.share({text})
    else {
      await navigator.clipboard.writeText(text)
      dialog.close()
      toast(t('Viaggio copiato','Trip copied'))
    }
  } catch (e) {
    if (e.name !== 'AbortError') modal(t('Copia viaggio','Copy trip'),`<p>${h(text)}</p>`)
  }
}

async function updateSaved(changes, message) {
  busy = true
  try {
    await savePrivate(changes)
    toast(message)
  } catch (error) { toast(saveError(error)) }
  finally { busy = false }
}

document.addEventListener('click', async e => {
  const action = e.target.closest('button')?.dataset.action
  if (!action || busy) return
  const [name,id,kind] = action.split(':')
  const plan = result.list[id]
  switch (name) {
    case 'account': return showAccount()
    case 'register': return showAccount('signup')
    case 'account-saved': dialog.close(); page='saved'; window.scrollTo(0,0); break
    case 'account-routine': return setup(trip,result,Boolean(routine()))
    case 'trip': case 'reports': case 'saved': case 'insights': page = name; window.scrollTo(0,0); break
    case 'period': state.period = id; break
    case 'print': return window.print()
    case 'prefer': dialog.close(); state.preferred = plan.first.key; window.scrollTo(0,0); break
    case 'reset': state.preferred = null; break
    case 'routine': return setup(trip,result)
    case 'routine-change': return setup(trip,result,true)
    case 'routine-edit': dialog.close(); page='saved'; break
    case 'routine-remove': await updateSaved({routine:null},t('Promemoria rimosso','Reminder removed')); break
    case 'next-trip': return search(openTrip,nextQuery(routine()))
    case 'habit': {
      const habit = recommended(trip)
      return search(openTrip,habit ? nextQuery(habit) : {})
    }
    case 'calendar': return exportCalendar()
    case 'install': return install()
    case 'close': dialog.close(); return
    case 'lang': toggleLanguage(); break
    case 'ai': return assistant()
    case 'info': return info()
    case 'search': return search(openTrip, trip.demo ? {} : trip)
    case 'reverse-demo': return openTrip(example(!trip.back))
    case 'filter': state.filter = id; break
    case 'save': {
      const {network,a,b,start,deadline,walk} = trip
      const remove = saved.some(same)
      const next = remove ? saved.filter(s=>!same(s)) : [...saved,{network,a,b,start,deadline,walk}]
      await updateSaved({saved:next},remove ? t('Viaggio rimosso','Trip removed') : t('Viaggio salvato','Trip saved'))
      break
    }
    case 'delete': await updateSaved({saved:saved.filter((_,i)=>i!==Number(id))},t('Viaggio rimosso','Trip removed')); break
    case 'load': return search(openTrip,saved[id])
    case 'clear':
      if (account.user) return
      saved.length = 0
      forget()
      storage.set('saved',[])
      storage.set('last',null)
      dialog.close()
      return openTrip(example())
    case 'demo': dialog.close(); return openTrip(example())
    case 'detail': return showDetails(plan)
    case 'rescue': return rescue(plan,id)
    case 'skip':
      state.actions.push({skip:plan.first.key})
      state.blocked.push(plan.first.key)
      state.filter = 'all'
      dialog.close()
      break
    case 'report': return vote(plan.first,kind)
    case 'undo': {
      const a = state.actions.at(-1)
      if (a?.vote) return vote(a.vote,'undo')
      if (a?.skip) { state.blocked.pop(); state.actions.pop() }
      else { page = 'reports' }
      break
    }
    case 'share': return share(plan)
    case 'refresh': {
      if (trip.day < state.today) return search(openTrip,trip)
      const {network,a,b,day,walk} = trip
      busy = true
      try {
        const start = Math.max(state.now - 15,trip.start)
        const plans = await api('plan',{network,a:a.id,b:b.id,day,start,walk})
        if (!plans.length) return toast(t('Nessuna nuova corsa trovata.', 'No new rides found.'))
        openTrip({...trip,plans,fetched:Date.now()})
        toast(t('Orari aggiornati', 'Schedule updated'))
      } catch { toast(err()) } finally { busy = false }
      return
    }
    default: return
  }
  render()
})
dialog.addEventListener('close', () => { map?.remove(); map = null; render() })
document.addEventListener('visibilitychange', sync)
window.addEventListener('online', sync)
window.addEventListener('offline', sync)
async function start() {
  $('main').innerHTML = `<p class="note startup" role="status">${t('Apertura viaggio…','Opening journey…')}</p>`
  await refreshProfile()
  openTrip(storage.get('last',null) || example(), true)
  watchProfile(render)
  handleReturn()
  setInterval(sync,30000)
}
start()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => toast(t('Offline non disponibile','Offline unavailable')))

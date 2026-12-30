import { $, html as h, icon, button, circle, t, lang } from './ui.js'
import { hhmm, rides } from './planner.js'
import { outlook } from './insights.js'
import { recommended } from './routine-ui.js'
import { accountButton } from './account-ui.js'

export const labels = () => ({
  full: t('Pieno', 'Full'), missing: t('Non arrivato', 'No show'),
  late: t('In ritardo', 'Delayed'), passed: t('Già passato', 'Passed'), boarded: t('Sono salito','I boarded')
})
export const networkName = trip => trip.demo ? 'Demo' : trip.network === 'it' ? 'FS Sud Est' : 'MBTA'
export const route = trip => `${h(trip.a.name)} ${icon('arrow', 24)} ${h(trip.b.name)}`
export const tag = leg => `<span class="tag">${icon(leg.mode, 16)} ${h(leg.line)}</span>`
export const punctual = (p, deadline) => `<span class="status ${p.late ? 'bad' : ''}">${icon(p.late ? 'warn' : 'check', 15)}
  ${p.late ? `+${p.late} min` : `${deadline - p.arrival} min ${t('di margine', 'to spare')}`}</span>`
export const reportButtons = (id, boarding=true) => `<div class="kinds">${Object.entries(labels()).filter(([k])=>boarding || k!=='boarded').map(([k, label]) =>
  button(`report:${id}:${k}`, label, k, k)).join('')}</div>`
export const details = p => p.legs.map(leg => `<div class="leg">
  ${leg.mode === 'walk' ? icon('walk') : tag(leg)}
  <div><b>${hhmm(leg.dep)} – ${hhmm(leg.arr)}</b>
  <p>${h(leg.origin)} → ${h(leg.destination)}</p>
  ${leg.operator ? `<small>${h(leg.operator)}</small>` : ''}
  ${leg.vehicle?.occupancy ? `<small>MBTA · ${h(leg.vehicle.occupancy.replaceAll('_', ' '))}</small>` : ''}
  </div></div>`).join('')

function ticket(p, trip, state, id, resultForTicket) {
  const wait = p.leave - state.now
  const now = localLabel(trip, state)
  return `<article class="card ticket">
    <div class="scene">
      <div class="badge-line">${tag(p.first)}<span>${p.predicted ? t('Previsione MBTA','MBTA prediction') : t('Orario previsto', 'Scheduled')}</span></div>
      <div class="time">${hhmm(p.leave)}</div>
      <div class="countdown">${icon('clock', 18)}${now && wait < 91 ? (wait ? t(`Parti tra ${wait} min`, `Leave in ${wait} min`) : t('Parti ora', 'Leave now')) :
      t('Partenza', 'Departure')} · ${p.arrival - p.leave} min ${t('di viaggio', 'trip')}</div>
    </div>
    <div class="ticket-body">
      <div class="timeline">
        <div><b>${hhmm(p.leave)}</b><i></i><strong>${h(trip.a.name)}</strong></div>
        <div><small></small><i></i><small>${p.before ? `${p.before} min ${t('a piedi fino a', 'walk to')} ${h(p.first.origin)} · ` : ''}
          ${p.first.dep !== p.leave ? `${t('Sali alle', 'Board at')} <b>${hhmm(p.first.dep)}</b> · ` : ''}
          ${rides(p).length === 1 ? t('Senza cambi', 'Direct') : `${rides(p).length - 1} ${t('cambi', 'transfer(s)')}`}
          ${p.after ? ` · ${p.after} min ${t('a piedi', 'walk')}` : ''}
          ${button(`detail:${id}`, p.first.path ? t('Mappa e fermate','Map & stops') : t('Percorso','Route'), 'map', 'text')}</small></div>
        <div><b>${hhmm(p.arrival)}</b><i></i><strong>${h(trip.b.name)} ${punctual(p, trip.deadline)}</strong></div>
      </div>
      ${p.warning ? `<p class="warning">${icon('warn')} ${t('Possibile disservizio: verifica le segnalazioni.', 'Possible disruption: check reports.')}</p>` : ''}
      ${outlook(trip,state,resultForTicket)}
      <div class="actions">${button(`rescue:${id}`, t('Sono rimasto a piedi', 'I’m stranded'), 'rescue', 'primary')}
      ${circle(`share:${id}`, 'share', t('Condividi il viaggio', 'Share trip'))}</div>
    </div>
  </article>`
}

function localLabel(trip, state) {
  return trip.demo || state.today === trip.day
}

function backup(result, trip) {
  const { backup: p, last, list } = result
  return `<article class="card backup"><div class="line"><h2>${icon('trip', 22)} ${t('Piano B', 'Plan B')}</h2>
    ${p ? button(`detail:${list.indexOf(p)}`, t('Vedi percorso', 'View route') + icon('next', 15), '', 'text') : ''}</div>
    ${p ? `<div class="line backup-time"><div>${tag(p.first)} <b>${hhmm(p.first.dep)} ${icon('arrow', 18)} ${hhmm(p.arrival)}</b></div>
      ${punctual(p, trip.deadline)}</div>
      <p>${icon(p.before ? 'walk' : 'pin', 17)}${p.before ? `${p.before} min ${t('a piedi fino a', 'walk to')} ` : ''}${h(p.first.origin)}</p>
      <div class="cutoff">${icon('clock', 18)}<span>${last ? `${t('Ultima uscita in orario', 'Last on-time option')} <b>${hhmm(last.leave)}</b>` :
        t('Nessuna alternativa in orario', 'No on-time backup found')}</span>${last ? circle(`detail:${list.indexOf(last)}`, 'next', t('Vedi alternativa', 'View option')) : ''}</div>` :
      `<p>${t('Nessun altro mezzo indipendente dopo questa partenza nei risultati. Prova ad anticipare.', 'No independent backup after departure in these results. Try an earlier start.')}</p>
      ${button('search', t('Modifica ricerca', 'Edit search'), 'edit', 'text')}`}</article>`
}

const dayLabel = trip => trip.demo ? t('Esempio', 'Sample') : new Date(trip.day + 'T12:00:00')
  .toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })

export function header(page) {
  document.documentElement.lang = lang
  $('header').innerHTML = `<div class="wrap"><button class="brand" data-action="trip"><img src="/logo.svg" width="36" alt="">NeverStranded</button>
    <nav>${Object.entries({trip:t('Viaggio', 'Journey'), reports:t('Segnalazioni','Reports'), insights:t('Rete','Network'), saved:t('Salvati', 'Saved'), ai:t('Assistente','Assistant')})
      .map(([k,v]) => button(k, v, k, page === k ? 'active' : '')).join('')}</nav>
    <div class="tools">${circle('routine','bell',t('Modalità pendolare','Commuter mode'))}
    ${button('lang', lang.toUpperCase(), 'lang', 'language', t('Switch to English', 'Passa all’italiano'))}
    ${circle('info', 'info', t('Informazioni e privacy', 'About and privacy'))}
    ${accountButton()}</div></div>`
}

export function journey(trip, state, result, saved) {
  const { list, choices, primary: p } = result
  const id = list.indexOf(p)
  const example = trip.demo
  const recent = list.filter(o => !o.first.report.mine && o.first.dep < state.now &&
    state.now - o.first.dep <= 15 && o.first.scheduled <= state.now).sort((a,b) => b.first.dep-a.first.dep)[0]
  const remaining = result.last?.leave - state.now
  const savedLabel = saved ? t('Rimuovi dai salvati','Unsave') : t('Salva viaggio', 'Save trip')
  const habit = recommended(trip)
  return `<div class="intro">
    <div><div class="meta">
      ${example ? `<span class="demo">Demo · ${hhmm(state.now)}</span>` : `<b>${networkName(trip)}</b>`}
      ${!example ? dayLabel(trip) + ' · ' : ''}${t('Arrivo entro le', 'Arrive by')} ${hhmm(trip.deadline)}
      ${!example ? circle('save', saved ? 'check' : 'saved', savedLabel) : ''}</div>
    <h1>${route(trip)}</h1></div>
    <div class="change">${example ? circle('reverse-demo', 'swap', t('Inverti direzione', 'Reverse direction')) : circle('refresh', 'refresh', t('Aggiorna orari', 'Refresh schedule'))}
    ${button('search', example ? t('Cerca un viaggio', 'Plan a trip') : t('Modifica viaggio', 'Edit trip'), example ? 'plus' : 'edit', 'outline')}</div></div>
    ${!example && (!navigator.onLine || state.cached || state.error) ? `<p class="warning">${icon('offline')} ${t('Orari salvati', 'Saved schedule')} · ${new Date(trip.fetched).toLocaleString(lang)}. ${t('Alcuni aggiornamenti non disponibili.', 'Some updates unavailable.')}</p>` : ''}
    ${habit ? `<div class="notice">${icon('clock')}${t('Tratta abituale','Usual trip')} · ${route(habit)} ${button('habit',t('Pianifica oggi','Plan today'),'trip','text')}</div>`:''}
    ${state.preferred ? `<div class="notice">${icon('check')}${t('Preferenza applicata','Preference applied')} ${button('reset',t('Ripristina','Reset'),'undo','text')}</div>`:''}
    ${state.blocked.length || Object.values(state.reports).some(v => v.mine) ? `<div class="notice">${icon('rescue')}<b>${t('Segnalazioni e scelte attive', 'Active reports and choices')}</b>
      ${button('undo', t('Annulla', 'Undo'), 'undo', 'text')}</div>` : ''}
    ${remaining <= 5 && localLabel(trip,state) ? `<div role="alert" class="warning">${icon('clock')} ${t('Ultimo piano B in orario: parti entro le', 'Last on-time backup: leave by')} ${hhmm(result.last.leave)}</div>` : ''}
    ${recent && localLabel(trip,state) ? `<div class="notice">${tag(recent.first)} ${hhmm(recent.first.scheduled)}
      ${button('reports', t('Non è arrivato? Segnala', 'No show? Report it'), 'reports','text')}</div>` : ''}
    ${p ? `<div class="grid">${ticket(p, trip, state, id, result)}
      <aside>${backup(result, trip)}
        <article class="card quick">
          <div class="line"><h2>${icon('reports', 20)} ${t('Segnala', 'Report')} · ${h(p.first.line)}</h2>
            <small>${hhmm(p.first.scheduled)}</small></div>
          ${reportButtons(id)}
          <small>${example ? t('Simulazione privata · nessun invio', 'Private demo · nothing sent') :
            t('Alla fermata di salita · visibile per 15 min', 'At your boarding stop · visible for 15 min')}</small>
        </article></aside></div>` :
      `<article class="card empty">${icon('rescue',36)}<h2>${t('Nessuna corsa utilizzabile nei risultati', 'No usable rides in these results')}</h2>
      <p>${t('Cambia orario o fermata. Se sei bloccato, avvisa un adulto di fiducia.', 'Change the time or stop. If stranded, contact a trusted adult.')}</p>
      ${button('search', t('Nuova ricerca','New search'), 'trip', 'primary')}</article>`}
    <section class="more"><div class="line"><h2>${t('Altre corse', 'Other rides')}</h2>
      ${!example && trip.network === 'it' ? `<div class="segments">${[['all',t('Tutte','All')],['bus','Bus'],['rail',t('Treno','Rail')]].map(([k,l]) =>
        button('filter:'+k,l,'',state.filter===k?'selected':'')).join('')}</div>` : ''}</div>
      <div class="card rows">${choices.slice(1, 10).map(o => `<button data-action="detail:${list.indexOf(o)}">
        ${tag(o.first)}<b>${hhmm(o.leave)} ${icon('arrow',16)} ${hhmm(o.arrival)}</b><small>${h(o.first.origin)}</small>
        ${o.warning ? icon('warn') : ''}${punctual(o,trip.deadline)} ${icon('next',18)}</button>`).join('') || `<p>${t('Nessun’altra corsa.', 'No other rides.')}</p>`}</div></section>
    <footer>${example ? t('Dati dimostrativi. Cerca un viaggio per usare gli orari reali.', 'Illustrative data. Plan a trip to use real schedules.') :
      t('Verifica orari e titoli di viaggio con il gestore. Le segnalazioni non sono conferme ufficiali.', 'Check schedules and tickets with the operator. Rider reports are unofficial.')}</footer>`
}

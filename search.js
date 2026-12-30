import { $, api, button, circle, dialog, html, icon, modal, t } from './ui.js'
import { hhmm, localTime, minutes } from './planner.js'

function autocomplete(key, network, stops) {
  const input = $('#' + key)
  const results = $('#' + key + '-list')
  let timer, revision = 0
  input.value = stops[key]?.name || ''
  input.oninput = () => {
    delete stops[key]
    clearTimeout(timer)
    const q = input.value.trim(), request = ++revision
    results.replaceChildren()
    if (q.length < 2) return
    results.textContent = t('Cerco…', 'Searching…')
    timer = setTimeout(async () => {
      try {
        const matches = await api('stops', { q, network })
        if (request !== revision || !input.isConnected) return
        results.textContent = matches.length ? '' : t('Nessuna fermata trovata.', 'No stops found.')
        for (const stop of matches) {
          const item = document.createElement('button')
          item.type = 'button'
          item.textContent = stop.name + (network === 'us' ? ` · #${stop.id}` : '')
          item.onclick = () => {
            stops[key] = stop
            input.value = stop.name
            results.replaceChildren()
            if (key === 'a') $('#b').focus()
          }
          results.append(item)
        }
      } catch {
        if (request === revision) results.textContent = t('Ricerca non disponibile. Riprova.', 'Search unavailable. Retry.')
      }
    }, 320)
  }
}

export function search(openTrip, initial = {}) {
  const network = initial.network || 'it'
  const us = network === 'us'
  const { day: today, now } = localTime(network)
  const future = now >= 7 * 60
  const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
  const day = initial.day >= today ? initial.day : (future ? tomorrow : today)
  const stops = { a: initial.a, b: initial.b }
  const start = initial.start ?? 390
  const stopField = (id, label) => `<div class="field"><label for="${id}">${label}</label>
    <input id="${id}" required autocomplete="off" maxlength="80" placeholder="${t('Cerca una fermata', 'Search stops')}">
    <div class="matches" id="${id}-list"></div></div>`
  modal(t('Pianifica il viaggio', 'Plan your trip'), `
    <form id="plan">
      <div class="segments">
        ${button('it', 'FSE · Italia', '', us ? '' : 'selected')}
        ${button('us', 'MBTA · Boston', '', us ? 'selected' : '')}
      </div>
      <p class="note">${us ? t('Orari locali di Boston. Scegli il codice della fermata corretto.', 'Boston local time. Choose the right stop ID.') :
        t('Orari italiani da Trenitalia. Cerca anche per comune. Mostriamo solo soluzioni con FS Sud Est, se presenti.', 'Italian local time via Trenitalia. Search by town or stop. Only journeys including FS Sud Est are shown.')}</p>
      ${us ? button('sample', t('Prova Nubian → Harvard', 'Try Nubian → Harvard'), 'trip', 'text') : ''}
      <div class="stopfields">${stopField('a', t('Da', 'From'))}
        ${circle('reverse', 'swap', t('Inverti fermate', 'Swap stops'))}
        ${stopField('b', t('A', 'To'))}</div>
      <label>${t('Data del viaggio', 'Travel date')}<input type="date" required min="${today}" id="day" value="${day}"></label>
      <div class="pair">
        <label>${t('Parti dalle', 'Depart from')}<input type="time" required id="start" value="${hhmm(start)}"></label>
        <label>${t('Arriva entro', 'Arrive by')}<input type="time" required id="deadline" value="${hhmm(initial.deadline ?? 480)}"></label>
      </div>
      ${us ? `<label>${t('Fermate vicine (cammino stimato per lato)', 'Nearby stops (estimated walk each end)')}
        <select id="walk"><option value="0">${t('Solo fermate esatte', 'Exact stops only')}</option>
        ${[8,12].map(v => `<option value="${v}" ${initial.walk === v ? 'selected' : ''}>${v} min</option>`).join('')}</select></label>` : ''}
      <div id="error" role="alert"></div>
      <button class="primary wide">${icon('trip')}${t('Cerca corse', 'Find rides')}</button>
      <p class="note">${t('L’ultima ricerca resta su questo dispositivo. Nessun GPS.', 'The last search stays on this device. No GPS.')}</p>
    </form>`)
  const form = $('#plan')
  const error = $('#error')
  autocomplete('a', network, stops)
  autocomplete('b', network, stops)
  const values = () => ({ network, ...stops, day: $('#day').value, start: minutes($('#start').value),
    deadline: minutes($('#deadline').value), walk: Number($('#walk')?.value || 0) })
  form.onclick = e => {
    const action = e.target.closest('button')?.dataset.action
    if (action === 'it' || action === 'us') search(openTrip, { network: action })
    if (action === 'reverse') search(openTrip, { ...values(), a: stops.b, b: stops.a })
    if (action === 'sample') search(openTrip, { ...values(), a: { name: 'Nubian', id: '64' },
      b: { name: 'Massachusetts Ave opp Holyoke St', id: '110' } })
  }
  form.onsubmit = async e => {
    e.preventDefault()
    const query = values()
    if (!query.a || !query.b || query.a.id === query.b.id) {
      error.textContent = t('Scegli due fermate diverse dai suggerimenti.', 'Choose two different stops from the suggestions.')
      return
    }
    if (query.deadline <= query.start) {
      error.textContent = t('L’arrivo deve essere dopo la partenza.', 'Arrival must be after departure.')
      return
    }
    error.textContent = ''
    const submit = form.querySelector('.primary')
    const old = submit.innerHTML
    const fields = form.querySelectorAll('input, select, button[type=button]')
    fields.forEach(el => el.disabled = true)
    submit.disabled = true
    submit.textContent = t('Calcolo le alternative…', 'Finding alternatives…')
    try {
      const plans = await api('plan', { ...query, a: query.a.id, b: query.b.id })
      if (!dialog.open || !form.isConnected) return
      if (!plans.length) {
        error.textContent = t('Nessuna soluzione restituita. Prova un altro orario o fermata. Verifica anche con il gestore.', 'No results returned. Try a different time or stop and check the operator.')
        return
      }
      dialog.close()
      openTrip({ ...query, plans, fetched: Date.now() })
    } catch {
      error.innerHTML = t('Orari non disponibili per questa ricerca. Verifica la data o riprova. ', 'No schedule available for this query. Check the date or retry. ') +
        `<a target="_blank" rel="noopener" href="${us ? 'https://www.mbta.com/trip-planner' : 'https://www.fssudest.it/'}">${html(t('Apri il gestore', 'Open operator site'))}</a>`
    } finally {
      fields.forEach(el => el.disabled = false)
      submit.disabled = false
      submit.innerHTML = old
    }
  }
}

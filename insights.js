import { html as h, button, icon, t } from './ui.js'
import { hhmm } from './planner.js'
import { pattern, prevention } from './history.js'

const source = trip => trip.demo ? t('Simulazione', 'Simulation') : t('Ultimi 28 giorni', 'Past 28 days')
const levels = () => ({
  crowded:t('Rischio di pieno alto','High crowding risk'), missing:t('Corse spesso non arrivate','Frequent no-shows'),
  watch:t('Servizio irregolare','Irregular service'), regular:t('Meno disservizi segnalati','Fewer disruptions reported')
})

export function outlook(trip, state, result) {
  if (result.primary?.first.mode !== 'bus') return ''
  const {current,level,safer,alternative} = prevention(result, state.history, trip.day)
  if (!current) return `<div class="no-data">${icon('info',16)} ${state.historyError ?
    t('Storico non disponibile.', 'History unavailable.') :
    t('Affollamento: storico ancora insufficiente.', 'Crowding: not enough history yet.')}</div>`
  return `<section class="outlook ${level}">
    <div class="line"><strong>${icon('full',17)} ${levels()[level]}</strong>${button('insights',source(trip)+icon('next',14),'','text')}</div>
    <p>${h(current.line)} · ${t(`Pieno in ${current.full} corse osservate su ${current.total}, non arrivato in ${current.missing}.`,
      `Full on ${current.full} of ${current.total} observed trips, missing on ${current.missing}.`)}</p>
    ${safer ? `<button class="suggest" data-action="prefer:${result.list.indexOf(safer)}">
      ${icon('trip',18)} <span>${t('Scegli', 'Choose')} ${h(safer.first.line)} · ${t('parti alle','leave at')} ${hhmm(safer.leave)}
      <small>${t('Pieno','Full')} ${alternative.full}/${alternative.total} · ${t('arrivo','arrival')} ${hhmm(safer.arrival)}</small></span>${icon('next',16)}</button>`:''}
  </section>`
}

function advice(level) {
  if (level === 'crowded') return t('Valutare una corsa di rinforzo nella stessa mezz’ora. Verificare prima i carichi a bordo.',
    'Consider an extra bus in this half hour. Check passenger counts first.')
  if (level === 'missing') return t('Confrontare le partenze con i turni e predisporre un mezzo di riserva.',
    'Check dispatch logs against schedules and consider a standby bus.')
  if (level === 'watch') return t('Verificare puntualità e capacità prima di cambiare gli orari.', 'Review reliability and capacity before retiming service.')
  return t('Continuare il monitoraggio.', 'Keep monitoring.')
}

export function dashboard(trip, state) {
  const rows = state.history.filter(r => state.period === 'all' || (state.period === 'am') === (r.slot < 720))
    .sort((a,b) => (b.full+b.missing)/b.total - (a.full+a.missing)/a.total)
  const sum = key => rows.reduce((n,r) => n+r[key],0)
  const heading = trip.demo ? t('Demo · dati simulati', 'Demo · simulated data') : trip.network === 'it' ? 'FS Sud Est' : 'MBTA'
  return `<div class="intro"><div><div class="meta">${heading} · ${t('28 giorni','28 days')}</div>
    <h1>${t('Osservatorio corse','Service dashboard')}</h1></div>
    ${rows.length ? button('print', t('Stampa report','Print report'),'print','outline'):''}</div>
    <div class="line periods"><p>${t('Per scuole e gestori · intera rete selezionata', 'For schools and operators · selected network')}</p>
      <div class="segments">${[['all',t('Tutto','All')],['am',t('Mattina','AM')],['pm',t('Pomeriggio','PM')]]
        .map(([k,l])=>button('period:'+k,l,'',state.period===k?'selected':'')).join('')}</div></div>
    ${rows.length ? `<section class="stats card">
      ${[['total',t('Corse osservate','Observed trips')],['full',t('Piene','Full')],['missing',t('Non arrivate','No show')],['boarded',t('Salita riuscita','Boarded')]]
        .map(([k,l])=>`<div><b>${sum(k)}</b><small>${l}</small></div>`).join('')}</section>
      <div class="tiles">${rows.map(r => `<article class="card insight">
        <div class="line"><h2><span class="tag">${icon('bus',16)}${h(r.line)}</span>${h(r.origin)}</h2>
        <b>${hhmm(r.slot)}–${hhmm(r.slot+30)}</b></div>
        <small>${r.weekend?t('Fine settimana','Weekend'):t('Lun–ven','Mon–Fri')} · ${r.days} ${t('giorni','days')} · ${r.total} ${t('corse','trips')}</small>
        <div class="bar" aria-hidden="true"><i style="width:${r.full/r.total*100}%"></i><i style="width:${r.missing/r.total*100}%"></i></div>
        <small>${t('Piene','Full')} ${r.full} · ${t('Non arrivate','No show')} ${r.missing} · ${t('Salita riuscita','Boarded')} ${r.boarded}</small>
        <h3>${levels()[pattern(r)]}</h3><p>${advice(pattern(r))}</p></article>`).join('')}</div>` :
      `<article class="card empty">${icon('insights',34)}<h2>${state.historyError ? t('Storico non disponibile','History unavailable') :
        t('Campione insufficiente','Not enough observations')}</h2>
        ${button('trip', t('Torna al viaggio','Back to trip'), 'trip','outline')}</article>`}
    <p class="note method">${t('Confronto per linea, fermata, mezz’ora e tipo di giorno. Almeno 5 corse su 3 giorni diversi, con almeno 2 dispositivi concordi e maggioranza per corsa. Rischio alto: almeno 3 corse piene e almeno la metà del campione. Le corse senza segnalazioni non contano. Le osservazioni volontarie non misurano l’affollamento in tempo reale.',
      'Grouped by route, stop, half hour and day type. At least 5 trips across 3 days with at least 2 devices agreeing and a majority per trip. High risk: 3 or more full trips and at least half the sample. Unreported trips do not count. Voluntary reports do not measure live occupancy.')}</p>`
}

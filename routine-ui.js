import { $, button, dialog, html as h, icon, modal, storage, t, toast, saveError } from './ui.js'
import { account, savePrivate } from './profile.js'
import { calendar, remember, reminder, routeId, suggest, upcoming, zone } from './commute.js'
import { localTime, hhmm, minutes } from './planner.js'

let installPrompt
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e })
window.addEventListener('appinstalled', () => { installPrompt = null; dialog.close() })
export const routine = () => storage.get('routine', null)
const days = () => t(['Do','Lu','Ma','Me','Gi','Ve','Sa'], ['Su','Mo','Tu','We','Th','Fr','Sa'])
const names = r => `${h(r.a.name)} → ${h(r.b.name)}`
const learning = () => storage.get('learning',false)
const history = () => storage.get('history',[])
export function learn(trip) {
  if (learning() && !trip.demo) storage.set('history',remember(history(),trip,localTime(trip.network).day))
}
export function forget() {
  for (const key of ['history','learning','routine','alerted']) storage.set(key,null)
}

export function setup(trip, result, edit = false) {
  const old = routine()
  const useOld = old && (edit || trip.demo || routeId(trip) === routeId(old))
  const model = useOld ? old : trip
  const leave = useOld ? old.leave : result.primary?.leave ?? trip.start
  const canSave = useOld || (!trip.demo && result.primary)
  const week = useOld ? old.week : [1,2,3,4,5]
  modal(t('Modalità pendolare','Commuter mode'), `
    <label class="toggle"><input type="checkbox" id="learning" ${learning()?'checked':''}>${t('Impara le mie abitudini', 'Learn my routine')}</label>
    <p class="note">${account.user ?
      t('Lo storico appreso resta nella scheda. Il promemoria si sincronizza, i permessi delle notifiche no.',
        'Learned history stays in this tab. Your reminder syncs, notification permissions do not.') :
      t('Suggerimenti dopo due date di viaggio diverse. Solo su questo dispositivo, senza GPS. Disattiva per eliminare lo storico locale.',
      'Suggestions after two distinct travel dates. On this device only, no GPS. Turn off to delete local history.')}</p>
    ${canSave ? `<form id="routine">
      <h3>${names(model)}</h3>
      <p class="note">${zone(model.network)} · ${t('Promemoria fisso, non garantisce che la corsa sia attiva.', 'Fixed reminder, not a guarantee of service.')}</p>
      <div class="week">${[1,2,3,4,5,6,0].map(i=>`<label><input type="checkbox" value="${i}" ${week.includes(i)?'checked':''}>
        <span>${days()[i]}</span></label>`).join('')}</div>
      <div class="pair">
        <label>${t('Partenza','Departure')}<input id="leave" type="time" min="00:30" required value="${hhmm(leave)}"></label>
        <label>${t('Avvisa prima di','Remind before')}<select id="lead">${[5,10,15,20,30].map(n =>
          `<option value="${n}" ${n===(old?.lead ?? 15)?'selected':''}>${n} min</option>`).join('')}</select></label>
      </div>
      <label class="toggle"><input type="checkbox" id="notify" ${old?.notify?'checked':''}>${t('Notifiche del dispositivo','Device notifications')}</label>
      <p class="note">${t('Avvisi mentre l’app è attiva. Per riceverli ad app chiusa, salva e importa il calendario da Salvati.',
        'Alerts while the app is running. For reminders when closed, save and import the calendar under Saved.')}</p>
      <p role="alert" id="error"></p>
      <button class="primary wide">${icon('bell')}${old && !useOld ? t('Sostituisci itinerario','Replace routine') : t('Salva promemoria','Save reminder')}</button>
    </form>` : `<p>${t('Per impostare gli avvisi, cerca prima una corsa reale.', 'Find a real ride first to set reminders.')}</p>
      ${button('search',t('Cerca un viaggio','Plan a trip'),'trip','primary wide')}`}
    ${old ? button('routine-edit',t('Gestisci in Salvati','Manage in Saved'),'saved','text wide'):''}
    ${button('install',t('Installa l’app','Install app'),'install','text wide')}`)
  $('#learning').onchange = e => {
    storage.set('learning',e.target.checked)
    if (!e.target.checked) storage.set('history',[])
    else learn(trip)
  }
  if (!canSave) return
  $('#routine').onsubmit = async e => {
    e.preventDefault()
    const week = [...dialog.querySelectorAll('.week input:checked')].map(el=>Number(el.value))
    if (!week.length) { $('#error').textContent=t('Seleziona un giorno.', 'Select a day.'); return }
    const { network, a, b, start, deadline, walk } = model
    const save = { network,a,b,start,deadline,walk,week,leave:minutes($('#leave').value),lead:Number($('#lead').value),notify:false }
    if ($('#notify').checked) {
      try {
        save.notify = 'serviceWorker' in navigator && 'Notification' in window &&
          'showNotification' in ServiceWorkerRegistration.prototype && (await Notification.requestPermission()) === 'granted'
      } catch { save.notify = false }
      if (!dialog.open || !$('#routine')) return
      if (!save.notify) {
        $('#notify').checked = false
        $('#error').textContent=t('Notifiche non disponibili. Salva senza notifiche e usa il calendario.',
          'Notifications unavailable. Save without notifications and use the calendar.')
        return
      }
    }
    const form = e.target
    const submit = form.querySelector('.primary')
    submit.disabled = true
    try { await savePrivate({routine:save}) }
    catch (error) { form.querySelector('#error').textContent=saveError(error); return }
    finally { submit.disabled=false }
    storage.set('alerted',null)
    if (!form.isConnected) return
    dialog.close()
    toast(t('Promemoria salvato in Salvati','Reminder added to Saved'))
  }
}

export function recommended(trip) {
  const habit = learning() && suggest(history())
  if (habit && (trip.demo || routeId(habit)!==routeId(trip) || trip.day!==localTime(habit.network).day)) return habit
}
export function nextQuery(r) {
  const {day,now} = localTime(r.network)
  return {...r,day:r.week ? upcoming(r,day,now) : day}
}
export function routineCard() {
  const r = routine()
  if (!r) return button('routine', t('Modalità pendolare','Commuter mode'),'bell','outline')
  return `<section class="card routine"><div class="line"><h2>${icon('enabled')} ${names(r)}</h2>
    ${button('routine-change',t('Modifica','Edit'),'edit','text')}</div>
    <p>${r.week.map(i=>days()[i]).join(' · ')} · ${hhmm(r.leave)} · ${t('avviso','alert')} −${r.lead} min</p>
    <div class="actions">${button('next-trip',t('Prossimo viaggio','Next trip'),'trip','primary')}
    ${button('calendar', t('Calendario','Calendar'),'calendar','outline')}
    ${button('routine-remove', t('Elimina','Remove'),'trash','text')}</div>
    <p class="note">${t('Il calendario crea promemoria fissi per 4 settimane, senza nomi delle fermate. Eventi importati da modificare o eliminare nel calendario.',
      'Calendar creates four weeks of fixed reminders without stop names. Modify or delete imported events in the calendar.')}</p></section>`
}

export function exportCalendar() {
  const href = URL.createObjectURL(new Blob([calendar(routine())],{type:'text/calendar;charset=utf-8'}))
  const link = document.createElement('a')
  link.download = 'NeverStranded.ics'
  link.href = href
  link.click()
  setTimeout(()=> URL.revokeObjectURL(href), 5000)
}

export function checkReminder(trip, result, rows) {
  const r = routine()
  const due = reminder(r,trip,result,rows)
  if (!due) return ''
  const body = t(`Partenza alle ${hhmm(due.leave)}.`, `Leave at ${hhmm(due.leave)}.`) +
    (due.level === 'crowded' ? t(' Rischio di pieno alto.', ' High crowding risk.') : '') +
    (due.alternative ? t(` Valuta ${due.alternative}.`, ` Consider ${due.alternative}.`) : '')
  if (r.notify && storage.get('alerted') !== due.id && 'serviceWorker' in navigator && window.Notification?.permission === 'granted') {
    storage.set('alerted',due.id)
    navigator.serviceWorker.ready.then(sw=>sw.showNotification('NeverStranded',{
      body,icon:'/icon-192.png',tag:'commute'
    })).catch(()=>toast(body))
  }
  return `<div class="notice" role="status">${icon('enabled')}${h(body)}
    ${due.watching?'':button('next-trip',t('Pianifica','Plan'),'trip','text')}</div>`
}

export async function install() {
  if (installPrompt) {
    const event = installPrompt
    installPrompt = null
    await event.prompt()
    return
  }
  modal(t('Installa NeverStranded','Install NeverStranded'),`<p>${matchMedia('(display-mode: standalone)').matches ?
    t('App già installata.', 'Already installed.') : t('Su iPhone: Safari → Condividi → Aggiungi alla schermata Home. Su Android o desktop: menu del browser → Installa app. Sono necessari HTTPS o localhost.',
      'iPhone: Safari → Share → Add to Home Screen. Android or desktop: browser menu → Install app. Requires HTTPS or localhost.')}</p>`)
}

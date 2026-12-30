import { hhmm, localTime } from './planner.js'
import { prevention } from './history.js'

export const zone = network => network === 'us' ? 'America/New_York' : 'Europe/Rome'
export const weekday = day => new Date(day + 'T12:00Z').getUTCDay()
export const routeId = trip => [trip.network, trip.a.id, trip.b.id, Math.floor(trip.start/120)].join(':')

export function remember(history, trip, today) {
  if (trip.demo || !trip.day || trip.day < today) return history
  const { network, a, b, start, deadline, walk } = trip
  const previous = history.find(r => routeId(r) === routeId(trip))
  const days = [...new Set([...(previous?.days || []), trip.day])].sort().slice(-14)
  const item = { network, a, b, start, deadline, walk, days }
  return [item, ...history.filter(r => r !== previous)].slice(0,8)
}

export function suggest(history, instant = new Date()) {
  return history.find(r => {
    const { day, now } = localTime(r.network, instant)
    const past = r.days.filter(d => d <= day && Date.parse(day)-Date.parse(d) < 28*86400000)
    return past.length >= 2 && past.some(d => weekday(d) === weekday(day)) &&
      now >= r.start - 90 && now < r.deadline
  })
}

export function upcoming(routine, today, now) {
  for (let i=0; i<=7; i++) {
    const day = new Date(Date.parse(today) + i*86400000).toISOString().slice(0,10)
    if (routine.week.includes(weekday(day)) && (i || routine.leave >= now)) return day
  }
}

export function reminder(routine, trip, result, history, instant = new Date()) {
  if (!routine) return
  const {day,now} = localTime(routine.network, instant)
  if (!routine.week.includes(weekday(day))) return
  const watching = !trip.demo && routeId(trip) === routeId(routine) && trip.day === day
  const option = watching ? result.primary : null
  const forecast = option ? prevention(result,history,day) : {}
  const leave = Math.min(routine.leave, option?.leave ?? Infinity, forecast.safer?.leave ?? Infinity)
  if (now < leave - routine.lead || now > leave) return
  return { day, leave, remaining: leave-now, level: forecast.level, watching,
    id: `${routeId(routine)}:${day}`, alternative: forecast.safer?.first.line }
}

// Export only a generic reminder. No stop names or trip IDs leave the device.
export function calendar(routine, instant = new Date()) {
  const {day,now} = localTime(routine.network,instant)
  const first = upcoming(routine,day,now).replaceAll('-','')
  const time = hhmm(routine.leave).replace(':','') + '00'
  const days = routine.week.map(i => ['SU','MO','TU','WE','TH','FR','SA'][i]).join(',')
  const stamp = instant.toISOString().replace(/[-:]/g,'').slice(0,15) + 'Z'
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NeverStranded//Commute//EN','BEGIN:VEVENT',
    `UID:${stamp}-${time}@neverstranded.local`,`DTSTAMP:${stamp}`,
    `DTSTART;TZID=${zone(routine.network)}:${first}T${time}`,'DURATION:PT5M',
    `RRULE:FREQ=WEEKLY;BYDAY=${days};COUNT=${routine.week.length*4}`,
    'SUMMARY:NeverStranded - Check your commute','BEGIN:VALARM','ACTION:DISPLAY',
    'DESCRIPTION:NeverStranded',`TRIGGER:-PT${routine.lead}M`,'END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n')
}

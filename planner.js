export const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const minutes = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
export const rides = p => p.legs.filter(l => l.mode !== 'walk')

export function localTime(network, instant = new Date()) {
  const timeZone = network === 'us' ? 'America/New_York' : 'Europe/Rome'
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  })
  const [day, time] = fmt.format(instant).split(' ')
  return { day, now: minutes(time) }
}

const problems = ['full', 'missing', 'passed']
const cancelled = s => ['CANCELED', 'CANCELLED', 'SKIPPED'].includes(s?.status)

function evaluate(plan, state) {
  let unavailable = false, warning = false, predicted = false
  const legs = plan.legs.map(l => {
    if (l.mode === 'walk') return { ...l }
    const report = state.reports[l.key] || {}
    const observation = state.live[l.trip]
    const first = observation?.stops[l.stop], last = observation?.stops[l.end]
    const dep = first?.dep ? minutes(first.dep.slice(11, 16)) : l.dep
    const arr = last?.arr ? minutes(last.arr.slice(11, 16)) : l.arr + dep - l.dep
    if (first?.dep || last?.arr) predicted = true
    if (Object.keys(report.counts || {}).some(k => k !== 'boarded') ||
        ['FULL', 'NOT_ACCEPTING_PASSENGERS'].includes(observation?.vehicle?.occupancy)) warning = true
    if (cancelled(first) || cancelled(last) || arr < dep || state.blocked.includes(l.key) ||
        problems.includes(report.mine) || problems.some(k => report.counts?.[k] >= 2)) unavailable = true
    return { ...l, scheduled: l.dep, dep, arr, report, vehicle: observation?.vehicle }
  })
  // Preserve the published walk duration even when a vehicle prediction changes.
  for (let i = 1; i < legs.length; i++) {
    const leg = legs[i], prev = legs[i - 1]
    if (leg.mode === 'walk') {
      leg.arr = prev.arr + leg.arr - leg.dep
      leg.dep = prev.arr
    } else if (prev.arr + (prev.mode === 'walk' ? 0 : 2) > leg.dep) unavailable = true
  }
  const leave = legs[0].dep - plan.before
  const arrival = legs.at(-1).arr + plan.after
  const first = rides({ legs })[0]
  const late = Math.max(0, arrival - state.deadline)
  return { ...plan, legs, first, leave, arrival, late, predicted, warning, unavailable }
}

export function rank(plans, state) {
  const list = plans.map(p => evaluate(p, state))
  const feasible = list.filter(p => !p.unavailable && p.leave >= state.now && p.arrival < 1440 &&
    (state.filter === 'all' || p.first.mode === state.filter))
  // A backup on the same vehicle is not a backup, even from a different stop.
  const score = p => p.arrival + (p.warning ? 12 : 0) + (p.legs.length - 1) * 2 + p.before
  feasible.sort((a, b) => a.late - b.late || score(a) - score(b) || a.leave - b.leave)
  const seen = new Set()
  const choices = feasible.filter(p => {
    if (seen.has(p.first.trip)) return false
    seen.add(p.first.trip)
    return true
  })
  const chosen = choices.findIndex(p => p.first.key === state.preferred)
  if (chosen > 0) choices.unshift(...choices.splice(chosen,1))
  const primary = choices[0]
  const backups = choices.slice(1).filter(p => p.leave >= primary.first.dep &&
    !rides(p).some(l => rides(primary).some(o => o.trip === l.trip)))
  return { list, choices, primary, backup: backups[0], last: backups.filter(p => !p.late).sort((a,b) => b.leave - a.leave)[0] }
}

export function example(back = false) {
  const a = { name: back ? 'Campus' : 'Parco Nord' }
  const b = { name: back ? 'Parco Nord' : 'Campus' }
  const now = back ? 820 : 434
  const plans = [['A12', 8, 35, 0], ['B7', 17, 43, 5], ['A12', 38, 65, 0]].map(([line, t, end, before]) => {
    const key = `${line}-${now + t}`
    return { before, after: 0, legs: [{ mode: 'bus', line, key, trip: key,
      origin: before ? 'Piazza Verde' : a.name, destination: b.name, dep: now + t, arr: now + end }] }
  })
  return { demo: true, network: 'it', a, b, now, deadline: now + 46, plans, back }
}

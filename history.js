// Count comparable, corroborated trips, not raw votes or unobserved services.
export function scenario(back) {
  return [
    ['A12', 'Parco Nord', 420, 8, 1, 3],
    ['B7', 'Piazza Verde', 450, 1, 0, 11],
    ['A12', 'Parco Nord', 450, 1, 1, 8],
    ['A12', 'Campus', 810, 1, 0, 9],
    ['B7', 'Piazza Verde', 810, 0, 1, 8],
    ['A12', 'Campus', 840, 0, 0, 6],
    ['C4', 'Giardini', 450, 1, 5, 4],
    ['C4', 'Giardini', 480, 0, 2, 7]
  ].map(([line,origin,slot,full,missing,boarded]) => ({
    line,origin,stop:origin,slot,full,missing,boarded,weekend:0,
    days:full+missing+boarded,total:full+missing+boarded
  }))
}

export function profile(leg, rows, day) {
  if (!leg || leg.mode !== 'bus') return
  const weekend = day ? Number([0,6].includes(new Date(day + 'T12:00Z').getUTCDay())) : 0
  const slot = Math.floor((leg.scheduled ?? leg.dep) / 30) * 30
  return rows.find(r => r.line === leg.line && r.stop === (leg.stop ?? leg.origin) &&
    r.slot === slot && r.weekend === weekend && r.total >= 5 && r.days >= 3)
}

export function pattern(row) {
  if (!row) return 'unknown'
  if (row.full >= 3 && row.full * 2 >= row.total) return 'crowded'
  if (row.missing >= 3 && row.missing * 3 >= row.total) return 'missing'
  if ((row.full + row.missing) * 3 >= row.total) return 'watch'
  return 'regular'
}

export function prevention(result, rows, day) {
  const risk = p => profile(p?.first, rows, day)
  const current = risk(result.primary)
  const level = pattern(current)
  const safer = ['crowded','missing','watch'].includes(level) && result.choices.slice(1)
    .find(p => !p.late && !p.warning && pattern(risk(p)) === 'regular')
  return {current, level, safer, alternative:risk(safer)}
}

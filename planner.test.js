import test from 'node:test'
import assert from 'node:assert/strict'
import { rank, localTime, example } from './planner.js'
import { answer, classify } from './assistant.js'

const { plans, now, deadline } = example()
const base = { now, deadline, live: {}, reports: {}, blocked: [], filter: 'all' }
const key = plans[0].legs[0].key
const choose = changes => rank(plans, { ...base, ...changes })

test('offline questions use the same walking cutoff as the planner in either language', () => {
  const it = a => a
  const en = (_,b) => b
  assert.equal(classify('What happens if I miss it?'), 'rescue')
  assert.match(answer('Bus pieno?', example(), base, it), /07:26.*B7.*07:31.*07:57/)
  assert.match(answer('How long can I wait?', example(), base, en), /07:26/)
  assert.match(answer('Arrivo entro le 07:45?', example(), base, it), /Ritardo: 4 min/)
  assert.equal(classify('xyz'), undefined)
})

test('no reports needed, last safe switch accounts for walking', () => {
  const { primary, last } = choose({})
  assert.equal(primary.first.line, 'A12')
  assert.equal(last.leave, now + 12)
  assert.equal(last.arrival, deadline - 3)
})
test('full or missing: fall back to another vehicle; undo restores primary', () => {
  for (const kind of ['full', 'missing']) {
    const reports = { [key]: { counts: { [kind]: 1 }, mine: kind } }
    assert.equal(choose({ reports }).primary.first.line, 'B7')
  }
  assert.equal(choose({}).primary.first.key, key)
})
test('one external report never removes a trip; two agree', () => {
  const withCount = full => choose({reports: { [key]: { counts: { full } } }})
  assert.equal(withCount(1).choices.length, 3)
  assert.equal(withCount(2).choices.length, 2)
})
test('a departure too far to walk to cannot rescue the student', () => {
  const result = choose({ now: now + 13 })
  assert.equal(result.primary.late, 19)
  assert.equal(result.last, undefined)
  assert.equal(choose({now: now + 40}).primary, undefined)
})
test('a delay that breaks a connection removes the plan', () => {
  const first = { ...plans[0].legs[0], stop: 'a', end: 'b' }
  const second = { ...first, dep: first.arr + 4, arr: first.arr + 12, trip: 'next', key: 'next' }
  const live = { [key]: { stops: { b: { arr: '2026-12-30T07:54:00-05:00' } } } }
  const connecting = [{...plans[0], legs: [first, second]}]
  assert.ok(rank(connecting, base).primary)
  assert.equal(rank(connecting, { ...base, live }).primary, undefined)
})
test('service day uses operator time, not device time', () => {
  const instant = new Date('2026-12-31T01:02:00Z')
  assert.equal(localTime('us', instant).day, '2026-12-30')
  assert.equal(localTime('it', instant).day, '2026-12-31')
})

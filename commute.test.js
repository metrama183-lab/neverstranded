import test from 'node:test'
import assert from 'node:assert/strict'
import { rank,example } from './planner.js'
import { scenario,pattern,prevention,profile } from './history.js'
import { calendar,remember,suggest,reminder,upcoming } from './commute.js'

const trip = example()
const state = { blocked:[], reports:{}, live:{}, filter:'all', now:trip.now, deadline:trip.deadline }
const sample = scenario()
const first = trip.plans[0].legs[0]
const day = '2027-01-11'
const routine = {network:'it', a:{id:'1'}, b:{id:'2'}, week:[1,3,5], start:415, leave:442, lead:10, deadline:480}
const instant = new Date('2027-01-11T06:14:00Z')

test('insufficient samples, weekends and different stops do not produce predictions', () => {
  assert.equal(pattern(profile(first,[],day)),'unknown')
  assert.equal(profile(first,sample,'2027-01-10'),undefined)
  assert.equal(profile({...first,stop:'other'},sample,day),undefined)
  assert.equal(profile(first,[{...sample[0],days:2}],day),undefined)
  assert.equal(profile(first,[{...sample[0],total:4}],day),undefined)
})

test('a less crowded route must still reach class in time and accept live exclusions', () => {
  const prediction = prevention(rank(trip.plans,state),sample,day)
  assert.equal(prediction.level,'crowded')
  assert.equal(prediction.safer.first.line,'B7')
  const preferred = prediction.safer.first.key
  const choose = extra => rank(trip.plans,{...state, preferred,...extra})
  assert.equal(choose({}).primary.first.line,'B7')
  assert.equal(choose({blocked:[preferred]}).primary.first.line,'A12')
  assert.equal(choose({reports:{[preferred]:{counts:{boarded:2}}}}).primary.warning,false)
  assert.ok(!prevention(rank(trip.plans,{...state,deadline:470}),sample,day).safer)
})

test('routine suggestions require separate travel dates and expire', () => {
  const add = (history,d) => remember(history,{...routine,day:d},'2027-01-01')
  const history = add(add([],'2027-01-04'),'2027-01-04')
  assert.equal(suggest(history,instant),undefined)
  const next = add(history,'2027-01-06')
  assert.equal(suggest(next,instant).a.id,'1')
  assert.equal(suggest(next,new Date('2027-05-10T05:14Z')),undefined)
  assert.equal(remember(next,trip,day),next)
})

test('reminders match network time, not device time; calendar contains no stops', () => {
  const today = {...trip,...routine,day,demo:false}
  const result = rank(trip.plans,state)
  assert.equal(reminder(routine,today,result,sample,instant).remaining,8)
  assert.equal(reminder(routine,today,result,sample,instant).alternative,'B7')
  assert.equal(reminder(routine,today,result,sample,new Date('2027-01-11T06:23Z')),undefined)
  assert.equal(reminder({...routine,network:'us'},today,result,sample,instant),undefined)
  assert.equal(upcoming(routine,day,443),'2027-01-13')
  const exportText = calendar({...routine,a:{name:'Private'}},instant)
  assert.match(exportText,/Europe\/Rome:20270111T072200/)
  assert.match(exportText,/BYDAY=MO,WE,FR;COUNT=12/)
  assert.match(exportText,/TRIGGER:-PT10M/)
  assert.ok(!exportText.includes('Private'))
})

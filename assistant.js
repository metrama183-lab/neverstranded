import { hhmm, rank } from './planner.js'

// Nearest example classifier on character trigrams. It selects a question,
// never generates a time or submits a report.
const examples = {
  rescue: ['bus pieno', 'sono rimasto a piedi', 'la corsa è saltata', 'non è arrivato', 'ho perso il bus',
    'già passato', 'piano b', 'alternative', 'full bus', 'missed the bus', 'no show', 'stranded', 'backup', 'cancelled',
    'what happens if I miss it', 'the bus is full', 'e se non passa', 'se perdo la corsa'],
  cutoff: ['fino a quando posso aspettare', 'quanto posso aspettare', 'ultima corsa utile', 'ultima possibilità',
    'how long can I wait', 'last bus', 'latest departure'],
  deadline: ['arrivo in tempo', 'arrivo entro', 'sono in ritardo', 'entro a scuola alle', 'faccio in tempo',
    'am I late', 'will I make it', 'arrive by', 'class starts at'],
  leave: ['quando devo partire', 'che bus prendo', 'quando esco', 'a che ora passa', 'quando parte',
    'when should I leave', 'which bus', 'when is the next bus']
}
function features(text) {
  const s = ' ' + text.toLowerCase().normalize('NFD').replace(/[^a-z ]/g,'').trim() + ' '
  return new Set(Array.from({length:s.length-2}, (_,i) => s.slice(i,i+3)))
}
const index = Object.entries(examples).flatMap(([type, texts]) => texts.map(s => [type,features(s)]))
export function classify(text) {
  const query = features(text)
  let best = .31, intent
  for (const [type, sample] of index) {
    const common = [...sample].filter(g => query.has(g)).length
    const score = 2 * common / (query.size + sample.size)
    if (score > best) { best = score; intent = type }
  }
  return intent
}

export function answer(text, trip, state, t) {
  const intent = classify(text)
  const match = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/)
  if (!intent && !match) return t('Prova una domanda qui sopra.', 'Try one of the questions above.')
  const deadline = match ? Number(match[1])*60 + Number(match[2]) : state.deadline
  const current = rank(trip.plans,state)
  const { primary, last } = rank(trip.plans, { ...state, deadline,
    ...(intent === 'rescue' && current.primary ? {filter:'all',blocked:[...state.blocked,current.primary.first.key]} : {}) })
  const option = intent === 'cutoff' ? last : primary
  if (!option) return t('Non trovo una corsa adatta tra i risultati. Prova un altro orario o fermata.',
    'No suitable ride in these results. Try another stop or time.')
  const l = option.first
  const lead = intent === 'rescue' ? t('Se perdi la prima corsa: ', 'If you miss the first ride: ') :
    intent === 'cutoff' ? t('Ultimo piano B in orario: ', 'Last on-time backup: ') : t('Per questa tratta: ', 'For this trip: ')
  const end = option.late ? t(`Ritardo: ${option.late} min.`, `${option.late} min late.`) :
    t(`Margine: ${deadline-option.arrival} min.`, `${deadline-option.arrival} min to spare.`)
  return lead + t(`parti alle ${hhmm(option.leave)}. Prendi ${l.line} a ${l.origin} alle ${hhmm(l.dep)}. Arrivo alle ${hhmm(option.arrival)}. `,
    `leave at ${hhmm(option.leave)}. Take ${l.line} at ${l.origin} at ${hhmm(l.dep)}. Arrive at ${hhmm(option.arrival)}. `) + end
}

import {
  createElement, BusFront, TrainFront, Footprints, Route, Globe, ChevronRight, ArrowRight, ArrowUpDown,
  Plus, Bookmark, Info, LifeBuoy, UsersRound, Clock3, OctagonX, Flag, Radio, RotateCcw, Share2, X,
  ClockAlert, MapPin, Sparkles, Trash2, Send, Check, Pencil, CircleAlert, WifiOff, RefreshCw, CalendarDays,
  ChartNoAxesCombined, Printer, Download, Bell, Map, CalendarPlus, BellRing,
  UserRound, LogOut, LockKeyhole, Cloud, Mail
} from 'lucide'
import { storage } from './profile.js'
export { storage }

const icons = {
  account:UserRound, logout:LogOut, lock:LockKeyhole, cloud:Cloud, mail:Mail,
  insights: ChartNoAxesCombined, print: Printer, install: Download, bell: Bell, map: Map,
  calendar: CalendarPlus, enabled: BellRing, boarded: Check,
  bus: BusFront, rail: TrainFront, walk: Footprints, trip: Route, lang: Globe, next: ChevronRight,
  arrow: ArrowRight, swap: ArrowUpDown, plus: Plus, saved: Bookmark, info: Info, rescue: LifeBuoy,
  full: UsersRound, passed: BusFront, missing: OctagonX, late: ClockAlert, reports: Flag, live: Radio,
  undo: RotateCcw, share: Share2, x: X, clock: Clock3, pin: MapPin, ai: Sparkles, trash: Trash2,
  send: Send, check: Check, edit: Pencil, warn: CircleAlert, offline: WifiOff, refresh: RefreshCw, date: CalendarDays
}
export const $ = s => document.querySelector(s)
export const dialog = $('dialog')
export const html = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
export let lang = storage.get('lang', navigator.language.startsWith('en') ? 'en' : 'it')
export function toggleLanguage() {
  lang = lang === 'it' ? 'en' : 'it'
  storage.set('lang', lang)
}
export const t = (it, en) => lang === 'it' ? it : en
export function icon(name, size = 19) {
  const svg = createElement(icons[name])
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  svg.setAttribute('aria-hidden', 'true')
  return svg.outerHTML
}
export const button = (action, label, name, cls = '', title = '') =>
  `<button type="button" data-action="${action}" class="${cls}" ${title ? `aria-label="${html(title)}" title="${html(title)}"` : ''}>
    ${name ? icon(name) : ''}${label}</button>`
export const circle = (action, name, title) => button(action, '', name, 'circle', title)
export function modal(title, body) {
  dialog.innerHTML = `<div class="modal-head"><h2 id="title">${title}</h2>${circle('close', 'x', t('Chiudi', 'Close'))}</div>${body}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
let timer
export function toast(text) {
  clearTimeout(timer)
  $('#toast').textContent = text
  timer = setTimeout(() => $('#toast').textContent = '', 4200)
}
export function saveError(error) {
  return error.message === '409' ?
    t('Modifiche da un altro dispositivo. Elenco aggiornato, riprova.', 'Updated on another device. List refreshed, please retry.') :
    t('Non salvato. Verifica connessione e accesso.', 'Not saved. Check connection and sign-in.')
}
export async function api(path, data) {
  const response = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw Error(String(response.status))
  return response.json()
}

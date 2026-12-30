import { $, button, dialog, html as h, icon, modal, saveError, t, toast } from './ui.js'
import { account, local, refreshProfile, request, saved, savePrivate, sessionChanged } from './profile.js'

const login = () => t('Accedi','Sign in')
const register = () => t('Registrati','Sign up')
const profile = () => t('Profilo privato','Private profile')
const privateText = () => t('Tratte e promemoria sincronizzati con il tuo account.', 'Routes and reminders synced to your account.')
export const accountButton = () => `<button class="account" data-action="account" aria-label="${account.user?profile():login()}">
  ${icon('account',18)}<span>${account.user?h(account.user.name.split(' ')[0]):login()}</span></button>`

function errorMessage(e) {
  const code = e.message
  if (code === '429' || code === 'TOO_MANY_REQUESTS') return t('Troppi tentativi. Riprova tra poco.', 'Too many attempts. Try again shortly.')
  if (code === 'EMAIL_NOT_VERIFIED') return t('Apri il link di conferma nella tua email.', 'Check your inbox for a verification link.')
  if (/ALREADY_EXISTS/.test(code)) return t('Email già registrata. Accedi o recupera la password.', 'Email already registered. Sign in or reset your password.')
  if (/INVALID_TOKEN|EXPIRED/.test(code)) return t('Link scaduto o non valido. Richiedine uno nuovo.', 'Expired or invalid link. Request a new one.')
  if (/PASSWORD_TOO/.test(code)) return t('Usa da 12 a 128 caratteri.', 'Use 12 to 128 characters.')
  if (/INVALID_EMAIL|INVALID_PASSWORD|USER_NOT_FOUND/.test(code)) return t('Controlla email e password.', 'Check your email and password.')
  return t('Operazione non riuscita. Verifica la connessione e riprova.', 'Unable to continue. Check your connection and retry.')
}

function message(title, text) {
  modal(title,`<p>${text}</p>${button('signin',login(),'account','primary wide')}`)
  $('[data-action="signin"]').onclick = () => showAccount()
}

function formHandler(task) {
  const form = $('#account-form')
  form.onsubmit = async e => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(form))
    const submit = form.querySelector('button[type="submit"]')
    const error = form.querySelector('[role=alert]')
    error.textContent = ''
    submit.disabled = true
    form.setAttribute('aria-busy','true')
    try { await task(data) } catch (err) {
      error.textContent = errorMessage(err)
    } finally {
      submit.disabled = false
      form.removeAttribute('aria-busy')
    }
  }
}

export function showAccount(mode = 'signin', token = '') {
  if (account.user && mode !== 'reset') return showProfile()
  const signup = mode === 'signup', reset = mode === 'reset', forgot = mode === 'forgot'
  const normal = !forgot && !reset
  const title = signup ? register() : reset ? t('Nuova password','New password') :
    forgot ? t('Recupera password','Reset password') : login()
  const submit = forgot ? t('Richiedi link','Request link') : reset ? t('Salva nuova password','Save new password') : title
  modal(title,`
    ${normal ? `<p class="note">${t('Ritrova le tue tratte su ogni dispositivo. Puoi anche continuare come ospite.', 'Access your routes on any device or continue as a guest.')}</p>
    <div class="segments auth-tabs">${button('signin',login(),'',signup?'':'selected')}${button('signup',register(),'',signup?'selected':'')}</div>
    ${account.providers.map(key=>button('social:'+key,t('Continua con ','Continue with ')+(key==='google'?'Google':'Apple'),'','outline wide')).join('')}`:''}
    <form id="account-form">
      ${signup ? `<label>${t('Nome o nickname','Name or nickname')}<input name="name" autocomplete="nickname" maxlength="60" required pattern=".*\\S.*"></label>`:''}
      ${reset?'':`<label>Email<input type="email" name="email" autocomplete="email" maxlength="254" autocapitalize="off" required></label>`}
      ${forgot?'':`<label>Password<input type="password" name="password" autocomplete="${signup||reset?'new-password':'current-password'}" minlength="${signup||reset?12:1}" maxlength="128" required></label>`}
      ${signup||reset?`<small>${t('Almeno 12 caratteri.', 'At least 12 characters.')}</small>`:''}
      ${mode==='signin'?button('forgot',t('Password dimenticata?','Forgot password?'),'','text'):''}
      ${forgot&&account.localMail?`<p class="note">${t('Modalità locale: nessuna email inviata. Il link è disponibile solo sul computer del server in data/private/mail/.','Local mode: no email is sent. The link is only on the server in data/private/mail/.')}</p>`:''}
      <div id="error" role="alert"></div>
      <button type="submit" class="primary wide">${icon(forgot?'mail':'lock')}${submit}</button>
    </form>
    ${normal?button('close',t('Continua come ospite','Continue as guest'),'','text wide'):button('signin',login(),'account','text wide')}
  `)
  for (const el of dialog.querySelectorAll('[data-action]')) {
    const [action,provider] = el.dataset.action.split(':')
    if (['signin','signup','forgot'].includes(action)) el.onclick = () => showAccount(action)
    if (action === 'social') el.onclick = async () => {
      el.disabled = true
      try {
        const result = await request('auth/sign-in/social',{provider,callbackURL:'/?profile=1',disableRedirect:true})
        location.assign(result.url)
      } catch (e) { $('#error').textContent=errorMessage(e); el.disabled=false }
    }
  }
  formHandler(async data=>{
    if (forgot) {
      await request('auth/request-password-reset',{email:data.email,redirectTo:location.origin+'/'})
      message(title,account.localMail ? t('Se l’account esiste, apri il link in data/private/mail/ entro 15 minuti.',
        'If the account exists, open the link in data/private/mail/ within 15 minutes.') :
        t('Se l’account esiste riceverai un link valido per 15 minuti.', 'If the account exists, you will receive a link valid for 15 minutes.'))
    } else if (reset) {
      await request('auth/reset-password',{token,newPassword:data.password})
      sessionChanged()
    } else {
      if (signup) data.name = data.name.trim()
      const result = await request(`auth/sign-${signup?'up':'in'}/email`,{...data,callbackURL:'/?verified=1'})
      if (signup && !result.token) {
        message(t('Conferma la tua email','Verify your email'),t('Controlla la posta prima di accedere.', 'Check your inbox before signing in.'))
      } else sessionChanged()
    }
  })
}

function showProfile() {
  const {user} = account
  const guest = local.get('saved',[])
  const missing = guest.filter(g=>!saved.some(s=>s.network===g.network && s.a.id===g.a.id && s.b.id===g.b.id && s.start===g.start))
  modal(profile(),`
    <div class="identity">${icon('account',24)}<div><b>${h(user.name)}</b><small>${h(user.email)}</small></div></div>
    <p class="note">${account.ready?privateText():t('Offline: sincronizzazione sospesa.', 'Offline: sync paused.')}</p>
    ${button('account-saved', t('Le mie tratte','My routes')+` (${saved.length})`,'saved','outline wide')}
    ${button('account-routine',t('Preferenze e notifiche','Preferences and notifications'),'bell','outline wide')}
    ${missing.length ? `<details class="import"><summary>${t('Importa tratte ospite','Import guest routes')} (${missing.length})</summary>
      <p class="note">${t('Importa solo le tue tratte. La copia ospite resterà sul dispositivo.', 'Only import your own routes. Guest copies will stay on this device.')}</p>
      ${missing.map((r,i)=>`<label class="toggle"><input type="checkbox" value="${i}">${h(r.a.name)} → ${h(r.b.name)}</label>`).join('')}
      ${button('import',t('Importa selezionate','Import selected'),'cloud','outline wide')}</details>`:''}
    <form id="account-form">
      <label>${t('Nome o nickname','Name or nickname')}<input name="name" value="${h(user.name)}" maxlength="60" required pattern=".*\\S.*"></label>
      <div id="error" role="alert"></div>
      <button type="submit" class="primary wide">${t('Aggiorna profilo','Update profile')}</button>
    </form>
    ${button('logout',t('Esci dall’account','Sign out'),'logout','text wide')}`)
  $('[data-action="logout"]').onclick = async () => {
    try { await request('auth/sign-out'); sessionChanged() }
    catch { $('#error').textContent=t('Riconnettiti per terminare la sessione.', 'Reconnect to sign out.') }
  }
  const add = $('[data-action="import"]')
  if (add) add.onclick = async () => {
    const rows = [...dialog.querySelectorAll('.import input:checked')].map(el=>missing[el.value])
    if (!rows.length) { $('#error').textContent=t('Scegli le tratte da importare.', 'Select routes to import.'); return }
    add.disabled=true
    try {
      await savePrivate({saved:[...saved,...rows]})
      dialog.close()
      toast(t('Tratte importate','Routes imported'))
    } catch (err) { $('#error').textContent=saveError(err); add.disabled=false }
  }
  formHandler(async data=>{
    await request('auth/update-user',{name:data.name.trim()})
    await refreshProfile()
    dialog.close()
    toast(t('Profilo aggiornato','Profile updated'))
  })
}

export function handleReturn() {
  const query = new URLSearchParams(location.search)
  if (!['token','profile','error','verified'].some(k=>query.has(k))) return
  history.replaceState(null,'','/')
  if (query.has('token')) showAccount('reset',query.get('token'))
  else if (query.has('error')) message(t('Accesso non completato','Sign-in incomplete'),t('Link non valido o accesso annullato.', 'Invalid link or sign-in cancelled.'))
  else if (query.has('verified')) message(t('Email verificata','Email verified'),t('Ora puoi accedere.', 'You can now sign in.'))
  else if (account.user) showProfile()
  else toast(t('Sessione terminata. Puoi accedere di nuovo.', 'Session ended. You can sign in again.'))
}

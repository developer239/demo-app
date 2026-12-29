// The sign-in screens and the one chat thread; everything Claude goes through window.claude (preload.js).
const $ = (id) => document.getElementById(id)
const reason = (error) => error.message.replace(/^Error invoking remote method '\w+': (Error: )?/, '')
// Claude's bubble while a turn runs, null otherwise.
let answer = null

const show = (screen) => {
  for (const id of ['checking', 'signed-out', 'signing-in', 'chat']) {
    $(id).hidden = id !== screen
  }
}

// Every button's state follows from whether Claude is answering, the typed text and the thread.
const refresh = () => {
  $('send').textContent = answer ? 'Stop' : 'Send'
  $('send').classList.toggle('primary', !answer)
  $('send').disabled = !answer && !$('input').value.trim()
  $('clear').disabled = Boolean(answer) || !$('messages').hasChildNodes()
  $('logout').disabled = Boolean(answer)
}

const check = async () => {
  $('checking').textContent = 'Checking your Claude sign-in...'
  show('checking')

  try {
    const status = await window.claude.status()
    $('account').textContent = `Signed in as ${status.email}`
    show(status.loggedIn ? 'chat' : 'signed-out')
  } catch (error) {
    $('checking').textContent = `Could not check your Claude sign-in: ${reason(error)}`
  }
}

const bubble = (kind, text) => {
  const element = document.createElement('div')
  element.className = `msg ${kind}`
  element.textContent = text
  $('messages').append(element)
  element.scrollIntoView()

  return element
}

const clearChat = () => {
  window.claude.clear()
  $('messages').replaceChildren()
  refresh()
}

$('login').onclick = async () => {
  $('login-error').textContent = ''
  show('signing-in')

  try {
    await window.claude.login()
  } catch (error) {
    $('login-error').textContent = `Sign-in did not finish: ${reason(error)}`
  }

  await check()
}

$('code-form').onsubmit = (event) => {
  event.preventDefault()
  window.claude.code($('code').value.trim())
  $('code').value = ''
}

$('cancel').onclick = () => window.claude.cancel()

$('logout').onclick = async () => {
  try {
    await window.claude.logout()
  } catch (error) {
    $('account').textContent = `Sign-out failed: ${reason(error)}`
    return
  }

  clearChat()
  await check()
}

$('composer').onsubmit = async (event) => {
  event.preventDefault()
  if (answer) {
    window.claude.stop()
    return
  }

  const text = $('input').value.trim()
  bubble('user', text)
  answer = bubble('claude streaming', '')
  $('input').value = ''
  refresh()

  try {
    const final = await window.claude.send(text)
    if (final !== null) {
      answer.textContent = final
    }
  } catch (error) {
    answer.className = 'msg failed'
    answer.textContent = `The turn failed: ${reason(error)}`
    // The failed message comes back to the box, unless something new was typed there meanwhile.
    $('input').value ||= text
  }

  answer.classList.remove('streaming')
  answer = null
  refresh()
}

// Enter sends and Shift+Enter starts a new line; while Claude answers, Enter starts a new line too (Stop is a click).
$('input').onkeydown = (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !answer && $('input').value.trim()) {
    event.preventDefault()
    $('composer').requestSubmit()
  }
}

$('input').oninput = refresh
$('clear').onclick = clearChat

window.claude.onDelta((text) => {
  answer.textContent += text
  answer.scrollIntoView(false)
})

window.claude.folder().then((folder) => ($('folder').textContent = folder))
refresh()
check()

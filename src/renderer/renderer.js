// The sign-in screens and the one chat thread; everything Claude goes through globalThis.claude (preload.cjs).

/**
 * The page's element with this id, which must be of this type.
 * @template {HTMLElement} TElement
 * @param {string} id
 * @param {{ new (): TElement, name: string }} type
 * @returns {TElement}
 */
const element = (id, type) => {
  const found = document.querySelector(`#${id}`)
  if (!(found instanceof type)) {
    throw new TypeError(`The page has no ${type.name} #${id}`)
  }

  return found
}

const checking = element('checking', HTMLParagraphElement)
const signedOut = element('signed-out', HTMLElement)
const signingIn = element('signing-in', HTMLElement)
const chat = element('chat', HTMLElement)
const folder = element('folder', HTMLParagraphElement)
const loginButton = element('login', HTMLButtonElement)
const loginError = element('login-error', HTMLParagraphElement)
const codeForm = element('code-form', HTMLFormElement)
const codeInput = element('code', HTMLInputElement)
const cancelButton = element('cancel', HTMLButtonElement)
const account = element('account', HTMLSpanElement)
const logoutButton = element('logout', HTMLButtonElement)
const messages = element('messages', HTMLElement)
const composer = element('composer', HTMLFormElement)
const input = element('input', HTMLTextAreaElement)
const sendButton = element('send', HTMLButtonElement)
const clearButton = element('clear', HTMLButtonElement)

// Claude's message while a turn runs, null otherwise.
/** @type {HTMLDivElement | null} */
let answer = null

/** @param {unknown} error */
const reason = (error) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '\w+': (?:Error: )?/u,
    ''
  )

/** @param {HTMLElement} screen */
const show = (screen) => {
  for (const each of [checking, signedOut, signingIn, chat]) {
    each.hidden = each !== screen
  }
}

// Every button's state follows from whether Claude is answering, the typed text and the thread.
const refresh = () => {
  const isAnswering = answer !== null
  sendButton.textContent = isAnswering ? 'Stop' : 'Send'
  sendButton.classList.toggle('primary', !isAnswering)
  sendButton.disabled = !isAnswering && input.value.trim() === ''
  clearButton.disabled = isAnswering || !messages.hasChildNodes()
  logoutButton.disabled = isAnswering
}

const check = async () => {
  checking.textContent = 'Checking your Claude sign-in...'
  show(checking)

  try {
    const status = await globalThis.claude.status()
    if (status.loggedIn) {
      account.textContent = `Signed in as ${status.email}`
      show(chat)
    } else {
      show(signedOut)
    }
  } catch (error) {
    checking.textContent = `Could not check your Claude sign-in: ${reason(error)}`
  }
}

/**
 * @param {string} kind
 * @param {string} text
 */
const bubble = (kind, text) => {
  const message = document.createElement('div')
  message.className = `msg ${kind}`
  message.textContent = text
  messages.append(message)
  message.scrollIntoView()

  return message
}

const clearChat = () => {
  globalThis.claude.clear()
  messages.replaceChildren()
  refresh()
}

const signIn = async () => {
  loginError.textContent = ''
  show(signingIn)

  try {
    await globalThis.claude.login()
  } catch (error) {
    loginError.textContent = `Sign-in did not finish: ${reason(error)}`
  }

  await check()
}

const signOut = async () => {
  try {
    await globalThis.claude.logout()
  } catch (error) {
    account.textContent = `Sign-out failed: ${reason(error)}`
    return
  }

  clearChat()
  await check()
}

// A turn starts with the user's message and Claude's empty one, which the answer streams into.
/** @param {string} text */
const startTurn = (text) => {
  bubble('user', text)
  const reply = bubble('claude streaming', '')
  answer = reply
  input.value = ''
  refresh()

  return reply
}

/** @param {HTMLElement} reply */
const endTurn = (reply) => {
  reply.classList.remove('streaming')
  answer = null
  refresh()
}

/** @param {string} text */
const ask = async (text) => {
  const reply = startTurn(text)

  try {
    const final = await globalThis.claude.send(text)
    if (final !== null) {
      reply.textContent = final
    }
  } catch (error) {
    reply.className = 'msg failed'
    reply.textContent = `The turn failed: ${reason(error)}`
    // The failed message comes back to the box, unless something new was typed there meanwhile.
    if (input.value === '') {
      input.value = text
    }
  }

  endTurn(reply)
}

loginButton.addEventListener('click', () => {
  signIn().catch(globalThis.reportError)
})

codeForm.addEventListener('submit', (event) => {
  event.preventDefault()
  globalThis.claude.code(codeInput.value.trim())
  codeInput.value = ''
})

cancelButton.addEventListener('click', () => globalThis.claude.cancel())

logoutButton.addEventListener('click', () => {
  signOut().catch(globalThis.reportError)
})

composer.addEventListener('submit', (event) => {
  event.preventDefault()
  if (answer !== null) {
    globalThis.claude.stop()
    return
  }

  ask(input.value.trim()).catch(globalThis.reportError)
})

// Enter sends and Shift+Enter starts a new line; while Claude answers, Enter starts a new line too (Stop is a click).
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && answer === null && input.value.trim() !== '') {
    event.preventDefault()
    composer.requestSubmit()
  }
})

input.addEventListener('input', refresh)
clearButton.addEventListener('click', clearChat)

globalThis.claude.onDelta((text) => {
  answer?.append(text)
  answer?.scrollIntoView(false)
})

globalThis.claude
  .folder()
  .then((path) => (folder.textContent = path))
  .catch(globalThis.reportError)
refresh()
check().catch(globalThis.reportError)

// Wraps the Claude Code CLI as misha-workers' Claude Code driver does: one `claude -p` stream-json process per chat
// turn, `--session-id` on a thread's first turn and `--resume` after it, and Stop as an `interrupt` control request.
const { app, BrowserWindow, ipcMain } = require('electron')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { createInterface } = require('node:readline')

// The app's sign-in lives apart from the terminal's (~/.claude), and its chats run in an empty folder of their own.
const CONFIG_FOLDER = join(app.getPath('userData'), 'claude')
const CHAT_FOLDER = join(app.getPath('userData'), 'chat')

// Removed so the CLI answers on the app's subscription sign-in, never on a key or token from the environment.
const STRIPPED_VARIABLES = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']

// Chat only, on Sonnet 5.5 at high effort (the owner's choice): no tools, no MCP servers and no settings files, so
// nothing can ask for a permission.
const CHAT_ARGS = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
  '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--model', 'claude-sonnet-5-5', '--effort', 'high',
]

let appWindow
let login = null
let turn = null
// The thread's Claude Code session, set once a turn's result shows the CLI recorded it; Clear forgets it.
let sessionId = null

const claude = (args) => {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: CONFIG_FOLDER }
  for (const name of STRIPPED_VARIABLES) {
    delete env[name]
  }

  const child = spawn('claude', args, { cwd: CHAT_FOLDER, env })
  // A write to a CLI that already exited fails with EPIPE; the exit itself is what each caller reports.
  child.stdin.on('error', () => {})

  return child
}

const startError = (error) => new Error(`Claude Code's claude command did not start: ${error.message}`)

// Runs one `claude` command to its end; `onStart` receives the process.
const run = (args, onStart) =>
  new Promise((resolve, reject) => {
    const child = claude(args)
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => reject(startError(error)))
    child.on('close', (code) => resolve({ code, stdout, said: stderr.trim() || stdout.trim() }))
    onStart?.(child)
  })

// `auth status --json` prints the status whether or not anyone is signed in; it exits 1 when nobody is.
ipcMain.handle('status', async () => {
  const { stdout, said } = await run(['auth', 'status', '--json'])

  try {
    return JSON.parse(stdout)
  } catch {
    throw new Error(said)
  }
})

// The folder the CLI runs in, which the page shows as the current directory.
ipcMain.handle('folder', () => CHAT_FOLDER)

ipcMain.handle('login', async () => {
  const { code, said } = await run(['auth', 'login', '--claudeai'], (child) => (login = child))
  const isCancelled = login === null
  login = null
  if (!isCancelled && code !== 0) {
    throw new Error(said || `claude auth login exited with code ${code}`)
  }
})

// The code the browser shows when it cannot return to the CLI, typed into the CLI's "Paste code here" prompt.
ipcMain.on('code', (_event, code) => login?.stdin.write(`${code}\n`))

ipcMain.on('cancel', () => {
  login?.kill()
  login = null
})

ipcMain.handle('logout', async () => {
  const { code, said } = await run(['auth', 'logout'])
  if (code !== 0) {
    throw new Error(said || `claude auth logout exited with code ${code}`)
  }
})

// One turn: streams the answer's text to the page and resolves with the final answer, or null when Stop ended it.
ipcMain.handle('send', (_event, text) => {
  const id = sessionId ?? randomUUID()
  const child = claude([...CHAT_ARGS, sessionId === null ? '--session-id' : '--resume', id])
  turn = child

  return new Promise((resolve, reject) => {
    let stderr = ''
    let hasResult = false
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => reject(startError(error)))

    child.on('close', (code) => {
      turn = null
      if (!hasResult) {
        reject(new Error(`claude exited with code ${code} before it answered: ${stderr.trim()}`))
      }
    })

    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = JSON.parse(line)
      if (message.type === 'stream_event' && message.event.delta?.type === 'text_delta') {
        appWindow.webContents.send('delta', message.event.delta.text)
      }

      if (message.type !== 'result') {
        return
      }

      // Any result, a failed one included, means the CLI recorded the session, so the next turn resumes it.
      hasResult = true
      sessionId = id
      child.stdin.end()

      if (message.terminal_reason === 'aborted_streaming') {
        resolve(null)
      } else if (message.is_error) {
        reject(new Error(message.result ?? message.subtype))
      } else {
        resolve(message.result)
      }
    })

    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`)
  })
})

ipcMain.on('stop', () => {
  turn?.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'stop', request: { subtype: 'interrupt' } })}\n`)
})

ipcMain.on('clear', () => (sessionId = null))

app.whenReady().then(() => {
  mkdirSync(CHAT_FOLDER, { recursive: true })
  appWindow = new BrowserWindow({ width: 760, height: 640, webPreferences: { preload: join(__dirname, 'preload.js') } })
  appWindow.webContents.on('will-navigate', (event) => event.preventDefault())
  appWindow.loadFile(join(__dirname, 'index.html'))
})

app.on('window-all-closed', () => app.quit())

app.on('will-quit', () => {
  login?.kill()
  turn?.kill()
})

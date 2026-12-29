// Wraps the Claude Code CLI as misha-workers' Claude Code driver does: one `claude -p` stream-json process per chat
// turn, `--session-id` on a thread's first turn and `--resume` after it, and Stop as an `interrupt` control request.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { z } from 'zod'

import { readShellPath } from './shell-path.js'

/** @import { ChildProcessWithoutNullStreams } from 'node:child_process' */
/** @import { WebContents } from 'electron' */

// The app's sign-in lives apart from the terminal's (~/.claude), and its chats run in an empty folder of their own.
const CONFIG_FOLDER = join(app.getPath('userData'), 'claude')
const CHAT_FOLDER = join(app.getPath('userData'), 'chat')

// Removed so the CLI answers on the app's subscription sign-in, never on a key or token from the environment.
const STRIPPED_VARIABLES = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'])

// Chat only, on Sonnet 5.5 at high effort (the owner's choice): no tools, no MCP servers and no settings files, so
// nothing can ask for a permission.
const CHAT_ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--tools',
  '',
  '--strict-mcp-config',
  '--setting-sources',
  '',
  '--model',
  'claude-sonnet-5-5',
  '--effort',
  'high',
]

// The window's size, the one its screens were checked at.
const WINDOW_WIDTH = 760
const WINDOW_HEIGHT = 640

// What the page needs of `auth status --json`: whether anyone is signed in, and as whom.
const StatusSchema = z.union([
  z.looseObject({ loggedIn: z.literal(true), email: z.string() }),
  z.looseObject({ loggedIn: z.literal(false) }),
])

// The stream-json lines a turn reads: text deltas while Claude answers, then the turn's result. Only what the app reads
// is required, since other lines carry other shapes (a message_delta's delta has no type).
const DeltaSchema = z.looseObject({ type: z.string().optional(), text: z.string().optional() })
const LineSchema = z.looseObject({
  type: z.string(),
  event: z.looseObject({ delta: DeltaSchema.optional() }).optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  subtype: z.string().optional(),
  terminal_reason: z.string().optional(),
})

/** @type {ChildProcessWithoutNullStreams | null} */
let login = null
/** @type {ChildProcessWithoutNullStreams | null} */
let turn = null
// The thread's Claude Code session, set once a turn's result shows the CLI recorded it; Clear forgets it.
/** @type {string | null} */
let sessionId = null
// The login shell's PATH, which the packaged app on macOS reads at start (shell-path.js), since Finder starts it without
// the folders `claude` lives in. Development inherits the terminal's PATH, and Windows starts apps with the user's.
/** @type {string | null} */
let loginPath = null

/** @param {string[]} args */
const claude = (args) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !STRIPPED_VARIABLES.has(name)))
  const child = spawn('claude', args, {
    cwd: CHAT_FOLDER,
    env: { ...env, ...(loginPath === null ? {} : { PATH: loginPath }), CLAUDE_CONFIG_DIR: CONFIG_FOLDER },
  })
  // A write to a CLI that already exited fails with EPIPE; ending the process leaves its exit for the caller to report.
  child.stdin.on('error', () => child.kill())

  return child
}

/** @param {Error} error */
const startError = (error) => new Error(`Claude Code's claude command did not start: ${error.message}`)

/**
 * Runs one `claude` command to its end; `onStart` receives the process.
 * @param {string[]} args
 * @param {(child: ChildProcessWithoutNullStreams) => void} [onStart]
 * @returns {Promise<{ code: number | null, stdout: string, said: string }>}
 */
const run = (args, onStart) =>
  new Promise((resolve, reject) => {
    const child = claude(args)
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.on('error', (error) => reject(startError(error)))
    child.on('close', (code) => resolve({ code, stdout, said: stderr.trim() === '' ? stdout.trim() : stderr.trim() }))
    onStart?.(child)
  })

/**
 * A command's failure in the CLI's own words, or its exit code when it said nothing.
 * @param {{ code: number | null, said: string }} ended
 * @param {string} command
 */
const failure = ({ code, said }, command) => new Error(said === '' ? `${command} exited with code ${code}` : said)

/**
 * The answer a turn's result line gives: its text, null when Stop ended the turn, or a rejection with the CLI's reason.
 * @param {z.infer<typeof LineSchema>} result
 * @returns {Promise<string | null>}
 */
const answerOf = (result) => {
  if (result.terminal_reason === 'aborted_streaming') {
    return Promise.resolve(null)
  }

  if (result.is_error === true) {
    return Promise.reject(new Error(result.result ?? result.subtype))
  }

  return Promise.resolve(result.result ?? null)
}

/**
 * Reads one turn's stream-json lines: text deltas go to the page, and the result settles the turn.
 * @param {ChildProcessWithoutNullStreams} child
 * @param {WebContents} page
 * @param {string} id
 * @returns {Promise<string | null>}
 */
const readTurn = (child, page, id) =>
  new Promise((resolve, reject) => {
    let stderr = ''
    let hasResult = false
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.on('error', (error) => reject(startError(error)))

    child.on('close', (code) => {
      turn = null
      if (!hasResult) {
        reject(new Error(`claude exited with code ${code} before it answered: ${stderr.trim()}`))
      }
    })

    /** @param {string} line */
    const readLine = (line) => {
      const message = LineSchema.parse(JSON.parse(line))
      const delta = message.event?.delta
      if (message.type === 'stream_event' && delta?.type === 'text_delta' && delta.text !== undefined) {
        page.send('delta', delta.text)
      }

      if (message.type !== 'result') {
        return
      }

      // Any result, a failed one included, means the CLI recorded the session, so the next turn resumes it.
      hasResult = true
      sessionId = id
      child.stdin.end()
      resolve(answerOf(message))
    }

    // A line the app cannot read fails the turn, quoting the line, rather than throwing in main.
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        readLine(line)
      } catch (error) {
        reject(new Error(`claude wrote a line this app cannot read: ${line}`, { cause: error }))
        child.kill()
      }
    })
  })

// `auth status --json` prints the status whether or not anyone is signed in; it exits 1 when nobody is.
ipcMain.handle('status', async () => {
  const { stdout, said } = await run(['auth', 'status', '--json'])

  try {
    return StatusSchema.parse(JSON.parse(stdout))
  } catch {
    throw new Error(said)
  }
})

// The folder the CLI runs in, which the page shows as the current directory.
ipcMain.handle('folder', () => CHAT_FOLDER)

ipcMain.handle('login', async () => {
  const ended = await run(['auth', 'login', '--claudeai'], (child) => (login = child))
  const isCancelled = login === null
  login = null
  if (!isCancelled && ended.code !== 0) {
    throw failure(ended, 'claude auth login')
  }
})

// The code the browser shows when it cannot return to the CLI, typed into the CLI's "Paste code here" prompt.
ipcMain.on('code', (_event, code) => login?.stdin.write(`${String(code)}\n`))

ipcMain.on('cancel', () => {
  login?.kill()
  login = null
})

ipcMain.handle('logout', async () => {
  const ended = await run(['auth', 'logout'])
  if (ended.code !== 0) {
    throw failure(ended, 'claude auth logout')
  }
})

// One turn: streams the answer's text to the page and resolves with the final answer, or null when Stop ended it.
ipcMain.handle('send', (event, text) => {
  const id = sessionId ?? randomUUID()
  const child = claude([...CHAT_ARGS, sessionId === null ? '--session-id' : '--resume', id])
  turn = child
  child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: String(text) } })}\n`)

  return readTurn(child, event.sender, id)
})

ipcMain.on('stop', () => {
  turn?.stdin.write(
    `${JSON.stringify({ type: 'control_request', request_id: 'stop', request: { subtype: 'interrupt' } })}\n`
  )
})

ipcMain.on('clear', () => (sessionId = null))

app.on('window-all-closed', () => app.quit())

app.on('will-quit', () => {
  login?.kill()
  turn?.kill()
})

app
  .whenReady()
  .then(async () => {
    if (app.isPackaged && process.platform === 'darwin') {
      loginPath = await readShellPath()
    }

    await mkdir(CHAT_FOLDER, { recursive: true })
    const appWindow = new BrowserWindow({
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      webPreferences: { preload: join(import.meta.dirname, '../preload/preload.cjs') },
    })

    appWindow.webContents.on('will-navigate', (navigation) => navigation.preventDefault())
    await appWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  })
  .catch(
    /** @param {unknown} error */ (error) => {
      dialog.showErrorBox('The app could not start', String(error))
      app.exit(1)
    }
  )

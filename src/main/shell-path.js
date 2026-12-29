// The PATH of the user's login shell, as a terminal sets it up (desktop's src/main/shell-path.ts). An app opened from
// Finder gets launchd's PATH (/usr/bin:/bin:/usr/sbin:/sbin), without the folders Claude Code installs `claude` into.
// The shell writes PATH, ended by a NUL byte no PATH can hold, to a pipe of its own on descriptor 3; whatever its profile
// prints goes nowhere. It gets no stdin, so a prompt in a profile reads end of input instead of waiting. Its profile may
// hold the user's secrets, so a failure says only which shell failed and how it ended.
import { spawn } from 'node:child_process'
import { userInfo } from 'node:os'
import { Readable } from 'node:stream'

/** @import { ChildProcess } from 'node:child_process' */

const RESULT_FD = 3
const END = '\0'
const EXITED_0 = 'exit code 0'

/**
 * The pipe's text up to the first NUL, or null once it closes or breaks without one.
 * @param {Readable} result
 * @returns {Promise<string | null>}
 */
const valueOf = (result) =>
  new Promise((resolve) => {
    let text = ''
    /** @param {unknown} chunk */
    const take = (chunk) => {
      text += String(chunk)
      const end = text.indexOf(END)
      if (end !== -1) {
        result.off('data', take)
        resolve(text.slice(0, end))
      }
    }

    result.on('data', take)
    result.on('end', () => resolve(null))
    result.on('error', () => resolve(null))
  })

/**
 * How the shell ended, as its exit code or signal, or null when it never started.
 * @param {ChildProcess} child
 * @returns {Promise<string | null>}
 */
const endingOf = (child) =>
  new Promise((resolve) => {
    child.on('error', () => resolve(null))
    child.on('exit', (code, signal) => resolve(signal === null ? `exit code ${code}` : `signal ${signal}`))
  })

// The login shell, started with no stdin and its output going nowhere but PATH's pipe.
const started = () => {
  const { shell } = userInfo()
  if (shell === null) {
    throw new Error('This account has no login shell to read PATH from')
  }

  const child = spawn(shell, ['-ilc', `printf '%s\\0' "$PATH" >&${RESULT_FD}`], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  })

  // Node types every extra descriptor as either direction; this one is the pipe the shell writes.
  const result = child.stdio[RESULT_FD]
  if (!(result instanceof Readable)) {
    child.kill('SIGKILL')
    throw new TypeError('The shell was started without its result pipe')
  }

  return { shell, ending: endingOf(child), value: valueOf(result), result }
}

// Settles once the shell has exited 0 and its PATH has come whole, or as soon as the shell fails; the pipe is released
// either way, as a job the profile left running may hold it open.
export const readShellPath = async () => {
  const { shell, ending, value, result } = started()

  try {
    const ended = await ending
    const path = ended === EXITED_0 ? await value : null
    if (path === null || path === '') {
      throw new Error(`Could not read PATH from ${shell}${ended === null ? '' : ` (${ended})`}`)
    }

    return path
  } finally {
    result.removeAllListeners()
    result.destroy()
  }
}

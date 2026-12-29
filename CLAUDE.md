# How to work on this repository

This is a small Electron app for macOS and Windows: the user signs in to their Claude account and chats with Claude in one thread. The app does not call Anthropic's API itself. It runs the Claude Code CLI (`claude`) in the background and shows what it answers. `README.md` says how to run it.

## Who you are working with

The person asking for changes may have very little programming experience. So:

- Explain in plain words what you are about to change and why, before you change it, and what changed afterwards. Avoid jargon, or explain a term the first time you use it.
- Make one small change at a time, and let them try it in the running app before the next one.
- When a request is unclear or could break something (signing in, what is sent to Claude, deleting data), ask before you act.
- Never claim something works unless you ran it or checked it. Say what you checked and what you did not.
- If something fails, show the actual error message and explain what it means, instead of guessing.

## Layout

| Path                                                                                           | What it is                                                                                                               |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/main/main.js`                                                                             | Electron's main process: the window, and every `claude` command (sign-in, status, sign-out, each chat turn, Stop)        |
| `src/preload/preload.cjs`                                                                      | The only bridge between the page and main: one function per action                                                       |
| `src/renderer/`                                                                                | The page: `index.html`, `renderer.js` (behaviour), `style.css` (the old-DOS look) and `bridge.d.ts` (the bridge's types) |
| `.oxlintrc.json`, `tsconfig.json`, `src/*/tsconfig.json`, `.stylelintrc.json`, `.oxfmtrc.json` | The code quality tools' settings                                                                                         |
| `.github/workflows/ci.yml`                                                                     | CI: GitHub runs the checks below on every push                                                                           |

How one message travels: the page calls `globalThis.claude.send(text)`, the preload passes it to main, main starts one `claude -p` process for that turn, streams the answer's text back to the page piece by piece, and settles the turn with the final answer, a failure, or Stop.

## Running the app

```sh
pnpm install
pnpm start
```

There is no hot reload. After a change, quit the app (close its window) and run `pnpm start` again. A change under `src/renderer` alone also shows with View > Reload.

The app needs Claude Code installed with `claude` on the `PATH`. Start it from a terminal so it finds `claude`.

## Checks to run before you say a change is done

```sh
pnpm typecheck
pnpm lint
pnpm format
```

- `pnpm typecheck` checks types in the JavaScript (the types are written as JSDoc comments, see below).
- `pnpm lint` runs oxlint on the code and Stylelint on the CSS.
- `pnpm format` rewrites the formatting; run it, do not format by hand.

All three must pass. CI runs the same checks on GitHub, so a change that fails them fails there too. Then start the app and try the change the way the person will use it.

## Building the apps

`pnpm package:mac` builds the macOS zips (Apple silicon and Intel) and `pnpm package:win` the portable Windows `.exe`, into `dist/` (`electron-builder.yml` holds the settings). GitHub's Build workflow builds both on every push to `main` and offers them on the run's page. Neither is signed by a developer, so macOS and Windows warn the first time they open (`README.md` says how to get past it). After a change to how the app starts or finds `claude`, build the macOS app and open it from Finder, not only with `pnpm start`: an app opened from Finder does not get the terminal's `PATH`.

## Rules for the code

- **Fix the code, not the check.** When a check fails, change the code so it passes. Never add a comment that switches a lint rule off (`oxlint-disable`, `eslint-disable`, `@ts-ignore`): the linter treats those as errors. If a rule is truly wrong for one file, add an exception in `.oxlintrc.json` with a comment saying why, and tell the person.
- **Keep it small.** The app is deliberately a few hundred lines of plain JavaScript with no compile step. Do not add a framework (React, Vue), a bundler or a new dependency unless the person asks for it and understands the cost. If one is truly needed, add it with `pnpm add -E <package>@<version>`, never by editing `package.json` by hand.
- **Types as JSDoc.** The code is JavaScript checked as TypeScript would check it. Give a parameter or variable a type with a comment, for example `/** @param {string} text */`, and never use `any`.
- **Check what comes from outside.** Anything `claude` prints is checked with a zod schema in `main.js` (`StatusSchema`, `LineSchema`) before it is used. Extend the schema when you read a new field, instead of reading the raw JSON.
- **Show failures, do not hide them.** When something fails, the person must see why: reject with the CLI's own words or the real error. Never swallow an error, retry silently or show made-up text in its place.
- **One change in three places.** A new action the page needs is a handler in `main.js` (`ipcMain.handle` or `ipcMain.on`), a function in `preload.cjs`, and its type in `bridge.d.ts`. The typecheck fails when the three disagree.
- **Keep the window locked down.** The page stays sandboxed with no Node access, the content security policy in `index.html` stays `default-src 'self'`, and the window never navigates away. Text from Claude is shown with `textContent`, never `innerHTML`.
- **Small, named pieces.** Name constants instead of bare numbers, keep functions short (the linter enforces it), use `const` and arrow functions, and put a short comment above code whose reason is not obvious: why, not what.
- **Both platforms.** The app must work on macOS and Windows: build paths with `join` from `node:path`, never with `/` in a string, and do not rely on a shell.

## Privacy and secrets

- Never print, copy or commit the Claude sign-in or any credentials. The app keeps its own sign-in in Claude Code's config folder inside Electron's user data folder (`~/Library/Application Support/demo-app/claude` on macOS, `%APPDATA%\demo-app\claude` on Windows); leave it alone.
- Chats are the person's private data. Do not read the session files under that folder unless they ask you to.

## Git

- Commit each finished change once the checks pass and the person has tried it, with a short message in the form `type: what changed`, for example `feat: add a copy button to answers` or `fix: keep the message when a turn fails`. Types: `feat`, `fix`, `style`, `refactor`, `docs`, `build`.
- After committing, offer to push. Push only when the person agrees, then check that CI passed on GitHub.
- Never rewrite or force-push history that is already on GitHub.

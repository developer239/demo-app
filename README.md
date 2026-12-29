# Demo app

A minimal Electron app for macOS and Windows: sign in to your Claude account, then chat with Claude in a single thread through the Claude Code CLI.

![The app's chat screen, styled as an old DOS application](docs/preview.png)

## Requirements

- Claude Code, installed and with `claude` on your `PATH`. On Windows, install it with the native installer, which provides `claude.exe`: the app cannot start the `claude.cmd` an npm install provides, because Node starts only `.exe` and `.com` files without a shell.
- To run it from source or build it: Node.js and pnpm.

## Get the app

Neither build needs installing. GitHub builds both on every push to `main`: open the repository's Actions tab, then the latest Build run, and download `demo-app-macOS` or `demo-app-Windows` from its Artifacts.

| System                              | File                               | How to open it                   |
| ----------------------------------- | ---------------------------------- | -------------------------------- |
| macOS, Apple silicon (M1 and later) | `demo-app-<version>-mac-arm64.zip` | Unzip, then open `demo-app.app`. |
| macOS, Intel                        | `demo-app-<version>-mac-x64.zip`   | Unzip, then open `demo-app.app`. |
| Windows                             | `demo-app-<version>-win-x64.exe`   | Run it; it is the whole app.     |

The apps carry no developer signature, as there is no Apple or Windows signing certificate, so each system stops them the first time. On macOS, after the warning, open System Settings > Privacy & Security and click Open Anyway beside demo-app. On Windows, when SmartScreen says it protected your PC, click More info, then Run anyway.

## Run it from source

```sh
pnpm install
pnpm start
```

Start it from a terminal, since the app finds `claude` through that terminal's `PATH`. The first start downloads Electron's binary.

## Develop

The app is plain JavaScript with no compile step, checked the way the desktop app checks its TypeScript. CI runs the first three on every push and pull request.

| Command             | What it does                                                                        |
| ------------------- | ----------------------------------------------------------------------------------- |
| `pnpm typecheck`    | Type-checks the JavaScript (`checkJs`), one project each for main, preload and page |
| `pnpm lint`         | oxlint with type-aware rules, then Stylelint on the CSS                             |
| `pnpm format:check` | Checks the formatting oxfmt keeps                                                   |
| `pnpm format`       | Formats every file                                                                  |
| `pnpm package:mac`  | Builds the macOS zips into `dist/` (on a Mac)                                       |
| `pnpm package:win`  | Builds the Windows `.exe` into `dist/`                                              |

There is no hot reload: restart `pnpm start` after a change, or use View > Reload for a change under `src/renderer` alone.

## How it works

The app lives in `src/`. `main/main.js` runs the Claude Code CLI the way the Claude Code driver in `workers-mcp` does:

- Sign-in runs `claude auth login`, `auth status` and `auth logout` against a Claude config folder of the app's own, so signing in or out here leaves the Claude Code you use in the terminal alone.
- Each chat turn is one `claude -p` process speaking stream-json. A thread's first turn starts a Claude Code session and later turns resume it; Clear chat starts a new one, and Stop interrupts the turn.
- Chats run with no tools, no MCP servers and no settings files, so nothing asks for a permission.

`preload/preload.cjs` is the page's only bridge to main, and `renderer/` holds the page. The built macOS app, which Finder starts without your terminal's `PATH`, reads `PATH` from your login shell when it starts (`main/shell-path.js`). The app keeps its files in Electron's user data folder: `~/Library/Application Support/demo-app` on macOS and `%APPDATA%\demo-app` on Windows.

# Demo app

A minimal Electron app for macOS and Windows: sign in to your Claude account, then chat with Claude in a single thread through the Claude Code CLI.

The screens and the decisions behind them are in the mockup, `mockup/index.html`; open it in a browser.

## Requirements

- Node.js and pnpm.
- Claude Code, with `claude` on your `PATH`. On Windows, install it with the native installer, which provides `claude.exe`: the app cannot start the `claude.cmd` an npm install provides, because Node starts only `.exe` and `.com` files without a shell.

## Run it

```sh
pnpm install
pnpm start
```

Start it from a terminal, since the app finds `claude` through that terminal's `PATH`. The first start downloads Electron's binary.

## How it works

`main.js` runs the Claude Code CLI the way the Claude Code driver in `workers-mcp` does:

- Sign-in runs `claude auth login`, `auth status` and `auth logout` against a Claude config folder of the app's own, so signing in or out here leaves the Claude Code you use in the terminal alone.
- Each chat turn is one `claude -p` process speaking stream-json. A thread's first turn starts a Claude Code session and later turns resume it; Clear chat starts a new one, and Stop interrupts the turn.
- Chats run with no tools, no MCP servers and no settings files, so nothing asks for a permission.

`preload.js` is the page's only bridge to `main.js`, and `index.html`, `renderer.js` and `style.css` are the page. The app keeps its files in Electron's user data folder: `~/Library/Application Support/demo-app` on macOS and `%APPDATA%\demo-app` on Windows.

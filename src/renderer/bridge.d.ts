// The bridge preload.cjs exposes to the page as globalThis.claude: one function per action main answers.
declare var claude: {
  status: () => Promise<{ loggedIn: true; email: string } | { loggedIn: false }>
  folder: () => Promise<string>
  login: () => Promise<void>
  code: (code: string) => void
  cancel: () => void
  logout: () => Promise<void>
  send: (text: string) => Promise<string | null>
  stop: () => void
  clear: () => void
  onDelta: (listener: (text: string) => void) => void
}

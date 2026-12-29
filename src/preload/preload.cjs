// The page's only way to main: one function per action, and nothing else of Electron's IPC.
const { contextBridge, ipcRenderer } = require('electron')

/** @type {typeof globalThis.claude} */
const bridge = {
  status: () => ipcRenderer.invoke('status'),
  folder: () => ipcRenderer.invoke('folder'),
  login: () => ipcRenderer.invoke('login'),
  code: (code) => ipcRenderer.send('code', code),
  cancel: () => ipcRenderer.send('cancel'),
  logout: () => ipcRenderer.invoke('logout'),
  send: (text) => ipcRenderer.invoke('send', text),
  stop: () => ipcRenderer.send('stop'),
  clear: () => ipcRenderer.send('clear'),
  // The page gets the text alone: Electron's event would hand it the sender.
  onDelta: (listener) => ipcRenderer.on('delta', (_event, text) => listener(String(text))),
}

contextBridge.exposeInMainWorld('claude', bridge)

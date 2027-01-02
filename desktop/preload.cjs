// Read-only values and one way out, supplied by Electron rather than the web page.
const { contextBridge, ipcRenderer } = require('electron')
const usage = ipcRenderer.sendSync('shelfworn:usage') // null where the numbers have nowhere to go
contextBridge.exposeInMainWorld('shelfworn', { version: ipcRenderer.sendSync('shelfworn:version'), build: ipcRenderer.sendSync('shelfworn:build'), theme: ipcRenderer.sendSync('shelfworn:theme:now'), quit: () => ipcRenderer.send('shelfworn:quit'), full: {
  turn: () => ipcRenderer.send('shelfworn:full:turn'),
  listen: (/** @type {(on: boolean) => void} */ hear) => {
    ipcRenderer.on('shelfworn:full', (_, on) => hear(on))
    hear(ipcRenderer.sendSync('shelfworn:full'))
  }
}, ground: (/** @type {unknown} */ theme) => ipcRenderer.send('shelfworn:theme', String(theme)), ...(usage ? { usage: {
  ...usage,
  send: (/** @type {unknown} */ notices) => ipcRenderer.invoke('shelfworn:usage:send', notices),
  stop: () => ipcRenderer.send('shelfworn:usage:stop')
} } : {}), ...(ipcRenderer.sendSync('shelfworn:updates') ? { updates: {
  ask: (/** @type {unknown} */ what) => ipcRenderer.invoke('shelfworn:update', String(what)),
  listen: (/** @type {(state: unknown) => void} */ hear) => void ipcRenderer.on('shelfworn:update', (_, state) => hear(state))
} } : {}) })

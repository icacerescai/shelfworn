// Read-only values and one way out, supplied by Electron rather than the web page.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('shelfworn', { version: ipcRenderer.sendSync('shelfworn:version'), build: ipcRenderer.sendSync('shelfworn:build'), quit: () => ipcRenderer.send('shelfworn:quit') })

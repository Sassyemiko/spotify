const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  chooseMusicFolder: () => ipcRenderer.invoke('library:choose-folder'),
})

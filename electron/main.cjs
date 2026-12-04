const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const path = require('node:path')

function createWindow() {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#11120f',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    const developmentUrl = 'http://127.0.0.1:5173'
    if (!app.isPackaged && url.startsWith(developmentUrl)) return
    if (app.isPackaged && url.startsWith('file://')) return
    event.preventDefault()
  })

  if (app.isPackaged) {
    window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  } else {
    window.loadURL('http://127.0.0.1:5173')
  }
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('library:choose-folder', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Choose a music folder',
    properties: ['openDirectory'],
  })
  return result.canceled ? null : result.filePaths[0]
})

const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const http = require('node:http')
const path = require('node:path')

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

let backendProcess = null
let backendShutdownToken = null
let backendReady = false
let isQuitting = false

function isBackendHealthy() {
  return new Promise((resolve) => {
    const request = http.get('http://127.0.0.1:8000/health', (response) => {
      response.resume()
      resolve(response.statusCode === 200)
    })

    request.setTimeout(1000, () => {
      request.destroy()
      resolve(false)
    })
    request.on('error', () => resolve(false))
  })
}

async function startBundledBackend() {
  const executable = path.join(
    process.resourcesPath,
    'backend',
    'local-music-backend.exe',
  )
  let startupError = null
  backendShutdownToken = crypto.randomBytes(32).toString('hex')

  backendProcess = spawn(executable, [], {
    env: {
      ...process.env,
      LOCAL_MUSIC_DATA: app.getPath('userData'),
      LOCAL_MUSIC_PORT: '8000',
      LOCAL_MUSIC_SHUTDOWN_TOKEN: backendShutdownToken,
    },
    stdio: 'ignore',
    windowsHide: true,
  })
  backendProcess.once('error', (error) => {
    startupError = error.message
  })
  backendProcess.once('exit', (code, signal) => {
    if (!backendReady || isQuitting) return
    const reason = code === null ? `signal ${signal}` : `code ${code}`
    dialog.showErrorBox(
      'Local Music backend stopped',
      `The music library service stopped unexpectedly (${reason}).`,
    )
    app.quit()
  })

  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (startupError) throw new Error(startupError)
    if (backendProcess.exitCode !== null) {
      throw new Error(`The backend exited with code ${backendProcess.exitCode}.`)
    }
    if (await isBackendHealthy()) {
      backendReady = true
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }

  throw new Error('The backend did not become ready within 20 seconds.')
}

function stopBundledBackend() {
  if (!backendProcess || backendProcess.exitCode !== null || !backendShutdownToken) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      if (backendProcess.exitCode === null) backendProcess.kill()
      resolve()
    }
    const timeout = setTimeout(finish, 3000)
    const request = http.request({
      hostname: '127.0.0.1',
      port: 8000,
      path: '/shutdown',
      method: 'POST',
      headers: { 'x-local-music-shutdown-token': backendShutdownToken },
    }, (response) => {
      response.resume()
      response.on('end', () => setTimeout(finish, 250))
    })

    request.on('error', finish)
    request.end()
  })
}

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

app.whenReady().then(async () => {
  try {
    if (app.isPackaged) await startBundledBackend()
    createWindow()
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('Could not start Local Music', detail)
    app.quit()
    return
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (!backendProcess || backendProcess.exitCode !== null || isQuitting) {
    isQuitting = true
    return
  }

  event.preventDefault()
  isQuitting = true
  void stopBundledBackend().finally(() => app.quit())
})

ipcMain.handle('library:choose-folder', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Choose a music folder',
    properties: ['openDirectory'],
  })
  return result.canceled ? null : result.filePaths[0]
})

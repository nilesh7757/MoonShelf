const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('path')
const fs = require('fs')

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

// Guarantee external links NEVER open inside MoonShelf — always hand off to OS default browser (Brave)
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      setImmediate(() => shell.openExternal(url))
    }
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, navigationUrl) => {
    if (isSafeExternalUrl(navigationUrl)) {
      event.preventDefault()
      setImmediate(() => shell.openExternal(navigationUrl))
    }
  })
})

// Enable smooth Wayland/Linux rendering on Pop!_OS
app.commandLine.appendSwitch('enable-features', 'UseOzonePlatform')
app.commandLine.appendSwitch('ozone-platform-hint', 'auto')

const SUPPORTED_EXTENSIONS = new Set([
  '.epub', '.pdf', '.mobi', '.azw', '.azw3', '.kf8', '.fb2', '.cbz', '.cbr', '.txt', '.md',
])

let mainWindow = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'MoonShelf',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#121318',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function walkDir(dir, results = []) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walkDir(fullPath, results)
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase()
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          const stat = fs.statSync(fullPath)
          results.push({ path: fullPath, name: entry.name, size: stat.size })
        }
      }
    }
  } catch {
    // Ignore unreadable subdirectories
  }
  return results
}

ipcMain.handle('dialog:openBooks', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Add Books to MoonShelf',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'E-Books & Documents',
        extensions: ['epub', 'pdf', 'mobi', 'azw', 'azw3', 'kf8', 'fb2', 'cbz', 'cbr', 'txt', 'md'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  })
  if (res.canceled) return []
  return res.filePaths
    .filter((p) => fs.existsSync(p))
    .map((p) => ({
      path: p,
      name: path.basename(p),
      size: fs.statSync(p).size,
    }))
})

ipcMain.handle('dialog:openFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Scan Folder for Books',
    properties: ['openDirectory'],
  })
  if (res.canceled || res.filePaths.length === 0) return null
  const folder = res.filePaths[0]
  return { folder, files: walkDir(folder) }
})

ipcMain.handle('fs:readFile', async (_event, filePath) => {
  const buf = await fs.promises.readFile(filePath)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
})

ipcMain.handle('fs:exists', async (_event, filePath) => {
  return fs.existsSync(filePath)
})

ipcMain.handle('fs:saveExport', async (_event, { defaultName, content }) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Highlights',
    defaultPath: defaultName,
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'JSON', extensions: ['json'] },
    ],
  })
  if (res.canceled || !res.filePath) return false
  await fs.promises.writeFile(res.filePath, content, 'utf-8')
  return true
})

ipcMain.handle('window:toggleFullscreen', () => {
  if (!mainWindow) return false
  const next = !mainWindow.isFullScreen()
  mainWindow.setFullScreen(next)
  return next
})

ipcMain.handle('shell:openExternal', async (_event, url) => {
  if (typeof url === 'string' && isSafeExternalUrl(url)) {
    await shell.openExternal(url)
    return true
  }
  return false
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

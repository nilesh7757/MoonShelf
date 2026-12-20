const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  openBooks: () => ipcRenderer.invoke('dialog:openBooks'),
  openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  fileExists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  saveExport: (defaultName, content) => ipcRenderer.invoke('fs:saveExport', { defaultName, content }),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
})

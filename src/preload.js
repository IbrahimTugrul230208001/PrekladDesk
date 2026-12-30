const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('registryApi', {
  platform: process.platform,
  versions: {
    chrome: process.versions.chrome,
    electron: process.versions.electron,
    node: process.versions.node
  },

  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    registerFirstUser: (payload) => ipcRenderer.invoke('auth:registerFirstUser', payload),
    login: (payload) => ipcRenderer.invoke('auth:login', payload),
    logout: () => ipcRenderer.invoke('auth:logout'),
    changePassword: (payload) => ipcRenderer.invoke('auth:changePassword', payload)
  },

  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (partial) => ipcRenderer.invoke('settings:update', partial)
  },

  entries: {
    list: (filters) => ipcRenderer.invoke('entries:list', filters),
    listPage: (filters) => ipcRenderer.invoke('entries:listPage', filters),
    get: (id) => ipcRenderer.invoke('entries:get', id),
    nextNumbers: (dateReceived) => ipcRenderer.invoke('entries:nextNumbers', dateReceived),
    create: (payload) => ipcRenderer.invoke('entries:create', payload),
    update: (id, payload) => ipcRenderer.invoke('entries:update', { id, payload }),
    delete: (id) => ipcRenderer.invoke('entries:delete', id),
    stats: () => ipcRenderer.invoke('entries:stats'),
    suggestions: () => ipcRenderer.invoke('entries:suggestions'),
    senderProfile: (senderName) => ipcRenderer.invoke('entries:senderProfile', senderName),
    searchSenders: (query) => ipcRenderer.invoke('entries:searchSenders', query)
  },

  db: {
    info: () => ipcRenderer.invoke('db:info'),
    openFolder: () => ipcRenderer.invoke('db:openFolder'),
    backup: () => ipcRenderer.invoke('db:backup'),
    exportCsv: (options) => ipcRenderer.invoke('db:exportCsv', options),
    exportPagePdf: (payload) => ipcRenderer.invoke('db:exportPagePdf', payload)
  }
});

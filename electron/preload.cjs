const { contextBridge, ipcRenderer } = require('electron');

// Expose secure API bridge for Electron renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  appVersion: '1.4.2',
  platform: process.platform,
});

// ============================================================================
// Única porta entre a página (sem Node) e o processo principal.
// Tudo aqui vira window.eloDesktop — e só existe no app instalado.
// ============================================================================

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('eloDesktop', {
  platform: process.platform,
  capabilities: () => ipcRenderer.invoke('elo:capabilities'),
  getSources: () => ipcRenderer.invoke('elo:get-sources'),
  selectSource: (id, systemLoopback) => ipcRenderer.invoke('elo:select-source', { id, systemLoopback }),
  startAppAudio: (sourceId, mode) => ipcRenderer.invoke('elo:app-audio-start', { sourceId, mode }),
  stopAppAudio: () => ipcRenderer.invoke('elo:app-audio-stop'),
  onAppAudioChunk: (callback) => subscribe('elo:app-audio-chunk', callback),
  onAppAudioEnded: (callback) => subscribe('elo:app-audio-ended', callback),
  flashFrame: () => ipcRenderer.send('elo:flash'),
});

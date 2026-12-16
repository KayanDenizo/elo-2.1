// ============================================================================
// Única porta entre a página (sem Node) e o processo principal.
// Tudo aqui vira window.eloDesktop — e só existe no app instalado.
// ============================================================================

const { contextBridge, ipcRenderer, webFrame } = require('electron');

function subscribe(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('eloDesktop', {
  platform: process.platform,
  /** edição da Microsoft Store */
  store: process.argv.includes('--sintonia-store'),
  capabilities: () => ipcRenderer.invoke('elo:capabilities'),
  idleSeconds: () => ipcRenderer.invoke('elo:idle-seconds'),
  getSources: () => ipcRenderer.invoke('elo:get-sources'),
  selectSource: (id, systemLoopback, name) => ipcRenderer.invoke('elo:select-source', { id, systemLoopback, name }),
  startAppAudio: (sourceId, mode) => ipcRenderer.invoke('elo:app-audio-start', { sourceId, mode }),
  stopAppAudio: () => ipcRenderer.invoke('elo:app-audio-stop'),
  onAppAudioChunk: (callback) => subscribe('elo:app-audio-chunk', callback),
  onAppAudioEnded: (callback) => subscribe('elo:app-audio-ended', callback),
  // DJ da rádio: captura só do Spotify, separada da transmissão
  startRadioAudio: () => ipcRenderer.invoke('elo:radio-audio-start'),
  stopRadioAudio: () => ipcRenderer.invoke('elo:radio-audio-stop'),
  onRadioAudioChunk: (callback) => subscribe('elo:radio-audio-chunk', callback),
  onRadioAudioEnded: (callback) => subscribe('elo:radio-audio-ended', callback),
  flashFrame: () => ipcRenderer.send('elo:flash'),
  showWindow: () => ipcRenderer.send('elo:show'),
  /** atalhos que valem com outra janela na frente; devolve os que outro programa já usa */
  globalKeys: (list) => ipcRenderer.invoke('elo:global-keys', list),
  onGlobalKey: (callback) => subscribe('elo:global-key', callback),
  themeColors: (colors) => ipcRenderer.send('elo:theme-colors', colors),
  /** tamanho da interface (Acessibilidade): 0.8 a 1.5, como o zoom do navegador */
  setZoom: (factor) => {
    const f = Number(factor);
    if (Number.isFinite(f) && f >= 0.5 && f <= 2) webFrame.setZoomFactor(f);
  },

  // atualização automática (versões publicadas em <servidor>/updates)
  checkUpdate: (serverUrl) => ipcRenderer.invoke('elo:update-check', serverUrl),
  downloadUpdate: () => ipcRenderer.invoke('elo:update-download'),
  installUpdate: () => ipcRenderer.invoke('elo:update-install'),
  updateStatus: () => ipcRenderer.invoke('elo:update-status'),
  dismissFailedUpdate: () => ipcRenderer.invoke('elo:update-dismiss'),
  downloadInstaller: (serverUrl, version) => ipcRenderer.invoke('elo:update-manual', serverUrl, version),
  removeOldCopy: () => ipcRenderer.invoke('elo:old-copy-remove'),
  openStoreUpdates: () => ipcRenderer.invoke('elo:store-updates'),
  onUpdateEvent: (callback) => subscribe('elo:update-event', callback),

  // sobreposição no jogo: a página principal manda, a janela da sobreposição recebe
  overlayConfig: (config) => ipcRenderer.send('elo:overlay-config', config),
  overlayState: (state) => ipcRenderer.send('elo:overlay-state', state),
  overlayLevels: (levels) => ipcRenderer.send('elo:overlay-levels', levels),
  overlayMessage: (message) => ipcRenderer.send('elo:overlay-message', message),
  overlayPreview: () => ipcRenderer.send('elo:overlay-preview'),
  overlayEdit: () => ipcRenderer.send('elo:overlay-edit'),
  overlayDone: () => ipcRenderer.send('elo:overlay-done'),
  overlayResetPos: () => ipcRenderer.send('elo:overlay-reset-pos'),
  overlayDrag: (phase, dx, dy) => ipcRenderer.send('elo:overlay-drag', { phase, dx, dy }),
  onOverlayMoved: (callback) => subscribe('elo:overlay-moved', callback),
  /** Link de convite aberto fora (sintonia://convite/CÓDIGO): o código. */
  onOpenInvite: (callback) => subscribe('elo:open-invite', callback),
  onOverlayConfig: (callback) => subscribe('elo:overlay-config', callback),
  onOverlayState: (callback) => subscribe('elo:overlay-state', callback),
  onOverlayLevels: (callback) => subscribe('elo:overlay-levels', callback),
  onOverlayMessage: (callback) => subscribe('elo:overlay-message', callback),

  // login do Spotify pelo navegador do sistema (devolve o ?code=)
  spotifyAuth: (authorizeUrl, state) => ipcRenderer.invoke('elo:spotify-auth', { authorizeUrl, state }),
});

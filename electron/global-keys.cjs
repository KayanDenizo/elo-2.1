// Atalhos que valem com outra janela na frente (mutar no meio do jogo, por
// exemplo). A página manda a lista só enquanto a pessoa está em chamada; fora
// dela, as teclas voltam a ser dos outros programas.
const { globalShortcut, ipcMain } = require('electron');

const IDS = new Set(['mute', 'deafen', 'hangup']);
const VALID = /^(?:(?:Ctrl|Alt|Shift)\+){0,3}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|num(?:\d|add|sub|mult|div|dec)|Up|Down|Left|Right|Space|Return|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Scrolllock|Media(?:PlayPause|NextTrack|PreviousTrack|Stop)|[,./;'`\-=[\]\\])$/;

let current = [];

function clear() {
  for (const accelerator of current) globalShortcut.unregister(accelerator);
  current = [];
}

function setupGlobalKeys(mainWindow) {
  // devolve os que não deu para pegar (outro programa já usa)
  ipcMain.handle('elo:global-keys', (event, list) => {
    if (event.sender !== mainWindow()?.webContents) return [];
    clear();
    const failed = [];
    for (const item of Array.isArray(list) ? list.slice(0, IDS.size) : []) {
      const { id, accelerator } = item ?? {};
      if (!IDS.has(id) || typeof accelerator !== 'string' || !VALID.test(accelerator)) continue;
      // letra sozinha nunca: roubaria a tecla de tudo que a pessoa escreve
      if (/^(?:Shift\+)?.$/.test(accelerator)) continue;
      let ok = false;
      try {
        ok = globalShortcut.register(accelerator, () => {
          const win = mainWindow();
          if (win && !win.isDestroyed()) win.webContents.send('elo:global-key', id);
        });
      } catch {
        ok = false;
      }
      if (ok) current.push(accelerator);
      else failed.push(id);
    }
    return failed;
  });
}

module.exports = { setupGlobalKeys, clearGlobalKeys: clear };

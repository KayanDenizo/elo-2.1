// ============================================================================
// Sobreposição no jogo: uma janela transparente, sempre por cima, que não
// rouba foco nem clique, mostrando quem está na call — com o balãozinho de
// fala de quem está falando.
//
//   página principal ──estado/níveis──▶ aqui ──▶ janela da sobreposição
//
// Aparece quando: está ligada, você está numa sala de voz, e
//   · "tela cheia": a janela da frente é um jogo cobrindo o monitor; ou
//   · "fora da Sintonia": qualquer janela que não seja a da Sintonia.
//
// Limite honesto: jogo em tela cheia EXCLUSIVA (o modo antigo do DirectX)
// desenha por cima de tudo, e nenhuma janela aparece por cima dele. O Discord
// contorna isso injetando código no jogo; aqui não. Em "tela cheia sem bordas"
// / "janela sem bordas" — o padrão da maioria dos jogos hoje — funciona.
// ============================================================================

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { ForegroundWatcher } = require('./foreground.cjs');

const WIDTH = 320;
const ROW = 50;
const MARGIN = 18;
const PREVIEW_MS = 8000;

class GameOverlay {
  /**
   * @param {{ url: string, preload: string, mainWindow: () => (BrowserWindow | null) }} opts
   */
  constructor(opts) {
    this.opts = opts;
    this.win = null;
    this.ready = false;
    this.config = { enabled: false, when: 'fullscreen', corner: 'tl', onlySpeaking: false, chat: true };
    this.state = { participants: [] };
    this.lastLevels = {};
    this.fg = { fs: false };
    this.previewUntil = 0;
    this.previewTimer = null;
    this.stopped = false;
    this.watcher = new ForegroundWatcher(app, (info) => {
      this.fg = info;
      this.evaluate();
    });
  }

  attach() {
    const fromMain = (event) => {
      const main = this.opts.mainWindow();
      return main && !main.isDestroyed() && event.sender === main.webContents;
    };
    ipcMain.on('elo:overlay-config', (event, config) => {
      if (!fromMain(event)) return;
      this.config = { ...this.config, ...config };
      this.forward('elo:overlay-config', this.config);
      this.evaluate();
    });
    ipcMain.on('elo:overlay-state', (event, state) => {
      if (!fromMain(event)) return;
      this.state = state;
      this.forward('elo:overlay-state', state);
      this.evaluate();
    });
    ipcMain.on('elo:overlay-levels', (event, levels) => {
      if (!fromMain(event)) return;
      this.lastLevels = levels;
      this.forward('elo:overlay-levels', levels);
    });
    ipcMain.on('elo:overlay-message', (event, message) => {
      if (!fromMain(event) || !this.config.chat) return;
      this.forward('elo:overlay-message', message);
    });
    ipcMain.on('elo:overlay-preview', (event) => {
      if (!fromMain(event)) return;
      this.previewUntil = Date.now() + PREVIEW_MS;
      clearTimeout(this.previewTimer);
      this.previewTimer = setTimeout(() => this.evaluate(), PREVIEW_MS + 50);
      this.evaluate();
    });
  }

  /** A janela principal ganhou/perdeu foco: a sobreposição some/aparece. */
  onMainFocus() {
    this.evaluate();
  }

  get inVoice() {
    return Array.isArray(this.state.participants) && this.state.participants.length > 0;
  }

  get previewing() {
    return Date.now() < this.previewUntil;
  }

  evaluate() {
    // App fechando: o vai e vem de foco ainda chega aqui, e recriar a janela no
    // meio do fechamento derruba o processo.
    if (this.stopped) return;
    const main = this.opts.mainWindow();
    const mainFocused = Boolean(main && !main.isDestroyed() && main.isFocused());
    const { enabled, when } = this.config;

    // O detector de tela cheia só roda quando pode servir para alguma coisa.
    const needWatcher = enabled && this.inVoice && when === 'fullscreen';
    if (needWatcher && !this.watcher.running) this.watcher.start();
    if (!needWatcher && this.watcher.running) this.watcher.stop();

    let show = false;
    if (this.previewing) show = true;
    else if (enabled && this.inVoice && !mainFocused) show = when === 'unfocused' ? true : Boolean(this.fg.fs);

    if (show) this.show();
    else this.hide();
  }

  forward(channel, payload) {
    if (this.win && !this.win.isDestroyed() && this.ready) this.win.webContents.send(channel, payload);
  }

  ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.ready = false;
    const win = new BrowserWindow({
      width: WIDTH,
      height: 200,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      type: process.platform === 'win32' ? 'toolbar' : undefined,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: this.opts.preload,
        backgroundThrottling: false,
      },
    });
    win.setIgnoreMouseEvents(true); // cliques atravessam para o jogo
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // Não aparece em print nem na transmissão de tela inteira.
    win.setContentProtection(true);
    win.webContents.once('did-finish-load', () => {
      this.ready = true;
      win.webContents.send('elo:overlay-config', { ...this.config, preview: this.previewing });
      win.webContents.send('elo:overlay-state', this.state);
      win.webContents.send('elo:overlay-levels', this.lastLevels);
    });
    win.on('closed', () => {
      if (this.win === win) this.win = null;
    });
    win.loadURL(this.opts.url);
    this.win = win;
    return win;
  }

  place(win) {
    // Monitor do jogo (se o detector achou um), senão o principal.
    let display = screen.getPrimaryDisplay();
    if (this.fg.fs && typeof this.fg.x === 'number') {
      try {
        const p = process.platform === 'win32' ? screen.screenToDipPoint({ x: this.fg.x + 2, y: this.fg.y + 2 }) : { x: this.fg.x, y: this.fg.y };
        display = screen.getDisplayNearestPoint(p);
      } catch {}
    }
    // Em tela cheia a barra de tarefas some: usa o monitor todo.
    const area = this.fg.fs ? display.bounds : display.workArea;
    const rows = Math.max(3, Math.min(9, (this.state.participants || []).length || 3));
    const height = 56 + rows * ROW + 96; // cabeçalho + linhas + espaço para a mensagem do chat
    const { corner } = this.config;
    const x = corner.endsWith('r') ? area.x + area.width - WIDTH - MARGIN : area.x + MARGIN;
    const y = corner.startsWith('b') ? area.y + area.height - height - MARGIN : area.y + MARGIN;
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height });
  }

  show() {
    const win = this.ensureWindow();
    this.place(win);
    this.forward('elo:overlay-config', { ...this.config, preview: this.previewing });
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
  }

  hide() {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) this.win.hide();
  }

  /** Janela principal nova (no Mac o app continua vivo depois de fechá-la). */
  resume() {
    this.stopped = false;
  }

  destroy() {
    this.stopped = true;
    this.watcher.stop();
    clearTimeout(this.previewTimer);
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}

module.exports = { GameOverlay };

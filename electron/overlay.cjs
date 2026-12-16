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
// Mover: Shift+" (a tecla à esquerda do 1) com ela na tela por cima de um jogo
// em tela cheia (nos dois modos), ou o botão em Configurações. Ela passa a pegar clique, dá para arrastar, e o
// mesmo atalho (ou "Pronto", ou Enter) fixa de novo. Como muito jogo prende o
// mouse no meio da tela, as setas também movem enquanto ela está no modo de
// mover (Ctrl + seta anda mais). Em Configurações dá para arrastar num desenho
// da tela, sem jogo nenhum aberto. A posição fica salva nas configurações como
// fração da tela, presa à borda mais próxima.
//
// Limite honesto: jogo em tela cheia EXCLUSIVA (o modo antigo do DirectX)
// desenha por cima de tudo, e nenhuma janela aparece por cima dele. O Discord
// contorna isso injetando código no jogo; aqui não. Em "tela cheia sem bordas"
// / "janela sem bordas" — o padrão da maioria dos jogos hoje — funciona.
// ============================================================================

const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require('electron');
const { ForegroundWatcher } = require('./foreground.cjs');

const WIDTH = 320;
const ROW = 50;
const MARGIN = 18;
const PREVIEW_MS = 8000;
/** Shift + a tecla à esquerda do 1 (` no teclado americano, ' " no ABNT2). */
const EDIT_SHORTCUT = 'Shift+`';
/** Só no modo de mover: setas andam (Ctrl anda mais) e Enter fixa. */
const NUDGE = 16;
const NUDGE_BIG = 96;
const EDIT_KEYS = [
  ['Up', 0, -1],
  ['Down', 0, 1],
  ['Left', -1, 0],
  ['Right', 1, 0],
];

/** Posição vinda da página: só números de 0 a 1 e dois sim/não. */
function sanitizePos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  if (!ok(pos.x) || !ok(pos.y)) return null;
  return { x: pos.x, y: pos.y, right: Boolean(pos.right), bottom: Boolean(pos.bottom) };
}

class GameOverlay {
  /**
   * @param {{ url: string, preload: string, mainWindow: () => (BrowserWindow | null) }} opts
   */
  constructor(opts) {
    this.opts = opts;
    this.win = null;
    this.ready = false;
    this.config = { enabled: false, when: 'fullscreen', corner: 'tl', onlySpeaking: false, chat: true, pos: null };
    this.state = { participants: [] };
    this.lastLevels = {};
    this.fg = { fs: false };
    this.previewUntil = 0;
    this.previewTimer = null;
    this.stopped = false;
    /** Modo de mover: a janela pega clique e dá para arrastar. */
    this.editing = false;
    this.dragFrom = null;
    this.visible = false;
    this.shortcut = false;
    /** As setas e o Enter estão com a sobreposição (só no modo de mover). */
    this.editKeys = false;
    /** Canto para onde o conteúdo encosta (vem da posição salva ou do canto escolhido). */
    this.align = 'tl';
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
    const fromOverlay = (event) => this.win && !this.win.isDestroyed() && event.sender === this.win.webContents;
    ipcMain.on('elo:overlay-config', (event, config) => {
      if (!fromMain(event)) return;
      const before = JSON.stringify([this.config.corner, this.config.pos]);
      this.config = { ...this.config, ...config, pos: sanitizePos(config?.pos) };
      // Mudou o canto/posição nas configurações: reposiciona mesmo mexendo.
      if (JSON.stringify([this.config.corner, this.config.pos]) !== before && this.win && !this.win.isDestroyed() && this.visible) {
        this.place(this.win);
      }
      this.sendConfig();
      this.evaluate();
    });
    // Botão "Mover" nas configurações (liga/desliga o modo de mover).
    ipcMain.on('elo:overlay-edit', (event) => {
      if (!fromMain(event)) return;
      this.setEditing(!this.editing);
    });
    // Botões na própria sobreposição, no modo de mover.
    ipcMain.on('elo:overlay-done', (event) => {
      if (fromOverlay(event)) this.setEditing(false);
    });
    // Arrasto feito pela página da sobreposição (deslocamento desde o clique).
    ipcMain.on('elo:overlay-drag', (event, msg) => {
      if (!fromOverlay(event) || !this.editing || !msg) return;
      const win = this.win;
      if (msg.phase === 'start') this.dragFrom = win.getBounds();
      else if (msg.phase === 'move' && this.dragFrom) {
        const dx = Number(msg.dx);
        const dy = Number(msg.dy);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
        const b = this.dragFrom;
        win.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: b.width, height: b.height });
      } else if (msg.phase === 'end' && this.dragFrom) {
        this.dragFrom = null;
        this.savePosition(win);
        this.sendConfig();
      }
    });
    ipcMain.on('elo:overlay-reset-pos', (event) => {
      if (!fromOverlay(event) && !fromMain(event)) return;
      this.config.pos = null;
      this.tellMain(null);
      if (this.win && !this.win.isDestroyed()) this.place(this.win);
      this.sendConfig();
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

  /** O que a janela da sobreposição precisa saber para se desenhar. */
  sendConfig() {
    this.forward('elo:overlay-config', {
      ...this.config,
      corner: this.align,
      preview: this.previewing,
      editing: this.editing,
      custom: Boolean(this.config.pos),
    });
  }

  /** Avisa a página principal da posição nova, para salvar nas configurações. */
  tellMain(pos) {
    const main = this.opts.mainWindow();
    if (main && !main.isDestroyed()) main.webContents.send('elo:overlay-moved', pos);
  }

  setEditing(on) {
    if (this.stopped || this.editing === on) return;
    this.editing = on;
    const win = on ? this.ensureWindow() : this.win;
    if (win && !win.isDestroyed()) {
      if (on) this.place(win);
      win.setIgnoreMouseEvents(!on);
      this.dragFrom = null;
      if (!on && this.config.pos) this.savePosition(win);
    }
    this.sendConfig();
    this.evaluate();
  }

  /** Área da tela onde a sobreposição fica (o monitor do jogo, se houver). */
  areaFor(win) {
    let display = screen.getPrimaryDisplay();
    if (win) display = screen.getDisplayMatching(win.getBounds());
    else if (this.fg.fs && typeof this.fg.x === 'number') {
      try {
        const p = process.platform === 'win32' ? screen.screenToDipPoint({ x: this.fg.x + 2, y: this.fg.y + 2 }) : { x: this.fg.x, y: this.fg.y };
        display = screen.getDisplayNearestPoint(p);
      } catch {}
    }
    // Em tela cheia a barra de tarefas some: usa o monitor todo.
    return this.fg.fs ? display.bounds : display.workArea;
  }

  /** Guarda onde a pessoa largou: fração da tela, presa à borda mais próxima. */
  savePosition(win) {
    const b = win.getBounds();
    const area = this.areaFor(win);
    if (!area.width || !area.height) return;
    const right = b.x + b.width / 2 > area.x + area.width / 2;
    const bottom = b.y + b.height / 2 > area.y + area.height / 2;
    const clamp = (n) => Math.min(1, Math.max(0, n));
    const pos = {
      x: clamp(((right ? b.x + b.width : b.x) - area.x) / area.width),
      y: clamp(((bottom ? b.y + b.height : b.y) - area.y) / area.height),
      right,
      bottom,
    };
    this.config.pos = pos;
    this.align = `${bottom ? 'b' : 't'}${right ? 'r' : 'l'}`;
    this.tellMain(pos);
  }

  /** Anda com a janela pelas setas, sem sair da tela, e guarda onde parou. */
  nudge(dx, dy) {
    const win = this.win;
    if (!this.editing || !win || win.isDestroyed()) return;
    const b = win.getBounds();
    const area = this.areaFor(win);
    const x = Math.min(Math.max(b.x + dx, area.x), area.x + area.width - b.width);
    const y = Math.min(Math.max(b.y + dy, area.y), area.y + area.height - b.height);
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: b.width, height: b.height });
    this.savePosition(win);
    this.sendConfig();
  }

  /** As setas e o Enter só são da sobreposição enquanto ela está no modo de mover. */
  syncEditKeys() {
    const want = !this.stopped && this.editing;
    if (want === this.editKeys) return;
    const keys = [...EDIT_KEYS.flatMap(([k]) => [k, `CommandOrControl+${k}`]), 'Enter'];
    if (want) {
      for (const [key, dx, dy] of EDIT_KEYS) {
        try {
          globalShortcut.register(key, () => this.nudge(dx * NUDGE, dy * NUDGE));
          globalShortcut.register(`CommandOrControl+${key}`, () => this.nudge(dx * NUDGE_BIG, dy * NUDGE_BIG));
        } catch {}
      }
      try {
        globalShortcut.register('Enter', () => this.setEditing(false));
      } catch {}
    } else {
      for (const key of keys) if (globalShortcut.isRegistered(key)) globalShortcut.unregister(key);
    }
    this.editKeys = want;
  }

  /** Shift+" só fica com a sobreposição enquanto ela está por cima de um jogo (ou mexendo). */
  syncShortcut() {
    this.syncEditKeys();
    const want = !this.stopped && (this.editing || (this.visible && (Boolean(this.fg.fs) || this.previewing)));
    if (want === this.shortcut) return;
    if (want) {
      try {
        this.shortcut = globalShortcut.register(EDIT_SHORTCUT, () => this.setEditing(!this.editing));
      } catch {
        this.shortcut = false;
      }
    } else {
      if (globalShortcut.isRegistered(EDIT_SHORTCUT)) globalShortcut.unregister(EDIT_SHORTCUT);
      this.shortcut = false;
    }
  }

  evaluate() {
    // App fechando: o vai e vem de foco ainda chega aqui, e recriar a janela no
    // meio do fechamento derruba o processo.
    if (this.stopped) return;
    const main = this.opts.mainWindow();
    const mainFocused = Boolean(main && !main.isDestroyed() && main.isFocused());
    const { enabled, when } = this.config;

    // O detector de tela cheia roda nos dois modos: no "fora da Sintonia" ele não
    // decide se ela aparece, mas diz quando tem um jogo na frente, que é quando o
    // Shift+" é dela (fora do jogo a tecla tem que continuar escrevendo aspas).
    const needWatcher = enabled && this.inVoice;
    if (needWatcher && !this.watcher.running) this.watcher.start();
    if (!needWatcher && this.watcher.running) this.watcher.stop();

    let show = false;
    if (this.editing || this.previewing) show = true;
    else if (enabled && this.inVoice && !mainFocused) show = when === 'unfocused' ? true : Boolean(this.fg.fs);

    if (show) this.show();
    else this.hide();
    this.syncShortcut();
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
      this.sendConfig();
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
    const area = this.areaFor(null);
    const rows = Math.max(3, Math.min(9, (this.state.participants || []).length || 3));
    const height = 56 + rows * ROW + 96; // cabeçalho + linhas + espaço para a mensagem do chat
    const { corner, pos } = this.config;
    let x;
    let y;
    if (pos) {
      // Onde a pessoa arrastou, presa à borda mais próxima (cresce para dentro da tela).
      x = pos.right ? area.x + pos.x * area.width - WIDTH : area.x + pos.x * area.width;
      y = pos.bottom ? area.y + pos.y * area.height - height : area.y + pos.y * area.height;
      x = Math.min(Math.max(x, area.x), area.x + area.width - WIDTH);
      y = Math.min(Math.max(y, area.y), area.y + area.height - height);
      this.align = `${pos.bottom ? 'b' : 't'}${pos.right ? 'r' : 'l'}`;
    } else {
      x = corner.endsWith('r') ? area.x + area.width - WIDTH - MARGIN : area.x + MARGIN;
      y = corner.startsWith('b') ? area.y + area.height - height - MARGIN : area.y + MARGIN;
      this.align = corner;
    }
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height });
  }

  show() {
    const win = this.ensureWindow();
    // Mexendo: não reposiciona (brigaria com o arrasto).
    if (!this.editing || !win.isVisible()) this.place(win);
    this.sendConfig();
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    this.visible = true;
  }

  hide() {
    this.visible = false;
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) this.win.hide();
  }

  /** Janela principal nova (no Mac o app continua vivo depois de fechá-la). */
  resume() {
    this.stopped = false;
  }

  destroy() {
    this.stopped = true;
    this.editing = false;
    this.visible = false;
    this.syncShortcut();
    this.watcher.stop();
    clearTimeout(this.previewTimer);
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}

module.exports = { GameOverlay };

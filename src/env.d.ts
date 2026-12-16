/// <reference types="vite/client" />

interface EloSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnail: string | null;
  icon: string | null;
}

interface EloAppAudioStart {
  ok: boolean;
  reason?: string;
  format?: 'f32' | 's16';
  rate?: number;
  channels?: number;
  mode?: 'include' | 'exclude';
}

interface EloUpdateCheck {
  ok: boolean;
  /** unsupported: dev ou fora do Windows · insecure: servidor sem HTTPS · none: nada publicado */
  reason?: 'unsupported' | 'insecure' | 'none' | string;
  current: string;
  latest?: string | null;
  available?: boolean;
  notes?: string;
}

type EloUpdateEvent =
  | { kind: 'progress'; percent: number }
  | { kind: 'downloaded'; version: string }
  /** o Windows não deixou abrir o instalador; o app continua aberto */
  | { kind: 'install-failed'; version: string }
  | { kind: 'error'; message: string };

interface EloDesktopBridge {
  platform: string;
  /** edição da Microsoft Store (atualiza por lá, sem o modo DJ) */
  store?: boolean;
  /** há quantos segundos ninguém mexe neste computador, em qualquer janela */
  idleSeconds?: () => Promise<number>;
  openStoreUpdates?(): Promise<void>;
  capabilities(): Promise<{ platform: string; appAudio: boolean; version: string; updates?: boolean; hostname?: string }>;
  checkUpdate(serverUrl: string): Promise<EloUpdateCheck>;
  downloadUpdate(): Promise<boolean>;
  installUpdate(): Promise<boolean>;
  /** a última atualização não instalou? ficou uma cópia antiga "para todos os usuários"? */
  updateStatus?(): Promise<{ failed: { version: string } | null; oldCopy: { version: string | null } | null; smartAppControl?: boolean }>;
  dismissFailedUpdate?(): Promise<boolean>;
  downloadInstaller?(serverUrl: string, version: string): Promise<boolean>;
  removeOldCopy?(): Promise<boolean>;
  onUpdateEvent(callback: (event: EloUpdateEvent) => void): () => void;
  spotifyAuth(
    authorizeUrl: string,
    state: string,
  ): Promise<{ ok: true; code: string; redirectUri: string } | { ok: false; reason: string }>;
  getSources(): Promise<EloSource[]>;
  selectSource(id: string, systemLoopback: boolean, name?: string): Promise<boolean>;
  startAppAudio(sourceId: string, mode: 'app' | 'system'): Promise<EloAppAudioStart>;
  stopAppAudio(): Promise<boolean>;
  onAppAudioChunk(callback: (chunk: Uint8Array) => void): () => void;
  onAppAudioEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  startRadioAudio(): Promise<EloAppAudioStart>;
  stopRadioAudio(): Promise<boolean>;
  onRadioAudioChunk(callback: (chunk: Uint8Array) => void): () => void;
  onRadioAudioEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  flashFrame(): void;
  /** traz a janela para a frente (clicaram numa notificação) */
  showWindow?(): void;
  /** registra atalhos que valem com outra janela na frente; devolve os ids que não deu para pegar */
  globalKeys?(list: { id: string; accelerator: string }[]): Promise<string[]>;
  onGlobalKey?(callback: (id: string) => void): () => void;
  /** cores da barra de título (fundo e símbolos dos botões nativos), em #rrggbb */
  themeColors?(colors: { bar: string; symbol: string }): void;
  /** zoom da janela (Acessibilidade > Tamanho da interface) */
  setZoom?(factor: number): void;
  overlayConfig(config: EloOverlayConfig): void;
  overlayState(state: EloOverlayState): void;
  overlayLevels(levels: Record<string, number>): void;
  overlayMessage(message: EloOverlayMessage): void;
  overlayPreview(): void;
  /** Liga/desliga o modo de mover a sobreposição (o mesmo que Shift+" no jogo). */
  overlayEdit?(): void;
  /** Da própria sobreposição: "Pronto" e "Voltar ao canto". */
  overlayDone?(): void;
  overlayResetPos?(): void;
  overlayDrag?(phase: 'start' | 'move' | 'end', dx: number, dy: number): void;
  /** A pessoa arrastou a sobreposição (ou voltou ao canto: null). */
  onOverlayMoved?(callback: (pos: EloOverlayPos | null) => void): () => void;
  /** link de convite aberto fora do app (sintonia://convite/CÓDIGO) */
  onOpenInvite?(callback: (code: string) => void): () => void;
  onOverlayConfig(callback: (config: EloOverlayConfig & { preview?: boolean; editing?: boolean; custom?: boolean }) => void): () => void;
  onOverlayState(callback: (state: EloOverlayState) => void): () => void;
  onOverlayLevels(callback: (levels: Record<string, number>) => void): () => void;
  onOverlayMessage(callback: (message: EloOverlayMessage) => void): () => void;
}

/** O que a sobreposição no jogo precisa saber — mandado pela página principal. */
interface EloOverlayConfig {
  enabled: boolean;
  when: 'fullscreen' | 'unfocused';
  corner: 'tl' | 'tr' | 'bl' | 'br';
  onlySpeaking: boolean;
  chat: boolean;
  /** Onde a pessoa arrastou; null = no canto escolhido. */
  pos?: EloOverlayPos | null;
}

/** Posição arrastada: fração da tela (0..1), presa à borda mais próxima. */
interface EloOverlayPos {
  x: number;
  y: number;
  right: boolean;
  bottom: boolean;
}

interface EloOverlayPerson {
  id: string; // sessão de voz
  name: string;
  accent: string;
  avatar: string | null;
  me: boolean;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
}

interface EloOverlayState {
  channel: string | null;
  server: string | null;
  participants: EloOverlayPerson[];
}

interface EloOverlayMessage {
  id: string;
  name: string;
  accent: string;
  avatar: string | null;
  text: string;
}

interface Window {
  eloDesktop?: EloDesktopBridge;
}

declare const __APP_VERSION__: string;

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ThemeColors } from './theme.ts';
import { isTouch } from './device.ts';

/**
 * De onde vem o som de uma transmissão:
 *  app      → só o processo da janela escolhida (o jogo). Sem eco nenhum.
 *  system   → o PC inteiro, menos o próprio Elo (as vozes da chamada ficam de fora).
 *  loopback → o PC inteiro, vozes incluídas. Era o único modo antes — é o que dava eco.
 *  none     → transmissão muda.
 */
export type StreamAudioMode = 'app' | 'system' | 'loopback' | 'none';
export type StreamQuality = '720p30' | '1080p30' | '1080p60' | 'source60';

/**
 * Redução de ruído do microfone:
 *  ai       → rede neural no próprio PC (teclado, gente ao fundo, cachorro). Igual à do Discord.
 *  standard → o filtro do navegador: só ruído constante (ventilador, chiado).
 *  off      → nada.
 */
export type NoiseMode = 'ai' | 'standard' | 'off';

/** Volume de uma pessoa vai até 200% (acima de 100% o app amplifica a voz). */
export const USER_VOLUME_MAX = 2;

export const QUALITY: Record<StreamQuality, { label: string; height: number | null; fps: number; bitrate: number }> = {
  '720p30': { label: '720p · 30', height: 720, fps: 30, bitrate: 2_500_000 },
  '1080p30': { label: '1080p · 30', height: 1080, fps: 30, bitrate: 4_500_000 },
  '1080p60': { label: '1080p · 60', height: 1080, fps: 60, bitrate: 7_000_000 },
  source60: { label: 'Original · 60', height: null, fps: 60, bitrate: 10_000_000 },
};

/**
 * As colunas que a pessoa pode alargar (components/ui/PaneGrip.tsx). `base` é a
 * largura original; `edge`, o lado da coluna em que fica a alça.
 */
export const PANES = {
  sidebar: { base: 248, min: 208, max: 420, edge: 'right', cssVar: '--sidebar' },
  members: { base: 248, min: 200, max: 400, edge: 'left', cssVar: '--members' },
  /** chat e rádio da sala de voz: um abre no lugar do outro */
  side: { base: 348, min: 300, max: 760, edge: 'left', cssVar: '--side' },
} as const;
export type Pane = keyof typeof PANES;

export interface Settings {
  inputDeviceId: string;
  outputDeviceId: string;
  cameraDeviceId: string;
  inputGain: number; // 0..2
  sensitivity: number; // 0..1 — abaixo disso, o microfone manda silêncio
  autoSensitivity: boolean;
  echoCancellation: boolean;
  /** não abrir o microfone para o som de outros programas (lib/voice/leak.ts) */
  leakGuard: boolean;
  noiseMode: NoiseMode;
  autoGainControl: boolean;

  streamAudioMode: StreamAudioMode;
  streamQuality: StreamQuality;
  streamGameVolume: number; // 0..1 — quanto o jogo vai alto na transmissão
  watchVolume: number; // 0..1 — volume padrão das transmissões que eu assisto

  soundJoinLeave: boolean;
  soundMessages: boolean;
  /** ouvir os efeitos sonoros que tocam na sala (desde a 4.0) */
  soundboard: boolean;
  /** 0..1 — volume dos efeitos sonoros */
  soundboardVolume: number;
  /** tocar os sons de entrar, sair e mutar que o servidor escolheu (senão, os da Sintonia) */
  serverSounds: boolean;
  /** toque de quando ligam para mim no privado */
  soundCalls: boolean;
  /** a trilha do edit do xeque-mate: a do servidor (ou da Sintonia, se ele não tem), a da Sintonia ou uma música da pessoa (lib/mateMusic.ts) */
  mateMusic: 'auto' | 'sintonia' | 'minha';
  mateMusicName: string | null;
  /** quando o arquivo foi escolhido: muda quando troca a música (serve de chave) */
  mateMusicAt: number;
  /** de onde a música começa, em segundos */
  mateMusicStart: number;
  desktopNotifications: boolean;
  flashTaskbar: boolean;
  /** avisar neste aparelho mesmo com a Sintonia fechada (lib/push.ts) */
  pushClosed: boolean;
  /** celular: não deixar a tela apagar durante uma conversa de voz */
  keepAwake: boolean;
  /** celular: já dispensou a faixa "na tela de início" */
  installHidden: boolean;

  /** tema de cor (lib/theme.ts): um dos prontos ou "custom" */
  themeId: string;
  /** as cinco cores do tema personalizado */
  themeCustom: ThemeColors | null;

  /** acessibilidade */
  uiScale: number; // 0.8..1.5 — zoom da janela (só no app desktop)
  bigSmallText: boolean; // rótulos, horários e dicas com pelo menos 12px
  underlineLinks: boolean;
  announceVoice: boolean; // leitor de tela: avisa quem entra e sai da sala
  /** tema de antes de ligar o "alto contraste" pelo atalho da Acessibilidade */
  themeBeforeContrast: string | null;

  /** largura das colunas, em px. Sem valor = a original. */
  panes: Partial<Record<Pane, number>>;
  density: 'cozy' | 'compact';
  chatFontSize: number;
  reduceMotion: boolean;
  scene3d: boolean;

  userVolumes: Record<string, number>; // userId → 0..2 (acima de 1 = amplificado)
  locallyMuted: Record<string, boolean>;

  /** Status que a pessoa escolheu. Sobrevive a reconexões e a fechar o app. */
  presence: 'online' | 'idle' | 'dnd';

  /** Tocar a rádio da sala no meu Spotify, sincronizado com a galera. */
  spotifyListen: boolean;
  /** 0..1 — volume da rádio quando ela vem pela chamada (alguém é o DJ). */
  radioVolume: number;

  /** Atalhos trocados pela pessoa (lib/shortcuts.ts). null = sem atalho; o que não está aqui é o de fábrica. */
  keys: Record<string, string | null>;
  /** silenciar e companhia valem com outra janela na frente (app, em chamada) */
  keysBackground: boolean;

  /** Sobreposição no jogo (só no app desktop). */
  overlay: boolean;
  /** "fullscreen": só com um jogo em tela cheia na frente; "unfocused": sempre que a Sintonia não estiver em foco. */
  overlayWhen: 'fullscreen' | 'unfocused';
  overlayCorner: 'tl' | 'tr' | 'bl' | 'br';
  /** Onde a pessoa arrastou a sobreposição (Shift+" no jogo). null = no canto escolhido. */
  overlayPos: EloOverlayPos | null;
  /** Mostra só quem está falando (o resto some). */
  overlayOnlySpeaking: boolean;
  /** Mensagens do chat da sala aparecem por uns segundos na sobreposição. */
  overlayChat: boolean;
}

const DEFAULTS: Settings = {
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  cameraDeviceId: '',
  inputGain: 1,
  sensitivity: 0.12,
  autoSensitivity: true,
  echoCancellation: true,
  // no celular não: ouvir o microfone mais duas vezes gasta bateria
  leakGuard: !isTouch(),
  // no celular, o filtro do próprio aparelho: já é bom e não gasta bateria
  noiseMode: isTouch() ? 'standard' : 'ai',
  autoGainControl: true,

  streamAudioMode: 'app',
  streamQuality: '1080p30',
  streamGameVolume: 0.9,
  watchVolume: 0.8,

  soundJoinLeave: true,
  soundMessages: true,
  soundboard: true,
  soundboardVolume: 0.6,
  serverSounds: true,
  soundCalls: true,
  mateMusic: 'auto',
  mateMusicName: null,
  mateMusicAt: 0,
  mateMusicStart: 0,
  desktopNotifications: true,
  flashTaskbar: true,
  pushClosed: false,
  keepAwake: true,
  installHidden: false,

  themeId: 'portal',
  themeCustom: null,

  uiScale: 1,
  bigSmallText: false,
  underlineLinks: false,
  announceVoice: true,
  themeBeforeContrast: null,

  panes: {},
  density: 'cozy',
  chatFontSize: 15,
  reduceMotion: false,
  scene3d: true,

  userVolumes: {},
  locallyMuted: {},

  presence: 'online',

  spotifyListen: true,
  radioVolume: 0.7,

  keys: {},
  keysBackground: true,

  overlay: true,
  overlayWhen: 'fullscreen',
  overlayCorner: 'tl',
  overlayPos: null,
  overlayOnlySpeaking: false,
  overlayChat: true,
};

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      // Volumes por pessoa e status escolhido não são "aparência": ficam.
      reset: () => set((s) => ({ ...DEFAULTS, userVolumes: s.userVolumes, locallyMuted: s.locallyMuted, presence: s.presence })),
    }),
    {
      name: 'elo:settings',
      version: 2,
      // v1 → v2: "noiseSuppression" (liga/desliga) virou "noiseMode". Quem tinha
      // desligado continua desligado; quem tinha ligado ganha a IA.
      migrate: (persisted, version) => {
        const old = (persisted ?? {}) as Partial<Settings> & { noiseSuppression?: boolean };
        if (version < 2) {
          old.noiseMode = old.noiseSuppression === false ? 'off' : 'ai';
          delete old.noiseSuppression;
        }
        return old as SettingsStore;
      },
    },
  ),
);

export const settings = () => useSettings.getState();

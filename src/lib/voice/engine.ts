// ============================================================================
// Motor de voz — malha WebRTC entre quem está no mesmo canal de voz.
//
//   cada par de pessoas = 1 RTCPeerConnection, com até 5 trilhas por lado:
//     voz (mic, mono)  ·  câmera  ·  tela  ·  som da tela (estéreo, 160 kbps)
//     ·  rádio (só de quem é o DJ: o som do Spotify dele, estéreo, 160 kbps)
//
// Negociação: padrão "perfect negotiation" do W3C. Os dois lados podem
// adicionar/remover trilhas a qualquer momento; se as ofertas se cruzarem, o
// lado "educado" (polite) cede. Isso tira toda a dança de "quem liga pra quem"
// que a versão anterior tinha.
//
// O som da transmissão NUNCA é misturado com o microfone: vai numa trilha
// própria, então quem assiste controla o volume da transmissão separado da
// voz — e a captura (helper nativo) não pega as vozes da chamada.
// ============================================================================

import { create } from 'zustand';
import type { CallEnd, ID, RtcSignal, ServerEvent, VoiceState } from '../../../shared/protocol.ts';
import { QUALITY, settings, USER_VOLUME_MAX, useSettings, type StreamAudioMode, type StreamQuality } from '../settings.ts';
import { announce } from '../announce.ts';
import { isTouch } from '../device.ts';
import { play } from '../sounds.ts';
import { roomSound, warmServerSounds } from '../serverSounds.ts';
import { send } from '../socket.ts';
import { get as getStore, onServerEvent, openChannel, roomName, toast, useStore } from '../store.ts';
import { startAppAudio, startSpotifyAudio, type AppAudioHandle } from './appAudio.ts';
import { createDenoiser, DENOISE_SAMPLE_RATE, preloadDenoiser, type Denoiser } from './denoise.ts';
import { LeakJudge, openLeakEars, type LeakEars } from './leak.ts';
import { meter, unmeter } from './levels.ts';
import { ScreenLadder } from './screenQuality.ts';
import { audioMidsForStreams, enableStereo } from './sdp.ts';

export interface RemoteMedia {
  userId: ID;
  voice: MediaStream | null;
  screen: MediaStream | null;
  /** muda sempre que uma trilha entra/sai — os componentes de vídeo reagem a isso. */
  rev: number;
}

export interface StreamInfo {
  sourceName: string;
  audio: StreamAudioMode;
  audioActive: boolean;
  quality: StreamQuality;
}

interface VoiceUi {
  channelId: ID | null;
  serverId: ID | null;
  status: 'idle' | 'connecting' | 'connected';
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  /** celular: filmando com a câmera de trás */
  backCamera: boolean;
  streaming: boolean;
  micError: string | null;
  localVoice: MediaStream | null;
  localScreen: MediaStream | null;
  stream: StreamInfo | null;
  remote: Record<ID, RemoteMedia>;
  peerState: Record<ID, RTCPeerConnectionState>;
  /** quantas vezes o app já recomeçou sozinho a ligação com cada pessoa */
  peerTries: Record<ID, number>;
  ping: number | null;
  route: 'direct' | 'relay' | null;
  streamVolumes: Record<ID, number>;
  focus: ID | null;
  /** estou mandando o som do meu Spotify para a sala (sou o DJ) */
  radioSending: boolean;
  /** Qual redução de ruído está de fato rodando no meu mic agora. */
  noise: 'ai' | 'browser' | 'off' | null;
  /** som do PC entrando no microfone: de olho, segurando, ou o navegador não consegue saber */
  leak: 'watching' | 'holding' | 'unsupported' | null;
}

export const useVoice = create<VoiceUi>(() => ({
  channelId: null,
  serverId: null,
  status: 'idle',
  muted: false,
  deafened: false,
  camera: false,
  backCamera: false,
  streaming: false,
  micError: null,
  localVoice: null,
  localScreen: null,
  stream: null,
  remote: {},
  peerState: {},
  peerTries: {},
  ping: null,
  route: null,
  streamVolumes: {},
  focus: null,
  radioSending: false,
  noise: null,
  leak: null,
}));

const ui = useVoice.setState;
const state = useVoice.getState;

// ----------------------------------------------------------------- par ----
/** Quanto o lado que espera aguarda a primeira oferta antes de ligar ele mesmo. */
const FIRST_OFFER_WAIT = 1500;
/**
 * Vigia de conexão. Às vezes a ligação entre duas pessoas empaca em
 * "conectando" (as duas ligaram juntas, a rede piscou, a busca de rota parou)
 * e só sair e entrar resolvia. Agora o app faz isso sozinho, só com aquela
 * pessoa: primeiro tenta outra rota, depois joga a conexão fora e liga de novo.
 */
const WATCH = {
  /** sem conectar há tanto tempo: o lado educado procura outra rota */
  iceRestart: 6000,
  /** ainda nada: o lado educado recomeça do zero (o outro faz junto) */
  reset: 12_000,
  /** o lado que espera só recomeça se o educado não fez (app antigo) */
  resetLate: 20_000,
  /** cada tentativa seguida espera mais um pouco */
  backoff: 15_000,
  /** a espera para de crescer aqui: o app nunca desiste, só tenta com mais calma */
  backoffCap: 3,
};

const GAME_HINT = 'Se for um jogo em tela cheia, deixe ele em modo janela (ou janela sem bordas) ou transmita a tela inteira.';

/** Janela que só chega preta (jogo em tela cheia exclusiva, minimizado…): avisa o que fazer.
 *  Olha uma imagem pequena a cada 2 s; basta um quadro com imagem para parar de olhar. */
function warnIfBlack(track: MediaStreamTrack, name: string) {
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = new MediaStream([track]);
  video.play().catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 36;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  let dark = 0;
  let timer = 0;
  const done = () => {
    clearTimeout(timer);
    video.srcObject = null;
  };
  const check = () => {
    if (track.readyState !== 'live' || !g) return done();
    if (video.videoWidth) {
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      const d = g.getImageData(0, 0, canvas.width, canvas.height).data;
      let max = 0;
      for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
      if (max > 12) return done();
    }
    if (++dark >= 3) {
      toast(`A transmissão de "${name}" está chegando preta. ${GAME_HINT}`, 'error');
      return done();
    }
    timer = window.setTimeout(check, 2000);
  };
  timer = window.setTimeout(check, 2500);
}

class Peer {
  pc: RTCPeerConnection;
  readonly sessionId: ID;
  readonly userId: ID;
  readonly polite: boolean;
  makingOffer = false;
  ignoreOffer = false;
  settingAnswer = false;
  /** já saiu ou chegou a primeira oferta */
  started = false;
  startTimer: ReturnType<typeof setTimeout> | null = null;
  queue: Promise<void> = Promise.resolve();
  remoteMap: { voice: string | null; screen: string | null; radio: string | null } = { voice: null, screen: null, radio: null };
  streams = new Map<string, MediaStream>();
  micSender: RTCRtpSender | null = null;
  camTx: RTCRtpTransceiver | null = null;
  screenVideoTx: RTCRtpTransceiver | null = null;
  screenAudioTx: RTCRtpTransceiver | null = null;
  /** tamanho da minha tela para esta pessoa (muda com a internet dela e a minha) */
  ladder: ScreenLadder | null = null;
  radioTx: RTCRtpTransceiver | null = null;
  voiceEl = new Audio();
  screenEl = new Audio();
  radioEl = new Audio();
  /** a voz com volume acima de 100% (passa pelo ganho; voiceEl fica mudo) */
  boostEl = new Audio();
  boost: { stream: MediaStream; src: MediaStreamAudioSourceNode; gain: GainNode } | null = null;
  /** desde quando está sem conectar (0 = conectado) */
  since = Date.now();
  iceRestarted = false;
  /** quantas vezes seguidas recomecei esta ligação, e quando foi a última */
  resets = 0;
  resetAt = 0;
  private readonly config: RTCConfiguration;

  constructor(sessionId: ID, userId: ID, polite: boolean, ice: RTCConfiguration) {
    this.sessionId = sessionId;
    this.userId = userId;
    this.polite = polite;
    this.config = { ...ice, bundlePolicy: 'max-bundle' };
    this.pc = new RTCPeerConnection(this.config);
    for (const el of [this.voiceEl, this.screenEl, this.radioEl, this.boostEl]) {
      el.autoplay = true;
      el.style.display = 'none';
      document.body.appendChild(el);
    }
  }

  /** Joga a conexão fora e abre outra (as faixas locais têm que ser postas de novo). */
  renew() {
    const old = this.pc;
    old.onnegotiationneeded = old.onicecandidate = old.oniceconnectionstatechange = old.onconnectionstatechange = old.ontrack = null;
    old.close();
    this.pc = new RTCPeerConnection(this.config);
    this.micSender = null;
    this.camTx = this.screenVideoTx = this.screenAudioTx = this.radioTx = null;
    this.streams.clear();
  }

  cancelStart() {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
  }

  dropBoost() {
    if (!this.boost) return;
    this.boost.src.disconnect();
    this.boost.gain.disconnect();
    this.boost = null;
    this.boostEl.srcObject = null;
  }

  close() {
    this.cancelStart();
    this.dropBoost();
    try {
      this.pc.close();
    } catch {}
    for (const el of [this.voiceEl, this.screenEl, this.radioEl, this.boostEl]) {
      el.srcObject = null;
      el.remove();
    }
  }
}

/** Volta a mandar por um canal que já foi usado (e que estava parado). */
function resend(tx: RTCRtpTransceiver, track: MediaStreamTrack) {
  tx.sender.replaceTrack(track).catch(() => {});
  tx.direction = 'sendonly';
}

// --------------------------------------------------------------- motor ----
class VoiceEngine {
  private peers = new Map<ID, Peer>();
  private rawMic: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private micGain: GainNode | null = null;
  private denoiser: Denoiser | null = null;
  private gateTimer: ReturnType<typeof setInterval> | null = null;
  private leakEars: LeakEars | null = null;
  /** microfones em que o som do PC já apareceu: ao reabrir, não precisa provar de novo */
  private leakyMics = new Set<string>();
  private micTrack: MediaStreamTrack | null = null;
  private voiceStream: MediaStream | null = null;
  private camTrack: MediaStreamTrack | null = null;
  private flipping = false;
  private screenStream: MediaStream | null = null;
  /**
   * Etiquetas: com que id a tela e a rádio chegam do outro lado. São sempre as
   * mesmas, mesmo parando e recomeçando. Trocar o id (setStreams) não pega: o
   * Chromium volta para o antigo na oferta seguinte, e quem assiste fica
   * esperando uma transmissão que nunca chega.
   */
  private readonly screenTag = new MediaStream();
  private readonly radioTag = new MediaStream();
  private screenTimer: ReturnType<typeof setInterval> | null = null;
  private appAudio: AppAudioHandle | null = null;
  private radioStream: MediaStream | null = null;
  private radioAudio: AppAudioHandle | null = null;
  private radioStarting: Promise<void> | null = null;
  /** de quem (sessão) está vindo a rádio que eu ouço — só existe um DJ por sala */
  private radioFrom: ID | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  /** só existe se alguém estiver acima de 100% */
  private boostCtx: AudioContext | null = null;
  private wasMutedBeforeDeafen = false;
  private joinedConfirmed = false;
  /** ligação no privado: a outra pessoa já esteve nela? (antes disso, está chamando) */
  private callAnswered = false;

  constructor() {
    onServerEvent((e) => this.onEvent(e));
    if (settings().noiseMode === 'ai') preloadDenoiser();
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      this.leakyMics.clear(); // trocou o fone: o vazamento pode ter ido embora com ele
      if (state().channelId && settings().inputDeviceId === 'default') this.restartMic();
    });
    document.addEventListener('visibilitychange', () => void this.wakeAudio());
    window.addEventListener('online', () => this.onNetworkChange());
    (navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.('change', () => this.onNetworkChange());
    useStore.subscribe((s, prev) => {
      if (s.blocked !== prev.blocked) this.applyVolumes();
    });
    // Volumes por pessoa / dispositivo de saída mudaram nas configurações.
    useSettings.subscribe((s, prev) => {
      if (s.userVolumes !== prev.userVolumes || s.locallyMuted !== prev.locallyMuted || s.radioVolume !== prev.radioVolume) this.applyVolumes();
      if (s.outputDeviceId !== prev.outputDeviceId) this.applyOutput();
      if (s.inputGain !== prev.inputGain && this.micGain) this.micGain.gain.value = s.inputGain;
      if (s.streamGameVolume !== prev.streamGameVolume) this.appAudio?.setGain(s.streamGameVolume);
      const micChanged =
        s.inputDeviceId !== prev.inputDeviceId ||
        s.echoCancellation !== prev.echoCancellation ||
        s.leakGuard !== prev.leakGuard ||
        s.noiseMode !== prev.noiseMode ||
        s.autoGainControl !== prev.autoGainControl;
      if (micChanged && state().channelId) this.restartMic();
    });
  }

  // ------------------------------------------------------- entrar/sair ---
  /** Sala de voz, ou uma conversa privada (aí é ligação: chama, ou atende quem chamou). */
  async join(channelId: ID, call: 'ring' | 'answer' = 'ring') {
    const ch = getStore().channels[channelId];
    const dm = ch ? null : getStore().dms[channelId];
    if (ch ? ch.type !== 'voice' : !dm) return;
    if (state().channelId === channelId) return;
    if (state().channelId) this.leave(false);

    this.callAnswered = false;
    ui({ channelId, serverId: ch?.serverId ?? '', status: 'connecting', micError: null });
    warmServerSounds(ch?.serverId);
    try {
      await this.startMic();
    } catch (err: any) {
      // Sem microfone ainda dá para ouvir e assistir.
      ui({ micError: err?.name === 'NotAllowedError' ? 'Microfone bloqueado.' : 'Nenhum microfone encontrado.', muted: true });
    }
    if (state().channelId !== channelId) return; // saiu enquanto pedia o mic
    this.joinedConfirmed = false;
    if (!send({ op: 'voice.join', channelId, ...(dm ? { call } : {}) }) && dm) {
      this.leave(false);
      toast('Sem conexão agora. Tente ligar de novo daqui a pouco.', 'error');
      return;
    }
    this.statsTimer = setInterval(() => {
      this.watchdog();
      void this.collectStats();
    }, 2000);
  }

  leave(withSound = true) {
    if (!state().channelId) return;
    send({ op: 'voice.leave' });
    this.stopStream(false);
    this.stopRadio(false);
    this.stopCamera(false);
    for (const p of this.peers.values()) this.closePeer(p.sessionId);
    this.boostCtx?.close().catch(() => {});
    this.boostCtx = null;
    this.stopMic();
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    this.joinedConfirmed = false;
    if (withSound) roomSound('selfLeave', getStore().me?.id, state().serverId);
    ui({
      channelId: null,
      serverId: null,
      status: 'idle',
      camera: false,
      backCamera: false,
      streaming: false,
      stream: null,
      localScreen: null,
      remote: {},
      peerState: {},
  peerTries: {},
      ping: null,
      route: null,
      focus: null,
    });
  }

  // ---------------------------------------------------------- microfone ---
  private async startMic() {
    const s = settings();
    const raw = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: s.inputDeviceId && s.inputDeviceId !== 'default' ? { exact: s.inputDeviceId } : undefined,
        echoCancellation: s.echoCancellation,
        // Com a IA ligada, o filtro do navegador fica desligado: os dois juntos
        // "comem" a voz. No modo padrão, é ele que trabalha.
        noiseSuppression: s.noiseMode === 'standard',
        autoGainControl: s.autoGainControl,
        channelCount: 1,
      },
    });
    this.rawMic = raw;

    // mic → [IA de ruído] → ganho → portão (sensibilidade) → trilha enviada
    const ctx = new AudioContext({ sampleRate: DENOISE_SAMPLE_RATE, latencyHint: 'interactive' });
    const source = ctx.createMediaStreamSource(raw);
    const gain = ctx.createGain();
    gain.gain.value = s.inputGain;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    const gate = ctx.createGain();
    gate.gain.value = 0;
    const dest = ctx.createMediaStreamDestination();
    let denoiser: Denoiser | null = null;
    let noise: 'ai' | 'browser' | 'off' = s.noiseMode === 'standard' ? 'browser' : s.noiseMode === 'off' ? 'off' : 'ai';
    if (s.noiseMode === 'ai') {
      try {
        denoiser = await createDenoiser(ctx);
        source.connect(denoiser.node).connect(gain);
      } catch (err) {
        console.warn('[voz] supressão por IA indisponível, usando a do navegador', err);
        noise = 'browser';
        source.connect(gain);
        raw.getAudioTracks()[0]?.applyConstraints({ noiseSuppression: true }).catch(() => {});
      }
    } else {
      source.connect(gain);
    }
    gain.connect(analyser);
    gain.connect(gate).connect(dest);
    this.micCtx = ctx;
    this.micGain = gain;
    const oldDenoiser = this.denoiser;
    this.denoiser = denoiser;

    const track = dest.stream.getAudioTracks()[0];
    track.contentHint = 'speech';
    track.enabled = !state().muted;
    const old = this.micTrack;
    this.micTrack = track;

    if (!this.voiceStream) this.voiceStream = new MediaStream();
    if (old) this.voiceStream.removeTrack(old);
    this.voiceStream.addTrack(track);
    ui({ localVoice: this.voiceStream, micError: null, noise });

    // Portão de ruído: abre acima do limiar, segura 300 ms depois da última fala.
    const buf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    let noiseFloor = 0.2;
    let openUntil = 0;

    // Quem decide se o que abriu o portão foi a pessoa ou o som do PC. Abre por
    // fora, sem atrasar a entrada na sala; até lá vale o portão de sempre.
    const micId = raw.getAudioTracks()[0]?.getSettings().deviceId ?? '';
    const judge = new LeakJudge(this.leakyMics.has(micId), performance.now());
    let ears: LeakEars | null = null;
    let judgedAt = performance.now();
    this.leakEars?.stop();
    this.leakEars = null;
    ui({ leak: null });
    if (s.echoCancellation && s.leakGuard) {
      void openLeakEars(ctx, raw).then((opened) => {
        if (this.micCtx !== ctx) return opened?.stop(); // saiu ou trocou de microfone enquanto abria
        ears = this.leakEars = opened;
        ui({ leak: !opened ? 'unsupported' : judge.leaking ? 'holding' : 'watching' });
      });
    }

    if (this.gateTimer) clearInterval(this.gateTimer);
    this.gateTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const level = rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60)) : 0;
      const cfg = settings();
      noiseFloor = level < noiseFloor ? noiseFloor * 0.9 + level * 0.1 : noiseFloor * 0.998 + level * 0.002;
      const threshold = cfg.autoSensitivity ? Math.min(0.6, Math.max(0.22, noiseFloor + 0.14)) : cfg.sensitivity;
      const now = performance.now();
      const wants = level >= threshold;
      let held = false;
      if (ears) {
        const known = judge.leaking;
        held = judge.step(...ears.levels(), wants, now, Math.min(100, now - judgedAt));
        if (judge.leaking !== known) {
          if (judge.leaking) this.leakyMics.add(micId);
          else this.leakyMics.delete(micId);
          ui({ leak: judge.leaking ? 'holding' : 'watching' });
        }
      }
      judgedAt = now;
      // com vazamento, segura um pouco mais: o ouvinte às vezes perde uma sílaba
      if (wants && !held) openUntil = now + (judge.leaking ? 450 : 300);
      const open = now < openUntil;
      gate.gain.setTargetAtTime(open ? 1 : 0, ctx.currentTime, open ? 0.005 : 0.04);
    }, 20);

    meter('self', new MediaStream([track]));
    for (const p of this.peers.values()) {
      if (p.micSender) await p.micSender.replaceTrack(track).catch(() => {});
      else p.micSender = p.pc.addTrack(track, this.voiceStream);
    }
    old?.stop();
    oldDenoiser?.destroy();
  }

  private async restartMic() {
    const previous = { raw: this.rawMic, ctx: this.micCtx };
    try {
      await this.startMic();
      previous.raw?.getTracks().forEach((t) => t.stop());
      previous.ctx?.close().catch(() => {});
    } catch {
      toast('Não consegui trocar o microfone.', 'error');
    }
  }

  /**
   * O celular tira o microfone e pausa o áudio da página quando a pessoa troca
   * de app ou atende um telefonema. Na volta, religa o que tiver parado.
   */
  private async wakeAudio() {
    if (document.hidden || !state().channelId || !this.micCtx) return;
    if (this.rawMic?.getAudioTracks()[0]?.readyState === 'ended') await this.restartMic();
    for (const ctx of [this.micCtx, this.boostCtx]) if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
    for (const p of this.peers.values())
      for (const el of [p.voiceEl, p.screenEl, p.radioEl, p.boostEl]) if (el.srcObject && el.paused) void el.play().catch(() => {});
  }

  private stopMic() {
    if (this.gateTimer) clearInterval(this.gateTimer);
    this.gateTimer = null;
    this.leakEars?.stop();
    this.leakEars = null;
    unmeter('self');
    this.rawMic?.getTracks().forEach((t) => t.stop());
    this.micTrack?.stop();
    this.denoiser?.destroy();
    this.denoiser = null;
    this.micCtx?.close().catch(() => {});
    this.rawMic = null;
    this.micTrack = null;
    this.micCtx = null;
    this.micGain = null;
    this.voiceStream = null;
    ui({ localVoice: null, noise: null, leak: null });
  }

  setMuted(muted: boolean) {
    if (state().micError && !muted) {
      toast(state().micError + ' Verifique em Configurações → Voz e vídeo.', 'error');
      return;
    }
    if (!muted && state().deafened) this.setDeafened(false);
    if (this.micTrack) this.micTrack.enabled = !muted;
    ui({ muted });
    roomSound(muted ? 'mute' : 'unmute', getStore().me?.id, state().serverId);
    this.publish();
  }

  setDeafened(deafened: boolean) {
    if (deafened) {
      this.wasMutedBeforeDeafen = state().muted;
      if (this.micTrack) this.micTrack.enabled = false;
      ui({ deafened: true, muted: true });
    } else {
      const muted = this.wasMutedBeforeDeafen || Boolean(state().micError);
      if (this.micTrack) this.micTrack.enabled = !muted;
      ui({ deafened: false, muted });
    }
    roomSound(deafened ? 'mute' : 'unmute', getStore().me?.id, state().serverId);
    this.applyVolumes();
    this.publish();
  }

  // ------------------------------------------------------------- câmera ---
  async toggleCamera() {
    if (state().camera) return this.stopCamera(true);
    if (!state().channelId) return;
    try {
      await this.openCamera(false);
      this.publish();
    } catch {
      toast('Não consegui abrir a câmera.', 'error');
    }
  }

  private async openCamera(back: boolean) {
    const id = settings().cameraDeviceId;
    const cam = await navigator.mediaDevices.getUserMedia({
      video: {
        // no celular quem manda é o botão de virar; no computador, a câmera escolhida
        ...(isTouch() ? { facingMode: back ? { exact: 'environment' } : 'user' } : { deviceId: id ? { exact: id } : undefined }),
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    });
    const old = this.camTrack;
    this.camTrack = cam.getVideoTracks()[0];
    this.camTrack.contentHint = 'motion';
    if (!this.voiceStream) this.voiceStream = new MediaStream();
    if (old) this.voiceStream.removeTrack(old);
    this.voiceStream.addTrack(this.camTrack);
    for (const p of this.peers.values()) this.attachCamera(p);
    ui({ camera: true, backCamera: back, localVoice: new MediaStream(this.voiceStream.getTracks()) });
  }

  /** Celular: da câmera da frente para a de trás, e vice-versa. */
  async flipCamera() {
    if (!this.camTrack || this.flipping) return;
    this.flipping = true;
    const back = !state().backCamera;
    this.camTrack.stop(); // muitos aparelhos só abrem uma câmera por vez
    try {
      await this.openCamera(back);
    } catch {
      toast(back ? 'Não achei a câmera de trás.' : 'Não consegui virar a câmera.', 'error');
      await this.openCamera(!back).catch(() => this.stopCamera(true));
    }
    this.flipping = false;
    // saiu da sala, ou desligou a câmera, enquanto a outra abria
    if (!state().channelId) this.stopCamera(false);
  }

  private stopCamera(publish: boolean) {
    if (!this.camTrack) return;
    for (const p of this.peers.values()) {
      if (p.camTx) {
        p.camTx.sender.replaceTrack(null).catch(() => {});
        p.camTx.direction = 'inactive';
      }
    }
    this.voiceStream?.removeTrack(this.camTrack);
    this.camTrack.stop();
    this.camTrack = null;
    ui({ camera: false, backCamera: false, localVoice: this.voiceStream ? new MediaStream(this.voiceStream.getTracks()) : null });
    if (publish) this.publish();
  }

  private attachCamera(p: Peer) {
    if (!this.camTrack || !this.voiceStream) return;
    this.sendMediaMap(p);
    if (p.camTx) {
      p.camTx.sender.replaceTrack(this.camTrack);
      p.camTx.sender.setStreams(this.voiceStream);
      p.camTx.direction = 'sendonly';
    } else {
      p.camTx = p.pc.addTransceiver(this.camTrack, {
        direction: 'sendonly',
        streams: [this.voiceStream],
        sendEncodings: [{ maxBitrate: 1_500_000, maxFramerate: 30 }],
      });
    }
  }

  // -------------------------------------------------------- transmissão ---
  /**
   * Entra ao vivo. Se já está ao vivo, troca o que vai na transmissão sem
   * derrubar: quem assiste continua no mesmo quadro e só a imagem muda.
   */
  async startStream(opts: { sourceId?: string; sourceName: string; audio: StreamAudioMode; quality: StreamQuality }) {
    if (!state().channelId) return;
    const swapping = Boolean(this.screenStream);
    const q = QUALITY[opts.quality];
    const desktop = window.eloDesktop;
    const video: MediaTrackConstraints = {
      frameRate: { ideal: q.fps, max: q.fps },
      ...(q.height ? { height: { ideal: q.height, max: q.height } } : {}),
    };

    let display: MediaStream;
    try {
      if (desktop && opts.sourceId) {
        await desktop.selectSource(opts.sourceId, opts.audio === 'loopback', opts.sourceName);
        display = await navigator.mediaDevices.getDisplayMedia({ video, audio: opts.audio === 'loopback' });
      } else {
        // No navegador: o próprio Chrome mostra o seletor. Aba + "compartilhar
        // áudio da aba" já não tem eco, porque só pega o som daquela aba.
        display = await navigator.mediaDevices.getDisplayMedia({
          video,
          audio:
            opts.audio === 'none'
              ? false
              : ({ echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true } as any),
          systemAudio: 'include',
          selfBrowserSurface: 'exclude',
        } as DisplayMediaStreamOptions);
      }
    } catch {
      // No app a pessoa já escolheu no nosso seletor: aqui só chega falha de verdade.
      // No navegador é o seletor do Chrome que foi cancelado.
      if (desktop && opts.sourceId) toast(`Não deu para transmitir "${opts.sourceName}". ${GAME_HINT}`, 'error');
      // trocando: o que já estava no ar continua
      return;
    }
    // o som do app antigo para antes de o novo começar (um capturador por vez)
    const old = this.screenStream;
    if (swapping) {
      this.appAudio?.stop();
      this.appAudio = null;
      unmeter('self:screen');
    }

    const videoTrack = display.getVideoTracks()[0];
    if (opts.sourceId?.startsWith('window:')) warnIfBlack(videoTrack, opts.sourceName);
    videoTrack.contentHint = q.fps >= 60 ? 'motion' : 'detail';
    let audioTrack: MediaStreamTrack | null = display.getAudioTracks()[0] ?? null;
    if (audioTrack) audioTrack.contentHint = 'music';

    if (desktop && opts.sourceId && (opts.audio === 'app' || opts.audio === 'system')) {
      const mode = opts.audio === 'app' && opts.sourceId.startsWith('window:') ? 'app' : 'system';
      try {
        this.appAudio = await startAppAudio(opts.sourceId, mode, settings().streamGameVolume, (reason) => {
          toast(`O som da transmissão parou${reason ? ` (${reason})` : ''}.`, 'error');
          ui((s) => ({ stream: s.stream ? { ...s.stream, audioActive: false } : null }));
        });
        audioTrack = this.appAudio.track;
      } catch (err: any) {
        toast(err.message, 'error');
        audioTrack = null;
      }
    }

    const stream = new MediaStream([videoTrack, ...(audioTrack ? [audioTrack] : [])]);
    this.screenStream = stream;
    videoTrack.addEventListener('ended', () => {
      if (this.screenStream === stream) this.stopStream(true);
    });
    if (audioTrack) meter('self:screen', new MediaStream([audioTrack]));

    for (const p of this.peers.values()) {
      this.attachScreen(p, opts.quality);
      // a fonte nova não tem som: o canal de som da transmissão fica mudo
      if (!audioTrack && p.screenAudioTx) {
        p.screenAudioTx.sender.replaceTrack(null).catch(() => {});
        p.screenAudioTx.direction = 'inactive';
      }
    }
    old?.getTracks().forEach((t) => t.stop());
    this.screenTimer ??= setInterval(() => void this.tuneScreen(), 1000);
    ui((s) => ({
      streaming: true,
      localScreen: stream,
      focus: swapping ? s.focus : getStore().sessionId,
      stream: { sourceName: opts.sourceName, audio: opts.audio, audioActive: Boolean(audioTrack), quality: opts.quality },
    }));
    if (swapping) toast(`Agora transmitindo ${opts.sourceName}.`, 'ok');
    else play('live');
    this.publish();
  }

  stopStream(publish = true) {
    if (!this.screenStream) return;
    if (this.screenTimer) clearInterval(this.screenTimer);
    this.screenTimer = null;
    for (const p of this.peers.values()) {
      for (const tx of [p.screenVideoTx, p.screenAudioTx]) {
        if (!tx) continue;
        tx.sender.replaceTrack(null).catch(() => {});
        tx.direction = 'inactive';
      }
    }
    this.screenStream.getTracks().forEach((t) => t.stop());
    this.screenStream = null;
    this.appAudio?.stop();
    this.appAudio = null;
    unmeter('self:screen');
    ui((s) => ({
      streaming: false,
      localScreen: null,
      stream: null,
      focus: s.focus === getStore().sessionId ? null : s.focus,
    }));
    if (publish) {
      play('liveEnd');
      this.publish();
    }
  }

  private attachScreen(p: Peer, quality = state().stream?.quality ?? settings().streamQuality) {
    const stream = this.screenStream;
    if (!stream) return;
    this.sendMediaMap(p);
    const q = QUALITY[quality];
    const video = stream.getVideoTracks()[0];
    const audio = stream.getAudioTracks()[0];
    if (video) {
      const { width = 1920, height = 1080 } = video.getSettings();
      p.ladder = new ScreenLadder(width, height, q.fps);
      const encoding = { maxBitrate: q.bitrate, maxFramerate: q.fps, scaleResolutionDownBy: p.ladder.scale };
      if (p.screenVideoTx) resend(p.screenVideoTx, video);
      else p.screenVideoTx = p.pc.addTransceiver(video, { direction: 'sendonly', streams: [this.screenTag], sendEncodings: [encoding] });
      this.encodeScreen(p, encoding);
    }
    if (audio) {
      if (p.screenAudioTx) resend(p.screenAudioTx, audio);
      else p.screenAudioTx = p.pc.addTransceiver(audio, { direction: 'sendonly', streams: [this.screenTag] });
    }
  }

  private encodeScreen(p: Peer, patch: RTCRtpEncodingParameters) {
    const sender = p.screenVideoTx?.sender;
    const params = sender?.getParameters() as (RTCRtpSendParameters & { degradationPreference?: string }) | undefined;
    if (!sender || !params?.encodings?.[0]) return;
    // sem isto o navegador corta a resolução por conta própria e não devolve
    params.degradationPreference = 'maintain-resolution';
    Object.assign(params.encodings[0], patch);
    sender.setParameters(params).catch(() => {});
  }

  /** De segundo em segundo: a resolução que cabe na internet de cada pessoa que assiste. */
  private async tuneScreen() {
    const track = this.screenStream?.getVideoTracks()[0];
    if (!track) return;
    for (const p of this.peers.values()) {
      if (!p.ladder || !p.screenVideoTx || p.pc.connectionState !== 'connected') continue;
      try {
        const report = await p.screenVideoTx.sender.getStats();
        let out: any = null;
        report.forEach((r: any) => r.type === 'outbound-rtp' && (out = r));
        if (!out?.framesEncoded || this.screenStream?.getVideoTracks()[0] !== track) continue;
        const { width = 0, height = 0 } = track.getSettings();
        const scale = p.ladder.tick({ width, height, target: out.targetBitrate, cpu: out.qualityLimitationReason === 'cpu' });
        if (scale) this.encodeScreen(p, { scaleResolutionDownBy: scale });
      } catch {}
    }
  }

  // ------------------------------------------------------- rádio (DJ) ----
  // Quem é o DJ manda SÓ o som do app do Spotify, numa trilha própria: os
  // outros controlam o volume da rádio separado das vozes, e as vozes da
  // chamada nunca entram na música (a captura é por processo).

  /** Liga a captura do Spotify e manda para todo mundo na sala. Lança erro legível. */
  startRadio(onEnded: (reason?: string) => void): Promise<void> {
    if (this.radioStream) return Promise.resolve();
    this.radioStarting ??= (async () => {
      try {
        const handle = await startSpotifyAudio(onEnded);
        if (!state().channelId) {
          handle.stop(); // saiu da sala enquanto a captura subia
          return;
        }
        this.radioAudio = handle;
        this.radioStream = new MediaStream([handle.track]);
        meter('self:radio', this.radioStream);
        for (const p of this.peers.values()) this.attachRadio(p);
        ui({ radioSending: true });
      } finally {
        this.radioStarting = null;
      }
    })();
    return this.radioStarting;
  }

  stopRadio(signal = true) {
    if (!this.radioStream) return;
    for (const p of this.peers.values()) {
      if (!p.radioTx) continue;
      p.radioTx.sender.replaceTrack(null).catch(() => {});
      p.radioTx.direction = 'inactive';
    }
    this.radioAudio?.stop();
    this.radioAudio = null;
    this.radioStream = null;
    unmeter('self:radio');
    if (signal) for (const p of this.peers.values()) this.sendMediaMap(p);
    ui({ radioSending: false });
  }

  get isSendingRadio() {
    return Boolean(this.radioStream);
  }

  private attachRadio(p: Peer) {
    const track = this.radioStream?.getAudioTracks()[0];
    if (!track) return;
    this.sendMediaMap(p);
    if (p.radioTx) resend(p.radioTx, track);
    else p.radioTx = p.pc.addTransceiver(track, { direction: 'sendonly', streams: [this.radioTag] });
  }

  // ------------------------------------------------------------- pares ----
  private ensurePeer(sessionId: ID, userId: ID): Peer {
    let p = this.peers.get(sessionId);
    if (p) return p;
    const me = getStore().sessionId!;
    p = new Peer(sessionId, userId, me < sessionId, getStore().ice as RTCConfiguration);
    this.peers.set(sessionId, p);
    this.wire(p);
    this.sendMediaMap(p);
    this.addLocalTracks(p);
    ui((s) => ({ remote: { ...s.remote, [sessionId]: { userId, voice: null, screen: null, rev: 0 } } }));
    this.applyOutput();
    return p;
  }

  private addLocalTracks(p: Peer) {
    if (this.micTrack && this.voiceStream) p.micSender = p.pc.addTrack(this.micTrack, this.voiceStream);
    else p.pc.addTransceiver('audio', { direction: 'recvonly' });
    if (this.camTrack) this.attachCamera(p);
    if (this.screenStream) this.attachScreen(p);
    if (this.radioStream) this.attachRadio(p);
  }

  private closePeer(sessionId: ID) {
    const p = this.peers.get(sessionId);
    if (!p) return;
    this.peers.delete(sessionId);
    p.close();
    unmeter(`voice:${sessionId}`);
    unmeter(`screen:${sessionId}`);
    if (this.radioFrom === sessionId) {
      this.radioFrom = null;
      unmeter('radio:in');
    }
    ui((s) => {
      const remote = { ...s.remote };
      delete remote[sessionId];
      const peerState = { ...s.peerState };
      delete peerState[sessionId];
      return { remote, peerState, focus: s.focus === sessionId ? null : s.focus };
    });
  }

  /**
   * A internet mudou (caiu e voltou, trocou de Wi-Fi para o 4G): as rotas
   * antigas morreram. O lado educado de cada ligação procura outra na hora, em
   * vez de esperar o vigia perceber.
   */
  private onNetworkChange() {
    if (!state().channelId || !this.joinedConfirmed) return;
    for (const p of this.peers.values()) {
      if (!p.polite || !p.pc.remoteDescription || p.pc.signalingState !== 'stable') continue;
      p.iceRestarted = true;
      p.since ||= Date.now();
      try {
        p.pc.restartIce();
      } catch {}
    }
  }

  /** A pessoa saiu de verdade: a próxima ligação com ela começa do zero. */
  private forgetTries(sessionId: ID) {
    if (!state().peerTries[sessionId]) return;
    ui((s) => {
      const peerTries = { ...s.peerTries };
      delete peerTries[sessionId];
      return { peerTries };
    });
  }

  private wire(p: Peer) {
    const { pc } = p;
    const offer = () => {
      p.started = true;
      p.queue = p.queue.then(async () => {
        if (p.pc !== pc) return;
        try {
          p.makingOffer = true;
          const offer = await pc.createOffer();
          if (pc.signalingState !== 'stable') return;
          await pc.setLocalDescription({ type: 'offer', sdp: this.munge(p, offer.sdp!) });
          this.signal(p, { kind: 'description', description: { type: 'offer', sdp: pc.localDescription!.sdp } });
        } catch (err) {
          console.warn('[voz] oferta falhou', err);
        } finally {
          p.makingOffer = false;
        }
      });
    };

    // Na primeira vez só um lado liga (o educado); o outro espera e atende. Com
    // os dois ligando juntos, quem cede desfaz a própria oferta no meio da busca
    // de rota, e o Chromium às vezes nunca mais procura: "conectando" eterno.
    pc.onnegotiationneeded = () => {
      if (p.polite || p.started) offer();
      else
        p.startTimer ??= setTimeout(() => {
          p.startTimer = null;
          if (!p.started) offer();
        }, FIRST_OFFER_WAIT);
    };

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) this.signal(p, { kind: 'candidate', candidate: candidate.toJSON() as any });
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState !== 'failed') return;
      // Um lado só, pelo mesmo motivo; o outro entra se o primeiro não der conta.
      if (p.polite) pc.restartIce();
      else
        setTimeout(() => {
          if (p.pc === pc && pc.iceConnectionState === 'failed') pc.restartIce();
        }, 4000);
    };

    pc.onconnectionstatechange = () => {
      if (p.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        p.since = 0;
        p.resets = 0;
        p.iceRestarted = false;
        if (state().peerTries[p.sessionId]) ui((s) => ({ peerTries: { ...s.peerTries, [p.sessionId]: 0 } }));
      } else if (!p.since) {
        // Estava conectado e caiu: o vigia começa a contar de agora.
        p.since = Date.now();
        p.iceRestarted = false;
      }
      ui((s) => ({ peerState: { ...s.peerState, [p.sessionId]: pc.connectionState } }));
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;
      p.streams.set(stream.id, stream);
      const bump = () => this.classify(p);
      stream.onaddtrack = bump;
      stream.onremovetrack = bump;
      ev.track.onmute = bump;
      ev.track.onunmute = bump;
      this.classify(p);
    };
  }

  /** Decide qual stream remoto é a voz, a tela e a rádio, e liga os <audio>. */
  private classify(p: Peer) {
    const voice = (p.remoteMap.voice && p.streams.get(p.remoteMap.voice)) || null;
    const screen = (p.remoteMap.screen && p.streams.get(p.remoteMap.screen)) || null;
    const radio = (p.remoteMap.radio && p.streams.get(p.remoteMap.radio)) || null;
    if (p.radioEl.srcObject !== radio) {
      p.radioEl.srcObject = radio;
      if (radio) {
        p.radioEl.play().catch(() => {});
        this.radioFrom = p.sessionId;
        meter('radio:in', radio);
      } else if (this.radioFrom === p.sessionId) {
        this.radioFrom = null;
        unmeter('radio:in');
      }
    }
    if (p.voiceEl.srcObject !== voice) {
      p.voiceEl.srcObject = voice;
      if (voice) p.voiceEl.play().catch(() => {});
      meter(`voice:${p.sessionId}`, voice);
    }
    if (p.screenEl.srcObject !== screen) {
      p.screenEl.srcObject = screen;
      if (screen) p.screenEl.play().catch(() => {});
      meter(`screen:${p.sessionId}`, screen && screen.getAudioTracks().length ? screen : null);
    }
    this.applyVolumes();
    ui((s) => {
      const prev = s.remote[p.sessionId];
      return {
        remote: { ...s.remote, [p.sessionId]: { userId: p.userId, voice, screen, rev: (prev?.rev ?? 0) + 1 } },
      };
    });
  }

  private sendMediaMap(p: Peer) {
    this.signal(p, {
      kind: 'media',
      voice: this.voiceStream?.id ?? null,
      screen: this.screenStream ? this.screenTag.id : null,
      radio: this.radioStream ? this.radioTag.id : null,
    });
  }

  private munge(p: Peer, sdp: string) {
    // som da tela e rádio: estéreo e bitrate de música (o mic continua mono)
    const ids = [this.screenTag.id, p.remoteMap.screen, this.radioTag.id, p.remoteMap.radio];
    const mids = audioMidsForStreams(sdp, ids);
    for (const m of audioMidsForStreams(p.pc.remoteDescription?.sdp, ids)) mids.add(m);
    return enableStereo(sdp, mids);
  }

  private signal(p: Peer, data: RtcSignal) {
    send({ op: 'rtc.signal', to: p.sessionId, data });
  }

  private onSignal(from: ID, fromUser: ID, data: RtcSignal) {
    if (!state().channelId) return;
    if (data.kind === 'reset') {
      // Na hora, fora da fila: a oferta nova que vem logo atrás já tem que
      // encontrar a conexão nova.
      const old = this.peers.get(from);
      // Os dois recomeçaram juntos: fica valendo o recomeço do lado educado.
      if (old?.polite && Date.now() - old.resetAt < 5000) return;
      this.resetPeer(from, fromUser, false);
      return;
    }
    const p = this.ensurePeer(from, fromUser);
    p.queue = p.queue.then(async () => {
      if (this.peers.get(from) !== p) return; // saiu enquanto a mensagem esperava na fila
      let pc = p.pc;
      try {
        if (data.kind === 'media') {
          p.remoteMap = { voice: data.voice, screen: data.screen, radio: data.radio ?? null };
          this.classify(p);
          return;
        }
        if (data.kind === 'description') {
          const desc = data.description as RTCSessionDescriptionInit;
          const readyForOffer = !p.makingOffer && (pc.signalingState === 'stable' || p.settingAnswer);
          const collision = desc.type === 'offer' && !readyForOffer;
          p.ignoreOffer = !p.polite && collision;
          if (p.ignoreOffer) return;
          p.started = true;
          p.cancelStart();
          if (collision && !pc.remoteDescription) {
            // Colidiu na primeira ligação (o outro lado ainda é uma versão que
            // liga na hora): conexão nova no lugar de desfazer a oferta.
            p.renew();
            this.wire(p);
            this.addLocalTracks(p);
            pc = p.pc;
          }
          p.settingAnswer = desc.type === 'answer';
          await pc.setRemoteDescription(desc);
          p.settingAnswer = false;
          if (desc.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription({ type: 'answer', sdp: this.munge(p, answer.sdp!) });
            this.signal(p, { kind: 'description', description: { type: 'answer', sdp: pc.localDescription!.sdp } });
          }
          return;
        }
        if (data.kind === 'candidate') {
          try {
            await pc.addIceCandidate(data.candidate);
          } catch (err) {
            if (!p.ignoreOffer) throw err;
          }
        }
      } catch (err) {
        console.warn('[voz] sinal falhou', data.kind, err);
      }
    });
  }

  // ------------------------------------------------------ volume/saída ----
  applyVolumes() {
    const s = settings();
    const { deafened, streamVolumes } = state();
    const { blocked } = getStore();
    for (const p of this.peers.values()) {
      // Quem eu bloqueei não fala, não transmite som e não é DJ para mim.
      const hushed = deafened || blocked.includes(p.userId);
      const muted = hushed || s.locallyMuted[p.userId];
      const volume = Math.max(0, Math.min(USER_VOLUME_MAX, s.userVolumes[p.userId] ?? 1));
      // Acima de 100% o <audio> não vai: a voz passa por um ganho e sai por outro.
      const boosted = !muted && volume > 1 && this.boostVoice(p, volume);
      if (!boosted) p.dropBoost();
      p.voiceEl.muted = Boolean(muted) || boosted;
      p.voiceEl.volume = Math.min(1, volume);
      p.screenEl.muted = hushed;
      p.screenEl.volume = Math.max(0, Math.min(1, streamVolumes[p.sessionId] ?? s.watchVolume));
      p.radioEl.muted = hushed;
      p.radioEl.volume = Math.max(0, Math.min(1, s.radioVolume));
    }
  }

  /** Liga (ou ajusta) o ganho da voz de alguém. Falso = não deu, fica no <audio>. */
  private boostVoice(p: Peer, volume: number) {
    const voice = p.voiceEl.srcObject as MediaStream | null;
    if (!voice?.getAudioTracks().length) return false;
    try {
      if (p.boost?.stream !== voice) {
        p.dropBoost();
        if (!this.boostCtx || this.boostCtx.state === 'closed') this.boostCtx = new AudioContext({ latencyHint: 'interactive' });
        const ctx = this.boostCtx;
        // O voiceEl continua com o stream (mudo): sem isso o Chromium entrega
        // silêncio de um stream remoto para o Web Audio.
        const src = ctx.createMediaStreamSource(voice);
        const gain = ctx.createGain();
        const out = ctx.createMediaStreamDestination();
        src.connect(gain).connect(out);
        p.boost = { stream: voice, src, gain };
        p.boostEl.srcObject = out.stream;
        p.boostEl.play().catch(() => {});
        this.applyOutput();
      }
      if (this.boostCtx?.state === 'suspended') this.boostCtx.resume().catch(() => {});
      p.boost!.gain.gain.value = volume;
      return true;
    } catch (err) {
      console.warn('[voz] ganho falhou', err);
      p.dropBoost();
      return false;
    }
  }

  setStreamVolume(sessionId: ID, volume: number) {
    ui((s) => ({ streamVolumes: { ...s.streamVolumes, [sessionId]: volume } }));
    this.applyVolumes();
  }

  private applyOutput() {
    const id = settings().outputDeviceId;
    const sink = id === 'default' ? '' : id;
    for (const p of this.peers.values()) {
      for (const el of [p.voiceEl, p.screenEl, p.radioEl, p.boostEl] as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })[]) {
        if (el.setSinkId && (el as any).sinkId !== sink) el.setSinkId(sink).catch(() => {});
      }
    }
  }

  setFocus(sessionId: ID | null) {
    ui({ focus: sessionId });
  }

  // -------------------------------------------------------------- rede ----
  private publish() {
    const s = state();
    if (!s.channelId) return;
    send({ op: 'voice.update', muted: s.muted, deafened: s.deafened, camera: s.camera, streaming: s.streaming });
  }

  /** Ligações empacadas: tenta outra rota e, se não der, recomeça do zero. */
  private watchdog() {
    if (!this.joinedConfirmed) return;
    const now = Date.now();
    for (const p of [...this.peers.values()]) {
      if (p.pc.connectionState === 'connected') continue;
      if (!p.since) p.since = now;
      const stuck = now - p.since;
      // Só o educado tenta outra rota: os dois juntos colidem e a busca para.
      if (p.polite && !p.iceRestarted && stuck > WATCH.iceRestart && p.pc.remoteDescription && p.pc.signalingState === 'stable') {
        p.iceRestarted = true;
        p.pc.restartIce();
      }
      const limit = (p.polite ? WATCH.reset : WATCH.resetLate) + Math.min(p.resets, WATCH.backoffCap) * WATCH.backoff;
      if (stuck > limit) this.resetPeer(p.sessionId, p.userId, true);
    }
  }

  /**
   * Joga fora a ligação com uma pessoa e começa outra, como se ela tivesse
   * saído e voltado. mine = fui eu que percebi (aviso o outro lado).
   */
  private resetPeer(sessionId: ID, userId: ID, mine: boolean) {
    const old = this.peers.get(sessionId);
    if (mine) {
      console.info('[voz] ligação empacada, recomeçando', sessionId);
      send({ op: 'rtc.reset', to: sessionId });
    }
    const { focus } = state();
    this.closePeer(sessionId);
    const p = this.ensurePeer(sessionId, userId);
    p.resets = (old?.resets ?? 0) + (mine ? 1 : 0);
    if (mine) p.resetAt = Date.now();
    ui((s) => ({ peerTries: { ...s.peerTries, [sessionId]: (s.peerTries[sessionId] ?? 0) + 1 }, ...(focus === sessionId ? { focus } : {}) }));
  }

  private async collectStats() {
    const rtts: number[] = [];
    let relay = false;
    for (const p of this.peers.values()) {
      if (p.pc.connectionState !== 'connected') continue;
      try {
        const report = await p.pc.getStats();
        let pairId: string | undefined;
        report.forEach((r: any) => {
          if (r.type === 'transport' && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
        });
        report.forEach((r: any) => {
          const selected = pairId ? r.id === pairId : r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded';
          if (r.type === 'candidate-pair' && selected) {
            if (typeof r.currentRoundTripTime === 'number') rtts.push(r.currentRoundTripTime * 1000);
            const local = report.get(r.localCandidateId) as any;
            if (local?.candidateType === 'relay') relay = true;
          }
        });
      } catch {}
    }
    ui({
      ping: rtts.length ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : null,
      route: rtts.length ? (relay ? 'relay' : 'direct') : null,
    });
  }

  // -------------------------------------------- eventos do servidor -------
  private onEvent(e: ServerEvent) {
    const mine = state().channelId;
    switch (e.t) {
      case 'ready':
        // Reconectou: o servidor esqueceu nossa voz. Recomeça a malha.
        if (mine && getStore().dms[mine] && !this.callAnswered) {
          // caí enquanto chamava: do outro lado já parou de tocar
          this.leave(true);
          toast('A conexão caiu e a ligação foi cancelada.', 'info');
        } else if (mine) {
          for (const id of [...this.peers.keys()]) this.closePeer(id);
          this.joinedConfirmed = false;
          ui({ status: 'connecting', peerTries: {} });
          send({ op: 'voice.join', channelId: mine });
        }
        break;
      case 'call.end':
        if (mine === e.threadId && e.reason !== 'answered') {
          const text = endText(e.reason, this.nameOf(getStore().dms[mine]?.userId));
          this.leave(true);
          if (text) toast(text, 'info');
        }
        break;
      case 'voice.state':
        this.onVoiceState(e.state);
        break;
      case 'voice.leave':
        if (this.peers.has(e.sessionId)) {
          this.closePeer(e.sessionId);
          this.forgetTries(e.sessionId);
          roomSound('leave', e.userId, state().serverId);
          announce(`${this.nameOf(e.userId)} saiu da ${getStore().channels[e.channelId] ? 'sala' : 'ligação'}.`, 'voice');
        }
        break;
      case 'voice.kicked':
        if (mine) {
          this.leave(false);
          toast(e.reason === 'moved' ? 'Você entrou na voz em outra janela.' : 'Você saiu do canal de voz.', 'info');
        }
        break;
      case 'rtc.signal':
        this.onSignal(e.from, e.fromUser, e.data);
        break;
      case 'voice.move': {
        // Alguém (dono/admin) me arrastou para outra sala: saio desta e entro na outra.
        if (!mine || mine === e.channelId) break;
        const s = getStore();
        const viewing = s.view.kind === 'server' && s.view.channelId === mine;
        void this.join(e.channelId);
        if (viewing) openChannel(e.channelId);
        if (e.by !== s.me?.id) {
          const who = roomName(s, e.by, 'Alguém');
          toast(`${who} te levou para ${s.channels[e.channelId]?.name ?? 'outra sala'}.`, 'info');
        }
        break;
      }
      case 'channel.delete':
        if (mine === e.channelId) this.leave(true);
        break;
    }
  }

  private onVoiceState(v: VoiceState) {
    const mine = state().channelId;
    const me = getStore().sessionId;
    if (!mine) return;
    if (v.sessionId === me) {
      if (v.channelId === mine && !this.joinedConfirmed) {
        this.joinedConfirmed = true;
        ui({ status: 'connected' });
        const room = getStore().channels[mine];
        const alone = !Object.values(getStore().voice).some((o) => o.channelId === mine && o.sessionId !== me);
        if (!alone) this.callAnswered = true;
        // ligando: quem toca é o "tuuu" de chamada (lib/calls.ts)
        if (room || !alone) roomSound('selfJoin', v.userId, state().serverId);
        announce(room ? `Você entrou na sala ${room.name}.` : alone ? 'Chamando.' : 'Você está na ligação.', 'voice');
        this.publish();
        for (const other of Object.values(getStore().voice)) {
          if (other.channelId === mine && other.sessionId !== me) this.ensurePeer(other.sessionId, other.userId);
        }
      }
      return;
    }
    if (!this.joinedConfirmed) return;
    if (v.channelId === mine) {
      this.callAnswered = true;
      if (!this.peers.has(v.sessionId)) {
        this.ensurePeer(v.sessionId, v.userId);
        roomSound('join', v.userId, state().serverId);
        announce(`${this.nameOf(v.userId)} entrou na ${v.serverId ? 'sala' : 'ligação'}.`, 'voice');
      }
    } else if (this.peers.has(v.sessionId)) {
      this.closePeer(v.sessionId);
      this.forgetTries(v.sessionId);
      roomSound('leave', v.userId, state().serverId);
      announce(`${this.nameOf(v.userId)} saiu da sala.`, 'voice');
    }
  }

  /** Nome para os avisos do leitor de tela. */
  private nameOf(userId: ID | undefined) {
    return roomName(getStore(), userId, 'Alguém');
  }
}

/** Por que a ligação parou, para quem estava nela. */
function endText(reason: CallEnd, name: string): string | null {
  switch (reason) {
    case 'declined':
      return `${name} não pode atender agora.`;
    case 'missed':
      return `${name} não atendeu.`;
    case 'cancelled':
      return `${name} desistiu da ligação.`;
    case 'offline':
      return `${name} está offline. Vai ver que você ligou quando voltar.`;
    case 'outdated':
      return `O app de ${name} ainda não recebe ligação. Peça para atualizar.`;
    case 'unavailable':
      return `Não deu para ligar para ${name} agora.`;
    case 'ended':
      return 'Ligação encerrada.';
    default:
      return null;
  }
}

export const voice = new VoiceEngine();

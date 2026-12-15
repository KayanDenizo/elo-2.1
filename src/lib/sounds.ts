// Sons de interface sintetizados na hora — nada de arquivo de áudio.
// Bipes curtos e secos, tipo rádio de estúdio, em vez do "plim" genérico.
// Entrar e sair da sala é um portal: um "vuuum" de ruído filtrado subindo
// (ou descendo) com um tom que treme por baixo.
import type { VoiceEffect } from '../../shared/protocol.ts';
import { settings } from './settings.ts';

let ctx: AudioContext | null = null;

function context() {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const sink = settings().outputDeviceId;
  const anyCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
  if (anyCtx.setSinkId && sink && anyCtx.sinkId !== (sink === 'default' ? '' : sink)) {
    anyCtx.setSinkId(sink === 'default' ? '' : sink).catch(() => {});
  }
  return ctx;
}

function blip(c: AudioContext, at: number, freq: number, dur: number, gain = 0.12, type: OscillatorType = 'sine') {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(c.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Portal: ruído passando por um filtro que varre de `from` a `to` Hz + um tom tremido. */
function whoosh(c: AudioContext, at: number, dur: number, from: number, to: number, gain = 0.14) {
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = c.createBufferSource();
  noise.buffer = buf;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 5;
  band.frequency.setValueAtTime(from, at);
  band.frequency.exponentialRampToValueAtTime(to, at + dur);
  const ng = c.createGain();
  ng.gain.setValueAtTime(0, at);
  ng.gain.linearRampToValueAtTime(gain, at + dur * 0.35);
  ng.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  noise.connect(band).connect(ng).connect(c.destination);
  noise.start(at);
  noise.stop(at + dur + 0.02);

  // o "tremido" do portal: um seno grave com vibrato rápido
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(from / 3, at);
  osc.frequency.exponentialRampToValueAtTime(to / 3, at + dur);
  const lfo = c.createOscillator();
  lfo.frequency.value = 13;
  const depth = c.createGain();
  depth.gain.value = Math.max(from, to) / 40;
  lfo.connect(depth).connect(osc.frequency);
  const og = c.createGain();
  og.gain.setValueAtTime(0, at);
  og.gain.linearRampToValueAtTime(gain * 0.45, at + dur * 0.3);
  og.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(og).connect(c.destination);
  osc.start(at);
  lfo.start(at);
  osc.stop(at + dur + 0.02);
  lfo.stop(at + dur + 0.02);
}

export type Sound = 'join' | 'leave' | 'selfJoin' | 'selfLeave' | 'mute' | 'unmute' | 'message' | 'mention' | 'live' | 'liveEnd' | 'portal' | RpsSound | ChessSound | SnakeSound;
/** Pedra, papel e tesoura. */
export type RpsSound = 'rpsInvite' | 'rpsPick' | 'rpsShake' | 'rpsWin' | 'rpsLose' | 'rpsDraw' | 'rpsChampion' | 'rpsDefeat';
export type ChessSound = 'chessMove' | 'chessCapture' | 'chessCheck' | 'chessMate' | 'chessEdit';
/** Enquanto o edit do xeque-mate roda na tela, ele é a trilha: a vinheta de vitória espera. */
export const editFx = { until: 0 };
export type SnakeSound = 'snakeEat' | 'snakeCrash';

/** Ruído branco (para whoosh, lâmina, poeira). */
function noise(c: AudioContext, dur: number) {
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

function env(c: AudioContext, at: number, attack: number, dur: number, peak: number) {
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  return g;
}

/** Mutar/desmutar com cara de rádio: o clique do botão, duas notas (descendo ao mutar,
 *  subindo ao voltar) e, ao mutar, o chiado curto de rádio desligando. */
function radioSwitch(c: AudioContext, t: number, on: boolean) {
  const click = noise(c, 0.02);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2500;
  click.connect(hp).connect(env(c, t, 0.001, 0.018, 0.16)).connect(c.destination);
  click.start(t);
  click.stop(t + 0.02);
  const [a, b] = on ? [523, 784] : [659, 440];
  blip(c, t + 0.025, a, 0.06, 0.07, 'sine');
  blip(c, t + 0.085, b, on ? 0.11 : 0.09, 0.07, 'sine');
  if (on) return;
  const hiss = noise(c, 0.09);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  bp.Q.value = 0.8;
  hiss.connect(bp).connect(env(c, t + 0.16, 0.005, 0.08, 0.035)).connect(c.destination);
  hiss.start(t + 0.16);
  hiss.stop(t + 0.25);
}

/** Sandevistan: o tempo "freia" (tom despencando), brilho metálico e uma batida. */
function sandevistan(c: AudioContext, t: number, out: boolean, big: boolean) {
  const k = big ? 1 : 0.6;
  const saw = c.createOscillator();
  saw.type = 'sawtooth';
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  const [f0, f1] = out ? [120, 900] : [900, 110];
  saw.frequency.setValueAtTime(f0, t);
  saw.frequency.exponentialRampToValueAtTime(f1, t + 0.5);
  lp.frequency.setValueAtTime(out ? 400 : 2600, t);
  lp.frequency.exponentialRampToValueAtTime(out ? 2600 : 380, t + 0.5);
  saw.connect(lp).connect(env(c, t, 0.02, 0.55, 0.07 * k)).connect(c.destination);
  saw.start(t);
  saw.stop(t + 0.6);
  for (const [i, f] of [1318.5, 1760, 2637].entries()) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const trem = c.createOscillator();
    trem.frequency.value = 17 + i * 3;
    const depth = c.createGain();
    depth.gain.value = 0.01 * k;
    const g = env(c, t + 0.04 + i * 0.03, 0.03, 0.6, 0.022 * k);
    trem.connect(depth).connect(g.gain);
    o.connect(g).connect(c.destination);
    o.start(t);
    trem.start(t);
    o.stop(t + 0.75);
    trem.stop(t + 0.75);
  }
  const thump = c.createOscillator();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(90, t + 0.42);
  thump.frequency.exponentialRampToValueAtTime(45, t + 0.62);
  thump.connect(env(c, t + 0.42, 0.008, 0.25, 0.22 * k)).connect(c.destination);
  thump.start(t + 0.42);
  thump.stop(t + 0.7);
}

/** Túnel pintado: o deslocamento de ar e o "bip-bip". */
function roadrunner(c: AudioContext, t: number, out: boolean, big: boolean) {
  const k = big ? 1 : 0.6;
  const dash = noise(c, 0.45);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 2.5;
  bp.frequency.setValueAtTime(out ? 700 : 3200, t);
  bp.frequency.exponentialRampToValueAtTime(out ? 3200 : 600, t + 0.4);
  dash.connect(bp).connect(env(c, t, 0.05, 0.42, 0.16 * k)).connect(c.destination);
  dash.start(t);
  dash.stop(t + 0.46);
  // bip-bip: dois toques curtos, o segundo um pouco mais grave (Doppler indo embora)
  const beeps = out ? [1180, 1010] : [1250, 1150];
  beeps.forEach((f, i) => {
    const at = t + (out ? 0.1 : 0.42) + i * 0.16;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(f, at);
    o.frequency.linearRampToValueAtTime(f * 0.94, at + 0.08);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;
    o.connect(lp).connect(env(c, at, 0.004, 0.09, 0.05 * k)).connect(c.destination);
    o.start(at);
    o.stop(at + 0.11);
  });
}

/** Corte dimensional: golpes de lâmina com zunido metálico e um estrondo grave. */
function vergil(c: AudioContext, t: number, out: boolean, big: boolean) {
  const k = big ? 1 : 0.6;
  const cuts = big ? [0, 0.09, 0.16, 0.22, 0.27] : [0, 0.1, 0.18];
  cuts.forEach((d, i) => {
    const at = t + d;
    const n = noise(c, 0.12);
    const hp = c.createBiquadFilter();
    hp.type = 'bandpass';
    hp.Q.value = 1.4;
    hp.frequency.setValueAtTime(9000 - i * 700, at);
    hp.frequency.exponentialRampToValueAtTime(2200, at + 0.08);
    n.connect(hp).connect(env(c, at, 0.003, 0.1, 0.13 * k)).connect(c.destination);
    n.start(at);
    n.stop(at + 0.12);
    for (const f of [2900 + i * 130, 4350 + i * 90]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(env(c, at + 0.01, 0.004, 0.45, 0.018 * k)).connect(c.destination);
      o.start(at);
      o.stop(at + 0.5);
    }
  });
  const boomAt = t + (out ? 0.42 : 0.36);
  const boom = c.createOscillator();
  boom.type = 'sine';
  boom.frequency.setValueAtTime(out ? 70 : 110, boomAt);
  boom.frequency.exponentialRampToValueAtTime(out ? 32 : 48, boomAt + 0.5);
  boom.connect(env(c, boomAt, 0.01, 0.6, 0.3 * k)).connect(c.destination);
  boom.start(boomAt);
  boom.stop(boomAt + 0.65);
}

/** Entrar/sair com efeito: cada efeito tem o seu som (o portal usa o whoosh de sempre). */
function effectSound(c: AudioContext, t: number, sound: Sound, effect: VoiceEffect) {
  const out = sound === 'leave' || sound === 'selfLeave';
  const big = sound === 'selfJoin' || sound === 'selfLeave';
  if (effect === 'sandevistan') sandevistan(c, t, out, big);
  else if (effect === 'roadrunner') roadrunner(c, t, out, big);
  else vergil(c, t, out, big);
}

/**
 * Ligação no privado. `in` = estão me ligando: um toque de telefone de campanha,
 * dois trinados e uma pausa. `out` = estou chamando: o "tuuu" da linha daqui
 * (425 Hz, um segundo a cada quatro). Toca até chamar a função devolvida.
 */
export function ringTone(kind: 'in' | 'out'): () => void {
  const c = context();
  const master = c.createGain();
  master.connect(c.destination);
  const tone = (at: number, freq: number, dur: number, peak: number, type: OscillatorType) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.015);
    g.gain.setValueAtTime(peak, at + dur - 0.03);
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + dur + 0.02);
  };
  const cycle = () => {
    const t = c.currentTime + 0.03;
    if (kind === 'out') return tone(t, 425, 1, 0.05, 'sine');
    for (const start of [0, 0.62]) {
      for (let i = 0; i < 8; i++) tone(t + start + i * 0.055, i % 2 ? 988 : 784, 0.06, 0.07, 'triangle');
    }
  };
  cycle();
  const timer = setInterval(cycle, kind === 'out' ? 4000 : 2600);
  return () => {
    clearInterval(timer);
    master.gain.setTargetAtTime(0, c.currentTime, 0.02);
    setTimeout(() => master.disconnect(), 1500);
  };
}

/**
 * A trilha do edit do xeque-mate (4,4 s, casada com o CSS em chess-room.css):
 * três pancadas graves nos cortes de câmera, uma subida de ruído antes da
 * terceira, um zumbido grave segurando o fim e a fita parando.
 */
function editTrack(c: AudioContext, t: number) {
  const out = c.createGain();
  out.gain.value = 0.9;
  out.connect(c.destination);
  const boom = (at: number, size: number) => {
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, at);
    osc.frequency.exponentialRampToValueAtTime(40, at + 0.45);
    osc.connect(env(c, at, 0.004, 0.75, 0.34 * size)).connect(out);
    osc.start(at);
    osc.stop(at + 0.8);
    const n = noise(c, 0.16);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    n.connect(lp).connect(env(c, at, 0.002, 0.14, 0.22 * size)).connect(out);
    n.start(at);
    n.stop(at + 0.17);
    blip(c, at, 1250, 0.018, 0.05 * size, 'square');
  };
  boom(t + 0.44, 0.8);
  boom(t + 1.05, 0.95);
  // subida antes da terceira
  const rise = noise(c, 0.62);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 3;
  bp.frequency.setValueAtTime(380, t + 1.05);
  bp.frequency.exponentialRampToValueAtTime(5200, t + 1.66);
  const rg = c.createGain();
  rg.gain.setValueAtTime(0, t + 1.05);
  rg.gain.linearRampToValueAtTime(0.11, t + 1.63);
  rg.gain.linearRampToValueAtTime(0, t + 1.67);
  rise.connect(bp).connect(rg).connect(out);
  rise.start(t + 1.05);
  rise.stop(t + 1.68);
  boom(t + 1.67, 1.2);
  // o zumbido grave que segura a imagem parada
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 260;
  const hum = c.createGain();
  hum.gain.setValueAtTime(0, t + 1.7);
  hum.gain.linearRampToValueAtTime(0.05, t + 2.1);
  hum.gain.setValueAtTime(0.05, t + 3.6);
  hum.gain.linearRampToValueAtTime(0, t + 4.0);
  lp.connect(hum).connect(out);
  for (const f of [55, 55.7, 82.4]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(lp);
    o.start(t + 1.7);
    o.stop(t + 4.05);
  }
  // a fita parando
  const stop = c.createOscillator();
  stop.type = 'triangle';
  stop.frequency.setValueAtTime(220, t + 3.85);
  stop.frequency.exponentialRampToValueAtTime(36, t + 4.3);
  stop.connect(env(c, t + 3.85, 0.01, 0.45, 0.07)).connect(out);
  stop.start(t + 3.85);
  stop.stop(t + 4.35);
}

export function play(sound: Sound, effect: VoiceEffect = 'portal') {
  const s = settings();
  if ((sound === 'join' || sound === 'leave' || sound === 'selfJoin' || sound === 'selfLeave') && !s.soundJoinLeave) return;
  if ((sound === 'message' || sound === 'mention') && !s.soundMessages) return;
  const c = context();
  const t = c.currentTime + 0.01;
  if (effect !== 'portal' && (sound === 'join' || sound === 'leave' || sound === 'selfJoin' || sound === 'selfLeave')) {
    return effectSound(c, t, sound, effect);
  }
  switch (sound) {
    case 'selfJoin':
      whoosh(c, t, 0.6, 260, 2600, 0.15);
      blip(c, t + 0.5, 784, 0.14, 0.07);
      break;
    case 'join':
      whoosh(c, t, 0.34, 420, 2200, 0.09);
      break;
    case 'leave':
      whoosh(c, t, 0.32, 2000, 380, 0.08);
      break;
    case 'selfLeave':
      whoosh(c, t, 0.5, 2400, 220, 0.13);
      break;
    case 'portal':
      whoosh(c, t, 1.1, 180, 3200, 0.17);
      whoosh(c, t + 0.9, 0.9, 3000, 200, 0.1);
      break;
    case 'mute':
      radioSwitch(c, t, false);
      break;
    case 'unmute':
      radioSwitch(c, t, true);
      break;
    case 'message':
      blip(c, t, 1175, 0.05, 0.05);
      blip(c, t + 0.045, 1568, 0.07, 0.04);
      break;
    // te chamaram: o "bip-bip" de chamada do rádio, subindo
    case 'mention':
      blip(c, t, 880, 0.06, 0.07, 'triangle');
      blip(c, t + 0.09, 1175, 0.06, 0.07, 'triangle');
      blip(c, t + 0.2, 1760, 0.14, 0.06, 'triangle');
      break;
    case 'live':
      blip(c, t, 440, 0.06, 0.1, 'square');
      blip(c, t + 0.08, 440, 0.06, 0.1, 'square');
      blip(c, t + 0.16, 880, 0.12, 0.08, 'square');
      break;
    case 'liveEnd':
      blip(c, t, 660, 0.06, 0.08, 'square');
      blip(c, t + 0.08, 330, 0.12, 0.08, 'square');
      break;
    case 'rpsInvite':
      blip(c, t, 523, 0.09, 0.09, 'triangle');
      blip(c, t + 0.1, 659, 0.09, 0.09, 'triangle');
      blip(c, t + 0.2, 784, 0.18, 0.1, 'triangle');
      break;
    case 'rpsPick':
      blip(c, t, 988, 0.05, 0.06, 'triangle');
      break;
    // "pedra… papel… tesoura!": três batidas do punho na palma (junto com o balanço da tela)
    case 'rpsShake':
      for (const i of [0, 1, 2]) {
        const at = t + 0.14 + i * 0.3;
        blip(c, at, 150 + i * 22, 0.11, 0.2, 'triangle');
        const n = noise(c, 0.05);
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 900;
        n.connect(bp).connect(env(c, at, 0.003, 0.05, 0.12)).connect(c.destination);
        n.start(at);
        n.stop(at + 0.06);
      }
      break;
    case 'rpsWin':
      blip(c, t, 659, 0.1, 0.1, 'triangle');
      blip(c, t + 0.09, 988, 0.2, 0.1, 'triangle');
      break;
    case 'rpsLose':
      blip(c, t, 392, 0.12, 0.1, 'triangle');
      blip(c, t + 0.11, 294, 0.24, 0.1, 'triangle');
      break;
    case 'rpsDraw':
      blip(c, t, 494, 0.08, 0.09, 'triangle');
      blip(c, t + 0.12, 494, 0.12, 0.09, 'triangle');
      break;
    case 'rpsChampion':
      [523, 659, 784, 1047].forEach((f, i) => blip(c, t + i * 0.1, f, i === 3 ? 0.5 : 0.12, 0.11, 'triangle'));
      blip(c, t + 0.3, 1568, 0.5, 0.04);
      break;
    case 'rpsDefeat':
      [392, 349, 311, 262].forEach((f, i) => blip(c, t + i * 0.14, f, i === 3 ? 0.5 : 0.16, 0.09, 'triangle'));
      break;
    case 'snakeEat':
      blip(c, t, 740, 0.04, 0.05, 'square');
      blip(c, t + 0.04, 1109, 0.06, 0.045, 'square');
      break;
    case 'snakeCrash':
      [330, 247, 165].forEach((f, i) => blip(c, t + i * 0.07, f, 0.08, 0.07, 'square'));
      break;
    // xadrez: a peça batendo na madeira (captura: duas batidas; xeque: um sininho por cima)
    case 'chessMove':
    case 'chessCapture':
    case 'chessCheck':
    case 'chessMate': {
      const knock = (at: number, freq: number, peak: number) => {
        blip(c, at, freq, 0.07, peak * 0.6, 'triangle');
        const n = noise(c, 0.04);
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800;
        bp.Q.value = 1.4;
        n.connect(bp).connect(env(c, at, 0.002, 0.035, peak)).connect(c.destination);
        n.start(at);
        n.stop(at + 0.045);
      };
      knock(t, 220, 0.16);
      if (sound === 'chessCapture') knock(t + 0.07, 180, 0.13);
      if (sound === 'chessMate') {
        // o lance, e o rei tombando: bate, quica e para
        knock(t + 0.5, 150, 0.2);
        knock(t + 0.66, 135, 0.1);
        knock(t + 0.75, 125, 0.05);
      }
      if (sound === 'chessCheck') blip(c, t + 0.06, 1319, 0.16, 0.05, 'sine');
      break;
    }
    case 'chessEdit':
      editTrack(c, t);
      break;
  }
}

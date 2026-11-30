// Sons de interface sintetizados na hora — nada de arquivo de áudio.
// Bipes curtos e secos, tipo rádio de estúdio, em vez do "plim" genérico.
// Entrar e sair da sala é um portal: um "vuuum" de ruído filtrado subindo
// (ou descendo) com um tom que treme por baixo.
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

export type Sound = 'join' | 'leave' | 'selfJoin' | 'selfLeave' | 'mute' | 'unmute' | 'message' | 'live' | 'liveEnd' | 'portal';

export function play(sound: Sound) {
  const s = settings();
  if ((sound === 'join' || sound === 'leave' || sound === 'selfJoin' || sound === 'selfLeave') && !s.soundJoinLeave) return;
  if (sound === 'message' && !s.soundMessages) return;
  const c = context();
  const t = c.currentTime + 0.01;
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
      blip(c, t, 330, 0.07, 0.1, 'triangle');
      break;
    case 'unmute':
      blip(c, t, 494, 0.07, 0.1, 'triangle');
      break;
    case 'message':
      blip(c, t, 1175, 0.05, 0.05);
      blip(c, t + 0.045, 1568, 0.07, 0.04);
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
  }
}

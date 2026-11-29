// Sons de interface sintetizados na hora — nada de arquivo de áudio.
// Bipes curtos e secos, tipo rádio de estúdio, em vez do "plim" genérico.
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

export type Sound = 'join' | 'leave' | 'selfJoin' | 'selfLeave' | 'mute' | 'unmute' | 'message' | 'live' | 'liveEnd';

export function play(sound: Sound) {
  const s = settings();
  if ((sound === 'join' || sound === 'leave' || sound === 'selfJoin' || sound === 'selfLeave') && !s.soundJoinLeave) return;
  if (sound === 'message' && !s.soundMessages) return;
  const c = context();
  const t = c.currentTime + 0.01;
  switch (sound) {
    case 'selfJoin':
      blip(c, t, 523, 0.09);
      blip(c, t + 0.07, 784, 0.14);
      break;
    case 'join':
      blip(c, t, 660, 0.08, 0.09);
      blip(c, t + 0.06, 880, 0.11, 0.09);
      break;
    case 'leave':
      blip(c, t, 740, 0.08, 0.09);
      blip(c, t + 0.06, 494, 0.13, 0.09);
      break;
    case 'selfLeave':
      blip(c, t, 587, 0.09);
      blip(c, t + 0.07, 392, 0.16);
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

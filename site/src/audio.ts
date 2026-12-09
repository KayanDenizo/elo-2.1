// ============================================================================
// Todo som do site é sintetizado aqui (Web Audio), nada de arquivo:
// chiado do dial, vinheta de cada estação, clique de mute, as músicas
// inventadas da rádio e a leitura do microfone para o teste na call.
// Nada toca antes de a pessoa ligar o som (botão no topo) ou dar play.
// ============================================================================

import type { StationSound } from './stations.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = false;
const subs = new Set<(on: boolean) => void>();

function ac() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.8 : 0;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return { c: ctx, out: master! };
}

export const sound = {
  get on() {
    return enabled;
  },
  set(on: boolean) {
    enabled = on;
    const { c, out } = ac();
    out.gain.setTargetAtTime(on ? 0.8 : 0, c.currentTime, 0.03);
    for (const f of subs) f(on);
  },
  subscribe(f: (on: boolean) => void) {
    subs.add(f);
    return () => subs.delete(f);
  },
};

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, dest?: AudioNode, glideTo?: number) {
  const { c, out } = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest ?? out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

function burst(at: number, dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 0.7, dest?: AudioNode) {
  const { c, out } = ac();
  const s = c.createBufferSource();
  s.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(dest ?? out);
  s.start(at, Math.random());
  s.stop(at + dur + 0.02);
}

// --------------------------------------------------------------- chiado
let staticGain: GainNode | null = null;
export function setStatic(amount: number) {
  if (!enabled && !staticGain) return;
  const { c, out } = ac();
  if (!staticGain) {
    const s = c.createBufferSource();
    s.buffer = noise(c);
    s.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.5;
    staticGain = c.createGain();
    staticGain.gain.value = 0;
    s.connect(bp).connect(staticGain).connect(out);
    s.start();
  }
  staticGain.gain.setTargetAtTime(enabled ? amount * 0.11 : 0, c.currentTime, 0.04);
}

// --------------------------------------------------------------- estações
export function stationSound(kind: StationSound) {
  if (!enabled) return;
  const { c, out } = ac();
  const t = c.currentTime + 0.03;
  switch (kind) {
    case 'main':
      tone(659.25, t, 0.5, 'triangle', 0.1);
      tone(987.77, t + 0.09, 0.7, 'triangle', 0.08);
      break;
    case 'echo': {
      const d = c.createDelay(1);
      d.delayTime.value = 0.21;
      const fb = c.createGain();
      fb.gain.value = 0.58;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      d.connect(lp).connect(fb).connect(d);
      lp.connect(out);
      tone(540, t, 0.13, 'sine', 0.13, d, 470);
      tone(540, t, 0.13, 'sine', 0.13, undefined, 470);
      setTimeout(() => d.disconnect(), 3000);
      break;
    }
    case 'crunch':
      for (let i = 0; i < 7; i++) burst(t + i * 0.16 + Math.random() * 0.05, 0.07, 0.22, 'highpass', 2200 + Math.random() * 1500, 0.9);
      break;
    case 'modem':
      for (let i = 0; i < 8; i++) tone(i % 2 ? 2100 : 1200, t + i * 0.11, 0.09, 'square', 0.025);
      break;
    case 'whisper': {
      for (let i = 0; i < 5; i++) burst(t + i * 0.19, 0.17, 0.07, 'bandpass', 3200 + (i % 2) * 900, 1.6);
      break;
    }
    case 'judge':
      tone(880, t, 0.08, 'sine', 0.1);
      tone(880, t + 0.32, 0.08, 'sine', 0.1);
      tone(880, t + 0.64, 0.08, 'sine', 0.1);
      tone(1318.5, t + 0.98, 0.6, 'triangle', 0.1);
      break;
  }
}

/** o mute da Sintonia: clique de botão de rádio, com chiadinho ao mutar */
export function radioClick(muting: boolean) {
  if (!enabled) return;
  const { c } = ac();
  const t = c.currentTime + 0.01;
  burst(t, 0.014, 0.5, 'highpass', 1900);
  tone(muting ? 170 : 250, t, 0.05, 'square', 0.04);
  if (muting) burst(t + 0.02, 0.2, 0.05, 'bandpass', 4200, 0.8);
}

export function blip(high = false) {
  if (!enabled) return;
  const { c } = ac();
  tone(high ? 1320 : 880, c.currentTime + 0.01, 0.12, 'triangle', 0.06);
}

// --------------------------------------------------------------- microfone
export interface Mic {
  level(): number;
  stop(): void;
}

export async function startMic(): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const { c } = ac();
  const src = c.createMediaStreamSource(stream);
  const an = c.createAnalyser();
  an.fftSize = 1024;
  src.connect(an); // só lê: não vai para a saída, ninguém se ouve
  const buf = new Float32Array(an.fftSize);
  return {
    level() {
      an.getFloatTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      return Math.min(1, Math.sqrt(s / buf.length) * 7);
    },
    stop() {
      for (const tr of stream.getTracks()) tr.stop();
      src.disconnect();
    },
  };
}

// --------------------------------------------------------------- rádio
export interface Song {
  title: string;
  artist: string;
  bpm: number;
  root: number; // nota MIDI
  chords: number[][];
  wave: OscillatorType;
}

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];

export function createDeck() {
  let song: Song | null = null;
  let timer = 0;
  let step = 0;
  let next = 0;
  let bus: GainNode | null = null;
  let anL: AnalyserNode | null = null;
  let anR: AnalyserNode | null = null;
  const bufL = new Float32Array(512);
  const bufR = new Float32Array(512);

  function ensure() {
    const { c, out } = ac();
    if (!bus) {
      bus = c.createGain();
      bus.gain.value = 0.55;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3200;
      const d = c.createDelay(1);
      d.delayTime.value = 0.33;
      const fb = c.createGain();
      fb.gain.value = 0.28;
      bus.connect(lp);
      lp.connect(out);
      lp.connect(d);
      d.connect(fb).connect(d);
      d.connect(out);
      const split = c.createChannelSplitter(2);
      anL = c.createAnalyser();
      anR = c.createAnalyser();
      anL.fftSize = anR.fftSize = 512;
      lp.connect(split);
      split.connect(anL, 0);
      split.connect(anR, 1);
    }
    return c;
  }

  function note(c: AudioContext, n: number, at: number, dur: number, vol: number, pan: number, type: OscillatorType) {
    const o = c.createOscillator();
    const g = c.createGain();
    const p = c.createStereoPanner();
    o.type = type;
    o.frequency.value = midi(n);
    p.pan.value = pan;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(p).connect(bus!);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  function schedule(c: AudioContext) {
    if (!song) return;
    const eighth = 60 / song.bpm / 2;
    while (next < c.currentTime + 0.15) {
      const bar = Math.floor(step / 8) % song.chords.length;
      const chord = song.chords[bar];
      const i = step % 8;
      const n = song.root + chord[ARP[i] % chord.length] + 12;
      note(c, n, next, eighth * 1.8, 0.06, i % 2 ? 0.45 : -0.45, song.wave);
      if (i === 0) note(c, song.root + chord[0] - 12, next, eighth * 7, 0.11, 0, 'sine');
      if (i === 0 || i === 4) {
        // bumbo
        const o = c.createOscillator();
        const g = c.createGain();
        o.frequency.setValueAtTime(130, next);
        o.frequency.exponentialRampToValueAtTime(42, next + 0.18);
        g.gain.setValueAtTime(0.32, next);
        g.gain.exponentialRampToValueAtTime(0.0001, next + 0.22);
        o.connect(g).connect(bus!);
        o.start(next);
        o.stop(next + 0.25);
      }
      if (i % 2 === 1) burst(next, 0.04, 0.05, 'highpass', 7000, 0.7, bus!);
      next += eighth;
      step++;
    }
  }

  const rms = (an: AnalyserNode | null, buf: Float32Array<ArrayBuffer>) => {
    if (!an) return 0;
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(s / buf.length) * 5);
  };

  return {
    play(s: Song) {
      const c = ensure();
      song = s;
      step = 0;
      next = c.currentTime + 0.06;
      clearInterval(timer);
      timer = window.setInterval(() => schedule(c), 25);
      schedule(c);
    },
    stop() {
      clearInterval(timer);
      song = null;
    },
    levels(): [number, number] {
      return [rms(anL, bufL), rms(anR, bufR)];
    },
  };
}

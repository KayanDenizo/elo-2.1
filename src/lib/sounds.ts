// Sons de interface sintetizados na hora — nada de arquivo de áudio.
// Bipes curtos e secos, tipo rádio de estúdio, em vez do "plim" genérico.
// Entrar e sair da sala é um portal: um "vuuum" de ruído filtrado subindo
// (ou descendo) com um tom que treme por baixo.
import type { VoiceEffect } from '../../shared/protocol.ts';
import { EDIT_MS, SHOT_MS, SHOTS } from './editTiming.ts';
import { loadMateMusic } from './mateMusic.ts';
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
  g.gain.value = 0;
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

export type Sound = 'join' | 'leave' | 'selfJoin' | 'selfLeave' | 'mute' | 'unmute' | 'message' | 'mention' | 'live' | 'liveEnd' | 'portal' | RpsSound | ChessSound | SnakeSound | RpgSound | 'curtain';
/** Modo RPG: entrar e sair da frequência proibida, e os dados rolando na mesa. */
export type RpgSound = 'rpgIn' | 'rpgOut' | 'dice' | 'diceCrit';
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
  // começa calado: o padrão do ganho é 1, e se o primeiro evento cair uma amostra
  // depois do começo do som, essa amostra sairia inteira (um estalo alto)
  g.gain.value = 0;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  return g;
}

/**
 * Modo RPG: o rádio passa do fim da escala e cai numa estação que não devia
 * existir. Chiado varrendo, o assobio de batimento despencando, um corte seco,
 * e no silêncio entra um zumbido grave (dois senos quase iguais, que "batem") e
 * um sino de partes desafinadas, de metal velho. Saindo (`on` = false): o sino
 * ao contrário não existe, então o zumbido escorrega, o chiado volta e a chave
 * estala numa estação comum, com o bipe limpo da portadora.
 */
function forbiddenBand(c: AudioContext, t: number, on: boolean) {
  const out = c.createGain();
  out.gain.value = 0.9;
  out.connect(c.destination);
  // chiado de sintonia: ruído num filtro que anda pela escala
  const hiss = noise(c, on ? 1.0 : 0.7);
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 2.2;
  const span = on ? 1.0 : 0.7;
  band.frequency.setValueAtTime(on ? 700 : 2600, t);
  band.frequency.exponentialRampToValueAtTime(on ? 2800 : 600, t + span * 0.55);
  band.frequency.exponentialRampToValueAtTime(on ? 1200 : 1800, t + span);
  const hg = c.createGain();
  hg.gain.value = 0;
  hg.gain.setValueAtTime(0, t);
  hg.gain.linearRampToValueAtTime(0.12, t + 0.08);
  // o sinal some e volta, como rádio mal sintonizado
  for (let i = 1; i < 7; i++) hg.gain.linearRampToValueAtTime(0.05 + ((i * 37) % 9) / 90, t + (span * i) / 7);
  hg.gain.linearRampToValueAtTime(0, t + span);
  hiss.connect(band).connect(hg).connect(out);
  hiss.start(t);
  hiss.stop(t + span + 0.02);
  // o assobio de batimento
  const whistle = c.createOscillator();
  whistle.type = 'sine';
  whistle.frequency.setValueAtTime(on ? 3400 : 260, t + 0.1);
  whistle.frequency.exponentialRampToValueAtTime(on ? 180 : 3000, t + span - 0.05);
  const wg = env(c, t + 0.1, 0.12, span - 0.1, 0.035);
  whistle.connect(wg).connect(out);
  whistle.start(t + 0.1);
  whistle.stop(t + span);

  if (!on) {
    // de volta ao normal: a chave estala e a portadora dá um bipe limpo
    blip(c, t + span + 0.02, 2600, 0.02, 0.08, 'square');
    blip(c, t + span + 0.12, 880, 0.18, 0.06, 'sine');
    return;
  }
  const at = t + span + 0.12;
  // zumbido grave que bate
  for (const [f, g] of [
    [55, 0.11],
    [55.7, 0.1],
    [110.4, 0.035],
  ] as const) {
    const o = c.createOscillator();
    o.type = f > 100 ? 'triangle' : 'sine';
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = 0;
    og.gain.setValueAtTime(0, at);
    og.gain.linearRampToValueAtTime(g, at + 0.5);
    og.gain.setValueAtTime(g, at + 1.4);
    og.gain.exponentialRampToValueAtTime(0.0001, at + 2.6);
    o.connect(og).connect(out);
    o.start(at);
    o.stop(at + 2.7);
  }
  // o sino: parciais fora da série harmônica, cada uma morrendo no seu tempo
  const bell = at + 0.42;
  for (const [f, g, d] of [
    [196, 0.07, 2.6],
    [471, 0.045, 1.9],
    [739, 0.03, 1.4],
    [1013, 0.02, 1.0],
    [1564, 0.012, 0.6],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(env(c, bell, 0.004, d, g)).connect(out);
    o.start(bell);
    o.stop(bell + d + 0.05);
  }
}

/** Dados rolando na madeira: batidinhas secas, cada vez mais perto uma da outra. */
/**
 * A abertura da 4.0: o veludo correndo no trilho (ruído grave que abre para
 * os dois lados), a agulha do rádio passando pelas estações e, quando ela
 * para, um acorde de órgão de rádio antigo, grave e sem pressa.
 */
function curtainOpen(c: AudioContext, t: number) {
  const out = c.createGain();
  out.gain.value = 0.85;
  out.connect(c.destination);
  // o pano: dois ruídos num passa-baixa que abre, um para cada lado
  for (const [pan, delay] of [[-0.7, 0], [0.7, 0.05]] as const) {
    const cloth = noise(c, 1.7);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(260, t + delay);
    lp.frequency.exponentialRampToValueAtTime(1500, t + delay + 0.6);
    lp.frequency.exponentialRampToValueAtTime(380, t + delay + 1.65);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t + delay);
    g.gain.linearRampToValueAtTime(0.16, t + delay + 0.25);
    g.gain.linearRampToValueAtTime(0.11, t + delay + 0.9);
    g.gain.linearRampToValueAtTime(0, t + delay + 1.65);
    const p = c.createStereoPanner();
    p.pan.setValueAtTime(0, t + delay);
    p.pan.linearRampToValueAtTime(pan, t + delay + 1.4);
    cloth.connect(lp).connect(g).connect(p).connect(out);
    cloth.start(t + delay);
  }
  // a agulha passando: três estações que somem rápido, o assobio caindo no zero
  const sweep = t + 1.05;
  for (let i = 0; i < 3; i++) blip(c, sweep + i * 0.16, 1400 - i * 260, 0.07, 0.025, 'square');
  const whistle = c.createOscillator();
  const wg = c.createGain();
  whistle.type = 'sine';
  whistle.frequency.setValueAtTime(2200, sweep);
  whistle.frequency.exponentialRampToValueAtTime(60, sweep + 0.62);
  wg.gain.setValueAtTime(0, sweep);
  wg.gain.linearRampToValueAtTime(0.035, sweep + 0.05);
  wg.gain.linearRampToValueAtTime(0, sweep + 0.62);
  whistle.connect(wg).connect(out);
  whistle.start(sweep);
  whistle.stop(sweep + 0.65);
  // achou: o acorde (lá maior com a nona), entrando devagar e indo embora sozinho
  const chord = sweep + 0.62;
  [220, 277.18, 329.63, 440, 493.88].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = i < 3 ? 'triangle' : 'sine';
    o.frequency.value = f;
    o.detune.value = (i % 2 ? 4 : -4);
    g.gain.setValueAtTime(0, chord);
    g.gain.linearRampToValueAtTime(0.045 - i * 0.005, chord + 0.18 + i * 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, chord + 2.4);
    o.connect(g).connect(out);
    o.start(chord);
    o.stop(chord + 2.5);
  });
}

function diceRattle(c: AudioContext, t: number, crit: boolean) {
  let at = t;
  let gap = 0.075;
  for (let i = 0; i < 7; i++) {
    const tick = noise(c, 0.03);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + ((i * 523) % 1400);
    bp.Q.value = 6;
    tick.connect(bp).connect(env(c, at, 0.001, 0.028, 0.16 * (1 - i * 0.09))).connect(c.destination);
    tick.start(at);
    tick.stop(at + 0.035);
    // o corpo da madeira
    blip(c, at, 210 + ((i * 71) % 90), 0.03, 0.05 * (1 - i * 0.1), 'triangle');
    at += gap;
    gap *= 0.78;
  }
  if (crit) {
    blip(c, at + 0.06, 784, 0.12, 0.06, 'triangle');
    blip(c, at + 0.16, 1175, 0.22, 0.05, 'triangle');
  }
}

/**
 * Mutar e desmutar são sintonizar e perder a estação.
 *
 * Desmutar (`on`): a chave do rádio estala, entra o chiado e o assobio de batimento
 * (aquele que desce de agudo para grave quando a agulha chega na estação). Ele
 * some no "zero", o chiado limpa e fica um instante do zumbido baixo da portadora.
 * Mutar: o contrário. O zumbido escorrega, o assobio sobe, o chiado cresce e a
 * chave corta tudo de uma vez, sem cauda.
 */
function radioSwitch(c: AudioContext, t: number, on: boolean) {
  const key = (at: number, peak: number) => {
    // o estalo da chave: um clique agudo e o corpo grave do plástico
    const click = noise(c, 0.018);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    click.connect(hp).connect(env(c, at, 0.0008, 0.014, peak)).connect(c.destination);
    click.start(at);
    click.stop(at + 0.02);
    const body = c.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(190, at);
    body.frequency.exponentialRampToValueAtTime(95, at + 0.035);
    body.connect(env(c, at, 0.001, 0.04, peak * 0.5)).connect(c.destination);
    body.start(at);
    body.stop(at + 0.05);
  };
  const dur = 0.17;
  const t0 = on ? t + 0.018 : t; // desmutar: a chave vem antes; mutar: depois
  // chiado de rádio entre estações, só na faixa da voz (de rádio de pilha)
  const hiss = noise(c, dur + 0.02);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(on ? 2600 : 1100, t0);
  bp.frequency.exponentialRampToValueAtTime(on ? 1100 : 2600, t0 + dur);
  const hg = c.createGain();
  hg.gain.value = 0;
  if (on) {
    hg.gain.setValueAtTime(0.0001, t0);
    hg.gain.linearRampToValueAtTime(0.05, t0 + 0.012);
    hg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  } else {
    hg.gain.setValueAtTime(0.0001, t0);
    hg.gain.exponentialRampToValueAtTime(0.04, t0 + dur - 0.004);
    hg.gain.linearRampToValueAtTime(0, t0 + dur);
  }
  hiss.connect(bp).connect(hg).connect(c.destination);
  hiss.start(t0);
  hiss.stop(t0 + dur + 0.02);
  // o assobio de batimento, mais o tremido de quem ainda não pegou o sinal
  const whistle = c.createOscillator();
  whistle.type = 'sine';
  const [f0, f1] = on ? [2300, 140] : [140, 2300];
  whistle.frequency.setValueAtTime(f0, t0);
  whistle.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.85);
  const wobble = c.createOscillator();
  wobble.frequency.value = 23;
  const depth = c.createGain();
  depth.gain.value = 35;
  wobble.connect(depth).connect(whistle.frequency);
  const wg = c.createGain();
  wg.gain.value = 0;
  wg.gain.setValueAtTime(0.0001, t0);
  wg.gain.linearRampToValueAtTime(0.022, t0 + dur * (on ? 0.15 : 0.5));
  wg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * (on ? 0.85 : 1));
  whistle.connect(wg).connect(c.destination);
  whistle.start(t0);
  wobble.start(t0);
  whistle.stop(t0 + dur + 0.02);
  wobble.stop(t0 + dur + 0.02);
  // a portadora: um zumbido grave e curto, que fica (desmutar) ou some (mutar)
  const hum = c.createOscillator();
  hum.type = 'triangle';
  hum.frequency.value = 120;
  const hu = c.createGain();
  hu.gain.value = 0;
  if (on) {
    hu.gain.setValueAtTime(0.0001, t0 + dur * 0.6);
    hu.gain.linearRampToValueAtTime(0.045, t0 + dur * 0.8);
    hu.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.12);
    hum.start(t0 + dur * 0.6);
    hum.stop(t0 + dur + 0.14);
  } else {
    hu.gain.setValueAtTime(0.04, t0);
    hu.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.5);
    hum.frequency.setValueAtTime(120, t0);
    hum.frequency.exponentialRampToValueAtTime(80, t0 + dur * 0.5);
    hum.start(t0);
    hum.stop(t0 + dur * 0.5 + 0.02);
  }
  hum.connect(hu).connect(c.destination);
  key(on ? t : t0 + dur + 0.004, on ? 0.13 : 0.11);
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

// ------------------------------------------------- o edit do xeque-mate ---
/** O que está tocando do edit agora: pular ou fechar o tabuleiro corta. */
let editStop: (() => void) | null = null;
export function stopEditTrack() {
  editStop?.();
  editStop = null;
}
/** Abaixa um ganho em 0,12 s e solta tudo (os osciladores param sozinhos depois). */
function fadeOut(c: AudioContext, g: GainNode) {
  const now = c.currentTime;
  g.gain.cancelScheduledValues(now);
  g.gain.setValueAtTime(g.gain.value, now);
  g.gain.linearRampToValueAtTime(0, now + 0.12);
  setTimeout(() => g.disconnect(), 250);
}

const HZ = { E1: 41.2, F1: 43.65, G1: 49, A1: 55, C2: 65.41, F3: 174.61, G3: 196, Gs3: 207.65, A3: 220, B3: 246.94, C4: 261.63, D4: 293.66, E4: 329.63, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, D6: 1174.66, E6: 1318.51 };

/**
 * A trilha original do edit (11,7 s, casada com components/voice/MateEdit.tsx;
 * o ritmo está em lib/editTiming.ts):
 *   0,65 s  o gráfico: batida a 150 bpm e notas subindo junto com as linhas;
 *   3,9 s   o corte: pancada grave e prato;
 *   3,9 s+  as cenas: lo-fi triste (acordes, piano, chiado de disco), um
 *           acorde para cada cena (Lá menor, Fá, Dó, Mi), e some no fim.
 */
/** Volume do edit: a trilha da Sintonia e a música do servidor ou da pessoa (que já vem alta, masterizada). */
const EDIT_VOLUME = 0.5;
const SONG_VOLUME = 0.35;

function editTrack(c: AudioContext, t: number) {
  const end = EDIT_MS / 1000;
  const out = c.createGain();
  out.gain.setValueAtTime(EDIT_VOLUME, t);
  out.gain.setValueAtTime(EDIT_VOLUME, t + end - 0.55);
  out.gain.linearRampToValueAtTime(0, t + end);
  out.connect(c.destination);
  editStop = () => fadeOut(c, out);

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
  };
  const kick = (at: number, gain: number) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, at);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.16);
    o.connect(env(c, at, 0.002, 0.3, gain)).connect(out);
    o.start(at);
    o.stop(at + 0.32);
  };
  const hat = (at: number, gain: number) => {
    const n = noise(c, 0.05);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    n.connect(hp).connect(env(c, at, 0.001, 0.045, gain)).connect(out);
    n.start(at);
    n.stop(at + 0.06);
  };
  const pluck = (at: number, f: number, gain: number) => {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, at);
    lp.frequency.exponentialRampToValueAtTime(700, at + 0.25);
    const g = env(c, at, 0.004, 0.34, gain);
    lp.connect(g).connect(out);
    for (const [type, mul] of [['sawtooth', 1], ['sine', 0.5]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      o.connect(lp);
      o.start(at);
      o.stop(at + 0.36);
    }
  };

  // ---- o mate e o gráfico
  boom(t + 0.02, 0.55);
  const A = t + 0.65;
  const beat = 0.4;
  for (let i = 0; i < 8; i++) kick(A + i * beat, 0.42);
  for (let i = 0; i < 16; i++) hat(A + (i * beat) / 2, i % 2 ? 0.06 : 0.035);
  const climb = [HZ.A3, HZ.C4, HZ.D4, HZ.E4, HZ.G4, HZ.A4, HZ.C5, HZ.D5, HZ.E5, HZ.G5, HZ.A5, HZ.C6, HZ.D6, HZ.E6];
  climb.forEach((f, i) => pluck(A + i * 0.2, f, 0.06));
  // o grave bombando junto com a batida
  for (let i = 0; i < 8; i++) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = HZ.A1;
    o.connect(env(c, A + i * beat + 0.03, 0.02, beat * 0.95, 0.15)).connect(out);
    o.start(A + i * beat + 0.03);
    o.stop(A + (i + 1) * beat + 0.05);
  }
  // a subida até o corte
  const rise = noise(c, 0.9);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 2.5;
  bp.frequency.setValueAtTime(400, t + 3.0);
  bp.frequency.exponentialRampToValueAtTime(6500, t + 3.88);
  const rg = c.createGain();
  rg.gain.setValueAtTime(0, t + 3.0);
  rg.gain.linearRampToValueAtTime(0.12, t + 3.86);
  rg.gain.linearRampToValueAtTime(0, t + 3.9);
  rise.connect(bp).connect(rg).connect(out);
  rise.start(t + 3.0);
  rise.stop(t + 3.9);

  // ---- o corte
  const B = t + 3.9;
  boom(B, 1.25);
  const crash = noise(c, 1.3);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 3500;
  crash.connect(hp).connect(env(c, B, 0.002, 1.25, 0.07)).connect(out);
  crash.start(B);
  crash.stop(B + 1.3);

  // ---- a frase: lo-fi abafado
  const lofi = c.createBiquadFilter();
  lofi.type = 'lowpass';
  lofi.frequency.value = 2300;
  lofi.connect(out);
  const pad = (at: number, dur: number, notes: number[]) => {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 850;
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.028, at + 0.35);
    g.gain.setValueAtTime(0.028, at + dur - 0.3);
    g.gain.linearRampToValueAtTime(0, at + dur + 0.25);
    lp.connect(g).connect(lofi);
    for (const f of notes) {
      for (const d of [0.997, 1.003]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f * d;
        o.connect(lp);
        o.start(at);
        o.stop(at + dur + 0.3);
      }
    }
  };
  const piano = (at: number, f: number, gain: number, dur = 1.5) => {
    const g = env(c, at, 0.005, dur, gain);
    g.connect(lofi);
    for (const [type, mul, k] of [['sine', 1, 1], ['triangle', 2, 0.28], ['sine', 3, 0.07]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      const kg = c.createGain();
      kg.gain.value = k;
      o.connect(kg).connect(g);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  };
  const sub = (at: number, dur: number, f: number) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.11, at + 0.2);
    g.gain.setValueAtTime(0.11, at + dur - 0.25);
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
  };
  // um acorde (e um grave) para cada cena; a última fica um pouco mais curta para sumir junto
  const shot = SHOT_MS / 1000;
  const chords: [number[], number][] = [
    [[HZ.A3, HZ.C4, HZ.E4], HZ.A1],
    [[HZ.F3, HZ.A3, HZ.C4, HZ.E4], HZ.F1],
    [[HZ.G3, HZ.C4, HZ.E4], HZ.C2],
    [[HZ.Gs3, HZ.B3, HZ.E4], HZ.E1],
  ];
  chords.forEach(([notes, bass], i) => {
    const last = i === chords.length - 1;
    pad(B + i * shot, last ? shot - 0.05 : shot, notes);
    sub(B + i * shot, last ? shot - 0.1 : shot, bass);
    if (i > 0) kick(B + i * shot, 0.28); // cada corte de câmera
  });
  const melody: [number, number][] = [
    [0.05, HZ.E5],
    [0.5, HZ.D5],
    [0.95, HZ.C5],
    [1.4, HZ.A4],
    [1.95, HZ.C5],
    [2.4, HZ.E5],
    [2.85, HZ.D5],
    [3.3, HZ.C5],
    [3.95, HZ.E5],
    [4.4, HZ.G5],
    [4.85, HZ.E5],
    [5.3, HZ.D5],
    [5.9, HZ.B4],
    [6.35, HZ.C5],
    [6.8, HZ.D5],
    [7.25, HZ.E5],
  ];
  for (const [dt, f] of melody) piano(B + dt, f, 0.075, dt > 7 ? 1.6 : 1.2);
  // o chiado do disco
  const len = Math.floor(c.sampleRate * SHOTS * shot);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() < 0.0007 ? Math.random() * 2 - 1 : 0) + (Math.random() * 2 - 1) * 0.012;
  const crackle = c.createBufferSource();
  crackle.buffer = buf;
  const chp = c.createBiquadFilter();
  chp.type = 'highpass';
  chp.frequency.value = 1500;
  const cg = c.createGain();
  cg.gain.value = 0.11;
  crackle.connect(chp).connect(cg).connect(out);
  crackle.start(B);
}

// --------------------------------------- a música do servidor ou da pessoa ---
/**
 * De onde vem a música do edit: a que a pessoa escolheu (fica no aparelho), a
 * que o dono do servidor escolheu (um trecho já recortado, `serverUrl`) ou
 * nenhuma, e aí toca a trilha da Sintonia.
 */
function mateSource(serverUrl?: string | null): { key: string; start: number; load: () => Promise<ArrayBuffer | null> } | null {
  const s = settings();
  if (s.mateMusic === 'minha' && s.mateMusicAt) {
    return { key: `minha:${s.mateMusicAt}`, start: s.mateMusicStart, load: async () => (await loadMateMusic())?.arrayBuffer() ?? null };
  }
  if (s.mateMusic === 'auto' && serverUrl) {
    return { key: serverUrl, start: 0, load: () => fetch(serverUrl).then((r) => (r.ok ? r.arrayBuffer() : null)) };
  }
  return null;
}
const decoding = new Map<string, Promise<AudioBuffer | null>>();
const decoded = new Map<string, AudioBuffer>();

/** Baixa e decodifica a música do edit antes da hora (uma vez por arquivo). Sem música: null. */
export function warmMateMusic(serverUrl?: string | null): Promise<AudioBuffer | null> {
  const src = mateSource(serverUrl);
  if (!src) return Promise.resolve(null);
  const done = decoded.get(src.key);
  if (done) return Promise.resolve(done);
  let job = decoding.get(src.key);
  if (!job) {
    job = src
      .load()
      .then((bytes) => (bytes ? context().decodeAudioData(bytes) : null))
      .catch(() => null)
      .then((buf) => {
        decoding.delete(src.key); // deu errado: tenta de novo na próxima
        if (buf) {
          decoded.set(src.key, buf);
          if (decoded.size > 3) decoded.delete(decoded.keys().next().value!);
        }
        return buf;
      });
    decoding.set(src.key, job);
  }
  return job;
}

/**
 * Toca a música durante o edit inteiro, de `start`; `late` pula o que já
 * passou. Trecho mais curto que o edit (o de 8 s, de antes da 3.18.1) some
 * devagar onde acaba.
 */
function customTrack(c: AudioContext, buf: AudioBuffer, start: number, late: number) {
  const t = c.currentTime + 0.01;
  const from = Math.min(Math.max(0, start + late), Math.max(0, buf.duration - 0.5));
  const left = Math.min(EDIT_MS / 1000 - late, buf.duration - from);
  if (left <= 0.3) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(SONG_VOLUME, t + 0.08);
  g.gain.setValueAtTime(SONG_VOLUME, t + Math.max(0.1, left - 0.55));
  g.gain.linearRampToValueAtTime(0, t + left);
  src.connect(g).connect(c.destination);
  src.start(t, from, left + 0.05);
  editStop = () => fadeOut(c, g);
}

/** Ouve a música de `start` em diante, pelo tempo do edit (escolhendo o trecho). */
export function playClip(buf: AudioBuffer, start: number) {
  stopEditTrack();
  customTrack(context(), buf, start, 0);
}

/** A trilha do edit: a música da pessoa ou do servidor, se tem; senão a da Sintonia. */
export function playMateEdit(serverUrl?: string | null) {
  stopEditTrack();
  const c = context();
  const src = mateSource(serverUrl);
  if (!src) return editTrack(c, c.currentTime + 0.01);
  const ready = decoded.get(src.key);
  if (ready) return customTrack(c, ready, src.start, 0);
  // ainda baixando: entra assim que der, já no ponto certo
  const asked = performance.now();
  let cancelled = false;
  editStop = () => (cancelled = true);
  warmMateMusic(serverUrl).then((buf) => {
    if (cancelled) return;
    if (buf) customTrack(c, buf, src.start, (performance.now() - asked) / 1000);
    else if (performance.now() - asked < 400) editTrack(c, c.currentTime + 0.01);
  });
}

// ------------------------------------------- sons enviados (servidor) ---
const fileBufs = new Map<string, AudioBuffer>();
const fileJobs = new Map<string, Promise<AudioBuffer | null>>();

/** Baixa e decodifica um som do servidor (guarda os últimos 48). */
export function loadSoundFile(url: string): Promise<AudioBuffer | null> {
  const done = fileBufs.get(url);
  if (done) return Promise.resolve(done);
  let job = fileJobs.get(url);
  if (!job) {
    job = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((bytes) => (bytes ? context().decodeAudioData(bytes) : null))
      .catch(() => null)
      .then((buf) => {
        fileJobs.delete(url);
        if (buf) {
          fileBufs.set(url, buf);
          if (fileBufs.size > 48) fileBufs.delete(fileBufs.keys().next().value!);
        }
        return buf;
      });
    fileJobs.set(url, job);
  }
  return job;
}

/** Quantos sons enviados estão tocando agora (para dar para parar todos). */
const playingFiles = new Set<AudioBufferSourceNode>();

/**
 * Toca um som enviado. Se ainda não baixou e demorar mais que `patience` ms,
 * desiste (um "entrou" que chega 3 s depois só confunde): 'late'. 'fail' = não
 * deu para baixar ou abrir.
 */
export async function playSoundFile(url: string, volume = 1, patience = 1500): Promise<'ok' | 'late' | 'fail'> {
  const asked = performance.now();
  const buf = await loadSoundFile(url);
  if (!buf) return 'fail';
  if (performance.now() - asked > patience) return 'late';
  const c = context();
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.value = Math.max(0, Math.min(1, volume));
  src.connect(g).connect(c.destination);
  src.onended = () => playingFiles.delete(src);
  playingFiles.add(src);
  src.start(c.currentTime + 0.01);
  return 'ok';
}

/** Para todos os efeitos sonoros que estão tocando. */
export function stopSoundFiles() {
  for (const src of playingFiles) {
    try {
      src.stop();
    } catch {}
  }
  playingFiles.clear();
}

/** Toca um AudioBuffer já aberto (a prévia antes de enviar). */
export function playBuffer(buf: AudioBuffer, start = 0, secs?: number) {
  stopSoundFiles();
  const c = context();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.onended = () => playingFiles.delete(src);
  playingFiles.add(src);
  src.start(c.currentTime + 0.01, start, secs);
}

/** Os sons de sala ligados nas configurações? */
export function soundAllowed(sound: Sound) {
  const s = settings();
  if ((sound === 'join' || sound === 'leave' || sound === 'selfJoin' || sound === 'selfLeave') && !s.soundJoinLeave) return false;
  if ((sound === 'message' || sound === 'mention') && !s.soundMessages) return false;
  return true;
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
    case 'rpgIn':
      forbiddenBand(c, t, true);
      break;
    case 'rpgOut':
      forbiddenBand(c, t, false);
      break;
    case 'curtain':
      curtainOpen(c, t);
      break;
    case 'dice':
    case 'diceCrit':
      diceRattle(c, t, sound === 'diceCrit');
      break;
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
      playMateEdit();
      break;
  }
}

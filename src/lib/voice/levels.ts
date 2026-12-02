// ============================================================================
// Medidores de nível — um AnalyserNode por fonte (meu mic, a voz de cada
// pessoa, o som da transmissão). Os componentes de VU leem daqui por
// assinatura e mexem no DOM direto: nada de re-render do React 20x por segundo.
// ============================================================================

let ctx: AudioContext | null = null;
const meters = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; buf: Float32Array<ArrayBuffer> }>();
const levels = new Map<string, number>();
const subs = new Map<string, Set<(level: number) => void>>();
let timer: ReturnType<typeof setInterval> | null = null;

function context() {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'playback' });
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** dBFS → 0..1, com piso em −60 dB (abaixo disso é silêncio para a gente). */
function normalize(rms: number) {
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

function tick() {
  for (const [key, m] of meters) {
    m.analyser.getFloatTimeDomainData(m.buf);
    let sum = 0;
    for (let i = 0; i < m.buf.length; i++) sum += m.buf[i] * m.buf[i];
    const target = normalize(Math.sqrt(sum / m.buf.length));
    // Sobe rápido, desce devagar — é assim que um VU de verdade se comporta.
    const prev = levels.get(key) ?? 0;
    const next = target > prev ? target : prev * 0.82 + target * 0.18;
    levels.set(key, next);
    const set = subs.get(key);
    if (set) for (const fn of set) fn(next);
  }
}

export function meter(key: string, stream: MediaStream | null) {
  unmeter(key);
  if (!stream || !stream.getAudioTracks().length) return;
  const c = context();
  const source = c.createMediaStreamSource(stream);
  const analyser = c.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  meters.set(key, { analyser, source, buf: new Float32Array(new ArrayBuffer(analyser.fftSize * 4)) });
  if (!timer) timer = setInterval(tick, 50);
}

export function unmeter(key: string) {
  const m = meters.get(key);
  if (!m) return;
  try {
    m.source.disconnect();
  } catch {}
  meters.delete(key);
  levels.set(key, 0);
  subs.get(key)?.forEach((fn) => fn(0));
  if (!meters.size && timer) {
    clearInterval(timer);
    timer = null;
  }
}

/**
 * Nível vindo de fora (a janela da sobreposição recebe os níveis prontos da
 * página principal, sem áudio nenhum): grava e avisa quem assina.
 */
export function pushLevel(key: string, level: number) {
  levels.set(key, level);
  const set = subs.get(key);
  if (set) for (const fn of set) fn(level);
}

export function levelOf(key: string) {
  return levels.get(key) ?? 0;
}

export function subscribeLevel(key: string, fn: (level: number) => void) {
  let set = subs.get(key);
  if (!set) subs.set(key, (set = new Set()));
  set.add(fn);
  fn(levels.get(key) ?? 0);
  return () => {
    set!.delete(fn);
  };
}

/** Limiar acima do qual a pessoa "está falando" (para o anel verde). */
export const SPEAKING_THRESHOLD = 0.32;

// ============================================================================
// Supressão de ruído por IA no microfone — o "Krisp" da Sintonia.
//
// O filtro padrão do navegador (noiseSuppression do getUserMedia) só pega
// ruído constante: ventilador, chiado. Teclado mecânico, gente falando no
// fundo, cachorro latindo passam. Aqui roda uma rede neural pequena dentro de
// um AudioWorklet (WebAssembly), quadro a quadro, no próprio PC:
//
//   mic ──▶ [rede neural] ──▶ ganho ──▶ portão (sensibilidade) ──▶ chamada
//
// Dois modelos possíveis, os dois a 48 kHz. Medidos com voz + teclado +
// ventilador + conversa ao fundo (voz 3 dB acima do ruído), 9 s de áudio:
//
//              ruído nas pausas   voz (SI-SDR)   atraso   CPU
//   rnnoise        −20 dB            8,0 dB       21 ms   0,13 s
//   gtcrn          −24 dB            4,3 dB       32 ms   0,34 s
//   (entrada)                        3,1 dB
//
// A GTCRN tira um pouco mais de ruído, mas estraga mais a voz (trabalha em
// 16 kHz por dentro e corta os agudos) e custa 3× mais. O RNNoise ganha — e o
// que sobra nas pausas o portão de sensibilidade zera.
// O áudio nunca sai do PC para ser processado.
// ============================================================================

import { GtcrnWorkletNode, loadGtcrn, loadRnnoise, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor';
import gtcrnWasm from '@sapphi-red/web-noise-suppressor/gtcrn.wasm?url';
import gtcrnWorklet from '@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url';
import rnnoiseWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import rnnoiseWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';

export type DenoiseModel = 'gtcrn' | 'rnnoise';

/** Modelo usado no modo "Forte (IA)" — ver a tabela acima. */
export const AI_MODEL: DenoiseModel = 'rnnoise';

/** Os modelos só funcionam a 48 kHz: o AudioContext do mic tem que nascer assim. */
export const DENOISE_SAMPLE_RATE = 48000;

const binaries = new Map<DenoiseModel, Promise<ArrayBuffer>>();

function binary(model: DenoiseModel) {
  let p = binaries.get(model);
  if (!p) {
    p = model === 'gtcrn' ? loadGtcrn({ url: gtcrnWasm }) : loadRnnoise({ url: rnnoiseWasm, simdUrl: rnnoiseSimdWasm });
    // Se falhar (rede, CSP), não guarda a promessa quebrada: tenta de novo na próxima.
    p.catch(() => binaries.delete(model));
    binaries.set(model, p);
  }
  return p;
}

export interface Denoiser {
  node: AudioNode;
  destroy(): void;
}

/** Cria o nó de supressão dentro deste AudioContext (que precisa estar a 48 kHz). */
export async function createDenoiser(ctx: BaseAudioContext, model: DenoiseModel = AI_MODEL): Promise<Denoiser> {
  if (ctx.sampleRate !== DENOISE_SAMPLE_RATE) throw new Error(`supressão precisa de 48 kHz (está em ${ctx.sampleRate})`);
  const wasmBinary = await binary(model);
  await ctx.audioWorklet.addModule(model === 'gtcrn' ? gtcrnWorklet : rnnoiseWorklet);
  const node =
    model === 'gtcrn'
      ? new GtcrnWorkletNode(ctx as AudioContext, { maxChannels: 1, wasmBinary })
      : new RnnoiseWorkletNode(ctx as AudioContext, { maxChannels: 1, wasmBinary });
  return {
    node,
    destroy() {
      try {
        node.disconnect();
      } catch {}
      node.destroy();
    },
  };
}

/** Já baixa e compila o modelo em segundo plano, para entrar na call sem esperar. */
export function preloadDenoiser(model: DenoiseModel = AI_MODEL) {
  binary(model).catch(() => {});
}

// ------------------------------------------------------------ medição -----
/**
 * Passa um áudio (mono, 48 kHz) pelo modelo num OfflineAudioContext — mais
 * rápido que tempo real — e devolve o resultado e quanto tempo levou.
 * Só existe no modo de desenvolvimento, para comparar os modelos.
 */
export async function denoiseOffline(model: DenoiseModel, input: Float32Array<ArrayBuffer>) {
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: input.length + Math.round(0.25 * DENOISE_SAMPLE_RATE), sampleRate: DENOISE_SAMPLE_RATE });
  const buf = ctx.createBuffer(1, input.length, DENOISE_SAMPLE_RATE);
  buf.copyToChannel(input, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const d = await createDenoiser(ctx, model);
  src.connect(d.node).connect(ctx.destination);
  // O worklet compila o WebAssembly de forma assíncrona e devolve silêncio até
  // ficar pronto. Pausa logo no começo, dá tempo de carregar, e só então mede.
  const warmup = 0.25;
  src.start(warmup);
  ctx.suspend(128 / DENOISE_SAMPLE_RATE).then(() => setTimeout(() => ctx.resume(), 600));
  let t0 = 0;
  ctx.suspend(warmup).then(() => {
    t0 = performance.now();
    ctx.resume();
  });
  const rendered = await ctx.startRendering();
  const ms = performance.now() - t0;
  const out = rendered.getChannelData(0).subarray(Math.round(warmup * DENOISE_SAMPLE_RATE));
  d.destroy();
  return { output: out, ms, seconds: input.length / DENOISE_SAMPLE_RATE };
}

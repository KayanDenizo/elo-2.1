// ============================================================================
// Áudio capturado pelo helper nativo do Windows.
//
//   helper (.exe) ──stdout PCM──▶ main.cjs ──IPC──▶ aqui ──▶ AudioWorklet
//        ──▶ MediaStreamDestination ──▶ trilha de áudio enviada na chamada
//
// Duas capturas independentes usam isto:
//   · a da transmissão (o jogo, ou o PC menos o Elo);
//   · a da rádio, quando a pessoa é o DJ (só o app do Spotify).
//
// O resultado é uma MediaStreamTrack comum: o WebRTC não sabe (nem precisa
// saber) que ela veio de um processo específico.
// ============================================================================

import workletUrl from './stream-worklet.js?url';

export interface AppAudioHandle {
  track: MediaStreamTrack;
  mode: 'include' | 'exclude';
  setGain(gain: number): void;
  stop(): void;
}

interface CaptureBridge {
  start(): Promise<EloAppAudioStart>;
  stop(): void;
  onChunk(callback: (chunk: Uint8Array) => void): () => void;
  onEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  explain(reason?: string): string;
  fallbackMode: 'include' | 'exclude';
}

async function captureToTrack(b: CaptureBridge, gain: number, onEnded: (reason?: string) => void): Promise<AppAudioHandle> {
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule(workletUrl);
  const node = new AudioWorkletNode(ctx, 'elo-stream-audio', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 2;
  node.connect(dest);
  node.port.postMessage({ gain });

  let format: 'f32' | 's16' = 'f32';
  const unsubChunk = b.onChunk((chunk) => {
    // O IPC entrega Uint8Array; o worklet quer Float32 intercalado (L R L R…).
    let samples: Float32Array<ArrayBuffer>;
    if (format === 'f32') {
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      samples = new Float32Array(copy.buffer);
    } else {
      const src = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.byteLength >> 1);
      samples = new Float32Array(src.length);
      for (let i = 0; i < src.length; i++) samples[i] = src[i] / 32768;
    }
    node.port.postMessage(samples, [samples.buffer]);
  });

  let stopped = false;
  const unsubEnd = b.onEnded((info) => {
    if (!stopped) onEnded(info.reason);
  });

  const res = await b.start();
  if (!res.ok) {
    unsubChunk();
    unsubEnd();
    ctx.close();
    throw new Error(b.explain(res.reason));
  }
  format = res.format || 'f32';

  const track = dest.stream.getAudioTracks()[0];
  track.contentHint = 'music'; // sem processamento de voz em cima de música/jogo

  return {
    track,
    mode: res.mode || b.fallbackMode,
    setGain: (g) => node.port.postMessage({ gain: g }),
    stop() {
      if (stopped) return;
      stopped = true;
      unsubChunk();
      unsubEnd();
      b.stop();
      track.stop();
      ctx.close().catch(() => {});
    },
  };
}

/** Som da transmissão: só o app da janela escolhida, ou o PC inteiro menos o Elo. */
export async function startAppAudio(
  sourceId: string,
  mode: 'app' | 'system',
  gain: number,
  onEnded: (reason?: string) => void,
): Promise<AppAudioHandle> {
  const bridge = window.eloDesktop;
  if (!bridge) throw new Error('Só no app instalado.');
  return captureToTrack(
    {
      start: () => bridge.startAppAudio(sourceId, mode),
      stop: () => void bridge.stopAppAudio(),
      onChunk: (cb) => bridge.onAppAudioChunk(cb),
      onEnded: (cb) => bridge.onAppAudioEnded(cb),
      explain,
      fallbackMode: mode === 'app' ? 'include' : 'exclude',
    },
    gain,
    onEnded,
  );
}

/** Som da rádio, para quem é o DJ: só o app do Spotify deste PC. */
export async function startSpotifyAudio(onEnded: (reason?: string) => void): Promise<AppAudioHandle> {
  const bridge = window.eloDesktop;
  if (!bridge?.startRadioAudio) throw new Error('Ser o DJ funciona no app desktop da Sintonia (Windows).');
  return captureToTrack(
    {
      start: () => bridge.startRadioAudio(),
      stop: () => void bridge.stopRadioAudio(),
      onChunk: (cb) => bridge.onRadioAudioChunk(cb),
      onEnded: (cb) => bridge.onRadioAudioEnded(cb),
      explain: (reason) =>
        reason === 'not-running'
          ? 'Abra o app do Spotify neste PC para ser o DJ (o site no navegador não serve).'
          : explain(reason),
      fallbackMode: 'include',
    },
    1,
    onEnded,
  );
}

function explain(reason?: string) {
  if (!reason) return 'Não deu para capturar o som.';
  if (reason === 'unsupported') return 'Captura de som por app precisa do Windows 10 (versão 2004) ou mais novo.';
  if (reason.startsWith('activate')) return 'O Windows recusou capturar o som desse app. Tente "PC inteiro, menos a chamada".';
  return `Não deu para capturar o som (${reason}).`;
}

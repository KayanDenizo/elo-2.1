// ============================================================================
// Áudio da transmissão capturado pelo helper nativo do Windows.
//
//   helper (.exe) ──stdout PCM──▶ main.cjs ──IPC──▶ aqui ──▶ AudioWorklet
//        ──▶ MediaStreamDestination ──▶ trilha de áudio enviada na transmissão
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

export async function startAppAudio(
  sourceId: string,
  mode: 'app' | 'system',
  gain: number,
  onEnded: (reason?: string) => void,
): Promise<AppAudioHandle> {
  const bridge = window.eloDesktop;
  if (!bridge) throw new Error('Só no app instalado.');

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
  const unsubChunk = bridge.onAppAudioChunk((chunk) => {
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
  const unsubEnd = bridge.onAppAudioEnded((info) => {
    if (!stopped) onEnded(info.reason);
  });

  const res = await bridge.startAppAudio(sourceId, mode);
  if (!res.ok) {
    unsubChunk();
    unsubEnd();
    ctx.close();
    throw new Error(explain(res.reason));
  }
  format = res.format || 'f32';

  const track = dest.stream.getAudioTracks()[0];
  track.contentHint = 'music'; // sem processamento de voz em cima de música/jogo

  return {
    track,
    mode: res.mode || (mode === 'app' ? 'include' : 'exclude'),
    setGain: (g) => node.port.postMessage({ gain: g }),
    stop() {
      if (stopped) return;
      stopped = true;
      unsubChunk();
      unsubEnd();
      bridge.stopAppAudio();
      track.stop();
      ctx.close().catch(() => {});
    },
  };
}

function explain(reason?: string) {
  if (!reason) return 'Não deu para capturar o som.';
  if (reason === 'unsupported') return 'Captura de som por app precisa do Windows 10 (versão 2004) ou mais novo.';
  if (reason.startsWith('activate')) return 'O Windows recusou capturar o som desse app. Tente "PC inteiro, menos a chamada".';
  return `Não deu para capturar o som (${reason}).`;
}

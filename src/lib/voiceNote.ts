// Recado de voz: grava do microfone escolhido nas configurações, mostra o nível
// enquanto grava e, ao enviar, manda o áudio (Opus, ou AAC no iPhone) com a
// duração e a forma da onda já prontas. Uma gravação por vez no app todo.
import { create } from 'zustand';
import { LIMITS, type ID } from '../../shared/protocol.ts';
import { sendMessage } from './actions.ts';
import { apiUpload } from './api.ts';
import type { Attachment } from '../../shared/protocol.ts';
import { settings } from './settings.ts';
import { get, setReplying, toast } from './store.ts';

type Phase = 'idle' | 'asking' | 'recording' | 'sending';
export const useRecorder = create<{ phase: Phase; channelId: ID | null; startedAt: number; levels: number[] }>(() => ({
  phase: 'idle',
  channelId: null,
  startedAt: 0,
  levels: [],
}));

/** Quantas barrinhas aparecem enquanto grava (as mais novas à direita). */
export const LIVE_BARS = 36;

let rec: {
  stream: MediaStream;
  recorder: MediaRecorder;
  ctx: AudioContext;
  chunks: Blob[];
  all: number[];
  tick: ReturnType<typeof setInterval>;
  stop: ReturnType<typeof setTimeout>;
} | null = null;

const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];

export async function startVoiceNote(channelId: ID) {
  if (useRecorder.getState().phase !== 'idle') return;
  if (typeof MediaRecorder === 'undefined') return toast('Este aparelho não grava áudio por aqui.', 'error');
  useRecorder.setState({ phase: 'asking', channelId, levels: [] });
  let stream: MediaStream;
  try {
    const id = settings().inputDeviceId;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...(id && id !== 'default' ? { deviceId: { ideal: id } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    useRecorder.setState({ phase: 'idle', channelId: null });
    return toast('Sem acesso ao microfone. Libere o microfone para a Sintonia e tente de novo.', 'error');
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const all: number[] = [];
  const tick = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    // nível em 0–1, com curva para a fala aparecer bem
    const level = Math.min(1, Math.sqrt(Math.sqrt(sum / buf.length)) * 1.6);
    all.push(level);
    useRecorder.setState((s) => ({ levels: [...s.levels, level].slice(-LIVE_BARS) }));
  }, 80);
  // passou do limite: manda o que gravou
  const stop = setTimeout(() => void finishVoiceNote(), LIMITS.voiceSeconds * 1000);
  rec = { stream, recorder, ctx, chunks, all, tick, stop };
  recorder.start(250);
  useRecorder.setState({ phase: 'recording', startedAt: Date.now() });
}

function release() {
  if (!rec) return;
  clearInterval(rec.tick);
  clearTimeout(rec.stop);
  for (const t of rec.stream.getTracks()) t.stop();
  void rec.ctx.close().catch(() => {});
  rec = null;
}

export function cancelVoiceNote() {
  if (rec?.recorder.state === 'recording') rec.recorder.stop();
  release();
  useRecorder.setState({ phase: 'idle', channelId: null, levels: [] });
}

/** A forma da onda: o mais alto de cada pedaço, de 0 a 255, em base64. */
function peaksOf(levels: number[]) {
  const n = LIMITS.voicePeaks;
  const out = new Uint8Array(n);
  const top = Math.max(0.05, ...levels);
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * levels.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / n));
    out[i] = Math.round((Math.max(0, ...levels.slice(from, to)) / top) * 255);
  }
  return btoa(String.fromCharCode(...out));
}

export async function finishVoiceNote() {
  const s = useRecorder.getState();
  if (s.phase !== 'recording' || !rec || !s.channelId) return;
  const { recorder, chunks, all } = rec;
  const seconds = Math.min(LIMITS.voiceSeconds, (Date.now() - s.startedAt) / 1000);
  useRecorder.setState({ phase: 'sending' });
  const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.stop();
  await done;
  const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
  const peaks = peaksOf(all);
  release();
  const channelId = s.channelId;
  if (seconds < 0.6) {
    useRecorder.setState({ phase: 'idle', channelId: null, levels: [] });
    return toast('Segure um pouco mais: o recado ficou curto demais.', 'error');
  }
  try {
    const blob = new Blob(chunks, { type });
    const note = await apiUpload<Attachment>(`/uploads/voice?secs=${seconds.toFixed(2)}&peaks=${encodeURIComponent(peaks)}`, blob);
    const replying = get().replying[channelId] ?? null;
    if (replying) setReplying(channelId, null);
    useRecorder.setState({ phase: 'idle', channelId: null, levels: [] });
    await sendMessage(channelId, '', [note], undefined, replying);
  } catch (err: any) {
    useRecorder.setState({ phase: 'idle', channelId: null, levels: [] });
    toast(err.message || 'O recado não foi. Tente de novo.', 'error');
  }
}

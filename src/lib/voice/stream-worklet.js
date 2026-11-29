// ============================================================================
// AudioWorklet: recebe blocos de PCM do helper nativo (via IPC) e entrega
// áudio contínuo para o WebRTC.
//
// O relógio da placa de som (que o helper segue) e o do AudioContext nunca
// batem 100%. Então isto é um buffer elástico:
//   - começa a tocar quando tem ~30 ms guardados (evita picotar no início);
//   - se esvaziar, toca silêncio e espera encher de novo;
//   - se acumular mais de ~180 ms, joga fora o excesso (senão o atraso cresce).
// ============================================================================

const CAPACITY = 48000; // 1 s por canal
const START_AT = 1440; //  30 ms
const MAX_LAG = 8640; // 180 ms
const TRIM_TO = 2400; //  50 ms

class EloStreamAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(CAPACITY);
    this.right = new Float32Array(CAPACITY);
    this.read = 0;
    this.write = 0;
    this.size = 0;
    this.playing = false;
    this.gain = 1;
    this.port.onmessage = (e) => {
      const data = e.data;
      if (data && data.gain !== undefined) {
        this.gain = data.gain;
        return;
      }
      this.push(data);
    };
  }

  push(interleaved) {
    const frames = interleaved.length >> 1;
    for (let i = 0; i < frames; i++) {
      this.left[this.write] = interleaved[i * 2];
      this.right[this.write] = interleaved[i * 2 + 1];
      this.write = (this.write + 1) % CAPACITY;
      if (this.size < CAPACITY) this.size++;
      else this.read = (this.read + 1) % CAPACITY;
    }
    if (this.size > MAX_LAG) {
      const drop = this.size - TRIM_TO;
      this.read = (this.read + drop) % CAPACITY;
      this.size -= drop;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const l = out[0];
    const r = out[1] || out[0];
    const n = l.length;

    if (!this.playing && this.size >= START_AT) this.playing = true;
    if (!this.playing || this.size < n) {
      this.playing = false;
      l.fill(0);
      if (r !== l) r.fill(0);
      return true;
    }

    const g = this.gain;
    for (let i = 0; i < n; i++) {
      l[i] = this.left[this.read] * g;
      r[i] = this.right[this.read] * g;
      this.read = (this.read + 1) % CAPACITY;
    }
    this.size -= n;
    return true;
  }
}

registerProcessor('elo-stream-audio', EloStreamAudio);

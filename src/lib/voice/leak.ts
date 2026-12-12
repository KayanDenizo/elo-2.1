// ============================================================================
// Som do PC vazando para o microfone.
//
// O filtro de eco do navegador só conhece o que a PRÓPRIA Sintonia toca. Uma
// chamada em outro app, o jogo ou a música, quando vazam do fone para o
// microfone, passam inteiros — e abrem o portão como se fosse a pessoa falando.
//
// Existe um filtro que conhece TUDO o que o PC toca (echoCancellation: "all"),
// mas ele não serve para a voz: em fone fechado, com som alto, ele come pedaços
// de até 0,9 s da fala. Então ele vira só um ouvinte. O microfone é aberto duas
// vezes além da voz: cru, e com esse filtro. O que o filtro apaga por inteiro,
// por mais de um segundo, veio do PC; o que sobra depois dele é a pessoa.
//
// A voz enviada continua saindo do caminho de sempre, sem perder nada. Isto aqui
// só decide quando o portão NÃO deve abrir.
// ============================================================================

/** quanto o filtro precisa tirar, em dB, para o som ser considerado do PC */
const LEAK_DB = 9;
/** abaixo disso quase nada foi tirado: é a pessoa falando */
const VOICE_DB = 5;
/** o que sobra depois do filtro só é fala se passar do ruído do quarto por isto */
const ABOVE_NOISE_DB = 7;
/** tempo de vazamento até acreditar. O filtro erra a voz por até 0,9 s seguidos. */
const PROOF_MS = 1800;
/** sem vazamento por esse tempo, volta a confiar no microfone */
const FORGET_MS = 10 * 60_000;

const toDb = (power: number) => 10 * Math.log10(power + 1e-10);
const toPower = (db: number) => 10 ** (db / 10);

/** Volume de um dos microfones, com o ruído de fundo do quarto medido à parte. */
class Ear {
  power = 0;
  noise = -90;
  private started = false;

  hear(rms: number, dt: number) {
    this.power += (1 - Math.exp(-dt / 60)) * (rms * rms - this.power);
    const db = toDb(this.power);
    // o ruído é o que sobra nas pausas: desce logo, sobe bem devagar
    // começou no meio de uma fala: ela não pode virar "ruído do quarto"
    if (!this.started) this.noise = Math.min(db, -55);
    else if (db < this.noise) this.noise += (db - this.noise) * 0.3;
    else this.noise += Math.min(db - this.noise, (1.5 * dt) / 1000);
    this.started = true;
  }

  /** só o som, sem o ruído de fundo */
  get sound() {
    return Math.max(1e-10, this.power - 2 * toPower(this.noise));
  }
}

/** A decisão, sem nada de áudio: recebe os níveis e diz se é vazamento. */
export class LeakJudge {
  /** já ficou provado que o som do PC entra neste microfone */
  leaking: boolean;
  /** quanto tempo de vazamento foi visto, em ms */
  proof = 0;
  private raw = new Ear();
  private kept = new Ear();
  private seenAt: number;

  /** known: este microfone já vazava antes (a chamada reabriu o microfone, por exemplo) */
  constructor(known = false, now = 0) {
    this.leaking = known;
    this.seenAt = now;
  }

  /**
   * raw e kept: volume (RMS) do microfone cru e do que sobrou depois do filtro.
   * wants: o portão quer abrir. Devolve true se ele deve ficar fechado.
   */
  step(raw: number, kept: number, wants: boolean, now: number, dt: number): boolean {
    this.raw.hear(raw, dt);
    this.kept.hear(kept, dt);
    const removed = toDb(this.raw.sound) - toDb(this.kept.sound);
    const voice = removed < LEAK_DB && toDb(this.kept.power) - this.kept.noise >= ABOVE_NOISE_DB;

    if (wants) {
      if (removed >= LEAK_DB) this.proof = Math.min(PROOF_MS, this.proof + dt);
      else if (removed < VOICE_DB) this.proof = Math.max(0, this.proof - dt * 2);
      if (!voice && this.proof >= PROOF_MS) {
        this.leaking = true;
        this.seenAt = now;
      }
    }
    if (this.leaking && now - this.seenAt > FORGET_MS) this.leaking = false;
    return this.leaking && !voice;
  }
}

/** Os dois microfones que só escutam. Nada do que entra neles é enviado. */
export interface LeakEars {
  /** volume agora: [cru, o que sobrou do filtro] */
  levels(): [number, number];
  stop(): void;
}

/**
 * Abre os ouvintes no mesmo aparelho do microfone da chamada. Devolve null
 * quando o navegador não tem o filtro completo. A conferência vem antes de
 * abrir: no iPhone, um segundo pedido derruba o primeiro microfone.
 */
export async function openLeakEars(ctx: AudioContext, mic: MediaStream): Promise<LeakEars | null> {
  const track = mic.getAudioTracks()[0];
  // os tipos do TypeScript ainda só conhecem liga/desliga
  const modes = track?.getCapabilities?.().echoCancellation as unknown[] | undefined;
  if (!modes?.includes('all')) return null;

  const streams: MediaStream[] = [];
  const stop = () => streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  const ear = async (echo: false | 'all') => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: track.getSettings().deviceId! },
        echoCancellation: echo as boolean,
        // sem ajuste nenhum de volume: os dois precisam ser comparáveis
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    streams.push(stream);
    const got = stream.getAudioTracks()[0].getSettings().echoCancellation as unknown;
    if (got !== echo) throw new Error(`filtro de eco veio como ${got}`);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    return () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return Math.sqrt(sum / buf.length);
    };
  };

  try {
    const raw = await ear(false);
    const kept = await ear('all');
    return { levels: () => [raw(), kept()], stop };
  } catch (err) {
    console.warn('[voz] sem o filtro de som do PC', err);
    stop();
    return null;
  }
}

// ============================================================================
// Nitidez da transmissão.
//
// Sozinho, o navegador troca resolução por quadros: numa tela a 60 quadros ele
// começa em 480x270 e fica preso nisso mesmo com internet sobrando (medido:
// 12 s a 270p com 7 Mbps livres). Aqui ele é proibido de mexer na resolução
// ("maintain-resolution"), e quem escolhe o tamanho é esta escada, uma para
// cada pessoa que assiste:
//   - começa num tamanho que anda logo e sobe assim que a internet deixa;
//   - se a internet (ou o processador) não dá conta por uns segundos, desce um
//     tamanho, e espera um pouco antes de tentar subir de novo.
// ============================================================================

/** Por quanto dividir a largura e a altura. */
const SCALES = [1, 1.5, 2, 3];
/** Menor altura que ainda dá para ver alguma coisa. */
const MIN_HEIGHT = 360;
/** Bits por ponto da imagem, por quadro, para não virar mosaico. */
const BITS_PER_PIXEL = { motion: 0.028, detail: 0.02 };
/** Com isto quase toda internet começa bem. */
const START_BITRATE = 1_200_000;

export interface ScreenSample {
  /** tamanho da tela capturada */
  width: number;
  height: number;
  /** quanto o navegador acha que dá para mandar agora (bits por segundo) */
  target?: number;
  /** o navegador diz que o processador não está dando conta */
  cpu?: boolean;
}

export class ScreenLadder {
  scale: number;
  private readonly fps: number;
  private readonly bpp: number;
  private age = 0;
  private good = 0;
  private bad = 0;
  private hot = 0;
  /** segundos sem tentar subir */
  private hold = 0;

  constructor(width: number, height: number, fps: number) {
    this.fps = fps;
    this.bpp = fps >= 60 ? BITS_PER_PIXEL.motion : BITS_PER_PIXEL.detail;
    this.scale = this.best(width, height, START_BITRATE);
  }

  /** Uma olhada por segundo. Devolve a escala nova, ou null se fica como está. */
  tick({ width, height, target, cpu }: ScreenSample): number | null {
    if (!width || !height) return null;
    // navegador que não conta a taxa: manda inteiro, como sempre foi
    if (target === undefined) return this.move(1);
    this.age++;
    if (this.hold) this.hold--;

    this.hot = cpu ? this.hot + 1 : 0;
    if (this.hot >= 4) {
      this.hold = 45;
      return this.move(this.smaller(height));
    }

    const fits = this.best(width, height, target);
    this.bad = target < this.need(width, height, this.scale) * 0.65 ? this.bad + 1 : 0;
    if (this.bad >= 3) {
      this.hold = 10;
      return this.move(Math.max(fits, this.smaller(height)));
    }

    const better = this.best(width, height, target / 1.1);
    this.good = better < this.scale && !this.hold ? this.good + 1 : 0;
    if (this.good >= (this.age <= 8 ? 1 : 3)) return this.move(better);
    return null;
  }

  private need(w: number, h: number, scale: number) {
    return (w / scale) * (h / scale) * this.fps * this.bpp;
  }

  private allowed(h: number) {
    return SCALES.filter((s) => s === 1 || h / s >= MIN_HEIGHT);
  }

  /** A maior imagem que cabe nesta taxa (ou a menor permitida). */
  private best(w: number, h: number, bitrate: number) {
    const list = this.allowed(h);
    return list.find((s) => this.need(w, h, s) <= bitrate) ?? list[list.length - 1];
  }

  private smaller(h: number) {
    return this.allowed(h).find((s) => s > this.scale) ?? this.scale;
  }

  private move(scale: number): number | null {
    this.good = this.bad = this.hot = 0;
    if (scale === this.scale) return null;
    this.scale = scale;
    return scale;
  }
}

// Esta imagem se mexe? Olha só os bytes, sem decodificar nada — o app usa
// antes de enviar e o servidor confere de novo ao guardar no perfil.
//   GIF: mais de um bloco de controle de quadro (21 F9 04)
//   WebP: cabeçalho VP8X com o bit de animação
//   PNG: bloco acTL antes do primeiro IDAT (APNG)

export function isAnimatedImage(b: Uint8Array): boolean {
  if (b.length < 16) return false;
  // GIF
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    let frames = 0;
    for (let i = 13; i < b.length - 2; i++) {
      if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04 && ++frames > 1) return true;
    }
    return false;
  }
  // WebP
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    const vp8x = b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38 && b[15] === 0x58;
    return vp8x && b.length > 20 && (b[20] & 0x02) !== 0;
  }
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    let at = 8;
    while (at + 8 <= b.length) {
      const len = ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
      const type = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
      if (type === 'acTL') return true;
      if (type === 'IDAT') return false;
      at += 12 + len;
    }
  }
  return false;
}

// GIFs da busca: o app fala direto com o serviço de GIFs e a mensagem guarda só
// o endereço (a imagem nunca passa nem fica no servidor da Sintonia: é regra
// do serviço). Aqui fica o que os dois lados precisam conferir igual.

/** Só GIF vindo do serviço: ninguém usa isto para embutir uma imagem qualquer. */
const GIF_URL = /^https:\/\/static\d{0,2}\.klipy\.(?:com|co)\/[\w./%~-]{1,300}$/;

export const isGifUrl = (url: string) => GIF_URL.test(url);

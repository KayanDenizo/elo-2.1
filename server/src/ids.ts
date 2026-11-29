import { randomBytes, randomInt } from 'node:crypto';

// IDs ordenáveis por tempo: 9 caracteres de timestamp (base36) + 2 de
// sequência dentro do mesmo milissegundo + 6 aleatórios. Ordenar por id é
// ordenar por criação — é isso que deixa a paginação de mensagens trivial.
let lastMs = 0;
let seq = 0;

export function newId(): string {
  const now = Date.now();
  if (now === lastMs) seq = (seq + 1) % 1296;
  else {
    lastMs = now;
    seq = 0;
  }
  const time = now.toString(36).padStart(9, '0');
  const counter = seq.toString(36).padStart(2, '0');
  const rand = randomBytes(4).readUInt32BE(0).toString(36).padStart(7, '0').slice(0, 6);
  return time + counter + rand;
}

// Sem 0/O/1/I/L — código de convite é lido em voz alta e digitado à mão.
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newInviteCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return out;
}

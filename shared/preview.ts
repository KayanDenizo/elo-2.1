// O texto de uma mensagem numa notificação, igual no app aberto (notify.ts) e
// com ele fechado (server/src/push.ts).
import type { Message, ServerRole } from './protocol.ts';
import { decodeRoleMentions } from './perms.ts';

export function notePreview(m: Pick<Message, 'content' | 'gif' | 'attachments'>, roles: readonly Pick<ServerRole, 'id' | 'name'>[]): string {
  if (m.gif) return '🎞️ GIF';
  // surpresa é surpresa: o que está escondido no chat não aparece na tela bloqueada
  const text = decodeRoleMentions(m.content, roles).replace(/\|\|[\s\S]+?\|\|/g, '▒▒▒▒');
  const voice = m.attachments.find((a) => a.mime.startsWith('audio/'));
  if (!text && voice) return `🎤 recado de voz${voice.seconds ? ` (${Math.floor(voice.seconds / 60)}:${String(Math.round(voice.seconds % 60)).padStart(2, '0')})` : ''}`;
  return text.slice(0, 180) || (m.attachments.length ? '📷 imagem' : '');
}

// Mudar canais de lugar e levar gente de uma sala para outra. Arrastando (com
// mouse), pelo teclado, ou pelo menu de segurar (no celular).
import type { Channel, ChannelType, ID } from '../../shared/protocol.ts';
import { reorderChannels, reorderPins } from './actions.ts';
import { send } from './socket.ts';
import { channelsOf, get, openChannel, toast } from './store.ts';
import { voice } from './voice/engine.ts';

/** Seção da barra: texto (com as listas de tarefas), voz ou os fixados. */
export type Section = 'text' | 'voice' | 'pinned';
export const sectionOf = (type: ChannelType): 'text' | 'voice' => (type === 'voice' ? 'voice' : 'text');

/** Meus fixados deste servidor, na minha ordem. */
export function pinnedIn(serverId: ID) {
  const here = new Set(channelsOf(get(), serverId).map((c) => c.id));
  return get().pins.filter((id) => here.has(id));
}

/** Os canais da mesma seção, na ordem em que aparecem. */
export function siblings(channel: Pick<Channel, 'serverId'>, section: Section): ID[] {
  return section === 'pinned'
    ? pinnedIn(channel.serverId)
    : channelsOf(get(), channel.serverId)
        .filter((c) => sectionOf(c.type) === section)
        .map((c) => c.id);
}

/** Vai para o lugar `to` da seção: os fixados são só meus, os outros mudam para todo mundo. */
export function moveWithin(serverId: ID, section: Section, id: ID, to: number) {
  const list = siblings({ serverId }, section);
  if (!list.includes(id)) return;
  const ids = list.filter((x) => x !== id);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  if (ids.join() === list.join()) return;
  if (section !== 'pinned') {
    reorderChannels(serverId, section, ids).catch((err) => toast(err.message, 'error'));
    return;
  }
  // volta para os mesmos lugares da lista inteira: fixados de outros servidores não mexem
  const mine = new Set(list);
  let k = 0;
  reorderPins(get().pins.map((x) => (mine.has(x) ? ids[k++] : x)));
}

/** Um lugar para cima ou para baixo, pulando quem não está à vista na seção (os fixados saem dela). */
export function nudge(channel: Channel, section: Section, by: -1 | 1) {
  const list = siblings(channel, section);
  const seen = section === 'pinned' ? list : list.filter((id) => !get().pins.includes(id) || id === channel.id);
  const next = seen[seen.indexOf(channel.id) + by];
  if (next) moveWithin(channel.serverId, section, channel.id, list.indexOf(next));
}

/** Leva alguém (ou eu) para outra sala de voz do mesmo servidor. */
export function moveToRoom(who: { sessionId: ID; channelId: ID }, channelId: ID) {
  const s = get();
  if (who.sessionId === s.sessionId) {
    // Sou eu, nesta janela: é só trocar de sala (e a tela vem junto, se eu estava olhando a sala antiga).
    const viewing = s.view.kind === 'server' && s.view.channelId === who.channelId;
    voice.join(channelId);
    if (viewing) openChannel(channelId);
  } else {
    send({ op: 'voice.move', sessionId: who.sessionId, channelId });
  }
}

// Novidades no canal: quando o servidor sobe com uma versão de
// shared/releases.ts que ainda não foi anunciada no canal de novidades
// (UPDATES_CHANNEL), posta o que mudou com o perfil do dono do servidor
// daquele canal. Cada versão sai uma vez por canal (tabela release_posts).
import { LIMITS } from '../../shared/protocol.ts';
import { RELEASES, type Release } from '../../shared/releases.ts';
import type { Store } from './db.ts';
import type { Hub } from './hub.ts';

const KIND: Record<Release['items'][number]['kind'], string> = { new: 'Novo', better: 'Melhorou', fix: 'Consertado' };
const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });

/** O texto do anúncio: o `post` da versão, ou um montado com os itens. */
export function releasePost(r: Release): string {
  let text = r.post?.trim();
  if (!text) {
    const lines = [`**Sintonia ${r.version}** · ${day.format(r.at)}`];
    for (const i of r.items) lines.push('', `**${KIND[i.kind]} · ${i.title}**`, i.text);
    text = lines.join('\n');
  }
  return text.length <= LIMITS.messageMax ? text : text.slice(0, LIMITS.messageMax - 1).trimEnd() + '…';
}

export interface AnnounceOptions {
  channelId: string;
  /** primeira vez no canal: quantas versões (as mais novas) anunciar */
  backfill: number;
  hub?: Hub;
  releases?: Release[];
}

/** Posta as versões que faltam (da mais antiga para a mais nova). Devolve as postadas. */
export function announceReleases(store: Store, { channelId, backfill, hub, releases = RELEASES }: AnnounceOptions): string[] {
  if (!channelId) return [];
  const ch = store.channel(channelId);
  if (!ch || ch.type !== 'text') {
    console.warn(`  novidades: o canal ${channelId} não existe ou não é de texto; nada foi postado.`);
    return [];
  }
  const server = store.serverRow(ch.serverId);
  if (!server) return [];
  const done = store.announcedReleases(ch.id);
  let pending = releases.filter((r) => !done.has(r.version));
  if (done.size === 0) {
    // canal novo: só as mais novas; as antigas contam como anunciadas
    for (const r of pending.slice(backfill)) store.markReleaseAnnounced(ch.id, r.version, null);
    pending = pending.slice(0, backfill);
  }
  const posted: string[] = [];
  for (const r of [...pending].reverse()) {
    const message = store.tx(() => {
      // menções vazias de propósito: anúncio não chama ninguém (nem pelo texto)
      const m = store.createMessage(ch.id, server.owner_id, releasePost(r), { users: [], roles: [], everyone: false, online: false });
      store.markReleaseAnnounced(ch.id, r.version, m.id);
      return m;
    });
    hub?.toServer(ch.serverId, { t: 'message.create', message, author: store.publicUser(server.owner_id)! });
    posted.push(r.version);
  }
  if (posted.length) console.log(`  novidades: ${posted.join(', ')} postada(s) em #${ch.name}`);
  return posted;
}

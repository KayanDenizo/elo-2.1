// Reações nas mensagens: liga e desliga a minha na hora (otimista) e o servidor
// confirma para todo mundo com um message.update.
import type { ID, Reaction } from '../../shared/protocol.ts';
import { api } from './api.ts';
import { recentEmoji, rememberEmoji } from './emoji.ts';
import { get, setState, toast } from './store.ts';

/** Os emojis do atalho: os que eu mais uso por último (ou os de sempre). */
export const quickReactions = (n: number) => recentEmoji().slice(0, n);

function patch(channelId: ID, messageId: ID, me: ID, emoji: string, on: boolean) {
  setState((s) => {
    const h = s.history[channelId];
    if (!h) return {};
    const items = h.items.map((m) => {
      if (m.id !== messageId) return m;
      const list: Reaction[] = (m.reactions ?? []).map((r) =>
        r.emoji !== emoji ? r : { emoji, users: on ? (r.users.includes(me) ? r.users : [...r.users, me]) : r.users.filter((u) => u !== me) },
      );
      if (on && !list.some((r) => r.emoji === emoji)) list.push({ emoji, users: [me] });
      return { ...m, reactions: list.filter((r) => r.users.length) };
    });
    return { history: { ...s.history, [channelId]: { ...h, items } } };
  });
}

/** Mesma coisa que clicar na reação: se eu já reagi com esse emoji, tira; senão, põe. */
export async function toggleReaction(channelId: ID, messageId: ID, emoji: string) {
  const me = get().me?.id;
  if (!me) return;
  const msg = get().history[channelId]?.items.find((m) => m.id === messageId);
  if (!msg || msg.pending) return;
  const had = msg.reactions?.some((r) => r.emoji === emoji && r.users.includes(me)) ?? false;
  patch(channelId, messageId, me, emoji, !had);
  if (!had) rememberEmoji(emoji);
  try {
    await api(had ? 'DELETE' : 'PUT', `/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
  } catch (err: any) {
    patch(channelId, messageId, me, emoji, had);
    toast(err.message, 'error');
  }
}

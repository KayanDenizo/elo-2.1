// Permissões no app: a mesma conta do servidor (shared/perms.ts), lida do
// estado. O app só usa isto para mostrar ou esconder; quem decide é o servidor.
import type { ID, Message, ServerRole } from '../../shared/protocol.ts';
import {
  ALL_PERMS,
  byHierarchy,
  canSeeChannel,
  DEFAULT_BASE_PERMS,
  hasPerm,
  mentionsUser,
  permsOf,
  topOf,
  type PermContext,
  type PermKey,
} from '../../shared/perms.ts';
import { useStore } from './store.ts';

type S = ReturnType<typeof useStore.getState>;

const NO_ROLES: ServerRole[] = [];
const NO_IDS: ID[] = [];

export function serverCtx(s: S, serverId: ID | null | undefined): PermContext | null {
  const srv = serverId ? s.servers[serverId] : undefined;
  if (!srv) return null;
  return { ownerId: srv.ownerId, basePerms: srv.basePerms ?? DEFAULT_BASE_PERMS, roles: srv.roles ?? NO_ROLES };
}

export const rolesOf = (s: S, serverId: ID | null | undefined): ServerRole[] => (serverId && s.servers[serverId]?.roles) || NO_ROLES;
export const roleIdsOf = (s: S, serverId: ID, userId: ID): ID[] => s.members[serverId]?.[userId]?.roles ?? NO_IDS;

/** O que alguém pode no servidor. Servidor antigo (sem cargos): pelo papel de antes. */
export function permsFor(s: S, serverId: ID | null | undefined, userId: ID | undefined): number {
  const ctx = serverCtx(s, serverId);
  if (!ctx || !userId || !serverId) return 0;
  if (!s.servers[serverId]?.roles) {
    const role = userId === s.me?.id ? s.servers[serverId]?.role : s.members[serverId]?.[userId]?.role;
    return role === 'owner' || role === 'admin' ? ALL_PERMS : DEFAULT_BASE_PERMS;
  }
  return permsOf(ctx, userId, roleIdsOf(s, serverId, userId));
}

export const myPerms = (s: S, serverId: ID | null | undefined) => permsFor(s, serverId, s.me?.id);
export const canI = (s: S, serverId: ID | null | undefined, key: PermKey) => hasPerm(myPerms(s, serverId), key);

/** Quem enxerga este canal (num canal aberto, todo mundo do servidor). */
export function membersWhoSee(s: S, channelId: ID): ID[] {
  const ch = s.channels[channelId];
  const ctx = serverCtx(s, ch?.serverId);
  if (!ch || !ctx) return NO_IDS;
  return Object.keys(s.members[ch.serverId] ?? {}).filter((id) => canSeeChannel(ctx, ch, id, roleIdsOf(s, ch.serverId, id)));
}

/** "Só Conselho e Moderação enxergam", para a dica do cadeado. */
export function lockTip(s: S, channelId: ID): string {
  const ch = s.channels[channelId];
  const names = rolesOf(s, ch?.serverId).filter((r) => ch?.roles?.includes(r.id)).map((r) => r.name);
  if (!names.length) return 'Fechado: só o dono e os administradores enxergam';
  return `Fechado: só ${names.join(', ').replace(/, ([^,]*)$/, ' e $1')} ${names.length > 1 ? 'enxergam' : 'enxerga'}`;
}

/** Hook: eu posso isto neste servidor? */
export function usePerm(serverId: ID | null | undefined, key: PermKey) {
  return useStore((s) => canI(s, serverId, key));
}

export function topFor(s: S, serverId: ID, userId: ID): number {
  const ctx = serverCtx(s, serverId);
  if (!ctx) return 0;
  if (!s.servers[serverId]?.roles) return userId === ctx.ownerId ? Infinity : 0;
  return topOf(ctx, userId, roleIdsOf(s, serverId, userId));
}

/** Estou acima dessa pessoa na hierarquia? */
export const isAbove = (s: S, serverId: ID, targetId: ID) => Boolean(s.me) && topFor(s, serverId, s.me!.id) > topFor(s, serverId, targetId);

/** Posso dar, tirar e editar este cargo? (precisa cuidar dos cargos e estar acima dele) */
export const canEditRole = (s: S, serverId: ID, role: ServerRole) =>
  canI(s, serverId, 'manageRoles') && Boolean(s.me) && role.position < topFor(s, serverId, s.me!.id);

/** Cargos da pessoa, do mais alto para o mais baixo. */
export function memberRoles(s: S, serverId: ID, userId: ID): ServerRole[] {
  const ids = roleIdsOf(s, serverId, userId);
  if (!ids.length) return NO_ROLES;
  return byHierarchy(rolesOf(s, serverId).filter((r) => ids.includes(r.id)));
}

/** O cargo mais alto com cor (o que pinta o nome e o selo). */
export function colorRole(s: S, serverId: ID, userId: ID): ServerRole | null {
  return memberRoles(s, serverId, userId).find((r) => r.color) ?? null;
}

/** Em que grupo a pessoa aparece na lista de membros. */
export function hoistRole(s: S, serverId: ID, userId: ID): ServerRole | null {
  return memberRoles(s, serverId, userId).find((r) => r.hoist) ?? null;
}

/** Quantas pessoas têm o cargo. */
export function roleMemberIds(s: S, serverId: ID, roleId: ID): ID[] {
  return Object.values(s.members[serverId] ?? {})
    .filter((m) => m.roles?.includes(roleId))
    .map((m) => m.userId);
}

/** Esta mensagem me chama? (mensagem antiga, sem `mentions`: pelo @meu-nome no texto) */
export function mentionsMeIn(s: S, m: Pick<Message, 'channelId' | 'authorId' | 'content' | 'mentions'>): boolean {
  const me = s.me;
  if (!me || m.authorId === me.id) return false;
  const ch = s.channels[m.channelId];
  if (!ch) return false;
  if (m.mentions) return mentionsUser(m.mentions, me.id, roleIdsOf(s, ch.serverId, me.id));
  return mentionsMe(m.content, me.username);
}

/** Mensagem antiga (sem `mentions`): o "@meu-nome" no texto. */
export function mentionsMe(text: string, me: string) {
  return new RegExp(`(^|[^\\w@])@${me.replace(/\./g, '\\.')}(?![\\w])`, 'i').test(text);
}

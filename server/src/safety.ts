// ============================================================================
// Segurança das pessoas e da conta:
//   · bloquear alguém, banir de um servidor, denunciar;
//   · a fila de denúncias de quem cuida do serviço (ADMIN_USERS);
//   · regras de uso, código de recuperação, baixar os dados, apagar a conta.
// ============================================================================

import type { Hono } from 'hono';
import { z } from 'zod';
import { LIMITS, REPORT_CATEGORIES, TERMS_VERSION, type Message, type Report, type Role } from '../../shared/protocol.ts';
import type { PermKey } from '../../shared/perms.ts';
import { allow, hashRecovery, newRecoveryCode, verifyPassword } from './auth.ts';
import { isAdmin, toMe, type Store, type UserRow } from './db.ts';
import type { Hub } from './hub.ts';
import { body, fail, type Env } from './http.ts';
import type { Uploads } from './uploads.ts';

/** Denúncia respondida some depois disso. */
const REPORT_KEEP_MS = 180 * 24 * 60 * 60_000;

const id = z.string().min(1).max(64);
const schemas = {
  report: z.object({
    kind: z.enum(['message', 'user', 'server']),
    id,
    category: z.enum(REPORT_CATEGORIES, 'Escolha um motivo.'),
    details: z.string().trim().max(LIMITS.reportDetailsMax, `No máximo ${LIMITS.reportDetailsMax} caracteres.`).default(''),
  }),
  ban: z.object({ userId: id, reason: z.string().trim().max(160).default('') }),
  firstWave: z.object({ on: z.boolean() }),
  resolve: z.object({ remove: z.boolean().default(false), suspend: z.boolean().default(false), reason: z.string().trim().max(200).default('') }),
  passwordOnly: z.object({ password: z.string().min(1) }),
  terms: z.object({ version: z.number().int() }),
};

interface Deps {
  store: Store;
  hub: Hub;
  uploads: Uploads;
  requireMember: (serverId: string, userId: string, perm?: PermKey) => { role: Role; userId: string };
  requireAbove: (serverId: string, actorId: string, targetId: string) => void;
}

/** Apaga uma mensagem (de canal ou privada) e avisa quem a via. */
export function removeMessage(store: Store, hub: Hub, msg: Message) {
  const ch = store.channel(msg.channelId);
  if (ch) {
    store.deleteMessage(msg.id);
    hub.toChannel(ch.id, { t: 'message.delete', channelId: ch.id, id: msg.id });
    return;
  }
  const t = store.dmThreadRow(msg.channelId);
  store.deleteDmMessage(msg.id);
  if (t) hub.toUsers([t.user_a, t.user_b], { t: 'message.delete', channelId: t.id, id: msg.id });
}

/** Tira alguém de um servidor (remover ou banir). */
export function expel(store: Store, hub: Hub, serverId: string, userId: string) {
  hub.kickFromServerVoice(serverId, userId);
  hub.toServer(serverId, { t: 'member.remove', serverId, userId });
  store.removeMember(serverId, userId);
}

export function mountSafety(app: Hono<Env>, { store, hub, uploads, requireMember, requireAbove }: Deps) {
  store.pruneReports(REPORT_KEEP_MS);
  setInterval(() => store.pruneReports(REPORT_KEEP_MS), 24 * 60 * 60_000).unref();

  async function checkPassword(me: UserRow, password: string) {
    if (!allow(`confirm:${me.id}`, 6, 1 / 30)) fail(429, 'slow_down', 'Muitas tentativas. Espere um pouco.');
    if (!(await verifyPassword(password, me.password_hash))) fail(400, 'bad_password', 'A senha não confere.', 'password');
  }

  // ------------------------------------------------------------ bloquear --
  app.put('/blocks/:userId', (c) => {
    const me = c.get('user');
    const other = store.userById(c.req.param('userId'));
    if (!other) fail(404, 'not_found', 'Essa pessoa não existe.');
    if (other!.id === me.id) fail(400, 'self', 'Não dá para bloquear você mesmo.');
    if (store.blockedBy(me.id).length >= LIMITS.blocksPerUser) fail(403, 'limit', 'Sua lista de bloqueios está cheia.');
    store.block(me.id, other!.id);
    hub.endCallBetween(me.id, other!.id);
    const blocked = store.blockedBy(me.id);
    hub.toUser(me.id, { t: 'blocks.update', blocked });
    return c.json({ blocked });
  });

  app.delete('/blocks/:userId', (c) => {
    const me = c.get('user');
    store.unblock(me.id, c.req.param('userId'));
    const blocked = store.blockedBy(me.id);
    hub.toUser(me.id, { t: 'blocks.update', blocked });
    return c.json({ blocked });
  });

  // ---------------------------------------------------------------- banir --
  app.get('/servers/:id/bans', (c) => {
    const sid = c.req.param('id');
    requireMember(sid, c.get('user').id, 'ban');
    return c.json({ bans: store.bansOf(sid) });
  });

  app.post('/servers/:id/bans', async (c) => {
    const me = c.get('user');
    const sid = c.req.param('id');
    requireMember(sid, me.id, 'ban');
    const { userId, reason } = await body(c, schemas.ban);
    if (userId === me.id) fail(400, 'self', 'Não dá para banir você mesmo.');
    if (!store.userById(userId)) fail(404, 'not_found', 'Essa pessoa não existe.');
    const target = store.member(sid, userId);
    if (target?.role === 'owner') fail(403, 'forbidden', 'Não dá para banir o dono do servidor.');
    if (target) requireAbove(sid, me.id, userId);
    store.ban(sid, userId, me.id, reason);
    if (target) expel(store, hub, sid, userId);
    return c.json({ bans: store.bansOf(sid) });
  });

  app.delete('/servers/:id/bans/:userId', (c) => {
    const sid = c.req.param('id');
    requireMember(sid, c.get('user').id, 'ban');
    store.unban(sid, c.req.param('userId'));
    return c.json({ bans: store.bansOf(sid) });
  });

  // ------------------------------------------------------------ denunciar --
  app.post('/reports', async (c) => {
    const me = c.get('user');
    if (!allow(`report:${me.id}`, 10, 1 / 60)) fail(429, 'slow_down', 'Muitas denúncias de uma vez. Espere um pouco.');
    const input = await body(c, schemas.report);
    const { targetId, snapshot } = describe(me, input.kind, input.id);
    if (targetId === me.id) fail(400, 'self', 'Não dá para denunciar você mesmo.');
    if (!store.hasOpenReport(input.kind, input.id, me.id)) {
      store.createReport({ kind: input.kind, objectId: input.id, reporterId: me.id, targetId, category: input.category, details: input.details, snapshot });
      hub.notifyAdmins();
    }
    return c.json({ ok: true }, 201);
  });

  /** Guarda o que foi denunciado como está agora — só se a pessoa consegue ver. */
  function describe(me: UserRow, kind: Report['kind'], objectId: string): { targetId: string; snapshot: Report['snapshot'] } {
    if (kind === 'message') {
      const msg = store.message(objectId) ?? store.dmMessage(objectId);
      const ch = msg && store.channel(msg.channelId);
      const visible = msg && (ch ? store.canSee(ch, me.id) : store.dmThreadFor(msg.channelId, me.id));
      if (!msg || !visible) fail(404, 'not_found', 'Mensagem não encontrada.');
      const where = ch ? `${store.serverRow(ch.serverId)!.name} / ${ch.type === 'text' ? '#' : ''}${ch.name}` : 'conversa privada';
      return { targetId: msg!.authorId, snapshot: { content: msg!.content, attachments: msg!.attachments, where, createdAt: msg!.createdAt } };
    }
    if (kind === 'user') {
      const u = store.publicUser(objectId);
      if (!u || !(store.sharesServer(me.id, objectId) || store.findDm(me.id, objectId))) fail(404, 'not_found', 'Essa pessoa não existe.');
      const { displayName, username, bio, statusText, avatar, avatarAnim, banner } = u!;
      return {
        targetId: u!.id,
        snapshot: { displayName, username, bio, statusText, avatar, avatarAnim: avatarAnim?.url ?? null, banner: banner?.url ?? null },
      };
    }
    const s = store.serverRow(objectId);
    if (!s || !store.member(objectId, me.id)) fail(404, 'not_found', 'Servidor não encontrado.');
    return { targetId: s!.owner_id, snapshot: { serverName: s!.name, serverIcon: s!.icon ?? null, memberCount: store.memberCount(objectId) } };
  }

  // ---------------------------------------------- quem cuida do serviço ---
  // Em /api/admin/* só entra quem está em ADMIN_USERS; para os outros, não existe.
  app.use('/admin/*', async (c, next) => {
    if (!isAdmin(c.get('user'))) fail(404, 'not_found', 'Não encontrado.');
    await next();
  });

  app.get('/admin/reports', (c) => c.json({ reports: store.reports(c.req.query('status') !== 'closed'), open: store.openReports() }));

  app.post('/admin/reports/:id/resolve', async (c) => {
    const me = c.get('user');
    const r = store.reportRow(c.req.param('id'));
    if (!r) fail(404, 'not_found', 'Denúncia não encontrada.');
    if (r!.status !== 'open') fail(409, 'done', 'Essa denúncia já foi respondida.');
    const { remove, suspend, reason } = await body(c, schemas.resolve);
    const target = r!.target_id ? store.userById(r!.target_id) : undefined;
    if (suspend && !target) fail(409, 'gone', 'Essa conta não existe mais.');
    if (suspend && isAdmin(target!)) fail(403, 'forbidden', 'Não dá para suspender quem cuida das denúncias.');

    const status: Report['status'] = remove && suspend ? 'removed_suspended' : remove ? 'removed' : suspend ? 'suspended' : 'dismissed';
    store.resolveReports(r!.kind, r!.object_id, status, me.id);
    if (remove) removeObject(r!.kind, r!.object_id);
    if (suspend) suspendUser(target!, reason);
    // As imagens denunciadas só eram guardadas até a resposta.
    setImmediate(() => uploads.gc());
    hub.notifyAdmins();
    return c.json({ ok: true, open: store.openReports() });
  });

  // Tirar (ou devolver) o selo "Primeira turma" de alguém. O botão só aparece
  // para quem cuida do serviço; para os outros a rota nem existe.
  app.post('/admin/users/:id/first-wave', async (c) => {
    const target = store.userById(c.req.param('id'));
    if (!target) fail(404, 'not_found', 'Essa conta não existe.');
    const { on } = await body(c, schemas.firstWave);
    store.setFirstWaveOff(target!.id, !on);
    const user = store.publicUser(target!.id)!;
    hub.toUsers(store.audienceOf(target!.id), { t: 'user.update', user });
    return c.json({ user });
  });

  function removeObject(kind: Report['kind'], objectId: string) {
    if (kind === 'message') {
      const msg = store.message(objectId) ?? store.dmMessage(objectId);
      if (msg) removeMessage(store, hub, msg);
    } else if (kind === 'user') {
      if (!store.userById(objectId)) return;
      store.resetProfile(objectId);
      hub.toUsers(store.audienceOf(objectId), { t: 'user.update', user: store.publicUser(objectId)! });
    } else if (store.serverRow(objectId)) {
      const former = store.memberIds(objectId);
      store.deleteServer(objectId);
      hub.serverDeleted(objectId, former);
    }
  }

  function suspendUser(user: UserRow, reason: string) {
    store.suspend(user.id, reason);
    hub.closeAllFor(user.id, 'suspended');
  }

  app.get('/admin/suspended', (c) => c.json({ users: store.suspendedUsers() }));

  app.delete('/admin/suspended/:userId', (c) => {
    store.unsuspend(c.req.param('userId'));
    return c.json({ users: store.suspendedUsers() });
  });

  // -------------------------------------------------------- minha conta ---
  app.post('/me/terms', async (c) => {
    const { version } = await body(c, schemas.terms);
    if (version !== TERMS_VERSION) fail(409, 'stale', 'As regras mudaram. Recarregue a Sintonia.');
    return c.json(toMe(store.acceptTerms(c.get('user').id, version)));
  });

  app.post('/me/recovery', async (c) => {
    const me = c.get('user');
    await checkPassword(me, (await body(c, schemas.passwordOnly)).password);
    const code = newRecoveryCode();
    store.setRecovery(me.id, hashRecovery(code));
    return c.json({ recoveryCode: code });
  });

  app.get('/me/export', (c) => {
    const me = c.get('user');
    if (!allow(`export:${me.id}`, 3, 1 / 600)) fail(429, 'slow_down', 'Você acabou de baixar seus dados. Espere um pouco.');
    return c.json(store.exportUser(me.id));
  });

  app.get('/me/deletion', (c) => c.json(store.deletionPlan(c.get('user').id)));

  app.post('/me/delete', async (c) => {
    const me = c.get('user');
    await checkPassword(me, (await body(c, schemas.passwordOnly)).password);
    deleteAccount(me);
    return c.json({ ok: true });
  });

  function deleteAccount(me: UserRow) {
    const audience = store.audienceOf(me.id).filter((x) => x !== me.id);
    for (const s of store.ownedServers(me.id)) {
      const heir = store.heirOf(s.id, me.id);
      if (heir) {
        hub.changeAccess(s.id, () => store.transferServer(s.id, heir));
        const { id: sid, name, owner_id, accent, icon, created_at } = store.serverRow(s.id)!;
        hub.toServer(s.id, { t: 'server.update', server: { id: sid, name, ownerId: owner_id, accent, icon: icon ?? null, createdAt: created_at } });
        hub.toServer(s.id, { t: 'member.update', member: store.member(s.id, heir)! });
      } else {
        const former = store.memberIds(s.id);
        store.deleteServer(s.id);
        hub.serverDeleted(s.id, former);
      }
    }
    for (const s of store.serversOf(me.id)) expel(store, hub, s.id, me.id);
    uploads.deleteOf(me.id);
    store.deleteUser(me.id);
    hub.toUsers(audience, { t: 'user.delete', userId: me.id });
    hub.closeAllFor(me.id, 'deleted');
    // Imagens que a outra pessoa mandou nas conversas que sumiram.
    setImmediate(() => uploads.gc());
  }
}

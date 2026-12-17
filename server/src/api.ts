// ============================================================================
// API REST. Tudo que muda dado passa por aqui; o hub só espalha o resultado.
// Autenticação: header "Authorization: Bearer <token>".
// ============================================================================

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isAnimatedImage } from '../../shared/animated.ts';
import { ACCENTS, BANNER_RATIO, LIMITS, PAUSE_MS, PORTAL_COLORS, SERVER_SOUND_SLOTS, TERMS_VERSION, VOICE_EFFECTS, pollClosed, type ApiError, type Mentions, type Message, type ProfileMedia, type ServerSoundSlot } from '../../shared/protocol.ts';
import { isGifUrl } from '../../shared/gifs.ts';
import { CLEAR_MAX, rollText } from '../../shared/commands.ts';
import { runCommand } from './commands.ts';
import { BOT_LEVELS } from '../../shared/chessBot.ts';
import { BOT_ELO, nextElo } from '../../shared/elo.ts';
import { replay } from '../../shared/chess.ts';
import { newId } from './ids.ts';
import { ALL_PERMS, canSeeChannel, cleanRoleName, hasPerm, RESERVED_USERNAMES, SPECIAL_MENTIONS, type PermKey } from '../../shared/perms.ts';
import { allow, burnPasswordTime, hashPassword, hashRecovery, hashToken, newRecoveryCode, newToken, sameHash, verifyPassword } from './auth.ts';
import { config } from './config.ts';
import { isMateSlot, toAttachment, toMe, type MateSlot, type MessageExtra, type ServerTemplate, type Store, type UserRow } from './db.ts';
import { body, clientKey, fail, HttpError, type Env } from './http.ts';
import type { Hub } from './hub.ts';
import { validSub } from './push.ts';
import { expel, mountSafety, removeMessage } from './safety.ts';
import { chatRoll, mountRpg } from './rpg.ts';
import { detectAudio, detectImage, wavSeconds, type Uploads } from './uploads.ts';
import { CatalogError, catalogAvailable, catalogTrack, searchCatalog } from './spotify.ts';

// ----------------------------------------------------------- validação ----
const imageData = z
  .string()
  .max(Math.ceil(LIMITS.imageBytesMax * 1.37) + 64, 'Imagem grande demais (máx. 96 KB).')
  .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/, 'Formato de imagem inválido.');

const accent = z.enum(ACCENTS as unknown as [string, ...string[]]);

/** Foto animada ou banner: um upload da pessoa + o pedaço escolhido dele. */
const profileMedia = z.object({
  id: z.string().min(1).max(64),
  crop: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().min(0.01).max(1),
    h: z.number().min(0.01).max(1),
  }),
});

const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(LIMITS.usernameMin, `O nome de usuário precisa de pelo menos ${LIMITS.usernameMin} caracteres.`)
  .max(LIMITS.usernameMax, `No máximo ${LIMITS.usernameMax} caracteres.`)
  .regex(/^[a-z0-9_.]+$/, 'Use só letras minúsculas, números, ponto e _.');

const displayName = z
  .string()
  .trim()
  .min(1, 'Escolha um nome de exibição.')
  .max(LIMITS.displayNameMax, `No máximo ${LIMITS.displayNameMax} caracteres.`);

const password = z
  .string()
  .min(LIMITS.passwordMin, `A senha precisa de pelo menos ${LIMITS.passwordMin} caracteres.`)
  .max(200, 'Senha longa demais.');

const channelName = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao canal.')
  .max(LIMITS.channelNameMax, `No máximo ${LIMITS.channelNameMax} caracteres.`);

/** cargos que enxergam o canal (null = todo mundo) */
const channelRoles = z.array(z.string().min(1).max(64)).max(LIMITS.rolesPerServer).nullable();

const roleName = z
  .string()
  .transform(cleanRoleName)
  .refine((n) => n.length > 0, 'Dê um nome ao cargo.')
  .refine((n) => n.length <= LIMITS.roleNameMax, `No máximo ${LIMITS.roleNameMax} caracteres.`)
  .refine((n) => !(SPECIAL_MENTIONS as readonly string[]).includes(n.toLowerCase()), 'Esse nome é das menções @todos e @online.');
const roleColor = z.string().regex(/^(#[0-9A-Fa-f]{6})?$/, 'Cor inválida.');
const perms = z.number().int().min(0).max(ALL_PERMS);

const schemas = {
  push: z.object({ endpoint: z.string().max(1024), keys: z.object({ p256dh: z.string().max(120), auth: z.string().max(60) }) }),
  register: z.object({
    username,
    password,
    displayName: displayName.optional(),
    /** aceitou as regras de uso (o app antigo não manda: aceita depois, ao atualizar) */
    terms: z.number().int().optional(),
    /** o app sabe mostrar o código de recuperação */
    recovery: z.boolean().optional(),
  }),
  recover: z.object({ username: z.string().trim().toLowerCase().min(1), code: z.string().min(1).max(64), password }),
  login: z.object({ username: z.string().trim().toLowerCase().min(1), password: z.string().min(1) }),
  updateMe: z.object({
    displayName: displayName.optional(),
    accent: accent.optional(),
    avatar: imageData.nullable().optional(),
    avatarAnim: profileMedia.nullable().optional(),
    banner: profileMedia.nullable().optional(),
    bio: z.string().trim().max(LIMITS.bioMax, `No máximo ${LIMITS.bioMax} caracteres.`).optional(),
    statusText: z
      .string()
      .trim()
      .max(LIMITS.statusTextMax, `No máximo ${LIMITS.statusTextMax} caracteres.`)
      .optional(),
    portalColor: z.enum(PORTAL_COLORS as unknown as [string, ...string[]], 'Escolha uma das cores de portal.').optional(),
    voiceEffect: z.enum(VOICE_EFFECTS, 'Escolha um dos efeitos.').optional(),
  }),
  password: z.object({ current: z.string().min(1), next: password }),
  createServer: z.object({
    name: z.string().trim().min(1, 'Dê um nome ao servidor.').max(LIMITS.serverNameMax),
    accent: accent.optional(),
    icon: imageData.nullable().optional(),
    template: z.enum(['blank', 'games', 'study']).default('blank'),
  }),
  boardSound: z.object({
    name: z.string().trim().min(1, 'Dê um nome ao som.').max(LIMITS.soundNameMax).optional(),
    emoji: z.string().trim().max(16).optional(),
  }),
  entrySound: z.object({ soundId: z.string().min(1).max(64).nullable() }),
  mateImage: z.object({
    upload: z.string().min(1).max(64),
    /** centro e raio do rosto, em % do quadro */
    face: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), r: z.number().min(3).max(40) }),
  }),
  updateServer: z.object({
    name: z.string().trim().min(1).max(LIMITS.serverNameMax).optional(),
    accent: accent.optional(),
    icon: imageData.nullable().optional(),
  }),
  createChannel: z.object({
    name: channelName,
    type: z.enum(['text', 'voice', 'tasks']),
    topic: z.string().trim().max(LIMITS.topicMax).default(''),
    roles: channelRoles.default(null),
  }),
  updateChannel: z.object({
    name: channelName.optional(),
    topic: z.string().trim().max(LIMITS.topicMax).optional(),
    roles: channelRoles.optional(),
  }),
  message: z
    .object({
      content: z.string().trim().max(LIMITS.messageMax, `No máximo ${LIMITS.messageMax} caracteres.`).default(''),
      attachments: z
        .array(z.string().min(1).max(64))
        .max(LIMITS.attachmentsPerMessage, `No máximo ${LIMITS.attachmentsPerMessage} imagens por mensagem.`)
        .default([]),
      /** GIF da busca: vai sozinho, e o texto vira o endereço dele */
      gif: z
        .object({
          url: z.string().refine(isGifUrl, 'Esse GIF não veio da busca.'),
          width: z.number().int().min(1).max(4000),
          height: z.number().int().min(1).max(4000),
          title: z.string().trim().max(200).transform((t) => t.slice(0, 120)).default(''),
        })
        .optional(),
      /** resposta a outra mensagem da mesma conversa; ping = avisar quem escreveu */
      replyTo: z.string().min(1).max(64).optional(),
      replyPing: z.boolean().default(true),
    })
    .transform((m) => (m.gif ? { ...m, content: m.gif.url, attachments: [] as string[] } : m))
    .refine((m) => m.content.length > 0 || m.attachments.length > 0, { message: 'Mensagem vazia.', path: ['content'] }),
  poll: z.object({
    question: z.string().trim().min(1, 'Escreva a pergunta.').max(LIMITS.pollQuestionMax),
    options: z
      .array(z.string().trim().max(LIMITS.pollOptionMax))
      .transform((list) => list.filter(Boolean))
      .refine((list) => list.length >= 2, 'Dê pelo menos duas opções.')
      .refine((list) => list.length <= LIMITS.pollOptions, `No máximo ${LIMITS.pollOptions} opções.`)
      .refine((list) => new Set(list.map((o) => o.toLowerCase())).size === list.length, 'Tem opção repetida.'),
    multi: z.boolean().default(false),
    /** null = fica aberta até quem criou encerrar */
    hours: z.number().int().min(1).max(LIMITS.pollHoursMax).nullable().default(24),
  }),
  vote: z.object({ options: z.array(z.number().int().min(0).max(LIMITS.pollOptions - 1)).max(LIMITS.pollOptions) }),
  command: z.object({
    name: z.enum(['dado', 'moeda', 'sortear', 'eu']),
    args: z.string().trim().max(LIMITS.messageMax).default(''),
  }),
  clear: z.object({
    count: z.number().int().min(1).max(CLEAR_MAX, `No máximo ${CLEAR_MAX} por vez.`),
    userId: z.string().min(1).max(64).nullable().default(null),
  }),
  edit: z.object({
    content: z.string().trim().max(LIMITS.messageMax, `No máximo ${LIMITS.messageMax} caracteres.`),
  }),
  newTask: z.object({ text: z.string().trim().min(1, 'Escreva a tarefa.').max(LIMITS.taskMax, `No máximo ${LIMITS.taskMax} caracteres.`) }),
  editTask: z.object({
    text: z.string().trim().min(1, 'Escreva a tarefa.').max(LIMITS.taskMax, `No máximo ${LIMITS.taskMax} caracteres.`).optional(),
    done: z.boolean().optional(),
  }),
  moveTask: z.object({ before: z.string().min(1).max(64).nullable() }),
  nick: z.object({
    // sem quebra de linha nem caractere invisível de controle
    nick: z
      .string()
      .transform((n) => n.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim())
      .refine((n) => n.length <= LIMITS.nickMax, `No máximo ${LIMITS.nickMax} caracteres.`),
  }),
  privacy: z.object({
    seen: z.enum(['all', 'known', 'none']).optional(),
    call: z.enum(['all', 'known', 'none']).optional(),
    dm: z.enum(['all', 'known']).optional(),
    pause: z.number().int().min(PAUSE_MS.min).max(PAUSE_MS.max).nullable().optional(),
  }),
  openDm: z.object({ userId: z.string().min(1).max(64) }),
  botGame: z.object({
    level: z.enum(BOT_LEVELS),
    /** a cor da pessoa */
    color: z.enum(['w', 'b']),
    moves: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).min(2).max(1000),
    /** false = voltou lance no meio: guarda, mas não vale Elo */
    rated: z.boolean().optional(),
  }),
  invite: z.object({
    maxUses: z.number().int().min(1).max(1000).nullable().default(null),
    expiresInHours: z.number().min(1).max(24 * 30).nullable().default(168),
  }),
  role: z.object({ role: z.enum(['admin', 'member']) }),
  newRole: z.object({ name: roleName, color: roleColor.optional(), perms: perms.optional(), hoist: z.boolean().optional(), mentionable: z.boolean().optional() }),
  editRole: z.object({
    name: roleName.optional(),
    color: roleColor.optional(),
    perms: perms.optional(),
    hoist: z.boolean().optional(),
    mentionable: z.boolean().optional(),
  }),
  roleOrder: z.object({ ids: z.array(z.string().min(1).max(64)).max(LIMITS.rolesPerServer) }),
  basePerms: z.object({ perms }),
  pinOrder: z.object({ ids: z.array(z.string().min(1).max(64)).max(200) }),
  channelOrder: z.object({
    type: z.enum(['text', 'voice']),
    ids: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.channelsPerServer),
  }),
};

const LIST_ITEM = /^\s*(?:[-*•–]\s+|\d+[.)]\s+|\[[ xX✓✔]?\]\s*|[✅✔☑]\s*)/;
const DONE_MARK = /^\s*(?:[-*•–]\s+)?(?:\[[xX✓✔]\]|[✅✔☑])/;

/** Uma mensagem vira uma tarefa; uma mensagem em forma de lista vira uma por item. */
export function tasksFromMessage(content: string): { text: string; done: boolean }[] {
  const clean = (line: string) => {
    let done = DONE_MARK.test(line);
    // "- [x] texto": tira o marcador e a caixinha (um de cada vez)
    let text = line.replace(LIST_ITEM, '').replace(LIST_ITEM, '').trim();
    const struck = /^~~(.+)~~$/.exec(text);
    if (struck) {
      done = true;
      text = struck[1].trim();
    }
    return { text: text.slice(0, LIMITS.taskMax), done };
  };
  const lines = content.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const listLines = lines.filter((l) => LIST_ITEM.test(l));
  if (lines.length > 1 && listLines.length >= 2) {
    // lista: cada item é uma tarefa; linha solta embaixo de um item completa ele
    const out: { text: string; done: boolean }[] = [];
    for (const l of lines) {
      if (LIST_ITEM.test(l) || !out.length) out.push(clean(l));
      else out[out.length - 1].text = `${out[out.length - 1].text} — ${l.trim()}`.slice(0, LIMITS.taskMax);
    }
    return out.filter((t) => t.text);
  }
  const one = clean(lines.join(' '));
  return one.text ? [one] : [];
}

/** Canonicaliza o nome de canal de texto: "Memes Bons" → "memes-bons". */
function slugChannel(name: string) {
  return (
    name
      .toLowerCase()
      .normalize('NFKC')
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}_-]/gu, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, LIMITS.channelNameMax) || 'canal'
  );
}

// ---------------------------------------------------------------- app ----
export function createApi(store: Store, hub: Hub, uploads: Uploads) {
  const app = new Hono<Env>();

  app.use('*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], maxAge: 600 }));

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      const payload: ApiError = { error: err.code, message: err.message, field: err.field };
      return c.json(payload, err.status);
    }
    console.error('[api]', c.req.method, c.req.path, err);
    return c.json({ error: 'internal', message: 'Algo deu errado no servidor.' } satisfies ApiError, 500);
  });

  app.get('/health', (c) =>
    c.json({
      ok: true,
      app: 'elo',
      version: 3,
      registration: config.registrationOpen,
      latestApp: hub.latestAppVersion,
      spotify: Boolean(config.spotifyClientId),
      spotifySearch: catalogAvailable(),
      ...hub.stats,
    }),
  );

  // -------------------------------------------------------------- auth ---
  async function issueSession(c: Context, user: UserRow) {
    const token = newToken();
    store.createSession(hashToken(token), user.id, c.req.header('user-agent') || '');
    return { token, user: toMe(user) };
  }

  app.post('/auth/register', async (c) => {
    if (!config.registrationOpen) fail(403, 'closed', 'Este servidor não está aceitando contas novas.');
    if (!allow(`register:${clientKey(c)}`, 5, 1 / 300)) fail(429, 'slow_down', 'Muitas contas criadas daqui. Espere um pouco.');
    const input = await body(c, schemas.register);
    // Nome de quem cuida das denúncias não pode ser pego por outra pessoa.
    if (store.userByUsername(input.username) || config.adminUsers.includes(input.username) || RESERVED_USERNAMES.includes(input.username)) {
      fail(409, 'taken', 'Esse nome de usuário já tem dono.', 'username');
    }
    const recoveryCode = input.recovery ? newRecoveryCode() : undefined;
    const user = store.createUser({
      username: input.username,
      displayName: input.displayName || input.username,
      passwordHash: await hashPassword(input.password),
      accent: ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
      termsVersion: input.terms === TERMS_VERSION ? TERMS_VERSION : 0,
      recoveryHash: recoveryCode ? hashRecovery(recoveryCode) : null,
    });
    return c.json({ ...(await issueSession(c, user)), recoveryCode }, 201);
  });

  function refuseSuspended(user: UserRow) {
    if (!user.suspended_at) return;
    const why = user.suspended_reason ? ` Motivo: ${user.suspended_reason}` : '';
    const contact = config.contactEmail ? ` Para contestar: ${config.contactEmail}` : '';
    fail(403, 'suspended', `Esta conta foi suspensa por descumprir as regras de uso.${why}${contact}`);
  }

  app.post('/auth/login', async (c) => {
    const input = await body(c, schemas.login);
    if (!allow(`login:${clientKey(c)}:${input.username}`, 8, 1 / 30)) {
      fail(429, 'slow_down', 'Muitas tentativas. Espere meio minuto e tente de novo.');
    }
    const user = store.userByUsername(input.username);
    if (!user) {
      await burnPasswordTime(input.password);
      fail(401, 'bad_credentials', 'Usuário ou senha não conferem.');
    }
    if (!(await verifyPassword(input.password, user!.password_hash))) {
      fail(401, 'bad_credentials', 'Usuário ou senha não conferem.');
    }
    refuseSuspended(user!);
    return c.json(await issueSession(c, user!));
  });

  // Esqueceu a senha: o código de recuperação vale uma vez e vira outro.
  app.post('/auth/recover', async (c) => {
    const input = await body(c, schemas.recover);
    if (!allow(`recover:${clientKey(c)}`, 8, 1 / 60) || !allow(`recover-user:${input.username}`, 10, 1 / 120)) {
      fail(429, 'slow_down', 'Muitas tentativas. Espere um pouco e tente de novo.');
    }
    const user = store.userByUsername(input.username);
    if (!user?.recovery_hash || !sameHash(user.recovery_hash, hashRecovery(input.code))) {
      fail(401, 'bad_code', 'O usuário e o código não conferem.', 'code');
    }
    refuseSuspended(user!);
    const recoveryCode = newRecoveryCode();
    store.setPassword(user!.id, await hashPassword(input.password));
    store.setRecovery(user!.id, hashRecovery(recoveryCode));
    store.deleteAllSessions(user!.id);
    hub.closeAllFor(user!.id);
    return c.json({ ...(await issueSession(c, store.userById(user!.id)!)), recoveryCode });
  });

  // ------------------------------------------------- daqui pra baixo: logado
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') return next();
    if (/\/invites\/[^/]+$/.test(c.req.path) && c.req.method === 'GET' && !c.req.header('authorization')) {
      return next(); // prévia do convite funciona sem login
    }
    const header = c.req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) fail(401, 'unauthenticated', 'Faça login de novo.');
    const tokenHash = hashToken(token);
    const user = store.sessionUser(tokenHash, config.sessionDays * 86_400_000);
    if (!user) fail(401, 'unauthenticated', 'Sua sessão expirou. Faça login de novo.');
    c.set('user', user!);
    c.set('tokenHash', tokenHash);
    await next();
  });

  app.post('/auth/logout', (c) => {
    store.deleteSession(c.get('tokenHash'));
    return c.json({ ok: true });
  });

  app.get('/me', (c) => c.json(toMe(c.get('user'))));

  app.patch('/me', async (c) => {
    const me = c.get('user');
    const { avatarAnim, banner, ...patch } = await body(c, schemas.updateMe);
    const media: { avatarAnim?: ProfileMedia | null; banner?: ProfileMedia | null } = {};
    if (avatarAnim !== undefined) media.avatarAnim = avatarAnim && toProfileMedia(me.id, avatarAnim, 'avatar');
    // trocou ou tirou a foto parada sem mandar a animada (app antigo): a animada era da foto velha
    else if (patch.avatar !== undefined) media.avatarAnim = null;
    if (banner !== undefined) media.banner = banner && toProfileMedia(me.id, banner, 'banner');
    const updated = store.updateUser(me.id, { ...patch, ...media });
    const pub = store.publicUser(me.id)!;
    hub.toUsers(store.audienceOf(me.id), { t: 'user.update', user: pub });
    return c.json(toMe(updated));
  });

  /** Quem pode me ver e me chamar, e a pausa (em ms a partir de agora; null = acabou a pausa). */
  app.patch('/me/privacy', async (c) => {
    const me = c.get('user');
    if (!allow(`privacy:${me.id}`, 20, 0.5)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const { pause, ...patch } = await body(c, schemas.privacy);
    return c.json(hub.setPrivacy(me.id, { ...patch, ...(pause === undefined ? {} : { pausedUntil: pause && Date.now() + pause }) }));
  });

  /** Minhas partidas de xadrez, da mais nova para a mais velha, e quem aparece nelas. */
  app.get('/me/chess', (c) => {
    const me = c.get('user');
    const games = store.chessGamesOf(me.id);
    const ids = new Set(games.flatMap((g) => [g.white, g.black]).filter((id): id is string => Boolean(id)));
    return c.json({ games, users: [...ids].map((id) => store.publicUser(id)).filter(Boolean) });
  });

  /** Partida contra o robô: roda no app, então os lances são conferidos aqui antes de guardar. */
  app.post('/me/chess', async (c) => {
    const me = c.get('user');
    if (!allow(`bot-game:${me.id}`, 10, 0.1)) fail(429, 'slow_down', 'Calma! Muitas partidas de uma vez.');
    const { level, color, moves, rated = true } = await body(c, schemas.botGame);
    const end = replay(moves);
    if (!end) fail(400, 'bad_game', 'Essa partida tem um lance que não vale.');
    const how = end!.outcome;
    const foe = color === 'w' ? 'b' : 'w';
    // sem fim no tabuleiro, a pessoa desistiu
    const winner = how === 'mate' ? (end!.turn === 'w' ? 'b' : 'w') : how ? null : foe;
    store.addChessGame({
      id: newId(),
      endedAt: Date.now(),
      minutes: 0,
      white: color === 'w' ? me.id : null,
      black: color === 'b' ? me.id : null,
      level,
      winner,
      reason: how ?? 'resign',
      moves,
    });
    // vale Elo contra o Elo fixo do robô (voltar lance tira a partida do Elo)
    if (!rated) return c.json({ ok: true, elo: null }, 201);
    const mine = store.chessRating(me.id);
    const after = nextElo(mine.elo, BOT_ELO[level], winner === null ? 0.5 : winner === color ? 1 : 0, mine.games);
    store.setChessRating(me.id, after);
    hub.userChanged(me.id);
    return c.json({ ok: true, elo: { before: mine.elo, after } }, 201);
  });

  // ------------------------------------- notificação com o app fechado ---
  app.get('/push', (c) => c.json({ key: hub.push.publicKey, on: Boolean(store.pushSubOf(c.get('tokenHash'))) }));

  app.put('/push', async (c) => {
    const me = c.get('user');
    if (!allow(`push:${me.id}`, 10, 0.1)) fail(429, 'slow_down', 'Calma! Tente de novo daqui a pouco.');
    const { endpoint, keys } = await body(c, schemas.push);
    const sub = { endpoint, ...keys };
    if (!validSub(sub, hub.push.hosts)) fail(400, 'bad_push', 'Esse navegador usa um serviço de notificação que a Sintonia não conhece.');
    store.savePushSub(c.get('tokenHash'), me.id, { ...sub, quiet: hub.presenceOf(me.id) === 'dnd' });
    return c.json({ on: true });
  });

  app.delete('/push', (c) => {
    store.deletePushSub(c.get('tokenHash'));
    return c.json({ on: false });
  });

  app.post('/push/test', (c) => {
    if (!allow(`push-test:${c.get('user').id}`, 4, 0.1)) fail(429, 'slow_down', 'Calma! Tente de novo daqui a pouco.');
    if (!hub.push.test(c.get('tokenHash'))) fail(400, 'push_off', 'O aviso ainda não está ligado neste aparelho.');
    return c.json({ ok: true });
  });

  app.post('/me/password', async (c) => {
    const me = c.get('user');
    const input = await body(c, schemas.password);
    if (!(await verifyPassword(input.current, me.password_hash))) {
      fail(400, 'bad_password', 'A senha atual não confere.', 'current');
    }
    store.setPassword(me.id, await hashPassword(input.next));
    store.deleteOtherSessions(me.id, c.get('tokenHash'));
    return c.json({ ok: true });
  });

  /**
   * Confere o upload que vai para o perfil: é da pessoa, cabe no limite, o
   * recorte está dentro da imagem e no formato certo (quadrado ou 3:1). A
   * url sai daqui, nunca do que o app mandou.
   */
  function toProfileMedia(userId: string, input: z.infer<typeof profileMedia>, slot: 'avatar' | 'banner'): ProfileMedia {
    const field = slot === 'avatar' ? 'avatarAnim' : 'banner';
    const row = store.profileUpload(input.id, userId);
    if (!row) fail(400, 'bad_upload', 'Essa imagem não está mais disponível. Escolha de novo.', field);
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(join(uploads.dir, row!.file));
    } catch {
      fail(400, 'bad_upload', 'Essa imagem não está mais disponível. Escolha de novo.', field);
    }
    const animated = isAnimatedImage(bytes!);
    if (slot === 'avatar' && !animated) fail(400, 'not_animated', 'Essa imagem não é animada.', field);
    const max = animated ? LIMITS.profileAnimBytesMax : LIMITS.bannerBytesMax;
    if (row!.size > max) fail(413, 'too_big', `Imagem grande demais (máx. ${Math.round(max / 1024 / 1024)} MB).`, field);
    const { x, y, w, h } = input.crop;
    if (x + w > 1.001 || y + h > 1.001) fail(400, 'bad_crop', 'O recorte saiu da imagem.', field);
    const ratio = (w * row!.width) / (h * row!.height);
    const want = slot === 'avatar' ? 1 : BANNER_RATIO;
    if (Math.abs(ratio / want - 1) > 0.04) fail(400, 'bad_crop', 'O recorte está no formato errado.', field);
    const r = (v: number) => Math.round(v * 1e5) / 1e5;
    return {
      id: row!.id,
      url: `/uploads/${row!.file}`,
      width: row!.width,
      height: row!.height,
      crop: { x: r(x), y: r(y), w: r(Math.min(w, 1 - x)), h: r(Math.min(h, 1 - y)) },
      animated,
    };
  }

  // ------------------------------------------------------------ helpers ---
  /** Membro do servidor; com `perm`, também precisa ter a permissão. */
  function requireMember(serverId: string, userId: string, perm?: PermKey) {
    const m = store.member(serverId, userId);
    if (!m) fail(404, 'not_found', 'Servidor não encontrado.');
    if (perm && !hasPerm(store.permsOf(serverId, userId), perm)) fail(403, 'forbidden', 'Seu cargo não deixa fazer isso.');
    return m!;
  }

  function requireChannel(channelId: string, userId: string, perm?: PermKey) {
    const ch = store.channel(channelId);
    // canal fechado responde igual a canal que não existe: nem o nome vaza
    if (!ch || !store.canSee(ch, userId)) fail(404, 'not_found', 'Canal não encontrado.');
    const member = requireMember(ch!.serverId, userId, perm);
    return { ch: ch!, member };
  }

  /** Canais de texto que todo mundo vê, tirando este (sempre sobra um, senão quem é novo não vê nada). */
  const openText = (serverId: string, except: string) => store.channelsOf(serverId).filter((x) => x.type === 'text' && !x.roles && x.id !== except);

  /** Os cargos de um canal fechado: existem neste servidor, e quem fecha continua enxergando. */
  function channelRoleIds(serverId: string, userId: string, ids: string[] | null): string[] | null {
    if (!ids) return null;
    const ctx = store.permContext(serverId)!;
    const roles = [...new Set(ids)].filter((id) => ctx.roles.some((r) => r.id === id));
    if (!canSeeChannel(ctx, { roles }, userId, store.roleIdsOf(serverId, userId))) {
      fail(400, 'locked_out', 'Escolha também um cargo seu, senão você mesmo perde o canal.');
    }
    return roles;
  }

  const can = (serverId: string, userId: string, perm: PermKey) => hasPerm(store.permsOf(serverId, userId), perm);

  /** Mexer em alguém só vale para quem está abaixo de você (o dono está acima de todos). */
  function requireAbove(serverId: string, actorId: string, targetId: string) {
    if (store.topOf(serverId, actorId) <= store.topOf(serverId, targetId)) {
      fail(403, 'forbidden', 'Essa pessoa está no mesmo nível ou acima de você na hierarquia.');
    }
  }

  /** Cargo do servidor que eu posso editar: abaixo do meu cargo mais alto. */
  function requireRole(roleId: string, userId: string) {
    const role = store.role(roleId);
    if (!role) fail(404, 'not_found', 'Esse cargo não existe mais.');
    requireMember(role!.serverId, userId, 'manageRoles');
    if (role!.position >= store.topOf(role!.serverId, userId)) fail(403, 'forbidden', 'Esse cargo está no mesmo nível ou acima do seu.');
    return role!;
  }

  /** Só dá ou tira permissão que você mesmo tem. */
  function requireOwnPerms(serverId: string, userId: string, changed: number) {
    if (changed & ~store.permsOf(serverId, userId)) fail(403, 'forbidden', 'Você não pode mexer numa permissão que não tem.');
  }

  function requireUniqueRoleName(serverId: string, name: string, except?: string) {
    if (store.rolesOf(serverId).some((r) => r.id !== except && r.name.toLowerCase() === name.toLowerCase())) {
      fail(409, 'taken', 'Já existe um cargo com esse nome.', 'name');
    }
  }

  /**
   * Avisa todo mundo da lista nova de cargos. Quem ganhou ou perdeu o "admin"
   * de antes (o app antigo decide a tela por ele) recebe o membro atualizado.
   */
  function broadcastRoles(serverId: string, before?: Map<string, string>) {
    hub.toServer(serverId, { t: 'roles.update', serverId, roles: store.rolesOf(serverId), basePerms: store.basePerms(serverId) });
    if (!before) return;
    for (const member of store.membersOf(serverId)) {
      if (before.get(member.userId) !== member.role) hub.toServer(serverId, { t: 'member.update', member });
    }
  }
  const legacySnapshot = (serverId: string) => new Map(store.membersOf(serverId).map((m) => [m.userId, m.role]));

  // ----------------------------------------------------------- servers ---
  app.post('/servers', async (c) => {
    const me = c.get('user');
    const input = await body(c, schemas.createServer);
    if (store.serverCountOf(me.id) >= LIMITS.serversPerUser) {
      fail(403, 'limit', `Você já está em ${LIMITS.serversPerUser} servidores — o máximo.`);
    }
    const id = store.createServer(
      me.id,
      input.name,
      input.accent || ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
      input.icon ?? null,
      input.template as ServerTemplate,
    );
    const server = store.serverFor(id, me.id)!;
    hub.toUser(me.id, { t: 'server.create', server, members: store.membersOf(id), users: store.usersOfServer(id) });
    return c.json(server, 201);
  });

  app.patch('/servers/:id', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageServer');
    const patch = await body(c, schemas.updateServer);
    const server = store.updateServer(id, patch);
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  // ------------------------------------------ edit do xeque-mate do servidor ---
  /** O trecho de música (WAV que o app recorta, até LIMITS.mateMusicSeconds). Bytes crus, como as imagens. */
  app.post(
    '/servers/:id/mate/music',
    bodyLimit({
      maxSize: LIMITS.mateMusicBytesMax,
      onError: (c) => c.json({ error: 'too_big', message: 'Trecho grande demais.' } satisfies ApiError, 413),
    }),
    async (c) => {
      const me = c.get('user');
      const id = c.req.param('id');
      requireMember(id, me.id, 'manageServer');
      if (!allow(`mate:${me.id}`, 10, 0.1)) fail(429, 'slow_down', 'Calma! Muitas trocas de uma vez.');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const secs = wavSeconds(bytes);
      if (secs === null) fail(400, 'not_audio', 'Esse áudio não veio no formato certo. Escolha a música de novo.');
      if (secs! > LIMITS.mateMusicSeconds + 0.5) fail(400, 'too_long', `O trecho passa de ${LIMITS.mateMusicSeconds} segundos.`);
      if (!uploads.fitsUser(me, bytes.length)) fail(413, 'user_full', 'Seus arquivos já ocupam o espaço que cabe por pessoa.');
      if (!uploads.fits(bytes.length)) fail(413, 'full', 'O servidor está sem espaço para arquivos agora.');
      const name = (c.req.query('name') || 'música').replace(/[\u0000-\u001f]/g, '').slice(0, 120);
      const file = uploads.save(me.id, bytes, { mime: 'audio/wav', ext: 'wav' }, { width: 1, height: 1, name });
      const server = store.setServerMate(id, 'music', { id: file.id, url: file.url, name });
      hub.toServer(id, { t: 'server.update', server });
      return c.json(server);
    },
  );

  // ------------------------------------------------- sons do servidor ---
  // Os sons chegam como WAV mono que o app recorta (até LIMITS.soundSeconds),
  // em bytes crus, como a música do xeque-mate.
  const soundLimit = bodyLimit({
    maxSize: LIMITS.soundBytesMax,
    onError: (c) => c.json({ error: 'too_big', message: 'Som grande demais.' } satisfies ApiError, 413),
  });
  /** Confere o WAV e guarda no disco. */
  async function saveSound(c: Context<Env>, me: UserRow, name: string) {
    if (!allow(`sound:${me.id}`, 20, 0.2)) fail(429, 'slow_down', 'Calma! Muitos sons de uma vez.');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const secs = wavSeconds(bytes);
    if (secs === null) fail(400, 'not_audio', 'Esse áudio não veio no formato certo. Escolha o som de novo.');
    if (secs! > LIMITS.soundSeconds + 0.3) fail(400, 'too_long', `O som passa de ${LIMITS.soundSeconds} segundos.`);
    if (!uploads.fitsUser(me, bytes.length)) fail(413, 'user_full', 'Seus arquivos já ocupam o espaço que cabe por pessoa.');
    if (!uploads.fits(bytes.length)) fail(413, 'full', 'O servidor está sem espaço para arquivos agora.');
    const file = uploads.save(me.id, bytes, { mime: 'audio/wav', ext: 'wav' }, { width: 1, height: 1, name });
    return { file, secs: Math.round(secs! * 100) / 100 };
  }
  const soundName = (raw: string | undefined, fallback: string) =>
    (raw || fallback)
      .replace(/[\u0000-\u001f]/g, '')
      .trim()
      .slice(0, LIMITS.soundNameMax) || fallback;
  const soundEmoji = (raw: string | undefined) => (raw || '').replace(/[\u0000-\u001f\s]/g, '').slice(0, 16);

  /** Troca um som da sala: entrar, sair, mutar, desmutar, ou a entrada/saída de um efeito. */
  app.post('/servers/:id/sounds/:slot', soundLimit, async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const slot = c.req.param('slot') as ServerSoundSlot;
    if (!SERVER_SOUND_SLOTS.includes(slot)) fail(404, 'not_found', 'Não existe.');
    requireMember(id, me.id, 'manageSounds');
    const name = soundName(c.req.query('name'), 'som');
    const { file } = await saveSound(c, me, name);
    const server = store.setServerSound(id, slot, { id: file.id, url: file.url, name });
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  /** Volta um som da sala para o da Sintonia. */
  app.delete('/servers/:id/sounds/:slot', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const slot = c.req.param('slot') as ServerSoundSlot;
    if (!SERVER_SOUND_SLOTS.includes(slot)) fail(404, 'not_found', 'Não existe.');
    requireMember(id, me.id, 'manageSounds');
    const server = store.setServerSound(id, slot, null);
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  /** Um efeito sonoro novo (nome e emoji vão no endereço, o WAV no corpo). */
  app.post('/servers/:id/soundboard', soundLimit, async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageSounds');
    if (store.soundboardOf(id).length >= LIMITS.soundboardMax) fail(403, 'limit', `Já tem ${LIMITS.soundboardMax} efeitos, o máximo. Tire algum para pôr outro.`);
    const name = soundName(c.req.query('name'), 'efeito');
    const { file, secs } = await saveSound(c, me, name);
    store.addBoardSound(id, me.id, { name, emoji: soundEmoji(c.req.query('emoji')), uploadId: file.id, url: file.url, seconds: secs });
    const server = store.updateServer(id, {});
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server, 201);
  });

  app.patch('/servers/:id/soundboard/:soundId', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageSounds');
    const patch = await body(c, schemas.boardSound);
    if (!store.boardSound(id, c.req.param('soundId'))) fail(404, 'not_found', 'Esse som não existe mais.');
    store.renameBoardSound(id, c.req.param('soundId'), {
      name: patch.name === undefined ? undefined : soundName(patch.name, 'efeito'),
      emoji: patch.emoji === undefined ? undefined : soundEmoji(patch.emoji),
    });
    const server = store.updateServer(id, {});
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  app.delete('/servers/:id/soundboard/:soundId', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageSounds');
    for (const userId of store.deleteBoardSound(id, c.req.param('soundId'))) {
      const member = store.member(id, userId);
      if (member) hub.toServer(id, { t: 'member.update', member });
    }
    const server = store.updateServer(id, {});
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  /** O efeito que toca quando eu entro numa sala deste servidor (null = o da sala). */
  app.put('/servers/:id/entry-sound', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id);
    const { soundId } = await body(c, schemas.entrySound);
    if (soundId && !store.boardSound(id, soundId)) fail(404, 'not_found', 'Esse som não existe mais.');
    const member = store.setEntrySound(id, me.id, soundId)!;
    hub.toServer(id, { t: 'member.update', member });
    return c.json(member);
  });

  /** Uma imagem (enviada antes em /uploads) e onde fica o rosto nela: a lousa (wall), a mesa (image) ou as cenas 3 e 4. */
  app.put('/servers/:id/mate/:slot{image|wall|shot3|shot4}', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const slot = c.req.param('slot') as 'image' | 'wall' | 'shot3' | 'shot4';
    requireMember(id, me.id, 'manageServer');
    const { upload, face } = await body(c, schemas.mateImage);
    const row = store.unusedUpload(upload, me.id);
    if (!row) fail(400, 'bad_upload', 'Essa imagem não está mais disponível. Escolha de novo.');
    const server = store.setServerMate(id, slot, { id: row!.id, url: toAttachment(row!).url, face });
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  /** Volta a música ou uma das imagens para a da Sintonia. */
  app.delete('/servers/:id/mate/:slot', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const slot = c.req.param('slot');
    if (!isMateSlot(slot)) fail(404, 'not_found', 'Não existe.');
    requireMember(id, me.id, 'manageServer');
    const server = store.setServerMate(id, slot as MateSlot, null);
    hub.toServer(id, { t: 'server.update', server });
    return c.json(server);
  });

  app.delete('/servers/:id', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id);
    if (store.serverRow(id)!.owner_id !== me.id) fail(403, 'forbidden', 'Só o dono apaga o servidor.');
    const former = store.memberIds(id);
    store.deleteServer(id);
    hub.serverDeleted(id, former);
    return c.json({ ok: true });
  });

  app.post('/servers/:id/leave', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const m = requireMember(id, me.id);
    if (m.role === 'owner') fail(400, 'owner', 'Quem criou o servidor não pode sair. Apague o servidor.');
    expel(store, hub, id, me.id);
    return c.json({ ok: true });
  });

  app.patch('/servers/:id/members/:userId', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    // App antigo: "Tornar admin / Tirar admin", só para o dono.
    requireMember(id, me.id);
    if (store.serverRow(id)!.owner_id !== me.id) fail(403, 'forbidden', 'Você não tem permissão para isso.');
    const target = requireMember(id, c.req.param('userId'));
    if (target.role === 'owner') fail(400, 'owner', 'O dono continua dono.');
    const { role } = await body(c, schemas.role);
    const rolesBefore = store.roleCount(id);
    const member = hub.changeAccess(id, () => store.setLegacyRole(id, target.userId, role));
    if (store.roleCount(id) !== rolesBefore) broadcastRoles(id);
    hub.toServer(id, { t: 'member.update', member });
    return c.json(member);
  });

  // ----------------------------------------------------------- cargos ---
  app.post('/servers/:id/roles', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageRoles');
    const input = await body(c, schemas.newRole);
    if (store.roleCount(id) >= LIMITS.rolesPerServer) fail(403, 'limit', `No máximo ${LIMITS.rolesPerServer} cargos por servidor.`);
    requireUniqueRoleName(id, input.name);
    requireOwnPerms(id, me.id, input.perms ?? 0);
    const before = legacySnapshot(id);
    const role = store.createRole(id, input);
    broadcastRoles(id, before);
    return c.json(role, 201);
  });

  app.patch('/roles/:id', async (c) => {
    const me = c.get('user');
    const role = requireRole(c.req.param('id'), me.id);
    const patch = await body(c, schemas.editRole);
    if (patch.name !== undefined) requireUniqueRoleName(role.serverId, patch.name, role.id);
    if (patch.perms !== undefined) requireOwnPerms(role.serverId, me.id, patch.perms ^ role.perms);
    const before = legacySnapshot(role.serverId);
    const updated = hub.changeAccess(role.serverId, () => store.updateRole(role.id, patch));
    broadcastRoles(role.serverId, before);
    return c.json(updated);
  });

  app.delete('/roles/:id', (c) => {
    const me = c.get('user');
    const role = requireRole(c.req.param('id'), me.id);
    const holders = store.roleMemberIds(role.id);
    const before = legacySnapshot(role.serverId);
    const listed = store.channelsOf(role.serverId).filter((ch) => ch.roles?.includes(role.id));
    hub.changeAccess(role.serverId, () => store.deleteRole(role.id));
    for (const { id } of listed) hub.toChannel(id, { t: 'channel.update', channel: store.channel(id)! });
    broadcastRoles(role.serverId, before);
    // quem tinha o cargo: o membro chega sem ele
    for (const userId of holders) {
      const member = store.member(role.serverId, userId);
      if (member && before.get(userId) === member.role) hub.toServer(role.serverId, { t: 'member.update', member });
    }
    return c.json({ ok: true });
  });

  /** Arrastar na hierarquia: todos os cargos, do mais alto para o mais baixo. */
  app.patch('/servers/:id/role-order', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageRoles');
    const { ids } = await body(c, schemas.roleOrder);
    const current = store.rolesOf(id);
    const same = ids.length === current.length && new Set(ids).size === ids.length && current.every((r) => ids.includes(r.id));
    if (!same) fail(409, 'stale', 'Os cargos mudaram enquanto você arrastava. Tente de novo.');
    // o que está no seu nível ou acima não sai do lugar
    const top = store.topOf(id, me.id);
    for (const r of current) {
      const next = ids.length - ids.indexOf(r.id);
      if (r.position >= top && next !== r.position) fail(403, 'forbidden', 'Você só mexe nos cargos abaixo do seu.');
    }
    store.reorderRoles(id, ids);
    broadcastRoles(id);
    return c.json({ roles: store.rolesOf(id) });
  });

  /** O que "todos" pode. */
  app.patch('/servers/:id/base-perms', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageRoles');
    const input = await body(c, schemas.basePerms);
    requireOwnPerms(id, me.id, input.perms ^ store.basePerms(id));
    const before = legacySnapshot(id);
    hub.changeAccess(id, () => store.setBasePerms(id, input.perms));
    broadcastRoles(id, before);
    return c.json({ basePerms: input.perms });
  });

  /** Dar (PUT) ou tirar (DELETE) um cargo de alguém. */
  function memberRoleRoute(add: boolean) {
    return (c: Context<Env>) => {
      const me = c.get('user');
      const id = c.req.param('id')!;
      const userId = c.req.param('userId')!;
      const role = requireRole(c.req.param('roleId')!, me.id);
      if (role.serverId !== id) fail(404, 'not_found', 'Esse cargo não é deste servidor.');
      requireMember(id, userId);
      if (userId !== me.id) requireAbove(id, me.id, userId);
      hub.changeAccess(id, () => (add ? store.addMemberRole(id, userId, role.id) : store.removeMemberRole(id, userId, role.id)));
      const member = store.member(id, userId)!;
      hub.toServer(id, { t: 'member.update', member });
      return c.json(member);
    };
  }
  app.put('/servers/:id/members/:userId/roles/:roleId', memberRoleRoute(true));
  app.delete('/servers/:id/members/:userId/roles/:roleId', memberRoleRoute(false));

  // Apelido dentro do servidor: o próprio, qualquer pessoa muda; o dos outros,
  // só quem tem a permissão e está acima na hierarquia. Vazio tira o apelido.
  app.put('/servers/:id/members/:userId/nick', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const userId = c.req.param('userId');
    requireMember(id, me.id);
    requireMember(id, userId);
    if (userId !== me.id) {
      requireMember(id, me.id, 'manageNicks');
      requireAbove(id, me.id, userId);
    }
    if (!allow(`nick:${me.id}`, 10, 0.5)) fail(429, 'slow_down', 'Calma! Muitas trocas de apelido de uma vez.');
    const { nick } = await body(c, schemas.nick);
    const member = store.setNick(id, userId, nick);
    hub.toServer(id, { t: 'member.update', member });
    return c.json(member);
  });

  app.delete('/servers/:id/members/:userId', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'kick');
    const target = requireMember(id, c.req.param('userId'));
    if (target.role === 'owner') fail(403, 'forbidden', 'Não dá para remover o dono do servidor.');
    requireAbove(id, me.id, target.userId);
    expel(store, hub, id, target.userId);
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------- channels ---
  app.post('/servers/:id/channels', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageChannels');
    const input = await body(c, schemas.createChannel);
    if (store.channelCount(id) >= LIMITS.channelsPerServer) fail(403, 'limit', 'Esse servidor já tem canais demais.');
    const name = input.type !== 'voice' ? slugChannel(input.name) : input.name;
    const roles = channelRoleIds(id, me.id, input.roles);
    const channel = store.tx(() => {
      const created = store.createChannel(id, name, input.type, input.topic);
      if (roles) store.setChannelRoles(created.id, roles);
      return store.channel(created.id)!;
    });
    hub.toChannel(channel.id, { t: 'channel.create', channel });
    return c.json(channel, 201);
  });

  // Arrastar para reordenar: a lista inteira de um tipo (texto ou voz), na ordem nova.
  app.patch('/servers/:id/channel-order', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'manageChannels');
    const input = await body(c, schemas.channelOrder);
    // a lista de tarefas mora na seção de texto: entra na mesma ordem
    const all = store.channelsOf(id).filter((ch) => (input.type === 'voice' ? ch.type === 'voice' : ch.type !== 'voice'));
    const current = all.filter((ch) => store.canSee(ch, me.id)).map((ch) => ch.id);
    const same = input.ids.length === current.length && new Set(input.ids).size === current.length && input.ids.every((x) => current.includes(x));
    if (!same) fail(409, 'stale', 'Os canais mudaram enquanto você arrastava. Tente de novo.');
    // os fechados que a pessoa não enxerga ficam onde estavam, entre os outros
    const next = [...input.ids];
    const changed = store.reorderChannels(all.map((ch) => (current.includes(ch.id) ? next.shift()! : ch.id)));
    for (const channel of changed) hub.toChannel(channel.id, { t: 'channel.update', channel });
    return c.json({ ok: true, changed: changed.length });
  });

  app.patch('/channels/:id', async (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'manageChannels');
    const patch = await body(c, schemas.updateChannel);
    if (patch.name && ch.type !== 'voice') patch.name = slugChannel(patch.name);
    if (patch.roles === undefined) store.updateChannel(ch.id, patch);
    else {
      const roles = channelRoleIds(ch.serverId, me.id, patch.roles);
      if (roles && ch.type === 'text' && !ch.roles && !openText(ch.serverId, ch.id).length) {
        fail(400, 'last', 'Deixe pelo menos um canal de texto aberto para todos.');
      }
      hub.changeAccess(ch.serverId, () => {
        store.updateChannel(ch.id, patch);
        store.setChannelRoles(ch.id, roles);
      });
    }
    const channel = store.channel(ch.id)!;
    hub.toChannel(ch.id, { t: 'channel.update', channel });
    return c.json(channel);
  });

  app.delete('/channels/:id', (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'manageChannels');
    if (ch.type === 'text' && !openText(ch.serverId, ch.id).length) fail(400, 'last', 'O servidor precisa de pelo menos um canal de texto aberto para todos.');
    hub.kickChannelVoice(ch.id);
    const audience = store.channelAudience(ch);
    store.deleteChannel(ch.id);
    hub.toUsers(audience, { t: 'channel.delete', serverId: ch.serverId, channelId: ch.id });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------- messages ---
  app.get('/channels/:id/messages', (c) => {
    const me = c.get('user');
    // Canal de voz também tem chat: o "chat da sala", para link, print e zoeira na call.
    const { ch } = requireChannel(c.req.param('id'), me.id);
    const { at, limit } = pageOf(c, (id) => store.message(id)?.channelId === ch.id);
    const { messages, hasMore, hasNewer } = store.messages(ch.id, at, limit);
    return c.json({ messages, hasMore, hasNewer });
  });

  app.post('/channels/:id/messages', async (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'send');
    if (ch.type === 'tasks') fail(400, 'tasks', 'Esse canal é uma lista de tarefas. Atualize a Sintonia para usar.');
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.message);
    if ((input.attachments.length || input.gif) && !can(ch.serverId, me.id, 'attach')) fail(403, 'forbidden', 'Seu cargo não deixa mandar imagens.');
    requireOwnUploads(input.attachments, me.id);
    const original = replyTarget(input.replyTo, store.message(input.replyTo ?? ''), ch.id);
    const ping = Boolean(original && input.replyPing && original.authorId !== me.id);
    const mentions = withPing(input.gif ? undefined : store.resolveMentions(ch.serverId, me.id, input.content), ping ? original!.authorId : null);
    // modo RPG: "d20", "2d6+3", "1d20+FOR ataque" já rolam o dado
    const roll = input.gif || input.attachments.length ? null : chatRoll(store, ch.serverId, me.id, input.content);
    if (roll) {
      const message = store.createMessage(ch.id, me.id, rollText(roll), undefined, { ...extraOf(undefined, original, ping), roll });
      hub.toChannel(ch.id, { t: 'message.create', message, author: store.publicUser(me.id)! });
      return c.json(message, 201);
    }
    const created = store.createMessage(ch.id, me.id, input.content, mentions, extraOf(input.gif, original, ping));
    store.claimAttachments(input.attachments, me.id, created.id);
    const message = store.message(created.id)!;
    const author = store.publicUser(me.id)!;
    hub.toChannel(ch.id, { t: 'message.create', message, author });
    hub.push.message(message, author);
    return c.json(message, 201);
  });

  // ----------------------------------------------------------- comandos ---
  /** /dado, /moeda, /sortear e /eu: o servidor sorteia e escreve a mensagem. */
  app.post('/channels/:id/command', async (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'send');
    if (ch.type === 'tasks') fail(400, 'tasks', 'Comando não funciona na lista de tarefas.');
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.command);
    // só entra no sorteio quem eu posso ver no ar: quem se escondeu não aparece por aqui
    const online = store.membersOf(ch.serverId).filter((m) => m.userId === me.id || (hub.presenceFor(m.userId, me.id) !== 'offline' && store.canSee(ch, m.userId)));
    const { content, roll } = runCommand(input.name, input.args, () => online.map((m) => m.nick || store.publicUser(m.userId)?.displayName || ''));
    const mentions = input.name === 'eu' ? store.resolveMentions(ch.serverId, me.id, content) : undefined;
    const message = store.createMessage(ch.id, me.id, content, mentions, { roll });
    hub.toChannel(ch.id, { t: 'message.create', message, author: store.publicUser(me.id)! });
    return c.json(message, 201);
  });

  /** /limpar: apaga as últimas mensagens (de todo mundo ou de uma pessoa). */
  app.post('/channels/:id/clear', async (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'manageMessages');
    if (!allow(`clear:${me.id}`, 5, 0.1)) fail(429, 'slow_down', 'Calma! Espere um pouco para limpar de novo.');
    const { count, userId } = await body(c, schemas.clear);
    const list = store.lastMessages(ch.id, count, userId);
    for (const msg of list) removeMessage(store, hub, msg);
    setImmediate(() => uploads.gc());
    return c.json({ deleted: list.length });
  });

  // ----------------------------------------------------- lista de tarefas ---
  // Qualquer membro adiciona e marca; editar o texto e apagar: quem criou,
  // ou dono e admins.
  function requireTaskChannel(channelId: string, userId: string) {
    const out = requireChannel(channelId, userId);
    if (out.ch.type !== 'tasks') fail(400, 'not_tasks', 'Esse canal não é uma lista de tarefas.');
    return out;
  }
  function requireTask(taskId: string, userId: string) {
    const task = store.task(taskId);
    if (!task) fail(404, 'not_found', 'Essa tarefa não existe mais.');
    const { ch, member } = requireTaskChannel(task!.channelId, userId);
    return { task: task!, ch, member };
  }

  app.get('/channels/:id/tasks', (c) => {
    const me = c.get('user');
    const { ch } = requireTaskChannel(c.req.param('id'), me.id);
    return c.json({ tasks: store.tasks(ch.id) });
  });

  app.post('/channels/:id/tasks', async (c) => {
    const me = c.get('user');
    const { ch } = requireTaskChannel(c.req.param('id'), me.id);
    if (!can(ch.serverId, me.id, 'send')) fail(403, 'forbidden', 'Seu cargo não deixa escrever aqui.');
    if (!allow(`task:${me.id}`, 20, 2)) fail(429, 'slow_down', 'Calma! Muitas tarefas de uma vez.');
    const input = await body(c, schemas.newTask);
    if (store.taskCount(ch.id) >= LIMITS.tasksPerChannel) fail(403, 'limit', `Essa lista já tem ${LIMITS.tasksPerChannel} tarefas, o máximo.`);
    const task = store.createTask(ch.id, input.text, me.id);
    hub.toChannel(ch.id, { t: 'task.upsert', serverId: ch.serverId, task });
    return c.json(task, 201);
  });

  app.patch('/tasks/:id', async (c) => {
    const me = c.get('user');
    const { task, ch } = requireTask(c.req.param('id'), me.id);
    if (!allow(`task:${me.id}`, 30, 3)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const patch = await body(c, schemas.editTask);
    if (patch.text !== undefined && task.createdBy !== me.id && !can(ch.serverId, me.id, 'manageTasks')) {
      fail(403, 'forbidden', 'Só quem criou a tarefa (ou um admin) muda o texto dela.');
    }
    const updated = store.updateTask(task.id, patch, me.id);
    hub.toChannel(ch.id, { t: 'task.upsert', serverId: ch.serverId, task: updated });
    return c.json(updated);
  });

  /** Arrastar na lista: a tarefa vai para logo antes de `before` (null = fim). */
  app.post('/tasks/:id/move', async (c) => {
    const me = c.get('user');
    const { task, ch } = requireTask(c.req.param('id'), me.id);
    if (task.createdBy !== me.id && !can(ch.serverId, me.id, 'manageTasks')) {
      fail(403, 'forbidden', 'Só quem criou a tarefa (ou quem organiza as tarefas) muda ela de lugar.');
    }
    if (!allow(`task:${me.id}`, 30, 3)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const { before } = await body(c, schemas.moveTask);
    if (before === task.id) return c.json({ tasks: [task] });
    if (before && store.task(before)?.channelId !== ch.id) fail(409, 'stale', 'A lista mudou enquanto você arrastava. Tente de novo.');
    const changed = store.moveTask(task.id, before);
    for (const t of changed) hub.toChannel(ch.id, { t: 'task.upsert', serverId: ch.serverId, task: t });
    return c.json({ tasks: changed });
  });

  app.delete('/tasks/:id', (c) => {
    const me = c.get('user');
    const { task, ch } = requireTask(c.req.param('id'), me.id);
    if (task.createdBy !== me.id && !can(ch.serverId, me.id, 'manageTasks')) fail(403, 'forbidden', 'Só quem criou a tarefa (ou um admin) apaga ela.');
    store.deleteTask(task.id);
    hub.toChannel(ch.id, { t: 'task.delete', serverId: ch.serverId, channelId: ch.id, taskId: task.id });
    return c.json({ ok: true });
  });

  /**
   * Transforma um canal de texto em lista de tarefas: cria um canal de tarefas
   * novo (o de texto fica como estava) com uma tarefa por mensagem, ou por
   * item, quando a mensagem é uma lista. "[x]", "✅" ou ~~riscado~~ chegam
   * concluídas.
   */
  app.post('/channels/:id/to-tasks', (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'manageChannels');
    if (ch.type !== 'text') fail(400, 'not_text', 'Só canal de texto vira lista de tarefas.');
    if (store.channelCount(ch.serverId) >= LIMITS.channelsPerServer) fail(403, 'limit', 'Esse servidor já tem canais demais.');
    const items = store
      .allMessages(ch.id)
      .flatMap((m) => tasksFromMessage(m.content).map((t) => ({ ...t, by: m.authorId, at: m.createdAt })))
      .slice(0, LIMITS.tasksPerChannel);
    const channel = store.tx(() => {
      const created = store.createChannel(ch.serverId, ch.name, 'tasks', `Tarefas de #${ch.name}`.slice(0, LIMITS.topicMax));
      for (const it of items) store.createTask(created.id, it.text, it.by, { done: it.done, at: it.at });
      if (ch.roles) store.setChannelRoles(created.id, ch.roles); // a cópia fica fechada igual ao original
      return store.channel(created.id)!;
    });
    hub.toChannel(channel.id, { t: 'channel.create', channel });
    return c.json({ channel, count: items.length }, 201);
  });

  /** As imagens anexadas têm que ser da pessoa e ainda não usadas. */
  function requireOwnUploads(ids: string[], userId: string) {
    const unique = [...new Set(ids)];
    if (unique.length !== ids.length || store.unclaimedOwned(unique, userId) !== unique.length) {
      fail(400, 'bad_attachment', 'Alguma imagem não está mais disponível. Anexe de novo.');
    }
  }

  // ------------------------------------------------------------ imagens ---
  app.post(
    '/uploads',
    bodyLimit({
      maxSize: LIMITS.attachmentBytesMax,
      onError: (c) => c.json({ error: 'too_big', message: 'Imagem grande demais (máx. 8 MB).' } satisfies ApiError, 413),
    }),
    async (c) => {
      const me = c.get('user');
      if (!allow(`upload:${me.id}`, 15, 0.3)) fail(429, 'slow_down', 'Muitas imagens de uma vez. Espere um pouco.');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!bytes.length) fail(400, 'empty', 'Arquivo vazio.');
      const kind = detectImage(bytes);
      if (!kind) fail(400, 'not_image', 'Só dá para mandar imagem: PNG, JPEG, GIF ou WebP.');
      if (!uploads.fitsUser(me, bytes.length)) {
        const mb = Math.round(uploads.userLimit(me.created_at) / 1024 / 1024);
        fail(413, 'user_full', `Suas imagens já ocupam os ${mb} MB que cabem por pessoa. Apague mensagens antigas com imagem.`);
      }
      if (!uploads.fits(bytes.length)) fail(413, 'full', 'O servidor está sem espaço para imagens agora.');
      const dim = (v: string | undefined) => Math.max(1, Math.min(20000, Math.round(Number(v) || 1)));
      const attachment = uploads.save(me.id, bytes, kind!, {
        width: dim(c.req.query('w')),
        height: dim(c.req.query('h')),
        name: (c.req.query('name') || '').replace(/[\u0000-\u001f]/g, '').slice(0, 120),
      });
      return c.json(attachment, 201);
    },
  );

  // ------------------------------------------------------ recado de voz ---
  app.post(
    '/uploads/voice',
    bodyLimit({
      maxSize: LIMITS.voiceBytesMax,
      onError: (c) => c.json({ error: 'too_big', message: 'Recado grande demais.' } satisfies ApiError, 413),
    }),
    async (c) => {
      const me = c.get('user');
      if (!allow(`voice-note:${me.id}`, 10, 0.2)) fail(429, 'slow_down', 'Calma! Muitos recados de uma vez.');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const kind = detectAudio(bytes);
      if (!kind) fail(400, 'not_audio', 'Esse recado não veio num formato de áudio que dá para tocar.');
      const seconds = Number(c.req.query('secs'));
      if (!Number.isFinite(seconds) || seconds < 0.3) fail(400, 'too_short', 'Recado curto demais.');
      if (seconds > LIMITS.voiceSeconds + 1) fail(400, 'too_long', `O recado passa de ${LIMITS.voiceSeconds / 60} minutos.`);
      // a forma da onda: só base64, no máximo uma barrinha por byte
      const raw = (c.req.query('peaks') || '').replace(/[^A-Za-z0-9+/=_-]/g, '');
      const peaks = Buffer.from(raw, 'base64').subarray(0, LIMITS.voicePeaks).toString('base64');
      if (!uploads.fitsUser(me, bytes.length)) fail(413, 'user_full', 'Seus arquivos já ocupam o espaço que cabe por pessoa. Apague mensagens antigas com imagem ou áudio.');
      if (!uploads.fits(bytes.length)) fail(413, 'full', 'O servidor está sem espaço para arquivos agora.');
      const attachment = uploads.save(me.id, bytes, kind!, { width: 1, height: 1, name: 'recado de voz', seconds: Math.round(seconds * 10) / 10, peaks });
      return c.json(attachment, 201);
    },
  );

  // ---------------------------------------------- conversas privadas (DM) ---
  function requireDm(id: string, userId: string) {
    const t = store.dmThreadFor(id, userId);
    if (!t) fail(404, 'not_found', 'Conversa não encontrada.');
    return t!;
  }

  /** Quem foi bloqueado recebe a mesma resposta de "não dá", sem saber por quê. */
  function refuseBlocked(me: string, other: string) {
    if (store.isBlocking(me, other)) fail(403, 'blocked_by_me', 'Você bloqueou esta pessoa. Desbloqueie para conversar.');
    // bloqueio e "só quem já conversa comigo" dão a mesma resposta
    if (store.isBlocking(other, me) || !store.reaches(store.privacyOf(other).dm, other, me)) {
      fail(403, 'unavailable', 'Esta pessoa não está recebendo mensagens suas.');
    }
  }

  app.post('/dms', async (c) => {
    const me = c.get('user');
    const { userId } = await body(c, schemas.openDm);
    if (userId === me.id) fail(400, 'self', 'Não dá para mandar mensagem para você mesmo.');
    const other = store.publicUser(userId);
    if (!other) fail(404, 'not_found', 'Essa pessoa não existe.');
    if (!store.findDm(me.id, userId)) refuseBlocked(me.id, userId);
    // Conversa nova só com quem divide servidor (nada de spam de estranho).
    if (!store.findDm(me.id, userId) && !store.sharesServer(me.id, userId)) {
      fail(403, 'no_shared_server', 'Vocês precisam estar num mesmo servidor para conversar no privado.');
    }
    const { thread, created } = store.openDm(me.id, userId);
    if (created) {
      hub.toUser(me.id, { t: 'dm.create', thread, user: other! });
      hub.toUser(userId, { t: 'dm.create', thread: store.dmThreadFor(thread.id, userId)!, user: store.publicUser(me.id)! });
      hub.toUser(me.id, { t: 'presence', userId, status: hub.presenceFor(userId, me.id) });
      hub.toUser(userId, { t: 'presence', userId: me.id, status: hub.presenceFor(me.id, userId) });
    }
    return c.json(thread, created ? 201 : 200);
  });

  app.get('/dms/:id/messages', (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    const { at, limit } = pageOf(c, (id) => store.dmMessage(id)?.channelId === t.id);
    const { messages, hasMore, hasNewer } = store.dmMessages(t.id, at, limit);
    return c.json({ messages, hasMore, hasNewer });
  });

  app.post('/dms/:id/messages', async (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    refuseBlocked(me.id, t.userId);
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.message);
    requireOwnUploads(input.attachments, me.id);
    const original = replyTarget(input.replyTo, store.dmMessage(input.replyTo ?? ''), t.id);
    const first = !store.knows(me.id, t.userId);
    const created = store.createDmMessage(t.id, me.id, input.content, extraOf(input.gif, original, false));
    store.claimAttachments(input.attachments, me.id, created.id);
    const message = store.dmMessage(created.id)!;
    const author = store.publicUser(me.id)!;
    hub.toUsers([me.id, t.userId], { t: 'message.create', message, author });
    hub.push.message(message, author);
    if (first) hub.becameKnown(me.id, t.userId);
    return c.json(message, 201);
  });

  app.post('/dms/:id/command', async (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    refuseBlocked(me.id, t.userId);
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.command);
    const { content, roll } = runCommand(input.name, input.args, () => [me.id, t.userId].map((id) => store.publicUser(id)?.displayName ?? ''));
    const message = store.createDmMessage(t.id, me.id, content, { roll });
    hub.toUsers([me.id, t.userId], { t: 'message.create', message, author: store.publicUser(me.id)! });
    return c.json(message, 201);
  });

  // ------------------------------------------------------------ fixados ---
  app.put('/pins/:channelId', (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('channelId'), me.id);
    if (!store.pinsOf(me.id).includes(ch.id) && store.pinCount(me.id) >= LIMITS.pinsPerUser) {
      fail(403, 'limit', `No máximo ${LIMITS.pinsPerUser} canais fixados.`);
    }
    store.pin(me.id, ch.id);
    const pins = store.pinsOf(me.id);
    hub.toUser(me.id, { t: 'pins.update', pins });
    return c.json({ pins });
  });

  // nova ordem dos fixados (arrastando na lista): a lista inteira, na ordem nova
  app.put('/pins', async (c) => {
    const me = c.get('user');
    const { ids } = await body(c, schemas.pinOrder);
    store.reorderPins(me.id, ids);
    const pins = store.pinsOf(me.id);
    hub.toUser(me.id, { t: 'pins.update', pins });
    return c.json({ pins });
  });

  app.delete('/pins/:channelId', (c) => {
    const me = c.get('user');
    store.unpin(me.id, c.req.param('channelId'));
    const pins = store.pinsOf(me.id);
    hub.toUser(me.id, { t: 'pins.update', pins });
    return c.json({ pins });
  });

  /** Que pedaço da conversa pediram. `mine(id)`: essa mensagem é desta conversa? */
  function pageOf(c: Context, mine: (id: string) => boolean) {
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 50));
    const around = c.req.query('around') || null;
    if (around && !mine(around)) fail(404, 'not_found', 'Essa mensagem não existe mais.');
    return { limit, at: { around, before: c.req.query('before') || null, after: c.req.query('after') || null } };
  }

  /** A mensagem respondida: tem que existir e ser da mesma conversa. */
  function replyTarget(id: string | undefined, original: Message | null, where: string): Message | null {
    if (!id) return null;
    if (!original || original.channelId !== where) fail(404, 'reply_gone', 'A mensagem que você estava respondendo foi apagada.');
    if (original!.call) fail(400, 'invalid', 'Registro de ligação não dá para responder.');
    return original;
  }

  const extraOf = (gif: Message['gif'], original: Message | null, ping: boolean) =>
    gif || original ? { ...(gif ? { gif } : {}), ...(original ? { reply: { id: original.id, ...(ping ? { ping } : {}) } } : {}) } : undefined;

  /** Quem é respondido conta como marcado (a menos que quem respondeu tenha desligado o aviso). */
  function withPing(mentions: Mentions | undefined, userId: string | null): Mentions | undefined {
    if (!userId) return mentions;
    const m = mentions ?? { users: [], roles: [], everyone: false, online: false };
    return m.users.includes(userId) ? m : { ...m, users: [...m.users, userId] };
  }

  /** Texto vazio só vale se a mensagem tiver imagem. */
  function checkEdit(msg: Message, content: string) {
    if (msg.poll) fail(400, 'fixed', 'Enquete não dá para editar. Encerre e faça outra.');
    if (msg.gif || msg.call) fail(400, 'fixed', msg.gif ? 'GIF não dá para editar. Apague e mande outro.' : 'Registro de ligação não dá para editar.');
    if (msg.roll) fail(400, 'fixed', 'Resultado de comando não dá para editar.');
    if (!content && !msg.attachments.length) fail(400, 'invalid', 'Mensagem vazia.', 'content');
  }

  app.patch('/messages/:id', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const msg = store.message(id);
    if (msg) {
      const { ch } = requireChannel(msg.channelId, me.id);
      if (msg.authorId !== me.id) fail(403, 'forbidden', 'Só quem escreveu pode editar.');
      const { content } = await body(c, schemas.edit);
      checkEdit(msg, content);
      const message = store.editMessage(msg.id, content, withPing(store.resolveMentions(ch.serverId, me.id, content), msg.reply?.ping ? msg.reply.authorId : null));
      hub.toChannel(ch.id, { t: 'message.update', message });
      return c.json(message);
    }
    const dm = store.dmMessage(id);
    if (!dm) fail(404, 'not_found', 'Mensagem não encontrada.');
    const t = requireDm(dm!.channelId, me.id);
    if (dm!.authorId !== me.id) fail(403, 'forbidden', 'Só quem escreveu pode editar.');
    refuseBlocked(me.id, t.userId);
    const { content } = await body(c, schemas.edit);
    checkEdit(dm!, content);
    const message = store.editDmMessage(dm!.id, content);
    hub.toUsers([me.id, t.userId], { t: 'message.update', message });
    return c.json(message);
  });

  app.delete('/messages/:id', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const msg = store.message(id);
    if (msg) {
      const { ch } = requireChannel(msg.channelId, me.id);
      if (msg.authorId !== me.id && !can(ch.serverId, me.id, 'manageMessages')) fail(403, 'forbidden', 'Você não pode apagar isso.');
      removeMessage(store, hub, msg);
    } else {
      const dm = store.dmMessage(id);
      if (!dm) fail(404, 'not_found', 'Mensagem não encontrada.');
      requireDm(dm!.channelId, me.id);
      if (dm!.authorId !== me.id) fail(403, 'forbidden', 'Só quem escreveu pode apagar.');
      removeMessage(store, hub, dm!);
    }
    // As imagens da mensagem saem do disco na hora (não esperam a faxina).
    setImmediate(() => uploads.gc());
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------- busca ---
  /** Os filtros da busca, iguais para servidor e privado. */
  function searchOpts(c: Context, meId: string) {
    if (!allow(`search:${meId}`, 12, 2)) fail(429, 'slow_down', 'Calma! Muitas buscas de uma vez.');
    const q = (c.req.query('q') ?? '').slice(0, 200);
    const kind = c.req.query('has');
    const has: 'image' | 'link' | 'gif' | 'voice' | null = kind === 'image' || kind === 'link' || kind === 'gif' || kind === 'voice' ? kind : null;
    const opt = {
      q,
      from: c.req.query('from') || null,
      has,
      before: c.req.query('before') || null,
      limit: Math.min(50, Math.max(1, Number(c.req.query('limit')) || 25)),
    };
    if (!q.trim() && !opt.from && !opt.has) fail(400, 'invalid', 'Digite o que procurar.');
    return opt;
  }

  app.get('/servers/:id/search', (c) => {
    const me = c.get('user');
    const serverId = c.req.param('id');
    requireMember(serverId, me.id);
    const opt = searchOpts(c, me.id);
    const seen = store.channelsFor(serverId, me.id).map((ch) => ch.id);
    const only = c.req.query('in');
    const ids = only ? seen.filter((id) => id === only) : seen;
    return c.json(store.search({ table: 'messages', ids }, opt));
  });

  app.get('/dms/:id/search', (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    return c.json(store.search({ table: 'dm_messages', ids: [t.id] }, searchOpts(c, me.id)));
  });

  // ----------------------------------------------------------- reações ---
  /** Um emoji só (com tom de pele, bandeira, família…), nada de texto. */
  const EMOJI = /^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Component}\u200d\ufe0f\u20e3]+$/u;
  const isEmoji = (t: string) => t.length > 0 && t.length <= 32 && EMOJI.test(t) && /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(t);

  /** A mensagem (de canal ou do privado) e para quem avisar que as reações mudaram. */
  function reactionTarget(id: string, meId: string) {
    const msg = store.message(id);
    if (msg) {
      const { ch } = requireChannel(msg.channelId, meId);
      return { fresh: () => store.message(id)!, tell: (message: Message) => hub.toChannel(ch.id, { t: 'message.update', message }) };
    }
    const dm = store.dmMessage(id);
    if (!dm) fail(404, 'not_found', 'Essa mensagem não existe mais.');
    const t = requireDm(dm!.channelId, meId);
    refuseBlocked(meId, t.userId);
    return { fresh: () => store.dmMessage(id)!, tell: (message: Message) => hub.toUsers([meId, t.userId], { t: 'message.update', message }) };
  }

  // ---------------------------------------------------------- enquetes ---
  const pollExtra = (input: z.infer<typeof schemas.poll>): MessageExtra => ({
    poll: { question: input.question, options: input.options, multi: input.multi, closesAt: input.hours ? Date.now() + input.hours * 3_600_000 : null },
  });
  app.post('/channels/:id/polls', async (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id, 'send');
    if (ch.type === 'tasks') fail(400, 'tasks', 'Enquete não funciona na lista de tarefas.');
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.poll);
    const message = store.createMessage(ch.id, me.id, `📊 ${input.question}`, undefined, pollExtra(input));
    const author = store.publicUser(me.id)!;
    hub.toChannel(ch.id, { t: 'message.create', message, author });
    hub.push.message(message, author);
    return c.json(message, 201);
  });
  app.post('/dms/:id/polls', async (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    refuseBlocked(me.id, t.userId);
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está mandando mensagens rápido demais.');
    const input = await body(c, schemas.poll);
    const message = store.createDmMessage(t.id, me.id, `📊 ${input.question}`, pollExtra(input));
    const author = store.publicUser(me.id)!;
    hub.toUsers([me.id, t.userId], { t: 'message.create', message, author });
    hub.push.message(message, author);
    return c.json(message, 201);
  });
  /** Votar troca o voto de antes. Lista vazia = tirar o voto. */
  app.put('/messages/:id/vote', async (c) => {
    const me = c.get('user');
    if (!allow(`vote:${me.id}`, 20, 4)) fail(429, 'slow_down', 'Calma! Muitos votos de uma vez.');
    const target = reactionTarget(c.req.param('id'), me.id);
    const poll = target.fresh().poll;
    if (!poll) fail(400, 'invalid', 'Essa mensagem não é uma enquete.');
    if (pollClosed(poll!)) fail(400, 'closed', 'Essa enquete já foi encerrada.');
    const { options } = await body(c, schemas.vote);
    const picked = [...new Set(options)];
    if (picked.some((o) => o >= poll!.options.length)) fail(400, 'invalid', 'Essa opção não existe.');
    if (!poll!.multi && picked.length > 1) fail(400, 'invalid', 'Nessa enquete é uma opção só.');
    store.vote(c.req.param('id'), me.id, picked);
    const message = target.fresh();
    target.tell(message);
    return c.json(message);
  });
  /** Encerrar antes da hora: quem criou, ou a moderação no servidor. */
  app.post('/messages/:id/poll/close', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const target = reactionTarget(id, me.id);
    const msg = target.fresh();
    if (!msg.poll) fail(400, 'invalid', 'Essa mensagem não é uma enquete.');
    const ch = store.channel(msg.channelId);
    if (msg.authorId !== me.id && !(ch && can(ch.serverId, me.id, 'manageMessages'))) fail(403, 'forbidden', 'Só quem criou pode encerrar a enquete.');
    store.closePoll(id, ch ? 'messages' : 'dm_messages');
    const message = target.fresh();
    target.tell(message);
    return c.json(message);
  });

  // ----------------------------------------------------------- fixadas ---
  /** No servidor fixa quem pode apagar mensagens dos outros; na conversa privada, os dois. */
  function pinTarget(id: string, meId: string) {
    const msg = store.message(id);
    if (msg) {
      const { ch } = requireChannel(msg.channelId, meId, 'manageMessages');
      return { scope: ch.id, fresh: () => store.message(id)!, tell: (message: Message) => hub.toChannel(ch.id, { t: 'message.update', message }) };
    }
    const dm = store.dmMessage(id);
    if (!dm) fail(404, 'not_found', 'Essa mensagem não existe mais.');
    const t = requireDm(dm!.channelId, meId);
    refuseBlocked(meId, t.userId);
    return { scope: t.id, fresh: () => store.dmMessage(id)!, tell: (message: Message) => hub.toUsers([meId, t.userId], { t: 'message.update', message }) };
  }
  for (const on of [true, false]) {
    app[on ? 'put' : 'delete']('/messages/:id/pin', (c) => {
      const me = c.get('user');
      if (!allow(`pin:${me.id}`, 12, 1)) fail(429, 'slow_down', 'Calma! Muitas fixadas de uma vez.');
      const target = pinTarget(c.req.param('id'), me.id);
      if (on && target.fresh().call) fail(400, 'invalid', 'Não dá para fixar o registro de uma ligação.');
      if (!store.pinMessage(c.req.param('id'), target.scope, me.id, on)) {
        fail(400, 'too_many', `Este canal já tem ${LIMITS.pinsPerChannel} mensagens fixadas. Desafixe alguma antes.`);
      }
      const message = target.fresh();
      target.tell(message);
      return c.json(message);
    });
  }
  app.get('/channels/:id/pins', (c) => {
    const me = c.get('user');
    const { ch } = requireChannel(c.req.param('id'), me.id);
    return c.json(store.pinned(ch.id, 'messages'));
  });
  app.get('/dms/:id/pins', (c) => {
    const me = c.get('user');
    const t = requireDm(c.req.param('id'), me.id);
    return c.json(store.pinned(t.id, 'dm_messages'));
  });

  for (const on of [true, false]) {
    app[on ? 'put' : 'delete']('/messages/:id/reactions/:emoji', (c) => {
      const me = c.get('user');
      const emoji = c.req.param('emoji');
      if (!isEmoji(emoji)) fail(400, 'invalid', 'Reação tem que ser um emoji.');
      if (!allow(`react:${me.id}`, 20, 4)) fail(429, 'slow_down', 'Calma! Muitas reações de uma vez.');
      const target = reactionTarget(c.req.param('id'), me.id);
      if (!store.react(c.req.param('id'), me.id, emoji, on)) {
        fail(400, 'too_many', `Essa mensagem já tem ${LIMITS.reactionsPerMessage} emojis diferentes. Reaja com um deles.`);
      }
      const message = target.fresh();
      target.tell(message);
      return c.json(message);
    });
  }

  // ----------------------------------------------------------- invites ---
  app.post('/servers/:id/invites', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id, 'invite');
    const input = await body(c, schemas.invite);
    const expiresAt = input.expiresInHours ? Date.now() + input.expiresInHours * 3_600_000 : null;
    return c.json(store.createInvite(id, me.id, input.maxUses, expiresAt), 201);
  });

  function validInvite(code: string) {
    const inv = store.invite(code);
    if (!inv) fail(404, 'not_found', 'Esse convite não existe.');
    if (inv!.expiresAt && inv!.expiresAt < Date.now()) fail(404, 'expired', 'Esse convite expirou. Peça um novo.');
    if (inv!.maxUses && inv!.uses >= inv!.maxUses) fail(404, 'used_up', 'Esse convite já foi usado o máximo de vezes.');
    return inv!;
  }

  app.get('/invites/:code', (c) => {
    if (!allow(`invite-peek:${clientKey(c)}`, 30, 0.5)) fail(429, 'slow_down', 'Calma aí.');
    const inv = validInvite(c.req.param('code'));
    const s = store.serverRow(inv.serverId)!;
    const user = c.get('user') as UserRow | undefined;
    return c.json({
      code: inv.code,
      server: { id: s.id, name: s.name, accent: s.accent, icon: s.icon ?? null, memberCount: store.memberCount(s.id) },
      alreadyMember: Boolean(user && store.member(s.id, user.id)),
    });
  });

  app.post('/invites/:code/join', (c) => {
    const me = c.get('user');
    if (!allow(`invite-join:${me.id}`, 10, 0.2)) fail(429, 'slow_down', 'Calma aí.');
    const inv = validInvite(c.req.param('code'));
    const serverId = inv.serverId;
    if (store.isBanned(serverId, me.id)) fail(403, 'banned', 'Você foi banido deste servidor.');
    if (!store.member(serverId, me.id)) {
      if (store.serverCountOf(me.id) >= LIMITS.serversPerUser) fail(403, 'limit', 'Você já está no máximo de servidores.');
      const member = store.addMember(serverId, me.id);
      store.useInvite(inv.code);
      hub.toServer(serverId, { t: 'member.add', member, user: store.publicUser(me.id)! }, undefined);
      hub.broadcastPresence(me.id);
    }
    const server = store.serverFor(serverId, me.id)!;
    hub.toUser(me.id, {
      t: 'server.create',
      server,
      members: store.membersOf(serverId),
      users: store.usersOfServer(serverId),
    });
    const snap = hub.snapshotFor(serverId, me.id);
    for (const [userId, status] of Object.entries(snap.presence)) hub.toUser(me.id, { t: 'presence', userId, status });
    for (const state of snap.voice) hub.toUser(me.id, { t: 'voice.state', state });
    return c.json(server);
  });

  // ------------------------------------------------------------- música ---
  // Busca no catálogo do Spotify pelo servidor: quem só põe música na fila não
  // precisa conectar a própria conta (nem ocupar vaga no painel do Spotify).
  async function catalog<T>(c: Context<Env>, run: () => Promise<T>): Promise<T> {
    if (!catalogAvailable()) fail(503, 'no_catalog', 'Este servidor não busca no Spotify (falta o SPOTIFY_CLIENT_SECRET).');
    if (!allow(`catalog:${c.get('user').id}`, 30, 1)) fail(429, 'slow_down', 'Calma! Muitas buscas de uma vez.');
    try {
      return await run();
    } catch (err) {
      if (err instanceof CatalogError) fail(err.status, 'spotify', err.message);
      throw err;
    }
  }

  app.get('/music/search', async (c) => {
    const q = (c.req.query('q') || '').slice(0, 200);
    return c.json({ tracks: await catalog(c, () => searchCatalog(q)) });
  });

  app.get('/music/tracks/:id', async (c) => {
    const track = await catalog(c, () => catalogTrack(c.req.param('id')));
    if (!track) fail(404, 'not_found', 'Essa música não existe no Spotify (ou não toca por aqui).');
    return c.json({ track });
  });

  mountSafety(app, { store, hub, uploads, requireMember, requireAbove });
  mountRpg(app, { store, hub, requireMember });

  return app;
}

// ============================================================================
// Persistência — SQLite embutido no Node (node:sqlite), sem dependência nativa.
// Um arquivo só (server/data/elo.db), WAL ligado, chaves estrangeiras ligadas.
// ============================================================================

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Attachment,
  CallLog,
  Channel,
  ChessRecord,
  ChannelType,
  DeletionPlan,
  DmThread,
  Gif,
  Invite,
  Me,
  Member,
  Mentions,
  Message,
  Privacy,
  ProfileMedia,
  PublicUser,
  Reach,
  Report,
  ReportCategory,
  ReportKind,
  MateFace,
  Server,
  ServerBan,
  ServerMate,
  ServerRole,
  ServerSounds,
  ServerSoundSlot,
  BoardSound,
  SuspendedUser,
  Task,
  VoiceEffect,
} from '../../shared/protocol.ts';
import type { ChatRoll } from '../../shared/commands.ts';
import type { Stroke } from '../../shared/board.ts';
import type { RpgCast, RpgConfig, RpgScene, RpgSheet } from '../../shared/rpg.ts';
import { DEFAULT_PORTAL_COLOR, isFirstWave, LIMITS, OPEN_PRIVACY, VOICE_EFFECTS } from '../../shared/protocol.ts';
import {
  DEFAULT_BASE_PERMS,
  hasMentions,
  hasPerm,
  LEGACY_ADMIN,
  legacyRole,
  parseMentions,
  PERM,
  canSeeChannel,
  permsOf,
  topOf,
  type PermContext,
} from '../../shared/perms.ts';
import { ELO_START } from '../../shared/elo.ts';
import { config } from './config.ts';
import { newId, newInviteCode } from './ids.ts';

type Row = Record<string, any>;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    accent        TEXT NOT NULL,
    avatar        TEXT,
    bio           TEXT NOT NULL DEFAULT '',
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    token_hash   TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    user_agent   TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE servers (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    owner_id   TEXT NOT NULL REFERENCES users(id),
    accent     TEXT NOT NULL,
    icon       TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE members (
    server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (server_id, user_id)
  );
  CREATE INDEX members_user ON members(user_id);
  CREATE TABLE channels (
    id         TEXT PRIMARY KEY,
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    type       TEXT NOT NULL CHECK (type IN ('text','voice')),
    topic      TEXT NOT NULL DEFAULT '',
    position   INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX channels_server ON channels(server_id, position);
  CREATE TABLE messages (
    id         TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    author_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    edited_at  INTEGER
  );
  CREATE INDEX messages_channel ON messages(channel_id, id);
  CREATE TABLE invites (
    code       TEXT PRIMARY KEY,
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    uses       INTEGER NOT NULL DEFAULT 0,
    max_uses   INTEGER,
    expires_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX invites_server ON invites(server_id);
  `,
  // v2 — recado de status no perfil ("jogando CS", "volto às 22h").
  `ALTER TABLE users ADD COLUMN status_text TEXT NOT NULL DEFAULT '';`,
  // v3 — cor do portal (de onde a pessoa sai ao entrar numa sala de voz).
  `ALTER TABLE users ADD COLUMN portal_color TEXT NOT NULL DEFAULT '#8BE04E';`,
  // v4 — conversas privadas, imagens no chat, canais fixados e efeito de entrada.
  `
  CREATE TABLE dm_threads (
    id         TEXT PRIMARY KEY,
    user_a     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    UNIQUE (user_a, user_b)
  );
  CREATE INDEX dm_threads_b ON dm_threads(user_b);
  CREATE TABLE dm_messages (
    id         TEXT PRIMARY KEY,
    thread_id  TEXT NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
    author_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    edited_at  INTEGER
  );
  CREATE INDEX dm_messages_thread ON dm_messages(thread_id, id);
  -- message_id aponta para messages OU dm_messages (por isso sem FK); NULL = enviada
  -- mas ainda sem mensagem. As soltas e as de mensagem apagada saem no gc de uploads.ts.
  CREATE TABLE attachments (
    id          TEXT PRIMARY KEY,
    uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id  TEXT,
    file        TEXT NOT NULL,
    mime        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    width       INTEGER NOT NULL,
    height      INTEGER NOT NULL,
    name        TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX attachments_message ON attachments(message_id);
  CREATE TABLE channel_pins (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    pinned_at  INTEGER NOT NULL,
    PRIMARY KEY (user_id, channel_id)
  );
  ALTER TABLE users ADD COLUMN voice_effect TEXT NOT NULL DEFAULT 'portal';
  `,
  // v5 — bloqueio, banimento, denúncias, suspensão, regras de uso e recuperação.
  `
  ALTER TABLE users ADD COLUMN suspended_at INTEGER;
  ALTER TABLE users ADD COLUMN suspended_reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN terms_version INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN terms_at INTEGER;
  ALTER TABLE users ADD COLUMN recovery_hash TEXT;
  CREATE TABLE user_blocks (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, blocked_id)
  );
  CREATE INDEX user_blocks_blocked ON user_blocks(blocked_id);
  CREATE TABLE server_bans (
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    by_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
    reason     TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (server_id, user_id)
  );
  -- target_id: quem escreveu / a pessoa / quem é dono do servidor denunciado.
  -- object_id: id da mensagem, da pessoa ou do servidor (sem FK: pode sumir).
  CREATE TABLE reports (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('message','user','server')),
    object_id   TEXT NOT NULL,
    reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    target_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
    category    TEXT NOT NULL,
    details     TEXT NOT NULL DEFAULT '',
    snapshot    TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX reports_status ON reports(status, id);
  CREATE INDEX reports_object ON reports(kind, object_id);
  CREATE INDEX attachments_uploader ON attachments(uploader_id);
  CREATE INDEX messages_author ON messages(author_id);
  CREATE INDEX dm_messages_author ON dm_messages(author_id);
  `,
  // Canal de lista de tarefas: continua "text" no banco (a trava de tipo da
  // tabela não muda sem recriar a tabela), marcado por kind = 'tasks'.
  `
  ALTER TABLE channels ADD COLUMN kind TEXT NOT NULL DEFAULT '';
  CREATE TABLE tasks (
    id         TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    text       TEXT NOT NULL,
    done_at    INTEGER,
    done_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    position   REAL NOT NULL
  );
  CREATE INDEX tasks_channel ON tasks(channel_id, position);
  `,
  // Cargos. O "admin" de antes vira o cargo Admin (com tudo liberado) e
  // "todos" fica com o de sempre. A mensagem guarda quem ela chamou.
  `
  CREATE TABLE roles (
    id          TEXT PRIMARY KEY,
    server_id   TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    color       TEXT NOT NULL DEFAULT '',
    position    INTEGER NOT NULL,
    perms       INTEGER NOT NULL DEFAULT 0,
    hoist       INTEGER NOT NULL DEFAULT 1,
    mentionable INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX roles_server ON roles(server_id, position);
  CREATE TABLE member_roles (
    server_id TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    role_id   TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (server_id, user_id, role_id),
    FOREIGN KEY (server_id, user_id) REFERENCES members(server_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX member_roles_role ON member_roles(role_id);
  ALTER TABLE servers ADD COLUMN base_perms INTEGER NOT NULL DEFAULT ${DEFAULT_BASE_PERMS};
  ALTER TABLE messages ADD COLUMN mentions TEXT;
  INSERT INTO roles (id, server_id, name, color, position, perms, hoist, mentionable, created_at)
    SELECT 'adm' || id, id, 'Admin', '#E5484D', 1, ${PERM.admin}, 1, 1, created_at FROM servers;
  INSERT INTO member_roles (server_id, user_id, role_id)
    SELECT server_id, user_id, 'adm' || server_id FROM members WHERE role = 'admin';
  UPDATE members SET role = 'member' WHERE role = 'admin';
  `,
  // Foto animada e banner. Guardam o upload (JSON com id, url, tamanho e o
  // recorte). O upload fica preso ao perfil com message_id = 'profile:<id>'.
  `
  ALTER TABLE users ADD COLUMN avatar_anim TEXT;
  ALTER TABLE users ADD COLUMN banner TEXT;
  `,
  // v9: anúncios de versão já postados no canal de novidades (um por
  // canal e versão; a mensagem pode ter sido apagada depois, não volta).
  `
  CREATE TABLE release_posts (
    channel_id TEXT NOT NULL,
    version    TEXT NOT NULL,
    message_id TEXT,
    posted_at  INTEGER NOT NULL,
    PRIMARY KEY (channel_id, version)
  );
  `,
  // v10: apelido por servidor, e o que a mensagem leva além do texto (um GIF
  // da busca ou o registro de uma ligação), em JSON.
  `
  ALTER TABLE members ADD COLUMN nick TEXT NOT NULL DEFAULT '';
  ALTER TABLE messages ADD COLUMN extra TEXT;
  ALTER TABLE dm_messages ADD COLUMN extra TEXT;
  `,
  // Quem pode me ver e me chamar ('all', 'known' ou 'none') e até quando vai a
  // pausa total.
  `
  ALTER TABLE users ADD COLUMN seen_by TEXT NOT NULL DEFAULT 'all';
  ALTER TABLE users ADD COLUMN call_by TEXT NOT NULL DEFAULT 'all';
  ALTER TABLE users ADD COLUMN dm_by TEXT NOT NULL DEFAULT 'all';
  ALTER TABLE users ADD COLUMN paused_until INTEGER;

  -- partidas de xadrez que acabaram; sem uma das pessoas e com level = contra o robô
  CREATE TABLE chess_games (
    id        TEXT PRIMARY KEY,
    white_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
    black_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
    level     TEXT,
    minutes   INTEGER NOT NULL DEFAULT 0,
    moves     TEXT NOT NULL,
    winner    TEXT,
    reason    TEXT NOT NULL,
    ended_at  INTEGER NOT NULL
  );
  CREATE INDEX chess_games_white ON chess_games(white_id, id);
  CREATE INDEX chess_games_black ON chess_games(black_id, id);
  `,
  `
  -- Elo do xadrez (shared/elo.ts) e quantas partidas já valeram Elo
  ALTER TABLE users ADD COLUMN chess_elo INTEGER NOT NULL DEFAULT 1200;
  ALTER TABLE users ADD COLUMN chess_rated INTEGER NOT NULL DEFAULT 0;

  -- o edit do xeque-mate de cada servidor: {id, url, name} e {id, url, face}
  ALTER TABLE servers ADD COLUMN mate_music TEXT;
  ALTER TABLE servers ADD COLUMN mate_image TEXT;
  `,
  `
  -- a segunda cena do edit: a lousa ({id, url, face}); a mate_image é a da mesa
  ALTER TABLE servers ADD COLUMN mate_wall TEXT;
  `,
  // v12: canal fechado, que só certos cargos enxergam. Fechado sem nenhum
  // cargo (o cargo foi apagado) continua fechado: sobra para dono e admins.
  `
  ALTER TABLE channels ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE channel_roles (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    role_id    TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (channel_id, role_id)
  );
  CREATE INDEX channel_roles_role ON channel_roles(role_id);

  -- quadro de ideias das salas de voz: um traço (ou texto) por linha
  CREATE TABLE board_strokes (
    id         TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    author_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
    data       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX board_strokes_channel ON board_strokes(channel_id, created_at);
  `,
  `
  -- o selo "Primeira turma" tirado por quem cuida do serviço (ADMIN_USERS)
  ALTER TABLE users ADD COLUMN first_wave_off INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- mais duas cenas no edit do xeque-mate ({id, url, face}), depois da lousa e da mesa
  ALTER TABLE servers ADD COLUMN mate_shot3 TEXT;
  ALTER TABLE servers ADD COLUMN mate_shot4 TEXT;
  `,

  // v13: notificação com a Sintonia fechada. A inscrição é da SESSÃO: saiu da
  // conta, trocou a senha ou foi suspensa, o aparelho para de receber sozinho.
  // secrets guarda o que o servidor cria para si (a chave que assina os envios).
  `
  CREATE TABLE push_subs (
    token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    quiet      INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX push_subs_user ON push_subs(user_id);
  CREATE TABLE secrets (
    name  TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,

  // v14 (4.0): os sons do servidor. sounds = {slot: {id, url, name}} (entrar,
  // sair, mutar…); soundboard = os efeitos sonoros que a sala toca; e o efeito
  // que cada membro escolheu para tocar quando entra numa sala.
  `
  ALTER TABLE servers ADD COLUMN sounds TEXT;
  CREATE TABLE soundboard (
    id         TEXT PRIMARY KEY,
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    emoji      TEXT NOT NULL DEFAULT '',
    upload_id  TEXT NOT NULL,
    url        TEXT NOT NULL,
    seconds    REAL NOT NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX soundboard_server ON soundboard(server_id, created_at);
  ALTER TABLE members ADD COLUMN entry_sound TEXT;
  -- quem já tinha servidor: todo mundo pode tocar os efeitos (como num servidor novo)
  UPDATE servers SET base_perms = base_perms | ${PERM.soundboard};
  `,

  // v15 (4.0): reações nas mensagens (de canal e do privado: os ids não se
  // repetem entre as duas tabelas). Apagou a mensagem, as reações vão junto.
  `
  CREATE TABLE reactions (
    message_id TEXT NOT NULL,
    emoji      TEXT NOT NULL,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (message_id, emoji, user_id)
  ) WITHOUT ROWID;
  CREATE TRIGGER messages_reactions_gone AFTER DELETE ON messages BEGIN
    DELETE FROM reactions WHERE message_id = OLD.id;
  END;
  CREATE TRIGGER dm_messages_reactions_gone AFTER DELETE ON dm_messages BEGIN
    DELETE FROM reactions WHERE message_id = OLD.id;
  END;
  `,

  // v16 (4.0): busca. Índice de palavras (sem acento: "voce" acha "você") das
  // mensagens de canal e do privado, que acompanha cada mensagem nova, editada
  // ou apagada. Aponta para o rowid: não rodar VACUUM sem um 'rebuild' depois.
  `
  CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER messages_fts_add AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts (rowid, content) VALUES (new.rowid, new.content);
  END;
  CREATE TRIGGER messages_fts_del AFTER DELETE ON messages BEGIN
    INSERT INTO messages_fts (messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
  END;
  CREATE TRIGGER messages_fts_edit AFTER UPDATE OF content ON messages BEGIN
    INSERT INTO messages_fts (messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
    INSERT INTO messages_fts (rowid, content) VALUES (new.rowid, new.content);
  END;
  INSERT INTO messages_fts (messages_fts) VALUES ('rebuild');
  CREATE VIRTUAL TABLE dm_messages_fts USING fts5(content, content='dm_messages', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER dm_messages_fts_add AFTER INSERT ON dm_messages BEGIN
    INSERT INTO dm_messages_fts (rowid, content) VALUES (new.rowid, new.content);
  END;
  CREATE TRIGGER dm_messages_fts_del AFTER DELETE ON dm_messages BEGIN
    INSERT INTO dm_messages_fts (dm_messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
  END;
  CREATE TRIGGER dm_messages_fts_edit AFTER UPDATE OF content ON dm_messages BEGIN
    INSERT INTO dm_messages_fts (dm_messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
    INSERT INTO dm_messages_fts (rowid, content) VALUES (new.rowid, new.content);
  END;
  INSERT INTO dm_messages_fts (dm_messages_fts) VALUES ('rebuild');
  `,

  // v17 (4.0): recado de voz. O arquivo de áudio é um anexo como as imagens,
  // com a duração e a forma da onda (que o app calcula ao gravar).
  `
  ALTER TABLE attachments ADD COLUMN seconds REAL;
  ALTER TABLE attachments ADD COLUMN peaks TEXT;
  `,

  // v18 (4.0): mensagens fixadas. scope = o canal ou a conversa privada (os
  // ids das mensagens não se repetem entre as duas tabelas). Apagou a
  // mensagem, sai das fixadas junto.
  `
  CREATE TABLE pins (
    message_id TEXT PRIMARY KEY,
    scope_id TEXT NOT NULL,
    pinned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    pinned_at INTEGER NOT NULL
  );
  CREATE INDEX pins_scope ON pins(scope_id, pinned_at);
  CREATE TRIGGER messages_pins_gone AFTER DELETE ON messages BEGIN
    DELETE FROM pins WHERE message_id = OLD.id;
  END;
  CREATE TRIGGER dm_messages_pins_gone AFTER DELETE ON dm_messages BEGIN
    DELETE FROM pins WHERE message_id = OLD.id;
  END;
  `,

  // v19 (4.0): votos das enquetes. A enquete em si fica no extra da mensagem.
  `
  CREATE TABLE poll_votes (
    message_id TEXT NOT NULL,
    option INTEGER NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (message_id, option, user_id)
  ) WITHOUT ROWID;
  CREATE TRIGGER messages_votes_gone AFTER DELETE ON messages BEGIN
    DELETE FROM poll_votes WHERE message_id = OLD.id;
  END;
  CREATE TRIGGER dm_messages_votes_gone AFTER DELETE ON dm_messages BEGIN
    DELETE FROM poll_votes WHERE message_id = OLD.id;
  END;
  `,

  // v20 (4.0): modo RPG. servers.rpg = o modo (ligado, nome da campanha,
  // modelo de ficha…). As fichas e as cenas da mesa guardam o corpo em JSON:
  // o modelo é do mestre, então cada servidor tem campos diferentes.
  `
  ALTER TABLE servers ADD COLUMN rpg TEXT;
  CREATE TABLE rpg_sheets (
    id         TEXT PRIMARY KEY,
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    owner_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
    hidden     INTEGER NOT NULL DEFAULT 0,
    data       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX rpg_sheets_server ON rpg_sheets(server_id, created_at);
  CREATE TABLE rpg_scenes (
    id         TEXT PRIMARY KEY,
    server_id  TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX rpg_scenes_server ON rpg_scenes(server_id, position);
  `,

  // v21 (4.0.2): a biblioteca de personagens do mestre. Fica fora de
  // servers.rpg porque aquele vai para todo mundo do servidor, e a lista de
  // monstros é segredo do mestre.
  `
  ALTER TABLE servers ADD COLUMN rpg_cast TEXT;
  `,
];

/** Um aparelho que pediu para ser avisado com a Sintonia fechada. */
export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** estava em "Não perturbe" da última vez que foi usado */
  quiet: boolean;
}

/** O que uma mensagem leva além do texto. */
export interface MessageExtra {
  gif?: Gif;
  call?: CallLog;
  /** só o endereço da original: o texto é lido de novo a cada vez (editou ou apagou, muda aqui também) */
  reply?: { id: string; ping?: boolean };
  roll?: ChatRoll;
  poll?: { question: string; options: string[]; multi: boolean; closesAt: number | null; closedAt?: number | null };
}

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  accent: string;
  avatar: string | null;
  avatar_anim: string | null;
  banner: string | null;
  bio: string;
  status_text: string;
  portal_color: string;
  voice_effect: string;
  created_at: number;
  suspended_at: number | null;
  suspended_reason: string;
  terms_version: number;
  terms_at: number | null;
  recovery_hash: string | null;
  /** 1: quem cuida do serviço tirou o selo "Primeira turma" */
  first_wave_off: number;
}

function toMedia(json: string | null | undefined): ProfileMedia | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as ProfileMedia;
  } catch {
    return null;
  }
}

function parseJson<T>(json: string | null | undefined): T | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}
/** O edit do xeque-mate como o app recebe (sem o id do arquivo). */
function toMate(s: Row): ServerMate {
  const music = parseJson<{ url: string; name: string }>(s.mate_music);
  const scene = (json: string | null | undefined) => {
    const v = parseJson<{ url: string; face: MateFace }>(json);
    return v && { url: v.url, face: v.face };
  };
  return {
    music: music && { url: music.url, name: music.name },
    image: scene(s.mate_image),
    wall: scene(s.mate_wall),
    shot3: scene(s.mate_shot3),
    shot4: scene(s.mate_shot4),
  };
}
/** Os sons da sala do servidor como o app recebe (sem o id do arquivo). */
function toSounds(s: Row): ServerSounds {
  const all = parseJson<Record<string, { url: string; name: string }>>(s.sounds) ?? {};
  const out: ServerSounds = {};
  for (const [slot, v] of Object.entries(all)) if (v) out[slot as ServerSoundSlot] = { url: v.url, name: v.name };
  return out;
}
const toBoardSound = (r: Row): BoardSound => ({ id: r.id, name: r.name, emoji: r.emoji, url: r.url, seconds: r.seconds, by: r.created_by ?? null });
/** Marca de "preso aos sons do servidor" no message_id do upload. */
const soundClaim = (serverId: string) => `sound:${serverId}`;
/** Marca de "foto de ficha ou mapa da mesa" no message_id do upload. */
export const rpgClaim = (serverId: string) => `rpg:${serverId}`;
const toRpg = (s: Row): RpgConfig | null => parseJson<RpgConfig>(s.rpg) ?? null;

/** As partes do edit do xeque-mate que o dono troca, e a coluna de cada uma. */
export type MateSlot = 'music' | 'image' | 'wall' | 'shot3' | 'shot4';
const MATE_COLUMNS: Record<MateSlot, string> = { music: 'mate_music', image: 'mate_image', wall: 'mate_wall', shot3: 'mate_shot3', shot4: 'mate_shot4' };
export const isMateSlot = (s: string): s is MateSlot => Object.hasOwn(MATE_COLUMNS, s);
/** Marca de "preso ao edit do xeque-mate do servidor" no message_id do upload. */
const mateClaim = (serverId: string) => `mate:${serverId}`;

/** Marca de "preso ao perfil" no message_id do upload (e a de "já foi do perfil"). */
export const profileClaim = (userId: string) => `profile:${userId}`;
const oldProfileClaim = (userId: string) => `old-profile:${userId}`;

const toPublicUser = (r: Row): PublicUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  accent: r.accent,
  avatar: r.avatar ?? null,
  avatarAnim: toMedia(r.avatar_anim),
  banner: toMedia(r.banner),
  bio: r.bio ?? '',
  statusText: r.status_text ?? '',
  portalColor: r.portal_color ?? DEFAULT_PORTAL_COLOR,
  voiceEffect: (VOICE_EFFECTS as readonly string[]).includes(r.voice_effect) ? (r.voice_effect as VoiceEffect) : 'portal',
  createdAt: r.created_at,
  chessElo: r.chess_elo ?? ELO_START,
  firstWave: isFirstWave(r.created_at) && !r.first_wave_off,
});

export const isAdmin = (r: Pick<UserRow, 'username'>) => config.adminUsers.includes(r.username.toLowerCase());

export const toMe = (r: UserRow): Me => ({
  ...toPublicUser(r),
  isAdmin: isAdmin(r),
  hasRecovery: Boolean(r.recovery_hash),
  termsVersion: r.terms_version ?? 0,
});

const toChannel = (r: Row): Channel => ({
  id: r.id,
  serverId: r.server_id,
  name: r.name,
  type: r.type === 'text' && r.kind === 'tasks' ? 'tasks' : r.type,
  topic: r.topic,
  position: r.position,
  lastMessageId: r.last_message_id ?? null,
  ...(r.private ? { roles: r.role_ids ? String(r.role_ids).split(',') : [] } : {}),
});

/** Um canal com tudo que o app precisa (o último id de mensagem e os cargos que enxergam). */
const CHANNEL = `SELECT c.*, (SELECT MAX(id) FROM messages WHERE channel_id = c.id) AS last_message_id,
  (SELECT group_concat(role_id) FROM channel_roles WHERE channel_id = c.id) AS role_ids FROM channels c`;

/** Por onde ler a conversa (nada = o fim dela). */
export interface PageAt {
  before?: string | null;
  after?: string | null;
  around?: string | null;
}
export interface MessagePage {
  messages: Message[];
  /** tem mais antigas */
  hasMore: boolean;
  /** tem mais novas do que as que vieram */
  hasNewer: boolean;
}

const toTask = (r: Row): Task => ({
  id: r.id,
  channelId: r.channel_id,
  text: r.text,
  done: r.done_at != null,
  doneBy: r.done_by ?? null,
  doneAt: r.done_at ?? null,
  createdBy: r.created_by ?? null,
  createdAt: r.created_at,
  position: r.position,
});

function parseStoredMentions(raw: unknown): Mentions | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  try {
    const m = JSON.parse(raw);
    return { users: m.users ?? [], roles: m.roles ?? [], everyone: Boolean(m.everyone), online: Boolean(m.online) };
  } catch {
    return undefined;
  }
}

function parseExtra(raw: unknown): Pick<Message, 'gif' | 'call' | 'reply' | 'roll' | 'poll'> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const x = JSON.parse(raw) as MessageExtra;
    const poll = x.poll
      ? { poll: { question: x.poll.question, options: x.poll.options.map((text) => ({ text, votes: [] as string[] })), multi: x.poll.multi, closesAt: x.poll.closesAt ?? null, closedAt: x.poll.closedAt ?? null } }
      : {};
    return {
      ...(x.gif ? { gif: x.gif } : {}),
      ...(x.call ? { call: x.call } : {}),
      ...(x.roll ? { roll: x.roll } : {}),
      ...(x.reply ? { reply: { id: x.reply.id, authorId: null, text: '', ...(x.reply.ping ? { ping: true } : {}) } } : {}),
      ...poll,
    };
  } catch {
    return {};
  }
}

/**
 * O que a pessoa digitou vira uma busca do índice: cada palavra precisa estar
 * (em qualquer ordem) e a palavra pode ser só o começo ("jog" acha "jogar").
 */
export function ftsQuery(text: string): string {
  const words = text
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 12);
  return words.map((w) => `"${w}"*`).join(' ');
}

const toMessage = (r: Row): Message => {
  const mentions = parseStoredMentions(r.mentions);
  return {
    id: r.id,
    channelId: r.channel_id,
    authorId: r.author_id,
    content: r.content,
    createdAt: r.created_at,
    editedAt: r.edited_at ?? null,
    attachments: [],
    ...(mentions ? { mentions } : {}),
    ...parseExtra(r.extra),
  };
};

const toRole = (r: Row): ServerRole => ({
  id: r.id,
  name: r.name,
  color: r.color ?? '',
  position: r.position,
  perms: r.perms,
  hoist: Boolean(r.hoist),
  mentionable: Boolean(r.mentionable),
});

const toDmMessage = (r: Row): Message => ({
  id: r.id,
  channelId: r.thread_id,
  authorId: r.author_id,
  content: r.content,
  createdAt: r.created_at,
  editedAt: r.edited_at ?? null,
  attachments: [],
  ...parseExtra(r.extra),
});

export interface AttachmentRow {
  id: string;
  uploader_id: string;
  message_id: string | null;
  file: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  name: string;
  created_at: number;
  /** recado de voz */
  seconds: number | null;
  peaks: string | null;
}

const toPushSub = (r: Row): PushSub => ({ endpoint: String(r.endpoint), p256dh: String(r.p256dh), auth: String(r.auth), quiet: Boolean(r.quiet) });
export const toAttachment = (r: AttachmentRow): Attachment => ({
  id: r.id,
  url: `/uploads/${r.file}`,
  mime: r.mime,
  size: r.size,
  width: r.width,
  height: r.height,
  name: r.name,
  ...(r.seconds != null ? { seconds: r.seconds } : {}),
  ...(r.peaks ? { peaks: r.peaks } : {}),
});

/** Membro com os cargos e o papel "de antes" (o app antigo ainda usa). */
const toMember = (r: Row, ctx: PermContext, roleIds: string[]): Member => ({
  serverId: r.server_id,
  userId: r.user_id,
  role: legacyRole(ctx, r.user_id, roleIds),
  joinedAt: r.joined_at,
  roles: roleIds,
  ...(r.nick ? { nick: r.nick as string } : {}),
  ...(r.entry_sound ? { entrySound: r.entry_sound as string } : {}),
});

const toInvite = (r: Row): Invite => ({
  code: r.code,
  serverId: r.server_id,
  uses: r.uses,
  maxUses: r.max_uses ?? null,
  expiresAt: r.expires_at ?? null,
});

export type ServerTemplate = 'blank' | 'games' | 'study';

const TEMPLATES: Record<ServerTemplate, { name: string; type: ChannelType; topic?: string }[]> = {
  blank: [
    { name: 'geral', type: 'text' },
    { name: 'Sala', type: 'voice' },
  ],
  games: [
    { name: 'geral', type: 'text', topic: 'Papo solto.' },
    { name: 'clipes', type: 'text', topic: 'Jogadas boas e jogadas vergonhosas.' },
    { name: 'Partida', type: 'voice' },
    { name: 'Partida 2', type: 'voice' },
    { name: 'AFK', type: 'voice' },
  ],
  study: [
    { name: 'geral', type: 'text' },
    { name: 'materiais', type: 'text', topic: 'Links, PDFs e anotações.' },
    { name: 'Foco', type: 'voice' },
    { name: 'Pausa', type: 'voice' },
  ],
};

export class Store {
  readonly db: DatabaseSync;

  constructor(dir: string, filename = 'elo.db') {
    if (filename !== ':memory:') mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(filename === ':memory:' ? ':memory:' : join(dir, filename));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    this.migrate();
  }

  private migrate() {
    const current = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version);
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  private txDepth = 0;
  /** Transação; dentro de outra, só roda junto (a de fora confirma tudo). */
  tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.txDepth++;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  private get<T = Row>(sql: string, ...params: any[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }
  private all<T = Row>(sql: string, ...params: any[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }
  private run(sql: string, ...params: any[]) {
    return this.db.prepare(sql).run(...params);
  }

  // ------------------------------------------------------------ users ----
  createUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    accent: string;
    termsVersion?: number;
    recoveryHash?: string | null;
  }): UserRow {
    const id = newId();
    this.run(
      `INSERT INTO users (id, username, display_name, password_hash, accent, created_at, terms_version, terms_at, recovery_hash)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      id,
      input.username,
      input.displayName,
      input.passwordHash,
      input.accent,
      Date.now(),
      input.termsVersion ?? 0,
      input.termsVersion ? Date.now() : null,
      input.recoveryHash ?? null,
    );
    return this.userById(id)!;
  }

  userById(id: string) {
    return this.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
  }
  userByUsername(username: string) {
    return this.get<UserRow>('SELECT * FROM users WHERE username = ?', username);
  }
  publicUser(id: string): PublicUser | null {
    const r = this.userById(id);
    return r ? toPublicUser(r) : null;
  }

  updateUser(
    id: string,
    patch: {
      displayName?: string;
      accent?: string;
      avatar?: string | null;
      avatarAnim?: ProfileMedia | null;
      banner?: ProfileMedia | null;
      bio?: string;
      statusText?: string;
      portalColor?: string;
      voiceEffect?: VoiceEffect;
    },
  ) {
    const sets: string[] = [];
    const vals: any[] = [];
    // foto animada e banner: prende o upload novo ao perfil e solta o antigo
    const before = this.userById(id)!;
    for (const [key, col] of [
      ['avatarAnim', 'avatar_anim'],
      ['banner', 'banner'],
    ] as const) {
      const next = patch[key];
      if (next === undefined) continue;
      const prev = toMedia(before[col]);
      if (prev && prev.id !== next?.id) this.releaseProfileUpload(id, prev.id);
      if (next) this.run('UPDATE attachments SET message_id = ? WHERE id = ? AND uploader_id = ?', profileClaim(id), next.id, id);
      sets.push(`${col} = ?`);
      vals.push(next ? JSON.stringify(next) : null);
    }
    if (patch.displayName !== undefined) (sets.push('display_name = ?'), vals.push(patch.displayName));
    if (patch.accent !== undefined) (sets.push('accent = ?'), vals.push(patch.accent));
    if (patch.avatar !== undefined) (sets.push('avatar = ?'), vals.push(patch.avatar));
    if (patch.bio !== undefined) (sets.push('bio = ?'), vals.push(patch.bio));
    if (patch.statusText !== undefined) (sets.push('status_text = ?'), vals.push(patch.statusText));
    if (patch.portalColor !== undefined) (sets.push('portal_color = ?'), vals.push(patch.portalColor));
    if (patch.voiceEffect !== undefined) (sets.push('voice_effect = ?'), vals.push(patch.voiceEffect));
    if (sets.length) this.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return this.userById(id)!;
  }

  /** Upload que a pessoa pode pôr no perfil: dela, e solto ou já do próprio perfil. */
  profileUpload(uploadId: string, userId: string): AttachmentRow | null {
    return (
      this.get<AttachmentRow>(
        'SELECT * FROM attachments WHERE id = ? AND uploader_id = ? AND (message_id IS NULL OR message_id = ?)',
        uploadId,
        userId,
        profileClaim(userId),
      ) ?? null
    );
  }

  /**
   * Foto ou banner trocado: o arquivo velho sai na próxima faxina — a não ser
   * que haja denúncia aberta sobre o perfil (aí fica para quem for avaliar).
   */
  private releaseProfileUpload(userId: string, uploadId: string) {
    this.run('UPDATE attachments SET message_id = ? WHERE id = ? AND uploader_id = ?', oldProfileClaim(userId), uploadId, userId);
  }

  setPassword(id: string, passwordHash: string) {
    this.run('UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, id);
  }

  setRecovery(id: string, recoveryHash: string | null) {
    this.run('UPDATE users SET recovery_hash = ? WHERE id = ?', recoveryHash, id);
  }

  acceptTerms(id: string, version: number) {
    this.run('UPDATE users SET terms_version = ?, terms_at = ? WHERE id = ?', version, Date.now(), id);
    return this.userById(id)!;
  }

  /** Todo mundo que divide pelo menos um servidor com a pessoa (inclui ela). */
  audienceOf(userId: string): string[] {
    return this.all<{ user_id: string }>(
      `SELECT DISTINCT m2.user_id FROM members m1
       JOIN members m2 ON m2.server_id = m1.server_id
       WHERE m1.user_id = ?`,
      userId,
    )
      .map((r) => r.user_id)
      // quem conversa comigo no privado também precisa saber de presença/perfil
      .concat(this.dmPartnerIds(userId), userId)
      .filter((v, i, a) => a.indexOf(v) === i);
  }

  usersSharingServersWith(userId: string): PublicUser[] {
    // Inclui quem conversa comigo no privado, mesmo sem servidor em comum.
    return this.all(
      `SELECT DISTINCT u.* FROM users u
       WHERE u.id IN (
         SELECT m2.user_id FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id WHERE m1.user_id = ?
         UNION SELECT user_b FROM dm_threads WHERE user_a = ?
         UNION SELECT user_a FROM dm_threads WHERE user_b = ?
       )`,
      userId,
      userId,
      userId,
    ).map(toPublicUser);
  }

  sharesServer(a: string, b: string): boolean {
    return Boolean(
      this.get(
        'SELECT 1 FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id WHERE m1.user_id = ? AND m2.user_id = ? LIMIT 1',
        a,
        b,
      ),
    );
  }

  // --------------------------------------------------------- sessions ----
  createSession(tokenHash: string, userId: string, userAgent: string) {
    const now = Date.now();
    this.run(
      'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, user_agent) VALUES (?,?,?,?,?)',
      tokenHash,
      userId,
      now,
      now,
      userAgent.slice(0, 200),
    );
  }

  sessionUser(tokenHash: string, maxAgeMs: number): UserRow | undefined {
    const s = this.get<{ user_id: string; last_seen_at: number }>(
      'SELECT user_id, last_seen_at FROM sessions WHERE token_hash = ?',
      tokenHash,
    );
    if (!s) return undefined;
    const now = Date.now();
    if (now - s.last_seen_at > maxAgeMs) {
      this.deleteSession(tokenHash);
      return undefined;
    }
    // Não regrava a cada request: uma vez por hora basta para "lembrar de mim".
    if (now - s.last_seen_at > 3_600_000) {
      this.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', now, tokenHash);
    }
    const user = this.userById(s.user_id);
    return user?.suspended_at ? undefined : user;
  }

  deleteSession(tokenHash: string) {
    this.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
  }
  deleteOtherSessions(userId: string, keepTokenHash: string) {
    this.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, keepTokenHash);
  }
  deleteAllSessions(userId: string) {
    this.run('DELETE FROM sessions WHERE user_id = ?', userId);
  }

  // ------------------------------------- notificação com o app fechado ---
  secret(name: string): string | undefined {
    return this.get<{ value: string }>('SELECT value FROM secrets WHERE name = ?', name)?.value;
  }
  saveSecret(name: string, value: string) {
    this.run('INSERT INTO secrets (name, value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', name, value);
  }

  savePushSub(tokenHash: string, userId: string, sub: PushSub) {
    this.tx(() => {
      // o mesmo aparelho entrou com outra conta: a inscrição antiga sai
      this.run('DELETE FROM push_subs WHERE endpoint = ? OR token_hash = ?', sub.endpoint, tokenHash);
      this.run(
        'INSERT INTO push_subs (token_hash, user_id, endpoint, p256dh, auth, quiet, created_at) VALUES (?,?,?,?,?,?,?)',
        tokenHash,
        userId,
        sub.endpoint,
        sub.p256dh,
        sub.auth,
        sub.quiet ? 1 : 0,
        Date.now(),
      );
    });
  }
  pushSubOf(tokenHash: string): PushSub | null {
    const r = this.get('SELECT endpoint, p256dh, auth, quiet FROM push_subs WHERE token_hash = ?', tokenHash);
    return r ? toPushSub(r) : null;
  }
  /** Os aparelhos da pessoa em que a sessão ainda vale. */
  pushSubs(userId: string): PushSub[] {
    const since = Date.now() - config.sessionDays * 86_400_000;
    return this.all(
      'SELECT p.endpoint, p.p256dh, p.auth, p.quiet FROM push_subs p JOIN sessions s ON s.token_hash = p.token_hash WHERE p.user_id = ? AND s.last_seen_at > ?',
      userId,
      since,
    ).map(toPushSub);
  }
  /** Quem tem algum aparelho inscrito. */
  pushUsers(): Set<string> {
    return new Set(this.all<{ user_id: string }>('SELECT DISTINCT user_id FROM push_subs').map((r) => r.user_id));
  }
  deletePushSub(tokenHash: string) {
    this.run('DELETE FROM push_subs WHERE token_hash = ?', tokenHash);
  }
  deletePushEndpoint(endpoint: string) {
    this.run('DELETE FROM push_subs WHERE endpoint = ?', endpoint);
  }
  setPushQuiet(tokenHash: string, quiet: boolean) {
    this.run('UPDATE push_subs SET quiet = ? WHERE token_hash = ? AND quiet <> ?', quiet ? 1 : 0, tokenHash, quiet ? 1 : 0);
  }

  // ---------------------------------------------------------- servers ----
  createServer(ownerId: string, name: string, accent: string, icon: string | null, template: ServerTemplate) {
    const id = newId();
    const now = Date.now();
    this.tx(() => {
      this.run(
        'INSERT INTO servers (id, name, owner_id, accent, icon, created_at) VALUES (?,?,?,?,?,?)',
        id,
        name,
        ownerId,
        accent,
        icon,
        now,
      );
      this.run('INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?,?,?,?)', id, ownerId, 'owner', now);
      // Já nasce com um cargo Admin (vazio): é só dar para alguém.
      this.run(
        'INSERT INTO roles (id, server_id, name, color, position, perms, hoist, mentionable, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        newId(),
        id,
        'Admin',
        '#E5484D',
        1,
        PERM.admin,
        1,
        1,
        now,
      );
      TEMPLATES[template].forEach((ch, i) => {
        this.run(
          'INSERT INTO channels (id, server_id, name, type, topic, position, created_at) VALUES (?,?,?,?,?,?,?)',
          newId(),
          id,
          ch.name,
          ch.type,
          ch.topic ?? '',
          i,
          now,
        );
      });
    });
    return id;
  }

  serverRow(id: string) {
    return this.get('SELECT * FROM servers WHERE id = ?', id);
  }

  serverFor(serverId: string, userId: string): Server | null {
    const s = this.get(
      `SELECT s.* FROM servers s JOIN members m ON m.server_id = s.id AND m.user_id = ?
       WHERE s.id = ?`,
      userId,
      serverId,
    );
    if (!s) return null;
    const ctx: PermContext = { ownerId: s.owner_id, basePerms: s.base_perms, roles: this.rolesOf(serverId) };
    return {
      id: s.id,
      name: s.name,
      ownerId: s.owner_id,
      accent: s.accent,
      icon: s.icon ?? null,
      createdAt: s.created_at,
      role: legacyRole(ctx, userId, this.roleIdsOf(serverId, userId)),
      channels: this.channelsFor(serverId, userId),
      roles: ctx.roles,
      basePerms: ctx.basePerms,
      mate: toMate(s),
      sounds: toSounds(s),
      soundboard: this.soundboardOf(serverId),
      rpg: toRpg(s),
    };
  }

  serversOf(userId: string): Server[] {
    const rows = this.all<{ server_id: string }>(
      'SELECT server_id FROM members WHERE user_id = ? ORDER BY joined_at',
      userId,
    );
    return rows.map((r) => this.serverFor(r.server_id, userId)!).filter(Boolean);
  }

  serverCountOf(userId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM members WHERE user_id = ?', userId)!.n);
  }

  updateServer(id: string, patch: { name?: string; accent?: string; icon?: string | null }) {
    const sets: string[] = [];
    const vals: any[] = [];
    if (patch.name !== undefined) (sets.push('name = ?'), vals.push(patch.name));
    if (patch.accent !== undefined) (sets.push('accent = ?'), vals.push(patch.accent));
    if (patch.icon !== undefined) (sets.push('icon = ?'), vals.push(patch.icon));
    if (sets.length) this.run(`UPDATE servers SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    const s = this.serverRow(id)!;
    return {
      id: s.id,
      name: s.name,
      ownerId: s.owner_id,
      accent: s.accent,
      icon: s.icon ?? null,
      createdAt: s.created_at,
      mate: toMate(s),
      sounds: toSounds(s),
      soundboard: this.soundboardOf(id),
      rpg: toRpg(s),
    };
  }

  // -------------------------------------------------------------- modo RPG ---
  rpgOf(serverId: string): RpgConfig | null {
    return toRpg(this.serverRow(serverId) ?? {});
  }

  setRpg(serverId: string, cfg: RpgConfig) {
    this.run('UPDATE servers SET rpg = ? WHERE id = ?', JSON.stringify(cfg), serverId);
    return this.updateServer(serverId, {});
  }

  /** A biblioteca de personagens do mestre. */
  rpgCast(serverId: string): RpgCast[] {
    return parseJson<RpgCast[]>(this.serverRow(serverId)?.rpg_cast) ?? [];
  }

  setRpgCast(serverId: string, cast: RpgCast[]) {
    this.run('UPDATE servers SET rpg_cast = ? WHERE id = ?', JSON.stringify(cast), serverId);
  }

  private toSheet(r: Row): RpgSheet {
    const d = JSON.parse(r.data);
    return { ...d, id: r.id, serverId: r.server_id, ownerId: r.owner_id ?? null, hidden: Boolean(r.hidden), createdAt: r.created_at, updatedAt: r.updated_at };
  }

  rpgSheets(serverId: string): RpgSheet[] {
    return this.all('SELECT * FROM rpg_sheets WHERE server_id = ? ORDER BY created_at', serverId).map((r) => this.toSheet(r));
  }

  rpgSheet(id: string): RpgSheet | null {
    const r = this.get('SELECT * FROM rpg_sheets WHERE id = ?', id);
    return r ? this.toSheet(r) : null;
  }

  rpgSheetCount(serverId: string, ownerId?: string): number {
    return Number(
      ownerId
        ? this.get('SELECT COUNT(*) AS n FROM rpg_sheets WHERE server_id = ? AND owner_id = ?', serverId, ownerId)!.n
        : this.get('SELECT COUNT(*) AS n FROM rpg_sheets WHERE server_id = ?', serverId)!.n,
    );
  }

  /** Grava a ficha inteira (nova ou mudada). */
  saveRpgSheet(sheet: RpgSheet): RpgSheet {
    const { id, serverId, ownerId, hidden, createdAt, updatedAt: _, ...data } = sheet;
    const now = Date.now();
    this.run(
      `INSERT INTO rpg_sheets (id, server_id, owner_id, hidden, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET owner_id = excluded.owner_id, hidden = excluded.hidden, data = excluded.data, updated_at = excluded.updated_at`,
      id,
      serverId,
      ownerId,
      hidden ? 1 : 0,
      JSON.stringify(data),
      createdAt,
      now,
    );
    return this.rpgSheet(id)!;
  }

  deleteRpgSheet(id: string) {
    this.run('DELETE FROM rpg_sheets WHERE id = ?', id);
  }

  private toScene(r: Row): RpgScene {
    return { ...JSON.parse(r.data), id: r.id, serverId: r.server_id, position: r.position, updatedAt: r.updated_at };
  }

  rpgScenes(serverId: string): RpgScene[] {
    return this.all('SELECT * FROM rpg_scenes WHERE server_id = ? ORDER BY position', serverId).map((r) => this.toScene(r));
  }

  rpgScene(id: string): RpgScene | null {
    const r = this.get('SELECT * FROM rpg_scenes WHERE id = ?', id);
    return r ? this.toScene(r) : null;
  }

  saveRpgScene(scene: RpgScene): RpgScene {
    const { id, serverId, position, updatedAt: _, ...data } = scene;
    this.run(
      `INSERT INTO rpg_scenes (id, server_id, position, data, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET position = excluded.position, data = excluded.data, updated_at = excluded.updated_at`,
      id,
      serverId,
      position,
      JSON.stringify(data),
      Date.now(),
    );
    return this.rpgScene(id)!;
  }

  deleteRpgScene(id: string) {
    this.run('DELETE FROM rpg_scenes WHERE id = ?', id);
  }

  /** Prende uma imagem enviada à ficha ou à mesa (ou solta, com null no servidor). */
  claimRpgImage(uploadId: string, serverId: string | null) {
    this.run('UPDATE attachments SET message_id = ? WHERE id = ?', serverId ? rpgClaim(serverId) : null, uploadId);
  }

  // --------------------------------------------------- sons do servidor ---
  /** Troca um som da sala (entrar, sair, mutar…). null = volta para o da Sintonia. */
  setServerSound(serverId: string, slot: ServerSoundSlot, value: { id: string; url: string; name: string } | null) {
    this.tx(() => {
      const all = parseJson<Record<string, { id: string; url: string; name: string }>>(this.serverRow(serverId)?.sounds) ?? {};
      const old = all[slot];
      if (old && old.id !== value?.id) this.run('UPDATE attachments SET message_id = NULL WHERE id = ?', old.id);
      if (value) {
        this.run('UPDATE attachments SET message_id = ? WHERE id = ?', soundClaim(serverId), value.id);
        all[slot] = value;
      } else delete all[slot];
      this.run('UPDATE servers SET sounds = ? WHERE id = ?', JSON.stringify(all), serverId);
    });
    return this.updateServer(serverId, {});
  }

  soundboardOf(serverId: string): BoardSound[] {
    return this.all('SELECT * FROM soundboard WHERE server_id = ? ORDER BY created_at', serverId).map(toBoardSound);
  }

  boardSound(serverId: string, id: string): BoardSound | null {
    const r = this.get('SELECT * FROM soundboard WHERE id = ? AND server_id = ?', id, serverId);
    return r ? toBoardSound(r) : null;
  }

  addBoardSound(serverId: string, by: string, sound: { name: string; emoji: string; uploadId: string; url: string; seconds: number }) {
    const id = newId();
    this.tx(() => {
      this.run(
        'INSERT INTO soundboard (id, server_id, name, emoji, upload_id, url, seconds, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        serverId,
        sound.name,
        sound.emoji,
        sound.uploadId,
        sound.url,
        sound.seconds,
        by,
        Date.now(),
      );
      this.run('UPDATE attachments SET message_id = ? WHERE id = ?', soundClaim(serverId), sound.uploadId);
    });
    return this.boardSound(serverId, id)!;
  }

  renameBoardSound(serverId: string, id: string, patch: { name?: string; emoji?: string }) {
    if (patch.name !== undefined) this.run('UPDATE soundboard SET name = ? WHERE id = ? AND server_id = ?', patch.name, id, serverId);
    if (patch.emoji !== undefined) this.run('UPDATE soundboard SET emoji = ? WHERE id = ? AND server_id = ?', patch.emoji, id, serverId);
  }

  /** Tira o efeito; quem tinha ele como som de entrada volta para o da sala. Devolve quem perdeu. */
  deleteBoardSound(serverId: string, id: string): string[] {
    return this.tx(() => {
      const r = this.get<{ upload_id: string }>('SELECT upload_id FROM soundboard WHERE id = ? AND server_id = ?', id, serverId);
      if (!r) return [];
      this.run('DELETE FROM soundboard WHERE id = ?', id);
      this.run('UPDATE attachments SET message_id = NULL WHERE id = ?', r.upload_id);
      const users = this.all<{ user_id: string }>('SELECT user_id FROM members WHERE server_id = ? AND entry_sound = ?', serverId, id).map((m) => m.user_id);
      this.run('UPDATE members SET entry_sound = NULL WHERE server_id = ? AND entry_sound = ?', serverId, id);
      return users;
    });
  }

  setEntrySound(serverId: string, userId: string, soundId: string | null) {
    this.run('UPDATE members SET entry_sound = ? WHERE server_id = ? AND user_id = ?', soundId, serverId, userId);
    return this.member(serverId, userId);
  }

  /**
   * Troca a música ou uma das imagens (lousa, mesa, cena 3 ou 4) do edit do xeque-mate.
   * O arquivo novo fica preso ao servidor (não some na faxina); o antigo fica
   * solto e a faxina leva.
   */
  setServerMate(serverId: string, slot: MateSlot, value: { id: string; url: string; name?: string; face?: MateFace } | null) {
    const column = MATE_COLUMNS[slot];
    this.tx(() => {
      const old = parseJson<{ id: string }>(this.serverRow(serverId)?.[column]);
      if (old && old.id !== value?.id) this.run('UPDATE attachments SET message_id = NULL WHERE id = ?', old.id);
      if (value) this.run('UPDATE attachments SET message_id = ? WHERE id = ?', mateClaim(serverId), value.id);
      this.run(`UPDATE servers SET ${column} = ? WHERE id = ?`, value ? JSON.stringify(value) : null, serverId);
    });
    return this.updateServer(serverId, {});
  }

  /** Imagem que a pessoa enviou e ainda não usou em nada. */
  unusedUpload(uploadId: string, userId: string): AttachmentRow | null {
    return this.get<AttachmentRow>('SELECT * FROM attachments WHERE id = ? AND uploader_id = ? AND message_id IS NULL', uploadId, userId) ?? null;
  }

  deleteServer(id: string) {
    this.run('DELETE FROM servers WHERE id = ?', id);
  }

  // ---------------------------------------------------------- members ----
  member(serverId: string, userId: string): Member | null {
    const r = this.get('SELECT * FROM members WHERE server_id = ? AND user_id = ?', serverId, userId);
    if (!r) return null;
    return toMember(r, this.permContext(serverId)!, this.roleIdsOf(serverId, userId));
  }
  membersOf(serverId: string): Member[] {
    const ctx = this.permContext(serverId);
    if (!ctx) return [];
    const byUser = this.memberRoleMap(serverId);
    return this.all('SELECT * FROM members WHERE server_id = ? ORDER BY joined_at', serverId).map((r) =>
      toMember(r, ctx, byUser.get(r.user_id) ?? []),
    );
  }
  memberIds(serverId: string): string[] {
    return this.all<{ user_id: string }>('SELECT user_id FROM members WHERE server_id = ?', serverId).map(
      (r) => r.user_id,
    );
  }
  membersForUser(userId: string): Member[] {
    return this.all<{ server_id: string }>('SELECT server_id FROM members WHERE user_id = ?', userId).flatMap((r) =>
      this.membersOf(r.server_id),
    );
  }
  usersOfServer(serverId: string): PublicUser[] {
    return this.all('SELECT u.* FROM users u JOIN members m ON m.user_id = u.id WHERE m.server_id = ?', serverId).map(
      toPublicUser,
    );
  }
  addMember(serverId: string, userId: string): Member {
    this.run(
      'INSERT OR IGNORE INTO members (server_id, user_id, role, joined_at) VALUES (?,?,?,?)',
      serverId,
      userId,
      'member',
      Date.now(),
    );
    return this.member(serverId, userId)!;
  }
  /** Apelido neste servidor ('' = volta ao nome da pessoa). */
  setNick(serverId: string, userId: string, nick: string): Member {
    this.run('UPDATE members SET nick = ? WHERE server_id = ? AND user_id = ?', nick, serverId, userId);
    return this.member(serverId, userId)!;
  }
  /**
   * O "Tornar admin / Tirar admin" do app antigo: dá o cargo de Administrador
   * mais baixo (cria um, se não houver) ou tira os cargos que fazem a pessoa
   * ser "admin" para o app antigo.
   */
  setLegacyRole(serverId: string, userId: string, role: 'admin' | 'member') {
    this.tx(() => {
      if (role === 'admin') {
        let adminRole = this.rolesOf(serverId)
          .filter((r) => r.perms & PERM.admin)
          .sort((a, b) => a.position - b.position)[0];
        if (!adminRole) adminRole = this.createRole(serverId, { name: 'Admin', color: '#E5484D', perms: PERM.admin }, 'top');
        this.addMemberRole(serverId, userId, adminRole.id);
      } else {
        for (const r of this.rolesOf(serverId)) if (r.perms & LEGACY_ADMIN) this.removeMemberRole(serverId, userId, r.id);
      }
    });
    return this.member(serverId, userId)!;
  }

  // ----------------------------------------------------------- cargos ----
  permContext(serverId: string): PermContext | null {
    const s = this.get<{ owner_id: string; base_perms: number }>('SELECT owner_id, base_perms FROM servers WHERE id = ?', serverId);
    if (!s) return null;
    return { ownerId: s.owner_id, basePerms: s.base_perms, roles: this.rolesOf(serverId) };
  }
  rolesOf(serverId: string): ServerRole[] {
    return this.all('SELECT * FROM roles WHERE server_id = ? ORDER BY position DESC', serverId).map(toRole);
  }
  role(id: string): (ServerRole & { serverId: string }) | null {
    const r = this.get('SELECT * FROM roles WHERE id = ?', id);
    return r ? { ...toRole(r), serverId: r.server_id } : null;
  }
  roleCount(serverId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM roles WHERE server_id = ?', serverId)!.n);
  }
  basePerms(serverId: string): number {
    return Number(this.get('SELECT base_perms AS p FROM servers WHERE id = ?', serverId)?.p ?? DEFAULT_BASE_PERMS);
  }
  roleIdsOf(serverId: string, userId: string): string[] {
    return this.all<{ role_id: string }>('SELECT role_id FROM member_roles WHERE server_id = ? AND user_id = ?', serverId, userId).map(
      (r) => r.role_id,
    );
  }
  private memberRoleMap(serverId: string) {
    const map = new Map<string, string[]>();
    for (const r of this.all<{ user_id: string; role_id: string }>('SELECT user_id, role_id FROM member_roles WHERE server_id = ?', serverId)) {
      const list = map.get(r.user_id);
      if (list) list.push(r.role_id);
      else map.set(r.user_id, [r.role_id]);
    }
    return map;
  }
  /** Tudo que a pessoa pode neste servidor (0 = não é membro). */
  permsOf(serverId: string, userId: string): number {
    const ctx = this.permContext(serverId);
    if (!ctx || !this.get('SELECT 1 AS x FROM members WHERE server_id = ? AND user_id = ?', serverId, userId)) return 0;
    return permsOf(ctx, userId, this.roleIdsOf(serverId, userId));
  }
  /** Altura da pessoa na hierarquia (dono = infinito, sem cargo = 0). */
  topOf(serverId: string, userId: string): number {
    const ctx = this.permContext(serverId);
    if (!ctx) return 0;
    return topOf(ctx, userId, this.roleIdsOf(serverId, userId));
  }
  /** Cargo novo entra logo acima de "todos" (ou no topo, para o app antigo). */
  createRole(
    serverId: string,
    input: { name: string; color?: string; perms?: number; hoist?: boolean; mentionable?: boolean },
    where: 'bottom' | 'top' = 'bottom',
  ): ServerRole {
    const id = newId();
    this.tx(() => {
      let position = 1;
      if (where === 'bottom') this.run('UPDATE roles SET position = position + 1 WHERE server_id = ?', serverId);
      else position = this.roleCount(serverId) + 1;
      this.run(
        'INSERT INTO roles (id, server_id, name, color, position, perms, hoist, mentionable, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        id,
        serverId,
        input.name,
        input.color ?? '',
        position,
        input.perms ?? 0,
        input.hoist === false ? 0 : 1,
        input.mentionable === false ? 0 : 1,
        Date.now(),
      );
    });
    return this.role(id)!;
  }
  updateRole(id: string, patch: { name?: string; color?: string; perms?: number; hoist?: boolean; mentionable?: boolean }) {
    const sets: string[] = [];
    const vals: any[] = [];
    if (patch.name !== undefined) (sets.push('name = ?'), vals.push(patch.name));
    if (patch.color !== undefined) (sets.push('color = ?'), vals.push(patch.color));
    if (patch.perms !== undefined) (sets.push('perms = ?'), vals.push(patch.perms));
    if (patch.hoist !== undefined) (sets.push('hoist = ?'), vals.push(patch.hoist ? 1 : 0));
    if (patch.mentionable !== undefined) (sets.push('mentionable = ?'), vals.push(patch.mentionable ? 1 : 0));
    if (sets.length) this.run(`UPDATE roles SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return this.role(id)!;
  }
  /** Apaga e fecha o buraco na hierarquia. */
  deleteRole(id: string) {
    const r = this.role(id);
    if (!r) return;
    this.tx(() => {
      this.run('DELETE FROM roles WHERE id = ?', id);
      this.run('UPDATE roles SET position = position - 1 WHERE server_id = ? AND position > ?', r.serverId, r.position);
    });
  }
  /** A hierarquia inteira, do mais alto para o mais baixo. */
  reorderRoles(serverId: string, ids: string[]) {
    this.tx(() => {
      ids.forEach((id, i) => this.run('UPDATE roles SET position = ? WHERE id = ? AND server_id = ?', ids.length - i, id, serverId));
    });
  }
  setBasePerms(serverId: string, perms: number) {
    this.run('UPDATE servers SET base_perms = ? WHERE id = ?', perms, serverId);
  }
  addMemberRole(serverId: string, userId: string, roleId: string) {
    this.run('INSERT OR IGNORE INTO member_roles (server_id, user_id, role_id) VALUES (?,?,?)', serverId, userId, roleId);
  }
  removeMemberRole(serverId: string, userId: string, roleId: string) {
    this.run('DELETE FROM member_roles WHERE server_id = ? AND user_id = ? AND role_id = ?', serverId, userId, roleId);
  }
  roleMemberIds(roleId: string): string[] {
    return this.all<{ user_id: string }>('SELECT user_id FROM member_roles WHERE role_id = ?', roleId).map((r) => r.user_id);
  }

  /**
   * Quem a mensagem chama de verdade: só membros do servidor, só cargos que
   * existem, e @todos, @online e cargo fechado só se o autor puder.
   */
  resolveMentions(serverId: string, authorId: string, content: string): Mentions | undefined {
    if (!content.includes('@')) return undefined;
    const parsed = parseMentions(content);
    const ctx = this.permContext(serverId);
    if (!ctx) return undefined;
    const canAll = hasPerm(permsOf(ctx, authorId, this.roleIdsOf(serverId, authorId)), 'mentionAll');
    const users = new Set<string>();
    for (const name of parsed.usernames.slice(0, 50)) {
      const r = this.get<{ id: string }>(
        'SELECT u.id FROM users u JOIN members m ON m.user_id = u.id AND m.server_id = ? WHERE u.username = ? COLLATE NOCASE',
        serverId,
        name,
      );
      if (r) users.add(r.id);
    }
    const mentions: Mentions = {
      users: [...users],
      roles: parsed.roles.filter((id) => ctx.roles.some((r) => r.id === id && (r.mentionable || canAll))),
      everyone: parsed.everyone && canAll,
      online: parsed.online && canAll,
    };
    return hasMentions(mentions) ? mentions : undefined;
  }
  removeMember(serverId: string, userId: string) {
    this.run('DELETE FROM members WHERE server_id = ? AND user_id = ?', serverId, userId);
  }

  // --------------------------------------------------------- channels ----
  channelsOf(serverId: string): Channel[] {
    return this.all(`${CHANNEL} WHERE c.server_id = ? ORDER BY (c.type = 'voice'), c.position, c.created_at`, serverId).map(toChannel);
  }
  channel(id: string): Channel | null {
    const r = this.get(`${CHANNEL} WHERE c.id = ?`, id);
    return r ? toChannel(r) : null;
  }

  // Quem enxerga o quê. Todo envio e toda leitura de canal passa por aqui.
  /** A pessoa é do servidor e enxerga o canal? */
  canSee(channel: Channel, userId: string): boolean {
    if (!this.get('SELECT 1 AS x FROM members WHERE server_id = ? AND user_id = ?', channel.serverId, userId)) return false;
    return !channel.roles || canSeeChannel(this.permContext(channel.serverId)!, channel, userId, this.roleIdsOf(channel.serverId, userId));
  }
  /** Os canais do servidor que a pessoa enxerga. */
  channelsFor(serverId: string, userId: string): Channel[] {
    const ctx = this.permContext(serverId);
    if (!ctx) return [];
    const roles = this.roleIdsOf(serverId, userId);
    return this.channelsOf(serverId).filter((ch) => canSeeChannel(ctx, ch, userId, roles));
  }
  /** Quem recebe o que acontece no canal. */
  channelAudience(channel: Channel): string[] {
    const ids = this.memberIds(channel.serverId);
    if (!channel.roles) return ids;
    const ctx = this.permContext(channel.serverId);
    if (!ctx) return [];
    const byUser = this.memberRoleMap(channel.serverId);
    return ids.filter((id) => canSeeChannel(ctx, channel, id, byUser.get(id) ?? []));
  }
  /** Para cada canal fechado do servidor, quem enxerga (para comparar antes e depois de uma mudança). */
  privateAudiences(serverId: string): Map<string, Set<string>> {
    return new Map(
      this.channelsOf(serverId)
        .filter((ch) => ch.roles)
        .map((ch) => [ch.id, new Set(this.channelAudience(ch))]),
    );
  }
  /** Fecha o canal para estes cargos (null = abre para todos). */
  setChannelRoles(id: string, roles: string[] | null) {
    this.tx(() => {
      this.run('UPDATE channels SET private = ? WHERE id = ?', roles ? 1 : 0, id);
      this.run('DELETE FROM channel_roles WHERE channel_id = ?', id);
      for (const role of roles ?? []) this.run('INSERT OR IGNORE INTO channel_roles (channel_id, role_id) VALUES (?,?)', id, role);
    });
  }
  channelCount(serverId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM channels WHERE server_id = ?', serverId)!.n);
  }
  createChannel(serverId: string, name: string, type: ChannelType, topic: string): Channel {
    const id = newId();
    // lista de tarefas mora junto dos canais de texto (mesma ordem, mesma seção)
    const dbType = type === 'tasks' ? 'text' : type;
    const pos = Number(
      this.get('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM channels WHERE server_id = ? AND type = ?', serverId, dbType)!.p,
    );
    this.run(
      'INSERT INTO channels (id, server_id, name, type, kind, topic, position, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id,
      serverId,
      name,
      dbType,
      type === 'tasks' ? 'tasks' : '',
      topic,
      pos,
      Date.now(),
    );
    return this.channel(id)!;
  }

  // ------------------------------------------------------------ tarefas ---
  tasks(channelId: string): Task[] {
    return this.all('SELECT * FROM tasks WHERE channel_id = ? ORDER BY position, created_at', channelId).map(toTask);
  }
  task(id: string): Task | null {
    const r = this.get('SELECT * FROM tasks WHERE id = ?', id);
    return r ? toTask(r) : null;
  }
  taskCount(channelId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM tasks WHERE channel_id = ?', channelId)!.n);
  }
  createTask(channelId: string, text: string, by: string | null, opts: { done?: boolean; at?: number } = {}): Task {
    const id = newId();
    const at = opts.at ?? Date.now();
    const pos = Number(this.get('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM tasks WHERE channel_id = ?', channelId)!.p);
    this.run(
      'INSERT INTO tasks (id, channel_id, text, done_at, done_by, created_by, created_at, position) VALUES (?,?,?,?,?,?,?,?)',
      id,
      channelId,
      text,
      opts.done ? at : null,
      opts.done ? by : null,
      by,
      at,
      pos,
    );
    return this.task(id)!;
  }
  updateTask(id: string, patch: { text?: string; done?: boolean }, by: string): Task {
    if (patch.text !== undefined) this.run('UPDATE tasks SET text = ? WHERE id = ?', patch.text, id);
    if (patch.done === true) this.run('UPDATE tasks SET done_at = COALESCE(done_at, ?), done_by = COALESCE(done_by, ?) WHERE id = ?', Date.now(), by, id);
    if (patch.done === false) this.run('UPDATE tasks SET done_at = NULL, done_by = NULL WHERE id = ?', id);
    return this.task(id)!;
  }
  /**
   * Muda a tarefa de lugar: fica logo antes de `before` (null = no fim).
   * Devolve as tarefas que mudaram: quase sempre só ela (a posição é
   * quebrada, cabe entre as vizinhas); quando o vão acaba, renumera a lista.
   */
  moveTask(id: string, before: string | null): Task[] {
    return this.tx(() => {
      const task = this.task(id)!;
      const list = this.tasks(task.channelId).filter((t) => t.id !== id);
      const at = before ? list.findIndex((t) => t.id === before) : list.length;
      if (at < 0) return [];
      const prev = at > 0 ? list[at - 1].position : null;
      const next = at < list.length ? list[at].position : null;
      const position = prev === null ? (next ?? 1) - 1 : next === null ? prev + 1 : (prev + next) / 2;
      const fits = (prev === null || position - prev > 1e-6) && (next === null || next - position > 1e-6);
      if (fits) {
        this.run('UPDATE tasks SET position = ? WHERE id = ?', position, id);
        return [this.task(id)!];
      }
      list.splice(at, 0, task);
      list.forEach((t, i) => this.run('UPDATE tasks SET position = ? WHERE id = ?', i + 1, t.id));
      return this.tasks(task.channelId);
    });
  }
  deleteTask(id: string) {
    this.run('DELETE FROM tasks WHERE id = ?', id);
  }
  /** Todas as mensagens de um canal, da mais antiga para a mais nova (para virar tarefa). */
  allMessages(channelId: string): Message[] {
    return this.all('SELECT * FROM messages WHERE channel_id = ? ORDER BY id', channelId).map(toMessage);
  }
  updateChannel(id: string, patch: { name?: string; topic?: string }) {
    if (patch.name !== undefined) this.run('UPDATE channels SET name = ? WHERE id = ?', patch.name, id);
    if (patch.topic !== undefined) this.run('UPDATE channels SET topic = ? WHERE id = ?', patch.topic, id);
    return this.channel(id)!;
  }
  deleteChannel(id: string) {
    this.run('DELETE FROM channels WHERE id = ?', id);
  }
  /** Grava a ordem nova (posição = índice na lista). Devolve só os canais que mudaram. */
  reorderChannels(ids: string[]): Channel[] {
    return this.tx(() => {
      const changed: Channel[] = [];
      ids.forEach((id, position) => {
        if (this.channel(id)?.position === position) return;
        this.run('UPDATE channels SET position = ? WHERE id = ?', position, id);
        changed.push(this.channel(id)!);
      });
      return changed;
    });
  }

  // ------------------------------------------- anúncios de versão ----
  /** versões já anunciadas neste canal */
  announcedReleases(channelId: string): Set<string> {
    return new Set(this.all<{ version: string }>('SELECT version FROM release_posts WHERE channel_id = ?', channelId).map((r) => r.version));
  }
  markReleaseAnnounced(channelId: string, version: string, messageId: string | null) {
    this.run(
      'INSERT OR IGNORE INTO release_posts (channel_id, version, message_id, posted_at) VALUES (?,?,?,?)',
      channelId,
      version,
      messageId,
      Date.now(),
    );
  }

  // --------------------------------------------------------- messages ----
  createMessage(channelId: string, authorId: string, content: string, mentions?: Mentions, extra?: MessageExtra): Message {
    const id = newId();
    this.run(
      'INSERT INTO messages (id, channel_id, author_id, content, created_at, mentions, extra) VALUES (?,?,?,?,?,?,?)',
      id,
      channelId,
      authorId,
      content,
      Date.now(),
      mentions ? JSON.stringify(mentions) : null,
      extra ? JSON.stringify(extra) : null,
    );
    return this.message(id)!;
  }
  message(id: string): Message | null {
    const r = this.get('SELECT * FROM messages WHERE id = ?', id);
    return r ? this.dress([toMessage(r)], 'messages')[0] : null;
  }
  messages(channelId: string, at: PageAt, limit: number): MessagePage {
    const page = this.page('messages', 'channel_id', channelId, at, limit);
    return { ...page, messages: this.dress(page.rows.map(toMessage), 'messages') };
  }
  /** Imagens, o começo da mensagem respondida e as reações. */
  private dress(messages: Message[], table: 'messages' | 'dm_messages'): Message[] {
    return this.withPolls(this.withPins(this.withReactions(this.withReplies(this.withAttachments(messages), table))));
  }
  private withPolls(messages: Message[]): Message[] {
    const polls = messages.filter((m) => m.poll);
    if (!polls.length) return messages;
    const rows = this.all<{ message_id: string; option: number; user_id: string }>(
      `SELECT message_id, option, user_id FROM poll_votes WHERE message_id IN (${polls.map(() => '?').join(',')}) ORDER BY created_at, user_id`,
      ...polls.map((m) => m.id),
    );
    const by = new Map(polls.map((m) => [m.id, m.poll!]));
    for (const r of rows) by.get(r.message_id)?.options[r.option]?.votes.push(r.user_id);
    return messages;
  }
  /** Troca os votos da pessoa nesta enquete (lista vazia = tirou o voto). */
  vote(messageId: string, userId: string, options: number[]) {
    this.tx(() => {
      this.run('DELETE FROM poll_votes WHERE message_id = ? AND user_id = ?', messageId, userId);
      const now = Date.now();
      for (const o of options) this.run('INSERT INTO poll_votes (message_id, option, user_id, created_at) VALUES (?,?,?,?)', messageId, o, userId, now);
    });
  }
  /** Encerra a enquete agora (o extra da mensagem guarda quando). */
  closePoll(messageId: string, table: 'messages' | 'dm_messages') {
    const row = this.get<{ extra: string | null }>(`SELECT extra FROM ${table} WHERE id = ?`, messageId);
    if (!row?.extra) return;
    const extra = JSON.parse(row.extra) as MessageExtra;
    if (!extra.poll || extra.poll.closedAt) return;
    extra.poll.closedAt = Date.now();
    this.run(`UPDATE ${table} SET extra = ? WHERE id = ?`, JSON.stringify(extra), messageId);
  }
  private withPins(messages: Message[]): Message[] {
    if (!messages.length) return messages;
    const rows = this.all<{ message_id: string; pinned_by: string | null; pinned_at: number }>(
      `SELECT message_id, pinned_by, pinned_at FROM pins WHERE message_id IN (${messages.map(() => '?').join(',')})`,
      ...messages.map((m) => m.id),
    );
    if (!rows.length) return messages;
    const by = new Map(rows.map((r) => [r.message_id, { by: r.pinned_by, at: r.pinned_at }]));
    for (const m of messages) {
      const p = by.get(m.id);
      if (p) m.pinned = p;
    }
    return messages;
  }
  /** Fixa ou desafixa. false = já tem o máximo de fixadas aqui. */
  pinMessage(messageId: string, scopeId: string, userId: string, on: boolean): boolean {
    if (!on) {
      this.run('DELETE FROM pins WHERE message_id = ?', messageId);
      return true;
    }
    return this.tx(() => {
      if (this.get('SELECT 1 FROM pins WHERE message_id = ?', messageId)) return true;
      const n = Number(this.get<{ n: number }>('SELECT COUNT(*) AS n FROM pins WHERE scope_id = ?', scopeId)!.n);
      if (n >= LIMITS.pinsPerChannel) return false;
      this.run('INSERT INTO pins (message_id, scope_id, pinned_by, pinned_at) VALUES (?,?,?,?)', messageId, scopeId, userId, Date.now());
      return true;
    });
  }
  /** As fixadas de um canal ou conversa, da fixada por último para a primeira. */
  pinned(scopeId: string, table: 'messages' | 'dm_messages'): Message[] {
    const rows = this.all(`SELECT m.* FROM ${table} m JOIN pins p ON p.message_id = m.id WHERE p.scope_id = ? ORDER BY p.pinned_at DESC, m.id DESC`, scopeId);
    return this.dress(rows.map(table === 'messages' ? toMessage : toDmMessage), table);
  }
  private withReactions(messages: Message[]): Message[] {
    if (!messages.length) return messages;
    const rows = this.all<{ message_id: string; emoji: string; user_id: string }>(
      `SELECT message_id, emoji, user_id FROM reactions WHERE message_id IN (${messages.map(() => '?').join(',')}) ORDER BY created_at, emoji, user_id`,
      ...messages.map((m) => m.id),
    );
    if (!rows.length) return messages;
    const by = new Map<string, Map<string, string[]>>();
    for (const r of rows) {
      const list = by.get(r.message_id) ?? new Map<string, string[]>();
      list.set(r.emoji, [...(list.get(r.emoji) ?? []), r.user_id]);
      by.set(r.message_id, list);
    }
    for (const m of messages) {
      const list = by.get(m.id);
      if (list) m.reactions = [...list].map(([emoji, users]) => ({ emoji, users }));
    }
    return messages;
  }
  /**
   * Busca no texto das mensagens de `scope` (canais visíveis ou uma conversa),
   * da mais nova para a mais antiga. `q` vazio com filtro também vale.
   */
  search(
    scope: { table: 'messages' | 'dm_messages'; ids: string[] },
    opt: { q: string; from?: string | null; has?: 'image' | 'link' | 'gif' | 'voice' | null; before?: string | null; limit: number },
  ): { messages: Message[]; total: number; hasMore: boolean } {
    if (!scope.ids.length) return { messages: [], total: 0, hasMore: false };
    const column = scope.table === 'messages' ? 'channel_id' : 'thread_id';
    const where = [`m.${column} IN (${scope.ids.map(() => '?').join(',')})`];
    const args: (string | number)[] = [...scope.ids];
    const words = ftsQuery(opt.q);
    if (words) {
      where.push(`m.rowid IN (SELECT rowid FROM ${scope.table}_fts WHERE ${scope.table}_fts MATCH ?)`);
      args.push(words);
    }
    if (opt.from) {
      where.push('m.author_id = ?');
      args.push(opt.from);
    }
    if (opt.has === 'image') where.push(`EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.mime LIKE 'image/%')`);
    if (opt.has === 'voice') where.push(`EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.mime LIKE 'audio/%')`);
    if (opt.has === 'link') where.push(`(m.content LIKE '%http://%' OR m.content LIKE '%https://%')`);
    if (opt.has === 'gif') where.push(`json_extract(m.extra, '$.gif') IS NOT NULL`);
    // registro de ligação não é conversa
    where.push(`json_extract(m.extra, '$.call') IS NULL`);
    const sql = `FROM ${scope.table} m WHERE ${where.join(' AND ')}`;
    const total = Number(this.get(`SELECT COUNT(*) AS n ${sql}`, ...args)!.n);
    const rows = this.all(`SELECT m.* ${sql}${opt.before ? ' AND m.id < ?' : ''} ORDER BY m.id DESC LIMIT ?`, ...args, ...(opt.before ? [opt.before] : []), opt.limit + 1);
    const map = scope.table === 'messages' ? toMessage : toDmMessage;
    return { messages: this.dress(rows.slice(0, opt.limit).map(map), scope.table), total, hasMore: rows.length > opt.limit };
  }
  /**
   * Liga ou desliga a minha reação. Devolve false se o emoji seria novo e a
   * mensagem já tem o máximo de emojis diferentes.
   */
  react(messageId: string, userId: string, emoji: string, on: boolean): boolean {
    if (!on) {
      this.run('DELETE FROM reactions WHERE message_id = ? AND emoji = ? AND user_id = ?', messageId, emoji, userId);
      return true;
    }
    return this.tx(() => {
      const kinds = this.all<{ emoji: string }>('SELECT DISTINCT emoji FROM reactions WHERE message_id = ?', messageId).map((r) => r.emoji);
      if (!kinds.includes(emoji) && kinds.length >= LIMITS.reactionsPerMessage) return false;
      this.run('INSERT OR IGNORE INTO reactions (message_id, emoji, user_id, created_at) VALUES (?,?,?,?)', messageId, emoji, userId, Date.now());
      return true;
    });
  }
  /**
   * Um pedaço da conversa, do mais antigo para o mais novo: o fim dela, antes de
   * uma mensagem, depois de uma, ou em volta de uma (para pular até ela).
   */
  private page(table: 'messages' | 'dm_messages', column: 'channel_id' | 'thread_id', where: string, at: PageAt, limit: number) {
    const older = (edge: string, op: '<' | '<=', n: number) =>
      this.all(`SELECT * FROM ${table} WHERE ${column} = ? AND id ${op} ? ORDER BY id DESC LIMIT ?`, where, edge, n).reverse();
    const newer = (edge: string, n: number) => this.all(`SELECT * FROM ${table} WHERE ${column} = ? AND id > ? ORDER BY id LIMIT ?`, where, edge, n);
    if (at.after) {
      const rows = newer(at.after, limit + 1);
      return { rows: rows.slice(0, limit), hasMore: true, hasNewer: rows.length > limit };
    }
    if (at.around) {
      const half = Math.ceil(limit / 2);
      const up = older(at.around, '<=', half + 1);
      const down = newer(at.around, half + 1);
      return { rows: [...up.slice(-half), ...down.slice(0, half)], hasMore: up.length > half, hasNewer: down.length > half };
    }
    const rows = older(at.before ?? '\uffff', '<', limit + 1);
    return { rows: rows.slice(-limit), hasMore: rows.length > limit, hasNewer: Boolean(at.before) };
  }
  /** Põe em cada resposta o começo da mensagem original, como ela está agora. */
  private withReplies(messages: Message[], table: 'messages' | 'dm_messages'): Message[] {
    const ids = [...new Set(messages.flatMap((m) => (m.reply ? [m.reply.id] : [])))];
    if (!ids.length) return messages;
    const rows = this.all(
      `SELECT m.id, m.author_id, substr(m.content, 1, ${LIMITS.replySnippet}) AS content, m.extra,
              EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.mime LIKE 'image/%') AS image,
              EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.mime LIKE 'audio/%') AS voice
       FROM ${table} m WHERE m.id IN (${ids.map(() => '?').join(',')})`,
      ...ids,
    );
    const by = new Map(rows.map((r) => [r.id as string, r]));
    for (const m of messages) {
      const r = m.reply && by.get(m.reply.id);
      if (!r) continue;
      const extra = parseExtra(r.extra);
      const kind = extra.gif ? 'gif' : extra.call ? 'call' : r.content ? undefined : r.voice ? 'voice' : r.image ? 'image' : undefined;
      m.reply = { ...m.reply!, authorId: r.author_id, text: extra.gif ? '' : r.content, ...(kind ? { kind } : {}) };
    }
    return messages;
  }
  editMessage(id: string, content: string, mentions?: Mentions): Message {
    this.run(
      'UPDATE messages SET content = ?, edited_at = ?, mentions = ? WHERE id = ?',
      content,
      Date.now(),
      mentions ? JSON.stringify(mentions) : null,
      id,
    );
    return this.message(id)!;
  }
  deleteMessage(id: string) {
    this.run('DELETE FROM messages WHERE id = ?', id);
  }
  /** As últimas mensagens do canal (de todo mundo ou de uma pessoa), da mais nova para a mais antiga. */
  lastMessages(channelId: string, count: number, authorId: string | null): Message[] {
    const rows = authorId
      ? this.all('SELECT * FROM messages WHERE channel_id = ? AND author_id = ? ORDER BY id DESC LIMIT ?', channelId, authorId, count)
      : this.all('SELECT * FROM messages WHERE channel_id = ? ORDER BY id DESC LIMIT ?', channelId, count);
    return rows.map(toMessage);
  }

  // ---------------------------------------------------------- invites ----
  createInvite(serverId: string, creatorId: string, maxUses: number | null, expiresAt: number | null): Invite {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newInviteCode();
      try {
        this.run(
          'INSERT INTO invites (code, server_id, creator_id, max_uses, expires_at, created_at) VALUES (?,?,?,?,?,?)',
          code,
          serverId,
          creatorId,
          maxUses,
          expiresAt,
          Date.now(),
        );
        return this.invite(code)!;
      } catch (err: any) {
        if (!String(err?.message).includes('UNIQUE')) throw err;
      }
    }
    throw new Error('Não consegui gerar um código de convite livre.');
  }
  invite(code: string): Invite | null {
    const r = this.get('SELECT * FROM invites WHERE code = ?', code.toUpperCase());
    return r ? toInvite(r) : null;
  }
  useInvite(code: string) {
    this.run('UPDATE invites SET uses = uses + 1 WHERE code = ?', code.toUpperCase());
  }
  memberCount(serverId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM members WHERE server_id = ?', serverId)!.n);
  }

  // ------------------------------------------------------ conversas (DM) --
  private dmPartnerIds(userId: string): string[] {
    return this.all<{ id: string }>(
      'SELECT user_b AS id FROM dm_threads WHERE user_a = ? UNION SELECT user_a AS id FROM dm_threads WHERE user_b = ?',
      userId,
      userId,
    ).map((r) => r.id);
  }

  private toThread(r: Row, me: string): DmThread {
    return {
      id: r.id,
      userId: r.user_a === me ? r.user_b : r.user_a,
      createdAt: r.created_at,
      lastMessageId: r.last_message_id ?? null,
    };
  }

  dmThreadRow(id: string): { id: string; user_a: string; user_b: string; created_at: number } | undefined {
    return this.get('SELECT * FROM dm_threads WHERE id = ?', id) as any;
  }

  dmThreadFor(id: string, me: string): DmThread | null {
    const r = this.get(
      `SELECT t.*, (SELECT MAX(id) FROM dm_messages WHERE thread_id = t.id) AS last_message_id
       FROM dm_threads t WHERE t.id = ? AND (t.user_a = ? OR t.user_b = ?)`,
      id,
      me,
      me,
    );
    return r ? this.toThread(r, me) : null;
  }

  dmThreadsOf(me: string): DmThread[] {
    return this.all(
      `SELECT t.*, (SELECT MAX(id) FROM dm_messages WHERE thread_id = t.id) AS last_message_id
       FROM dm_threads t WHERE t.user_a = ? OR t.user_b = ?`,
      me,
      me,
    ).map((r) => this.toThread(r, me));
  }

  findDm(me: string, other: string): DmThread | null {
    const [a, b] = me < other ? [me, other] : [other, me];
    const found = this.get('SELECT id FROM dm_threads WHERE user_a = ? AND user_b = ?', a, b);
    return found ? this.dmThreadFor(found.id, me) : null;
  }

  /** A conversa entre as duas pessoas (cria se não existir). `created` diz se é nova. */
  openDm(me: string, other: string): { thread: DmThread; created: boolean } {
    const [a, b] = me < other ? [me, other] : [other, me];
    const found = this.get('SELECT id FROM dm_threads WHERE user_a = ? AND user_b = ?', a, b);
    if (found) return { thread: this.dmThreadFor(found.id, me)!, created: false };
    const id = newId();
    this.run('INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (?,?,?,?)', id, a, b, Date.now());
    return { thread: this.dmThreadFor(id, me)!, created: true };
  }

  dmMessages(threadId: string, at: PageAt, limit: number): MessagePage {
    const page = this.page('dm_messages', 'thread_id', threadId, at, limit);
    return { ...page, messages: this.dress(page.rows.map(toDmMessage), 'dm_messages') };
  }

  createDmMessage(threadId: string, authorId: string, content: string, extra?: MessageExtra): Message {
    const id = newId();
    this.run(
      'INSERT INTO dm_messages (id, thread_id, author_id, content, created_at, extra) VALUES (?,?,?,?,?,?)',
      id,
      threadId,
      authorId,
      content,
      Date.now(),
      extra ? JSON.stringify(extra) : null,
    );
    return this.dmMessage(id)!;
  }

  dmMessage(id: string): Message | null {
    const r = this.get('SELECT * FROM dm_messages WHERE id = ?', id);
    return r ? this.dress([toDmMessage(r)], 'dm_messages')[0] : null;
  }

  editDmMessage(id: string, content: string): Message {
    this.run('UPDATE dm_messages SET content = ?, edited_at = ? WHERE id = ?', content, Date.now(), id);
    return this.dmMessage(id)!;
  }

  deleteDmMessage(id: string) {
    this.run('DELETE FROM dm_messages WHERE id = ?', id);
  }

  // ------------------------------------------------------------ imagens ---
  createAttachment(row: Omit<AttachmentRow, 'message_id' | 'created_at'>): Attachment {
    this.run(
      'INSERT INTO attachments (id, uploader_id, file, mime, size, width, height, name, created_at, seconds, peaks) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      row.id,
      row.uploader_id,
      row.file,
      row.mime,
      row.size,
      row.width,
      row.height,
      row.name,
      Date.now(),
      row.seconds ?? null,
      row.peaks ?? null,
    );
    return toAttachment(this.get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', row.id)!);
  }

  /** Quantas destas imagens são da pessoa e ainda não estão em mensagem nenhuma. */
  unclaimedOwned(ids: string[], uploaderId: string): number {
    if (!ids.length) return 0;
    const marks = ids.map(() => '?').join(',');
    return Number(
      this.get(`SELECT COUNT(*) AS n FROM attachments WHERE id IN (${marks}) AND uploader_id = ? AND message_id IS NULL`, ...ids, uploaderId)!
        .n,
    );
  }

  /** Prende imagens soltas da pessoa a uma mensagem. */
  claimAttachments(ids: string[], uploaderId: string, messageId: string) {
    for (const id of ids) {
      this.run('UPDATE attachments SET message_id = ? WHERE id = ? AND uploader_id = ? AND message_id IS NULL', messageId, id, uploaderId);
    }
  }

  withAttachments(messages: Message[]): Message[] {
    if (!messages.length) return messages;
    const marks = messages.map(() => '?').join(',');
    const rows = this.all<AttachmentRow>(`SELECT * FROM attachments WHERE message_id IN (${marks}) ORDER BY id`, ...messages.map((m) => m.id));
    const by = new Map<string, Attachment[]>();
    for (const r of rows) {
      const list = by.get(r.message_id!) ?? [];
      list.push(toAttachment(r));
      by.set(r.message_id!, list);
    }
    for (const m of messages) m.attachments = by.get(m.id) ?? [];
    return messages;
  }

  /** Imagens que não servem mais: soltas há mais de `olderThanMs`, ou de mensagem apagada. */
  garbageAttachments(olderThanMs: number): AttachmentRow[] {
    return this.all<AttachmentRow>(
      `SELECT * FROM attachments
       WHERE (message_id IS NULL AND created_at < ?)
          OR (message_id IS NOT NULL
              -- foto/banner em uso no perfil
              AND message_id NOT LIKE 'profile:%'
              -- música e imagem do edit do xeque-mate de um servidor que existe
              AND NOT (message_id LIKE 'mate:%' AND substr(message_id, 6) IN (SELECT id FROM servers))
              -- sons e efeitos sonoros de um servidor que existe
              AND NOT (message_id LIKE 'sound:%' AND substr(message_id, 7) IN (SELECT id FROM servers))
              -- foto de ficha e mapa da mesa de RPG de um servidor que existe
              AND NOT (message_id LIKE 'rpg:%' AND substr(message_id, 5) IN (SELECT id FROM servers))
              -- foto/banner antigo de perfil denunciado: fica até a denúncia ser avaliada
              AND NOT (message_id LIKE 'old-profile:%'
                       AND uploader_id IN (SELECT object_id FROM reports WHERE status = 'open' AND kind = 'user'))
              AND message_id NOT IN (SELECT id FROM messages)
              AND message_id NOT IN (SELECT id FROM dm_messages)
              -- denunciada e ainda sem resposta: fica para quem for avaliar
              AND message_id NOT IN (SELECT object_id FROM reports WHERE status = 'open' AND kind = 'message'))`,
      Date.now() - olderThanMs,
    );
  }

  deleteAttachment(id: string) {
    this.run('DELETE FROM attachments WHERE id = ?', id);
  }

  attachmentBytes(): number {
    return Number(this.get('SELECT COALESCE(SUM(size), 0) AS n FROM attachments')!.n);
  }

  attachmentBytesOf(userId: string): number {
    return Number(this.get('SELECT COALESCE(SUM(size), 0) AS n FROM attachments WHERE uploader_id = ?', userId)!.n);
  }

  attachmentsOf(userId: string): AttachmentRow[] {
    return this.all<AttachmentRow>('SELECT * FROM attachments WHERE uploader_id = ?', userId);
  }

  // ------------------------------------------------------------ fixados ---
  pinsOf(userId: string): string[] {
    return this.all<{ channel_id: string }>('SELECT channel_id FROM channel_pins WHERE user_id = ? ORDER BY pinned_at', userId).map(
      (r) => r.channel_id,
    );
  }

  pinCount(userId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM channel_pins WHERE user_id = ?', userId)!.n);
  }

  pin(userId: string, channelId: string) {
    this.run('INSERT OR IGNORE INTO channel_pins (user_id, channel_id, pinned_at) VALUES (?,?,?)', userId, channelId, Date.now());
  }

  unpin(userId: string, channelId: string) {
    this.run('DELETE FROM channel_pins WHERE user_id = ? AND channel_id = ?', userId, channelId);
  }

  /**
   * Nova ordem dos fixados. Reaproveita os mesmos horários, só trocando quem
   * fica com qual: fixar um canal depois continua pondo ele no fim. O que não
   * veio na lista (ou não é fixado) fica como estava, depois dos que vieram.
   */
  reorderPins(userId: string, ids: string[]) {
    const rows = this.all<{ channel_id: string; pinned_at: number }>(
      'SELECT channel_id, pinned_at FROM channel_pins WHERE user_id = ? ORDER BY pinned_at',
      userId,
    );
    const have = new Set(rows.map((r) => r.channel_id));
    const order = [...new Set(ids)].filter((id) => have.has(id));
    for (const r of rows) if (!order.includes(r.channel_id)) order.push(r.channel_id);
    const times = rows.map((r) => Number(r.pinned_at));
    for (let i = 1; i < times.length; i++) if (times[i] <= times[i - 1]) times[i] = times[i - 1] + 1;
    this.tx(() =>
      order.forEach((id, i) => this.run('UPDATE channel_pins SET pinned_at = ? WHERE user_id = ? AND channel_id = ?', times[i], userId, id)),
    );
  }

  // ---------------------------------------------------------- bloqueios ---
  blockedBy(userId: string): string[] {
    return this.all<{ id: string }>('SELECT blocked_id AS id FROM user_blocks WHERE user_id = ? ORDER BY created_at', userId).map((r) => r.id);
  }

  block(userId: string, otherId: string) {
    this.run('INSERT OR IGNORE INTO user_blocks (user_id, blocked_id, created_at) VALUES (?,?,?)', userId, otherId, Date.now());
  }

  unblock(userId: string, otherId: string) {
    this.run('DELETE FROM user_blocks WHERE user_id = ? AND blocked_id = ?', userId, otherId);
  }

  // -------------------------------------------- quem me vê e me chama -----
  privacyOf(userId: string): Privacy {
    const r = this.get('SELECT seen_by, call_by, dm_by, paused_until FROM users WHERE id = ?', userId);
    if (!r) return OPEN_PRIVACY;
    const until = Number(r.paused_until ?? 0);
    return { seen: r.seen_by, call: r.call_by, dm: r.dm_by, pausedUntil: until > Date.now() ? until : null };
  }

  setPrivacy(userId: string, patch: Partial<Privacy>) {
    const next = { ...this.privacyOf(userId), ...patch };
    this.run('UPDATE users SET seen_by = ?, call_by = ?, dm_by = ?, paused_until = ? WHERE id = ?', next.seen, next.call, next.dm, next.pausedUntil, userId);
  }

  pausedUsers(): { id: string; until: number }[] {
    return this.all<{ id: string; until: number }>('SELECT id, paused_until AS until FROM users WHERE paused_until IS NOT NULL');
  }

  /** `userId` já escreveu para `otherId` no privado? (receber mensagem não conta) */
  knows(userId: string, otherId: string): boolean {
    return Boolean(
      this.get(
        `SELECT 1 FROM dm_threads t WHERE ((t.user_a = ? AND t.user_b = ?) OR (t.user_a = ? AND t.user_b = ?))
         AND EXISTS (SELECT 1 FROM dm_messages m WHERE m.thread_id = t.id AND m.author_id = ?)`,
        userId,
        otherId,
        otherId,
        userId,
        userId,
      ),
    );
  }

  /** Todo mundo para quem `userId` já escreveu no privado. */
  knownBy(userId: string): string[] {
    return this.dmPartnerIds(userId).filter((id) => this.knows(userId, id));
  }

  /** `from` está dentro do alcance que `userId` escolheu? */
  reaches(reach: Reach, userId: string, from: string): boolean {
    return reach === 'all' || (reach === 'known' && this.knows(userId, from));
  }

  isBlocking(userId: string, otherId: string): boolean {
    return Boolean(this.get('SELECT 1 FROM user_blocks WHERE user_id = ? AND blocked_id = ?', userId, otherId));
  }

  // -------------------------------------------------------- banimentos ---
  ban(serverId: string, userId: string, byId: string, reason: string) {
    this.run(
      'INSERT OR REPLACE INTO server_bans (server_id, user_id, by_id, reason, created_at) VALUES (?,?,?,?,?)',
      serverId,
      userId,
      byId,
      reason,
      Date.now(),
    );
  }

  unban(serverId: string, userId: string) {
    this.run('DELETE FROM server_bans WHERE server_id = ? AND user_id = ?', serverId, userId);
  }

  isBanned(serverId: string, userId: string): boolean {
    return Boolean(this.get('SELECT 1 FROM server_bans WHERE server_id = ? AND user_id = ?', serverId, userId));
  }

  bansOf(serverId: string): ServerBan[] {
    return this.all(
      `SELECT u.*, b.reason AS ban_reason, b.created_at AS banned_at
       FROM server_bans b JOIN users u ON u.id = b.user_id WHERE b.server_id = ? ORDER BY b.created_at DESC`,
      serverId,
    ).map((r) => ({ user: toPublicUser(r), reason: r.ban_reason, createdAt: r.banned_at }));
  }

  // ---------------------------------------------------------- denúncias ---
  createReport(input: {
    kind: ReportKind;
    objectId: string;
    reporterId: string;
    targetId: string | null;
    category: ReportCategory;
    details: string;
    snapshot: Report['snapshot'];
  }): string {
    const id = newId();
    this.run(
      'INSERT INTO reports (id, kind, object_id, reporter_id, target_id, category, details, snapshot, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id,
      input.kind,
      input.objectId,
      input.reporterId,
      input.targetId,
      input.category,
      input.details,
      JSON.stringify(input.snapshot),
      Date.now(),
    );
    return id;
  }

  /** A pessoa já denunciou isto e ninguém respondeu ainda? */
  hasOpenReport(kind: ReportKind, objectId: string, reporterId: string): boolean {
    return Boolean(
      this.get("SELECT 1 FROM reports WHERE kind = ? AND object_id = ? AND reporter_id = ? AND status = 'open'", kind, objectId, reporterId),
    );
  }

  openReports(): number {
    return Number(this.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'")!.n);
  }

  reportRow(id: string): { id: string; kind: ReportKind; object_id: string; target_id: string | null; status: string } | undefined {
    return this.get('SELECT * FROM reports WHERE id = ?', id) as any;
  }

  reports(open: boolean, limit = 100): Report[] {
    const rows = open
      ? this.all("SELECT * FROM reports WHERE status = 'open' ORDER BY id LIMIT ?", limit)
      : this.all("SELECT * FROM reports WHERE status <> 'open' ORDER BY resolved_at DESC LIMIT ?", limit);
    const person = (id: string | null) => {
      const u = id ? this.userById(id) : undefined;
      return u ? { id: u.id, username: u.username, displayName: u.display_name, suspended: Boolean(u.suspended_at), isAdmin: isAdmin(u) } : null;
    };
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      category: r.category,
      details: r.details,
      createdAt: r.created_at,
      status: r.status,
      resolvedAt: r.resolved_at ?? null,
      reporter: person(r.reporter_id),
      target: person(r.target_id),
      count: Number(this.get("SELECT COUNT(*) AS n FROM reports WHERE kind = ? AND object_id = ? AND status = 'open'", r.kind, r.object_id)!.n),
      snapshot: JSON.parse(r.snapshot),
      live:
        r.kind === 'message'
          ? Boolean(this.message(r.object_id) ?? this.dmMessage(r.object_id))
          : r.kind === 'user'
            ? Boolean(this.userById(r.object_id))
            : Boolean(this.serverRow(r.object_id)),
    }));
  }

  /** Responde esta denúncia e as outras abertas sobre a mesma coisa. */
  resolveReports(kind: ReportKind, objectId: string, status: Report['status'], byId: string) {
    this.run(
      "UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE kind = ? AND object_id = ? AND status = 'open'",
      status,
      Date.now(),
      byId,
      kind,
      objectId,
    );
  }

  /** Denúncia respondida não fica guardada para sempre. */
  pruneReports(olderThanMs: number) {
    this.run("DELETE FROM reports WHERE status <> 'open' AND resolved_at < ?", Date.now() - olderThanMs);
  }

  // ---------------------------------------------------------- suspensão ---
  suspend(userId: string, reason: string) {
    this.run('UPDATE users SET suspended_at = ?, suspended_reason = ? WHERE id = ?', Date.now(), reason, userId);
    this.deleteAllSessions(userId);
  }

  unsuspend(userId: string) {
    this.run("UPDATE users SET suspended_at = NULL, suspended_reason = '' WHERE id = ?", userId);
  }

  suspendedUsers(): SuspendedUser[] {
    return this.all('SELECT * FROM users WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC').map((r) => ({
      user: toPublicUser(r),
      reason: r.suspended_reason,
      suspendedAt: r.suspended_at,
    }));
  }

  /** Perfil ofensivo: volta ao básico (o nome de usuário continua). */
  /** Tira (ou devolve) o selo "Primeira turma". */
  setFirstWaveOff(userId: string, off: boolean) {
    this.run('UPDATE users SET first_wave_off = ? WHERE id = ?', off ? 1 : 0, userId);
  }

  resetProfile(userId: string) {
    this.run('UPDATE attachments SET message_id = ? WHERE uploader_id = ? AND message_id = ?', oldProfileClaim(userId), userId, profileClaim(userId));
    this.run(
      "UPDATE users SET display_name = username, avatar = NULL, avatar_anim = NULL, banner = NULL, bio = '', status_text = '' WHERE id = ?",
      userId,
    );
  }

  // ------------------------------------------------------- apagar conta ---
  /** Quem herda um servidor: o admin mais antigo; sem admin, o membro mais antigo. */
  heirOf(serverId: string, ownerId: string): string | null {
    const r = this.get<{ user_id: string }>(
      `SELECT m.user_id FROM members m JOIN users u ON u.id = m.user_id
       WHERE m.server_id = ? AND m.user_id <> ? AND u.suspended_at IS NULL
       ORDER BY COALESCE((SELECT MAX(r.position) FROM member_roles mr JOIN roles r ON r.id = mr.role_id
                          WHERE mr.server_id = m.server_id AND mr.user_id = m.user_id), 0) DESC,
                m.joined_at, m.rowid LIMIT 1`,
      serverId,
      ownerId,
    );
    return r?.user_id ?? null;
  }

  ownedServers(userId: string): { id: string; name: string }[] {
    return this.all<{ id: string; name: string }>('SELECT id, name FROM servers WHERE owner_id = ? ORDER BY created_at', userId);
  }

  deletionPlan(userId: string): DeletionPlan {
    const n = (sql: string, ...p: any[]) => Number(this.get(sql, ...p)!.n);
    return {
      servers: this.ownedServers(userId).map((s) => {
        const heir = this.heirOf(s.id, userId);
        return { id: s.id, name: s.name, heir: heir ? this.userById(heir)!.display_name : null };
      }),
      messages: n('SELECT COUNT(*) AS n FROM messages WHERE author_id = ?', userId),
      conversations: n('SELECT COUNT(*) AS n FROM dm_threads WHERE user_a = ? OR user_b = ?', userId, userId),
    };
  }

  transferServer(serverId: string, toId: string) {
    this.tx(() => {
      const from = this.serverRow(serverId)!.owner_id;
      this.run("UPDATE members SET role = 'member' WHERE server_id = ? AND user_id = ?", serverId, from);
      this.run("UPDATE members SET role = 'owner' WHERE server_id = ? AND user_id = ?", serverId, toId);
      this.run('UPDATE servers SET owner_id = ? WHERE id = ?', toId, serverId);
    });
  }

  /** As mensagens, conversas e sessões vão junto (ON DELETE CASCADE). */
  deleteUser(userId: string) {
    this.tx(() => {
      // partida contra o robô, ou com quem já tinha apagado a conta: não sobra ninguém para rever
      this.run('DELETE FROM chess_games WHERE (white_id = ? OR black_id = ?) AND (white_id IS NULL OR black_id IS NULL)', userId, userId);
      this.run('DELETE FROM users WHERE id = ?', userId);
    });
  }

  // ------------------------------------------------- quadro de ideias ---
  boardStrokes(channelId: string): Stroke[] {
    return this.all('SELECT id, author_id, data FROM board_strokes WHERE channel_id = ? ORDER BY created_at, rowid', channelId).map((r) => ({
      ...JSON.parse(r.data),
      id: r.id,
      by: r.author_id ?? null,
    }));
  }
  hasStroke(id: string) {
    return this.all('SELECT 1 FROM board_strokes WHERE id = ?', id).length > 0;
  }
  addStroke(channelId: string, { id, by, ...data }: Stroke) {
    this.run('INSERT INTO board_strokes (id, channel_id, author_id, data, created_at) VALUES (?,?,?,?,?)', id, channelId, by, JSON.stringify(data), Date.now());
  }
  removeStrokes(ids: string[]) {
    this.tx(() => {
      for (const id of ids) this.run('DELETE FROM board_strokes WHERE id = ?', id);
    });
  }
  clearBoard(channelId: string) {
    this.run('DELETE FROM board_strokes WHERE channel_id = ?', channelId);
  }

  // ---------------------------------------------- partidas de xadrez ---
  /** Guarda a partida. Contra o robô ficam só as últimas `LIMITS.botGames`. */
  addChessGame(g: ChessRecord) {
    // a conta pode ter sido apagada no meio da partida
    const white = g.white && this.userById(g.white) ? g.white : null;
    const black = g.black && this.userById(g.black) ? g.black : null;
    if (!white && !black) return;
    this.run(
      'INSERT INTO chess_games (id, white_id, black_id, level, minutes, moves, winner, reason, ended_at) VALUES (?,?,?,?,?,?,?,?,?)',
      g.id, white, black, g.level, g.minutes, g.moves.join(' '), g.winner, g.reason, g.endedAt,
    );
    if (g.level) {
      const me = white ?? black;
      this.run(
        `DELETE FROM chess_games WHERE level IS NOT NULL AND (white_id = ? OR black_id = ?) AND id NOT IN
         (SELECT id FROM chess_games WHERE level IS NOT NULL AND (white_id = ? OR black_id = ?) ORDER BY id DESC LIMIT ?)`,
        me, me, me, me, LIMITS.botGames,
      );
    }
  }

  /** Elo do xadrez e quantas partidas já valeram. */
  chessRating(userId: string): { elo: number; games: number } {
    const r = this.get('SELECT chess_elo, chess_rated FROM users WHERE id = ?', userId);
    return r ? { elo: r.chess_elo, games: r.chess_rated } : { elo: ELO_START, games: 0 };
  }

  setChessRating(userId: string, elo: number) {
    this.run('UPDATE users SET chess_elo = ?, chess_rated = chess_rated + 1 WHERE id = ?', elo, userId);
  }

  chessGamesOf(userId: string, limit = 100): ChessRecord[] {
    return this.all('SELECT * FROM chess_games WHERE white_id = ? OR black_id = ? ORDER BY id DESC LIMIT ?', userId, userId, limit).map((r) => ({
      id: r.id,
      endedAt: r.ended_at,
      minutes: r.minutes,
      white: r.white_id ?? null,
      black: r.black_id ?? null,
      level: r.level ?? null,
      winner: r.winner ?? null,
      reason: r.reason,
      moves: r.moves.split(' '),
    }));
  }

  /** Tudo que o servidor guarda sobre a pessoa, para ela baixar. */
  exportUser(userId: string) {
    const u = this.userById(userId)!;
    return {
      perfil: { ...toPublicUser(u), regrasAceitas: u.terms_version, regrasAceitasEm: u.terms_at },
      sessoes: this.all('SELECT created_at AS criadaEm, last_seen_at AS vistaEm, user_agent AS aparelho FROM sessions WHERE user_id = ?', userId),
      servidores: this.all(
        'SELECT s.id, s.name AS nome, m.role AS papel, m.joined_at AS entrouEm FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = ?',
        userId,
      ),
      mensagens: this.all(
        `SELECT m.id, c.name AS canal, s.name AS servidor, m.content AS texto, m.created_at AS em, m.edited_at AS editadaEm
         FROM messages m JOIN channels c ON c.id = m.channel_id JOIN servers s ON s.id = c.server_id WHERE m.author_id = ? ORDER BY m.id`,
        userId,
      ),
      mensagensPrivadas: this.all(
        `SELECT m.id, o.username AS com, m.content AS texto, m.created_at AS em, m.edited_at AS editadaEm
         FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id
         JOIN users o ON o.id = CASE WHEN t.user_a = m.author_id THEN t.user_b ELSE t.user_a END
         WHERE m.author_id = ? ORDER BY m.id`,
        userId,
      ),
      imagens: this.attachmentsOf(userId).map((a) => ({ ...toAttachment(a), enviadaEm: a.created_at })),
      bloqueados: this.blockedBy(userId).map((id) => this.userById(id)?.username).filter(Boolean),
      privacidade: this.privacyOf(userId),
      textosNosQuadros: this.all(
        `SELECT b.data, c.name AS canal, s.name AS servidor, b.created_at AS em FROM board_strokes b
         JOIN channels c ON c.id = b.channel_id JOIN servers s ON s.id = c.server_id WHERE b.author_id = ? ORDER BY b.created_at`,
        userId,
      )
        .map((r) => ({ texto: JSON.parse(r.data).text as string | undefined, canal: r.canal, servidor: r.servidor, em: r.em }))
        .filter((r) => r.texto),
      partidasDeXadrez: this.chessGamesOf(userId, 10_000).map((g) => ({
        em: g.endedAt,
        cor: g.white === userId ? 'brancas' : 'pretas',
        contra: g.level ? `robô (${g.level})` : (this.userById((g.white === userId ? g.black : g.white) ?? '')?.username ?? 'conta apagada'),
        ganhou: g.winner === null ? null : g.winner === (g.white === userId ? 'w' : 'b'),
        motivo: g.reason,
        lances: g.moves,
      })),
      avisosComAppFechado: this.all<{ endpoint: string; em: number }>('SELECT endpoint, created_at AS em FROM push_subs WHERE user_id = ?', userId).map((p) => ({ servico: new URL(p.endpoint).hostname, desde: p.em })),
      denunciasFeitas: this.all('SELECT kind AS tipo, category AS motivo, details AS detalhes, created_at AS em, status AS situacao FROM reports WHERE reporter_id = ?', userId),
    };
  }
}

// ============================================================================
// Persistência — SQLite embutido no Node (node:sqlite), sem dependência nativa.
// Um arquivo só (server/data/elo.db), WAL ligado, chaves estrangeiras ligadas.
// ============================================================================

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Channel,
  ChannelType,
  Invite,
  Me,
  Member,
  Message,
  PublicUser,
  Role,
  Server,
} from '../../shared/protocol.ts';
import { DEFAULT_PORTAL_COLOR } from '../../shared/protocol.ts';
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
];

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  accent: string;
  avatar: string | null;
  bio: string;
  status_text: string;
  portal_color: string;
  created_at: number;
}

const toPublicUser = (r: Row): PublicUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  accent: r.accent,
  avatar: r.avatar ?? null,
  bio: r.bio ?? '',
  statusText: r.status_text ?? '',
  portalColor: r.portal_color ?? DEFAULT_PORTAL_COLOR,
  createdAt: r.created_at,
});

export const toMe = (r: UserRow): Me => toPublicUser(r);

const toChannel = (r: Row): Channel => ({
  id: r.id,
  serverId: r.server_id,
  name: r.name,
  type: r.type,
  topic: r.topic,
  position: r.position,
  lastMessageId: r.last_message_id ?? null,
});

const toMessage = (r: Row): Message => ({
  id: r.id,
  channelId: r.channel_id,
  authorId: r.author_id,
  content: r.content,
  createdAt: r.created_at,
  editedAt: r.edited_at ?? null,
});

const toMember = (r: Row): Member => ({
  serverId: r.server_id,
  userId: r.user_id,
  role: r.role,
  joinedAt: r.joined_at,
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

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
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
  createUser(input: { username: string; displayName: string; passwordHash: string; accent: string }): UserRow {
    const id = newId();
    this.run(
      'INSERT INTO users (id, username, display_name, password_hash, accent, created_at) VALUES (?,?,?,?,?,?)',
      id,
      input.username,
      input.displayName,
      input.passwordHash,
      input.accent,
      Date.now(),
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
    patch: { displayName?: string; accent?: string; avatar?: string | null; bio?: string; statusText?: string; portalColor?: string },
  ) {
    const sets: string[] = [];
    const vals: any[] = [];
    if (patch.displayName !== undefined) (sets.push('display_name = ?'), vals.push(patch.displayName));
    if (patch.accent !== undefined) (sets.push('accent = ?'), vals.push(patch.accent));
    if (patch.avatar !== undefined) (sets.push('avatar = ?'), vals.push(patch.avatar));
    if (patch.bio !== undefined) (sets.push('bio = ?'), vals.push(patch.bio));
    if (patch.statusText !== undefined) (sets.push('status_text = ?'), vals.push(patch.statusText));
    if (patch.portalColor !== undefined) (sets.push('portal_color = ?'), vals.push(patch.portalColor));
    if (sets.length) this.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return this.userById(id)!;
  }

  setPassword(id: string, passwordHash: string) {
    this.run('UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, id);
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
      .concat(userId)
      .filter((v, i, a) => a.indexOf(v) === i);
  }

  usersSharingServersWith(userId: string): PublicUser[] {
    return this.all(
      `SELECT DISTINCT u.* FROM users u
       JOIN members m2 ON m2.user_id = u.id
       JOIN members m1 ON m1.server_id = m2.server_id
       WHERE m1.user_id = ?`,
      userId,
    ).map(toPublicUser);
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
    return this.userById(s.user_id);
  }

  deleteSession(tokenHash: string) {
    this.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
  }
  deleteOtherSessions(userId: string, keepTokenHash: string) {
    this.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, keepTokenHash);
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
      `SELECT s.*, m.role FROM servers s JOIN members m ON m.server_id = s.id AND m.user_id = ?
       WHERE s.id = ?`,
      userId,
      serverId,
    );
    if (!s) return null;
    return {
      id: s.id,
      name: s.name,
      ownerId: s.owner_id,
      accent: s.accent,
      icon: s.icon ?? null,
      createdAt: s.created_at,
      role: s.role as Role,
      channels: this.channelsOf(serverId),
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
    return { id: s.id, name: s.name, ownerId: s.owner_id, accent: s.accent, icon: s.icon ?? null, createdAt: s.created_at };
  }

  deleteServer(id: string) {
    this.run('DELETE FROM servers WHERE id = ?', id);
  }

  // ---------------------------------------------------------- members ----
  member(serverId: string, userId: string): Member | null {
    const r = this.get('SELECT * FROM members WHERE server_id = ? AND user_id = ?', serverId, userId);
    return r ? toMember(r) : null;
  }
  membersOf(serverId: string): Member[] {
    return this.all('SELECT * FROM members WHERE server_id = ? ORDER BY joined_at', serverId).map(toMember);
  }
  memberIds(serverId: string): string[] {
    return this.all<{ user_id: string }>('SELECT user_id FROM members WHERE server_id = ?', serverId).map(
      (r) => r.user_id,
    );
  }
  membersForUser(userId: string): Member[] {
    return this.all(
      `SELECT m2.* FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id WHERE m1.user_id = ?`,
      userId,
    ).map(toMember);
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
  setRole(serverId: string, userId: string, role: Role) {
    this.run('UPDATE members SET role = ? WHERE server_id = ? AND user_id = ?', role, serverId, userId);
    return this.member(serverId, userId)!;
  }
  removeMember(serverId: string, userId: string) {
    this.run('DELETE FROM members WHERE server_id = ? AND user_id = ?', serverId, userId);
  }

  // --------------------------------------------------------- channels ----
  channelsOf(serverId: string): Channel[] {
    return this.all(
      `SELECT c.*, (SELECT MAX(id) FROM messages WHERE channel_id = c.id) AS last_message_id
       FROM channels c WHERE c.server_id = ? ORDER BY (c.type = 'voice'), c.position, c.created_at`,
      serverId,
    ).map(toChannel);
  }
  channel(id: string): Channel | null {
    const r = this.get(
      `SELECT c.*, (SELECT MAX(id) FROM messages WHERE channel_id = c.id) AS last_message_id
       FROM channels c WHERE c.id = ?`,
      id,
    );
    return r ? toChannel(r) : null;
  }
  channelCount(serverId: string): number {
    return Number(this.get('SELECT COUNT(*) AS n FROM channels WHERE server_id = ?', serverId)!.n);
  }
  createChannel(serverId: string, name: string, type: ChannelType, topic: string): Channel {
    const id = newId();
    const pos = Number(
      this.get('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM channels WHERE server_id = ? AND type = ?', serverId, type)!.p,
    );
    this.run(
      'INSERT INTO channels (id, server_id, name, type, topic, position, created_at) VALUES (?,?,?,?,?,?,?)',
      id,
      serverId,
      name,
      type,
      topic,
      pos,
      Date.now(),
    );
    return this.channel(id)!;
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

  // --------------------------------------------------------- messages ----
  createMessage(channelId: string, authorId: string, content: string): Message {
    const id = newId();
    this.run(
      'INSERT INTO messages (id, channel_id, author_id, content, created_at) VALUES (?,?,?,?,?)',
      id,
      channelId,
      authorId,
      content,
      Date.now(),
    );
    return this.message(id)!;
  }
  message(id: string): Message | null {
    const r = this.get('SELECT * FROM messages WHERE id = ?', id);
    return r ? toMessage(r) : null;
  }
  messages(channelId: string, before: string | null, limit: number): Message[] {
    const rows = before
      ? this.all('SELECT * FROM messages WHERE channel_id = ? AND id < ? ORDER BY id DESC LIMIT ?', channelId, before, limit)
      : this.all('SELECT * FROM messages WHERE channel_id = ? ORDER BY id DESC LIMIT ?', channelId, limit);
    return rows.map(toMessage).reverse();
  }
  editMessage(id: string, content: string): Message {
    this.run('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?', content, Date.now(), id);
    return this.message(id)!;
  }
  deleteMessage(id: string) {
    this.run('DELETE FROM messages WHERE id = ?', id);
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
}

// ============================================================================
// Notificação com a Sintonia fechada (Web Push).
//
//   mensagem ──▶ Push ──cifrado──▶ serviço do navegador ──▶ celular ──▶ sw.js
//                (Google, Mozilla, Apple ou Microsoft)
//
// Só sai daqui quando ninguém está com a Sintonia aberta na frente: mensagem no
// privado, alguém me chamando num canal, e ligação. O conteúdo vai cifrado com
// uma chave que só o aparelho tem (RFC 8291): o serviço entrega sem conseguir
// ler. A assinatura de cada envio (VAPID, RFC 8292) usa um par de chaves que
// este servidor cria sozinho na primeira vez e guarda no banco.
// ============================================================================

import { createECDH, createPrivateKey, createCipheriv, ECDH, generateKeyPairSync, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { ID, Message, PresenceStatus, PublicUser } from '../../shared/protocol.ts';
import { mentionsUser } from '../../shared/perms.ts';
import { notePreview } from '../../shared/preview.ts';
import { config } from './config.ts';
import type { PushSub, Store } from './db.ts';

/** O que chega no sw.js. */
export interface PushNote {
  title: string;
  body: string;
  /** notificações com a mesma etiqueta se substituem (uma por conversa) */
  tag: string;
  /** para onde ir ao tocar: canal ou conversa, e a mensagem */
  go: string;
  /** toca de novo mesmo substituindo a anterior */
  again?: boolean;
  /** ligação: até quando está chamando */
  until?: number;
}

/**
 * Os serviços de entrega que existem. O endereço vem do navegador da pessoa, e
 * o servidor vai fazer um POST nele: sem esta lista, daria para mandar o
 * servidor bater em qualquer endereço (inclusive dentro da rede dele).
 */
const HOSTS = [/^fcm\.googleapis\.com$/, /^jmt17\.google\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

const b64 = (b: Buffer | ArrayBuffer) => Buffer.from(b as Buffer).toString('base64url');
const fromB64 = (s: string) => Buffer.from(s, 'base64url');
const hkdf = (secret: Buffer, salt: Buffer, info: Buffer | string, len: number) => Buffer.from(hkdfSync('sha256', secret, salt, info, len));

/** Cifra para um aparelho (aes128gcm, um registro só). `as` e `salt` só mudam nos testes. */
export function encrypt(text: string, p256dh: string, auth: string, as = newPair(), salt = randomBytes(16)): Buffer {
  const theirs = fromB64(p256dh);
  const mine = as.getPublicKey();
  const ikm = hkdf(as.computeSecret(theirs), fromB64(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const key = hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  // o 0x02 no fim marca o último registro
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body]);
}
function newPair() {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  return pair;
}

/** A inscrição que o navegador mandou serve? (endereço conhecido e chaves de verdade) */
export function validSub(sub: { endpoint: string; p256dh: string; auth: string }, hosts: readonly RegExp[] = HOSTS): boolean {
  try {
    const url = new URL(sub.endpoint);
    const local = hosts !== HOSTS; // os testes usam um servidor daqui mesmo
    if (!local && (url.protocol !== 'https:' || url.port)) return false;
    if (url.username || url.password || !hosts.some((h) => h.test(url.hostname))) return false;
    ECDH.convertKey(fromB64(sub.p256dh), 'prime256v1'); // ponto fora da curva: erro
    return fromB64(sub.p256dh).length === 65 && fromB64(sub.auth).length === 16;
  } catch {
    return false;
  }
}

interface Who {
  /** alguma janela desta pessoa está na frente dela agora */
  here(userId: ID): boolean;
  status(userId: ID): PresenceStatus;
}

export interface PushOptions {
  hosts?: RegExp[];
  fetch?: typeof fetch;
}

/** Várias mensagens seguidas na mesma conversa: só a primeira toca. */
const QUIET_MS = 15_000;
const TOKEN_MS = 12 * 3_600_000;

export class Push {
  private store: Store;
  private who: Who;
  private opts: PushOptions;
  private keys: { publicKey: string; privateKey: KeyObject } | null = null;
  private tokens = new Map<string, { header: string; until: number }>();
  private lastAlert = new Map<string, number>();

  constructor(store: Store, who: Who, opts: PushOptions = {}) {
    this.store = store;
    this.who = who;
    this.opts = opts;
  }

  get hosts() {
    return this.opts.hosts ?? HOSTS;
  }

  /** A chave pública que o navegador pede para se inscrever. */
  get publicKey() {
    return this.pair().publicKey;
  }

  private pair() {
    if (this.keys) return this.keys;
    let saved = this.store.secret('vapid');
    if (!saved) {
      saved = JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }));
      this.store.saveSecret('vapid', saved);
    }
    const jwk = JSON.parse(saved) as { x: string; y: string };
    this.keys = {
      publicKey: b64(Buffer.concat([Buffer.from([4]), fromB64(jwk.x), fromB64(jwk.y)])),
      privateKey: createPrivateKey({ key: jwk, format: 'jwk' }),
    };
    return this.keys;
  }

  // ------------------------------------------------------ quem recebe -----
  /** Dá para chamar esta pessoa mesmo com a Sintonia fechada? */
  reaches(userId: ID): boolean {
    return this.wants(userId) && this.store.pushSubs(userId).some((s) => !s.quiet);
  }

  private wants(userId: ID) {
    return !this.who.here(userId) && this.who.status(userId) !== 'dnd' && !this.store.privacyOf(userId).pausedUntil;
  }

  /** Mensagem nova: avisa quem foi chamado e não está com a Sintonia na frente. */
  message(m: Message, author: PublicUser) {
    const subscribed = this.store.pushUsers();
    if (!subscribed.size || m.call?.answered) return;
    const dm = this.store.dmThreadRow(m.channelId);
    const channel = dm ? null : this.store.channel(m.channelId);
    if (!dm && !channel) return;
    if (channel && !m.mentions) return;
    const audience = dm ? [dm.user_a, dm.user_b] : this.store.channelAudience(channel!);
    const body = notePreview(m, channel ? (this.store.permContext(channel.serverId)?.roles ?? []) : []);
    const name = (channel && this.store.member(channel.serverId, author.id)?.nick) || author.displayName;
    const where = dm ? '' : channel!.type === 'voice' ? ` no chat da sala ${channel!.name}` : ` em #${channel!.name}`;

    for (const userId of audience) {
      if (userId === author.id || !subscribed.has(userId) || !this.wants(userId) || this.store.isBlocking(userId, author.id)) continue;
      if (channel) {
        const ids = this.store.member(channel.serverId, userId)?.roles ?? [];
        // @online é só para quem está no ar: com tudo fechado, não é comigo
        const mentions = m.mentions!.online && this.who.status(userId) === 'offline' ? { ...m.mentions!, online: false } : m.mentions!;
        if (!mentionsUser(mentions, userId, ids)) continue;
      }
      const replied = m.reply?.authorId === userId;
      this.send(userId, {
        title: dm ? name : `${name} ${replied ? 'te respondeu' : 'te chamou'}${where}`,
        body,
        tag: m.channelId,
        go: `${m.channelId}:${m.id}`,
        again: this.rings(`${userId}:${m.channelId}`),
      });
    }
  }

  /** Estão te ligando: chega na hora ou não chega (o serviço não guarda depois que parou de tocar). */
  ring(threadId: ID, from: ID, to: ID, until: number) {
    const author = this.store.publicUser(from);
    if (!author || !this.wants(to)) return;
    this.send(to, { title: `${author.displayName} está te ligando`, body: 'Toque para atender.', tag: threadId, go: threadId, again: true, until }, (until - Date.now()) / 1000);
  }

  /** O botão "Mandar um teste": vale mesmo com a Sintonia aberta, e só neste aparelho. */
  test(tokenHash: string) {
    const sub = this.store.pushSubOf(tokenHash);
    if (!sub) return false;
    void this.deliver(sub, { title: 'Sintonia', body: 'É assim que vou te avisar.', tag: 'teste', go: '', again: true }, 60);
    return true;
  }

  private rings(key: string) {
    const now = Date.now();
    if (now - (this.lastAlert.get(key) ?? 0) < QUIET_MS) return false;
    if (this.lastAlert.size > 5000) this.lastAlert.clear();
    this.lastAlert.set(key, now);
    return true;
  }

  // ------------------------------------------------------------ envio -----
  private send(userId: ID, note: PushNote, ttl = 12 * 3600) {
    for (const sub of this.store.pushSubs(userId)) if (!sub.quiet) void this.deliver(sub, note, ttl);
  }

  private async deliver(sub: PushSub, note: PushNote, ttl: number) {
    try {
      const res = await (this.opts.fetch ?? fetch)(sub.endpoint, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        headers: {
          ttl: String(Math.max(0, Math.round(ttl))),
          urgency: 'high',
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          authorization: this.vapid(new URL(sub.endpoint).origin),
        },
        body: new Uint8Array(encrypt(JSON.stringify(note), sub.p256dh, sub.auth)),
      });
      // desinstalou, limpou os dados ou tirou a permissão: o endereço morreu
      if (res.status === 404 || res.status === 410) this.store.deletePushEndpoint(sub.endpoint);
      else if (!res.ok) console.warn(`[push] ${new URL(sub.endpoint).hostname} respondeu ${res.status}`);
    } catch (err) {
      console.warn('[push] não entregou:', (err as Error).message);
    }
  }

  /** Prova para o serviço de entrega que é este servidor que está mandando. */
  private vapid(audience: string): string {
    const now = Date.now();
    const saved = this.tokens.get(audience);
    if (saved && saved.until > now) return saved.header;
    const { publicKey, privateKey } = this.pair();
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor((now + TOKEN_MS) / 1000), sub: config.publicUrl })}`;
    const header = `vapid t=${head}.${b64(sign('sha256', Buffer.from(head), { key: privateKey, dsaEncoding: 'ieee-p1363' }))}, k=${publicKey}`;
    this.tokens.set(audience, { header, until: now + TOKEN_MS / 2 });
    return header;
  }
}

// Bloquear, banir, denunciar, moderar, recuperar e apagar a conta.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { config } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { DEFAULT_BASE_PERMS, PERM } from '../../shared/perms.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const DAY = 86_400_000;

let origin = '';
let base = '';
let wsBase = '';
let uploadsDir = '';
let store: Store;
let close: () => void;

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  config.adminUsers.push('chefe');
  config.contactEmail = 'contato@exemplo.test';
  uploadsDir = mkdtempSync(join(tmpdir(), 'sintonia-seguranca-'));
  store = new Store('', ':memory:');
  const { server } = createEloServer(store, { watchUpdates: false, uploadsDir, uploadsMaxBytes: 64 * 1024 * 1024 });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${port}`;
  base = `${origin}/api`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
  close = () => server.close();
});
after(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json();
  return { status: res.status, json };
}

async function upload(bytes: Buffer, token: string) {
  const res = await fetch(`${base}/uploads?w=1&h=1&name=x.png`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new Uint8Array(bytes) });
  return { status: res.status, json: (await res.json()) as any };
}

function connect(token: string) {
  const ws = new WebSocket(wsBase);
  const events: ServerEvent[] = [];
  const waiters: { pred: (e: ServerEvent) => boolean; resolve: (e: any) => void }[] = [];
  let closed: { code: number; reason: string } | null = null;
  ws.onclose = (e) => (closed = { code: e.code, reason: e.reason });
  ws.onmessage = (m) => {
    const e = JSON.parse(String(m.data)) as ServerEvent;
    events.push(e);
    for (const w of [...waiters]) if (w.pred(e)) (waiters.splice(waiters.indexOf(w), 1), w.resolve(e));
  };
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token }));
  return {
    ws,
    events,
    closed: () => closed,
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const found = events.find((e) => e.t === t && pred(e as any));
      if (found) return Promise.resolve(found as Extract<ServerEvent, { t: T }>);
      return new Promise<Extract<ServerEvent, { t: T }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout esperando ${t}`)), 3000);
        waiters.push({ pred: (e) => e.t === t && pred(e as any), resolve: (e) => (clearTimeout(timer), resolve(e)) });
      });
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
async function reg(name = 'p', extra: object = {}) {
  const r = await call('POST', '/auth/register', { username: `${name}_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: any; recoveryCode?: string };
}
async function group(n: number) {
  const people: { token: string; user: any }[] = [];
  for (let i = 0; i < n; i++) people.push(await reg());
  const server = (await call('POST', '/servers', { name: 'Grupo' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  return { people, server, invite, text: server.channels.find((c: any) => c.type === 'text'), voice: server.channels.find((c: any) => c.type === 'voice') };
}
/** Quem cuida das denúncias: o nome é reservado, então entra direto no banco. */
let boss: { token: string; user: any } | null = null;
async function admin() {
  if (boss) return boss;
  const r = await reg('tmpchefe');
  store.db.prepare("UPDATE users SET username = 'chefe' WHERE id = ?").run(r.user.id);
  return (boss = r);
}

describe('bloquear', () => {
  test('corta o privado dos dois lados, some o "digitando" e desfaz', async () => {
    const {
      people: [a, b],
    } = await group(2);
    const dm = (await call('POST', '/dms', { userId: b.user.id }, a.token)).json;
    const sent = (await call('POST', `/dms/${dm.id}/messages`, { content: 'oi' }, b.token)).json;
    const wa = connect(a.token);
    await wa.wait('ready');
    const wb = connect(b.token);
    await wb.wait('ready');

    assert.equal((await call('PUT', `/blocks/${a.user.id}`, undefined, a.token)).status, 400);
    assert.equal((await call('PUT', '/blocks/nao-existe', undefined, a.token)).status, 404);
    assert.deepEqual((await call('PUT', `/blocks/${b.user.id}`, undefined, a.token)).json.blocked, [b.user.id]);
    await wa.wait('blocks.update', (e) => e.blocked.includes(b.user.id));

    const fromB = await call('POST', `/dms/${dm.id}/messages`, { content: 'ei' }, b.token);
    assert.equal(fromB.status, 403);
    assert.equal(fromB.json.error, 'unavailable');
    assert.doesNotMatch(fromB.json.message, /bloque/i, 'não entrega que foi bloqueio');
    assert.equal((await call('POST', `/dms/${dm.id}/messages`, { content: 'ei' }, a.token)).json.error, 'blocked_by_me');
    assert.equal((await call('PATCH', `/messages/${sent.id}`, { content: 'mudei' }, b.token)).status, 403, 'editar não fura o bloqueio');

    wb.send({ op: 'typing', channelId: dm.id });
    await sleep(150);
    assert.equal(wa.events.some((e) => e.t === 'typing'), false);
    assert.equal(wb.events.some((e) => e.t === 'blocks.update'), false, 'quem foi bloqueado não é avisado');

    const again = connect(a.token);
    assert.deepEqual((await again.wait('ready')).blocked, [b.user.id]);

    await call('DELETE', `/blocks/${b.user.id}`, undefined, a.token);
    assert.equal((await call('POST', `/dms/${dm.id}/messages`, { content: 'voltei' }, b.token)).status, 201);
    for (const w of [wa, wb, again]) w.ws.close();
  });

  test('não deixa abrir conversa nova', async () => {
    const {
      people: [a, b],
    } = await group(2);
    await call('PUT', `/blocks/${b.user.id}`, undefined, a.token);
    assert.equal((await call('POST', '/dms', { userId: a.user.id }, b.token)).json.error, 'unavailable');
    assert.equal((await call('POST', '/dms', { userId: b.user.id }, a.token)).json.error, 'blocked_by_me');
  });
});

describe('banir', () => {
  test('tira da voz e do servidor, não volta com convite; hierarquia respeitada; desfaz', async () => {
    const {
      people: [owner, adm, mem, adm2],
      server,
      invite,
      voice,
    } = await group(4);
    for (const p of [adm, adm2]) await call('PATCH', `/servers/${server.id}/members/${p.user.id}`, { role: 'admin' }, owner.token);
    const bans = `/servers/${server.id}/bans`;

    assert.equal((await call('POST', bans, { userId: adm.user.id }, mem.token)).status, 403);
    assert.equal((await call('GET', bans, undefined, mem.token)).status, 403);
    assert.equal((await call('POST', bans, { userId: owner.user.id }, adm.token)).status, 403);
    assert.equal((await call('POST', bans, { userId: adm2.user.id }, adm.token)).status, 403);
    assert.equal((await call('POST', bans, { userId: adm.user.id }, adm.token)).status, 400);

    const wm = connect(mem.token);
    await wm.wait('ready');
    wm.send({ op: 'voice.join', channelId: voice.id });
    await wm.wait('voice.state');
    const ok = await call('POST', bans, { userId: mem.user.id, reason: 'spam' }, adm.token);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.bans[0].user.id, mem.user.id);
    assert.equal(ok.json.bans[0].reason, 'spam');
    await wm.wait('voice.kicked');
    await wm.wait('member.remove', (e) => e.userId === mem.user.id);

    assert.equal((await call('POST', `/invites/${invite.code}/join`, {}, mem.token)).json.error, 'banned');
    assert.equal((await call('DELETE', `${bans}/${mem.user.id}`, undefined, owner.token)).json.bans.length, 0);
    assert.equal((await call('POST', `/invites/${invite.code}/join`, {}, mem.token)).status, 200);
    wm.ws.close();
  });
});

describe('denúncias', () => {
  test('mensagem com imagem: fica guardada até a resposta, mesmo se a pessoa apagar', async () => {
    const chefe = await admin();
    const {
      people: [a, b, c],
      text,
    } = await group(3);
    const up = (await upload(PNG, b.token)).json;
    const file = join(uploadsDir, up.url.split('/').pop());
    const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'ofensa', attachments: [up.id] }, b.token)).json;

    const wChefe = connect(chefe.token);
    const ready = await wChefe.wait('ready');
    assert.equal(ready.user.isAdmin, true);
    const before = ready.openReports;

    const report = (token: string) => call('POST', '/reports', { kind: 'message', id: msg.id, category: 'hate', details: 'olha isso' }, token);
    const stranger = await reg();
    assert.equal((await report(stranger.token)).status, 404, 'quem não vê a mensagem não denuncia');
    assert.equal((await report(b.token)).status, 400, 'não denuncia a si mesmo');
    assert.equal((await call('POST', '/reports', { kind: 'message', id: msg.id, category: 'x' }, a.token)).status, 400);
    assert.equal((await report(a.token)).status, 201);
    assert.equal((await report(a.token)).status, 201, 'repetir não duplica');
    assert.equal((await report(c.token)).status, 201);
    await wChefe.wait('reports.update', (e) => e.open === before + 2);

    // B tenta sumir com a prova.
    await call('DELETE', `/messages/${msg.id}`, undefined, b.token);
    await sleep(60);
    assert.equal(existsSync(file), true, 'a imagem denunciada continua até alguém avaliar');

    // Para quem não é admin, a fila não existe.
    assert.equal((await call('GET', '/admin/reports', undefined, a.token)).status, 404);
    assert.equal((await call('POST', '/admin/reports/x/resolve', {}, a.token)).status, 404);

    const list = (await call('GET', '/admin/reports', undefined, chefe.token)).json.reports.filter((r: any) => r.target?.id === b.user.id);
    assert.equal(list.length, 2);
    assert.equal(list[0].count, 2);
    assert.equal(list[0].live, false);
    assert.equal(list[0].snapshot.content, 'ofensa');
    assert.equal(list[0].snapshot.attachments[0].url, up.url);
    assert.match(list[0].snapshot.where, /Grupo/);
    assert.equal(list[0].reporter.id, a.user.id);

    assert.equal((await call('POST', `/admin/reports/${list[0].id}/resolve`, {}, chefe.token)).status, 200);
    await sleep(60);
    assert.equal(existsSync(file), false, 'respondida, a imagem sai do disco');
    assert.equal((await call('POST', `/admin/reports/${list[1].id}/resolve`, {}, chefe.token)).status, 409, 'responde as irmãs junto');
    await wChefe.wait('reports.update', (e) => e.open === before);
    wChefe.ws.close();
  });

  test('remover + suspender: some a mensagem, cai a sessão, não entra mais; reativar devolve', async () => {
    const chefe = await admin();
    const {
      people: [a, b],
      text,
    } = await group(2);
    const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'golpe' }, b.token)).json;
    await call('POST', '/reports', { kind: 'message', id: msg.id, category: 'illegal' }, a.token);
    const wa = connect(a.token);
    await wa.wait('ready');
    const wb = connect(b.token);
    await wb.wait('ready');
    const r = (await call('GET', '/admin/reports', undefined, chefe.token)).json.reports.find((x: any) => x.target?.id === b.user.id);
    assert.equal((await call('POST', `/admin/reports/${r.id}/resolve`, { remove: true, suspend: true, reason: 'golpe' }, chefe.token)).status, 200);
    await wa.wait('message.delete', (e) => e.id === msg.id);
    await wa.wait('presence', (e) => e.userId === b.user.id && e.status === 'offline');
    await sleep(100);
    assert.deepEqual(wb.closed(), { code: 4003, reason: 'suspended' });
    assert.equal((await call('GET', '/me', undefined, b.token)).status, 401);
    const login = await call('POST', '/auth/login', { username: b.user.username, password: 'senha-boa-123' });
    assert.equal(login.status, 403);
    assert.match(login.json.message, /golpe/);
    assert.match(login.json.message, /contato@exemplo\.test/);
    assert.equal((await call('POST', '/auth/login', { username: b.user.username, password: 'errada-errada' })).status, 401, 'senha errada não revela a suspensão');

    const susp = (await call('GET', '/admin/suspended', undefined, chefe.token)).json.users;
    assert.ok(susp.some((u: any) => u.user.id === b.user.id && u.reason === 'golpe'));
    await call('DELETE', `/admin/suspended/${b.user.id}`, undefined, chefe.token);
    assert.equal((await call('POST', '/auth/login', { username: b.user.username, password: 'senha-boa-123' })).status, 200);
    wa.ws.close();
  });

  test('perfil ofensivo volta ao básico; servidor denunciado some; admin não pode ser suspenso', async () => {
    const chefe = await admin();
    const {
      people: [a, b],
      server,
    } = await group(2);
    await call('PATCH', '/me', { displayName: 'Ofensa', bio: 'ruim', statusText: 'pior' }, b.token);
    await call('POST', '/reports', { kind: 'user', id: b.user.id, category: 'hate' }, a.token);
    await call('POST', '/reports', { kind: 'server', id: server.id, category: 'illegal' }, b.token);
    const list = (await call('GET', '/admin/reports', undefined, chefe.token)).json.reports;
    const user = list.find((x: any) => x.kind === 'user' && x.target?.id === b.user.id);
    const srv = list.find((x: any) => x.kind === 'server' && x.target?.id === a.user.id);
    assert.equal(user.snapshot.bio, 'ruim');
    const wa = connect(a.token);
    await wa.wait('ready');
    await call('POST', `/admin/reports/${user.id}/resolve`, { remove: true }, chefe.token);
    const upd = await wa.wait('user.update', (e) => e.user.id === b.user.id);
    assert.equal(upd.user.displayName, b.user.username);
    assert.equal(upd.user.bio, '');
    await call('POST', `/admin/reports/${srv.id}/resolve`, { remove: true }, chefe.token);
    await wa.wait('server.delete', (e) => e.serverId === server.id);
    wa.ws.close();

    const {
      people: [c],
      invite,
    } = await group(1);
    await call('POST', `/invites/${invite.code}/join`, {}, chefe.token);
    await call('POST', '/reports', { kind: 'user', id: chefe.user.id, category: 'other' }, c.token);
    const self = (await call('GET', '/admin/reports', undefined, chefe.token)).json.reports.find((x: any) => x.target?.id === chefe.user.id);
    assert.equal((await call('POST', `/admin/reports/${self.id}/resolve`, { suspend: true }, chefe.token)).status, 403);
    assert.equal((await call('POST', `/admin/reports/${self.id}/resolve`, {}, chefe.token)).status, 200);
  });

  test('denúncia respondida não fica para sempre', async () => {
    const {
      people: [a, b],
    } = await group(2);
    await call('POST', '/reports', { kind: 'user', id: b.user.id, category: 'spam' }, a.token);
    store.resolveReports('user', b.user.id, 'dismissed', a.user.id);
    const has = () => Boolean(store.db.prepare('SELECT 1 FROM reports WHERE object_id = ?').get(b.user.id));
    store.pruneReports(180 * DAY);
    assert.equal(has(), true);
    store.db.prepare('UPDATE reports SET resolved_at = ? WHERE object_id = ?').run(Date.now() - 181 * DAY, b.user.id);
    store.pruneReports(180 * DAY);
    assert.equal(has(), false);
  });

  test('selo "Primeira turma": só quem cuida do serviço tira e devolve, e os outros veem na hora', async () => {
    const {
      people: [a, b],
    } = await group(2);
    const chefe = await admin();
    const wa = connect(a.token);
    await wa.wait('ready');
    const firstWave = (token: string, on?: boolean, id = b.user.id) => call('POST', `/admin/users/${id}/first-wave`, on === undefined ? {} : { on }, token);

    assert.equal(store.publicUser(b.user.id)!.firstWave, true, 'conta de 2026 tem o selo');
    assert.equal((await firstWave(a.token, false)).status, 404, 'para os outros a rota não existe');
    assert.equal((await firstWave(chefe.token, false, 'nao-existe')).status, 404);
    assert.equal((await firstWave(chefe.token)).status, 400);

    const off = await firstWave(chefe.token, false);
    assert.equal(off.status, 200);
    assert.equal(off.json.user.firstWave, false);
    await wa.wait('user.update', (e) => e.user.id === b.user.id && e.user.firstWave === false);
    assert.equal(store.publicUser(b.user.id)!.firstWave, false);

    assert.equal((await firstWave(chefe.token, true)).json.user.firstWave, true, 'devolve');
    await wa.wait('user.update', (e) => e.user.id === b.user.id && e.user.firstWave === true);
    wa.ws.close();
  });
});

describe('conta', () => {
  test('nome de admin é reservado; regras de uso valem para app novo e antigo', async () => {
    assert.equal((await call('POST', '/auth/register', { username: 'Chefe', password: 'senha-boa-123' })).status, 409);
    const novo = await reg();
    assert.equal(novo.user.termsVersion, TERMS_VERSION);
    const antigo = await reg('antigo', { terms: undefined });
    assert.equal(antigo.user.termsVersion, 0);
    assert.equal(antigo.recoveryCode, undefined, 'app antigo não mostra código: não cria um');
    assert.equal((await call('POST', '/me/terms', { version: 999 }, antigo.token)).status, 409);
    assert.equal((await call('POST', '/me/terms', { version: TERMS_VERSION }, antigo.token)).json.termsVersion, TERMS_VERSION);
  });

  test('código de recuperação troca a senha uma vez, derruba as sessões e vira outro', async () => {
    const p = await reg('rec', { recovery: true });
    assert.match(p.recoveryCode!, /^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    assert.equal(p.user.hasRecovery, true);
    const recover = (code: string, password = 'senha-nova-456') => call('POST', '/auth/recover', { username: p.user.username, code, password });
    assert.equal((await recover('AAAAA-AAAAA-AAAAA-AAAAA')).status, 401);
    assert.equal((await recover(p.recoveryCode!, '123')).status, 400);
    const ok = await recover(p.recoveryCode!.toLowerCase().replaceAll('-', ' '));
    assert.equal(ok.status, 200);
    assert.notEqual(ok.json.recoveryCode, p.recoveryCode);
    assert.equal((await call('GET', '/me', undefined, p.token)).status, 401, 'sessões antigas caem');
    assert.equal((await call('POST', '/auth/login', { username: p.user.username, password: 'senha-boa-123' })).status, 401);
    assert.equal((await call('POST', '/auth/login', { username: p.user.username, password: 'senha-nova-456' })).status, 200);
    assert.equal((await recover(p.recoveryCode!)).status, 401, 'código usado não vale mais');

    const none = await reg();
    assert.equal((await call('POST', '/auth/recover', { username: none.user.username, code: '', password: 'senha-nova-456' })).status, 400);
    assert.equal((await call('POST', '/auth/recover', { username: none.user.username, code: 'null', password: 'senha-nova-456' })).status, 401);
    assert.equal((await call('POST', '/me/recovery', { password: 'errada-errada' }, none.token)).status, 400);
    assert.ok((await call('POST', '/me/recovery', { password: 'senha-boa-123' }, none.token)).json.recoveryCode);
  });

  test('baixar os dados traz só o que é meu, sem a senha', async () => {
    const {
      people: [a, b],
      text,
    } = await group(2);
    await call('POST', `/channels/${text.id}/messages`, { content: 'minha' }, a.token);
    await call('POST', `/channels/${text.id}/messages`, { content: 'do outro' }, b.token);
    const dm = (await call('POST', '/dms', { userId: b.user.id }, a.token)).json;
    await call('POST', `/dms/${dm.id}/messages`, { content: 'privada minha' }, a.token);
    await call('POST', `/dms/${dm.id}/messages`, { content: 'privada do outro' }, b.token);
    const raw = JSON.stringify((await call('GET', '/me/export', undefined, a.token)).json);
    assert.match(raw, /"minha"/);
    assert.match(raw, /privada minha/);
    assert.doesNotMatch(raw, /do outro/);
    assert.doesNotMatch(raw, /scrypt|password|token|recovery/i);
  });

  test('apagar a conta: some tudo, o servidor passa para o admin e o sem herdeiro some', async () => {
    const {
      people: [a, b, c],
      server,
      text,
      voice,
    } = await group(3);
    await call('PATCH', `/servers/${server.id}/members/${c.user.id}`, { role: 'admin' }, a.token);
    const alone = (await call('POST', '/servers', { name: 'Só meu' }, a.token)).json;
    const up = (await upload(PNG, a.token)).json;
    await call('POST', `/channels/${text.id}/messages`, { content: 'tchau', attachments: [up.id] }, a.token);
    const dm = (await call('POST', '/dms', { userId: b.user.id }, a.token)).json;
    const upB = (await upload(PNG, b.token)).json;
    await call('POST', `/dms/${dm.id}/messages`, { content: 'oi', attachments: [upB.id] }, b.token);
    await call('POST', '/reports', { kind: 'user', id: a.user.id, category: 'spam' }, b.token);
    const files = [up, upB].map((x) => join(uploadsDir, x.url.split('/').pop()));
    assert.ok(files.every((f) => existsSync(f)));

    const plan = (await call('GET', '/me/deletion', undefined, a.token)).json;
    assert.deepEqual(
      plan.servers.map((s: any) => [s.name, s.heir]),
      [
        ['Grupo', c.user.displayName],
        ['Só meu', null],
      ],
    );
    assert.equal(plan.messages, 1);
    assert.equal(plan.conversations, 1);

    const wa = connect(a.token);
    await wa.wait('ready');
    wa.send({ op: 'voice.join', channelId: voice.id });
    await wa.wait('voice.state');
    const wb = connect(b.token);
    await wb.wait('ready');
    const wc = connect(c.token);
    await wc.wait('ready');

    assert.equal((await call('POST', '/me/delete', { password: 'errada-errada' }, a.token)).status, 400);
    assert.equal((await call('POST', '/me/delete', { password: 'senha-boa-123' }, a.token)).status, 200);
    await wb.wait('voice.leave', (e) => e.userId === a.user.id);
    await wb.wait('user.delete', (e) => e.userId === a.user.id);
    const upd = await wc.wait('member.update', (e) => e.member.userId === c.user.id && e.member.role === 'owner');
    assert.equal(upd.member.serverId, server.id);
    await wc.wait('server.update', (e) => e.server.ownerId === c.user.id);
    await sleep(120);
    assert.equal(wa.closed()?.code, 4003);
    assert.ok(
      files.every((f) => !existsSync(f)),
      'imagens dele e as da conversa saem do disco',
    );
    assert.equal((await call('GET', '/me', undefined, a.token)).status, 401);
    assert.equal((await call('POST', '/auth/login', { username: a.user.username, password: 'senha-boa-123' })).status, 401);
    assert.equal((await call('GET', `/channels/${text.id}/messages`, undefined, b.token)).json.messages.length, 0);
    assert.equal((await call('GET', `/dms/${dm.id}/messages`, undefined, b.token)).status, 404);
    assert.equal(store.serverRow(alone.id), undefined);
    const again = connect(b.token);
    const ready = await again.wait('ready');
    assert.deepEqual(ready.dms, []);
    assert.ok(!ready.users.some((u) => u.id === a.user.id));
    // A denúncia continua para ser avaliada, sem a pessoa.
    const chefe = await admin();
    const left = (await call('GET', '/admin/reports', undefined, chefe.token)).json.reports.find((r: any) => r.kind === 'user' && r.reporter?.id === b.user.id);
    assert.equal(left.target, null);
    assert.equal(left.live, false);
    assert.equal((await call('POST', `/admin/reports/${left.id}/resolve`, { remove: true, suspend: true }, chefe.token)).status, 409);
    assert.equal((await call('POST', `/admin/reports/${left.id}/resolve`, { remove: true }, chefe.token)).status, 200);
    // O dono novo manda de verdade.
    assert.equal((await call('PATCH', `/servers/${server.id}`, { name: 'Novo nome' }, c.token)).status, 200);
    assert.equal((await call('DELETE', `/servers/${server.id}`, undefined, c.token)).status, 200);
    for (const w of [wb, wc, again]) w.ws.close();
  });
});

describe('limites', () => {
  test('cada pessoa tem sua cota; conta nova tem menos; apagar devolve', async () => {
    const {
      people: [a, b],
      text,
    } = await group(2);
    const big = Buffer.concat([PNG, Buffer.alloc(7 * 1024 * 1024)]);
    assert.equal((await upload(big, a.token)).status, 201);
    const full = await upload(big, a.token);
    assert.equal(full.status, 413);
    assert.equal(full.json.error, 'user_full');
    assert.match(full.json.message, /12 MB/);
    assert.equal((await upload(big, b.token)).status, 201, 'a cota é por pessoa');
    store.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(Date.now() - 2 * DAY, a.user.id);
    const second = await upload(big, a.token);
    assert.equal(second.status, 201);
    const msg = (await call('POST', `/channels/${text.id}/messages`, { attachments: [second.json.id] }, a.token)).json;
    const used = store.attachmentBytesOf(a.user.id);
    await call('DELETE', `/messages/${msg.id}`, undefined, a.token);
    await sleep(60);
    assert.ok(store.attachmentBytesOf(a.user.id) < used);
  });

  test('uma conta não toma todas as conexões', async () => {
    const p = await reg();
    const all: ReturnType<typeof connect>[] = [];
    for (let i = 0; i < 11; i++) {
      const w = connect(p.token);
      await w.wait('ready');
      all.push(w);
    }
    await sleep(100);
    assert.equal(all[0].closed()?.code, 4000);
    assert.equal(
      all.slice(1).every((w) => w.closed() === null),
      true,
    );
    for (const w of all) w.ws.close();
  });
});

describe('páginas públicas', () => {
  test('regras e privacidade abrem sem login e trazem o contato', async () => {
    for (const path of ['/termos', '/privacidade']) {
      const res = await fetch(origin + path);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
      assert.equal(res.headers.get('cache-control'), 'no-cache');
      const html = await res.text();
      assert.match(html, /mailto:contato@exemplo\.test/);
      assert.match(html, /18 anos ou mais/);
      assert.doesNotMatch(html, /undefined|\[object|NaN/);
    }
  });
});

describe('banco antigo', () => {
  test('um banco da 3.4.1 migra sem perder nada', () => {
    const s = new Store('', ':memory:');
    // volta o esquema para o v4 e migra de novo
    s.db.exec('PRAGMA foreign_keys = OFF');
    undoRoles(s);
    // desfaz a migração das listas de tarefas (v6) também
    s.db.exec('DROP TABLE tasks');
    s.db.exec('ALTER TABLE channels DROP COLUMN kind');
    for (const t of ['reports', 'server_bans', 'user_blocks']) s.db.exec(`DROP TABLE ${t}`);
    for (const i of ['attachments_uploader', 'messages_author', 'dm_messages_author']) s.db.exec(`DROP INDEX ${i}`);
    for (const c of ['suspended_at', 'suspended_reason', 'terms_version', 'terms_at', 'recovery_hash']) s.db.exec(`ALTER TABLE users DROP COLUMN ${c}`);
    s.db.exec("INSERT INTO users (id, username, display_name, password_hash, accent, created_at) VALUES ('u1','velha','Velha','x','#FFB020',1)");
    s.db.exec('PRAGMA user_version = 4');
    (s as any).migrate();
    const u = s.userById('u1')!;
    assert.equal(u.username, 'velha');
    assert.equal(u.terms_version, 0);
    assert.equal(u.suspended_at, null);
    assert.deepEqual(s.blockedBy('u1'), []);
  });

  test('um banco da 3.10 vira cargos: o admin ganha o cargo Admin', () => {
    const s = new Store('', ':memory:');
    s.db.exec('PRAGMA foreign_keys = OFF');
    undoRoles(s);
    s.db.exec(`INSERT INTO users (id, username, display_name, password_hash, accent, created_at) VALUES
      ('d','dona','Dona','x','#FFB020',1), ('a','adm','Adm','x','#FFB020',1), ('m','mem','Mem','x','#FFB020',1)`);
    s.db.exec("INSERT INTO servers (id, name, owner_id, accent, created_at) VALUES ('s1','Velho','d','#FFB020',1)");
    s.db.exec("INSERT INTO members (server_id, user_id, role, joined_at) VALUES ('s1','d','owner',1), ('s1','a','admin',2), ('s1','m','member',3)");
    s.db.exec("INSERT INTO channels (id, server_id, name, type, position, created_at) VALUES ('c1','s1','geral','text',0,1)");
    s.db.exec("INSERT INTO messages (id, channel_id, author_id, content, created_at) VALUES ('0001','c1','m','oi @adm',1)");
    s.db.exec('PRAGMA user_version = 6');
    (s as any).migrate();
    s.db.exec('PRAGMA foreign_keys = ON');
    const roles = s.rolesOf('s1');
    assert.deepEqual(
      roles.map((r) => [r.name, r.position, r.perms]),
      [['Admin', 1, PERM.admin]],
    );
    assert.deepEqual(
      s.membersOf('s1').map((m) => [m.userId, m.role, m.roles]),
      [
        ['d', 'owner', []],
        ['a', 'admin', [roles[0].id]],
        ['m', 'member', []],
      ],
    );
    assert.equal(s.permsOf('s1', 'm'), DEFAULT_BASE_PERMS);
    assert.equal(s.message('0001')!.mentions, undefined, 'mensagem antiga não tem menções guardadas');
  });
});

/** Volta o banco para antes dos cargos (v7) — e, antes disso, dos canais fechados (v12), da privacidade (v11), dos apelidos e GIFs (v10), dos anúncios (v9) e da foto animada e do banner (v8). */
function undoRoles(s: Store) {
  for (const t of ['rpg_scenes', 'rpg_sheets']) s.db.exec(`DROP TABLE ${t}`);
  s.db.exec('ALTER TABLE servers DROP COLUMN rpg_cast');
  s.db.exec('ALTER TABLE servers DROP COLUMN rpg');
  for (const t of ['messages', 'dm_messages']) {
    for (const k of ['add', 'del', 'edit']) s.db.exec(`DROP TRIGGER ${t}_fts_${k}`);
    s.db.exec(`DROP TABLE ${t}_fts`);
  }
  for (const t of ['messages_reactions_gone', 'dm_messages_reactions_gone']) s.db.exec(`DROP TRIGGER ${t}`);
  s.db.exec('DROP TABLE reactions');
  for (const t of ['messages', 'dm_messages']) s.db.exec(`DROP TRIGGER ${t}_pins_gone`);
  s.db.exec('DROP TABLE pins');
  for (const t of ['messages', 'dm_messages']) s.db.exec(`DROP TRIGGER ${t}_votes_gone`);
  s.db.exec('DROP TABLE poll_votes');
  for (const c of ['seconds', 'peaks']) s.db.exec(`ALTER TABLE attachments DROP COLUMN ${c}`);
  for (const c of ['chess_elo', 'chess_rated', 'first_wave_off']) s.db.exec(`ALTER TABLE users DROP COLUMN ${c}`);
  for (const c of ['mate_music', 'mate_image', 'mate_wall', 'mate_shot3', 'mate_shot4']) s.db.exec(`ALTER TABLE servers DROP COLUMN ${c}`);
  s.db.exec('DROP TABLE chess_games');
  s.db.exec('DROP TABLE board_strokes');
  s.db.exec('DROP TABLE push_subs');
  s.db.exec('DROP TABLE secrets');
  s.db.exec('DROP TABLE soundboard');
  s.db.exec('ALTER TABLE servers DROP COLUMN sounds');
  s.db.exec('ALTER TABLE members DROP COLUMN entry_sound');
  s.db.exec('DROP TABLE channel_roles');
  s.db.exec('ALTER TABLE channels DROP COLUMN private');
  for (const c of ['seen_by', 'call_by', 'dm_by', 'paused_until']) s.db.exec(`ALTER TABLE users DROP COLUMN ${c}`);
  s.db.exec('ALTER TABLE members DROP COLUMN nick');
  s.db.exec('ALTER TABLE messages DROP COLUMN extra');
  s.db.exec('ALTER TABLE dm_messages DROP COLUMN extra');
  s.db.exec('DROP TABLE release_posts');
  s.db.exec('ALTER TABLE users DROP COLUMN avatar_anim');
  s.db.exec('ALTER TABLE users DROP COLUMN banner');
  s.db.exec('DROP TABLE member_roles');
  s.db.exec('DROP TABLE roles');
  s.db.exec('ALTER TABLE servers DROP COLUMN base_perms');
  s.db.exec('ALTER TABLE messages DROP COLUMN mentions');
}

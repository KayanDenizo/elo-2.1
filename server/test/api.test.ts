import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type { ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let wsBase = '';
let close: () => void;

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off'; // vários cadastros do mesmo IP em poucos ms
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api`;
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

/** Cliente WS que guarda todos os eventos e deixa esperar por um tipo. */
function connect(token: string) {
  const ws = new WebSocket(wsBase);
  const events: ServerEvent[] = [];
  const waiters: { pred: (e: ServerEvent) => boolean; resolve: (e: ServerEvent) => void }[] = [];
  ws.onmessage = (m) => {
    const e = JSON.parse(String(m.data)) as ServerEvent;
    events.push(e);
    for (const w of [...waiters]) if (w.pred(e)) (waiters.splice(waiters.indexOf(w), 1), w.resolve(e));
  };
  const opened = new Promise<void>((r) => (ws.onopen = () => (ws.send(JSON.stringify({ op: 'auth', token })), r())));
  return {
    ws,
    events,
    opened,
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const found = events.find((e) => e.t === t && pred(e as any));
      if (found) return Promise.resolve(found as Extract<ServerEvent, { t: T }>);
      return new Promise<Extract<ServerEvent, { t: T }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout esperando ${t}`)), 3000);
        waiters.push({
          pred: (e) => e.t === t && pred(e as any),
          resolve: (e) => (clearTimeout(timer), resolve(e as any)),
        });
      });
    },
  };
}

describe('contas', () => {
  test('cria conta, recusa nome repetido e valida senha', async () => {
    const ok = await call('POST', '/auth/register', { username: 'Kayan', password: 'senha-boa-123' });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.user.username, 'kayan', 'username é normalizado para minúsculas');
    assert.ok(ok.json.token.length > 30);

    const dup = await call('POST', '/auth/register', { username: 'kayan', password: 'outra-senha-1' });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.field, 'username');

    const short = await call('POST', '/auth/register', { username: 'zeca', password: '123' });
    assert.equal(short.status, 400);
    assert.equal(short.json.field, 'password');

    const bad = await call('POST', '/auth/login', { username: 'kayan', password: 'errada-errada' });
    assert.equal(bad.status, 401);
    const nobody = await call('POST', '/auth/login', { username: 'ninguem', password: 'errada-errada' });
    assert.equal(nobody.status, 401);
    assert.equal(nobody.json.message, bad.json.message, 'mesma mensagem: não revela se o usuário existe');

    const login = await call('POST', '/auth/login', { username: 'KAYAN', password: 'senha-boa-123' });
    assert.equal(login.status, 200);
    const me = await call('GET', '/me', undefined, login.json.token);
    assert.equal(me.json.username, 'kayan');
    assert.equal(me.json.password_hash, undefined, 'hash nunca sai do servidor');
    assert.equal(me.json.statusText, '');
    assert.ok(me.json.createdAt > 0);

    const patched = await call('PATCH', '/me', { statusText: '  jogando CS  ', bio: 'oi' }, login.json.token);
    assert.equal(patched.status, 200);
    assert.equal(patched.json.statusText, 'jogando CS', 'status é aparado');
    assert.equal(patched.json.bio, 'oi');
    const long = await call('PATCH', '/me', { statusText: 'x'.repeat(61) }, login.json.token);
    assert.equal(long.status, 400);
    assert.equal(long.json.field, 'statusText');

    const out = await call('POST', '/auth/logout', {}, login.json.token);
    assert.equal(out.status, 200);
    assert.equal((await call('GET', '/me', undefined, login.json.token)).status, 401);
  });
});

describe('servidores, convites e mensagens', () => {
  test('fluxo completo entre duas pessoas', async () => {
    const a = (await call('POST', '/auth/register', { username: 'ana', password: 'senha-da-ana', displayName: 'Ana' })).json;
    const b = (await call('POST', '/auth/register', { username: 'beto', password: 'senha-do-beto' })).json;

    const created = await call('POST', '/servers', { name: 'Jogatina', template: 'games' }, a.token);
    assert.equal(created.status, 201);
    const server = created.json;
    assert.equal(server.role, 'owner');
    assert.deepEqual(
      server.channels.map((c: any) => `${c.type}:${c.name}`),
      ['text:geral', 'text:clipes', 'voice:Partida', 'voice:Partida 2', 'voice:AFK'],
    );

    // Beto ainda não é membro: não enxerga nada.
    const general = server.channels[0];
    assert.equal((await call('GET', `/channels/${general.id}/messages`, undefined, b.token)).status, 404);

    const invite = (await call('POST', `/servers/${server.id}/invites`, {}, a.token)).json;
    assert.match(invite.code, /^[A-Z2-9]{8}$/);
    const preview = await call('GET', `/invites/${invite.code.toLowerCase()}`);
    assert.equal(preview.json.server.name, 'Jogatina');
    assert.equal(preview.json.server.memberCount, 1);

    const joined = await call('POST', `/invites/${invite.code}/join`, {}, b.token);
    assert.equal(joined.status, 200);
    assert.equal(joined.json.role, 'member');

    // Membro comum não cria canal; dono cria, e texto vira slug.
    assert.equal((await call('POST', `/servers/${server.id}/channels`, { name: 'x', type: 'text' }, b.token)).status, 403);
    const ch = await call('POST', `/servers/${server.id}/channels`, { name: 'Memes Bons!', type: 'text' }, a.token);
    assert.equal(ch.json.name, 'memes-bons');

    const sent = await call('POST', `/channels/${general.id}/messages`, { content: '  bora jogar?  ' }, b.token);
    assert.equal(sent.status, 201);
    assert.equal(sent.json.content, 'bora jogar?');
    await call('POST', `/channels/${general.id}/messages`, { content: 'bora' }, a.token);

    const history = await call('GET', `/channels/${general.id}/messages`, undefined, a.token);
    assert.deepEqual(history.json.messages.map((m: any) => m.content), ['bora jogar?', 'bora']);

    // Ana (dona) apaga mensagem do Beto; Beto não edita a da Ana.
    const anaMsg = history.json.messages[1];
    assert.equal((await call('PATCH', `/messages/${anaMsg.id}`, { content: 'hack' }, b.token)).status, 403);
    assert.equal((await call('DELETE', `/messages/${sent.json.id}`, undefined, a.token)).status, 200);

    // Paginação por id.
    for (let i = 0; i < 5; i++) await call('POST', `/channels/${ch.json.id}/messages`, { content: `m${i}` }, a.token);
    const page = await call('GET', `/channels/${ch.json.id}/messages?limit=2`, undefined, a.token);
    assert.deepEqual(page.json.messages.map((m: any) => m.content), ['m3', 'm4']);
    assert.equal(page.json.hasMore, true);
    const older = await call('GET', `/channels/${ch.json.id}/messages?limit=10&before=${page.json.messages[0].id}`, undefined, a.token);
    assert.deepEqual(older.json.messages.map((m: any) => m.content), ['m0', 'm1', 'm2']);

    // Dono não sai; membro sai.
    assert.equal((await call('POST', `/servers/${server.id}/leave`, {}, a.token)).status, 400);
    assert.equal((await call('POST', `/servers/${server.id}/leave`, {}, b.token)).status, 200);
  });
});

describe('tempo real', () => {
  test('presença, mensagens ao vivo e sinalização de voz só dentro do canal', async () => {
    const a = (await call('POST', '/auth/register', { username: 'caio', password: 'senha-do-caio' })).json;
    const b = (await call('POST', '/auth/register', { username: 'duda', password: 'senha-da-duda' })).json;
    const c = (await call('POST', '/auth/register', { username: 'enzo', password: 'senha-do-enzo' })).json;
    const server = (await call('POST', '/servers', { name: 'Trio' }, a.token)).json;
    const invite = (await call('POST', `/servers/${server.id}/invites`, {}, a.token)).json;
    await call('POST', `/invites/${invite.code}/join`, {}, b.token);
    await call('POST', `/invites/${invite.code}/join`, {}, c.token);
    const text = server.channels.find((x: any) => x.type === 'text');
    const voice = server.channels.find((x: any) => x.type === 'voice');

    const wa = connect(a.token);
    const wb = connect(b.token);
    const wc = connect(c.token);
    const readyA = await wa.wait('ready');
    const readyB = await wb.wait('ready');
    await wc.wait('ready');
    assert.equal(readyA.servers.length, 1);
    assert.equal(readyA.members.length, 3);
    assert.ok(readyA.ice.iceServers.length >= 1);
    await wa.wait('presence', (e) => e.userId === b.user.id && e.status === 'online');

    await call('POST', `/channels/${text.id}/messages`, { content: 'oi gente' }, b.token);
    const live = await wa.wait('message.create');
    assert.equal(live.message.content, 'oi gente');
    assert.equal(live.author.username, 'duda');

    // A e B entram na voz; C fica de fora.
    wa.send({ op: 'voice.join', channelId: voice.id });
    wb.send({ op: 'voice.join', channelId: voice.id });
    await wc.wait('voice.state', (e) => e.state.userId === b.user.id);

    wb.send({ op: 'rtc.signal', to: readyA.sessionId, data: { kind: 'media', voice: 'v1', screen: null } });
    const relayed = await wa.wait('rtc.signal');
    assert.equal(relayed.from, readyB.sessionId);
    assert.deepEqual(relayed.data, { kind: 'media', voice: 'v1', screen: null });

    // C não está no canal: o servidor não repassa.
    wc.send({ op: 'rtc.signal', to: readyA.sessionId, data: { kind: 'media', voice: 'intruso', screen: null } });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(wa.events.filter((e) => e.t === 'rtc.signal').length, 1);

    wb.send({ op: 'voice.update', muted: true, deafened: false, camera: false, streaming: true });
    const upd = await wa.wait('voice.state', (e) => e.state.userId === b.user.id && e.state.streaming);
    assert.equal(upd.state.muted, true);

    wb.ws.close();
    await wa.wait('voice.leave', (e) => e.userId === b.user.id);
    await wa.wait('presence', (e) => e.userId === b.user.id && e.status === 'offline');

    wa.ws.close();
    wc.ws.close();
  });
});

describe('rádio da sala', () => {
  const track = (n: number, durationMs = 180_000) => ({
    uri: `spotify:track:${String(n).padStart(22, 'A')}`,
    name: `Faixa ${n}`,
    artists: 'Banda',
    album: 'Disco',
    image: 'https://i.scdn.co/image/abc123',
    durationMs,
  });

  test('fila, controles, repetir e permissão só para quem está na sala', async () => {
    const a = (await call('POST', '/auth/register', { username: 'dj.ana', password: 'senha-da-dj-1' })).json;
    const b = (await call('POST', '/auth/register', { username: 'dj.bia', password: 'senha-da-dj-2' })).json;
    const server = (await call('POST', '/servers', { name: 'Som' }, a.token)).json;
    const invite = (await call('POST', `/servers/${server.id}/invites`, {}, a.token)).json;
    await call('POST', `/invites/${invite.code}/join`, {}, b.token);
    const voice = server.channels.find((x: any) => x.type === 'voice');

    const wa = connect(a.token);
    const wb = connect(b.token);
    const ready = await wa.wait('ready');
    await wb.wait('ready');
    assert.deepEqual(ready.music, []);
    assert.ok(Math.abs(ready.now - Date.now()) < 5000);

    // Fora da sala: recusado.
    wb.send({ op: 'music.add', channelId: voice.id, track: track(1) });
    assert.match((await wb.wait('error')).message, /sala de voz/);

    wa.send({ op: 'voice.join', channelId: voice.id });
    await wa.wait('voice.state', (e) => e.state.userId === a.user.id);

    // Faixa com formato errado: recusada.
    wa.send({ op: 'music.add', channelId: voice.id, track: { ...track(1), uri: 'spotify:track:curta' } });
    assert.match((await wa.wait('error')).message, /Spotify/);

    // A primeira faixa começa na hora; a segunda entra na fila.
    wa.send({ op: 'music.add', channelId: voice.id, track: track(1) });
    const first = await wb.wait('music.state', (e) => e.state.queue.length === 1);
    assert.equal(first.state.index, 0);
    assert.equal(first.state.playing, true);
    assert.equal(first.by, a.user.id);
    wa.send({ op: 'music.add', channelId: voice.id, track: track(2) });
    wa.send({ op: 'music.add', channelId: voice.id, track: track(3), next: true });
    const three = await wb.wait('music.state', (e) => e.state.queue.length === 3);
    assert.deepEqual(three.state.queue.map((q) => q.name), ['Faixa 1', 'Faixa 3', 'Faixa 2'], '"tocar a seguir" entra logo depois da atual');

    wa.send({ op: 'music.control', channelId: voice.id, action: 'pause' });
    const paused = await wb.wait('music.state', (e) => !e.state.playing);
    assert.ok(paused.state.positionMs >= 0);
    wa.send({ op: 'music.control', channelId: voice.id, action: 'next' });
    const next = await wb.wait('music.state', (e) => e.state.index === 1);
    assert.equal(next.state.playing, true, 'pular volta a tocar');

    // Tirar a que está tocando passa para a seguinte.
    wa.send({ op: 'music.control', channelId: voice.id, action: 'remove', qid: next.state.queue[1].qid });
    const removed = await wb.wait('music.state', (e) => e.did === 'remove');
    assert.equal(removed.state.queue.length, 2);
    assert.equal(removed.state.queue[removed.state.index].name, 'Faixa 2');

    // Fim da fila sem repetir: para. Com "repetir tudo": volta ao começo.
    wa.send({ op: 'music.control', channelId: voice.id, action: 'repeat', repeat: 'all' });
    await wb.wait('music.state', (e) => e.state.repeat === 'all');
    wa.send({ op: 'music.control', channelId: voice.id, action: 'next' });
    const wrapped = await wb.wait('music.state', (e) => e.did === 'next' && e.state.index === 0);
    assert.equal(wrapped.state.playing, true);

    // Último a sair da sala: a rádio some para todo mundo.
    wa.send({ op: 'voice.leave' });
    const cleared = await wb.wait('music.clear');
    assert.equal(cleared.channelId, voice.id);

    wa.ws.close();
    wb.ws.close();
  });

  test('avança sozinho quando a faixa acaba', async () => {
    const a = (await call('POST', '/auth/register', { username: 'dj.caio', password: 'senha-do-dj-3' })).json;
    const server = (await call('POST', '/servers', { name: 'Som 2' }, a.token)).json;
    const voice = server.channels.find((x: any) => x.type === 'voice');
    const wa = connect(a.token);
    await wa.wait('ready');
    wa.send({ op: 'voice.join', channelId: voice.id });
    await wa.wait('voice.state');
    wa.send({ op: 'music.add', channelId: voice.id, track: track(7, 1000) });
    wa.send({ op: 'music.add', channelId: voice.id, track: track(8, 1000) });
    const auto = await wa.wait('music.state', (e) => e.did === 'auto');
    assert.equal(auto.state.index, 1);

    // A mesma conta entrando por outro PC "herda" a sala: a rádio não pode sumir.
    const wa2 = connect(a.token);
    await wa2.wait('ready');
    wa2.send({ op: 'voice.join', channelId: voice.id });
    await wa.wait('voice.kicked');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(wa.events.some((e) => e.t === 'music.clear'), false, 'trocar de PC não apaga a rádio');
    wa.ws.close();
    wa2.ws.close();
  });
});

describe('proteção', () => {
  test('login trava depois de várias tentativas erradas', async () => {
    await call('POST', '/auth/register', { username: 'alvo', password: 'senha-certa-1' });
    process.env.ELO_RATE_LIMIT = 'on';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 10; i++) statuses.push((await call('POST', '/auth/login', { username: 'alvo', password: 'chute-' + i })).status);
      assert.deepEqual(statuses.slice(0, 8), Array(8).fill(401));
      assert.equal(statuses[9], 429);
    } finally {
      process.env.ELO_RATE_LIMIT = 'off';
    }
  });
});

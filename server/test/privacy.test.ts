// Quem pode me ver e me chamar, e a pausa total. O que este arquivo protege:
// quem está fora do alcance não descobre que a pessoa está no ar.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let wsBase = '';
let close: () => void;
let hub: ReturnType<typeof createEloServer>['hub'];
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server, hub: h } = createEloServer(new Store('', ':memory:'), { watchUpdates: false });
  hub = h;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
  close = () => server.close();
});
after(() => {
  for (const ws of open) ws.close();
  close();
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

let seq = 0;
async function person() {
  const r = await call('POST', '/auth/register', undefined, { username: `alcance_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: { id: string; username: string } };
}
type Person = Awaited<ReturnType<typeof person>>;

async function listen(p: Person) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token: p.token, features: ['calls'] }));
  const wait = async <T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) => {
    for (let i = 0; i < 150; i++) {
      const hit = events.find((e) => e.t === t && pred(e as any));
      if (hit) return hit as Extract<ServerEvent, { t: T }>;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`esperei ${t}`);
  };
  const send = (op: unknown) => ws.send(JSON.stringify(op));
  const ready = await wait('ready');
  return {
    ready,
    events,
    send,
    wait,
    /** esquece o que já chegou, para olhar só o que vem depois */
    clear: () => void events.splice(0),
    /** tudo que estava a caminho chegou */
    settle: async () => {
      send({ op: 'ping' });
      await wait('pong');
      events.splice(events.findIndex((e) => e.t === 'pong'), 1);
    },
    close: async () => {
      ws.close();
      await new Promise((r) => setTimeout(r, 60));
    },
  };
}

/** Eu, um amigo com quem já falei no privado, e alguém que só divide o servidor. */
async function group() {
  const [me, friend, other] = [await person(), await person(), await person()];
  const server = (await call('POST', '/servers', me.token, { name: 'Alcance' })).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, me.token, {})).json;
  for (const p of [friend, other]) await call('POST', `/invites/${invite.code}/join`, p.token, {});
  const thread = (await call('POST', '/dms', me.token, { userId: friend.user.id })).json;
  await call('POST', `/dms/${thread.id}/messages`, me.token, { content: 'oi' });
  const text = server.channels.find((c: any) => c.type === 'text');
  return { me, friend, other, server, invite, thread, text };
}

const set = async (p: Person, body: object) => {
  const r = await call('PATCH', '/me/privacy', p.token, body);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
};
const presenceOf = (l: { events: ServerEvent[] }, id: string) =>
  l.events.filter((e) => e.t === 'presence' && e.userId === id).map((e) => (e as any).status);

describe('quem me vê no ar', () => {
  test('conta nova fica aberta, e ninguém mais recebe a minha escolha', async () => {
    const { me, other } = await group();
    const [m, o] = [await listen(me), await listen(other)];
    assert.deepEqual(m.ready.privacy, { seen: 'all', call: 'all', dm: 'all', pausedUntil: null });
    assert.equal(o.ready.presence[me.user.id], 'online');
    o.clear(); // o meu próprio `ready` traz a privacidade dela
    await set(me, { call: 'none' });
    assert.equal((await m.wait('privacy.update')).privacy.call, 'none');
    await o.settle();
    assert.ok(!JSON.stringify(o.events).includes('privacy'));
  });

  test('só quem já conversa comigo: some para os outros na hora, e o amigo continua vendo', async () => {
    const { me, friend, other, text } = await group();
    const [m, f, o] = [await listen(me), await listen(friend), await listen(other)];
    f.clear();
    o.clear();
    await set(me, { seen: 'known' });
    await o.wait('presence', (e) => e.userId === me.user.id && e.status === 'offline');
    await f.settle();
    assert.deepEqual(presenceOf(f, me.user.id), [], 'para o amigo nada muda');

    // trocar de status, digitar, sair e voltar: de fora não dá para perceber
    o.clear();
    m.send({ op: 'presence', status: 'idle' });
    await f.wait('presence', (e) => e.userId === me.user.id && e.status === 'idle');
    m.send({ op: 'typing', channelId: text.id });
    await f.wait('typing');
    await m.close();
    const back = await listen(me);
    await f.wait('presence', (e) => e.userId === me.user.id && e.status === 'online');
    await o.settle();
    assert.ok(!JSON.stringify(o.events).includes(me.user.id), 'nada sobre mim chegou a quem está de fora');
    const again = await listen(other);
    assert.equal(again.ready.presence[me.user.id], 'offline');
    assert.equal(back.ready.presence[me.user.id], 'online', 'eu me vejo no ar');

    // escrevi para ela: agora me vê
    const t2 = (await call('POST', '/dms', me.token, { userId: other.user.id })).json;
    assert.equal((await again.wait('presence', (e) => e.userId === me.user.id)).status, 'offline');
    again.clear();
    await call('POST', `/dms/${t2.id}/messages`, me.token, { content: 'oi também' });
    assert.equal((await again.wait('presence', (e) => e.userId === me.user.id)).status, 'online');
  });

  test('ninguém me vê: nem quem entra depois no servidor, nem por "digitando" no privado', async () => {
    const { me, friend, invite, thread } = await group();
    const m = await listen(me);
    await set(me, { seen: 'none' });
    const f = await listen(friend);
    assert.equal(f.ready.presence[me.user.id], 'offline');
    m.send({ op: 'typing', channelId: thread.id });
    const late = await person();
    const l = await listen(late);
    await call('POST', `/invites/${invite.code}/join`, late.token, {});
    await l.settle();
    assert.deepEqual(presenceOf(l, me.user.id), ['offline']);
    await f.settle();
    assert.ok(!f.events.some((e) => e.t === 'typing'));
    // voltou a deixar: aparece na hora
    f.clear();
    await set(me, { seen: 'all' });
    assert.equal((await f.wait('presence', (e) => e.userId === me.user.id)).status, 'online');
  });
});

describe('quem me chama', () => {
  test('mensagem só de quem já conversa comigo; quem eu chamo pode responder', async () => {
    const { me, friend, other, thread } = await group();
    // conversa que a outra pessoa abriu antes, e eu nunca respondi
    const theirs = (await call('POST', '/dms', other.token, { userId: me.user.id })).json;
    await call('POST', `/dms/${theirs.id}/messages`, other.token, { content: 'oi?' });
    await set(me, { dm: 'known' });
    const refused = await call('POST', `/dms/${theirs.id}/messages`, other.token, { content: 'oi??' });
    assert.equal(refused.status, 403);
    const stranger = await person();
    const s2 = (await call('POST', '/servers', stranger.token, { name: 'Outro' })).json;
    const inv = (await call('POST', `/servers/${s2.id}/invites`, stranger.token, {})).json;
    await call('POST', `/invites/${inv.code}/join`, me.token, {});
    const opened = await call('POST', '/dms', stranger.token, { userId: me.user.id });
    assert.equal(opened.status, 403);
    assert.equal(opened.json.message, refused.json.message);
    // bloqueado recebe exatamente a mesma resposta
    await set(me, { dm: 'all' });
    await call('PUT', `/blocks/${other.user.id}`, me.token);
    const blocked = await call('POST', `/dms/${theirs.id}/messages`, other.token, { content: 'oi???' });
    assert.deepEqual([blocked.status, blocked.json], [refused.status, refused.json]);
    await call('DELETE', `/blocks/${other.user.id}`, me.token);
    await set(me, { dm: 'known' });

    assert.equal((await call('POST', `/dms/${thread.id}/messages`, friend.token, { content: 'e aí' })).status, 201);
    await call('POST', `/dms/${theirs.id}/messages`, me.token, { content: 'oi!' });
    assert.equal((await call('POST', `/dms/${theirs.id}/messages`, other.token, { content: 'finalmente' })).status, 201);
  });

  test('ligação fora do alcance não toca e não deixa registro', async () => {
    const { me, friend, other, thread } = await group();
    const theirs = (await call('POST', '/dms', other.token, { userId: me.user.id })).json;
    await set(me, { call: 'known' });
    const [m, f, o] = [await listen(me), await listen(friend), await listen(other)];
    o.send({ op: 'voice.join', channelId: theirs.id, call: 'ring' });
    assert.equal((await o.wait('call.end')).reason, 'unavailable');
    await m.settle();
    assert.ok(!m.events.some((e) => e.t === 'call.ring' || e.t === 'message.create'));
    f.send({ op: 'voice.join', channelId: thread.id, call: 'ring' });
    await m.wait('call.ring', (e) => e.threadId === thread.id);
    m.send({ op: 'call.decline', threadId: thread.id });
    await f.wait('call.end');
    await set(me, { call: 'none' });
    f.clear();
    f.send({ op: 'voice.join', channelId: thread.id, call: 'ring' });
    assert.equal((await f.wait('call.end')).reason, 'unavailable');
  });

  test('valor que não existe é recusado', async () => {
    const me = await person();
    for (const bad of [{ dm: 'none' }, { seen: 'x' }, { pause: 5 }, { pause: 30 * 86_400_000 }]) {
      assert.equal((await call('PATCH', '/me/privacy', me.token, bad)).status, 400, JSON.stringify(bad));
    }
  });
});

describe('pausa total', () => {
  test('apareço offline, a ligação não toca mas fica registrada, a mensagem chega', async () => {
    const { me, friend, thread } = await group();
    const [m, f] = [await listen(me), await listen(friend)];
    // estava tocando quando pausei: para de tocar
    f.send({ op: 'voice.join', channelId: thread.id, call: 'ring' });
    await m.wait('call.ring');
    const p = await set(me, { pause: 3_600_000 });
    assert.ok(Math.abs(p.pausedUntil - Date.now() - 3_600_000) < 5000);
    assert.equal((await m.wait('call.end')).reason, 'missed');
    await f.wait('presence', (e) => e.userId === me.user.id && e.status === 'offline');

    await f.settle();
    f.clear();
    m.clear();
    f.send({ op: 'voice.join', channelId: thread.id, call: 'ring' });
    assert.equal((await f.wait('call.end')).reason, 'offline', 'a resposta é a de quem está offline');
    assert.deepEqual((await m.wait('message.create')).message.call, { answered: false, seconds: 0 });
    assert.equal((await call('POST', `/dms/${thread.id}/messages`, friend.token, { content: 'me liga' })).status, 201);
    await m.wait('message.create', (e) => e.message.content === 'me liga');
    assert.ok(!m.events.some((e) => e.t === 'call.ring'));

    // reabrir o app no meio da pausa não me entrega
    f.clear();
    await m.close();
    const back = await listen(me);
    assert.equal(back.ready.privacy!.pausedUntil, p.pausedUntil);
    await f.settle();
    assert.deepEqual(presenceOf(f, me.user.id), []);

    // voltar antes da hora
    await set(me, { pause: null });
    assert.equal((await f.wait('presence', (e) => e.userId === me.user.id)).status, 'online');
  });

  test('acaba sozinha na hora, e as escolhas de antes continuam', async () => {
    const { me, friend, other } = await group();
    const [m, f, o] = [await listen(me), await listen(friend), await listen(other)];
    await set(me, { seen: 'known' });
    for (const l of [m, f, o]) (await l.settle(), l.clear());
    // direto no hub: pela API a pausa mais curta é de 1 minuto
    hub.setPrivacy(me.user.id, { pausedUntil: Date.now() + 250 });
    await f.wait('presence', (e) => e.status === 'offline');
    await f.wait('presence', (e) => e.status === 'online');
    const { privacy } = await m.wait('privacy.update', (e) => e.privacy.pausedUntil === null);
    assert.equal(privacy.seen, 'known');
    await o.settle();
    assert.deepEqual(presenceOf(o, me.user.id), [], 'quem já não me via não percebe a pausa');
  });

  test('o servidor reiniciou no meio: a pausa continua e acaba na hora certa', async () => {
    const s = new Store('', ':memory:');
    const u = s.createUser({ username: 'pausada', displayName: 'Pausada', passwordHash: 'x', accent: '#FFB020' });
    s.setPrivacy(u.id, { pausedUntil: Date.now() + 200 });
    const again = createEloServer(s, { watchUpdates: false });
    assert.ok(s.privacyOf(u.id).pausedUntil);
    assert.equal(s.pausedUsers().length, 1);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(s.pausedUsers(), []);
    again.server.close();
  });
});

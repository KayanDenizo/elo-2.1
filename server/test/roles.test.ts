// Cargos (hierarquia e permissões) e menções (@pessoa, @cargo, @todos, @online).
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import {
  ALL_PERMS,
  DEFAULT_BASE_PERMS,
  decodeRoleMentions,
  encodeRoleMentions,
  parseMentions,
  PERM,
} from '../../shared/perms.ts';
import { TERMS_VERSION, type ServerEvent } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let wsBase = '';
let close: () => void;
const open = new Set<WebSocket>();

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(new Store('', ':memory:'), { watchUpdates: false });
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

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

let seq = 0;
async function person(name = `cargo_${++seq}x`) {
  const r = await call('POST', '/auth/register', { username: name, password: 'senha-boa-123', terms: TERMS_VERSION });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json as { token: string; user: { id: string; username: string } };
}

/** Dono + n pessoas no mesmo servidor. */
async function group(n = 2) {
  const owner = await person();
  const people = [];
  for (let i = 0; i < n; i++) people.push(await person());
  const server = (await call('POST', '/servers', { name: 'Cargos' }, owner.token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, owner.token)).json;
  for (const p of people) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  const text = server.channels.find((c: any) => c.type === 'text');
  const voice = server.channels.find((c: any) => c.type === 'voice');
  return { owner, people, server, text, voice };
}

function listen(token: string) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: ServerEvent[] = [];
  const waiters: { pred: (e: ServerEvent) => boolean; resolve: (e: ServerEvent) => void }[] = [];
  ws.onmessage = (m) => {
    const e = JSON.parse(String(m.data)) as ServerEvent;
    events.push(e);
    for (const w of [...waiters]) if (w.pred(e)) (waiters.splice(waiters.indexOf(w), 1), w.resolve(e));
  };
  ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token }));
  return {
    events,
    send: (op: unknown) => ws.send(JSON.stringify(op)),
    wait<T extends ServerEvent['t']>(t: T, pred: (e: Extract<ServerEvent, { t: T }>) => boolean = () => true) {
      const hit = events.find((e) => e.t === t && pred(e as any));
      if (hit) return Promise.resolve(hit as Extract<ServerEvent, { t: T }>);
      return new Promise<Extract<ServerEvent, { t: T }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`esperei ${t}`)), 3000);
        waiters.push({ pred: (e) => e.t === t && pred(e as any), resolve: (e) => (clearTimeout(timer), resolve(e as any)) });
      });
    },
  };
}

const newRole = (serverId: string, body: object, token: string) => call('POST', `/servers/${serverId}/roles`, body, token);
const give = (serverId: string, userId: string, roleId: string, token: string) =>
  call('PUT', `/servers/${serverId}/members/${userId}/roles/${roleId}`, undefined, token);

describe('cargos', () => {
  test('servidor novo já vem com Admin; "todos" com o básico', async () => {
    const { server } = await group(0);
    assert.equal(server.basePerms, DEFAULT_BASE_PERMS);
    assert.deepEqual(
      server.roles.map((r: any) => [r.name, r.position, r.perms]),
      [['Admin', 1, PERM.admin]],
    );
  });

  test('criar, nome único e reservado; avisa todo mundo', async () => {
    const { owner, people, server } = await group(1);
    const w = listen(people[0].token);
    await w.wait('ready');
    const mod = await newRole(server.id, { name: ' Moderação ', color: '#E5484D', perms: PERM.kick }, owner.token);
    assert.equal(mod.status, 201);
    assert.equal(mod.json.name, 'Moderação');
    assert.equal(mod.json.position, 1, 'entra logo acima de "todos"');
    const upd = await w.wait('roles.update', (e) => e.roles.some((r) => r.name === 'Moderação'));
    assert.deepEqual(
      upd.roles.map((r) => r.name),
      ['Admin', 'Moderação'],
      'do mais alto para o mais baixo',
    );
    assert.equal((await newRole(server.id, { name: 'moderação' }, owner.token)).status, 409);
    assert.equal((await newRole(server.id, { name: 'Todos' }, owner.token)).status, 400);
    assert.equal((await newRole(server.id, { name: '@<>' }, owner.token)).status, 400);
    // membro comum não cria
    assert.equal((await newRole(server.id, { name: 'Eu mando' }, people[0].token)).status, 403);
  });

  test('hierarquia: quem cuida dos cargos só mexe no que está abaixo', async () => {
    const { owner, people, server } = await group(3);
    const [mod, ana, bia] = people;
    const chefe = (await newRole(server.id, { name: 'Chefia', perms: PERM.manageRoles | PERM.kick }, owner.token)).json;
    const baixo = (await newRole(server.id, { name: 'Baixo' }, owner.token)).json;
    // ordem: Admin, Chefia, Baixo  (do topo para baixo)
    await call('PATCH', `/servers/${server.id}/role-order`, { ids: [server.roles[0].id, chefe.id, baixo.id] }, owner.token);
    assert.equal((await give(server.id, mod.user.id, chefe.id, owner.token)).status, 200);

    // dá e tira o cargo de baixo de quem não tem cargo
    const given = await give(server.id, ana.user.id, baixo.id, mod.token);
    assert.equal(given.status, 200);
    assert.deepEqual(given.json.roles, [baixo.id]);
    // não dá o próprio cargo nem o de cima
    assert.equal((await give(server.id, ana.user.id, chefe.id, mod.token)).status, 403);
    assert.equal((await give(server.id, ana.user.id, server.roles[0].id, mod.token)).status, 403);
    // não edita o próprio cargo; edita o de baixo
    assert.equal((await call('PATCH', `/roles/${chefe.id}`, { name: 'Chefona' }, mod.token)).status, 403);
    assert.equal((await call('PATCH', `/roles/${baixo.id}`, { color: '#4C8DF6' }, mod.token)).json.color, '#4C8DF6');
    // não dá permissão que não tem
    assert.equal((await call('PATCH', `/roles/${baixo.id}`, { perms: PERM.ban }, mod.token)).status, 403);
    assert.equal((await call('PATCH', `/roles/${baixo.id}`, { perms: PERM.kick }, mod.token)).status, 200);
    // não mexe em quem está no mesmo nível
    await give(server.id, bia.user.id, chefe.id, owner.token);
    assert.equal((await give(server.id, bia.user.id, baixo.id, mod.token)).status, 403);
    assert.equal((await call('DELETE', `/servers/${server.id}/members/${bia.user.id}`, undefined, mod.token)).status, 403);
    // expulsa quem está abaixo
    assert.equal((await call('DELETE', `/servers/${server.id}/members/${ana.user.id}`, undefined, mod.token)).status, 200);

    // reordenar: o próprio cargo e os de cima não saem do lugar
    const nova = (await newRole(server.id, { name: 'Nova' }, mod.token)).json;
    assert.equal(
      (await call('PATCH', `/servers/${server.id}/role-order`, { ids: [chefe.id, server.roles[0].id, baixo.id, nova.id] }, mod.token)).status,
      403,
    );
    const ok = await call('PATCH', `/servers/${server.id}/role-order`, { ids: [server.roles[0].id, chefe.id, nova.id, baixo.id] }, mod.token);
    assert.equal(ok.status, 200);
    assert.deepEqual(
      ok.json.roles.map((r: any) => [r.name, r.position]),
      [
        ['Admin', 4],
        ['Chefia', 3],
        ['Nova', 2],
        ['Baixo', 1],
      ],
    );
    // apagar fecha o buraco
    assert.equal((await call('DELETE', `/roles/${nova.id}`, undefined, mod.token)).status, 200);
    const after = (await call('GET', `/me`, undefined, owner.token)).status;
    assert.equal(after, 200);
  });

  test('permissões valem de verdade: escrever, imagem, voz', async () => {
    const { owner, people, server, text, voice } = await group(1);
    const [p] = people;
    // "todos" sem escrever e sem voz
    assert.equal((await call('PATCH', `/servers/${server.id}/base-perms`, { perms: PERM.invite }, owner.token)).status, 200);
    assert.equal((await call('POST', `/channels/${text.id}/messages`, { content: 'oi' }, p.token)).status, 403);
    const w = listen(p.token);
    await w.wait('ready');
    w.send({ op: 'voice.join', channelId: voice.id });
    assert.match((await w.wait('error')).message, /salas de voz/);
    // um cargo devolve
    const fala = (await newRole(server.id, { name: 'Fala', perms: PERM.send | PERM.connect }, owner.token)).json;
    const upd = await give(server.id, p.user.id, fala.id, owner.token);
    assert.deepEqual(upd.json.roles, [fala.id]);
    assert.equal((await call('POST', `/channels/${text.id}/messages`, { content: 'agora sim' }, p.token)).status, 201);
    w.send({ op: 'voice.join', channelId: voice.id });
    await w.wait('voice.state', (e) => e.state.userId === p.user.id);
    // tirar o cargo tira a permissão
    assert.equal((await call('DELETE', `/servers/${server.id}/members/${p.user.id}/roles/${fala.id}`, undefined, owner.token)).status, 200);
    assert.equal((await call('POST', `/channels/${text.id}/messages`, { content: 'e agora?' }, p.token)).status, 403);
  });

  test('Administrador pode tudo; o app antigo vê "admin"', async () => {
    const { owner, people, server, text } = await group(2);
    const [adm, mem] = people;
    const w = listen(mem.token);
    await w.wait('ready');
    await give(server.id, adm.user.id, server.roles[0].id, owner.token);
    const upd = await w.wait('member.update', (e) => e.member.userId === adm.user.id);
    assert.equal(upd.member.role, 'admin');
    const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'oi' }, mem.token)).json;
    assert.equal((await call('DELETE', `/messages/${msg.id}`, undefined, adm.token)).status, 200);
    assert.equal((await call('POST', `/servers/${server.id}/channels`, { name: 'novo', type: 'text' }, adm.token)).status, 201);
    // mas não apaga o servidor
    assert.equal((await call('DELETE', `/servers/${server.id}`, undefined, adm.token)).status, 403);
    // cargo que deixa de ser admin: o app antigo vê "membro"
    await call('PATCH', `/roles/${server.roles[0].id}`, { perms: 0 }, owner.token);
    const back = await w.wait('member.update', (e) => e.member.userId === adm.user.id && e.member.role === 'member');
    assert.deepEqual(back.member.roles, [server.roles[0].id]);
    assert.equal((await call('POST', `/servers/${server.id}/channels`, { name: 'outro', type: 'text' }, adm.token)).status, 403);
  });

  test('o "Tornar admin" do app antigo continua funcionando', async () => {
    const { owner, people, server } = await group(1);
    const [p] = people;
    await call('DELETE', `/roles/${server.roles[0].id}`, undefined, owner.token);
    const made = await call('PATCH', `/servers/${server.id}/members/${p.user.id}`, { role: 'admin' }, owner.token);
    assert.equal(made.json.role, 'admin');
    assert.equal(made.json.roles.length, 1, 'criou um cargo Admin');
    const undone = await call('PATCH', `/servers/${server.id}/members/${p.user.id}`, { role: 'member' }, owner.token);
    assert.equal(undone.json.role, 'member');
    assert.deepEqual(undone.json.roles, []);
  });
});

describe('menções', () => {
  test('o texto entende pessoa, cargo, @todos e @online (fora de código)', () => {
    const p = parseMentions('oi @ana e @Bia.ok, chama <@&r1> e @todos! `@online` @kayan.');
    assert.deepEqual(p.roles, ['r1']);
    assert.equal(p.everyone, true);
    assert.equal(p.online, false, 'dentro de código não conta');
    assert.deepEqual(p.usernames.sort(), ['ana', 'bia.ok', 'kayan', 'kayan.'].sort());
    assert.equal(parseMentions('mail: ana@ana.com').usernames.length, 0);
    const roles = [
      { id: 'r1', name: 'Time Vermelho' },
      { id: 'r2', name: 'Time' },
    ];
    const enc = encodeRoleMentions('@Time Vermelho e @time, e @timeless', roles);
    assert.equal(enc, '<@&r1> e <@&r2>, e @timeless');
    assert.equal(decodeRoleMentions(enc, roles), '@Time Vermelho e @Time, e @timeless');
    assert.equal(encodeRoleMentions('@ana', [{ id: 'x', name: 'ana' }], ['ana']), '@ana', 'a pessoa ganha do cargo');
  });

  test('o servidor guarda quem foi chamado, conferindo quem pode', async () => {
    const { owner, people, server, text } = await group(2);
    const [ana, bia] = people;
    const fechado = (await newRole(server.id, { name: 'Fechado', mentionable: false }, owner.token)).json;
    const aberto = (await newRole(server.id, { name: 'Aberto' }, owner.token)).json;
    const send = (content: string, token: string) => call('POST', `/channels/${text.id}/messages`, { content }, token);

    const m1 = (await send(`oi @${bia.user.username} e @ninguem_aqui, <@&${aberto.id}> <@&${fechado.id}> @todos`, ana.token)).json;
    assert.deepEqual(m1.mentions.users, [bia.user.id]);
    // "todos" pode chamar todo mundo por padrão: o cargo fechado também vale
    assert.deepEqual(m1.mentions.roles, [aberto.id, fechado.id]);
    assert.equal(m1.mentions.everyone, true);
    // sem a permissão, só o cargo aberto
    await call('PATCH', `/servers/${server.id}/base-perms`, { perms: DEFAULT_BASE_PERMS & ~PERM.mentionAll }, owner.token);
    const m2 = (await send(`<@&${fechado.id}> @todos @online <@&${aberto.id}>`, ana.token)).json;
    assert.deepEqual(m2.mentions, { users: [], roles: [aberto.id], everyone: false, online: false });
    const m3 = (await send(`<@&${fechado.id}> @todos`, owner.token)).json;
    assert.equal(m3.mentions.everyone, true);
    assert.deepEqual(m3.mentions.roles, [fechado.id]);
    // sem ninguém chamado, sem campo
    assert.equal((await send('só um oi', ana.token)).json.mentions, undefined);
    // editar recalcula
    const ed = await call('PATCH', `/messages/${m2.id}`, { content: `agora @${owner.user.username}` }, ana.token);
    assert.deepEqual(ed.json.mentions.users, [owner.user.id]);
    // nome reservado não vira usuário
    assert.equal((await call('POST', '/auth/register', { username: 'todos', password: 'senha-boa-123', terms: TERMS_VERSION })).status, 409);
  });
});

test('ALL_PERMS cobre todas as permissões', () => {
  assert.equal(ALL_PERMS, (1 << Object.keys(PERM).length) - 1);
});

// Modo RPG: ligar, rolar no chat sem comando, ação que gasta energia,
// ficha e peça escondidas que o jogador não vê, descanso do grupo.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION } from '../../shared/protocol.ts';
import { parseFormula, planRoll, readChatDice, rollPlan, sheetLookup, DEFAULT_TEMPLATE, fogBits, fogEncode } from '../../shared/rpg.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';

let base = '';
let close: () => void;
const store = new Store('', ':memory:');

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const { server } = createEloServer(store, { watchUpdates: false });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  close = () => server.close();
});
after(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

const reg = async (username: string) =>
  (await call('POST', '/auth/register', { username, password: 'teste-local-1', displayName: username, terms: TERMS_VERSION })).json.token as string;

/** Um modelo do mestre com Vida, Energia e Sanidade e ações que gastam (o padrão das primeiras versões). */
const CLASSIC = {
  name: 'Clássico',
  test: '1d20+{ATR}+{BON}',
  bars: [
    { id: 'vida', name: 'Vida', color: '#d6454e', max: 20, rest: 'half' },
    { id: 'energia', name: 'Energia', color: '#e2b145', max: 10, rest: 'full' },
    { id: 'sanidade', name: 'Sanidade', color: '#8f7cf0', max: 15, rest: 'none' },
  ],
  stats: [
    { id: 'for', name: 'Força', short: 'FOR', value: 1 },
    { id: 'int', name: 'Intelecto', short: 'INT', value: 1 },
    { id: 'pre', name: 'Presença', short: 'PRE', value: 1 },
  ],
  skills: [{ id: 'luta', name: 'Luta', stat: 'for' }],
  actions: [{ id: 'focar', name: 'Focar', roll: '1d20+{INT}+{PRE}', costs: [{ bar: 'energia', amount: 3 }], note: '' }],
};

async function table(tag: string) {
  const gm = await reg(`mestre_${tag}`);
  const pl = await reg(`jogador_${tag}`);
  const srv = (await call('POST', '/servers', { name: 'Campanha', icon: null, template: 'games' }, gm)).json;
  const inv = (await call('POST', `/servers/${srv.id}/invites`, { maxUses: null, expiresInHours: null }, gm)).json;
  await call('POST', `/invites/${inv.code}/join`, {}, pl);
  const text = srv.channels.find((c: any) => c.type === 'text').id as string;
  return { gm, pl, id: srv.id as string, text };
}

describe('dados e fórmulas', () => {
  test('lê dado no começo da mensagem e só aceita nomes que existem', () => {
    const known = (n: string) => ['FOR', 'AGI'].includes(n.toUpperCase());
    assert.deepEqual(readChatDice('d20', known), { formula: 'd20', label: '' });
    assert.equal(readChatDice('2d6+3 dano de faca', known)?.label, 'dano de faca');
    assert.equal(readChatDice('1d20+FOR ataque', known)?.formula, '1d20+FOR');
    assert.equal(readChatDice('oi d20', known), null, 'dado no meio da frase não rola');
    assert.equal(readChatDice('d20s são legais', known), null);
    assert.equal(typeof planRoll(parseFormula(readChatDice('d0', known)!.formula)!, () => 0), 'string', 'd0 não rola: vira texto');
  });

  test('a conta usa os números da ficha, e vantagem guarda o maior', () => {
    const sheet = { bars: {}, stats: { for: 3 }, skills: { luta: 2 } } as any;
    const plan = planRoll(parseFormula('{ATR}d20kh1+{BON}')!, sheetLookup(DEFAULT_TEMPLATE, sheet, { ATR: 2, BON: 4 }));
    assert.notEqual(typeof plan, 'string');
    const r = rollPlan(plan as any, (s) => s);
    assert.equal(r.ask, '2d20kh1+BON');
    assert.equal(r.total, 24);
    assert.equal(r.crit, 'hi');
    assert.equal(r.groups[0]!.kept.filter(Boolean).length, 1);
  });

  test('a névoa vai e volta do texto', () => {
    const bits = new Uint8Array(20);
    bits[0] = 0b1010_0101;
    bits[19] = 0xff;
    assert.deepEqual([...fogBits(fogEncode(bits), 160)], [...bits]);
  });
});

describe('modo RPG no servidor', () => {
  test('só quem manda no servidor liga; ligar cria a mesa e muda o servidor de todo mundo', async () => {
    const t = await table('liga');
    assert.equal((await call('PUT', `/servers/${t.id}/rpg`, { on: true }, t.pl)).status, 403);
    assert.equal((await call('GET', `/servers/${t.id}/rpg`, undefined, t.gm)).status, 400, 'desligado: nada de fichas');
    const on = await call('PUT', `/servers/${t.id}/rpg`, { on: true, title: 'A Casa da Colina' }, t.gm);
    assert.equal(on.status, 200);
    assert.equal(on.json.rpg.on, true);
    assert.equal(on.json.rpg.title, 'A Casa da Colina');
    assert.ok(on.json.rpg.scene, 'a primeira cena já vem pronta');
    const seen = await call('GET', `/servers/${t.id}/rpg`, undefined, t.pl);
    assert.equal(seen.status, 200);
    assert.equal(seen.json.scenes.length, 1);
    // modelo com fórmula quebrada não entra
    const bad = { ...DEFAULT_TEMPLATE, actions: [{ id: 'x', name: 'Quebrado', roll: '1d20+{NADA}', costs: [], note: '' }] };
    assert.equal((await call('PUT', `/servers/${t.id}/rpg`, { template: bad }, t.gm)).status, 400);
  });

  test('d20 no chat vira rolagem; fora do modo RPG continua texto', async () => {
    const t = await table('chat');
    const plain = await call('POST', `/channels/${t.text}/messages`, { content: 'd20' }, t.pl);
    assert.equal(plain.json.roll ?? null, null);
    await call('PUT', `/servers/${t.id}/rpg`, { on: true }, t.gm);
    const sheet = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Elena' }, t.pl)).json;
    await call('PATCH', `/rpg/sheets/${sheet.id}`, { stats: { for: 4 } }, t.pl);
    const msg = await call('POST', `/channels/${t.text}/messages`, { content: '1d20+FOR ataque' }, t.pl);
    assert.equal(msg.status, 201);
    assert.equal(msg.json.roll.kind, 'rpg');
    assert.equal(msg.json.roll.who, 'Elena');
    assert.equal(msg.json.roll.label, 'ataque');
    assert.deepEqual(msg.json.roll.mods, [{ label: 'FOR', value: 4 }]);
    assert.ok(msg.json.roll.total >= 5 && msg.json.roll.total <= 24);
    assert.match(msg.json.content, /Elena · ataque: \d+/);
    const talk = await call('POST', `/channels/${t.text}/messages`, { content: 'vou rolar um d20 agora' }, t.pl);
    assert.equal(talk.json.roll ?? null, null, 'conversa normal não rola');
  });

  test('ação gasta energia; sem energia, não rola e não gasta', async () => {
    const t = await table('gasta');
    assert.equal((await call('PUT', `/servers/${t.id}/rpg`, { on: true, template: CLASSIC }, t.gm)).status, 200);
    const sheet = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Davi' }, t.pl)).json;
    assert.deepEqual(sheet.bars.energia, { cur: 10, max: 10 });
    const used = await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: sheet.id, what: { kind: 'action', id: 'focar' }, channelId: t.text }, t.pl);
    assert.equal(used.status, 200);
    assert.deepEqual(used.json.roll.spent, [{ name: 'Energia', color: '#e2b145', amount: 3, left: 7 }]);
    assert.equal(used.json.message.channelId, t.text);
    assert.equal(store.rpgSheet(sheet.id)!.bars.energia!.cur, 7);

    await call('POST', `/rpg/sheets/${sheet.id}/bar`, { bar: 'energia', cur: 2 }, t.pl);
    const no = await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: sheet.id, what: { kind: 'action', id: 'focar' }, channelId: t.text }, t.pl);
    assert.equal(no.status, 400);
    assert.equal(no.json.error, 'not_enough');
    assert.equal(store.rpgSheet(sheet.id)!.bars.energia!.cur, 2, 'não gastou');

    // barra não passa do máximo nem fica negativa
    assert.equal((await call('POST', `/rpg/sheets/${sheet.id}/bar`, { bar: 'vida', delta: -99 }, t.pl)).json.bars.vida.cur, 0);
    assert.equal((await call('POST', `/rpg/sheets/${sheet.id}/bar`, { bar: 'vida', delta: 99 }, t.pl)).json.bars.vida.cur, 20);

    // o mestre manda o grupo descansar: energia cheia, vida volta metade, sanidade não volta
    await call('POST', `/rpg/sheets/${sheet.id}/bar`, { bar: 'vida', cur: 4 }, t.gm);
    await call('POST', `/rpg/sheets/${sheet.id}/bar`, { bar: 'sanidade', cur: 5 }, t.gm);
    assert.equal((await call('POST', `/servers/${t.id}/rpg/rest`, { sheetIds: null }, t.pl)).status, 403);
    assert.equal((await call('POST', `/servers/${t.id}/rpg/rest`, { sheetIds: null }, t.gm)).status, 200);
    const after = store.rpgSheet(sheet.id)!;
    assert.equal(after.bars.energia!.cur, 10);
    assert.equal(after.bars.vida!.cur, 14);
    assert.equal(after.bars.sanidade!.cur, 5);
  });

  test('o modelo padrão é o da ficha do Energia, com os campos de texto do topo', async () => {
    const t = await table('topo');
    await call('PUT', `/servers/${t.id}/rpg`, { on: true }, t.gm);
    const sheet = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Hangel', info: { classe: 'Combatente Ofensivo' } }, t.pl)).json;
    assert.deepEqual(Object.keys(sheet.bars), ['vida', 'energia', 'estamina']);
    assert.equal(Object.keys(sheet.skills).length, 34);
    assert.equal(sheet.stats.ener, 1);
    assert.equal(sheet.info.classe, 'Combatente Ofensivo');
    // muda um campo sem apagar os outros
    const next = (await call('PATCH', `/rpg/sheets/${sheet.id}`, { info: { origem: 'Ninja' } }, t.pl)).json;
    assert.deepEqual(next.info, { classe: 'Combatente Ofensivo', origem: 'Ninja' });
    const long = await call('PATCH', `/rpg/sheets/${sheet.id}`, { info: { origem: 'x'.repeat(61) } }, t.pl);
    assert.equal(long.status, 400);
    // a perícia usa o atributo do grupo dela
    const r = await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: sheet.id, what: { kind: 'skill', id: 'furtividade' }, channelId: t.text }, t.pl);
    assert.equal(r.status, 200);
    assert.match(r.json.roll.ask, /AGI/);
  });

  test('ficha travada e ficha dos outros: o jogador não mexe', async () => {
    const t = await table('trava');
    await call('PUT', `/servers/${t.id}/rpg`, { on: true }, t.gm);
    const mine = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Rui' }, t.pl)).json;
    const npc = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Vulto', ownerId: null }, t.gm)).json;
    assert.equal((await call('PATCH', `/rpg/sheets/${npc.id}`, { name: 'meu' }, t.pl)).status, 403);
    assert.equal((await call('PATCH', `/rpg/sheets/${mine.id}`, { hidden: true }, t.pl)).json.hidden, false, 'só o mestre esconde');
    await call('PATCH', `/rpg/sheets/${mine.id}`, { locked: true }, t.gm);
    assert.equal((await call('PATCH', `/rpg/sheets/${mine.id}`, { stats: { for: 9 } }, t.pl)).status, 403);
    // travada, mas ainda dá para usar as ações dela
    const act = await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: mine.id, what: { kind: 'skill', id: 'luta' }, channelId: t.text }, t.pl);
    assert.equal(act.status, 200);
    assert.equal(act.json.roll.label, 'Luta');
    assert.equal(act.json.roll.ask, '1d20+FOR', 'o teste mostra o atributo, e bônus zero some');
    assert.deepEqual(act.json.roll.mods, [{ label: 'FOR', value: 1 }]);
    await call('PATCH', `/rpg/sheets/${mine.id}`, { locked: false }, t.gm);
    await call('PATCH', `/rpg/sheets/${mine.id}`, { skills: { luta: 2 } }, t.pl);
    const trained = await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: mine.id, what: { kind: 'skill', id: 'luta' }, channelId: t.text }, t.pl);
    assert.equal(trained.json.roll.ask, '1d20+FOR+bônus');
    assert.deepEqual(trained.json.roll.mods, [{ label: 'FOR', value: 1 }, { label: 'Luta', value: 2 }]);
    // jogador não rola escondido nem com a ficha dos outros
    assert.equal((await call('POST', `/servers/${t.id}/rpg/roll`, { sheetId: npc.id, what: { kind: 'stat', id: 'for' } }, t.pl)).status, 403);
    assert.equal((await call('POST', `/servers/${t.id}/rpg/roll`, { what: { kind: 'formula', formula: 'd20', label: '' }, secret: true }, t.pl)).status, 403);
    const secret = await call('POST', `/servers/${t.id}/rpg/roll`, { what: { kind: 'formula', formula: '3d6', label: 'segredo' }, secret: true }, t.gm);
    assert.equal(secret.status, 200);
    assert.equal(secret.json.message, null);
  });

  test('ficha e peça escondidas somem para o jogador', async () => {
    const t = await table('esconde');
    const cfg = (await call('PUT', `/servers/${t.id}/rpg`, { on: true }, t.gm)).json.rpg;
    const boss = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'A Coisa', ownerId: null, hidden: true }, t.gm)).json;
    const hero = (await call('POST', `/servers/${t.id}/rpg/sheets`, { name: 'Lia' }, t.pl)).json;
    const list = (await call('GET', `/servers/${t.id}/rpg`, undefined, t.pl)).json;
    assert.deepEqual(list.sheets.map((s: any) => s.name), ['Lia']);
    assert.equal((await call('PATCH', `/rpg/sheets/${boss.id}`, { name: 'x' }, t.pl)).status, 404);

    const scene = cfg.scene as string;
    const hidden = await call('POST', `/rpg/scenes/${scene}/tokens`, { sheetId: boss.id, hidden: true }, t.gm);
    assert.equal(hidden.status, 201);
    assert.equal((await call('POST', `/rpg/scenes/${scene}/tokens`, { sheetId: boss.id }, t.pl)).status, 404);
    const own = await call('POST', `/rpg/scenes/${scene}/tokens`, { sheetId: hero.id }, t.pl);
    assert.equal(own.status, 201);
    assert.equal((await call('POST', `/rpg/scenes/${scene}/tokens`, { sheetId: hero.id }, t.pl)).status, 400, 'uma peça por ficha');
    const seen = (await call('GET', `/servers/${t.id}/rpg`, undefined, t.pl)).json.scenes[0];
    assert.deepEqual(seen.tokens.map((x: any) => x.name), ['Lia']);

    // anda com a própria peça (casa inteira, dentro da grade), não com a dos outros
    const moved = await call('PATCH', `/rpg/scenes/${scene}/tokens/${own.json.id}`, { x: 3.3, y: 999 }, t.pl);
    assert.equal(moved.status, 400, 'fora da faixa aceita');
    const ok = await call('PATCH', `/rpg/scenes/${scene}/tokens/${own.json.id}`, { x: 3.3, y: 2 }, t.pl);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.x, 3.5);
    assert.equal((await call('PATCH', `/rpg/scenes/${scene}/tokens/${own.json.id}`, { size: 3 }, t.pl)).status, 403, 'jogador só anda');
    assert.equal((await call('PATCH', `/rpg/scenes/${scene}/tokens/${hidden.json.id}`, { x: 1 }, t.pl)).status, 404);

    // cena nova fica com o mestre até ir para a mesa
    const next = (await call('POST', `/servers/${t.id}/rpg/scenes`, { name: 'Porão' }, t.gm)).json;
    assert.equal((await call('GET', `/servers/${t.id}/rpg`, undefined, t.pl)).json.scenes.length, 1);
    await call('PUT', `/servers/${t.id}/rpg/scene`, { sceneId: next.id }, t.gm);
    assert.deepEqual((await call('GET', `/servers/${t.id}/rpg`, undefined, t.pl)).json.scenes.map((s: any) => s.name), ['Porão']);
  });
});

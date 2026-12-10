// Fixados: cada pessoa arrasta os seus para a ordem que quiser; fixar um
// canal depois continua pondo ele no fim.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { TERMS_VERSION } from '../../shared/protocol.ts';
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

describe('ordem dos fixados', () => {
  test('arrastar muda a ordem, só para quem arrastou; fixar de novo vai para o fim', async () => {
    const reg = async (username: string) =>
      (await call('POST', '/auth/register', { username, password: 'teste-local-1', displayName: username, terms: TERMS_VERSION })).json.token as string;
    const ana = await reg('ana_pins');
    const bia = await reg('bia_pins');
    const srv = (await call('POST', '/servers', { name: 'Fixos', icon: null, template: 'games' }, ana)).json;
    const inv = (await call('POST', `/servers/${srv.id}/invites`, { maxUses: null, expiresInHours: null }, ana)).json;
    await call('POST', `/invites/${inv.code}/join`, {}, bia);
    const [a, b, c, d] = srv.channels.map((ch: any) => ch.id);
    for (const id of [a, b, c]) await call('PUT', `/pins/${id}`, undefined, ana);
    for (const id of [a, b]) await call('PUT', `/pins/${id}`, undefined, bia);

    const moved = await call('PUT', '/pins', { ids: [c, a, b] }, ana);
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.json.pins, [c, a, b]);
    assert.deepEqual(store.pinsOf(store.userByUsername('bia_pins')!.id), [a, b], 'a ordem da outra pessoa não muda');

    // id que não é fixado é ignorado; faltando algum, ele fica no fim
    assert.deepEqual((await call('PUT', '/pins', { ids: ['nada', b, c] }, ana)).json.pins, [b, c, a]);
    // fixar outro canal depois: vai para o fim
    assert.deepEqual((await call('PUT', `/pins/${d}`, undefined, ana)).json.pins, [b, c, a, d]);
    assert.equal((await call('PUT', '/pins', { ids: 'x' }, ana)).status, 400);
  });
});

// Responder mensagem e pular até uma mensagem antiga.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { LIMITS, TERMS_VERSION, type Message } from '../../shared/protocol.ts';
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

let seq = 0;
async function group(n = 2) {
  const people: { token: string; user: { id: string; username: string } }[] = [];
  for (let i = 0; i < n; i++) {
    people.push((await call('POST', '/auth/register', { username: `resposta_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json);
  }
  const server = (await call('POST', '/servers', { name: 'Respostas' }, people[0].token)).json;
  const invite = (await call('POST', `/servers/${server.id}/invites`, {}, people[0].token)).json;
  for (const p of people.slice(1)) await call('POST', `/invites/${invite.code}/join`, {}, p.token);
  return { people, server, text: server.channels.find((c: any) => c.type === 'text').id as string };
}

test('responder: leva o começo da original, avisa quem escreveu e acompanha edição e exclusão', async () => {
  const { people: [a, b], server, text } = await group();
  const say = (who: typeof a, body: object, ch = text) => call('POST', `/channels/${ch}/messages`, body, who.token);
  const first = (await say(a, { content: `${'bora jogar '.repeat(30)}` })).json as Message;
  const r = (await say(b, { content: 'bora!', replyTo: first.id })).json as Message;
  assert.equal(r.reply?.id, first.id);
  assert.equal(r.reply?.authorId, a.user.id);
  assert.equal(r.reply?.text.length, LIMITS.replySnippet);
  assert.equal(r.reply?.ping, true);
  assert.deepEqual(r.mentions?.users, [a.user.id]);

  // editar a resposta não perde nem o aviso nem a original
  const edited = (await call('PATCH', `/messages/${r.id}`, { content: 'bora sim' }, b.token)).json as Message;
  assert.equal(edited.reply?.id, first.id);
  assert.deepEqual(edited.mentions?.users, [a.user.id]);

  // sem aviso, e responder a si mesmo: ninguém é marcado
  assert.equal((await say(b, { content: 'quieto', replyTo: first.id, replyPing: false })).json.mentions, undefined);
  const self = (await say(a, { content: 'eu de novo', replyTo: first.id })).json as Message;
  assert.equal(self.mentions, undefined);
  assert.equal(self.reply?.ping, undefined);

  // a original muda ou some: a resposta mostra como está agora
  await call('PATCH', `/messages/${first.id}`, { content: 'mudei' }, a.token);
  const list = async () => ((await call('GET', `/channels/${text}/messages`, undefined, b.token)).json.messages as Message[]).find((m) => m.id === r.id)!;
  assert.equal((await list()).reply?.text, 'mudei');
  await call('DELETE', `/messages/${first.id}`, undefined, a.token);
  assert.deepEqual((await list()).reply, { id: first.id, authorId: null, text: '', ping: true });
  assert.equal((await say(b, { content: 'tarde demais', replyTo: first.id })).status, 404);

  // só dentro da mesma conversa
  const other = (await call('POST', `/servers/${server.id}/channels`, { name: 'outro', type: 'text' }, a.token)).json;
  assert.equal((await say(b, { content: 'x', replyTo: r.id }, other.id)).status, 404);
});

test('responder no privado e com GIF', async () => {
  const { people: [a, b] } = await group();
  const dm = (await call('POST', '/dms', { userId: b.user.id }, a.token)).json;
  const gif = { url: 'https://static.klipy.com/ii/a/b/c.gif', width: 200, height: 100, title: 'oi' };
  const first = (await call('POST', `/dms/${dm.id}/messages`, { gif }, a.token)).json as Message;
  const r = (await call('POST', `/dms/${dm.id}/messages`, { gif, replyTo: first.id }, b.token)).json as Message;
  assert.equal(r.gif?.url, gif.url);
  assert.deepEqual(r.reply, { id: first.id, authorId: a.user.id, text: '', kind: 'gif' });
});

test('pular até uma mensagem: pedaço em volta dela, e dali para os dois lados', async () => {
  const { people: [a], text } = await group(1);
  const ids: string[] = [];
  for (let i = 0; i < 30; i++) ids.push((await call('POST', `/channels/${text}/messages`, { content: `m${i}` }, a.token)).json.id);
  const page = async (q: string) => (await call('GET', `/channels/${text}/messages?${q}`, undefined, a.token)).json as { messages: Message[]; hasMore: boolean; hasNewer: boolean };
  const span = (p: { messages: Message[] }) => [p.messages[0]?.content, p.messages.at(-1)?.content, p.messages.length];

  const mid = await page(`around=${ids[15]}&limit=10`);
  assert.deepEqual(span(mid), ['m11', 'm20', 10]);
  assert.ok(mid.hasMore && mid.hasNewer);
  const next = await page(`after=${ids[20]}&limit=5`);
  assert.deepEqual([...span(next), next.hasNewer], ['m21', 'm25', 5, true]);
  const last = await page(`after=${ids[25]}&limit=10`);
  assert.deepEqual([...span(last), last.hasNewer], ['m26', 'm29', 4, false]);
  const prev = await page(`before=${ids[11]}&limit=11`);
  assert.deepEqual([...span(prev), prev.hasMore], ['m0', 'm10', 11, false]);
  const end = await page('limit=30');
  assert.deepEqual([...span(end), end.hasMore, end.hasNewer], ['m0', 'm29', 30, false, false]);
  const tail = await page(`around=${ids[29]}&limit=10`);
  assert.deepEqual([...span(tail), tail.hasNewer], ['m25', 'm29', 5, false]);

  await call('DELETE', `/messages/${ids[15]}`, undefined, a.token);
  assert.equal((await call('GET', `/channels/${text}/messages?around=${ids[15]}`, undefined, a.token)).status, 404);
});

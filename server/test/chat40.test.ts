// Conversa da 4.0: reações nas mensagens (canal e privado).
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { LIMITS, TERMS_VERSION } from '../../shared/protocol.ts';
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
  const text = await res.text();
  return { status: res.status, json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as any };
}
let seq = 0;
const person = async () =>
  (await call('POST', '/auth/register', { username: `conversa_${++seq}x`, password: 'senha-boa-123', terms: TERMS_VERSION })).json as { token: string; user: { id: string } };

/** Dona com um servidor, mais uma pessoa que entrou pelo convite. */
async function group() {
  const dona = await person();
  const ana = await person();
  const server = (await call('POST', '/servers', { name: 'Conversa' }, dona.token)).json;
  const code = (await call('POST', `/servers/${server.id}/invites`, { maxUses: null, expiresInHours: null }, dona.token)).json.code;
  await call('POST', `/invites/${code}/join`, {}, ana.token);
  const text = server.channels.find((c: any) => c.type === 'text');
  return { dona, ana, server, text };
}

const react = (id: string, emoji: string, token: string, on = true) => call(on ? 'PUT' : 'DELETE', `/messages/${id}/reactions/${encodeURIComponent(emoji)}`, undefined, token);

test('reações: emojis em ordem, quem reagiu, tirar a minha e o limite', async () => {
  const { dona, ana, text } = await group();
  const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'bora jogar?' }, dona.token)).json;

  let r = await react(msg.id, '🔥', ana.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.reactions, [{ emoji: '🔥', users: [ana.user.id] }]);
  await react(msg.id, '👍🏽', dona.token);
  r = await react(msg.id, '🔥', dona.token);
  assert.deepEqual(r.json.reactions, [
    { emoji: '🔥', users: [ana.user.id, dona.user.id] },
    { emoji: '👍🏽', users: [dona.user.id] },
  ]);
  // reagir de novo com o mesmo não duplica
  r = await react(msg.id, '🔥', ana.token);
  assert.equal(r.json.reactions[0].users.length, 2);
  // a lista do canal já vem com as reações
  const page = (await call('GET', `/channels/${text.id}/messages`, undefined, ana.token)).json;
  assert.deepEqual(page.messages.find((m: any) => m.id === msg.id).reactions[1], { emoji: '👍🏽', users: [dona.user.id] });

  // tirar a minha: o emoji some quando ninguém mais tem
  r = await react(msg.id, '👍🏽', dona.token, false);
  assert.deepEqual(r.json.reactions, [{ emoji: '🔥', users: [ana.user.id, dona.user.id] }]);

  // texto, número solto e coisa comprida não são reação
  for (const bad of ['oi', '1', '🔥 fogo', '🔥'.repeat(20)]) assert.equal((await react(msg.id, bad, ana.token)).status, 400, bad);
  // bandeira e teclado numérico são
  assert.equal((await react(msg.id, '🇧🇷', ana.token)).status, 200);
  assert.equal((await react(msg.id, '1️⃣', ana.token)).status, 200);

  // no máximo N emojis diferentes; com um que já está lá, continua podendo
  const faces = ['😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊', '😋', '😎', '😍', '😘', '🥰', '😗', '😙', '😚', '🙂', '🤗'];
  for (const f of faces) await react(msg.id, f, dona.token);
  const full = (await call('GET', `/channels/${text.id}/messages`, undefined, ana.token)).json.messages.find((m: any) => m.id === msg.id);
  assert.equal(full.reactions.length, LIMITS.reactionsPerMessage);
  assert.equal((await react(msg.id, '🤯', ana.token)).status, 400);
  assert.equal((await react(msg.id, '🔥', ana.token, false)).status, 200);
  assert.equal((await react(msg.id, '🔥', ana.token)).status, 200);

  // apagou a mensagem: as reações vão junto
  await call('DELETE', `/messages/${msg.id}`, undefined, dona.token);
  assert.equal(store.react(msg.id, ana.user.id, '🔥', false), true);
  assert.equal((await react(msg.id, '🔥', ana.token)).status, 404);
});

test('reações: quem não vê o canal não reage; no privado vale para os dois', async () => {
  const { dona, ana, text } = await group();
  const msg = (await call('POST', `/channels/${text.id}/messages`, { content: 'oi' }, dona.token)).json;
  const fora = await person();
  assert.equal((await react(msg.id, '👍', fora.token)).status, 404, 'nem sabe que o canal existe');
  assert.equal((await react(msg.id, '👍', 'token-que-nao-existe')).status, 401);

  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  const pm = (await call('POST', `/dms/${dm.id}/messages`, { content: 'só nós' }, dona.token)).json;
  const r = await react(pm.id, '❤️', ana.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.reactions, [{ emoji: '❤️', users: [ana.user.id] }]);
  assert.equal((await react(pm.id, '❤️', fora.token)).status, 404);
  const page = (await call('GET', `/dms/${dm.id}/messages`, undefined, dona.token)).json;
  assert.equal(page.messages.at(-1).reactions[0].emoji, '❤️');
});

const find = (where: string, query: Record<string, string>, token: string) => call('GET', `${where}/search?${new URLSearchParams(query)}`, undefined, token);

test('busca: sem acento, pedaço de palavra, filtros e só o que a pessoa enxerga', async () => {
  const { dona, ana, server, text } = await group();
  const post = (content: string, token = dona.token, channel = text.id) => call('POST', `/channels/${channel}/messages`, { content }, token).then((r) => r.json);
  const a = await post('Você vai jogar hoje à noite?');
  const b = await post('vou jogar sim, depois da janta', ana.token);
  await post('nada a ver com o assunto');
  const link = await post('olha isso https://exemplo.com/jogo', ana.token);
  // canal fechado só para um cargo que a Ana não tem
  const role = (await call('POST', `/servers/${server.id}/roles`, { name: 'mods' }, dona.token)).json;
  const closed = (await call('POST', `/servers/${server.id}/channels`, { name: 'mods', type: 'text', roles: [role.id] }, dona.token)).json;
  await post('segredo do jogo', dona.token, closed.id);

  const where = `/servers/${server.id}`;
  let r = await find(where, { q: 'voce' }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [a.id], 'sem acento acha com acento');
  r = await find(where, { q: 'jog' }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [link.id, b.id, a.id], 'pedaço da palavra, mais nova primeiro');
  assert.equal(r.json.total, 3);
  r = await find(where, { q: 'jog' }, dona.token);
  assert.equal(r.json.total, 4, 'quem vê o canal fechado acha lá também');
  r = await find(where, { q: 'jogar', from: ana.user.id }, dona.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [b.id]);
  r = await find(where, { has: 'link' }, dona.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [link.id]);
  r = await find(where, { q: 'jog', limit: '2' }, ana.token);
  assert.equal(r.json.hasMore, true);
  r = await find(where, { q: 'jog', limit: '2', before: r.json.messages[1].id }, ana.token);
  assert.deepEqual(r.json.messages.map((m: any) => m.id), [a.id]);
  // aspas e símbolos não quebram a busca
  assert.equal((await find(where, { q: '"jog* OR (' }, ana.token)).status, 200);
  assert.equal((await find(where, { q: '   ' }, ana.token)).status, 400);

  // editou: a busca acompanha; apagou: some
  await call('PATCH', `/messages/${a.id}`, { content: 'mudei de ideia, futebol' }, dona.token);
  assert.equal((await find(where, { q: 'voce' }, ana.token)).json.total, 0);
  assert.equal((await find(where, { q: 'futebol' }, ana.token)).json.total, 1);
  await call('DELETE', `/messages/${b.id}`, undefined, ana.token);
  assert.equal((await find(where, { q: 'janta' }, ana.token)).json.total, 0);

  // quem não é do servidor não busca
  const fora = await person();
  assert.equal((await find(where, { q: 'jogo' }, fora.token)).status, 404);

  // no privado: só a conversa dos dois
  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  await call('POST', `/dms/${dm.id}/messages`, { content: 'combinado então, até amanhã' }, ana.token);
  r = await find(`/dms/${dm.id}`, { q: 'amanha' }, dona.token);
  assert.equal(r.json.total, 1);
  assert.equal((await find(`/dms/${dm.id}`, { q: 'amanha' }, fora.token)).status, 404);
});

test('recado de voz: formatos de áudio, duração, forma da onda e a resposta', async () => {
  const { dona, ana, text } = await group();
  const up = (bytes: Uint8Array, query: string, token = ana.token) =>
    fetch(`${base}/uploads/voice?${query}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: bytes as unknown as BodyInit }).then(
      async (r) => ({ status: r.status, json: (await r.json()) as any }),
    );
  const webm = new Uint8Array(400).fill(7);
  webm.set([0x1a, 0x45, 0xdf, 0xa3]);
  const peaks = Buffer.from(Array.from({ length: 60 }, (_, i) => i * 4)).toString('base64');
  let r = await up(webm, `secs=12.34&peaks=${encodeURIComponent(peaks)}`);
  assert.equal(r.status, 201);
  assert.equal(r.json.mime, 'audio/webm');
  assert.equal(r.json.seconds, 12.3);
  assert.equal(Buffer.from(r.json.peaks, 'base64').length, LIMITS.voicePeaks, 'no máximo uma barrinha por byte');
  const note = r.json;

  // MP4 do iPhone também vale; imagem, texto e duração fora do limite não
  const mp4 = new Uint8Array(400);
  mp4.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]);
  assert.equal((await up(mp4, 'secs=3')).json.mime, 'audio/mp4');
  assert.equal((await up(new TextEncoder().encode('isso não é áudio nenhum'), 'secs=3')).status, 400);
  assert.equal((await up(webm, `secs=${LIMITS.voiceSeconds + 5}`)).status, 400);
  assert.equal((await up(webm, 'secs=0')).status, 400);

  // vira mensagem como as imagens, e quem responde vê "recado de voz"
  const msg = (await call('POST', `/channels/${text.id}/messages`, { content: '', attachments: [note.id] }, ana.token)).json;
  assert.equal(msg.attachments[0].seconds, 12.3);
  const reply = (await call('POST', `/channels/${text.id}/messages`, { content: 'que voz linda', replyTo: msg.id }, dona.token)).json;
  assert.equal(reply.reply.kind, 'voice');
  // e a busca acha pelo filtro
  const found = (await call('GET', `/servers/${text.serverId}/search?has=voice`, undefined, dona.token)).json;
  assert.deepEqual(found.messages.map((m: any) => m.id), [msg.id]);
});

test('fixadas: quem pode, a lista, o limite, apagar tira junto e na conversa privada', async () => {
  const { dona, ana, text } = await group();
  const pin = (id: string, token: string, on = true) => call(on ? 'PUT' : 'DELETE', `/messages/${id}/pin`, undefined, token);
  const a = (await call('POST', `/channels/${text.id}/messages`, { content: 'regras: sem spoiler' }, dona.token)).json;
  const b = (await call('POST', `/channels/${text.id}/messages`, { content: 'sexta 21h' }, ana.token)).json;

  // membro sem cargo não fixa; a dona fixa
  assert.equal((await pin(a.id, ana.token)).status, 403);
  let r = await pin(a.id, dona.token);
  assert.equal(r.status, 200);
  assert.equal(r.json.pinned.by, dona.user.id);
  await pin(b.id, dona.token);
  assert.equal((await pin(b.id, dona.token)).status, 200, 'fixar de novo não muda nada');
  // a lista vem da fixada por último para a primeira, e todo mundo vê
  let list = (await call('GET', `/channels/${text.id}/pins`, undefined, ana.token)).json;
  assert.deepEqual(list.map((m: any) => m.id), [b.id, a.id]);
  // a mensagem já chega marcada no histórico
  const page = (await call('GET', `/channels/${text.id}/messages`, undefined, ana.token)).json;
  assert.ok(page.messages.find((m: any) => m.id === a.id).pinned);

  // desafixar e apagar tiram da lista
  await pin(a.id, dona.token, false);
  await call('DELETE', `/messages/${b.id}`, undefined, ana.token);
  list = (await call('GET', `/channels/${text.id}/pins`, undefined, dona.token)).json;
  assert.deepEqual(list, []);

  // limite por canal
  for (let i = 0; i < LIMITS.pinsPerChannel; i++) {
    const m = (await call('POST', `/channels/${text.id}/messages`, { content: `n${i}` }, dona.token)).json;
    assert.equal((await pin(m.id, dona.token)).status, 200);
  }
  const extra = (await call('POST', `/channels/${text.id}/messages`, { content: 'uma a mais' }, dona.token)).json;
  assert.equal((await pin(extra.id, dona.token)).status, 400);

  // quem não está no servidor não vê
  const fora = await person();
  assert.equal((await call('GET', `/channels/${text.id}/pins`, undefined, fora.token)).status, 404);

  // privado: os dois fixam
  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  const d = (await call('POST', `/dms/${dm.id}/messages`, { content: 'endereço da festa' }, dona.token)).json;
  assert.equal((await pin(d.id, ana.token)).status, 200);
  assert.deepEqual((await call('GET', `/dms/${dm.id}/pins`, undefined, dona.token)).json.map((m: any) => m.id), [d.id]);
  assert.equal((await call('GET', `/dms/${dm.id}/pins`, undefined, fora.token)).status, 404);
});

test('enquetes: criar, votar, trocar o voto, várias opções, encerrar e prazo', async () => {
  const { dona, ana, text } = await group();
  const make = (body: any, token = dona.token) => call('POST', `/channels/${text.id}/polls`, body, token);
  const vote = (id: string, options: number[], token: string) => call('PUT', `/messages/${id}/vote`, { options }, token);

  // regras do que dá para criar
  assert.equal((await make({ question: 'jogo?', options: ['lol'] })).status, 400, 'uma opção só');
  assert.equal((await make({ question: 'jogo?', options: ['lol', 'LOL'] })).status, 400, 'repetida');
  assert.equal((await make({ question: '', options: ['a', 'b'] })).status, 400, 'sem pergunta');
  assert.equal((await make({ question: 'x', options: Array.from({ length: 11 }, (_, i) => `o${i}`) })).status, 400, 'opções demais');

  const r = await make({ question: 'Que jogo hoje?', options: ['Valorant', ' ', 'Minecraft', 'LoL'], hours: 1 });
  assert.equal(r.status, 201);
  const poll = r.json;
  assert.equal(poll.content, '📊 Que jogo hoje?');
  assert.deepEqual(
    poll.poll.options.map((o: any) => o.text),
    ['Valorant', 'Minecraft', 'LoL'],
    'opção vazia sai',
  );
  assert.equal(poll.poll.multi, false);
  assert.ok(poll.poll.closesAt > Date.now());

  // votar, trocar o voto, tirar
  let v = await vote(poll.id, [1], ana.token);
  assert.deepEqual(v.json.poll.options[1].votes, [ana.user.id]);
  await vote(poll.id, [1], dona.token);
  v = await vote(poll.id, [2], ana.token);
  assert.deepEqual(v.json.poll.options.map((o: any) => o.votes.length), [0, 1, 1]);
  assert.equal((await vote(poll.id, [0, 1], ana.token)).status, 400, 'uma só');
  assert.equal((await vote(poll.id, [7], ana.token)).status, 400, 'opção que não existe');
  v = await vote(poll.id, [], ana.token);
  assert.deepEqual(v.json.poll.options[2].votes, []);
  // não dá para editar enquete
  assert.equal((await call('PATCH', `/messages/${poll.id}`, { content: 'outra pergunta' }, dona.token)).status, 400);

  // encerrar: só quem criou (ou a moderação)
  assert.equal((await call('POST', `/messages/${poll.id}/poll/close`, undefined, ana.token)).status, 403);
  const closed = await call('POST', `/messages/${poll.id}/poll/close`, undefined, dona.token);
  assert.ok(closed.json.poll.closedAt);
  assert.equal((await vote(poll.id, [0], ana.token)).status, 400, 'encerrada não aceita voto');

  // várias opções e sem prazo
  const multi = (await make({ question: 'Quem vem?', options: ['sexta', 'sábado', 'domingo'], multi: true, hours: null })).json;
  assert.equal(multi.poll.closesAt, null);
  v = await vote(multi.id, [0, 2, 2], ana.token);
  assert.deepEqual(v.json.poll.options.map((o: any) => o.votes.length), [1, 0, 1]);
  // o histórico já vem com os votos
  const page = (await call('GET', `/channels/${text.id}/messages`, undefined, dona.token)).json;
  assert.deepEqual(page.messages.find((m: any) => m.id === multi.id).poll.options[2].votes, [ana.user.id]);
  // apagar a enquete leva os votos junto
  await call('DELETE', `/messages/${multi.id}`, undefined, dona.token);
  assert.equal((await vote(multi.id, [0], ana.token)).status, 404);

  // privado
  const dm = (await call('POST', '/dms', { userId: ana.user.id }, dona.token)).json;
  const d = (await call('POST', `/dms/${dm.id}/polls`, { question: 'pizza ou sushi?', options: ['pizza', 'sushi'] }, ana.token)).json;
  v = await vote(d.id, [0], dona.token);
  assert.deepEqual(v.json.poll.options[0].votes, [dona.user.id]);
  const fora = await person();
  assert.equal((await vote(d.id, [0], fora.token)).status, 404);
});

// Notificação com a Sintonia fechada: quem recebe, quando, e a cifra.
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { TERMS_VERSION } from '../../shared/protocol.ts';
import { createEloServer } from '../src/app.ts';
import { Store } from '../src/db.ts';
import { encrypt, validSub, type PushNote } from '../src/push.ts';

let base = '';
let wsBase = '';
let pushBase = '';
let store: Store;
const closers: (() => void)[] = [];
const open = new Set<WebSocket>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Um "aparelho": tem as chaves e sabe abrir o que chega. */
function device(name: string) {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  const auth = randomBytes(16);
  return {
    name,
    sub: { endpoint: `${pushBase}/${name}`, keys: { p256dh: pair.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } },
    open(body: Buffer): PushNote {
      const salt = body.subarray(0, 16);
      const from = body.subarray(21, 21 + body[20]);
      const h = (secret: Buffer, s: Buffer, info: Buffer | string, len: number) => Buffer.from(hkdfSync('sha256', secret, s, info, len));
      const ikm = h(pair.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), pair.getPublicKey(), from]), 32);
      const d = createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12));
      const sealed = body.subarray(21 + body[20]);
      d.setAuthTag(sealed.subarray(-16));
      const text = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
      assert.equal(text.at(-1), 2);
      return JSON.parse(text.subarray(0, -1).toString());
    },
  };
}
type Device = ReturnType<typeof device>;

const inbox: { path: string; headers: Record<string, any>; body: Buffer }[] = [];
let answer = 201;
/** O que chegou para este aparelho até agora (espera um pouco: o envio não segura a resposta). */
async function got(d: Device, want = 1): Promise<PushNote[]> {
  const mine = () => inbox.filter((r) => r.path === `/${d.name}`);
  const end = Date.now() + (want ? 1500 : 150);
  while (Date.now() < end && (want ? mine().length < want : true)) await sleep(10);
  return mine().map((r) => d.open(r.body));
}

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}
async function connect(token: string) {
  const ws = new WebSocket(wsBase);
  open.add(ws);
  const events: any[] = [];
  ws.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ op: 'auth', token, features: ['calls'] }));
  while (!events.some((e) => e.t === 'ready')) await sleep(5);
  return {
    events,
    send: async (op: unknown) => (ws.send(JSON.stringify(op)), sleep(40)),
    close: async () => (ws.close(), sleep(60)),
  };
}

const ana = { token: '', id: '' };
const bia = { token: '', id: '' };
let serverId = '';
let geral = '';
let dm = '';
let phone: Device;

before(async () => {
  process.env.ELO_RATE_LIMIT = 'off';
  const service = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (p) => parts.push(p));
    req.on('end', () => {
      inbox.push({ path: req.url!, headers: req.headers, body: Buffer.concat(parts) });
      res.writeHead(answer).end();
    });
  });
  await new Promise<void>((r) => service.listen(0, '127.0.0.1', r));
  pushBase = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
  store = new Store('', ':memory:');
  const { server } = createEloServer(store, { watchUpdates: false, callTimes: { ring: 600, back: 300 }, push: { hosts: [/^127\.0\.0\.1$/] } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api`;
  wsBase = `ws://127.0.0.1:${port}/ws`;
  closers.push(() => server.close(), () => service.close());

  for (const [who, username] of [[ana, 'ana'], [bia, 'bia']] as const) {
    const r = await call('POST', '/auth/register', { username, password: 'senha-de-teste', terms: TERMS_VERSION });
    who.token = r.json.token;
    who.id = r.json.user.id;
  }
  const s = (await call('POST', '/servers', { name: 'Grupo', icon: null, template: 'blank' }, ana.token)).json;
  serverId = s.id;
  geral = s.channels.find((c: any) => c.type === 'text').id;
  const code = (await call('POST', `/servers/${serverId}/invites`, {}, ana.token)).json.code;
  await call('POST', `/invites/${code}/join`, {}, bia.token);
  dm = (await call('POST', '/dms', { userId: bia.id }, ana.token)).json.id;
  phone = device('celular-da-bia');
  assert.equal((await call('PUT', '/push', phone.sub, bia.token)).status, 200);
});
after(() => {
  for (const ws of open) ws.close();
  for (const c of closers) c();
});
beforeEach(async () => {
  await sleep(60);
  inbox.length = 0;
  answer = 201;
});

const say = (content: string, extra = {}) => call('POST', `/channels/${geral}/messages`, { content, ...extra }, ana.token);
const whisper = (content: string) => call('POST', `/dms/${dm}/messages`, { content }, ana.token);

test('a cifra é a do padrão (exemplo da RFC 8291)', () => {
  const as = createECDH('prime256v1');
  as.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
  const out = encrypt(
    'When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    as,
    Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
  );
  assert.equal(
    out.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

test('só aceita os serviços de notificação dos navegadores', () => {
  const { keys } = device('x').sub;
  const ok = (endpoint: string, k = keys) => validSub({ endpoint, ...k });
  assert.ok(ok('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(ok('https://updates.push.services.mozilla.com/wpush/v2/abc'));
  assert.ok(ok('https://web.push.apple.com/abc'));
  assert.ok(ok('https://wns2-bl2p.notify.windows.com/w/?token=abc'));
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com.br/x', 'https://127.0.0.1/x', 'https://user@fcm.googleapis.com/x', 'file:///etc/passwd', 'lixo']) assert.ok(!ok(bad), bad);
  assert.ok(!ok('https://web.push.apple.com/abc', { ...keys, p256dh: Buffer.alloc(65, 4).toString('base64url') }), 'ponto fora da curva');
  assert.ok(!ok('https://web.push.apple.com/abc', { ...keys, auth: 'curto' }));
});

test('privado com tudo fechado chega cifrado, assinado e com o caminho da mensagem', async () => {
  const sent = (await whisper('bora hoje? ||é o bolo||')).json;
  const [note] = await got(phone);
  assert.equal(note.title, 'ana');
  assert.equal(note.body, 'bora hoje? ▒▒▒▒'); // surpresa não aparece na tela bloqueada
  assert.equal(note.go, `${dm}:${sent.id}`);
  assert.equal(note.tag, dm);
  const { headers, body } = inbox[0];
  assert.ok(!body.includes('bora'), 'o texto não viaja aberto');
  assert.equal(headers['content-encoding'], 'aes128gcm');
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.authorization)!;
  const [h, p, sig] = jwt.split('.');
  const pub = Buffer.from(k, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(claims.aud, pushBase);
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86_400);
  assert.equal(k, (await call('GET', '/push', undefined, bia.token)).json.key);
});

test('no canal, só quando me chamam', async () => {
  await say('conversa solta');
  assert.equal((await got(phone, 0)).length, 0);
  await say('@online alguém?'); // com tudo fechado ela não está no ar
  assert.equal((await got(phone, 0)).length, 0);
  await say('@bia olha isso');
  const [note] = await got(phone);
  assert.equal(note.title, 'ana te chamou em #geral');
  const mine = (await call('POST', `/channels/${geral}/messages`, { content: 'falei' }, bia.token)).json;
  await say('concordo', { replyTo: mine.id, replyPing: true });
  assert.equal((await got(phone, 2))[1].title, 'ana te respondeu em #geral');
});

test('com a Sintonia na frente não manda; escondida, manda', async () => {
  const pc = await connect(bia.token);
  await whisper('app antigo aberto vale como estar vendo');
  assert.equal((await got(phone, 0)).length, 0);
  await pc.send({ op: 'attention', here: false });
  await whisper('agora sim');
  assert.equal((await got(phone)).length, 1);
  await pc.send({ op: 'attention', here: true });
  await whisper('voltou');
  assert.equal((await got(phone, 1)).length, 1);
  await pc.close();
});

test('Não perturbe, pausa e bloqueio seguram', async () => {
  const pc = await connect(bia.token);
  await pc.send({ op: 'attention', here: false });
  await pc.send({ op: 'presence', status: 'dnd' });
  await whisper('dnd aberto');
  await pc.close(); // fechou em Não perturbe: continua valendo neste aparelho
  await whisper('dnd fechado');
  assert.equal((await got(phone, 0)).length, 0);
  const again = await connect(bia.token);
  await again.send({ op: 'presence', status: 'online' });
  await again.close();
  await call('PATCH', '/me/privacy', { pause: 3_600_000 }, bia.token);
  await whisper('pausada');
  assert.equal((await got(phone, 0)).length, 0);
  await call('PATCH', '/me/privacy', { pause: null }, bia.token);
  await call('PUT', `/blocks/${ana.id}`, {}, bia.token);
  await say('@bia bloqueada');
  assert.equal((await got(phone, 0)).length, 0);
  await call('DELETE', `/blocks/${ana.id}`, undefined, bia.token);
  await say('@bia de volta');
  assert.equal((await got(phone)).length, 1);
});

test('canal fechado não vaza para quem não enxerga', async () => {
  const secret = (await call('POST', `/servers/${serverId}/channels`, { name: 'planos', type: 'text', roles: [] }, ana.token)).json;
  assert.ok(secret.id);
  await call('POST', `/channels/${secret.id}/messages`, { content: '@bia segredo' }, ana.token);
  assert.equal((await got(phone, 0)).length, 0);
});

test('ligação toca no celular com a Sintonia fechada, e dá tempo de atender', async () => {
  const caller = await connect(ana.token);
  await caller.send({ op: 'voice.join', channelId: dm, call: 'ring' });
  const [ring] = await got(phone);
  assert.equal(ring.title, 'ana está te ligando');
  assert.ok(ring.until! > Date.now() && ring.go === dm);
  const opened = await connect(bia.token); // tocou na notificação
  assert.ok(opened.events.some((e) => e.t === 'ready'));
  await sleep(30);
  assert.ok(opened.events.some((e) => e.t === 'call.ring'));
  await opened.close();
  await sleep(700);
  // ninguém atendeu: o aviso de perdida entra no lugar (mesma etiqueta)
  const notes = await got(phone, 2);
  assert.equal(notes[1].tag, ring.tag);
  assert.match(notes[1].body, /perdida/);
  await caller.close();
});

test('sair da conta, trocar de conta no aparelho e endereço morto', async () => {
  // a Ana entra no mesmo aparelho: o endereço passa a ser dela
  const other = { ...phone.sub };
  await call('PUT', '/push', other, ana.token);
  assert.equal((await call('GET', '/push', undefined, bia.token)).json.on, false);
  await call('PUT', '/push', phone.sub, bia.token);
  assert.equal((await call('GET', '/push', undefined, ana.token)).json.on, false);
  answer = 410;
  await whisper('para um endereço que não existe mais');
  await got(phone);
  await sleep(50);
  assert.equal((await call('GET', '/push', undefined, bia.token)).json.on, false);
  answer = 201;
  await call('PUT', '/push', phone.sub, bia.token);
  assert.equal((await call('POST', '/push/test', {}, bia.token)).status, 200);
  assert.equal((await got(phone, 2)).at(-1)!.tag, 'teste');
  await call('POST', '/auth/logout', {}, bia.token);
  inbox.length = 0;
  await whisper('saiu da conta');
  assert.equal((await got(phone, 0)).length, 0);
});

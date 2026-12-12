// Novidades no canal: cada versão sai uma vez por canal, com o perfil do dono
// do servidor, da mais antiga para a mais nova; na primeira vez, só as mais novas.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LIMITS } from '../../shared/protocol.ts';
import { RELEASES, type Release } from '../../shared/releases.ts';
import { announceReleases, releasePost } from '../src/announce.ts';
import { Store } from '../src/db.ts';

function setup() {
  const store = new Store('', ':memory:');
  const owner = store.createUser({ username: 'dona', displayName: 'Dona', passwordHash: 'x', accent: '#FFB020' });
  const server = store.createServer(owner.id, 'Sintony', '#FFB020', null, 'blank');
  const updates = store.createChannel(server, 'updates', 'text', '');
  const voice = store.createChannel(server, 'Papo', 'voice', '');
  return { store, owner, server, updates, voice };
}

const rel = (version: string, at: number): Release => ({
  version,
  at,
  items: [{ kind: 'new', title: `Coisa da ${version}`, text: 'Texto.' }],
});

describe('novidades no canal', () => {
  test('primeira vez: as 4 mais novas, da mais antiga para a mais nova, com o perfil do dono', () => {
    const { store, owner, updates } = setup();
    const releases = ['3.6.0', '3.5.0', '3.4.0', '3.3.0', '3.2.0', '3.1.0'].map((v, i) => rel(v, 100 - i));
    const posted = announceReleases(store, { channelId: updates.id, backfill: 4, releases });
    assert.deepEqual(posted, ['3.3.0', '3.4.0', '3.5.0', '3.6.0']);
    const msgs = store.messages(updates.id, {}, 50).messages;
    assert.equal(msgs.length, 4);
    assert.ok(msgs.every((m) => m.authorId === owner.id));
    const order = [...msgs].sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => m.content.match(/Sintonia ([\d.]+)/)![1]);
    assert.deepEqual(order, ['3.3.0', '3.4.0', '3.5.0', '3.6.0']);
    assert.ok(msgs.every((m) => m.mentions && !m.mentions.everyone && !m.mentions.users.length), 'anúncio não chama ninguém');

    // subiu de novo: nada repete
    assert.deepEqual(announceReleases(store, { channelId: updates.id, backfill: 4, releases }), []);
    // versão nova: só ela
    const next = [rel('3.7.0', 200), ...releases];
    assert.deepEqual(announceReleases(store, { channelId: updates.id, backfill: 4, releases: next }), ['3.7.0']);
    assert.equal(store.messages(updates.id, {}, 50).messages.length, 5);
  });

  test('canal que não existe ou não é de texto: não posta nem quebra', () => {
    const { store, voice } = setup();
    assert.deepEqual(announceReleases(store, { channelId: 'nada', backfill: 4 }), []);
    assert.deepEqual(announceReleases(store, { channelId: voice.id, backfill: 4 }), []);
    assert.deepEqual(announceReleases(store, { channelId: '', backfill: 4 }), []);
  });

  test('o texto: usa o post detalhado ou monta com os itens, sempre dentro do limite', () => {
    const built = releasePost(rel('9.9.9', Date.parse('2026-12-10T20:00:00-03:00')));
    assert.match(built, /^\*\*Sintonia 9\.9\.9\*\* · 10 de dezembro/);
    assert.match(built, /\*\*Novo · Coisa da 9\.9\.9\*\*\nTexto\./);
    for (const r of RELEASES) {
      const text = releasePost(r);
      assert.ok(text.length <= LIMITS.messageMax, `${r.version}: ${text.length} caracteres`);
      if (r.post) assert.equal(text, r.post.trim());
    }
    assert.ok(RELEASES.slice(0, 5).every((r) => r.post), 'as últimas versões têm anúncio detalhado');
  });
});

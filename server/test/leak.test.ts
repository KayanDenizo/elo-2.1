// O juiz que diz se o que abriu o microfone foi a pessoa ou o som do PC
// (src/lib/voice/leak.ts). Só os níveis importam aqui, sem áudio nenhum.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LeakJudge } from '../../src/lib/voice/leak.ts';

const vol = (db: number) => 10 ** (db / 20);
const DT = 20;

/** Toca um trecho: raw/kept em dB. Devolve a fração do tempo em que o portão ficou barrado. */
function run(judge: LeakJudge, clock: { now: number }, ms: number, raw: number, kept: number, wants = true) {
  let held = 0;
  const steps = ms / DT;
  for (let i = 0; i < steps; i++) {
    clock.now += DT;
    if (judge.step(vol(raw), vol(kept), wants, clock.now, DT)) held++;
  }
  return held / steps;
}
/** quarto em silêncio: é daí que sai o ruído de fundo */
const room = (j: LeakJudge, c: { now: number }) => run(j, c, 1000, -65, -65, false);

test('som do PC no microfone: prova uma vez e passa a barrar', () => {
  const j = new LeakJudge();
  const c = { now: 0 };
  room(j, c);
  assert.ok(run(j, c, 1000, -35, -68) < 0.1, 'um segundo ainda não prova nada');
  run(j, c, 1500, -35, -68);
  assert.equal(j.leaking, true);
  room(j, c);
  assert.ok(run(j, c, 3000, -35, -68) > 0.95);
});

test('com vazamento provado, a voz da pessoa continua abrindo', () => {
  const j = new LeakJudge();
  const c = { now: 0 };
  room(j, c);
  run(j, c, 3000, -35, -68);
  assert.ok(run(j, c, 1000, -24, -25) < 0.1, 'só a pessoa');
  run(j, c, 1000, -35, -68);
  assert.ok(run(j, c, 1000, -23, -27) < 0.15, 'a pessoa por cima do som do PC');
});

test('fone fechado: os pedaços que o filtro come da voz não contam como vazamento', () => {
  const j = new LeakJudge();
  const c = { now: 0 };
  room(j, c);
  for (let i = 0; i < 40; i++) {
    assert.equal(run(j, c, 900, -24, -50), 0, 'nunca barra a voz');
    assert.equal(run(j, c, 1100, -24, -25), 0);
  }
  assert.equal(j.leaking, false);
});

test('ventilador ligado não esconde o vazamento', () => {
  const j = new LeakJudge();
  const c = { now: 0 };
  run(j, c, 3000, -48, -48, false);
  run(j, c, 4000, -38, -48);
  assert.equal(j.leaking, true);
});

test('barulho que não vem do PC nunca é barrado', () => {
  const j = new LeakJudge();
  const c = { now: 0 };
  room(j, c);
  assert.equal(run(j, c, 20_000, -35, -36), 0);
  assert.equal(j.leaking, false);
});

test('microfone conhecido já começa barrando, e dez minutos sem vazar zeram', () => {
  const c = { now: 5_000_000 };
  const j = new LeakJudge(true, c.now);
  room(j, c);
  assert.ok(run(j, c, 1000, -35, -68) > 0.85);
  run(j, c, 10 * 60_000 + 1000, -65, -65, false);
  assert.equal(j.leaking, false);
});

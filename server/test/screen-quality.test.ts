// A escada de resolução da transmissão (src/lib/voice/screenQuality.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ScreenLadder } from '../../src/lib/voice/screenQuality.ts';

const full = { width: 1920, height: 1080 };
const run = (l: ScreenLadder, seconds: number, target: number | undefined, extra = {}) => {
  for (let i = 0; i < seconds; i++) l.tick({ ...full, target, ...extra });
  return l.scale;
};

test('1080p a 60 começa menor e sobe logo que a internet deixa', () => {
  const l = new ScreenLadder(1920, 1080, 60);
  assert.equal(l.scale, 2);
  assert.equal(run(l, 1, 2_000_000), 1.5);
  assert.equal(run(l, 1, 7_000_000), 1);
});

test('internet fraca: fica menor em vez de virar slide, e não fica trocando', () => {
  const l = new ScreenLadder(1920, 1080, 60);
  run(l, 3, 7_000_000);
  assert.equal(l.scale, 1);
  assert.equal(run(l, 2, 1_000_000), 1, 'um soluço de 2 s não muda nada');
  assert.equal(run(l, 1, 1_000_000), 2);
  assert.equal(run(l, 9, 7_000_000), 2, 'espera antes de subir de novo');
  assert.equal(run(l, 4, 7_000_000), 1);
});

test('processador no limite desce um tamanho e demora a voltar', () => {
  const l = new ScreenLadder(1920, 1080, 60);
  run(l, 3, 7_000_000);
  assert.equal(run(l, 4, 7_000_000, { cpu: true }), 1.5);
  assert.equal(run(l, 40, 7_000_000), 1.5);
  assert.equal(run(l, 10, 7_000_000), 1);
});

test('janela pequena não encolhe, e sem a taxa manda inteiro', () => {
  const small = new ScreenLadder(800, 600, 60);
  for (let i = 0; i < 10; i++) small.tick({ width: 800, height: 600, target: 100_000 });
  assert.equal(small.scale, 1.5); // 400 linhas; a próxima já seria menor que 360
  const other = new ScreenLadder(1920, 1080, 60);
  assert.equal(run(other, 1, undefined), 1);
});

test('texto a 30 quadros fica em 1080p com internet comum', () => {
  const l = new ScreenLadder(1920, 1080, 30);
  assert.equal(run(l, 2, 1_500_000), 1);
});

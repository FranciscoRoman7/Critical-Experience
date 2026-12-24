import test from 'node:test';
import assert from 'node:assert/strict';
import { rollDice } from '../server/dice.js';

const fixed = (seq) => { let i = 0; return () => seq[i++ % seq.length]; };

test('suma y modificadores', () => {
  const r = rollDice('2d6+1d4-1 # Daño', fixed([3, 5, 2]));
  assert.equal(r.total, 3 + 5 + 2 - 1);
  assert.equal(r.notation, '2d6+1d4-1');
  assert.equal(r.label, 'Daño');
});

test('ventaja y desventaja', () => {
  assert.equal(rollDice('d20+2 ventaja', fixed([7, 15])).total, 17);
  assert.equal(rollDice('1d20 desventaja', fixed([7, 15])).total, 7);
  assert.equal(rollDice('1d20 adv', fixed([20, 3])).crit, 'max');
});

test('quedarse con las más altas / descartar la más baja', () => {
  assert.equal(rollDice('4d6dl1', fixed([1, 4, 5, 6])).total, 15);
  assert.equal(rollDice('4d6kh3', fixed([1, 4, 5, 6])).total, 15);
  assert.equal(rollDice('2d20kl1', fixed([12, 9])).total, 9);
});

test('d% y número suelto', () => {
  assert.equal(rollDice('d%', fixed([42])).total, 42);
  assert.equal(rollDice('5').total, 5);
});

test('errores claros', () => {
  assert.throws(() => rollDice('hola'), /No entiendo/);
  assert.throws(() => rollDice('1000d6'), /Máximo/);
  assert.throws(() => rollDice(''), /Escribe/);
});

test('rango real de un d20', () => {
  for (let i = 0; i < 2000; i++) {
    const t = rollDice('1d20').total;
    assert.ok(t >= 1 && t <= 20);
  }
});

test('ventaja: dos tiradas completas y se queda la más alta', () => {
  const r = rollDice('2d6+1d20+3 ventaja # Ataque', fixed([1, 2, 5, 6, 6, 18]));
  assert.equal(r.mode, 'adv');
  assert.equal(r.rolls.length, 2);
  assert.deepEqual(r.rolls.map((x) => x.total), [1 + 2 + 5 + 3, 6 + 6 + 18 + 3]);
  assert.equal(r.chosen, 1);
  assert.equal(r.total, 33);
  assert.equal(r.label, 'Ataque');
  assert.equal(r.notation, '2d6+1d20+3');
});

test('desventaja: se queda la más baja; empate, la primera', () => {
  const r = rollDice('1d20+5 desventaja', fixed([14, 3]));
  assert.deepEqual([r.chosen, r.total, r.crit], [1, 8, null]);
  const tie = rollDice('1d20 dis', fixed([9, 9]));
  assert.deepEqual([tie.chosen, tie.total], [0, 9]);
  const fumble = rollDice('d20 desv', fixed([1, 12]));
  assert.equal(fumble.crit, 'min');
});

test('sin ventaja no hay segunda tirada', () => {
  const r = rollDice('3d8', fixed([1, 2, 3]));
  assert.equal(r.rolls, undefined);
  assert.equal(r.total, 6);
});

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

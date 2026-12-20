import test from 'node:test';
import assert from 'node:assert/strict';
import { cellAt, cellCenter, snapCenter, distanceCells, formatDistance } from '../public/js/board/grid.js';

const sq = { type: 'square', size: 70, offsetX: 0, offsetY: 0, measurement: 'alternating', scale: 5, unit: 'ft' };

test('cuadrado: celda y centro', () => {
  assert.deepEqual(cellAt(sq, 10, 10), { a: 0, b: 0 });
  assert.deepEqual(cellAt(sq, 75, 140), { a: 1, b: 2 });
  assert.deepEqual(cellCenter(sq, 1, 2), { x: 105, y: 175 });
});

test('cuadrado: snap de fichas 1x1 al centro y 2x2 a la esquina', () => {
  assert.deepEqual(snapCenter(sq, 100, 60, 1, 1), { x: 105, y: 35 });
  assert.deepEqual(snapCenter(sq, 130, 150, 2, 2), { x: 140, y: 140 });
});

test('cuadrado: medidas D&D', () => {
  const a = cellCenter(sq, 0, 0), b = cellCenter(sq, 3, 2);
  assert.equal(distanceCells({ ...sq, measurement: 'chebyshev' }, a, b), 3);
  assert.equal(distanceCells({ ...sq, measurement: 'alternating' }, a, b), 4); // 3 + floor(2/2)
  assert.equal(distanceCells({ ...sq, measurement: 'manhattan' }, a, b), 5);
  assert.equal(formatDistance(sq, 4), '20 ft');
});

for (const type of ['hex-pointy', 'hex-flat']) {
  test(`${type}: ida y vuelta celda↔centro y distancia`, () => {
    const g = { type, size: 60, offsetX: 13, offsetY: -7, measurement: 'chebyshev' };
    for (const [a, b] of [[0, 0], [3, -2], [-4, 5], [7, 7]]) {
      const c = cellCenter(g, a, b);
      assert.deepEqual(cellAt(g, c.x + 2, c.y - 3), { a, b });
    }
    assert.equal(distanceCells(g, cellCenter(g, 0, 0), cellCenter(g, 3, -1)), 3);
    assert.equal(distanceCells(g, cellCenter(g, 0, 0), cellCenter(g, 2, 2)), 4);
    // vecinos a distancia "size"
    const c0 = cellCenter(g, 0, 0), c1 = cellCenter(g, 1, 0);
    assert.ok(Math.abs(Math.hypot(c1.x - c0.x, c1.y - c0.y) - 60) < 1e-9);
  });
}

for (const type of ['iso', 'dimetric']) {
  test(`${type}: ida y vuelta celda↔centro`, () => {
    const g = { type, size: 100, offsetX: 0, offsetY: 0, measurement: 'chebyshev' };
    for (const [a, b] of [[0, 0], [2, -3], [-1, 4]]) {
      const c = cellCenter(g, a, b);
      assert.deepEqual(cellAt(g, c.x, c.y), { a, b });
    }
    assert.equal(distanceCells(g, cellCenter(g, 0, 0), cellCenter(g, 3, 1)), 3);
  });
}

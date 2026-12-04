import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENE } from '../src/config.js';

test('unloading and buffer zones do not occupy the displayed transport aisle', () => {
  const aisle = { x: -4, length: 10, ...SCENE.aisle };
  const overlap = (a, b, key, size) => Math.min(a[key] + a[size]/2, b[key] + b[size]/2) - Math.max(a[key] - a[size]/2, b[key] - b[size]/2);
  for (const zone of [SCENE.unloading, SCENE.buffer]) {
    assert.ok(overlap(zone, aisle, 'x', 'length') <= 0 || overlap(zone, aisle, 'z', 'width') <= 0,
      'storage or unloading region overlaps the transport aisle');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCargo, makeCase } from '../src/cargo.js';

const input = { count: 20, seed: 42, profile: 'mixed' };

test('a judge can reproduce a complete batch without changing its dimensions', () => {
  const first = generateCargo(input);
  assert.equal(first.length, 20);
  assert.deepEqual(first, generateCargo(input));
  assert.notDeepEqual(first, generateCargo({ ...input, seed: 43 }));
  assert.equal(new Set(first.map((box) => box.id)).size, 20);
});

test('every generated carton fits the documented demo dimension and weight range', () => {
  for (const profile of ['mixed', 'small', 'large']) {
    const batch = generateCargo({ count: 30, seed: 0, profile });
    assert.equal(batch.length, 30);
    for (const b of batch) {
      assert.ok(b.length >= 0.2 && b.length <= 0.6);
      assert.ok(b.width >= 0.15 && b.width <= 0.45);
      assert.ok(b.height >= 0.15 && b.height <= 0.4);
      assert.ok(b.weight >= 0.5 && b.weight <= 8);
      assert.equal(b.source, 'synthetic-demo');
    }
  }
});

test('invalid judge inputs are rejected rather than silently replaced', () => {
  for (const count of [0, -1, 31, 2.5, NaN]) {
    assert.throws(() => generateCargo({ ...input, count }));
  }
  for (const seed of ['', undefined, Infinity, -1, 2.5]) {
    assert.throws(() => generateCargo({ ...input, seed }));
  }
  assert.throws(() => generateCargo({ ...input, profile: 'industrial-statistics' }));
});

test('export distinguishes incoming dimensions from existing stack positions', () => {
  const empty = makeCase({ ...input, existing: false });
  const stocked = makeCase({ ...input, existing: true });
  assert.equal(empty.schemaVersion, 'scene-draft/1');
  assert.deepEqual(empty.units, { length: 'm', mass: 'kg', up: 'Y' });
  assert.equal(empty.existingBoxes.length, 0);
  assert.equal(stocked.existingBoxes.length, 4);
  assert.equal(stocked.incomingBoxes.length, 20);
  assert.equal(stocked.capabilities.optimization, false);
  assert.ok(stocked.incomingBoxes.every((box) => !('position' in box)));
  for (const b of stocked.existingBoxes) {
    assert.equal(b.position.y, 0);
    assert.ok(Math.abs(b.position.x) + b.length / 2 <= stocked.scene.stackArea.length / 2);
    assert.ok(Math.abs(b.position.z) + b.width / 2 <= stocked.scene.stackArea.width / 2);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(stocked)), stocked);
});

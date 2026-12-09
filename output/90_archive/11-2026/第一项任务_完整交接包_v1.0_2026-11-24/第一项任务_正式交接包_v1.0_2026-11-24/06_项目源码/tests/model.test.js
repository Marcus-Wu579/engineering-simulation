import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { buildAssets } from '../src/scene.js';
import { SCENE } from '../src/config.js';

test('vehicle model respects its documented 800 by 580 by 300 mm reference envelope', () => {
  const { agv } = buildAssets();
  const size = new Box3().setFromObject(agv).getSize(new Vector3());
  assert.ok(Math.abs(size.x - .8) < 1e-6, `length ${size.x}`);
  assert.ok(Math.abs(size.y - .3) < 1e-6, `height ${size.y}`);
  assert.ok(Math.abs(size.z - .58) < 1e-6, `width ${size.z}`);
});

test('scene and vehicle dimensions follow the shared scene configuration', () => {
  const oldWarehouse = { ...SCENE.warehouse };
  const oldVehicle = { ...SCENE.agv };
  try {
    Object.assign(SCENE.warehouse, { length: 30, width: 18, height: 8 });
    Object.assign(SCENE.agv, { length: 1, width: .7, height: .4 });
    const { warehouse, agv } = buildAssets();
    const floor = new Box3().setFromObject(warehouse.getObjectByName('floor')).getSize(new Vector3());
    const vehicle = new Box3().setFromObject(agv).getSize(new Vector3());
    assert.ok(Math.abs(floor.x - 30) < 1e-6);
    assert.ok(Math.abs(floor.z - 18) < 1e-6);
    assert.ok(Math.abs(vehicle.x - 1) < 1e-6);
    assert.ok(Math.abs(vehicle.y - .4) < 1e-6);
    assert.ok(Math.abs(vehicle.z - .7) < 1e-6);
  } finally {
    Object.assign(SCENE.warehouse, oldWarehouse);
    Object.assign(SCENE.agv, oldVehicle);
  }
});

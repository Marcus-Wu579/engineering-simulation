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

test('execution cart tires touch the ground and deck meets the handoff height', async () => {
  const { buildTransferCart } = await import('../src/equipment-models.js');
  const { WORKSPACE } = await import('../src/arm-workspace.js');
  const { model, roll } = buildTransferCart();
  model.updateMatrixWorld(true);
  const wheels = [];
  model.traverse(item => { if (item.name === 'road-tire') wheels.push(item); });
  assert.equal(wheels.length, 4);
  for (const wheel of wheels) assert.ok(Math.abs(new Box3().setFromObject(wheel).min.y) < 1e-6);
  assert.ok(Math.abs(new Box3().setFromObject(model.getObjectByName('load-platform')).max.y - WORKSPACE.handoff.deckHeight) < 1e-6);
  assert.ok(new Box3().setFromObject(model).getSize(new Vector3()).x <= .801);
  roll(.12);
  assert.notEqual(wheels[0].parent.rotation.y, 0);
});

test('execution arm has a grounded pedestal and connected shoulder through its turn', async () => {
  const { buildWorkcellArm } = await import('../src/equipment-models.js');
  const { WORKSPACE } = await import('../src/arm-workspace.js');
  const { model, setTcp } = buildWorkcellArm();
  const box = name => new Box3().setFromObject(model.getObjectByName(name));
  assert.ok(Math.abs(box('anchor-plate').min.y) < 1e-6);
  const neighbors = [
    ['anchor-plate','grounded-pedestal'], ['grounded-pedestal','fixed-bearing'],
    ['fixed-bearing','turret-collar'], ['turret-collar','shoulder-support-cheek'],
    ['shoulder-support-cheek','shoulder-motor'],
  ];
  for (const pose of [
    {x:4.05,y:.65,z:-.28,rotationY:0}, {x:5.56,y:1.15,z:1.45,rotationY:90},
  ]) {
    assert.equal(setTcp(pose), true);
    model.updateMatrixWorld(true);
    for (const [a,b] of neighbors) assert.ok(box(a).intersectsBox(box(b)), a+' / '+b+' has a visible break');
    const grasp = model.getObjectByName('parallel-side-clamp');
    assert.ok(Math.abs(new Box3().setFromObject(grasp).min.y-(pose.y-WORKSPACE.clamp.jawDrop)) < 1e-6);
    const start = model.getObjectByName('fixed-upper-link').getWorldPosition(new Vector3());
    const elbow = model.getObjectByName('fixed-forearm').getWorldPosition(new Vector3());
    assert.ok(Math.abs(start.distanceTo(elbow)-WORKSPACE.links[0]) < 1e-8);
  }
});

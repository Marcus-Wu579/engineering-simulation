import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOX_TYPES, demoInput, planGeometry, readInput, readPlan } from '../src/execution.js';
import { BELT, BELT_LENGTH, SCAN_DISTANCE, beltPose } from '../src/workcell.js';

const fixture = name => JSON.parse(readFileSync(new URL('../public/integration/' + name + '.json', import.meta.url), 'utf8'));

test('seeded mixed batch uses catalogue sizes and keeps masses unknown', () => {
  const input = demoInput('stocked', 10, 42);
  assert.equal(input.incomingBoxes.length, 10);
  assert.deepEqual(input, demoInput('stocked', 10, 42));
  assert.notDeepEqual(input.incomingBoxes, demoInput('stocked', 10, 43).incomingBoxes);
  assert.ok(input.incomingBoxes.every(box => box.weight === null && BOX_TYPES.some(type =>
    ['length', 'width', 'height'].every(axis => type[axis] === box[axis]))));
});

test('offline case reports sensible height-limited cartons and accounts for every incoming box', () => {
  const input = readInput(fixture('case'));
  const plan = readPlan(fixture('plan'), input);
  assert.equal(plan.placements.length + plan.unplaced.length, 10);
  assert.ok(plan.placements.length > 0 && plan.unplaced.length > 0);
  assert.ok(plan.unplaced.every(row => /高度|堆高/.test(row.reason)));
  assert.ok(planGeometry(input, plan).envelope > 0);
  assert.throws(() => readPlan({ ...plan, unplaced: [] }, input), /每一件/);
});

test('front end rejects stale, out-of-bounds and future supports', () => {
  const input = readInput(fixture('case'));
  const plan = fixture('plan');
  assert.throws(() => readPlan({ ...plan, stateVersion: 99 }, input), /版本/);
  const outside = structuredClone(plan);
  outside.placements[0].position.x = 1000;
  assert.throws(() => readPlan(outside, input), /边界/);
  plan.placements[0].supports = [plan.placements.at(-1).boxId];
  assert.throws(() => readPlan(plan, input), /尚未落位/);
});

test('the older scene draft is still importable with unmeasured mass', () => {
  const input = demoInput();
  const oldDraft = { schemaVersion: 'scene-draft/1', units: input.units,
    scene: { stackArea: input.stackArea }, existingBoxes: input.actualState.boxes,
    incomingBoxes: [{ ...input.incomingBoxes[0], allowedOrientations: undefined }] };
  const normalized = readInput(oldDraft);
  assert.equal(normalized.incomingBoxes[0].weight, null);
  assert.deepEqual(normalized.incomingBoxes[0].allowedOrientations, [0, 90]);
});

test('scan gate and both bends share a continuous belt elevation', () => {
  assert.equal(beltPose(SCAN_DISTANCE).x, -5.65);
  const points = Array.from({length: 101}, (_, i) => beltPose(i * BELT_LENGTH / 100));
  assert.ok(points.every(p => p.y === BELT.surface));
  assert.ok(points.slice(1).every((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z) <= BELT_LENGTH / 100 + 1e-8));
  assert.equal(points.at(-1).rotationY, 0);
});


test('workcell arm uses fixed link lengths and rejects unreachable links', async () => {
  const { solveArmPose, reachableLeg, WORKSPACE, READY_TCP } = await import('../src/arm-workspace.js');
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const poses = [{ x: 4.05, y: .65, z: -.28 }, { x: 5.5, y: 1.4, z: 1.2 }];
  for (const pose of poses) {
    const { elbow, wrist } = solveArmPose(pose);
    assert.ok(Math.abs(distance(WORKSPACE.shoulder,elbow) - WORKSPACE.links[0]) < 1e-9);
    assert.ok(Math.abs(distance(elbow,wrist) - WORKSPACE.links[1]) < 1e-9);
  }
  assert.equal(reachableLeg(READY_TCP, { x: 10, y: 1, z: 0 }), false);
  assert.equal(reachableLeg({ x: 4, y: .46, z: 0 }, { x: 6, y: .46, z: 0 }), false);
});

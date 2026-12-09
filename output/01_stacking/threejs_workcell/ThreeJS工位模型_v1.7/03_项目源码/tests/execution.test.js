import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOX_TYPES, demoInput, demoRailInput, planGeometry, railInput, readInput, readPlan } from '../src/execution.js';
import { BELT, BELT_LENGTH, INFEED, SCAN_DISTANCE, beltPose, infeedPositions } from '../src/workcell.js';
import { appendPacking, createIntake, sample } from '../src/playback.js';
import { appendRailPacking, createRailIntake, sampleRail, stageRange } from '../src/rail-playback.js';
import { BED, CART_LENGTH, CART_WIDTH, DECK, EXCEPTION_CAPACITY, FOLD, INFEED_FRONT_X, INFEED_ROWS, INSPECTION_X,
  LANES, MAIN_X, PALLET, REVIEW_PALLET_X, SLOTS, ZONES, palletIndex } from '../src/rail-layout.js';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'));

test('parallel routes exchange full carts and keep cart bodies clear during playback', () => {
  const source = new URL('../../02_接口与联调样例/01_已有垛补货_10件全放/', import.meta.url);
  const input = readInput(JSON.parse(readFileSync(new URL('case.json', source), 'utf8')));
  const plan = readPlan(JSON.parse(readFileSync(new URL('plan.json', source), 'utf8')), input);
  const timeline = appendRailPacking(createRailIntake(input), input, plan);
  assert.deepEqual([...new Set(plan.placements.map(row => row.zoneId))].sort(), ZONES.map(zone => zone.id));
  assert.ok(timeline.sections.some(section =>
    new Set(section.active.filter(event => event.stage >= 4).map(event => event.lane)).size === LANES.length));
  assert.ok(timeline.sections.some(section =>
    new Set(section.active.filter(event => event.stage === 5).map(event => event.lane)).size >= 2));
  assert.equal(new Set(timeline.events.filter(event => event.label.includes('下斜带')).map(event => event.cart)).size, 6);
  assert.ok(timeline.events.some(event => event.label.includes('两箱装满')));
  assert.ok(timeline.events.some(event => event.label.includes('批次尾箱')));
  for (const section of timeline.sections) {
    for (const portion of [0, .25, .5, .75, .99]) {
      const { frame } = sampleRail(timeline, section.start + portion * (section.end - section.start));
      const vehicles = [...frame.carts.values()];
      for (const [i, a] of vehicles.entries()) {
        assert.ok(Math.abs(a.x) + CART_LENGTH / 2 < 12 && Math.abs(a.z) + CART_WIDTH / 2 < 8, section.label);
        for (const b of vehicles.slice(i + 1)) {
          assert.ok(Math.abs(a.x - b.x) >= CART_LENGTH || Math.abs(a.z - b.z) >= CART_WIDTH, section.label);
        }
        for (const zone of ZONES) {
          assert.ok(Math.abs(a.x - zone.x) >= (CART_LENGTH + zone.length) / 2 ||
            Math.abs(a.z - zone.z) >= (CART_WIDTH + zone.width) / 2, section.label);
        }
        for (const lane of LANES) {
          assert.ok(Math.abs(a.x - frame.arms.get(lane.id).railX) >= CART_LENGTH / 2 + .53 ||
            Math.abs(a.z - lane.z) >= CART_WIDTH / 2 + .36, section.label);
        }
      }
      for (const motion of section.active.filter(event => event.label.includes('空臂收拢沿轨横移'))) {
        const { x, y, z, rotationY } = frame.arms.get(motion.lane).tool;
        assert.deepEqual({ x, y, z, rotationY }, FOLD);
      }
    }
  }
  const trip = timeline.events.find(event => event.label.includes('载货对准停靠线'));
  const { frame } = sampleRail(timeline, (trip.start + trip.end) / 2);
  const cart = frame.carts.get(trip.cart);
  assert.ok(SLOTS.every(slot => [...frame.boxes.values()].some(box =>
    Math.abs(box.x - cart.x - slot) < 1e-9 && box.z === cart.z && box.y === DECK && box.rotationY === cart.rotationY)));
  assert.equal(sampleRail(timeline, timeline.end).frame.landed.length, 10);
});

test('stage playback stops at its own event when other routes overlap', () => {
  const source = new URL('../../02_接口与联调样例/01_已有垛补货_10件全放/', import.meta.url);
  const input = readInput(JSON.parse(readFileSync(new URL('case.json', source), 'utf8')));
  const plan = readPlan(JSON.parse(readFileSync(new URL('plan.json', source), 'utf8')), input);
  const intake = createRailIntake(input);
  const timeline = appendRailPacking(intake, input, plan);
  const registered = stageRange(intake, 0, 0);
  assert.equal(registered.end, timeline.registerEnd);
  const scan = stageRange(timeline, 1, registered.end);
  const scanning = timeline.events.find(event => event.scan && event.boxId === scan.boxId);
  const duringScan = sampleRail(timeline, (scanning.start+scanning.end)/2).frame;
  assert.equal(duringScan.scanBoxId, scan.boxId);
  assert.equal(duringScan.boxes.get(scan.boxId).x, INSPECTION_X);
  assert.equal(duringScan.boxes.get(scan.boxId).z, INFEED_ROWS[0]);
  assert.equal(duringScan.scanLane, 0);
  assert.deepEqual(duringScan.measured, []);
  assert.deepEqual(sampleRail(timeline, scan.end).frame.measured, [scan.boxId]);
  const intakePose=sampleRail(intake, intake.end).frame.boxes.get(scan.boxId);
  const nextPose=sampleRail(timeline, scan.end).frame.boxes.get(scan.boxId);
  for (const axis of ['x', 'y', 'z', 'rotationY']) assert.equal(intakePose[axis],nextPose[axis]);
  const entry = timeline.events.find(event => event.transfer === 'receiving-'+INFEED_ROWS[0] && event.boxId === scan.boxId);
  assert.equal(entry.start, scan.end);
  const sorting = stageRange(timeline, 2, scan.end);
  assert.equal(sorting.label, '已进入前积放位');
  const loading = stageRange(timeline, 4, sorting.end);
  const move = timeline.moves.find(item => item.boxId === loading.boxId);
  assert.equal(loading.start, move.loadStart);
  assert.equal(loading.end, move.carried);
  const placement = stageRange(timeline, 5, loading.end);
  assert.equal(placement.boxId, loading.boxId);
  assert.equal(placement.end, move.release);
  const placed = sampleRail(timeline, placement.end).frame;
  assert.ok(placed.landed.some(row => row.boxId === placement.boxId));
  assert.ok(!sampleRail(timeline, placement.end - 1).frame.landed.some(row => row.boxId === placement.boxId));
  assert.deepEqual(sampleRail(timeline, placement.end).frame, placed);
});

test('four straight infeed lanes and review cages process the entire batch', () => {
  const input = demoRailInput('empty', 30, 42);
  const intake = createRailIntake(input);
  assert.equal(intake.initial.boxes.size, 30);
  assert.deepEqual([...new Set([...intake.initial.boxes.values()].map(p => p.z))], INFEED_ROWS);
  const timeline = appendRailPacking(intake, input, { placements: [] });
  const merging = timeline.events.find(event => event.transfer === 'receiving-'+INFEED_ROWS[0]);
  const { frame } = sampleRail(timeline, (merging.start + merging.end) / 2);
  const transferred = frame.boxes.get(merging.boxId);
  assert.ok(transferred.x > INSPECTION_X && transferred.x < MAIN_X);
  assert.equal(transferred.z, INFEED_ROWS[0]);
  assert.equal(transferred.y, BED);
  assert.equal(timeline.final.boxes.size, 30);
  assert.equal(timeline.final.rejected.length, 30);
  assert.equal(timeline.final.measured.length, 30);
  assert.equal(timeline.final.staged.length, 30);
  assert.equal(timeline.final.reviewBench, 0);
  assert.equal(timeline.final.landed.length, 0);
  assert.equal(timeline.final.reviewPalletCount,10);
  for(const scan of timeline.events.filter(event=>event.scan)) {
    const state=sampleRail(timeline,(scan.start+scan.end)/2).frame;
    assert.equal(state.boxes.get(scan.boxId).x,INSPECTION_X);
    assert.equal(state.boxes.get(scan.boxId).z,intake.initial.boxes.get(scan.boxId).z);
  }
  assert.ok(timeline.final.staged.every(id=>{
    const p=timeline.final.boxes.get(id);
    return REVIEW_PALLET_X.includes(p.x) && p.y===PALLET.height;
  }));
  const full = timeline.sections.find(section => {
    const { frame } = sampleRail(timeline, section.start);
    return frame.reviewBench === EXCEPTION_CAPACITY && frame.reviewWait;
  });
  assert.ok(full, 'four occupied review positions hold an incoming carton upstream');
  const { frame: stopped } = sampleRail(timeline, full.start);
  assert.equal(new Set(stopped.reviewSlots).size,4);
  const waitingId = stopped.reviewWait;
  assert.ok(stopped.boxes.get(waitingId).x < INSPECTION_X);
  const released = timeline.rejected.find(item=>item.id===waitingId);
  assert.ok(timeline.cleared.some(item=>item.time>full.start && item.time<released.time));
  for (const section of timeline.sections) {
    const { frame: state } = sampleRail(timeline, (section.start + section.end) / 2);
    assert.equal(state.boxes.size, 30);
    assert.ok(state.reviewBench <= EXCEPTION_CAPACITY);
    assert.equal(state.reviewSlots.filter(Boolean).length,state.reviewBench);
    const onBranch = [...state.boxes.entries()].filter(([,pose]) => pose.z===5.62 && pose.x<-6.9 && pose.y===BED)
      .sort((a,b)=>a[1].x-b[1].x);
    const lengths = new Map(input.incomingBoxes.map(box=>[box.id,box.length]));
    for(let i=1;i<onBranch.length;i++){
      const [left,leftPose]=onBranch[i-1], [right,rightPose]=onBranch[i];
      assert.ok(rightPose.x-leftPose.x >= (lengths.get(left)+lengths.get(right))/2-.001);
    }
    assert.ok([...state.boxes.values()].every(p => p.rotationY === 0));
  }
});

test('two occupied branch slots make the next carton wait on its receiving conveyor', () => {
  const demo = demoRailInput('empty', 10, 42);
  const input = { ...demo, incomingBoxes: demo.incomingBoxes.map(box => ({ ...box, outlet: 'A' })) };
  const placements = input.incomingBoxes.map((box,i) => ({
    boxId: box.id, zoneId: 'A', position:{x:PALLET.centers[i%4]+(i>7?.45:0), y:0, z:i>3&&i<8?.32:-.15},
    rotationY: 0, supportRatio: 1, supports: ['floor'],
  }));
  const timeline = appendRailPacking(createRailIntake(input), input, { placements });
  const buffered = timeline.sections.map(section => sampleRail(timeline, (section.start+section.end)/2).frame.lanes[0].buffered);
  assert.equal(Math.max(...buffered),2);
  const hold = timeline.events.find(event => event.stage===1 && event.wait);
  assert.ok(hold);
  const { frame } = sampleRail(timeline, (hold.start+hold.end)/2);
  const held = frame.boxes.get(hold.boxId);
  assert.equal(held.x, INFEED_FRONT_X);
  assert.ok(INFEED_ROWS.includes(held.z));
  assert.equal(timeline.final.landed.length, 10);
});

test('placement stays within one forklift pallet and ground rows land on the deck', () => {
  const source = new URL('../../02_接口与联调样例/01_已有垛补货_10件全放/', import.meta.url);
  const input = readInput(JSON.parse(readFileSync(new URL('case.json', source), 'utf8')));
  const rawPlan = JSON.parse(readFileSync(new URL('plan.json', source), 'utf8'));
  const plan = readPlan(rawPlan, input);
  const crossing = structuredClone(rawPlan);
  crossing.placements[0].position.x = 0;
  assert.throws(() => readPlan(crossing,input), /托盘接缝/);
  const timeline = appendRailPacking(createRailIntake(input),input,plan);
  for(const row of plan.placements) {
    const box=input.incomingBoxes.find(box=>box.id===row.boxId);
    assert.ok(palletIndex(box,row.position,row.rotationY)>=0);
    assert.ok(Math.abs(timeline.final.boxes.get(row.boxId).y-row.position.y-PALLET.height)<1e-9);
  }
});

test('v1.1 cases keep world coordinates when adjacent zones become continuous rows', () => {
  const oldCase = fixture('rail-rows-v11');
  const input = railInput(oldCase);
  assert.equal(input.layout, 'rail-rows/3');
  assert.deepEqual(input.incomingBoxes, oldCase.incomingBoxes);
  assert.deepEqual(input.actualState.boxes.map(box => box.zoneId),
    oldCase.actualState.boxes.map(box => box.zoneId[0]));
  for (const [index, box] of input.actualState.boxes.entries()) {
    const old = oldCase.actualState.boxes[index];
    assert.ok(Math.abs(box.position.x + ZONES[0].x - old.position.x - (old.zoneId.endsWith('1') ? 2.2 : 6)) < 1e-9);
    assert.equal(box.position.y, old.position.y);
    assert.equal(box.position.z, old.position.z);
  }
});

test('seeded mixed batch uses catalogue sizes and reproducible simulated masses', () => {
  const input = demoInput('stocked', 10, 42);
  assert.equal(input.incomingBoxes.length, 10);
  assert.deepEqual(input, demoInput('stocked', 10, 42));
  assert.notDeepEqual(input.incomingBoxes, demoInput('stocked', 10, 43).incomingBoxes);
  assert.ok(input.incomingBoxes.every(box => box.weight > 0 && BOX_TYPES.some(type =>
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

test('an imported plan cannot place a box inside an existing box or claim unsupported space', () => {
  const input = readInput(fixture('case'));
  const plan = fixture('plan');
  const inside = structuredClone(plan);
  inside.placements[0].position.y = 1.45;
  assert.throws(() => readPlan(inside, input), /重叠/);
  const empty = { ...input, actualState: { ...input.actualState, boxes: [] } };
  plan.placements[0].supports = ['floor'];
  assert.throws(() => readPlan(plan, empty), /悬空/);
});

test('the timeline keeps cargo attached during the cart turn and reconstructs a landed box after seeking', () => {
  const input = readInput(fixture('case'));
  const plan = readPlan(fixture('plan'), input);
  const timeline = appendPacking(createIntake(input), input, plan);
  const turn = timeline.sections.find(part => part.label.includes('箱体随车转动'));
  const id = plan.placements[0].boxId;
  const { frame } = sample(timeline, (turn.start + turn.end) / 2);
  assert.equal(frame.boxes.get(id).x, frame.cart.x);
  assert.equal(frame.boxes.get(id).z, frame.cart.z);
  assert.equal(frame.boxes.get(id).y, .3);
  assert.equal(frame.boxes.get(id).rotationY, frame.cart.rotationY);
  assert.equal(sample(timeline, timeline.moves[0].end).frame.landed.length, 1);
  assert.equal(sample(timeline, timeline.intakeEnd).frame.landed.length, 0);
  assert.deepEqual(sample(timeline, (turn.start + turn.end) / 2).frame, frame);
});

test('the older scene draft is still importable with unmeasured mass', () => {
  const input = demoInput();
  const oldDraft = { schemaVersion: 'scene-draft/1', units: input.units,
    scene: { stackArea: input.stackArea }, existingBoxes: input.actualState.boxes,
    incomingBoxes: [{ ...input.incomingBoxes[0], weight: null, allowedOrientations: undefined }] };
  const normalized = readInput(oldDraft);
  assert.equal(normalized.incomingBoxes[0].weight, null);
  assert.deepEqual(normalized.incomingBoxes[0].allowedOrientations, [0, 90]);
});

test('scan gate and straight belt share a continuous belt elevation', () => {
  assert.equal(beltPose(SCAN_DISTANCE).x, -3.26);
  const points = Array.from({length: 101}, (_, i) => beltPose(i * BELT_LENGTH / 100));
  assert.ok(points.every(p => p.y === BELT.surface));
  assert.ok(points.slice(1).every((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z) <= BELT_LENGTH / 100 + 1e-8));
  assert.equal(points.at(-1).rotationY, 0);
});

test('four infeed lanes keep thirty maximum-footprint cartons clear of the cross transfer', () => {
  const boxes = Array.from({ length: 30 }, (_, index) => ({ id: String(index), length: .6, width: .43 }));
  const positions = [...infeedPositions(boxes).values()];
  for (const [i, pose] of positions.entries()) {
    assert.equal(pose.y, BELT.surface);
    assert.ok(pose.x - .3 > INFEED.x - INFEED.length / 2);
    assert.ok(pose.x + .3 < INFEED.transferX - .36);
    for (const other of positions.slice(i + 1)) {
      assert.ok(Math.abs(pose.x - other.x) >= .6 || Math.abs(pose.z - other.z) >= .43);
    }
  }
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

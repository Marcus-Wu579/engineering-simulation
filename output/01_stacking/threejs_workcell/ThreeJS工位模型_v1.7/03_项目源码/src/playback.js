import { READY_TCP, WORKSPACE, reachableLeg, solveArmPose } from './arm-workspace.js';
import { SCENE } from './config.js';
import { BELT_LENGTH, BUFFER_HOIST, CART_HOME, CELL, INFEED, SCAN_DISTANCE, beltPose, infeedPositions, stagingPositions, transportIssue } from './workcell.js';

const smooth = t => t * t * (3 - 2 * t);
const mixPose = (from, to, t) => ({
  x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
  z: from.z + (to.z - from.z) * t, rotationY: from.rotationY + (to.rotationY - from.rotationY) * t,
  gap: (from.gap ?? WORKSPACE.clamp.restGap) * (1 - t) + (to.gap ?? WORKSPACE.clamp.restGap) * t,
});
const above = (pose, y) => ({ ...pose, y });
const topOf = (pose, box) => above(pose, pose.y + box.height);

function section(timeline, stage, label, ms, { box, to, cart, arm, hoist, belt, rigid, scan, measured, landed } = {}) {
  const start = timeline.end;
  const before = timeline.final;
  const draw = fraction => {
    const t = smooth(fraction);
    const cartPose = cart ? mixPose(before.cart, cart, t) : before.cart;
    const armPose = arm ? mixPose(before.arm, arm, t) : before.arm;
    const clamp = hoist ? mixPose(before.hoist, hoist, t) : before.hoist;
    let boxes = before.boxes;
    if (to || belt || rigid) {
      let pose;
      if (rigid) pose = { ...cartPose, y: WORKSPACE.handoff.deckHeight };
      else if (belt) pose = beltPose(belt[0] + (belt[1] - belt[0]) * t);
      else pose = mixPose(before.boxes.get(box.id), to, t);
      boxes = new Map(before.boxes).set(box.id, pose);
    }
    return { boxes, cart: cartPose, arm: armPose, hoist: clamp, scan: !!scan && fraction < 1,
      measured: measured && fraction === 1 ? [...before.measured, box.id] : before.measured,
      landed: landed && fraction === 1 ? [...before.landed, landed] : before.landed };
  };
  timeline.end += ms;
  timeline.final = draw(1);
  timeline.sections.push({ start, end: timeline.end, stage, label, boxId: box?.id, draw });
}

function withHoist(timeline, stage, box, destination, label) {
  const source = timeline.final.boxes.get(box.id);
  const start = { ...topOf(source, box), gap: box.width };
  const finish = { ...topOf(destination, box), gap: box.width };
  const open = pose => ({ ...pose, gap: box.width + WORKSPACE.clamp.openExtra });
  const y = BUFFER_HOIST.home.y;
  const move = (pose, text, ms, bottom) => section(timeline, stage, text, ms,
    { box, to: bottom, hoist: pose });
  move(above(open(start), y), label + ' · 夹爪对位', 220);
  move(open(start), label + ' · 张开下降', 235);
  move(start, label + ' · 闭合侧夹', 210);
  move(above(start, y), label + ' · 垂直抬升', 245, above(source, y - box.height));
  move(above(finish, y), label + ' · 提箱平移', 315, above(destination, y - box.height));
  move(finish, label + ' · 落到承托面', 245, destination);
  move(open(finish), label + ' · 张开释放', 190);
  move(above(open(finish), y), label + ' · 夹爪抬起', 175);
}

export function createIntake(input, atBuffer = false, previousPositions = null) {
  const boxes = input.incomingBoxes.filter(box => !transportIssue(box));
  const positions = previousPositions
    ? new Map(input.incomingBoxes.filter(box => previousPositions.has(box.id)).map(box => [box.id, previousPositions.get(box.id)]))
    : atBuffer ? stagingPositions(boxes, CELL.buffer) : infeedPositions(boxes);
  const initial = {
    boxes: positions,
    cart: CART_HOME, arm: READY_TCP, hoist: BUFFER_HOIST.home,
    scan: false, measured: atBuffer ? [...positions.keys()] : [], landed: [],
  };
  const timeline = { initial, final: initial, sections: [], end: 0, checkpoints: [0], moves: [] };
  if (!atBuffer) {
    section(timeline, 0, '卸货区 · 登记 ' + input.incomingBoxes.length + ' 件来料', 580);
    timeline.registerEnd = timeline.end;
    timeline.checkpoints.push(timeline.end);
    const slots = stagingPositions(boxes, CELL.buffer);
    for (const box of boxes) {
      const start = timeline.final.boxes.get(box.id);
      section(timeline, 1, '积放滚筒放行一箱', 600, { box, to: { ...start, x: INFEED.transferX } });
      if (start.z !== CELL.measure.z) {
        section(timeline, 1, '双向移载台对齐主线', 465, { box, to: beltPose(0) });
      }
      section(timeline, 1, '输送带送入测量门', 455, { box, belt: [0, SCAN_DISTANCE] });
      section(timeline, 1, '测量外尺寸与质量', 1150, { box, scan: true, measured: true });
      timeline.measureEnd ??= timeline.end;
      section(timeline, 2, '沿输送带进入缓存工位', 1250, { box, belt: [SCAN_DISTANCE, BELT_LENGTH] });
      withHoist(timeline, 2, box, slots.get(box.id), '缓存龙门');
      timeline.checkpoints.push(timeline.end);
    }
  }
  timeline.measureEnd ??= timeline.end;
  timeline.intakeEnd = timeline.end;
  return timeline;
}

function cartPose(x, z, rotationY = 0) {
  return { x, z, y: 0, rotationY };
}

function makeArmMotion(box, row, before, obstacles) {
  const dock = WORKSPACE.handoff;
  const handoff = { x: dock.x, y: dock.deckHeight, z: dock.z, rotationY: 0 };
  const target = { x: SCENE.stackArea.x + row.position.x, y: Math.max(0, row.position.y),
    z: SCENE.stackArea.z + row.position.z, rotationY: row.rotationY };
  const highest = Math.max(0, ...obstacles.map(item => item.position.y + item.height));
  const carry = Math.max(.84, dock.deckHeight, target.y, highest + WORKSPACE.liftClearance);
  const raised = above(handoff, carry);
  const over = above(target, carry);
  const closed = pose => ({ ...topOf(pose, box), gap: box.width });
  const grip = closed(handoff);
  const pickup = closed(raised);
  const approach = closed(over);
  const release = closed(target);
  const checkpoints = [before.arm, grip, pickup, approach, release, approach, pickup, READY_TCP];
  if (!checkpoints.slice(1).every((point, index) =>
    reachableLeg(checkpoints[index], point) && armClearsStack(checkpoints[index], point, obstacles, box.width))) {
    throw new Error(row.boxId + ' 的示意机械臂轨迹超出工作空间或会碰到现有箱体。');
  }
  return { grip, pickup, approach, release, raised, over, target };
}

export function appendPacking(timeline, input, plan) {
  const extended = { ...timeline, sections: timeline.sections.slice(), checkpoints: timeline.checkpoints.slice(), moves: [] };
  const boxes = new Map(input.incomingBoxes.map(box => [box.id, box]));
  const obstacles = [...input.actualState.boxes];
  if (plan.placements.length) section(extended, 3, '目标位姿与执行顺序已生成', 760);
  for (const row of plan.placements) {
    const box = boxes.get(row.boxId);
    const issue = transportIssue(box);
    if (issue) throw new Error(box.id + ' · ' + issue);
    const { grip, pickup, approach, release, raised, over, target } = makeArmMotion(box, row, extended.final, obstacles);
    const start = extended.end;
    const { loadBay, aisleZ, handoff } = CELL;
    const turn = cartPose(loadBay.x, aisleZ);
    const facingBay = { ...turn, rotationY: 90 };
    const bay = cartPose(loadBay.x, loadBay.z, 90);
    const dock = cartPose(handoff.x, handoff.z);
    section(extended, 4, '空车沿主通道倒车', 570, { box, cart: turn });
    section(extended, 4, '空车停稳转向', 420, { box, cart: facingBay });
    section(extended, 4, '空车驶入上车位', 425, { box, cart: bay });
    withHoist(extended, 4, box, above(bay, handoff.deckHeight), '缓存龙门装车');
    section(extended, 4, '车台承托货物退出上车位', 450, { box, cart: facingBay, rigid: true });
    section(extended, 4, '小车停稳转向，箱体随车转动', 470, { box, cart: turn, rigid: true });
    section(extended, 4, '沿主通道驶入固定交接位', 810, { box, cart: dock, rigid: true });
    const open = pose => ({ ...pose, gap: box.width + WORKSPACE.clamp.openExtra });
    section(extended, 4, '机械臂张开侧夹并下降', 380, { box, arm: open(grip) });
    section(extended, 4, '夹爪闭合接触箱体两侧', 245, { box, arm: grip });
    section(extended, 4, '箱体垂直离开车台', 475, { box, arm: pickup, to: raised });
    const carried = extended.end;
    section(extended, 5, '高位横移，侧夹与箱体同步转向', 690, { box, arm: approach, to: over });
    section(extended, 5, '对准目标，垂直下降到支撑面', 505, { box, arm: release, to: target });
    section(extended, 5, '夹爪张开，解除侧夹', 245, { box, arm: open(release), landed: row });
    section(extended, 5, '夹爪垂直退出', 295, { box, arm: open(approach) });
    section(extended, 5, '从垛顶上方退回交接位', 440, { box, arm: open(pickup) });
    section(extended, 5, '收臂回待机位', 290, { box, arm: READY_TCP });
    extended.moves.push({ start, carried, end: extended.end });
    extended.checkpoints.push(extended.end);
    obstacles.push({ ...box, position: row.position, rotationY: row.rotationY });
  }
  return extended;
}

function intervalHits(from, to, limit) {
  let enter = 0;
  let exit = 1;
  for (const [axis, [low, high]] of Object.entries(limit)) {
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < 1e-9) {
      if (from[axis] < low || from[axis] > high) return false;
      continue;
    }
    const a = (low - from[axis]) / delta;
    const b = (high - from[axis]) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  return true;
}

export function armClearsStack(from, to, obstacles, width) {
  if (!obstacles.length) return true;
  const extents = obstacles.map(box => {
    const { x, y, z } = box.position;
    const rotated = box.rotationY === 90;
    return { x: SCENE.stackArea.x + x, z: SCENE.stackArea.z + z, y, top: y + box.height,
      hx: (rotated ? box.width : box.length) / 2, hz: (rotated ? box.length : box.width) / 2 };
  });
  const expanded = ({x,y,z,top,hx,hz}, dx, dy, dz, below = -dy) =>
    ({ x: [x-hx-dx,x+hx+dx], y: [y-dy,top-below], z: [z-hz-dz,z+hz+dz] });
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x-from.x, to.y-from.y, to.z-from.z) / .055),
    Math.ceil(Math.abs(to.rotationY-from.rotationY) / 8));
  const { openExtra, jawThickness, jawLength, jawDrop, restGap } = WORKSPACE.clamp;
  const side = (Math.max(width + openExtra, from.gap ?? restGap, to.gap ?? restGap) + jawThickness) / 2;
  for (let i = 0; i <= steps; i++) {
    const pose = mixPose(from, to, i / steps);
    const { wrist, elbow } = solveArmPose(pose);
    const angle = pose.rotationY * Math.PI / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const span = (x, z) => [x * Math.abs(cos) + z * Math.abs(sin), z * Math.abs(cos) + x * Math.abs(sin)];
    const [hx, hz] = span(.132, side + jawThickness / 2);
    const [jx, jz] = span(jawLength / 2, jawThickness / 2);
    const jaws = [-side, side].map(sign => ({ x: pose.x + sign * sin, y: pose.y, z: pose.z + sign * cos }));
    for (const bounds of extents) {
      if (intervalHits(pose, pose, expanded(bounds, hx, .12, hz, .034)) ||
          jaws.some(jaw => intervalHits(jaw, jaw, expanded(bounds, jx, .055, jz, -jawDrop))) ||
          intervalHits(elbow, wrist, expanded(bounds, .105, .105, .105)) ||
          intervalHits(WORKSPACE.shoulder, elbow, expanded(bounds, .135, .135, .135))) return false;
    }
  }
  return true;
}

export function sample(timeline, time) {
  const section = timeline.sections.find(part => time < part.end);
  return section ? { section, frame: time <= section.start && section === timeline.sections[0]
    ? timeline.initial : section.draw((time - section.start) / (section.end - section.start)) }
    : { section: null, frame: timeline.final };
}

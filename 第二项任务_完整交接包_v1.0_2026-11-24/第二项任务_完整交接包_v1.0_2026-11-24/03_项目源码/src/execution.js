import { SCENE } from './config.js';

export const METRIC_AXES = { length: 'm', mass: 'kg', up: 'Y' };
export const CASE_SCHEMA = 'packing-case/1';
export const PLAN_SCHEMA = 'packing-plan/1';
const demoSource = 'synthetic-demo';

// Public carton dimensions from the handoff. Selection frequencies in the demo are synthetic.
export const BOX_TYPES = [
  { model: 'DHL Box 4', length: .337, width: .322, height: .180 },
  { model: 'DHL Box 5', length: .337, width: .322, height: .345 },
  { model: 'DHL Box 6', length: .417, width: .359, height: .369 },
];

export function demoInput(preset = 'stocked', count = 10, seed = 42) {
  if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error('来料件数需要在 1–30 之间。');
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw new Error('随机种子需要在 0–2147483647 之间。');
  let random = seed;
  const incomingBoxes = Array.from({ length: count }, (_, index) => {
    random = (Math.imul(1664525, random) + 1013904223) >>> 0;
    const type = BOX_TYPES[Math.floor(random / 4294967296 * BOX_TYPES.length)];
    return { ...type, id: 'IN-' + String(index + 1).padStart(3, '0'),
      weight: null, allowedOrientations: [0, 90], source: 'DHL 尺寸目录 · 模拟来料' };
  });
  const existingBoxes = [];
  if (preset === 'tight') {
    // A deliberately tall synthetic stack leaves 300 mm of headroom over the workcell.
    for (let tier = 0; tier < 5; tier++) for (const x of [-.8, 0, .8]) for (const z of [-.4, .4]) {
      existingBoxes.push({
        id: 'EX-' + String(existingBoxes.length + 1).padStart(3, '0'),
        length: .8, width: .8, height: .3, weight: null, rotationY: 0,
        position: { x, y: tier * .3, z }, source: 'synthetic-demo',
      });
    }
  } else if (preset !== 'empty') {
    const old = { length: .55, width: .38, height: .26, weight: null, rotationY: 0, source: 'synthetic-demo' };
    existingBoxes.push(
      { ...old, id: 'EX-001', position: { x: -.79, y: 0, z: -.43 } },
      { ...old, id: 'EX-002', position: { x: -.79, y: 0, z: preset === 'invalid' ? -.43 : .1 } },
      { ...old, id: 'EX-003', position: { x: -.79, y: .26, z: -.43 } },
    );
  }
  return {
    schemaVersion: CASE_SCHEMA, caseId: 'demo-' + preset + '-' + count + '-' + seed,
    source: demoSource, units: METRIC_AXES, stackArea: { ...SCENE.stackArea },
    generation: { count, seed, boxModels: BOX_TYPES.map(box => box.model) },
    actualState: { version: 0, boxes: existingBoxes }, incomingBoxes,
  };
}


const shortText = (value) => typeof value === 'string' && !!value.trim() && value.length <= 160;
const finitePose = (position) => position && ['x', 'y', 'z'].every(axis => Number.isFinite(position[axis]));
const supportedAngle = (rotation) => rotation === 0 || rotation === 90;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertBounds(box, pose, area) {
  const rotated = pose.rotationY === 90;
  const halfX = (rotated ? box.width : box.length) / 2;
  const halfZ = (rotated ? box.length : box.width) / 2;
  const { x, y, z } = pose.position;
  const epsilon = 0.0001; // Allow the local solver's 0.1 mm coordinate quantization.
  assert(Math.abs(x) + halfX <= area.length / 2 + epsilon &&
    Math.abs(z) + halfZ <= area.width / 2 + epsilon &&
    y >= -epsilon && y + box.height <= area.maxHeight + epsilon, box.id + ' 的目标超出当前工位边界。');
}

export function readInput(raw) {
  if (raw?.schemaVersion === 'scene-draft/1') {
    raw = {
      schemaVersion: CASE_SCHEMA, caseId: 'scene-draft-' + (raw.generation?.seed ?? 'import'),
      source: demoSource, units: raw.units, stackArea: raw.scene?.stackArea,
      actualState: { version: 0, boxes: raw.existingBoxes },
      incomingBoxes: Array.isArray(raw.incomingBoxes) ? raw.incomingBoxes.map(box => ({
        ...box, allowedOrientations: box?.allowedOrientations ?? [0, 90],
      })) : raw.incomingBoxes,
    };
  }
  assert(raw?.schemaVersion === CASE_SCHEMA, '请选择工况 JSON（packing-case/1 或第一位同学的 scene-draft/1）。');
  assert(Object.entries(METRIC_AXES).every(([key, value]) => raw.units?.[key] === value), '需要使用米、千克和 Y 向上。');
  assert(shortText(raw.caseId) && shortText(raw.source), '工况缺少编号或数据来源。');
  const area = SCENE.stackArea;
  assert(['x','z','length','width','maxHeight'].every(key => raw.stackArea?.[key] === area[key]), '当前演示页面只接收交接包里的局部工位尺寸与位置。');
  const existing = raw.actualState?.boxes;
  const incoming = raw.incomingBoxes;
  assert(Number.isSafeInteger(raw.actualState?.version) && raw.actualState.version >= 0 &&
    Array.isArray(existing) && Array.isArray(incoming) && incoming.length <= 30, '旧垛、来料或状态版本格式有误，来料最多 30 件。');
  const seen = new Set();
  for (const box of [...existing, ...incoming]) {
    assert(shortText(box?.id) && !seen.has(box.id), '箱号缺失或重复。');
    seen.add(box.id);
    assert(['length', 'width', 'height'].every(key => Number.isFinite(box[key]) && box[key] > 0), box.id + ' 的尺寸必须为正数。');
    assert(box.weight == null || (Number.isFinite(box.weight) && box.weight >= 0), box.id + ' 的重量有误。');
  }
  for (const box of existing) {
    assert(finitePose(box.position) && supportedAngle(box.rotationY), box.id + ' 的旧垛位置或朝向无效。');
    assertBounds(box, box, area);
  }
  for (const box of incoming) {
    assert(Array.isArray(box.allowedOrientations) && box.allowedOrientations.length > 0 &&
      box.allowedOrientations.every(supportedAngle), box.id + ' 必须指定允许的 0° 或 90° 朝向。');
  }
  return structuredClone(raw);
}

export function readPlan(raw, input) {
  assert(raw?.schemaVersion === PLAN_SCHEMA && shortText(raw.planId) && shortText(raw.source), '请选择 packing-plan/1 格式的方案 JSON。');
  assert(raw.caseId === input.caseId && raw.stateVersion === input.actualState.version, '方案对应的工况或状态版本已变，请按当前状态重新计算。');
  assert(Array.isArray(raw.placements) && Array.isArray(raw.unplaced), '请分别提供有序放置列表和未放置列表。');
  const remaining = new Map(input.incomingBoxes.map(box => [box.id, box]));
  const knownSupporters = new Set(['floor', ...input.actualState.boxes.map(box => box.id)]);
  for (const row of raw.placements) {
    const box = remaining.get(row?.boxId);
    assert(box, '方案里有未知或重复箱号。');
    assert(finitePose(row.position) && box.allowedOrientations.includes(row.rotationY), box.id + ' 的目标坐标或朝向有误。');
    assertBounds(box, row, input.stackArea);
    assert(Number.isFinite(row.supportRatio) && row.supportRatio >= 0 && row.supportRatio <= 1 &&
      Array.isArray(row.supports) && row.supports.length > 0 &&
      row.supports.every(id => knownSupporters.has(id)), box.id + ' 缺少支撑数据，或支撑物尚未落位。');
    remaining.delete(box.id);
    knownSupporters.add(box.id);
  }
  for (const row of raw.unplaced) {
    assert(remaining.has(row?.boxId) && shortText(row.reason), '未放置项缺少原因，或箱号未知、重复。');
    remaining.delete(row.boxId);
  }
  assert(!remaining.size, '方案必须说明每一件新箱的结果。');
  return structuredClone(raw);
}



export function planGeometry(input, plan) {
  const boxes = new Map(input.incomingBoxes.map(box => [box.id, box]));
  const placed = [...input.actualState.boxes,
    ...plan.placements.map(row => ({ ...boxes.get(row.boxId), ...row }))];
  if (!placed.length) return null;
  const extents = placed.map(box => {
    const x = box.rotationY === 90 ? box.width : box.length;
    const z = box.rotationY === 90 ? box.length : box.width;
    return { x1: box.position.x - x / 2, x2: box.position.x + x / 2,
      y1: box.position.y, y2: box.position.y + box.height,
      z1: box.position.z - z / 2, z2: box.position.z + z / 2, volume: x * z * box.height };
  });
  const span = axis => Math.max(...extents.map(box => box[axis + '2'])) - Math.min(...extents.map(box => box[axis + '1']));
  const envelope = span('x') * span('y') * span('z');
  const volume = extents.reduce((sum, box) => sum + box.volume, 0);
  const overlaps = (a, b, axis) => Math.min(a[axis + '2'], b[axis + '2']) - Math.max(a[axis + '1'], b[axis + '1']) > 1e-7;
  let gap = Infinity;
  for (const [index, a] of extents.entries()) for (const b of extents.slice(index + 1)) {
    if (!overlaps(a, b, 'y')) continue;
    for (const [axis, perpendicular] of [['x', 'z'], ['z', 'x']]) {
      const distance = Math.max(a[axis + '1'] - b[axis + '2'], b[axis + '1'] - a[axis + '2']);
      if (distance >= -1e-7 && overlaps(a, b, perpendicular)) gap = Math.min(gap, Math.max(0, distance));
    }
  }
  return { envelope, voidVolume: Math.max(0, envelope - volume), minimumHorizontalGap: Number.isFinite(gap) ? gap : null };
}


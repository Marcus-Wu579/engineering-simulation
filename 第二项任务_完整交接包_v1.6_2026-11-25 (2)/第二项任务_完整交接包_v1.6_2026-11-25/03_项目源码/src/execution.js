import { SCENE } from './config.js';
import { FLOOR_LAYOUT, LANES, LAYOUT, PALLET, PREVIOUS_LAYOUT, ROW_AREA, ZONES, palletIndex, zoneOf } from './rail-layout.js';
import { WORKSPACE } from './arm-workspace.js';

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
    const density = 85 + ((random >>> 8) & 127);
    const weight = Math.round(type.length * type.width * type.height * density * 100) / 100;
    return { ...type, id: 'IN-' + String(index + 1).padStart(3, '0'),
      weight, allowedOrientations: [0, 90], source: 'DHL 外尺寸 · 模拟质量' };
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


export function railInput(raw) {
  if (raw?.layout === FLOOR_LAYOUT) return readInput({ ...raw, layout:LAYOUT });
  if (raw?.layout === PREVIOUS_LAYOUT) {
    return readInput({ ...raw, layout:LAYOUT, stackArea:{...ROW_AREA},
      actualState:{ ...raw.actualState, boxes:raw.actualState?.boxes?.map(box=>{
        const bay=String(box.zoneId).match(/^([ABC])([12])$/);
        assert(bay, box.id+' 的旧垛位编号无效。');
        return { ...box, zoneId:bay[1],
          position:{ ...box.position,x:box.position.x+WORKSPACE.railRows.stops[Number(bay[2])-1]-ROW_AREA.x } };
      }) } });
  }
  const input = readInput(raw);
  if (input.layout === LAYOUT) return input;
  return {
    ...input, layout: LAYOUT, stackArea:{...ROW_AREA},
    actualState: { ...input.actualState, boxes: input.actualState.boxes.map(box => ({ ...box, zoneId: 'A' })) },
    incomingBoxes: input.incomingBoxes.map((box,index) => ({ ...box, outlet: LANES[index % LANES.length].id })),
  };
}

export function demoRailInput(preset, count, seed) {
  const input = railInput(demoInput(preset,count,seed));
  const old = [...input.actualState.boxes];
  if (preset === 'tight') {
    const template=old[0];
    input.actualState.boxes=Array.from({length:4},(_,tier)=>PALLET.centers.flatMap(x=>[-.4,.4].map(z=>({
      ...template,id:'TA-'+tier+'-'+x+'-'+z,length:PALLET.length,height:.39,position:{x,y:tier*.39,z},
    })))).flat();
  }
  const extraZones = ['tight','empty','invalid'].includes(preset) ? [] : ['B','C'];
  for (const zoneId of extraZones) {
    input.actualState.boxes.push(...old.map(box => ({ ...box, id: box.id+'-'+zoneId, zoneId })));
  }
  return input;
}

const shortText = (value) => typeof value === 'string' && !!value.trim() && value.length <= 160;
const finitePose = (position) => position && ['x', 'y', 'z'].every(axis => Number.isFinite(position[axis]));
const supportedAngle = (rotation) => rotation === 0 || rotation === 90;
const EPSILON = .0001; // Allow the local solver's 0.1 mm coordinate quantization.

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertBounds(box, pose, area) {
  const rotated = pose.rotationY === 90;
  const halfX = (rotated ? box.width : box.length) / 2;
  const halfZ = (rotated ? box.length : box.width) / 2;
  const { x, y, z } = pose.position;
  assert(Math.abs(x) + halfX <= area.length / 2 + EPSILON &&
    Math.abs(z) + halfZ <= area.width / 2 + EPSILON &&
    y >= -EPSILON && y + box.height <= area.maxHeight + EPSILON, box.id + ' 的目标超出当前工位边界。');
}

function assertPallet(box, row) {
  assert(palletIndex(box, row.position, row.rotationY) >= 0,
    box.id + ' 跨越托盘接缝，请调整至同一块托盘上。');
}

function assertPlacement(box, row, occupied) {
  const extents = ({ id, length, width, height, position: { x, y, z }, rotationY }) => {
    const hx = (rotationY === 90 ? width : length) / 2;
    const hz = (rotationY === 90 ? length : width) / 2;
    return { id, x, z, y, top: y + height, left: x - hx, right: x + hx, front: z - hz, back: z + hz };
  };
  const shape = extents({ ...box, ...row });
  const rectangles = [];
  let center = false;
  for (const other of occupied) {
    const { id, y, top, left, right, front, back } = extents(other);
    const overlap = { left: Math.max(shape.left, left), right: Math.min(shape.right, right),
      front: Math.max(shape.front, front), back: Math.min(shape.back, back) };
    if (overlap.right - overlap.left <= EPSILON || overlap.back - overlap.front <= EPSILON) continue;
    assert(Math.min(shape.top, top) - Math.max(shape.y, y) <= EPSILON, box.id + ' 与 ' + id + ' 重叠。');
    if (Math.abs(top - shape.y) <= EPSILON) {
      rectangles.push(overlap);
      center ||= shape.x >= overlap.left - EPSILON && shape.x <= overlap.right + EPSILON &&
        shape.z >= overlap.front - EPSILON && shape.z <= overlap.back + EPSILON;
    }
  }
  if (shape.y <= EPSILON) return;
  const cuts = [...new Set(rectangles.flatMap(rect => [rect.left, rect.right]))].sort((a, b) => a - b);
  let union = 0;
  for (const [index, right] of cuts.slice(1).entries()) {
    const left = cuts[index];
    const spans = rectangles.filter(rect => rect.left <= left && rect.right >= right).sort((a, b) => a.front - b.front);
    let end = -Infinity;
    for (const span of spans) {
      if (span.back <= end) continue;
      union += (right - left) * (span.back - Math.max(span.front, end));
      end = span.back;
    }
  }
  assert(center && union >= .8 * box.length * box.width - 1e-8, box.id + ' 的实际承托不足或底面中心悬空。');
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
  const area = raw.layout === LAYOUT ? ROW_AREA : SCENE.stackArea;
  const loadArea = raw.layout === LAYOUT ? { ...area, maxHeight:area.maxHeight-PALLET.height } : area;
  assert(['x','z','length','width','maxHeight'].every(key => raw.stackArea?.[key] === area[key]), '当前演示页面只接收交接包里的局部工位尺寸与位置。');
  const existing = raw.actualState?.boxes;
  const incoming = raw.incomingBoxes;
  assert(Number.isSafeInteger(raw.actualState?.version) && raw.actualState.version >= 0 &&
    Array.isArray(existing) && Array.isArray(incoming) && incoming.length <= 30, '旧垛、来料或状态版本格式有误，来料最多 30 件。');
  const seen = new Set();
  assert(raw.layout == null || raw.layout === LAYOUT, '工况使用了未知的作业线布局。');
  for (const box of [...existing, ...incoming]) {
    assert(shortText(box?.id) && !seen.has(box.id), '箱号缺失或重复。');
    seen.add(box.id);
    assert(['length', 'width', 'height'].every(key => Number.isFinite(box[key]) && box[key] > 0), box.id + ' 的尺寸必须为正数。');
    assert(box.weight == null || (Number.isFinite(box.weight) && box.weight >= 0), box.id + ' 的重量有误。');
  }
  for (const box of existing) {
    if (raw.layout) assert(zoneOf(box.zoneId), box.id + ' 的垛位编号无效。');
    assert(finitePose(box.position) && supportedAngle(box.rotationY), box.id + ' 的旧垛位置或朝向无效。');
    assertBounds(box, box, loadArea);
    if (raw.layout === LAYOUT) assertPallet(box, box);
  }
  for (const box of incoming) {
    if (raw.layout) assert(LANES.some(lane => lane.id === box.outlet), box.id + ' 的出料口无效。');
    assert(Array.isArray(box.allowedOrientations) && box.allowedOrientations.length > 0 &&
      box.allowedOrientations.every(supportedAngle), box.id + ' 必须指定允许的 0° 或 90° 朝向。');
  }
  if (raw.layout) assert(LANES.every(lane => incoming.filter(box => box.outlet === lane.id).length <= 10),
    '每条支线的批内缓存最多接收 10 件。');
  return structuredClone(raw);
}

export function readPlan(raw, input) {
  assert(raw?.schemaVersion === PLAN_SCHEMA && shortText(raw.planId) && shortText(raw.source), '请选择 packing-plan/1 格式的方案 JSON。');
  assert(raw.caseId === input.caseId && raw.stateVersion === input.actualState.version, '方案对应的工况或状态版本已变，请按当前状态重新计算。');
  assert((raw.layout ?? null) === (input.layout ?? null), '方案与当前产线布局不同，请重新生成方案。');
  assert(Array.isArray(raw.placements) && Array.isArray(raw.unplaced), '请分别提供有序放置列表和未放置列表。');
  const remaining = new Map(input.incomingBoxes.map(box => [box.id, box]));
  const occupied = new Map();
  function pile(zoneId) {
    if (!occupied.has(zoneId)) occupied.set(zoneId, []);
    return occupied.get(zoneId);
  }
  for (const box of [...input.actualState.boxes].sort((a, b) => a.position.y - b.position.y)) {
    const stack = pile(input.layout ? box.zoneId : undefined);
    assertPlacement(box, box, stack);
    stack.push(box);
  }
  for (const row of raw.placements) {
    const box = remaining.get(row?.boxId);
    assert(box, '方案里有未知或重复箱号。');
    assert(finitePose(row.position) && box.allowedOrientations.includes(row.rotationY), box.id + ' 的目标坐标或朝向有误。');
    const area=input.layout===LAYOUT ? { ...input.stackArea,maxHeight:input.stackArea.maxHeight-PALLET.height } : input.stackArea;
    assertBounds(box, row, area);
    if (input.layout === LAYOUT) assertPallet(box, row);
    if (input.layout) assert(zoneOf(row.zoneId)?.outlet === box.outlet, box.id + ' 的目标垛位不在对应支线。');
    const stack = pile(input.layout ? row.zoneId : undefined);
    const supporters = new Set(['floor', ...stack.map(item => item.id)]);
    assert(Number.isFinite(row.supportRatio) && row.supportRatio >= 0 && row.supportRatio <= 1 &&
      Array.isArray(row.supports) && row.supports.length > 0 &&
      row.supports.every(id => supporters.has(id)), box.id + ' 缺少支撑数据，或支撑物尚未落位。');
    assertPlacement(box, row, stack);
    stack.push({ ...box, ...row });
    remaining.delete(box.id);
  }
  for (const row of raw.unplaced) {
    assert(remaining.has(row?.boxId) && shortText(row.reason), '未放置项缺少原因，或箱号未知、重复。');
    remaining.delete(row.boxId);
  }
  assert(!remaining.size, '方案必须说明每一件新箱的结果。');
  return structuredClone(raw);
}



export function planGeometry(input, plan) {
  if (input.layout) {
    const metrics = ZONES.map(zone => planGeometry({
      actualState: { boxes: input.actualState.boxes.filter(box => box.zoneId === zone.id) },
      incomingBoxes: input.incomingBoxes,
    }, { placements: plan.placements.filter(row => row.zoneId === zone.id) })).filter(Boolean);
    if (!metrics.length) return null;
    const total = key => metrics.reduce((sum,m) => sum+m[key],0);
    const envelope = total('envelope'), voidVolume = total('voidVolume');
    const gaps = metrics.map(m => m.minimumHorizontalGap).filter(gap => gap != null);
    return { envelope, voidVolume, footprint:total('footprint'), height:Math.max(...metrics.map(m=>m.height)),
      fillRatio:envelope ? 1-voidVolume/envelope : 0, minimumHorizontalGap:gaps.length ? Math.min(...gaps) : null };
  }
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
  const footprint = span('x') * span('z');
  const height = span('y');
  const envelope = footprint * height;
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
  return { envelope, footprint, height, fillRatio: envelope ? Math.min(1, volume / envelope) : 0,
    voidVolume: Math.max(0, envelope - volume), minimumHorizontalGap: Number.isFinite(gap) ? gap : null };
}


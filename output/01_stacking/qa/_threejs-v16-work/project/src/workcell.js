import { WORKSPACE } from './arm-workspace.js';

// Illustrative dimensions in metres. Infeed accepts staged cartons at conveyor height.
export const INFEED = { x: -8.07, z: -2.43, length: 6.2, width: 3.22, lanePitch: .81, lanes: 4, transferX: -4.57 };
export const CELL = {
  unloading: INFEED,
  measure: { x: -3.26, z: -2.835, length: 1.24, width: 1.12, bed: .56 },
  buffer: { x: 1.20, z: -2.92, length: 4.45, width: 3.10 },
  aisleZ: WORKSPACE.handoff.z,
  loadBay: { x: 2.16, z: -1.02 },
  handoff: WORKSPACE.handoff,
};
export const BELT = { surface: CELL.measure.bed, halfWidth: .43, endSupport: .34 };
export const BUFFER_HOIST = { minX: -1.98, maxX: 3.63, minZ: -4.66, maxZ: -.82, railY: 1.91,
  home: { x: -1.68, z: CELL.measure.z, y: 1.47, rotationY: 0 } };
export const CART_HOME = { x: 2.75, z: CELL.aisleZ, y: 0, rotationY: 0 };

export function transportIssue(box) {
  return Object.entries(WORKSPACE.transport).some(([key, [min, max]]) => box[key] < min || box[key] > max)
    ? '尺寸超出示意夹具或车台范围，留在设备区外待处理。' : '';
}

export const BELT_LENGTH = BUFFER_HOIST.home.x - INFEED.transferX;
export const SCAN_DISTANCE = CELL.measure.x - INFEED.transferX;

export function beltPose(distance) {
  return { x: INFEED.transferX + Math.max(0, Math.min(distance, BELT_LENGTH)),
    y: BELT.surface, z: CELL.measure.z, rotationY: 0 };
}

export function infeedLane(index) {
  return INFEED.z + (index - (INFEED.lanes - 1) / 2) * INFEED.lanePitch;
}

export function infeedPositions(boxes) {
  const tails = Array(INFEED.lanes).fill(-5.04);
  return new Map(boxes.map((box, index) => {
    const lane = index % INFEED.lanes;
    const x = tails[lane] - box.length / 2;
    tails[lane] -= box.length + .10;
    return [box.id, { x, y: BELT.surface, z: infeedLane(lane), rotationY: 0 }];
  }));
}


export const STAGES = [
  { title: '来料登记', camera: 'receiving', detail: '四条卸货滚筒道排队进料，直行过质检门。' },
  { title: '测量称重', camera: 'inspection', detail: '四道来料共用质检门，桌上小屏显示箱号、外尺寸与质量。' },
  { title: '分流缓存', camera: 'buffer', detail: '弹出式横移带将货箱送入双位积放区，货箱保持原有朝向。' },
  { title: '方案预览', camera: 'work', detail: '将当前垛态和来料交给算法，查看目标位置及未放置原因。' },
  { title: '转运与抓取', camera: 'vehicle', detail: '小车停稳后接收下斜带来箱，驶往轨道机械臂的驻停位。' },
  { title: '旋转与码放', camera: 'handoff', detail: '侧夹随箱子转向并下降，演示落位后更新垛态。' },
  { title: '保存垛态', camera: 'work', detail: '导出已确认垛态和剩余来料，供下一次规划。' },
];

export function stagingPositions(boxes, zone) {
  if (!boxes.length) return new Map();
  const rows = [[]];
  const gap = .13;
  const rowLimit = Math.ceil(Math.sqrt(boxes.length * zone.length / zone.width));
  let used = 0;
  for (const box of boxes) {
    if (used && (used + box.length > zone.length - .15 || rows.at(-1).length >= rowLimit)) {
      rows.push([]);
      used = 0;
    }
    rows.at(-1).push(box);
    used += box.length + gap;
  }
  const widths = rows.map(row => Math.max(0, ...row.map(box => box.width)));
  const total = widths.reduce((sum, width) => sum + width, 0) + gap * (rows.length - 1);
  let depth = zone.z - total / 2;
  const poses = new Map();
  rows.forEach((row, i) => {
    const length = row.reduce((sum, box) => sum + box.length, 0) + gap * Math.max(0, row.length - 1);
    let x = zone.x - length / 2;
    for (const box of row) {
      poses.set(box.id, { x: x + box.length / 2, y: 0, z: depth + widths[i] / 2, rotationY: 0 });
      x += box.length + gap;
    }
    depth += widths[i] + gap;
  });
  return poses;
}





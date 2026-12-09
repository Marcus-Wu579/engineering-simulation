// Diagram layout for the web demo. All positions are illustrative and use metres.
export const CELL = {
  unloading: { x: -8.6, z: -3.8, length: 3.7, width: 2.9 },
  measure: { x: -5.65, z: -2.7, length: 1.8, width: 1.5, bed: .56 },
  buffer: { x: -1.95, z: 2.75, length: 4.5, width: 3.4 },
  aisleZ: -.1,
  handoff: { x: 4.05, z: -.28 },
};

export const BELT = { surface: CELL.measure.bed, halfWidth: .34 };

function bend(from, corner, to) {
  return Array.from({ length: 13 }, (_, index) => {
    const t = index / 12;
    return ['x', 'z'].reduce((point, axis) => {
      point[axis] = (1 - t) ** 2 * from[axis] + 2 * (1 - t) * t * corner[axis] + t ** 2 * to[axis];
      return point;
    }, {});
  });
}

const upstream = { x: -7.15, z: CELL.measure.z };
const firstCorner = { x: -4.15, z: CELL.measure.z };
const lastCorner = { x: firstCorner.x, z: CELL.buffer.z - .15 };
export const BELT_CENTER = [
  upstream,
  ...bend({ x: firstCorner.x - .6, z: firstCorner.z }, firstCorner, { x: firstCorner.x, z: firstCorner.z + .6 }),
  ...bend({ x: lastCorner.x, z: lastCorner.z - .6 }, lastCorner, { x: lastCorner.x + .6, z: lastCorner.z }),
  { x: -2.95, z: lastCorner.z },
];
const distances = BELT_CENTER.reduce((out, point, i) => {
  if (!i) return [0];
  const previous = BELT_CENTER[i - 1];
  out.push(out.at(-1) + Math.hypot(point.x - previous.x, point.z - previous.z));
  return out;
}, []);
export const BELT_LENGTH = distances.at(-1);
export const SCAN_DISTANCE = CELL.measure.x - upstream.x;

export function beltPose(distance) {
  distance = Math.max(0, Math.min(distance, BELT_LENGTH));
  const i = Math.max(1, distances.findIndex(end => end >= distance));
  const a = BELT_CENTER[i - 1];
  const b = BELT_CENTER[i];
  const t = (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
  const heading = Math.atan2(a.z - b.z, b.x - a.x);
  return {
    x: a.x + (b.x - a.x) * t, y: BELT.surface, z: a.z + (b.z - a.z) * t,
    rotationY: heading * 180 / Math.PI,
  };
}


export const STAGES = [
  { title: '卸货登记', camera: 'receiving', detail: '货物进入卸货区，按箱号登记。' },
  { title: '测量称重', camera: 'receiving', detail: '测量门演示读取箱号、尺寸和重量，缺失的重量保留为未知。' },
  { title: '分拣缓存', camera: 'buffer', detail: '货物沿折线输送段进入缓存区，按工况给出的顺序等待。' },
  { title: '方案预览', camera: 'work', detail: '将当前垛态和来料交给算法，查看目标位置及未放置原因。' },
  { title: '转运与抓取', camera: 'handoff', detail: '小车从缓存区接货，经通道送到机械臂交接点。' },
  { title: '旋转与码放', camera: 'handoff', detail: '吸具随箱子转向并下降，演示落位后更新垛态。' },
  { title: '保存垛态', camera: 'work', detail: '导出已确认垛态和剩余来料，供下一次规划。' },
];

export function stagingPositions(boxes, zone) {
  const rows = [[]];
  const gap = .14;
  const rowLimit = boxes.length <= 6 ? Math.ceil(Math.sqrt(boxes.length)) : boxes.length;
  let used = 0;
  for (const box of boxes) {
    if (used && (used + box.length > zone.length - .25 || rows.at(-1).length >= rowLimit)) {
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





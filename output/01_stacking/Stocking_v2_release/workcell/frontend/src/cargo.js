import { SCENE, PROFILES } from './config.js';

export function generateCargo({ count, seed, profile }) {
  if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error('货物数量需要是 1–30 的整数。');
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw new Error('批次种子需要是 0–2147483647 的整数。');
  const ranges = Object.hasOwn(PROFILES, profile) ? PROFILES[profile] : null;
  if (!ranges) throw new Error('请选择已有的尺寸档位。');
  let state = seed;
  function rand() {
    state |= 0; state = state + 0x6D2B79F5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  const sample = ([min, max]) => Math.round((min + rand() * (max - min)) * 1000) / 1000;
  return Array.from({ length: count }, (_, i) => ({
    id: `IN-${String(i + 1).padStart(3, '0')}`,
    length: sample(ranges.length), width: sample(ranges.width), height: sample(ranges.height),
    weight: sample([0.5, 8]), source: 'synthetic-demo',
  }));
}

export function makeCase({ count, seed, profile, existing }) {
  const incomingBoxes = generateCargo({ count, seed, profile });
  const existingBoxes = existing ? [-0.36, 0.36].flatMap((x, i) => [-0.25, 0.25].map((z, j) => ({
    id: `EX-${i * 2 + j + 1}`, length: 0.5, width: 0.35, height: 0.3, weight: 3,
    position: { x, y: 0, z }, rotationY: 0, source: 'synthetic-demo',
  }))) : [];
  return {
    schemaVersion: 'scene-draft/1',
    units: { length: 'm', mass: 'kg', up: 'Y' },
    coordinateConvention: 'existing position is bottom-center, local to stackArea center; incoming boxes have no planned position',
    scene: structuredClone(SCENE),
    generation: { count, seed, profile, distribution: 'synthetic-uniform-within-demo-ranges' },
    capabilities: { optimization: false, robotTrajectoryValidation: false, realPerception: false },
    existingBoxes, incomingBoxes,
  };
}

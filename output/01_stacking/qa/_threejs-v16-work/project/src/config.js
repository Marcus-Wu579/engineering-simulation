export const SCENE = {
  warehouse: { length: 24, width: 16, height: 6, source: 'design-assumption' },
  unloading: { x: -9, z: -3, length: 3, width: 3.2 },
  buffer: { x: -3.5, z: -3, length: 4.8, width: 3.2 },
  stackArea: { x: 5, z: 1.2, length: 2.4, width: 1.6, maxHeight: 1.8, source: 'design-assumption' },
  aisle: { x: -3, z: -0.1, length: 12, width: 2, source: 'design-assumption-not-safety-clearance' },
  agv: { length: 0.8, width: 0.58, height: 0.3, x: 1.8, z: -0.7, source: 'MiR250-AMR-envelope-reference' },
  arm: { x: 5, z: 0, referenceReach: 2.4, source: 'ABB-IRB460-reach-reference-only' },
};

export const PROFILES = {
  mixed: { label: '大小混合', length: [0.2, 0.6], width: [0.15, 0.45], height: [0.15, 0.4] },
  small: { label: '小件为主', length: [0.2, 0.35], width: [0.15, 0.28], height: [0.15, 0.25] },
  large: { label: '大件为主', length: [0.4, 0.6], width: [0.3, 0.45], height: [0.25, 0.4] },
};

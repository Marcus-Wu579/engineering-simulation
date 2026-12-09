import * as THREE from 'three';

const SLAB_THICKNESS = 0.2;
const WALL_THICKNESS = 0.16;
const APRON_DEPTH = 4.8;
const BERTH_LENGTH = 5.6;
const BERTH_WIDTH = 2.4;

function block(parent, geometry, material, size, position) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.set(...size);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function buildWall(parent, geometry, materials, span, height, x, z, rotation) {
  const wall = new THREE.Group();
  wall.position.set(x, 0, z);
  wall.rotation.y = rotation;
  parent.add(wall);

  const skin = WALL_THICKNESS;
  const baseHeight = height * 0.13;
  const windowSill = height * 0.68;
  const lowerHeight = windowSill - baseHeight;
  const windowHeight = height * 0.17;
  const eaveHeight = height - windowSill - windowHeight;
  const bays = Math.min(30, Math.max(1, Math.ceil(span / 4.8)));
  const bayWidth = span / bays;
  const postWidth = Math.min(0.19, bayWidth * 0.14);

  block(wall, geometry, materials.concrete, [span, baseHeight, skin], [0, baseHeight / 2, 0]);
  block(wall, geometry, materials.panel, [span, lowerHeight, skin * 0.82], [0, (windowSill + baseHeight) / 2, 0]);
  block(wall, geometry, materials.steel, [span, eaveHeight, skin], [0, height - eaveHeight / 2, 0]);

  for (let bay = 0; bay < bays; bay += 1) {
    const centre = -span / 2 + (bay + 0.5) * bayWidth;
    const windowY = windowSill + windowHeight / 2;
    block(wall, geometry, materials.glass, [bayWidth - postWidth, windowHeight, skin * 0.5], [centre, windowY, 0]);
    block(wall, geometry, materials.steel, [postWidth * 0.38, windowHeight, skin], [centre, windowY, 0]);
    for (const fraction of [0.25, 0.5, 0.75]) {
      const ribX = centre + (fraction - 0.5) * bayWidth;
      block(wall, geometry, materials.seam, [postWidth * 0.28, lowerHeight, skin * 0.64], [ribX, (windowSill + baseHeight) / 2, skin * 0.18]);
    }
  }

  for (let bay = 0; bay <= bays; bay += 1) {
    const postX = -span / 2 + postWidth / 2 + bay * (span - postWidth) / bays;
    block(wall, geometry, materials.steel, [postWidth, height, skin * 1.25], [postX, height / 2, -skin * 0.18]);
  }
  for (const railY of [windowSill, windowSill + windowHeight]) {
    block(wall, geometry, materials.steel, [span, height * 0.014, skin * 1.25], [0, railY, -skin * 0.18]);
  }
}

function addApronLabel(parent, x, z) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dae6eb';
  ctx.font = '600 64px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('装 卸 区', 256, 64);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 0.625),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  label.rotation.x = -Math.PI / 2;
  label.position.set(x, 0.012, z);
  parent.add(label);
}

export function createWarehouseModel({ length, depth, height }) {
  const model = new THREE.Group();
  model.name = 'cutaway-warehouse';
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.83 });
  const materials = {
    floor: matte(0x405368),
    apron: matte(0x2a3c4c),
    concrete: matte(0x536476),
    panel: matte(0x3b5268),
    seam: matte(0x5b748b),
    steel: matte(0x6a859e),
    glass: new THREE.MeshStandardMaterial({ color: 0x7ea8c3, emissive: 0x396484, emissiveIntensity: 0.22, roughness: 0.4 }),
    white: new THREE.MeshBasicMaterial({ color: 0x8da7b8 }),
    yellow: new THREE.MeshBasicMaterial({ color: 0xf1b954 }),
  };

  const floor = block(model, cube, materials.floor, [length, SLAB_THICKNESS, depth], [0, -SLAB_THICKNESS / 2, 0]);
  floor.name = 'packing-floor';
  const front = depth / 2;
  const apronLength = Math.max(length, BERTH_LENGTH + 0.8);
  const apron = new THREE.Group();
  apron.name = 'loading-apron';
  apron.position.z = front;
  model.add(apron);
  block(apron, cube, materials.apron, [apronLength, SLAB_THICKNESS, APRON_DEPTH], [0, -SLAB_THICKNESS / 2, APRON_DEPTH / 2]);

  const walls = new THREE.Group();
  walls.name = 'warehouse-walls';
  model.add(walls);
  buildWall(walls, cube, materials, length, height, 0, -depth / 2 - WALL_THICKNESS / 2, 0);
  buildWall(walls, cube, materials, depth, height, -length / 2 - WALL_THICKNESS / 2, 0, Math.PI / 2);

  const capacity = new THREE.BoxGeometry(length, height, depth);
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(capacity),
    new THREE.LineBasicMaterial({ color: 0x92c4e7, transparent: true, opacity: 0.32 }),
  );
  capacity.dispose();
  outline.name = 'packing-capacity';
  outline.position.y = height / 2;
  model.add(outline);

  const berthX = -0.28 * (apronLength - BERTH_LENGTH);
  const berthZ = APRON_DEPTH * 0.48;
  const line = 0.07;
  for (const side of [-1, 1]) {
    block(apron, cube, materials.yellow, [BERTH_LENGTH, 0.008, line], [berthX, 0.007, berthZ + side * BERTH_WIDTH / 2]);
    block(apron, cube, materials.yellow, [line, 0.008, BERTH_WIDTH + line], [berthX + side * (BERTH_LENGTH - line) / 2, 0.007, berthZ]);
  }
  const dashCount = Math.min(24, Math.ceil(apronLength / 2.4));
  const dashPitch = apronLength / dashCount;
  for (let i = 0; i < dashCount; i += 1) {
    const x = (i + 0.5) * dashPitch - apronLength / 2;
    block(apron, cube, materials.white, [dashPitch * 0.55, 0.008, line], [x, 0.007, 0.5]);
  }
  addApronLabel(apron, berthX, APRON_DEPTH - 0.62);

  return { model, walls, berth: new THREE.Vector3(berthX, 0, front + berthZ) };
}

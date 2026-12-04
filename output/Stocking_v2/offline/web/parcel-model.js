import * as THREE from 'three';

export function parcelTransform(item, length, depth) {
  // The solver uses the lower corner in millimetres, with Z as height.
  const size = new THREE.Vector3(item.dx / 1000, item.dz / 1000, item.dy / 1000);
  const position = new THREE.Vector3(
    item.x / 1000 - length / 2 + size.x / 2,
    item.z / 1000 + size.y / 2,
    item.y / 1000 - depth / 2 + size.z / 2,
  );
  const matrix = new THREE.Matrix4().makeScale(size.x, size.y, size.z).setPosition(position);
  return { size, position, matrix };
}

export function createParcelGeometry() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const { uv, normal } = geometry.attributes;
  // Atlas tiles for the taped top, labelled faces and plain cardboard faces.
  for (let i = 0; i < uv.count; i += 1) {
    const top = normal.getY(i) > 0.5;
    const labelled = normal.getX(i) > 0.5 || normal.getZ(i) > 0.5;
    const column = labelled ? 1 : 0;
    const row = top || labelled ? 1 : 0;
    uv.setXY(i, (column + 0.015 + uv.getX(i) * 0.97) / 2, (row + 0.015 + uv.getY(i) * 0.97) / 2);
  }
  return geometry;
}

export function createCartonTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b98953';
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = 'rgba(83, 47, 24, .13)';
  for (let i = 0; i < 1800; i += 1) {
    const x = (i * 173 + (i % 7) * 31) % 512;
    const y = (i * 57 + (i % 23) * 11) % 512;
    ctx.fillRect(x, y, 4, 1);
  }
  ctx.strokeStyle = 'rgba(87, 48, 23, .5)';
  ctx.lineWidth = 5;
  for (const [x, y] of [[0, 0], [256, 0], [0, 256]]) ctx.strokeRect(x + 6, y + 6, 244, 244);

  ctx.fillStyle = '#d9b781';
  ctx.fillRect(0, 109, 256, 38);
  ctx.fillStyle = 'rgba(91, 59, 35, .28)';
  ctx.fillRect(0, 127, 256, 2);

  ctx.fillStyle = '#ece4cf';
  ctx.fillRect(323, 39, 126, 68);
  ctx.fillStyle = '#50493f';
  ctx.fillRect(335, 49, 69, 5);
  ctx.fillRect(335, 59, 48, 4);
  for (let x = 337; x < 437; x += 4) ctx.fillRect(x, 73, x % 3 + 1, 24);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

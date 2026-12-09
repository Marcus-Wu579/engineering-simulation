import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const AGV_SPECS = {
  model: 'OTTO Lifter',
  totalLength: 2.841,
  width: 1.201,
  height: 2.155,
  forkLength: 1.234,
  forkWidth: 0.142,
  widthAcrossForks: 0.592,
  groundClearance: 0.045,
  wheelbase: 1.15,
  mastHeight: 2.155,
  payloadKg: 1200,
  massKg: 2521,
  maxSpeed: 1.5,
};

function roundedBox(width, height, depth, radius = 0.03, segments = 3) {
  const maxRadius = Math.min(width, height, depth) / 2 - 0.0005;
  return new RoundedBoxGeometry(width, height, depth, segments, Math.min(radius, maxRadius));
}

function paintBase(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, '#f89c2c');
  gradient.addColorStop(1, '#e8820f');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(139, 65, 7, 0.3)';
  for (let y = 14; y < height; y += 17) {
    for (let x = 14; x < width; x += 17) {
      ctx.beginPath();
      ctx.arc(x, y, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function finishTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function makePanelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  paintBase(ctx, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(28, 18, 8, 0.35)';
  for (let i = 0; i < 4; i += 1) {
    ctx.fillRect(canvas.width - 96, 96 + i * 22, 60, 9);
  }
  return finishTexture(canvas);
}

function makeTowerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  paintBase(ctx, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(112, canvas.height - 70);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#2a1a0b';
  ctx.font = 'bold 118px "Segoe UI", Arial, sans-serif';
  ctx.fillText('OTTO', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(158, canvas.height - 70);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(42, 26, 11, 0.72)';
  ctx.font = '600 26px "Segoe UI", Arial, sans-serif';
  ctx.fillText('AUTONOMOUS FORKLIFT', 0, 0);
  ctx.restore();

  ctx.fillStyle = 'rgba(28, 18, 8, 0.32)';
  for (let i = 0; i < 4; i += 1) {
    ctx.fillRect(canvas.width - 88, 120 + i * 24, 52, 9);
  }
  return finishTexture(canvas);
}

function makeShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 120);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

export function createAgvForklift(specs = AGV_SPECS) {
  const group = new THREE.Group();
  group.name = 'agv-forklift';

  const orange = new THREE.MeshStandardMaterial({ color: 0xef8a1c, roughness: 0.5, metalness: 0.12 });
  const black = new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.62, metalness: 0.2 });
  const charcoal = new THREE.MeshStandardMaterial({ color: 0x282d35, roughness: 0.55, metalness: 0.3 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x565e68, roughness: 0.38, metalness: 0.62 });
  const forkSteel = new THREE.MeshStandardMaterial({ color: 0x3f464e, roughness: 0.45, metalness: 0.55 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.9, metalness: 0.05 });
  const lime = new THREE.MeshStandardMaterial({
    color: 0xc8f542,
    emissive: 0x4a5c10,
    emissiveIntensity: 0.55,
    roughness: 0.5,
  });
  const blue = new THREE.MeshStandardMaterial({
    color: 0x0a2a5e,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.1,
  });
  const beacon = new THREE.MeshStandardMaterial({
    color: 0x3a1c00,
    emissive: 0xff9d00,
    emissiveIntensity: 1.1,
    roughness: 0.4,
  });
  const sticker = new THREE.MeshStandardMaterial({ color: 0xaeb7c2, roughness: 0.75 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.25, metalness: 0.5 });

  const bodyHalfWidth = specs.width / 2;
  const bodyRear = -1.607;
  const bodyFront = -0.1;
  const bodyCenterX = (bodyFront + bodyRear) / 2;
  const bodyLength = bodyFront - bodyRear;

  const skirt = new THREE.Mesh(roundedBox(bodyLength + 0.1, 0.34, specs.width - 0.06, 0.05), black);
  skirt.position.set(bodyCenterX + 0.02, 0.25, 0);
  group.add(skirt);

  const body = new THREE.Mesh(roundedBox(bodyLength, 1.16, specs.width, 0.08), orange);
  body.position.set(bodyCenterX, 1.0, 0);
  group.add(body);

  const rearPanel = new THREE.Mesh(roundedBox(0.12, 0.96, specs.width - 0.1, 0.03), black);
  rearPanel.position.set(bodyRear + 0.01, 1.0, 0);
  group.add(rearPanel);

  const topCap = new THREE.Mesh(roundedBox(bodyLength, 0.16, specs.width - 0.02, 0.05), black);
  topCap.position.set(bodyCenterX, 1.66, 0);
  group.add(topCap);

  const towerDepth = 0.52;
  const tower = new THREE.Mesh(roundedBox(towerDepth, 1.95, specs.width, 0.07), orange);
  tower.position.set(-0.29, 1.095, 0);
  group.add(tower);

  const towerCap = new THREE.Mesh(roundedBox(towerDepth + 0.06, 0.095, specs.width + 0.012, 0.04), black);
  towerCap.position.set(-0.29, 2.107, 0);
  group.add(towerCap);

  const sensorBezel = new THREE.Mesh(roundedBox(0.18, 0.42, 0.56, 0.05), charcoal);
  sensorBezel.position.set(0.05, 1.76, 0);
  group.add(sensorBezel);

  const sensorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.32), glass);
  sensorGlass.position.set(0.145, 1.77, 0);
  group.add(sensorGlass);

  const sensorLight = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.17, 0.22), blue);
  sensorLight.position.set(0.167, 1.77, 0);
  group.add(sensorLight);

  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.5), blue);
  ledStrip.position.set(-0.012, 2.035, 0);
  group.add(ledStrip);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, specs.width - 0.18), lime);
  bumper.position.set(bodyRear - 0.01, 0.13, 0);
  group.add(bumper);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, specs.width - 0.28), lime);
  frontBumper.position.set(-0.005, 0.15, 0);
  group.add(frontBumper);

  for (const side of [-1, 1]) {
    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.1, 0.12),
      new THREE.MeshStandardMaterial({
        color: 0x3a0505,
        emissive: 0xff2d2d,
        emissiveIntensity: 0.7,
        roughness: 0.4,
      }),
    );
    tailLight.position.set(bodyRear - 0.035, 1.2, side * 0.44);
    group.add(tailLight);
  }

  const beaconMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    beacon,
  );
  beaconMesh.position.set(-0.29, 2.158, 0.44);
  group.add(beaconMesh);

  const panelTexture = makePanelTexture();
  const panelMaterial = new THREE.MeshStandardMaterial({ map: panelTexture, roughness: 0.55, metalness: 0.1 });
  const towerTexture = makeTowerTexture();
  const towerMaterial = new THREE.MeshStandardMaterial({ map: towerTexture, roughness: 0.55, metalness: 0.1 });

  for (const side of [-1, 1]) {
    const bodyDecal = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.72), panelMaterial);
    bodyDecal.position.set(bodyCenterX, 1.0, side * (bodyHalfWidth + 0.002));
    bodyDecal.rotation.y = side === 1 ? 0 : Math.PI;
    group.add(bodyDecal);

    const towerDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 1.5), towerMaterial);
    towerDecal.position.set(-0.29, 1.12, side * (bodyHalfWidth + 0.002));
    towerDecal.rotation.y = side === 1 ? 0 : Math.PI;
    group.add(towerDecal);
  }

  const carriage = new THREE.Mesh(roundedBox(0.09, 0.5, 0.66, 0.02), black);
  carriage.position.set(0.02, 0.32, 0);
  group.add(carriage);

  const forkSpacing = (specs.widthAcrossForks - specs.forkWidth) / 2;
  for (const side of [-1, 1]) {
    const z = side * forkSpacing;
    const blade = new THREE.Mesh(roundedBox(specs.forkLength, 0.05, specs.forkWidth, 0.02), forkSteel);
    blade.position.set(specs.forkLength / 2 + 0.02, 0.055, z);
    group.add(blade);

    const heel = new THREE.Mesh(roundedBox(0.16, 0.4, specs.forkWidth, 0.02), forkSteel);
    heel.position.set(0.1, 0.24, z);
    group.add(heel);

    const tip = new THREE.Mesh(roundedBox(0.11, 0.044, specs.forkWidth - 0.014, 0.018), steel);
    tip.position.set(specs.forkLength - 0.03, 0.055, z);
    group.add(tip);

    const label = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.002, 0.085), sticker);
    label.position.set(0.78, 0.081, z);
    group.add(label);

    const forkSensor = new THREE.Mesh(roundedBox(0.09, 0.035, 0.06, 0.012), charcoal);
    forkSensor.position.set(1.1, 0.092, z);
    group.add(forkSensor);

    const loadWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.09, 18), rubber);
    loadWheel.rotation.x = Math.PI / 2;
    loadWheel.position.set(specs.forkLength - 0.16, 0.07, z);
    group.add(loadWheel);
  }

  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.13, 22), rubber);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(-1.12, 0.19, side * 0.47);
    group.add(wheel);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.135, 16), steel);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(-1.12, 0.19, side * 0.47);
    group.add(hub);
  }

  const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 16), rubber);
  caster.rotation.x = Math.PI / 2;
  caster.position.set(0.04, 0.09, 0);
  group.add(caster);

  const vShield = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.72), charcoal);
  vShield.position.set(0.03, 0.5, 0);
  group.add(vShield);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.5, 1.9),
    new THREE.MeshBasicMaterial({
      map: makeShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(-0.1, 0.006, 0);
  shadow.renderOrder = 1;
  group.add(shadow);

  group.userData.specs = specs;
  group.userData.animate = (time) => {
    blue.emissiveIntensity = 1.35 + Math.sin(time * 2.4) * 0.35;
    beacon.emissiveIntensity = Math.sin(time * 4.2) > 0.55 ? 2.1 : 0.35;
  };
  return group;
}

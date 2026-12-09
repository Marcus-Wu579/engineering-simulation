import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createAgvForklift } from './agv.js';
import { createCartonTexture, createParcelGeometry, parcelTransform } from './parcel-model.js';
import { createWarehouseModel } from './warehouse.js';

const el = (id) => document.getElementById(id);
const dom = {
  viewport: el('viewport'),
  dataset: el('datasetSelect'),
  reload: el('reloadBtn'),
  toggleTask: el('toggleTask'),
  toggleSide: el('toggleSide'),
  taskPanel: el('taskPanel'),
  sidePanel: el('sidePanel'),
  colorMode: el('colorMode'),
  heightRange: el('heightRange'),
  heightValue: el('heightValue'),
  toggleEdges: el('toggleEdges'),
  toggleWarehouse: el('toggleWarehouse'),
  toggleGrid: el('toggleGrid'),
  toggleRotate: el('toggleRotate'),
  fit: el('fitBtn'),
  search: el('searchInput'),
  clearSearch: el('clearSearch'),
  toggleAgv: el('toggleAgv'),
  agvFocus: el('agvFocus'),
  legendBar: el('legendBar'),
  legendTitle: el('legendTitle'),
  legendMin: el('legendMin'),
  legendMax: el('legendMax'),
  tooltip: el('tooltip'),
  status: el('status'),
  statCount: el('statCount'),
  statUsed: el('statUsed'),
  statEnvelope: el('statEnvelope'),
  statEnvelopeUtil: el('statEnvelopeUtil'),
  statWarehouseUtil: el('statWarehouseUtil'),
  statWarehouseSize: el('statWarehouseSize'),
  statHeight: el('statHeight'),
  parcelCount: el('parcelCount'),
  parcelSeed: el('parcelSeed'),
  whX: el('whX'),
  whY: el('whY'),
  whZ: el('whZ'),
  iterations: el('iterations'),
  candidates: el('candidates'),
  minSupport: el('minSupport'),
  generateBtn: el('generateBtn'),
  packBtn: el('packBtn'),
  parcelPreview: el('parcelPreview'),
  parcelStatCount: el('parcelStatCount'),
  parcelStatTotal: el('parcelStatTotal'),
  parcelStatAvg: el('parcelStatAvg'),
  parcelStatMax: el('parcelStatMax'),
  parcelList: el('parcelList'),
  parcelListCount: el('parcelListCount'),
  progressWrap: el('progressWrap'),
  progressBar: el('progressBar'),
  jobStatus: el('jobStatus'),
  jobMeta: el('jobMeta'),
  jobLog: el('jobLog'),
};

const state = {
  dataset: null,
  boxes: [],
  colorMode: 'carton',
  showEdges: false,
  showWarehouse: true,
  showGrid: true,
  autoRotate: false,
  heightRatio: 1,
  selected: null,
  hovered: null,
  view: 'iso',
  showAgv: true,
  studio: false,
  parcels: null,
  parcelSpec: null,
  jobId: null,
  jobTimer: null,
  jobActive: false,
};

const sceneState = {
  W: 30,
  D: 20,
  H: 8,
  usedZ: 6,
  minVolume: 1,
  maxVolume: 1,
};

let renderer;
let scene;
let camera;
let controls;
let sceneRoot;
let parcelMesh = null;
let visibleBoxes = [];
let cartonTexture = null;
let edgeLines = null;
let warehouseGroup = null;
let warehouseWalls = null;
let gridHelper = null;
let highlight = null;
let agvGroup = null;
const raycaster = new THREE.Raycaster();
const clock = new THREE.Clock();
const pointer = new THREE.Vector2(-2, -2);
let pointerDirty = false;
let pointerDownAt = null;
let pointerClient = { x: 0, y: 0 };
let statusTimer = null;
let datasetRequest = 0;

const CUBE_EDGES = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];
const VIEW_DIRECTIONS = {
  iso: new THREE.Vector3(0.9, 0.86, 1.2).normalize(),
  top: new THREE.Vector3(0, 1, 0.018).normalize(),
  front: new THREE.Vector3(0, 0.035, 1).normalize(),
  stack: new THREE.Vector3(1, 0.82, 1.05).normalize(),
};

const urlParams = new URLSearchParams(window.location.search);
const initial = {
  dataset: urlParams.get('dataset'),
  color: urlParams.get('color'),
  view: urlParams.get('view'),
};

function fmt(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toFixed(digits);
}

function metres(mm) {
  return mm / 1000;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function initRenderer() {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(dom.viewport.clientWidth, dom.viewport.clientHeight);
  dom.viewport.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070c15);
  scene.fog = new THREE.Fog(0x070c15, 110, 360);

  camera = new THREE.PerspectiveCamera(
    42,
    dom.viewport.clientWidth / Math.max(1, dom.viewport.clientHeight),
    0.1,
    2000,
  );
  camera.position.set(40, 32, 46);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 2;
  controls.maxDistance = 400;
  controls.autoRotateSpeed = 0.75;
  controls.target.set(0, 2.4, 0);

  scene.add(new THREE.AmbientLight(0x8fb4e8, 0.22));
  scene.add(new THREE.HemisphereLight(0xbfdbfe, 0x1f2f4a, 1.0));
  const key = new THREE.DirectionalLight(0xffffff, 1.55);
  key.position.set(70, 110, 50);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x7dd3fc, 0.6);
  fill.position.set(-80, 45, -60);
  scene.add(fill);

  sceneRoot = new THREE.Group();
  scene.add(sceneRoot);

  new ResizeObserver(resize).observe(dom.viewport);

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerleave', () => {
    pointer.set(-2, -2);
    pointerDirty = false;
    state.hovered = null;
    hideTooltip();
    if (state.selected) refreshSelection(false);
    else if (highlight) highlight.visible = false;
  });
  renderer.domElement.addEventListener('pointerdown', (event) => {
    pointerDownAt = { x: event.clientX, y: event.clientY };
  });
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  animate();
}

function resize() {
  const { width, height, left, right } = viewportArea();
  camera.setViewOffset(width, height, (right - left) / 2, 0, width, height);
  renderer.setSize(width, height);
}

function animate() {
  requestAnimationFrame(animate);
  controls.autoRotate = state.autoRotate;
  controls.update();
  if (agvGroup && agvGroup.visible) agvGroup.userData.animate(clock.getElapsedTime());
  if (pointerDirty) {
    pointerDirty = false;
    updateHover();
  }
  renderer.render(scene, camera);
}

function updatePointer(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  pointerClient = { x: event.clientX, y: event.clientY };
}

function onPointerMove(event) {
  updatePointer(event);
  pointerDirty = true;
}

function onPointerUp(event) {
  if (!pointerDownAt) return;
  const moved = Math.hypot(event.clientX - pointerDownAt.x, event.clientY - pointerDownAt.y);
  pointerDownAt = null;
  if (event.button !== 0 || moved > 4) return;
  updatePointer(event);
  pointerDirty = false;
  const box = pickParcel();
  state.hovered = box;
  state.selected = box && box !== state.selected ? box : null;
  refreshSelection();
}

function pickParcel() {
  if (!parcelMesh?.visible || !parcelMesh.count) return null;
  raycaster.setFromCamera(pointer, camera);
  const [hit] = raycaster.intersectObject(parcelMesh, false);
  if (!hit) return null;
  if (warehouseGroup.visible) {
    const [wallHit] = raycaster.intersectObject(warehouseWalls, true);
    if (wallHit && wallHit.distance < hit.distance) return null;
  }
  return visibleBoxes[hit.instanceId];
}

function updateHover() {
  state.hovered = pickParcel();
  refreshSelection();
}

function activeBox() {
  if (state.studio) return null;
  if (state.selected && visibleBoxes.includes(state.selected)) return state.selected;
  if (state.hovered && visibleBoxes.includes(state.hovered)) return state.hovered;
  return null;
}

function refreshSelection(withTooltip = true) {
  const active = activeBox();
  if (!highlight) return;
  if (!active) {
    highlight.visible = false;
    hideTooltip();
    return;
  }
  highlight.visible = true;
  highlight.position.copy(active.position);
  highlight.scale.copy(active.size).multiplyScalar(1.006);
  highlight.material.color.set(state.selected === active ? 0xfacc15 : 0xffffff);
  if (withTooltip) showTooltip(active.data, state.selected === active);
  else hideTooltip();
}

function tooltipHtml(item) {
  const rows = [
    ['位置 x/y/z', `${item.x} / ${item.y} / ${item.z} mm`],
    ['摆放尺寸', `${item.dx} × ${item.dy} × ${item.dz} mm`],
    ['原始尺寸', `${item.original[0]} × ${item.original[1]} × ${item.original[2]} mm`],
    ['底部支撑', `${(item.support * 100).toFixed(1)}%`],
  ];
  const body = rows
    .map(([key, value]) => `<div class="tt-row"><span>${key}</span><b>${value}</b></div>`)
    .join('');
  return `<div class="tt-id">${escapeHtml(item.id)}</div>${body}`;
}

function showTooltip(item, pinned) {
  dom.tooltip.innerHTML = tooltipHtml(item);
  dom.tooltip.classList.toggle('pinned', pinned);
  dom.tooltip.hidden = false;
  const pad = 16;
  const rect = dom.tooltip.getBoundingClientRect();
  let left = pointerClient.x + pad;
  let top = pointerClient.y + pad;
  if (left + rect.width > window.innerWidth - 8) left = pointerClient.x - rect.width - pad;
  if (top + rect.height > window.innerHeight - 8) top = pointerClient.y - rect.height - pad;
  dom.tooltip.style.left = `${Math.max(8, left)}px`;
  dom.tooltip.style.top = `${Math.max(8, top)}px`;
}

function hideTooltip() {
  dom.tooltip.hidden = true;
}

function setStatus(message, kind = 'info', autoHide = 2600) {
  if (statusTimer) clearTimeout(statusTimer);
  dom.status.textContent = message;
  dom.status.className = `status visible${kind === 'error' ? ' error' : kind === 'busy' ? ' busy' : ''}`;
  if (autoHide) {
    statusTimer = setTimeout(() => {
      dom.status.className = 'status';
    }, autoHide);
  }
}

function colorFor(item, mode) {
  const color = new THREE.Color();
  if (mode === 'carton') {
    const tint = 0.82 + 0.18 * ((item.dx + item.dy * 3 + item.dz * 7) % 550) / 550;
    return color.setScalar(tint);
  }
  if (mode === 'uniform') {
    color.set(0x38bdf8);
    return color;
  }
  if (mode === 'volume') {
    const volume = item.dx * item.dy * item.dz;
    const lo = Math.log(Math.max(1, sceneState.minVolume));
    const hi = Math.log(Math.max(1, sceneState.maxVolume));
    const span = hi - lo || 1;
    const t = Math.min(1, Math.max(0, (Math.log(Math.max(1, volume)) - lo) / span));
    color.setHSL((165 + t * 105) / 360, 0.72, 0.5);
    return color;
  }
  const t = Math.min(1, Math.max(0, item.z / 1000 / Math.max(0.001, sceneState.usedZ)));
  color.setHSL((205 - t * 205) / 360, 0.8, 0.5);
  return color;
}

function hexCss(color) {
  return `#${color.getHexString()}`;
}

function buildScene() {
  clearScene();
  const { summary, placements } = state.dataset;
  const warehouse = summary.warehouse_mm || { x: 30000, y: 20000, z: 8000 };
  const used = summary.used_dimensions_mm || warehouse;

  sceneState.W = metres(warehouse.x);
  sceneState.D = metres(warehouse.y);
  sceneState.H = metres(warehouse.z);
  sceneState.usedZ = metres(used.z);

  const volumes = placements.map((p) => p.dx * p.dy * p.dz);
  sceneState.minVolume = volumes.length ? Math.min(...volumes) : 1;
  sceneState.maxVolume = volumes.length ? Math.max(...volumes) : 1;

  state.boxes = placements.map((item) => ({
    data: item,
    ...parcelTransform(item, sceneState.W, sceneState.D),
  }));
  parcelMesh = new THREE.InstancedMesh(createParcelGeometry(), new THREE.MeshLambertMaterial(), state.boxes.length);
  parcelMesh.name = 'stacked-parcels';
  parcelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sceneRoot.add(parcelMesh);

  const { model, walls, berth } = createWarehouseModel({ length: sceneState.W, depth: sceneState.D, height: sceneState.H });
  warehouseGroup = model;
  warehouseWalls = walls;
  warehouseGroup.visible = state.showWarehouse;
  sceneRoot.add(warehouseGroup);
  buildGrid();
  buildAgv(berth);
  buildHighlight();

  state.heightRatio = 1;
  dom.heightRange.value = '1000';
  dom.heightValue.textContent = '全部';
  applyFilter();
  updateLegend();
  updateStats();
  fitCamera(state.view);
}

function buildGrid() {
  const size = Math.max(sceneState.W, sceneState.D) * 1.35;
  gridHelper = new THREE.GridHelper(size, 30, 0x1d4ed8, 0x16233c);
  gridHelper.position.y = 0.004;
  gridHelper.material.transparent = true;
  gridHelper.material.opacity = 0.3;
  gridHelper.visible = state.showGrid;
  sceneRoot.add(gridHelper);
}

function buildAgv(berth) {
  agvGroup = createAgvForklift();
  const centre = new THREE.Box3().setFromObject(agvGroup).getCenter(new THREE.Vector3());
  agvGroup.position.set(berth.x - centre.x, berth.y, berth.z - centre.z);
  agvGroup.visible = state.showAgv;
  sceneRoot.add(agvGroup);
}

function buildHighlight() {
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const geometry = new THREE.EdgesGeometry(cube);
  cube.dispose();
  highlight = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    }),
  );
  highlight.renderOrder = 20;
  highlight.visible = false;
  sceneRoot.add(highlight);
}

function clearScene() {
  if (cartonTexture) {
    parcelMesh.material.map = null;
    cartonTexture.dispose();
    cartonTexture = null;
  }
  state.boxes = [];
  state.hovered = null;
  state.selected = null;
  edgeLines = null;
  warehouseGroup = null;
  warehouseWalls = null;
  gridHelper = null;
  agvGroup = null;
  highlight = null;
  parcelMesh = null;
  visibleBoxes = [];
  for (const child of [...sceneRoot.children]) {
    sceneRoot.remove(child);
    disposeTree(child);
  }
  hideTooltip();
}

function disposeTree(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) [object.material].flat().forEach((material) => materials.add(material));
  });
  for (const geometry of geometries) geometry.dispose();
  const textures = new Set();
  for (const material of materials) {
    if (material.map) textures.add(material.map);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}

function applyFilter() {
  if (!parcelMesh) return;
  const limit = sceneState.usedZ * state.heightRatio + 1e-6;
  visibleBoxes = state.boxes.filter((box) => metres(box.data.z) <= limit);
  parcelMesh.count = visibleBoxes.length;
  visibleBoxes.forEach((box, index) => parcelMesh.setMatrixAt(index, box.matrix));
  parcelMesh.instanceMatrix.needsUpdate = true;
  parcelMesh.computeBoundingBox();
  parcelMesh.computeBoundingSphere();
  updateParcelColors();
  if (state.showEdges) rebuildEdges();
  refreshSelection();
}

function rebuildEdges() {
  if (edgeLines) {
    sceneRoot.remove(edgeLines);
    edgeLines.geometry.dispose();
    edgeLines.material.dispose();
    edgeLines = null;
  }
  if (!state.showEdges) return;
  const positions = [];
  for (const box of visibleBoxes) {
    const corners = cubeCorners(box.position, box.size);
    for (const [a, b] of CUBE_EDGES) {
      positions.push(...corners[a], ...corners[b]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  edgeLines = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: 0x070d17, transparent: true, opacity: 0.55 }),
  );
  edgeLines.visible = !state.studio;
  sceneRoot.add(edgeLines);
}

function cubeCorners(position, scale) {
  const hx = scale.x / 2;
  const hy = scale.y / 2;
  const hz = scale.z / 2;
  const { x, y, z } = position;
  return [
    [x - hx, y - hy, z - hz],
    [x + hx, y - hy, z - hz],
    [x - hx, y + hy, z - hz],
    [x + hx, y + hy, z - hz],
    [x - hx, y - hy, z + hz],
    [x + hx, y - hy, z + hz],
    [x - hx, y + hy, z + hz],
    [x + hx, y + hy, z + hz],
  ];
}

function updateParcelColors() {
  if (!parcelMesh) return;
  const map = state.colorMode === 'carton' ? (cartonTexture ??= createCartonTexture()) : null;
  if (parcelMesh.material.map !== map) {
    parcelMesh.material.map = map;
    parcelMesh.material.needsUpdate = true;
  }
  visibleBoxes.forEach((box, index) => parcelMesh.setColorAt(index, colorFor(box.data, state.colorMode)));
  if (parcelMesh.instanceColor) parcelMesh.instanceColor.needsUpdate = true;
}

function updateLegend() {
  const stops = [];
  if (state.colorMode === 'carton') {
    stops.push('#ad7845', '#d9b781');
    dom.legendTitle.textContent = '纸箱材质';
    dom.legendMin.textContent = '瓦楞纸';
    dom.legendMax.textContent = '封箱胶带';
  } else if (state.colorMode === 'uniform') {
    const color = hexCss(colorFor(null, 'uniform'));
    stops.push(color, color);
    dom.legendTitle.textContent = '配色图例';
    dom.legendMin.textContent = '统一配色';
    dom.legendMax.textContent = '';
  } else {
    for (let i = 0; i <= 4; i += 1) {
      const t = i / 4;
      const sample =
        state.colorMode === 'height'
          ? { z: t * sceneState.usedZ * 1000, dx: 0, dy: 0, dz: 0 }
          : { dx: 1000, dy: 1000, dz: Math.exp(Math.log(sceneState.minVolume) + t * (Math.log(sceneState.maxVolume) - Math.log(sceneState.minVolume))) / 1e6 };
      stops.push(hexCss(colorFor(sample, state.colorMode)));
    }
    if (state.colorMode === 'height') {
      dom.legendTitle.textContent = '高度图例';
      dom.legendMin.textContent = '0 m';
      dom.legendMax.textContent = `${fmt(sceneState.usedZ)} m`;
    } else {
      dom.legendTitle.textContent = '体积图例';
      dom.legendMin.textContent = `${fmt(sceneState.minVolume / 1e9)} m³`;
      dom.legendMax.textContent = `${fmt(sceneState.maxVolume / 1e9)} m³`;
    }
  }
  dom.legendBar.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
  dom.legendBar.classList.add('legend-bar');
}

function updateStats() {
  const s = state.dataset?.summary;
  if (!s) return;
  const used = s.used_dimensions_mm || {};
  dom.statCount.textContent = `${state.dataset.placements.length} / ${s.parcel_count ?? state.dataset.placements.length} 件`;
  const failures = Object.entries(s.unplaced ?? {});
  el('unplacedDetails').hidden = failures.length === 0;
  el('unplacedList').replaceChildren(...failures.map(([id, reason]) => {
    const row = document.createElement('li');
    row.textContent = id + ' · ' + (reason === 'oversize' ? '所有允许朝向均超出仓库尺寸' : '本次搜索未找到可行位置');
    return row;
  }));
  dom.statWarehouseSize.textContent = `${fmt(sceneState.W)} × ${fmt(sceneState.D)} × ${fmt(sceneState.H)} m`;
  dom.statUsed.textContent = used.x
    ? `${fmt(used.x / 1000)} × ${fmt(used.y / 1000)} × ${fmt(used.z / 1000)} m`
    : '—';
  dom.statEnvelope.textContent = s.occupied_envelope_volume_m3 ? `${fmt(s.occupied_envelope_volume_m3)} m³` : '—';
  dom.statEnvelopeUtil.textContent = s.occupied_envelope_utilization
    ? `${fmt(s.occupied_envelope_utilization * 100)}%`
    : '—';
  dom.statWarehouseUtil.textContent = s.warehouse_utilization ? `${fmt(s.warehouse_utilization * 100)}%` : '—';
  dom.statHeight.textContent = used.z ? `${fmt(used.z / 1000)} m` : '—';
}

function fitCamera(view = 'iso') {
  if (!state.dataset) return;
  state.view = view;
  setStudio(false);
  const bounds = parcelMesh.boundingBox.clone();
  if (view !== 'stack' || bounds.isEmpty()) {
    if (warehouseGroup.visible) bounds.expandByObject(warehouseGroup);
    if (agvGroup.visible) bounds.expandByObject(agvGroup);
  }
  if (bounds.isEmpty()) {
    bounds.min.set(-sceneState.W / 2, 0, -sceneState.D / 2);
    bounds.max.set(sceneState.W / 2, sceneState.H, sceneState.D / 2);
  }
  frameBounds(bounds, VIEW_DIRECTIONS[view]);
}

function viewportArea() {
  const width = Math.max(1, dom.viewport.clientWidth);
  const height = Math.max(1, dom.viewport.clientHeight);
  const left = window.innerWidth > 1100 && dom.taskPanel.offsetWidth ? dom.taskPanel.offsetWidth + 16 : 0;
  const right = window.innerWidth > 1100 && dom.sidePanel.offsetWidth ? dom.sidePanel.offsetWidth + 16 : 0;
  return { width, height, left, right };
}

function frameBounds(bounds, direction) {
  const { width, height, left, right } = viewportArea();
  const target = bounds.getCenter(new THREE.Vector3());
  const horizontal = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
  const vertical = new THREE.Vector3().crossVectors(direction, horizontal);
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanX = tanY * Math.max(1, width - left - right) / height;
  const offset = new THREE.Vector3();
  let distance = controls.minDistance;

  // Fit all bounding-box corners into the space between the visible panels.
  for (const [x, y, z] of cubeCorners(target, bounds.getSize(new THREE.Vector3()))) {
    offset.set(x, y, z).sub(target);
    const fitX = Math.abs(offset.dot(horizontal)) / tanX;
    const fitY = Math.abs(offset.dot(vertical)) / tanY;
    distance = Math.max(distance, offset.dot(direction) + 1.1 * Math.max(fitX, fitY));
  }

  controls.target.copy(target);
  controls.maxDistance = Math.max(400, distance * 3);
  camera.position.copy(target).addScaledVector(direction, distance);
  camera.near = Math.max(0.05, distance / 2500);
  camera.far = Math.max(200, distance * 8);
  camera.setViewOffset(width, height, (right - left) / 2, 0, width, height);
  controls.update();
}

function flyTo(point) {
  const offset = camera.position.clone().sub(controls.target);
  controls.target.copy(point);
  camera.position.copy(point).add(offset);
  controls.update();
}

function setStudio(on) {
  state.studio = on;
  if (parcelMesh) parcelMesh.visible = !on;
  if (edgeLines) edgeLines.visible = !on;
  state.hovered = null;
  refreshSelection(false);
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(!on && button.dataset.view === state.view));
  });
}

function focusAgv() {
  if (!agvGroup) return;
  if (!agvGroup.visible) {
    state.showAgv = true;
    dom.toggleAgv.checked = true;
    agvGroup.visible = true;
  }
  setStudio(true);
  frameBounds(new THREE.Box3().setFromObject(agvGroup), new THREE.Vector3(1.2, 0.72, 1.35).normalize());
  setStatus('自动叉车：整机 2 841 × 1 201 × 2 155 mm，货叉长 1 234 mm，载荷 1 200 kg', 'info', 4200);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

async function loadDatasets(preferredName = null) {
  setStatus('正在扫描数据集…', 'busy', 0);
  try {
    const payload = await fetchJson('/api/datasets');
    const datasets = payload.datasets || [];
    dom.dataset.innerHTML = '';
    if (!datasets.length) {
      setStatus('未找到数据集：请先生成包裹并运行堆垛优化', 'error', 0);
      return;
    }
    for (const item of datasets) {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = `${item.name} · ${item.placed_count ?? item.parcel_count}/${item.parcel_count} 件 · ${fmt(item.envelope_m3)} m³`;
      dom.dataset.appendChild(option);
    }
    const exists = (name) => name && datasets.some((item) => item.name === name);
    const previous = state.dataset?.name;
    const chosen = exists(preferredName)
      ? preferredName
      : exists(initial.dataset)
        ? initial.dataset
        : exists(previous)
          ? previous
          : (datasets.find(item => item.placed_count > 0) ?? datasets[0]).name;
    dom.dataset.value = chosen;
    await loadDataset(chosen);
  } catch (error) {
    setStatus(`加载数据集失败：${error.message}`, 'error', 0);
  }
}

async function loadDataset(name) {
  const request = ++datasetRequest;
  setStatus(`正在加载 ${name}…`, 'busy', 0);
  try {
    const payload = await fetchJson(`/api/datasets/${encodeURIComponent(name)}`);
    if (request !== datasetRequest) return;
    state.dataset = payload;
    buildScene();
    dom.search.value = '';
    setStatus(`已加载 ${name}：${payload.placements.length} 件包裹`, 'info');
  } catch (error) {
    if (request !== datasetRequest) return;
    setStatus(`加载 ${name} 失败：${error.message}`, 'error', 0);
  }
}

function locateParcel(query) {
  const text = query.trim().toUpperCase();
  if (!text) return;
  const exact = state.boxes.find((box) => box.data.id.toUpperCase() === text);
  const partial = exact || state.boxes.find((box) => box.data.id.toUpperCase().includes(text));
  if (!partial) {
    setStatus(`未找到包裹：${query}`, 'error');
    return;
  }
  state.selected = partial;
  state.heightRatio = 1;
  dom.heightRange.value = '1000';
  dom.heightValue.textContent = '全部';
  applyFilter();
  if (state.studio) fitCamera('stack');
  const center = partial.position.clone();
  center.y = Math.max(center.y, sceneState.usedZ * 0.25);
  flyTo(center);
  refreshSelection();
  showTooltip(partial.data, true);
  setStatus(`已定位 ${partial.data.id}：${partial.data.dx} × ${partial.data.dy} × ${partial.data.dz} mm`, 'info');
}

function clearSelection() {
  state.selected = null;
  dom.search.value = '';
  refreshSelection();
}

function readSpec() {
  const integers = {
    count: Number(dom.parcelCount.value),
    seed: Number(dom.parcelSeed.value),
    x: Number(dom.whX.value),
    y: Number(dom.whY.value),
    z: Number(dom.whZ.value),
  };
  if (!Number.isInteger(integers.count) || integers.count < 1 || integers.count > 2000) return null;
  if (!Number.isInteger(integers.seed) || integers.seed < 0) return null;
  if (![integers.x, integers.y, integers.z].every((value) => Number.isInteger(value) && value > 0)) return null;
  return {
    count: integers.count,
    seed: integers.seed,
    warehouse: [integers.x, integers.y, integers.z],
  };
}

function specMatches(spec) {
  if (!spec || !state.parcelSpec) return false;
  const current = state.parcelSpec;
  return spec.count === current.count &&
    spec.seed === current.seed &&
    spec.warehouse.every((value, index) => value === current.warehouse[index]);
}

function updatePackAvailability() {
  const spec = readSpec();
  if (state.jobActive) {
    dom.packBtn.disabled = true;
    dom.generateBtn.disabled = true;
    return;
  }
  dom.generateBtn.disabled = false;
  const ready = Boolean(spec && specMatches(spec) && state.parcels);
  dom.packBtn.disabled = !ready;
  if (!state.parcelSpec) {
    setJobStatus('请先生成包裹');
  } else if (!specMatches(spec)) {
    setJobStatus('参数已修改，请重新生成包裹');
  } else if (!state.jobActive) {
    setJobStatus(`包裹已就绪（${state.parcelSpec.count} 件），可生成堆垛方案`);
  }
}

function setJobStatus(text, kind = '') {
  dom.jobStatus.textContent = text;
  dom.jobStatus.className = `job-status${kind ? ` ${kind}` : ''}`;
}

function setJobBusy(busy) {
  state.jobActive = busy;
  updatePackAvailability();
}

function renderParcelPreview(data) {
  state.parcels = data.parcels;
  state.parcelSpec = readSpec();
  dom.parcelPreview.hidden = false;
  dom.parcelStatCount.textContent = `${data.count} 件`;
  dom.parcelStatTotal.textContent = `${fmt(data.total_volume_m3)} m³`;
  dom.parcelStatAvg.textContent = `${fmt(data.avg_volume_m3, 3)} m³`;
  dom.parcelStatMax.textContent = `${data.max_dimension_mm} mm`;
  const limit = 300;
  const rows = data.parcels.slice(0, limit).map((item) =>
    `<div class="parcel-row"><span>${item.id}</span><span>${item.l} × ${item.w} × ${item.h}</span></div>`,
  );
  dom.parcelList.innerHTML = rows.join('');
  dom.parcelListCount.textContent = data.count > limit ? `显示前 ${limit} 件` : `${data.count} 件`;
  dom.parcelList.scrollTop = 0;
}

async function generateParcels() {
  if (state.jobActive) {
    setStatus('正在计算堆垛方案，请等待完成后再重新生成包裹', 'busy', 3000);
    return;
  }
  const spec = readSpec();
  if (!spec) {
    setStatus('请检查参数：数量 1~2000、种子为非负整数、仓库尺寸为正整数（mm）', 'error', 4000);
    return;
  }
  dom.generateBtn.disabled = true;
  setStatus('正在生成包裹…', 'busy', 0);
  setJobStatus('正在生成包裹…');
  try {
    const data = await fetchJson('/api/parcels', {
      method: 'POST',
      body: JSON.stringify({ count: spec.count, seed: spec.seed }),
    });
    resetJobUi();
    renderParcelPreview(data);
    setStatus(`已生成 ${data.count} 件包裹，总体积 ${fmt(data.total_volume_m3)} m³`, 'info', 3600);
  } catch (error) {
    setStatus(`生成包裹失败：${error.message}`, 'error', 4000);
    setJobStatus(`生成包裹失败：${error.message}`, 'error');
  } finally {
    updatePackAvailability();
  }
}

function resetJobUi() {
  if (state.jobTimer) {
    clearTimeout(state.jobTimer);
    state.jobTimer = null;
  }
  state.jobId = null;
  setJobBusy(false);
  dom.progressWrap.hidden = true;
  dom.progressBar.style.width = '0%';
  dom.jobMeta.hidden = true;
  dom.jobLog.hidden = true;
  dom.jobLog.innerHTML = '';
}

async function startPacking() {
  const spec = readSpec();
  if (!state.parcelSpec || !specMatches(spec)) {
    setStatus('请先生成包裹，或重新生成以应用新的参数', 'error', 3200);
    return;
  }
  const iterations = Number(dom.iterations.value);
  const candidates = Number(dom.candidates.value);
  const minSupport = Number(dom.minSupport.value);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 50) {
    setStatus('迭代轮数需为 1~50 的整数', 'error', 3200);
    return;
  }
  if (!Number.isInteger(candidates) || candidates < 50 || candidates > 5000) {
    setStatus('候选点上限需为 50~5000 的整数', 'error', 3200);
    return;
  }
  if (!(minSupport > 0 && minSupport <= 1)) {
    setStatus('最小支撑比例需在 (0, 1] 范围内', 'error', 3200);
    return;
  }

  setJobBusy(true);
  dom.progressWrap.hidden = false;
  dom.progressBar.style.width = '0%';
  dom.jobLog.hidden = true;
  dom.jobLog.innerHTML = '';
  setJobStatus('正在提交计算任务…');
  dom.jobMeta.hidden = true;
  try {
    const payload = await fetchJson('/api/pack', {
      method: 'POST',
      body: JSON.stringify({ ...spec, iterations, candidate_limit: candidates, min_support: minSupport }),
    });
    state.jobId = payload.job_id;
    setStatus(`已提交任务 ${payload.job_id}，正在计算，请查看实时用时和迭代进度…`, 'busy', 0);
    pollJob();
  } catch (error) {
    setJobBusy(false);
    setStatus(`提交任务失败：${error.message}`, 'error', 4000);
    setJobStatus(`提交任务失败：${error.message}`, 'error');
  }
}

function renderJob(job) {
  const total = job.total || 1;
  const ratio = job.status === 'succeeded' ? 1 : Math.min(1, job.iteration / total);
  dom.progressWrap.hidden = false;
  dom.progressBar.style.width = `${(ratio * 100).toFixed(1)}%`;
  setJobStatus(job.message || '计算中…', job.status === 'failed' ? 'error' : job.status === 'succeeded' ? 'success' : '');
  dom.jobMeta.hidden = false;
  dom.jobMeta.textContent = `已用时 ${fmt(job.elapsed, 1)} s · 迭代 ${job.iteration}/${job.total}`;
  if (Array.isArray(job.logs) && job.logs.length) {
    dom.jobLog.hidden = false;
    dom.jobLog.innerHTML = job.logs.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    dom.jobLog.scrollTop = dom.jobLog.scrollHeight;
  }
}

async function pollJob() {
  const jobId = state.jobId;
  if (!jobId) return;
  try {
    const job = await fetchJson(`/api/jobs/${encodeURIComponent(jobId)}`);
    if (state.jobId !== jobId) return;
    renderJob(job);
    if (job.status === 'succeeded') {
      state.jobId = null;
      setJobBusy(false);
      setJobStatus(job.message, 'success');
      if (job.dataset) {
        await loadDatasets(job.dataset);
        setStatus(`堆垛方案已生成并加载：${job.dataset}`, 'info', 4200);
      }
      return;
    }
    if (job.status === 'failed') {
      state.jobId = null;
      setJobBusy(false);
      setJobStatus(`计算失败：${job.error || job.message}`, 'error');
      setStatus(`优化失败：${job.error || job.message}`, 'error', 5000);
      return;
    }
  } catch (error) {
    if (state.jobId !== jobId) return;
    state.jobId = null;
    setJobBusy(false);
    setStatus(`获取任务状态失败：${error.message}`, 'error', 5000);
    return;
  }
  state.jobTimer = setTimeout(pollJob, 800);
}

function togglePanel(panel) {
  if (window.innerWidth <= 1100) {
    panel.classList.toggle('is-open');
    panel.classList.remove('is-hidden');
  } else {
    panel.classList.toggle('is-hidden');
  }
  if (state.dataset) fitCamera(state.view);
}

function wireControls() {
  dom.dataset.addEventListener('change', () => loadDataset(dom.dataset.value));
  dom.reload.addEventListener('click', () => loadDatasets(state.dataset?.name || null));
  dom.toggleTask.addEventListener('click', () => togglePanel(dom.taskPanel));
  dom.toggleSide.addEventListener('click', () => togglePanel(dom.sidePanel));

  dom.generateBtn.addEventListener('click', generateParcels);
  dom.packBtn.addEventListener('click', startPacking);
  [dom.parcelCount, dom.parcelSeed, dom.whX, dom.whY, dom.whZ].forEach((input) => {
    input.addEventListener('input', updatePackAvailability);
  });

  dom.colorMode.addEventListener('change', () => {
    state.colorMode = dom.colorMode.value;
    updateParcelColors();
    updateLegend();
  });

  dom.heightRange.addEventListener('input', () => {
    state.heightRatio = Number(dom.heightRange.value) / 1000;
    const limit = sceneState.usedZ * state.heightRatio;
    dom.heightValue.textContent = state.heightRatio >= 0.999 ? '全部' : `${fmt(limit)} m`;
    applyFilter();
  });

  dom.toggleEdges.addEventListener('change', () => {
    state.showEdges = dom.toggleEdges.checked;
    rebuildEdges();
  });

  dom.toggleWarehouse.addEventListener('change', () => {
    state.showWarehouse = dom.toggleWarehouse.checked;
    if (warehouseGroup) warehouseGroup.visible = state.showWarehouse;
  });

  dom.toggleGrid.addEventListener('change', () => {
    state.showGrid = dom.toggleGrid.checked;
    if (gridHelper) gridHelper.visible = state.showGrid;
  });

  dom.toggleRotate.addEventListener('change', () => {
    state.autoRotate = dom.toggleRotate.checked;
  });

  dom.toggleAgv.addEventListener('change', () => {
    state.showAgv = dom.toggleAgv.checked;
    if (agvGroup) agvGroup.visible = state.showAgv;
  });

  dom.agvFocus.addEventListener('click', focusAgv);

  dom.fit.addEventListener('click', () => fitCamera(state.view));

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => fitCamera(button.dataset.view));
  });

  dom.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') locateParcel(dom.search.value);
  });
  dom.clearSearch.addEventListener('click', clearSelection);
}

function main() {
  if (Object.hasOwn(VIEW_DIRECTIONS, initial.view)) state.view = initial.view;
  if ([...dom.colorMode.options].some((option) => option.value === initial.color)) {
    state.colorMode = initial.color;
    dom.colorMode.value = initial.color;
  }
  updateLegend();
  wireControls();
  initRenderer();
  loadDatasets();
}

main();

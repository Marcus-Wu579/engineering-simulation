import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { READY_TCP, WORKSPACE, solveArmPose } from './arm-workspace.js';

const finish = (color, roughness = .58, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const material = {
  graphite: finish('#26323b'), dark: finish('#18242b'), grey: finish('#43525a'),
  silver: finish('#aebbc2', .4, .5), alloy: finish('#71838b', .44, .42),
  rubber: finish('#171d21', .88), orange: finish('#e7a039', .52),
  orangeDark: finish('#aa6025', .55), teal: finish('#247a77', .48),
  white: finish('#d8e1de'), glass: finish('#15262f', .3),
  green: new THREE.MeshStandardMaterial({ color: '#8ce6ad', emissive: '#45bf7e', emissiveIntensity: .52 }),
  red: new THREE.MeshStandardMaterial({ color: '#f57b58', emissive: '#cf4d3c', emissiveIntensity: .28 }),
};

function part(parent, name, geometry, surface, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, surface);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function block(parent, name, size, position, surface, radius = .012) {
  return part(parent, name, new RoundedBoxGeometry(...size, 2, radius), surface, ...position);
}

function cylinder(parent, name, radii, height, position, surface, sides = 24) {
  return part(parent, name, new THREE.CylinderGeometry(...radii, height, sides), surface, ...position);
}

function cable(parent, name, points, radius) {
  const path = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  return part(parent, name, new THREE.TubeGeometry(path, 14, radius, 5, false), material.rubber);
}

export function buildSideClamp() {
  const model = new THREE.Group();
  model.name = 'parallel-side-clamp';
  const { restGap, jawDrop, jawLength, jawThickness } = WORKSPACE.clamp;
  block(model,'clamp-drive',[.212,.056,.176],[0,.069,0],material.graphite);
  const shafts = [-.045,.045].map(x =>
    block(model,'clamp-guide',[.021,.021,1],[x,.052,0],material.alloy,.007));
  const jaws = [-1,1].map(side => {
    const jaw = new THREE.Group();
    block(jaw,'clamp-jaw',[jawLength,jawDrop+.055,jawThickness],[0,(.055-jawDrop)/2,0],material.orange,.005);
    block(jaw,'grip-pad',[jawLength*.82,jawDrop*.68,.004],[0,-jawDrop*.56,-side*(jawThickness/2-.002)],material.rubber,.0015);
    model.add(jaw);
    return { side, jaw };
  });
  function openTo(gap = restGap) {
    for (const shaft of shafts) shaft.scale.z = gap + 2 * jawThickness;
    for (const { side, jaw } of jaws) jaw.position.z = side * (gap + jawThickness) / 2;
  }
  openTo();
  return { model, openTo };
}

export function buildTransferCart() {
  const cart = new THREE.Group();
  cart.name = 'transfer-cart';
  const deck = WORKSPACE.handoff.deckHeight;
  block(cart, 'lower-chassis', [.67,.10,.43], [0,.123,0], material.graphite, .027);
  block(cart, 'blue-green-body', [.765,.13,.49], [0,.191,0], material.teal, .042);
  block(cart, 'top-cover', [.689,.037,.467], [0,.254,0], material.grey, .019);
  block(cart, 'load-platform', [.625,.026,.444], [0,deck-.013,0], material.alloy, .009);
  // Two flush grip strips and the recessed screw heads share the deck surface.
  for (const side of [-1,1]) {
    block(cart, 'deck-grip-strip', [.542,.003,.027], [0,deck-.0015,side*.161], material.rubber, .0014);
    block(cart, 'side-access-panel', [.30,.064,.012], [0,.195,side*.246], material.grey, .006);
    block(cart, 'side-status-bar', [.138,.012,.009], [0,.225,side*.253], material.green, .004);
    for (const x of [-.13,-.091,-.052,.052,.091,.13]) {
      block(cart, 'side-vent', [.018,.006,.003], [x,.197,side*.253], material.dark, .001);
    }
    block(cart, 'rubber-bumper', [.057,.078,.49], [side*.3715,.147,0], material.rubber, .026);
    for (const z of [-.155,.155]) {
      block(cart, 'end-light', [.012,.021,.088], [side*.386,.221,z], side === 1 ? material.white : material.red, .005);
    }
    block(cart,'sensor-window',[.017,.040,.12],[side*.382,.186,0],material.glass,.005);
  }

  const wheels = [];
  const radius = .074;
  for (const x of [-.257,.257]) for (const side of [-1,1]) {
    const axle = new THREE.Group();
    axle.position.set(x,radius,side*.242);
    axle.rotation.x = side * Math.PI / 2;
    cart.add(axle);
    const wheel = new THREE.Group();
    axle.add(wheel);
    wheels.push({ wheel, side });
    cylinder(wheel, 'road-tire', [radius,radius], .080, [0,0,0], material.rubber, 28);
    cylinder(wheel, 'wheel-rim', [.049,.049], .010, [0,.039,0], material.alloy, 18);
    cylinder(wheel, 'wheel-hub', [.021,.021], .016, [0,.045,0], material.graphite, 12);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5;
      cylinder(wheel, 'lug-nut', [.006,.006], .004, [.031*Math.cos(a),.046,.031*Math.sin(a)], material.silver, 8);
    }
    block(cart,'wheel-mount',[.11,.067,.06],[x,.102,side*.202],material.graphite,.012);
  }
  function roll(distance, turn) {
    for (const { wheel, side } of wheels) wheel.rotation.y += side * (distance + side * turn * .242) / radius;
  }
  return { model: cart, roll };
}

function motor(parent, name, position, radius, width) {
  const [x,y,z] = position;
  const motorPod = cylinder(parent, name, [radius,radius], width, position, material.grey);
  motorPod.rotation.z = Math.PI / 2;
  for (const side of [-1,1]) {
    const face = x + side*(width/2+.009);
    cylinder(parent, name+'-face', [radius*.79,radius*.79], .026, [face,y,z], material.alloy).rotation.z = Math.PI/2;
    cylinder(parent, name+'-cap', [radius*.44,radius*.44], .033, [face,y,z], material.graphite).rotation.z = Math.PI/2;
    for (let i=0;i<6;i++) {
      const theta = i*Math.PI/3;
      const r = radius*.61;
      cylinder(parent,'motor-bolt',[.008,.008],.008,[face+side*.015,y+r*Math.cos(theta),z+r*Math.sin(theta)],material.silver,6).rotation.z = Math.PI/2;
    }
  }
}

function makeLink(parent, name, length, width, depth) {
  const link = new THREE.Group();
  link.name = name;
  parent.add(link);
  const shape = new THREE.Shape();
  shape.moveTo(-width*.47,.06);
  shape.lineTo(width*.47,.06);
  shape.lineTo(width*.53,length*.24);
  shape.lineTo(width*.37,length-.07);
  shape.lineTo(-width*.37,length-.07);
  shape.lineTo(-width*.53,length*.24);
  shape.closePath();
  const skin = new THREE.ExtrudeGeometry(shape, {
    depth, steps:1, bevelEnabled:true, bevelThickness:.013, bevelSize:.011, bevelSegments:2,
  });
  skin.translate(0,0,-depth/2);
  part(link,'cast-link-shell',skin,material.orange);
  for (const side of [-1,1]) {
    block(link,'recessed-side-cover',[.011,length*.58,depth*.58],
      [side*width*.385,length*.48,0],material.orangeDark,.005);
  }
  cable(link, 'link-loom', [
    [0,.035,depth*.42],[0,length*.15,depth*.62],[0,length*.72,depth*.58],[0,length-.035,depth*.47],
  ], .013);
  return link;
}

export function buildWorkcellArm() {
  const model = new THREE.Group();
  model.name = 'palletizing-arm';
  const { shoulder, links: [upper, lower], toolHeight } = WORKSPACE;
  model.position.set(shoulder.x,0,shoulder.z);

  block(model,'anchor-plate',[1.007,.050,.72],[0,.025,0],material.alloy,.013);
  for (const x of [-.429,.429]) for (const z of [-.291,.291]) {
    cylinder(model,'anchor-washer',[.028,.028],.010,[x,.052,z],material.graphite);
    cylinder(model,'anchor-nut',[.020,.020],.023,[x,.066,z],material.silver,6);
  }
  block(model,'grounded-pedestal',[.663,.182,.512],[0,.138,0],material.graphite,.035);
  block(model,'service-cover',[.37,.115,.022],[0,.144,-.258],material.grey,.009);
  cylinder(model,'fixed-bearing',[.269,.283],.060,[0,.25,0],material.alloy);
  block(model,'service-plate',[.135,.047,.005],[0,.157,-.274],material.alloy,.003);
  for (let i=0;i<8;i++) {
    const a = i*Math.PI/4;
    cylinder(model,'slew-ring-bolt',[.008,.008],.012,[.242*Math.cos(a),.282,.242*Math.sin(a)],material.silver,6);
  }

  const turret = new THREE.Group();
  turret.name = 'rotating-support';
  model.add(turret);
  cylinder(turret,'turret-collar',[.241,.257],.069,[0,.312,0],material.grey);
  const cheekHeight = shoulder.y - .30;
  for (const x of [-.132,.132]) {
    block(turret,'shoulder-support-cheek',[.108,cheekHeight,.274],[x,.33+cheekHeight/2,0],material.orange,.043);
  }
  block(turret,'shoulder-crossmember',[.268,.151,.245],[0,.413,-.025],material.orangeDark,.023);
  block(turret,'rear-drive-cover',[.32,.163,.186],[0,.431,-.202],material.grey,.045);
  motor(turret,'shoulder-motor',[0,shoulder.y,0],.154,.337);
  cable(turret,'turret-loom',[[.161,.37,-.176],[.185,.49,-.193],[.14,.65,-.107],[.083,.68,-.04]],.017);

  const first = makeLink(turret,'fixed-upper-link',upper,.214,.201);
  const second = makeLink(turret,'fixed-forearm',lower,.167,.163);
  const elbowHousing = new THREE.Group();
  turret.add(elbowHousing);
  motor(elbowHousing,'elbow-motor',[0,0,0],.122,.244);
  const wristHousing = new THREE.Group();
  turret.add(wristHousing);
  motor(wristHousing,'wrist-motor',[0,0,0],.064,.131);

  const clamp = buildSideClamp();
  const gripper = clamp.model;
  model.add(gripper);
  cylinder(gripper,'wrist-flange',[.049,.049],.034,[0,toolHeight-.012,0],material.alloy);

  const toLocal = (point, yaw) => {
    const dx = point.x-shoulder.x, dz = point.z-shoulder.z;
    return new THREE.Vector3(dx*Math.cos(yaw)-dz*Math.sin(yaw),point.y,dx*Math.sin(yaw)+dz*Math.cos(yaw));
  };
  function setTcp(pose = READY_TCP) {
    const solution = solveArmPose(pose);
    if (!solution) return false;
    const { wrist, elbow } = solution;
    const horizontal = Math.hypot(wrist.x-shoulder.x,wrist.z-shoulder.z);
    const direction = horizontal > 1e-8 ? wrist : elbow;
    const yaw = Math.atan2(direction.x-shoulder.x,direction.z-shoulder.z);
    turret.rotation.y = yaw;
    const shoulderPivot = new THREE.Vector3(0,shoulder.y,0);
    const localElbow = toLocal(elbow,yaw);
    const localWrist = toLocal(wrist,yaw);
    function align(link, origin, target) {
      link.position.copy(origin);
      link.rotation.x = Math.atan2(target.z-origin.z,target.y-origin.y);
    }
    align(first,shoulderPivot,localElbow);
    align(second,localElbow,localWrist);
    elbowHousing.position.copy(localElbow);
    wristHousing.position.copy(localWrist);
    gripper.position.set(pose.x-shoulder.x,pose.y,pose.z-shoulder.z);
    gripper.rotation.y = THREE.MathUtils.degToRad(pose.rotationY);
    clamp.openTo(pose.gap);
    return true;
  }

  setTcp();
  return { model, setTcp };
}




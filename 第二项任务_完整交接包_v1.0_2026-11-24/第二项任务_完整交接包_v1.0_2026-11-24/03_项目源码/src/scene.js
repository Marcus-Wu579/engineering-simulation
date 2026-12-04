import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { SCENE } from './config.js';
import { BELT, BELT_LENGTH, CELL, beltPose } from './workcell.js';
import { WORKSPACE } from './arm-workspace.js';
import { buildTransferCart, buildWorkcellArm } from './equipment-models.js';

const material = (color, extra={}) => new THREE.MeshStandardMaterial({color, roughness:0.8,...extra});
const mats = { floor: material('#D8DDD5'), wall: material('#E5E8E1'), steel: material('#8A9992'),
  dark: material('#344A42'), orange: material('#CF8641'), rubber: material('#27352E'),
  box: material('#BF9360'), placed: material('#38A6A2'), old: material('#D8CFB8'), tape: material('#DAC6A1') };

function cube(parent,name,sx,sy,sz,x,y,z,mat){
  const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat);
  m.name=name;m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
}
function cylinder(parent,name,r,h,x,y,z,mat){
  const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,24),mat);m.name=name;m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
}
function rod(parent,name,end,r,mat){
  const vec=new THREE.Vector3(...end);const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,vec.length(),16),mat);
  m.name=name;m.position.copy(vec).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),vec.normalize());m.castShadow=true;parent.add(m);
}
function joint(parent,name,r){const m=new THREE.Mesh(new THREE.SphereGeometry(r,20,12),mats.dark);m.name=name;m.castShadow=true;parent.add(m);}

export function buildAssets(equipment = null){
  const wh=SCENE.warehouse;
  const warehouse=new THREE.Group();warehouse.name='warehouse_shell';
  cube(warehouse,'floor',wh.length,.08,wh.width,0,-.04,0,mats.floor);
  cube(warehouse,'rear_wall',wh.length,wh.height/2,.1,0,wh.height/4,-wh.width/2-.05,mats.wall);
  cube(warehouse,'left_wall',.1,wh.height/2,wh.width,-wh.length/2-.05,wh.height/4,0,mats.wall);
  for(const x of [-wh.length/2,0,wh.length/2]) for(const z of [-wh.width/2,wh.width/2]){
    cube(warehouse,'column',.15,wh.height,.15,x,wh.height/2,z,mats.steel);
  }
  for(const x of [-wh.length/2,0,wh.length/2])cube(warehouse,'roof_beam',.12,.15,wh.width,x,wh.height,0,mats.steel);
  const agv=equipment?.cart.model ?? new THREE.Group();
  if (!equipment) {
  agv.name='vehicle_demo';
  cube(agv,'chassis',.8,.18,.52,0,.21,0,mats.dark);
  cube(agv,'top_plate',.72,.03,.48,0,.285,0,mats.steel);
  for(const x of [-.25,.25])for(const z of [-.26,.26]){const wheel=cylinder(agv,'wheel',.09,.06,x,.09,z,mats.rubber);wheel.rotation.x=Math.PI/2;}
  cube(agv,'front_indicator',.012,.045,.3,.394,.2,0,material('#6FC8AC'));
  agv.scale.set(SCENE.agv.length/.8,SCENE.agv.height/.3,SCENE.agv.width/.58);
  }
  const arm=equipment?.arm.model ?? new THREE.Group();
  if (!equipment) {
  arm.name='palletizer_demo';
  cylinder(arm,'base',.28,.35,0,.175,0,mats.dark);
  const shoulder=new THREE.Group();shoulder.name='shoulder';shoulder.position.y=.43;arm.add(shoulder);joint(shoulder,'shoulder_joint',.17);
  rod(shoulder,'upper_link',[0,1,.2],.11,mats.orange);
  const elbow=new THREE.Group();elbow.name='elbow';elbow.position.set(0,1,.2);shoulder.add(elbow);joint(elbow,'elbow_joint',.14);
  rod(elbow,'forearm',[0,-.2,.9],.09,mats.orange);
  const wrist=new THREE.Group();wrist.name='wrist';wrist.position.set(0,-.2,.9);elbow.add(wrist);joint(wrist,'wrist_joint',.115);
  const gripper=new THREE.Group();gripper.name='gripper';gripper.position.y=-.17;wrist.add(gripper);
  cube(gripper,'gripper_head',.38,.09,.22,0,0,0,mats.dark);
  cube(gripper,'finger_left',.04,.22,.2,-.17,-.13,0,mats.steel);
  cube(gripper,'finger_right',.04,.22,.2,.17,-.13,0,mats.steel);
  }
  const box=new THREE.Group();box.name='box_unit_bottom_center';cube(box,'box',1,1,1,0,.5,0,mats.box);
  return {warehouse,agv,arm,box};
}

export function initScene(host,onSelect,{execution=false}={}){
  const scene=new THREE.Scene();scene.background=new THREE.Color('#EFF1ED');
  const camera=new THREE.PerspectiveCamera(42,1,.05,150);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:!execution});
  renderer.setPixelRatio(Math.min(devicePixelRatio,execution ? 1.25 : 2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;host.append(renderer.domElement);
  const labels=new CSS2DRenderer();labels.domElement.style.cssText='position:absolute;inset:0;pointer-events:none';host.append(labels.domElement);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxPolarAngle=Math.PI/2-.03;controls.minDistance=1.5;controls.maxDistance=60;
  scene.add(new THREE.HemisphereLight('#ffffff','#9AA790',2.3));const sun=new THREE.DirectionalLight('#fff9ed',3);
  sun.position.set(-3,14,7);sun.castShadow=true;sun.shadow.mapSize.setScalar(execution ? 1024 : 2048);sun.shadow.camera.left=-16;sun.shadow.camera.right=16;sun.shadow.camera.top=12;sun.shadow.camera.bottom=-12;sun.shadow.normalBias=.025;scene.add(sun);
  const equipment = execution ? { cart: buildTransferCart(), arm: buildWorkcellArm() } : null;
  const assets=buildAssets(equipment);scene.add(assets.warehouse);
  assets.agv.position.set(SCENE.agv.x,0,SCENE.agv.z);scene.add(assets.agv);
  assets.arm.position.set(SCENE.arm.x,0,SCENE.arm.z);scene.add(assets.arm);
  const helperLabels=[];
  function label(text,x,z,arm=false){const el=document.createElement('div');el.className='zone-label'+(arm?' arm':'');el.textContent=text;const object=new CSS2DObject(el);object.position.set(x,.05,z);scene.add(object);helperLabels.push(object);return object;}
  function zone(spec,color,title){
    const plane=new THREE.Mesh(new THREE.PlaneGeometry(spec.length,spec.width),material(color,{transparent:true,opacity:.5,side:THREE.DoubleSide}));plane.rotation.x=-Math.PI/2;plane.position.set(spec.x,.006,spec.z);scene.add(plane);
    const points=[[-spec.length/2,-spec.width/2],[spec.length/2,-spec.width/2],[spec.length/2,spec.width/2],[-spec.length/2,spec.width/2]].map(([x,z])=>new THREE.Vector3(x+spec.x,.015,z+spec.z));
    scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:'#68887B'})));
    label(title,spec.x,spec.z+spec.width/2+.28);
  }
  if (execution) {
    zone(CELL.unloading,'#9FBCD0','卸货登记');
    zone(CELL.measure,'#ACCCD6','测量称重 · 示意');
    zone(CELL.buffer,'#B1D1BC','分拣缓存');
    zone(SCENE.stackArea,'#D8BD88','开放堆垛区');
    const gate = CELL.measure;
    const frame = material('#567071');
    const edge = material('#b9cbc7');
    const surface = material('#456466', { side: THREE.DoubleSide });
    const samples = Array.from({length: 121},(_, i) => beltPose(BELT_LENGTH * i / 120));
    const offset = (pose, side, y) => {
      const heading = THREE.MathUtils.degToRad(-pose.rotationY);
      return new THREE.Vector3(pose.x - Math.sin(heading)*side, y, pose.z + Math.cos(heading)*side);
    };
    const vertices = samples.flatMap(pose => [-BELT.halfWidth, BELT.halfWidth]
      .flatMap(side => offset(pose,side,BELT.surface).toArray()));
    const indices = [];
    for (let i = 0; i < samples.length - 1; i++) {
      const a = 2*i;
      indices.push(a,a+1,a+2,a+2,a+1,a+3);
    }
    const track = new THREE.BufferGeometry();
    track.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    track.setIndex(indices);
    track.computeVertexNormals();
    const beltMesh = new THREE.Mesh(track,surface);
    beltMesh.receiveShadow = true;
    scene.add(beltMesh);
    const railMaterial = new THREE.MeshStandardMaterial({color:edge.color,roughness:.65});
    for (const side of [-BELT.halfWidth, BELT.halfWidth]) {
      const curve = new THREE.CatmullRomCurve3(samples.map(pose => offset(pose,side,BELT.surface+.033)));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve,140,.028,6,false),railMaterial));
    }
    const lines = [];
    for (let d = .12; d < BELT_LENGTH; d += .13) {
      const pose = beltPose(d);
      lines.push(offset(pose,-BELT.halfWidth+.035,BELT.surface+.003),offset(pose,BELT.halfWidth-.035,BELT.surface+.003));
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines),
      new THREE.LineBasicMaterial({color:'#6e9292',transparent:true,opacity:.48})));
    for (let d = .15; d < BELT_LENGTH; d += 1.05) {
      const pose = beltPose(d);
      for (const side of [-.25,.25]) {
        const foot = offset(pose,side,BELT.surface/2);
        cube(scene,'belt-stand',.065,BELT.surface,.065,foot.x,foot.y,foot.z,frame);
      }
      const brace = cube(scene,'belt-brace',.085,.09,.68,pose.x,BELT.surface-.065,pose.z,frame);
      brace.rotation.y = THREE.MathUtils.degToRad(pose.rotationY);
    }
    for (const side of [-.43,.43]) {
      cube(scene,'scanner-post',.1,1.26,.1,gate.x,.63,gate.z+side,frame);
      cube(scene,'scanner-foot',.22,.04,.18,gate.x,.02,gate.z+side,frame);
    }
    cube(scene,'scanner-head',.13,.13,.97,gate.x,1.25,gate.z,frame);
    const beam = cube(scene,'scan-beam',.012,.59,.69,gate.x,BELT.surface+.3,gate.z,material('#26c6df',{transparent:true,opacity:.35,depthWrite:false}));
    beam.visible = false;
    scene.userData.scanBeam = beam;

    const route = [{x:CELL.buffer.x,z:CELL.buffer.z-.55},{x:CELL.buffer.x,z:CELL.aisleZ},CELL.handoff];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(route.map(p=>new THREE.Vector3(p.x,.035,p.z))),new THREE.LineDashedMaterial({color:'#498276',dashSize:.16,gapSize:.09}));
    line.computeLineDistances(); scene.add(line);
  } else {
    zone(SCENE.unloading,'#C8C9BB','卸货点');
    zone(SCENE.buffer,'#B6C9BC','来料缓存区');
    zone(SCENE.stackArea,'#D3BC91','开放堆垛区域');
  }
  if (execution) {
    const dock = WORKSPACE.handoff;
    zone({ ...dock, length: 1.08, width: .78 }, '#acc6d3', '固定交接位');
    const stop = material('#de9d30');
    for (const z of [dock.z-.385,dock.z+.385]) cube(scene,'dock-lane-mark',1.02,.007,.045,dock.x,.024,z,stop);
  }

  if (!execution) for(const z of [SCENE.aisle.z-SCENE.aisle.width/2,SCENE.aisle.z+SCENE.aisle.width/2]){cube(scene,'aisle_mark',SCENE.aisle.length,.005,.04,SCENE.aisle.x,.01,z,material('#D3BC71'));}
  const agvLabel = label('搬运小车', SCENE.agv.x, SCENE.agv.z - .5); label(execution ? '机械臂' : '机械臂示意',SCENE.arm.x+(execution ? .62 : 0),SCENE.arm.z+(execution ? -.23 : .42),true);
  const displayReach = execution ? WORKSPACE.links[0] + WORKSPACE.links[1] - WORKSPACE.reserve : SCENE.arm.referenceReach;
  const circlePoints=Array.from({length:65},(_,i)=>new THREE.Vector3(SCENE.arm.x+Math.cos(i/64*Math.PI*2)*displayReach,.025,SCENE.arm.z+Math.sin(i/64*Math.PI*2)*displayReach));
  const reach=new THREE.Line(new THREE.BufferGeometry().setFromPoints(circlePoints),new THREE.LineDashedMaterial({color:'#AC845A',dashSize:.12,gapSize:.1}));reach.computeLineDistances();scene.add(reach);
  const dimensionLabels=[label(`仓库展示范围 ${SCENE.warehouse.length} × ${SCENE.warehouse.width} m`,0,SCENE.warehouse.width/2-.9),label(`堆垛区域 ${SCENE.stackArea.length} × ${SCENE.stackArea.width} m`,SCENE.stackArea.x,SCENE.stackArea.z+SCENE.stackArea.width/2+.9)];dimensionLabels.forEach(l=>l.visible=false);
  const goods=new THREE.Group();goods.name='cargo';scene.add(goods);let pickables=[];let selection=null;let lastData=null;
  const outline=new THREE.Box3Helper(new THREE.Box3(),0x007A83);outline.visible=false;scene.add(outline);
  function update(data){
    while(goods.children.length){const obj=goods.children[0];goods.remove(obj);obj.traverse(o=>{if(o.geometry)o.geometry.dispose();});}
    pickables=[];selection=null;outline.visible=false;lastData=data; clearPreview(); moveAgv(SCENE.agv.x, SCENE.agv.z); armTool(null); scan(false);
    function add(box,x,y,z,kind){
      const mesh=cube(goods,box.id,box.length,box.height,box.width,x,y+box.height/2,z,kind==='existing'?mats.old:mats.box);
      mesh.rotation.y = THREE.MathUtils.degToRad(box.rotationY ?? 0); mesh.userData={box,kind};pickables.push(mesh);
      cube(mesh,'packing_tape',.035,.002,box.width,0,box.height/2+.001,0,mats.tape);
    }
    data.incomingBoxes.forEach((b,i)=>{
      const pose=data.staging?.get(b.id);
      add(b,pose?.x ?? SCENE.buffer.x+(i%6-2.5)*.7,pose?.y ?? 0,pose?.z ?? SCENE.buffer.z+(Math.floor(i/6)-2)*.55,'incoming');
    });
    data.existingBoxes.forEach(b=>add(b,b.position.x+SCENE.stackArea.x,b.position.y,b.position.z+SCENE.stackArea.z,'existing'));
  }
  const previews = new THREE.Group();
  scene.add(previews);
  const previewMaterial = material('#087c83', { transparent: true, opacity: .28, depthWrite: false });
  function clearPreview() {
    for (const mesh of [...previews.children]) {
      mesh.geometry.dispose();
      previews.remove(mesh);
    }
  }
  function preview(rows) {
    clearPreview();
    for (const { box, position, rotationY } of rows) {
      const mesh = cube(previews, box.id, box.length, box.height, box.width,
        SCENE.stackArea.x + position.x, position.y + box.height / 2, SCENE.stackArea.z + position.z, previewMaterial);
      mesh.rotation.y = THREE.MathUtils.degToRad(rotationY);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    }
  }
  function boxPose(id) {
    const mesh = pickables.find(item => item.name === id);
    return mesh ? { x: mesh.position.x, y: mesh.position.y - mesh.userData.box.height / 2,
      z: mesh.position.z, rotationY: THREE.MathUtils.radToDeg(mesh.rotation.y) } : null;
  }
  function moveBox(id, pose, landed = false) {
    const mesh = pickables.find(item => item.name === id);
    if (!mesh) return;
    mesh.position.set(pose.x, pose.y + mesh.userData.box.height / 2, pose.z);
    mesh.rotation.y = THREE.MathUtils.degToRad(pose.rotationY);
    mesh.material = landed ? mats.placed : mats.box;
    if (landed) {
      mesh.userData.kind = 'placed';
      const target = previews.getObjectByName(id);
      if (target) target.visible = false;
    }
    if (selection === mesh) outline.box.setFromObject(mesh);
  }
  function agvPose() {
    return { x: assets.agv.position.x, y: 0, z: assets.agv.position.z, rotationY: THREE.MathUtils.radToDeg(assets.agv.rotation.y) };
  }
  function moveAgv(x, z, rotationY = 0) {
    const yaw = THREE.MathUtils.degToRad(rotationY);
    const distance = (x-assets.agv.position.x)*Math.cos(yaw) - (z-assets.agv.position.z)*Math.sin(yaw);
    equipment?.cart.roll(distance);
    assets.agv.position.set(x, 0, z);
    assets.agv.rotation.y = yaw;
    agvLabel.position.set(x, .05, z - .5);
  }

  function armTool(pose) {
    equipment?.arm.setTcp(pose ?? undefined);
  }

  function scan(on) {
    if (scene.userData.scanBeam) scene.userData.scanBeam.visible = on;
  }

  const ray=new THREE.Raycaster();let start={x:0,y:0};
  renderer.domElement.addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY};});
  renderer.domElement.addEventListener('pointerup',e=>{
    if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)return;
    const rect=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-((e.clientY-rect.top)/rect.height)*2+1),camera);
    const hits=ray.intersectObjects(pickables,false);selection=hits[0]?.object||null;
    outline.visible=!!selection;if(selection){outline.box.setFromObject(selection);onSelect(selection.userData);}else onSelect(null);
  });
  const views={overall:{p:[19,18,23],t:[-1,0,0]},cell:execution ? {p:[7.3,2.55,3.67],t:[4.65,.67,.33]} : {p:[10,7,10],t:[4.7,.5,.7]},work:{p:[4.2,14,14],t:[-2,0,-.15]},top:{p:[-2,25,.1],t:[-2,0,0]},receiving:{p:[-3.4,6.6,2.8],t:[-7.2,.4,-3]},buffer:{p:[1.5,6.7,7.4],t:[-2.7,.1,1.5]},handoff:{p:[7.3,3.1,4.4],t:[4.55,.63,.55]}};
  let transition=null;
  function view(name,immediate=false){const cart=assets.agv.position;const v=name==='vehicle'
    ? {p:[cart.x+1.24,1.18,cart.z+1.78],t:[cart.x,.18,cart.z]} : views[name];if(!v)return;if(immediate){camera.position.set(...v.p);controls.target.set(...v.t);}else transition={start:performance.now(),from:camera.position.clone(),to:new THREE.Vector3(...v.p),fromTarget:controls.target.clone(),toTarget:new THREE.Vector3(...v.t)};}
  view('overall',true);
  const resize=()=>{const {width,height}=host.getBoundingClientRect();renderer.setSize(width,height);labels.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();};new ResizeObserver(resize).observe(host);resize();
  renderer.setAnimationLoop(()=>{if(transition){const t=Math.min(1,(performance.now()-transition.start)/550);const ease=1-(1-t)**3;camera.position.lerpVectors(transition.from,transition.to,ease);controls.target.lerpVectors(transition.fromTarget,transition.toTarget,ease);if(t===1)transition=null;}controls.update();renderer.render(scene,camera);labels.render(scene,camera);});
  async function exportAsset(name){const original=assets[name];if(!original)throw new Error('Unknown asset');const clone=original.clone(true);clone.position.set(0,0,0);const result=await new GLTFExporter().parseAsync(clone,{binary:true});return Array.from(new Uint8Array(result));}
  function projectBox(id){const mesh=pickables.find(m=>m.userData.box.id===id);if(!mesh)return null;const v=mesh.getWorldPosition(new THREE.Vector3()).project(camera);const r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};}
  return {update,view,exportAsset,projectBox,preview,boxPose,moveBox,moveAgv,agvPose,armTool,scan,dimensions(show){dimensionLabels.forEach(l=>l.visible=show);},getData:()=>lastData,ready:true};
}









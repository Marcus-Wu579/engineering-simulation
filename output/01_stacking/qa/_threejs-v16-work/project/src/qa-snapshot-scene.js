import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { SCENE } from './config.js';
import { BUFFER_FRONT, EXCEPTION_Z, INFEED_ROWS, INSPECTION_X, LANES, LOAD_X, PALLET, REVIEW_X, ROW_AREA, zoneOf } from './rail-layout.js';
import { buildRailScene } from './rail-scene.js';

const material = (color, extra={}) => new THREE.MeshStandardMaterial({color, roughness:0.8,...extra});
const mats = { floor: material('#D8DDD5'), wall: material('#E5E8E1'), steel: material('#8A9992'),
  dark: material('#344A42'), orange: material('#CF8641'), rubber: material('#27352E'),
  box: material('#BF9360'), rejected: material('#C88A49'), placed: material('#38A6A2'), old: material('#D8CFB8'), tape: material('#DAC6A1') };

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

export function buildAssets(equipment = null, execution = false){
  const wh=SCENE.warehouse;
  const left=-wh.length/2-(execution ? .8 : 0), right=wh.length/2;
  const rear=-wh.width/2-(execution ? 1.7 : 0), front=wh.width/2;
  const length=right-left, width=front-rear;
  const midX=(left+right)/2, midZ=(rear+front)/2;
  const warehouse=new THREE.Group();warehouse.name='warehouse_shell';
  cube(warehouse,'floor',length,.08,width,midX,-.04,midZ,mats.floor);
  cube(warehouse,'rear_wall',length,wh.height/2,.1,midX,wh.height/4,rear-.05,mats.wall);
  cube(warehouse,'left_wall',.1,wh.height/2,width,left-.05,wh.height/4,midZ,mats.wall);
  for(const x of [left,0,right]) for(const z of [rear,front]){
    cube(warehouse,'column',.15,wh.height,.15,x,wh.height/2,z,mats.steel);
  }
  for(const x of [left,0,right]) cube(warehouse,'roof_beam',.12,.15,width,x,wh.height,midZ,mats.steel);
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

export function initScene(host,onSelect,{execution=false,onHover}={}){
  const scene=new THREE.Scene();scene.background=new THREE.Color('#EFF1ED');
  const camera=new THREE.PerspectiveCamera(42,1,.05,150);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:!execution});
  renderer.setPixelRatio(Math.min(devicePixelRatio,execution ? 1.25 : 2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;host.append(renderer.domElement);
  const labels=new CSS2DRenderer();labels.domElement.style.cssText='position:absolute;inset:0;pointer-events:none';host.append(labels.domElement);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxPolarAngle=Math.PI/2-.03;controls.minDistance=1.5;controls.maxDistance=60;
  scene.add(new THREE.HemisphereLight('#ffffff','#9AA790',2.3));const sun=new THREE.DirectionalLight('#fff9ed',3);
  sun.position.set(-3,14,7);sun.castShadow=true;sun.shadow.mapSize.setScalar(execution ? 1024 : 2048);sun.shadow.camera.left=-16;sun.shadow.camera.right=16;sun.shadow.camera.top=12;sun.shadow.camera.bottom=-12;sun.shadow.normalBias=.025;scene.add(sun);

  const assets=buildAssets(null,execution);scene.add(assets.warehouse);
  assets.agv.position.set(SCENE.agv.x,0,SCENE.agv.z);if(!execution)scene.add(assets.agv);
  assets.arm.position.set(SCENE.arm.x,0,SCENE.arm.z);if(!execution)scene.add(assets.arm);
  const hoverAreas = [];

  function label(text,x,z,arm=false){const el=document.createElement('div');el.className='zone-label'+(arm?' arm':'');el.textContent=text;const object=new CSS2DObject(el);object.position.set(x,.05,z);scene.add(object);return object;}
  function hoverArea(spec,id,title){
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(spec.length,spec.hoverHeight ?? .12,spec.width));
    mesh.visible = false;
    mesh.position.set(spec.x,(spec.hoverHeight ?? .12)/2,spec.z);
    mesh.userData={id,title};
    scene.add(mesh);
    hoverAreas.push(mesh);
    return mesh;
  }
  function zone(spec,color,title,id){
    const plane=new THREE.Mesh(new THREE.PlaneGeometry(spec.length,spec.width),material(color,{transparent:true,opacity:.5,side:THREE.DoubleSide}));plane.name=title;plane.rotation.x=-Math.PI/2;plane.position.set(spec.x,.006,spec.z);scene.add(plane);
    const points=[[-spec.length/2,-spec.width/2],[spec.length/2,-spec.width/2],[spec.length/2,spec.width/2],[-spec.length/2,spec.width/2]].map(([x,z])=>new THREE.Vector3(x+spec.x,.015,z+spec.z));
    scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:'#68887B'})));
    if(execution) hoverArea(spec,id,title);
    else label(title,spec.x,spec.z+spec.width/2+.28);
  }
  const equipment = new THREE.Group();
  equipment.name = 'conveyor-workcell equipment';
  if(execution) scene.add(equipment);
  const rail = execution ? buildRailScene(equipment,zone,hoverArea,cube,material) : null;
  if (!execution) {
    zone(SCENE.unloading,'#C8C9BB','卸货点');
    zone(SCENE.buffer,'#B6C9BC','来料缓存区');
    zone(SCENE.stackArea,'#D3BC91','开放堆垛区域');
    for(const z of [SCENE.aisle.z-SCENE.aisle.width/2,SCENE.aisle.z+SCENE.aisle.width/2])
      cube(scene,'aisle_mark',SCENE.aisle.length,.005,.04,SCENE.aisle.x,.01,z,material('#D3BC71'));
    label('搬运小车',SCENE.agv.x,SCENE.agv.z-.5);
    label('机械臂示意',SCENE.arm.x,SCENE.arm.z+.42,true);
  }
  const dimensionLabels=[label(`仓库展示范围 ${SCENE.warehouse.length} × ${SCENE.warehouse.width} m`,0,SCENE.warehouse.width/2-.9),label(`堆垛区域 ${SCENE.stackArea.length} × ${SCENE.stackArea.width} m`,SCENE.stackArea.x,SCENE.stackArea.z+SCENE.stackArea.width/2+.9)];dimensionLabels.forEach(l=>l.visible=false);
  const goods=new THREE.Group();goods.name='cargo';scene.add(goods);let pickables=[];let selection=null;let lastData=null;
  let transition=null;
  let cameraFollow=null;
  const outline=new THREE.Box3Helper(new THREE.Box3(),0x007A83);outline.visible=false;scene.add(outline);
  function update(data){
    while(goods.children.length){const obj=goods.children[0];goods.remove(obj);obj.traverse(o=>{if(o.geometry)o.geometry.dispose();});}
    pickables=[];selection=null;outline.visible=false;lastData=data; clearPreview();


    function add(box,x,y,z,kind){
      const mesh=cube(goods,box.id,box.length,box.height,box.width,x,y+box.height/2,z,kind==='existing'?mats.old:mats.box);
      mesh.rotation.y = THREE.MathUtils.degToRad(box.rotationY ?? 0); mesh.userData={box,kind};pickables.push(mesh);
      cube(mesh,'packing_tape',.035,.002,box.width,0,box.height/2+.001,0,mats.tape);
    }
    data.incomingBoxes.forEach((b,i)=>{
      const pose=data.staging?.get(b.id);
      add(b,pose?.x ?? SCENE.buffer.x+(i%6-2.5)*.7,pose?.y ?? 0,pose?.z ?? SCENE.buffer.z+(Math.floor(i/6)-2)*.55,'incoming');
    });
    
    data.existingBoxes.forEach(b=>{
      const area=zoneOf(b.zoneId)??SCENE.stackArea;
      add(b,b.position.x+area.x,b.position.y+(execution && zoneOf(b.zoneId) ? PALLET.height : 0),b.position.z+area.z,'existing');
    });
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
    for (const { box, position, rotationY, zoneId } of rows) {
      const area=zoneOf(zoneId)??SCENE.stackArea;
      const mesh = cube(previews, box.id, box.length, box.height, box.width,
        area.x + position.x, position.y + box.height / 2 + (execution && zoneOf(zoneId) ? PALLET.height : 0), area.z + position.z, previewMaterial);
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
  function moveBox(id, pose, landed = false, rejected = false) {
    const mesh = pickables.find(item => item.name === id);
    if (!mesh) return;
    mesh.visible = !!pose;
    if(!pose) {
      if(selection===mesh) outline.visible=false;
      return;
    }
    const halfHeight=mesh.userData.box.height/2, pitch=pose.pitch??0;
    mesh.position.set(pose.x-Math.sin(pitch)*halfHeight,pose.y+Math.cos(pitch)*halfHeight,pose.z);
    mesh.rotation.set(0,THREE.MathUtils.degToRad(pose.rotationY),pitch,'YZX');
    mesh.material = landed ? mats.placed : rejected ? mats.rejected : mats.box;
    mesh.userData.kind = landed ? 'placed' : 'incoming';
    const target = previews.getObjectByName(id);
    if (target) target.visible = !landed;
    if (selection === mesh) {outline.visible=true;outline.box.setFromObject(mesh);}
  }
  let focusCart='A1', focusArm='A';
  function fleet(frame, measurement) {
    if(!rail) return;
    const followed = () => cameraFollow==='cart' ? rail.carts.get(focusCart).model : rail.arms.get(focusArm).model;
    const old=cameraFollow ? followed().position.clone() : null;
    rail.update(frame,measurement);
    focusCart=frame.focusCart;focusArm=frame.focusArm;
    if(old) {
      const offset=followed().position.clone().sub(old);
      camera.position.add(offset);controls.target.add(offset);
      if(transition) {transition.to.add(offset);transition.toTarget.add(offset);}
    }
  }
  const ray=new THREE.Raycaster();let start={x:0,y:0};
  function pointerRay(e) {
    const rect=renderer.domElement.getBoundingClientRect();
    const x=e.clientX-rect.left, y=e.clientY-rect.top;
    ray.setFromCamera(new THREE.Vector2(x/rect.width*2-1,-(y/rect.height)*2+1),camera);
    return {x,y,width:rect.width,height:rect.height};
  }
  function inspectRegion(e) {
    if (!onHover) return;
    const point = pointerRay(e);
    const hit = ray.intersectObjects(hoverAreas,false)[0];
    onHover(hit ? { ...point, ...hit.object.userData } : null);
  }
  renderer.domElement.addEventListener('pointermove',e=>{if(!e.buttons && e.pointerType !== 'touch') inspectRegion(e);});
  renderer.domElement.addEventListener('pointerleave',()=>onHover?.(null));
  renderer.domElement.addEventListener('pointerdown',()=>onHover?.(null));
  renderer.domElement.addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY};});
  renderer.domElement.addEventListener('pointerup',e=>{
    if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)return;
    pointerRay(e);
    const hits=ray.intersectObjects(pickables.filter(mesh=>mesh.visible),false);selection=hits[0]?.object||null;
    outline.visible=!!selection;if(selection){outline.box.setFromObject(selection);onSelect(selection.userData);}else onSelect(null);
    inspectRegion(e);
  });
  const views={overall:{p:[19,20,23],t:[-1,0,0]},cell:{p:[10,7,10],t:[4.7,.5,.7]},
    work:{p:[7.5,16.1,19.4],t:[-1.9,.25,-.18]},top:{p:[-.8,24,.14],t:[-.8,0,0]},
    receiving:{p:[-3.6,8.1,7.9],t:[-9.3,.44,2.1]},buffer:{p:[1.8,10.3,10.7],t:[-4.5,.4,-.7]}};
  function loadingView(laneId) {
    const lane = LANES.find(item => item.id === laneId) ?? LANES[0];
    const x = (BUFFER_FRONT + LOAD_X) / 2;
    const scale = Math.max(1, 1.2 / camera.aspect);
    return {p:[x+2.05*scale,.42+2.16*scale,lane.drive+3.2*scale],t:[x,.42,lane.drive]};
  }
  function view(name,immediate=false,loadingLane='A'){
    const cart=rail?.carts.get(focusCart).model.position??assets.agv.position;
    const arm=rail?.arms.get(focusArm).model.position??assets.arm.position;
    const lane=LANES.find(item=>item.id===focusArm)??LANES[0];
    const v=rail && name==='receiving' ? {p:[-4.2,5.6,-2.12],t:[-9.0,.55,-7.36]} :
      rail && name==='inspection' ? {p:[INSPECTION_X+2.82,3.38,INFEED_ROWS.at(-1)+3.45],t:[INSPECTION_X-.68,.69,-7.41]} :
      rail && name==='exception' ? {p:[-11.75,4.5,8.43],t:[REVIEW_X+.18,.49,EXCEPTION_Z-.45]} :
      rail && name==='pallet' ? {p:[ROW_AREA.x-2.0,1.13,8.45],t:[ROW_AREA.x-.25,.37,5.9]} :
      rail && name==='buffer' ? {p:[.05,4.4,lane.drive+4.2],t:[-4.25,.43,lane.drive]} :
      rail && name==='loading' ? loadingView(loadingLane) :
      name==='vehicle' ? {p:[cart.x+2.05,1.95,cart.z+2.45],t:[cart.x,.35,cart.z]} :
      rail && ['cell','handoff'].includes(name) ? {p:[arm.x+3.2,3.4,arm.z+3.6],t:[arm.x-.35,.7,arm.z+.2]} : views[name];
    if(!v)return;
    onHover?.(null);
    if(execution) for(const beam of assets.warehouse.children.filter(child=>child.name==='roof_beam')) beam.visible=name==='overall';
    cameraFollow=name==='vehicle' ? 'cart' : ['cell','handoff'].includes(name) ? 'arm' : null;
    if(immediate){transition=null;camera.position.set(...v.p);controls.target.set(...v.t);}
    else transition={start:performance.now(),from:camera.position.clone(),to:new THREE.Vector3(...v.p),fromTarget:controls.target.clone(),toTarget:new THREE.Vector3(...v.t)};
  }
  view('overall',true);
  const resize=()=>{const {width,height}=host.getBoundingClientRect();renderer.setSize(width,height);labels.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();};new ResizeObserver(resize).observe(host);resize();
  renderer.setAnimationLoop(()=>{if(transition){const t=Math.min(1,(performance.now()-transition.start)/550);const ease=1-(1-t)**3;camera.position.lerpVectors(transition.from,transition.to,ease);controls.target.lerpVectors(transition.fromTarget,transition.toTarget,ease);if(t===1)transition=null;}controls.update();renderer.render(scene,camera);labels.render(scene,camera);});
  async function exportAsset(name){const original=assets[name];if(!original)throw new Error('Unknown asset');const clone=original.clone(true);clone.position.set(0,0,0);const result=await new GLTFExporter().parseAsync(clone,{binary:true});return Array.from(new Uint8Array(result));}
  function projectBox(id){const mesh=pickables.find(m=>m.userData.box.id===id);if(!mesh)return null;const v=mesh.getWorldPosition(new THREE.Vector3()).project(camera);const r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};}
  function snapshotModel(metadata) {
    const model = new THREE.Scene();
    model.name = 'Open stacking workcell v1.6';
    model.userData = metadata;
    for (const object of scene.children) {
      if (object.visible && !object.isLight && !object.isCSS2DObject && object !== outline && object !== previews) {
        model.add(object.clone(true));
      }
    }
    return new GLTFExporter().parseAsync(model, {binary:true, trs:true, onlyVisible:true});
  }
  return {update,view,exportAsset,snapshotModel,projectBox,preview,boxPose,moveBox,fleet,

    targets(show){previews.visible=show;},
    dimensions(show){dimensionLabels.forEach(l=>l.visible=show);},getData:()=>lastData,ready:true};
}









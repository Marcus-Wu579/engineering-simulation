import * as THREE from 'three';
import { buildWorkcellArm } from './equipment-models.js';
import {
  BED, BRANCH_END, BUFFER_FRONT, BUFFER_REAR, CART_LENGTH, CART_WIDTH, DECK, DROP_END,
  DROP_START, EXCEPTION_Z, FOLD, INFEED_CAPACITY, INFEED_FRONT_X, INFEED_PITCH, INFEED_ROWS,
  INFEED_TRUNK_START, INSPECTION_X,
  LANES, LOAD_X, MAIN_X, PALLET, REVIEW_PALLET_X, REVIEW_PALLET_Z, REVIEW_PITCH, REVIEW_SLOTS, REVIEW_X,
  ROW_AREA, ZONES, branchHeight, parkingPose,
} from './rail-layout.js';

export function buildRailScene(scene,zone,hoverArea,cube,material) {
  const steel=material('#617979');
  const roller=material('#8da5a5');
  const belt=material('#48776e');
  const teal=material('#267c72');
  const dark=material('#233739');
  const orange=material('#d1a24d');
  const gateFinish=material('#455e61');
  const worktop=material('#c6b798');
  const inboundTransfer=material('#73978d');
  const colors=['#458879','#648f9b','#8a8b57'];
  const add=(name,sx,sy,sz,x,y,z,mat)=>cube(scene,name,sx,sy,sz,x,y,z,mat);

  function longitudinalBelt(x,z1,z2) {
    const z=(z1+z2)/2;
    add('one-way-main',.85,.064,z2-z1,x,BED-.047,z,belt);
    for(let p=z1+.08;p<z2;p+=.145) add('main-roller',.79,.012,.026,x,BED-.006,p,roller);
    for(let p=z1+.16;p<z2;p+=1.15) for(const side of [-1,1]) {
      add('main-leg',.062,BED-.05,.062,x+side*.34,(BED-.05)/2,p,steel);
    }
  }
  longitudinalBelt(MAIN_X,INFEED_TRUNK_START,EXCEPTION_Z+.49);
  const transfers=new Map();
  function popUp(z,key=z,tone=orange,parent=scene) {
    const frame=new THREE.Group();
    frame.name='pop-up transfer';
    frame.position.set(MAIN_X,BED-.013,z);
    parent.add(frame);
    for(const offset of [-.22,0,.22]) cube(frame,'pop-up narrow belt',.86,.012,.052,0,0,offset,tone);
    for(const side of [-1,1]) cube(parent,'transfer-sensor',.032,.073,.084,MAIN_X+side*.442,BED+.025,z+.30,dark);
    transfers.set(key,frame);
  }

  function levelRollers(name,x1,x2,z,width,tone) {
    add(name,x2-x1,.076,width,(x1+x2)/2,BED-.068,z,tone);
    for(let x=x1+.045;x<x2;x+=.098) add('powered-roller',.055,.022,width-.074,x,BED-.011,z,roller);
    for(const side of [-1,1]) for(let x=x1+.14;x<x2;x+=1.29) {
      add('bolted conveyor leg',.055,BED-.08,.057,x,(BED-.08)/2,z+side*(width/2-.05),steel);
    }
  }

  const inLeft=INFEED_FRONT_X-(INFEED_CAPACITY-1)*INFEED_PITCH-.34;
  const inRight=MAIN_X-.425;
  const midZ=(INFEED_ROWS[0]+INFEED_ROWS.at(-1))/2;
  zone({x:(inLeft+inRight)/2,z:midZ,length:inRight-inLeft+.22,width:INFEED_ROWS.at(-1)-INFEED_ROWS[0]+.67,hoverHeight:.60},
    '#bfd2c8','卸货与来料积放区','receiving');
  for(const z of INFEED_ROWS) {
    levelRollers('receiving accumulation roller lane',inLeft,inRight,z,.62,teal);
    add('rear guard',.04,.075,.61,inLeft-.02,BED+.021,z,steel);
    for(const side of [-1,1]) add('roller side rail',inRight-inLeft,.05,.028,(inLeft+inRight)/2,BED-.014,z+side*.31,steel);
    popUp(z,'receiving-'+z,inboundTransfer);
  }
  hoverArea({x:(inRight+INSPECTION_X)/2,z:midZ,length:inRight-INSPECTION_X+.38,
    width:INFEED_ROWS.at(-1)-INFEED_ROWS[0]+.63,hoverHeight:.69},'infeed','四道直连主线');

  const reviewLeft=REVIEW_X-.37;
  const reviewRight=REVIEW_X+.35;
  const branchRight=MAIN_X-.425;
  const benchX=REVIEW_X-.035, benchZ=EXCEPTION_Z+.77;
  const benchTone=material('#c1a568');
  zone({x:(reviewLeft+branchRight)/2-.23,z:EXCEPTION_Z-.25,length:branchRight-reviewLeft+.61,width:1.99,hoverHeight:.67},
    '#ddc8a0','异常复核工位','exception');
  popUp(EXCEPTION_Z);
  levelRollers('short exception roller spur',reviewRight,branchRight,EXCEPTION_Z,.62,benchTone);
  levelRollers('inspection table flush roller deck',reviewLeft,reviewRight,EXCEPTION_Z,.67,benchTone);
  add('inspection lane end stop',.042,.081,.67,reviewLeft-.020,BED+.024,EXCEPTION_Z,orange);
  const freeIndicator=material('#74c2a7');
  const busyIndicator=material('#ff9e43');
  const reviewIndicators=REVIEW_SLOTS.map((x,index)=>{
    for(const side of [-1,1]) add('review slot '+(index+1)+' side rail',
      REVIEW_PITCH-.04,.045,.045,x,BED+.016,EXCEPTION_Z+side*.32,dark);
    const lamp=add('review slot '+(index+1)+' indicator',.32,.03,.085,x,BED+.051,EXCEPTION_Z+.33,freeIndicator);
    const face=document.createElement('canvas');
    face.width=face.height=96;
    const ctx=face.getContext('2d');
    ctx.fillStyle='#243b37';
    ctx.fillRect(0,0,96,96);
    ctx.fillStyle='#fff';
    ctx.font='bold 68px sans-serif';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(String(index+1),48,51);
    const map=new THREE.CanvasTexture(face);
    map.colorSpace=THREE.SRGBColorSpace;
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(.19,.19), new THREE.MeshBasicMaterial({map}));
    sign.name='review slot number '+(index+1);
    sign.position.set(x,BED+.079,EXCEPTION_Z+.33);
    sign.rotation.x=-Math.PI/2;
    scene.add(sign);
    lamp.position.x+=.10;
    return lamp;
  });
  add('review side worktop',.63,.058,.86,benchX,.755,benchZ,worktop);
  for(const dx of [-.255,.255]) for(const dz of [-.36,.36]) {
    add('worktop leg',.045,.726,.045,benchX+dx,.363,benchZ+dz,gateFinish);
  }
  add('bench scale',.32,.048,.30,benchX-.056,.808,benchZ-.231,roller);
  add('review monitor foot',.14,.016,.21,benchX+.105,.792,benchZ+.145,dark);
  add('review monitor stand',.05,.12,.055,benchX+.136,.851,benchZ+.145,dark);
  add('review monitor frame',.047,.242,.33,benchX+.149,1.015,benchZ+.145,dark);
  add('review monitor front',.008,.203,.285,benchX+.123,1.015,benchZ+.145,teal);
  const chairX=benchX-.73;
  add('chair seat',.42,.065,.41,chairX,.475,benchZ,dark);
  add('chair back stem',.044,.337,.06,chairX-.182,.625,benchZ,steel);
  add('chair back rest',.059,.212,.39,chairX-.207,.762,benchZ,dark);
  add('chair support',.058,.373,.058,chairX,.233,benchZ,gateFinish);
  for(const angle of [0,72,144,216,288].map(deg=>deg*Math.PI/180)) {
    const radius=.145;
    const foot=add('chair base spoke',radius*2,.035,.042,
      chairX+Math.cos(angle)*radius/2,.063,benchZ+Math.sin(angle)*radius/2,steel);
    foot.rotation.y=-angle;
    add('chair caster',.054,.055,.048,chairX+Math.cos(angle)*radius*1.4,.028,
      benchZ+Math.sin(angle)*radius*1.4,dark);
  }
  hoverArea({x:benchX-.27,z:benchZ,length:1.25,width:.88,hoverHeight:1.18},'exception','复核台与操作椅');

  const staging={x:-9.7,z:.27,length:3.25,width:4.95,hoverHeight:.14};
  zone(staging,'#d6dfd4','空托盘补给与人员通道','service');
  const sparePallets=new THREE.Group();
  scene.add(sparePallets);
  function spare(x,z) {
    for(const dx of [-.38,0,.38]) cube(sparePallets,'empty pallet base',.085,.084,.78,x+dx,.042,z,orange);
    for(const dz of [-.33,-.165,0,.165,.33]) cube(sparePallets,'empty pallet slat',.98,.038,.105,x,.103,z+dz,orange);
  }
  spare(-10.37,-1.43);
  spare(-8.99,-1.43);
  const cageFinish=material('#a88c56');
  const reviewPallets=REVIEW_PALLET_Z.flatMap(z=>REVIEW_PALLET_X.map((x,side)=>{
    const model=new THREE.Group();
    model.position.set(x,0,z);
    for(const dx of [-.26,.26]) cube(model,'review pallet runner',.10,.104,1.44,dx,.052,0,worktop);
    for(let i=0;i<7;i++) cube(model,'review pallet slat',.70,.036,.198,0,.122,(i-3)*.207,worktop);
    const back=side===0?-.332:.332;
    for(const dz of [-.707,.707]) {
      for(const dx of [-.325,.325]) cube(model,'collection cage corner',.034,.47,.034,dx,.357,dz,cageFinish);
      for(const y of [.23,.37,.581]) cube(model,'collection cage end rail',.68,.024,.024,0,y,dz,cageFinish);
    }
    for(const y of [.23,.37,.581]) cube(model,'collection cage back rail',.025,.024,1.41,back,y,0,cageFinish);
    for(const dz of [-.54,-.27,0,.27,.54]) cube(model,'collection cage upright',.022,.34,.023,back,.405,dz,cageFinish);
    model.visible=false;
    scene.add(model);
    return model;
  }));

  hoverArea({x:(REVIEW_PALLET_X[0]+REVIEW_PALLET_X[1])/2,z:REVIEW_PALLET_Z[0],
    length:2.22,width:1.46,hoverHeight:.64},'collection','异常件周转笼');

  const reviewer=new THREE.Group();
  scene.add(reviewer);
  reviewer.visible=false;
  const garment=material('#577b72');
  const skin=material('#bd9c81');
  const trousers=material('#39484c');
  const shirt=cube(reviewer,'reviewer shirt',.29,.48,.23,0,1.23,0,garment);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.087,12,10),skin);
  head.position.y=1.57;
  reviewer.add(head);
  const cap=cube(reviewer,'reviewer cap',.18,.055,.19,0,1.638,.014,gateFinish);
  const legs=[-.072,.072].map(x=>cube(reviewer,'reviewer trouser leg',.11,.81,.12,x,.465,0,trousers));
  for(const x of [-.069,.069]) cube(reviewer,'reviewer shoe',.105,.085,.19,x,.044,.037,dark);
  const reviewerArms=[-.17,.17].map(x=>cube(reviewer,'reviewer sleeve',.071,.42,.071,x,1.17,0,garment));
  const hands=[-.17,.17].map(x=>cube(reviewer,'reviewer hand',.074,.079,.071,x,.935,0,skin));
  const yAxis=new THREE.Vector3(0,1,0);
  function drawReviewer(frame) {
    const person=frame.reviewer;
    reviewer.visible=!!person;
    if(!person) return;
    reviewer.position.set(person.x,0,person.z);
    const lowered=person.y;
    const cargo=frame.boxes.get(frame.reviewBoxId);
    reviewer.rotation.y=cargo ? Math.atan2(cargo.x-person.x,cargo.z-person.z) : Math.PI/2;
    const local=cargo ? reviewer.worldToLocal(new THREE.Vector3(cargo.x,cargo.y+.11,cargo.z)) : null;
    shirt.position.y=1.23+lowered;
    head.position.y=1.57+lowered;
    cap.position.y=1.638+lowered;
    for(const leg of legs) {
      leg.position.y=.465+lowered/2;
      leg.scale.y=1+lowered/.81;
    }
    for(const [index,arm] of reviewerArms.entries()) {
      const side=index===0?-1:1;
      const shoulder=new THREE.Vector3(side*.158,1.40+lowered,0);
      const hand=local ? new THREE.Vector3(side*.137,local.y,Math.max(.15,local.z-.12)) :
        new THREE.Vector3(side*.172,.94+lowered,.04);
      const direction=hand.clone().sub(shoulder);
      arm.position.copy(shoulder).lerp(hand,.5);
      arm.scale.y=direction.length()/.42;
      arm.quaternion.setFromUnitVectors(yAxis,direction.normalize());
      hands[index].position.copy(hand);
    }
  }
  for(const x of [-9,-8.15]) for(const z of [-.75,.55,1.86]) add('aisle footprint strip',.035,.008,.64,x,.008,z,orange);

  const gateEdge=INFEED_ROWS[0]-.35;
  const gateFar=INFEED_ROWS.at(-1)+.35;
  const gateSpan=gateFar-gateEdge;
  for(const z of [gateEdge,gateFar]) {
    add('quality gate upright',.076,1.35,.061,INSPECTION_X,.675,z,gateFinish);
    add('quality gate foot',.150,.021,.081,INSPECTION_X,.0105,z,steel);
  }
  add('quality gate header',.102,.089,gateSpan+.075,INSPECTION_X,1.305,midZ,gateFinish);
  hoverArea({x:INSPECTION_X,z:midZ,length:.37,width:gateSpan,hoverHeight:1.36},'measure','进料质检门');
  const scanners=INFEED_ROWS.map(z=>{
    const signal=material('#7f9a90',{emissive:'#19453f',emissiveIntensity:.28});
    add('quality gate channel light',.015,.023,.070,INSPECTION_X+.054,1.305,z,signal);
    add('quality gate channel sensor',.055,.037,.175,INSPECTION_X,1.245,z,dark);
    const beam=add('quality gate light',.008,.49,.53,INSPECTION_X,BED+.245,z,
      material('#47cbb9',{transparent:true,opacity:.17,depthWrite:false}));
    beam.visible=false;
    beam.castShadow=false;
    return {beam,signal};
  });

  const deskX=INSPECTION_X-.72, deskZ=gateFar+.32;
  add('inspection desk top',.85,.041,.49,deskX,.766,deskZ,worktop);
  for(const dx of [-.37,.37]) for(const dz of [-.19,.19]) {
    add('inspection desk leg',.045,.746,.045,deskX+dx,.373,deskZ+dz,gateFinish);
  }
  add('display foot',.22,.017,.144,deskX,.795,deskZ+.035,dark);
  add('display stand',.067,.11,.054,deskX,.846,deskZ+.015,dark);
  add('display frame',.54,.322,.032,deskX,1.048,deskZ+.027,dark);
  const panel=document.createElement('canvas');
  panel.width=768;
  panel.height=438;
  const ink=panel.getContext('2d');
  const texture=new THREE.CanvasTexture(panel);
  texture.colorSpace=THREE.SRGBColorSpace;
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(.506,.289),
    new THREE.MeshBasicMaterial({map:texture,toneMapped:false}));
  screen.position.set(deskX,1.048,deskZ+.044);
  scene.add(screen);
  hoverArea({x:deskX,z:deskZ,length:.87,width:.52,hoverHeight:1.22},'measure','检测台读数');

  let screenBox, screenActive;
  function updateReadout(box, active) {
    if(box===screenBox && active===screenActive) return;
    screenBox=box;
    screenActive=active;
    ink.fillStyle='#102b2a';
    ink.fillRect(0,0,panel.width,panel.height);
    ink.fillStyle=active?'#a2eacd':'#99b7b2';
    ink.font='500 43px "Microsoft YaHei", sans-serif';
    ink.fillText(active?'正在检测':box?'最近读数':'等候来料',38,75);
    ink.fillStyle='#f7fcf9';
    ink.font='700 88px "Microsoft YaHei", sans-serif';
    ink.fillText(box?.id??'—',36,183,690);
    ink.fillStyle='#58817b';
    ink.fillRect(38,224,692,3);
    const size=box?[box.length,box.width,box.height].map(m=>Math.round(m*1000)).join(' × ')+' mm':'— mm';
    const mass=box?.weight==null?'— kg':box.weight.toFixed(2)+' kg';
    ink.fillStyle='#e1f0e9';
    ink.font='600 52px "Microsoft YaHei", sans-serif';
    ink.fillText(size,38,317,690);
    ink.fillText(mass,38,394,690);
    texture.needsUpdate=true;
  }
  updateReadout(undefined,false);

  function shortBelt(lane) {
    const branch = new THREE.Group();
    branch.name = 'conveyor-branch-' + lane.id;
    scene.add(branch);
    const joints=[MAIN_X+.425,(BUFFER_REAR+BUFFER_FRONT)/2,DROP_START,DROP_END,BRANCH_END];
    for(let i=1;i<joints.length;i++) {
      const x1=joints[i-1],x2=joints[i],y1=branchHeight(x1),y2=branchHeight(x2);
      const angle=Math.atan2(y2-y1,x2-x1);
      const segment=new THREE.Group();
      segment.name = x1 >= DROP_START ? 'decline section' : 'accumulation section';
      segment.position.set((x1+x2)/2,(y1+y2)/2,lane.drive);
      segment.rotation.z=angle;
      branch.add(segment);
      const length=Math.hypot(x2-x1,y2-y1);
      cube(segment,'powered-decline',length,.062,.75,0,-.031,0,belt);
      for(const side of [-1,1]) cube(segment,'belt-side-guide',length,.08,.039,0,.015,side*.362,steel);
      for(let x=-length/2+.055;x<length/2;x+=.13) cube(segment,'belt-tread',.017,.006,.68,x,.003,0,roller);
    }
    for(const x of [MAIN_X+.62,BRANCH_END-.22]) for(const side of [-1,1]) {
      const h=branchHeight(x)-.06;
      cube(branch,'decline-leg',.06,h,.059,x,h/2,lane.drive+side*.29,steel);
    }
    popUp(lane.drive,lane.drive,orange,branch);
    for(const x of [BUFFER_REAR, BUFFER_FRONT]) {
      for(const side of [-1,1]) {
        cube(branch,'buffer photoeye',.044,.072,.04,x,BED+.042,lane.drive+side*.39,dark);
        cube(branch,'buffer sensor lens',.019,.014,.01,x,BED+.055,lane.drive+side*.365,orange);
      }
      cube(branch,'accumulation slot marking',.46,.007,.08,x,.026,lane.drive+.48,orange);
    }
    // The end cap sits under the shared deck datum, clear of the carton path.
    cube(branch,'ramp end cap',.012,.031,.75,BRANCH_END-.002,DECK-.018,lane.drive,orange);
    markLoadingPosition(branch, lane);
    hoverArea({x:(MAIN_X+BRANCH_END)/2,z:lane.drive,length:BRANCH_END-MAIN_X,width:.88,hoverHeight:.7},'buffer',lane.id+' 口双位积放与下斜带');
  }

  function markLoadingPosition(branch, lane) {
    const length = CART_LENGTH + .10;
    const width = CART_WIDTH + .16;
    for (const side of [-1, 1]) {
      cube(branch,'dock edge marking',length,.003,.034,LOAD_X,.025,lane.drive+side*width/2,orange);
      cube(branch,'dock end marking',.036,.003,width,LOAD_X+side*length/2,.025,lane.drive,orange);
    }
    const sign = document.createElement('canvas');
    sign.width = 256;
    sign.height = 96;
    const ink = sign.getContext('2d');
    ink.fillStyle = '#263d37';
    ink.fillRect(0,0,sign.width,sign.height);
    ink.fillStyle = '#f5daa0';
    ink.font = 'bold 60px "Microsoft YaHei", sans-serif';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillText(lane.id + ' 装车',128,48);
    const map = new THREE.CanvasTexture(sign);
    map.colorSpace = THREE.SRGBColorSpace;
    const marking = new THREE.Mesh(new THREE.PlaneGeometry(.66,.25),new THREE.MeshBasicMaterial({map,toneMapped:false}));
    marking.name = 'dock sign ' + lane.id;
    marking.rotation.x = -Math.PI/2;
    marking.position.set(LOAD_X,.033,lane.drive+.60);
    branch.add(marking);
  }

  function vehicle(lane,index) {
    const id=lane.id+(index+1), p=parkingPose(lane,index), model=new THREE.Group();
    const tone=material(colors[LANES.indexOf(lane)]);
    scene.add(model); model.position.set(p.x,0,p.z);
    const indicator=material('#55a39c',{emissive:'#17645b',emissiveIntensity:.32});
    cube(model,'powder coated chassis',CART_LENGTH-.11,.121,CART_WIDTH-.08,0,.167,0,tone);
    cube(model,'steel lower skid',CART_LENGTH-.15,.05,CART_WIDTH-.10,0,.105,0,dark);
    cube(model,'bumper',CART_LENGTH,.040,CART_WIDTH,0,.133,0,dark);
    cube(model,'powered roller bed',CART_LENGTH-.028,.044,.62,0,DECK-.029,0,dark);
    for(let x=-.74;x<.76;x+=.093) cube(model,'deck roller',.042,.023,.54,x,DECK-.0115,0,roller);
    for(const sign of [-1,1]) {
      cube(model,'roller guard frame',CART_LENGTH-.035,.042,.029,0,DECK-.005,sign*.299,steel);
      cube(model,'removable battery panel',.53,.083,.012,0,.174,sign*.297,steel);
      cube(model,'panel latch',.12,.018,.014,0,.196,sign*.307,dark);
      cube(model,'reflective decal',.28,.017,.01,.42,.188,sign*.293,orange);
      cube(model,'end sensor shroud',.038,.075,.29,sign*.763,.185,0,dark);
      cube(model,'sensor glass',.012,.04,.168,sign*.787,.192,0,steel);
      for(const z of [-.226,.226]) cube(model,'status lamp',.016,.030,.082,sign*.794,.189,z,indicator);
    }
    const wheels=[];
    for(const x of [-.55,.55]) for(const z of [-.276,.276]){
      const steer=new THREE.Group();
      steer.position.set(x,.073,z);
      model.add(steer);
      const wheel=new THREE.Group();
      steer.add(wheel);
      const tire=new THREE.Mesh(new THREE.CylinderGeometry(.073,.073,.061,24),dark);
      tire.rotation.x=Math.PI/2;
      wheel.add(tire);
      for(const side of [-1,1]) {
        const rim=new THREE.Mesh(new THREE.CylinderGeometry(.047,.047,.015,18),roller);
        rim.rotation.x=Math.PI/2;
        rim.position.z=side*.032;
        wheel.add(rim);
        cube(wheel,'hub cap',.030,.030,.005,0,0,side*.042,steel);
      }
      wheels.push({steer,wheel});
    }
    const hover=hoverArea({x:p.x,z:p.z,length:CART_LENGTH,width:CART_WIDTH,hoverHeight:.33},'cart',id+' 双箱搬运车');
    zone({x:p.x,z:p.z,length:1.77,width:.80},'#c1d6d3',id+' 待命位','parking');
    return {model,hover,wheels};
  }

  const carts=new Map(),arms=new Map();
  for(const [index,lane] of LANES.entries()) {
    shortBelt(lane);
    zone({x:LOAD_X,z:lane.drive,length:1.73,width:.82},'#a6c8cb',lane.id+' 停靠装车位','load');
    for(const [z,color] of [[lane.drive,colors[index]],[lane.back,'#9eafab']]){
      const path=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(LOAD_X,.018,z),new THREE.Vector3(7.5,.018,z)]),
        new THREE.LineDashedMaterial({color,dashSize:.18,gapSize:.09}));
      path.computeLineDistances();scene.add(path);
    }
    for(const side of [-1,1]) add('rail-guide',ROW_AREA.length+1.35,.019,.062,ROW_AREA.x-.29,.0095,lane.z+side*.29,steel);
    const arm=buildWorkcellArm();
    arm.model.name='palletizing-arm-'+lane.id;
    arm.model.position.set(ROW_AREA.x,0,lane.z);
    cube(arm.model,'rail-saddle',1.06,.049,.67,0,.0245,0,dark);
    arm.setTcp(FOLD); scene.add(arm.model);
    const hover=hoverArea({x:ROW_AREA.x,z:lane.z,length:1.06,width:.79,hoverHeight:.7},'arm',lane.id+' 列轨道机械臂');
    arms.set(lane.id,{...arm,hover,z:lane.z});
    for(const i of [0,1]) carts.set(lane.id+(i+1),vehicle(lane,i));
  }
  const woodTop=material('#a37d4d');
  const woodBase=material('#725b3d');
  for(const row of ZONES) {
    zone({...row,hoverHeight:.1},'#d9c18e',row.id+' 列开放堆垛区','stack');
    for(const [index,offset] of PALLET.centers.entries()) {
      const x=row.x+offset;
      const z=row.z;
      const pallet = new THREE.Group();
      pallet.name = 'forklift-pallet-' + row.id + (index+1);
      pallet.position.set(x,0,z);
      scene.add(pallet);
      const board=.026, blockHeight=PALLET.height-2*board;
      for(const dx of [-.64,0,.64]) {
        cube(pallet,'pallet base runner',.15,board,row.width,dx,board/2,0,woodBase);
        for(const dz of [-.64,0,.64]) {
          cube(pallet,'pallet spacer block',.15,blockHeight,.21,dx,board+blockHeight/2,dz,woodBase);
        }
      }
      const plank=PALLET.length/7;
      for(let i=0;i<7;i++) {
        cube(pallet,'pallet deck plank',plank-.004,board,row.width,(i-3)*plank,PALLET.height-board/2,0,woodTop);
      }
      cube(pallet,'pallet edge marker',.16,.022,.005,.52,PALLET.height-.013,row.width/2+.0025,orange);
      hoverArea({x,z,length:PALLET.length,width:row.width,hoverHeight:row.maxHeight},
        'stack',row.id+'-'+(index+1)+' 叉运托盘');
    }
  }

  function update(frame, measurement) {
    reviewIndicators.forEach((lamp,i)=>{
      lamp.material=frame.reviewSlots[i] ? busyIndicator : freeIndicator;
    });
    for(const [id,p] of frame.carts) {
      const {model,wheels,hover}=carts.get(id);
      const dx=p.x-model.position.x, dz=p.z-model.position.z;
      if(Math.abs(dx)+Math.abs(dz)>.00001) {
        const lateral=Math.abs(dz)>Math.abs(dx);
        for(const {steer,wheel} of wheels) {
          steer.rotation.y=lateral?Math.PI/2:0;
          wheel.rotateZ((lateral?dz:dx)/.073);
        }
      }
      model.position.set(p.x,0,p.z);hover.position.set(p.x,.165,p.z);
    }
    for(const [id,p] of frame.arms){
      const arm=arms.get(id);
      arm.model.position.x=p.railX;arm.hover.position.x=p.railX;arm.setTcp(p.tool);
    }
    for(const [key,unit] of transfers) {
      const progress=frame.transfers.find(item=>item.key===key)?.progress??0;
      unit.position.y=BED-.013+.019*Math.sin(Math.PI*progress);
    }
    sparePallets.visible=frame.reviewPalletCount===0;
    reviewPallets.forEach((pallet,i)=>{pallet.visible=i<Math.max(1,frame.reviewPalletCount);});
    drawReviewer(frame);
    scanners.forEach(({beam,signal},lane)=>{
      beam.visible=frame.scanLane===lane;
      signal.emissiveIntensity=beam.visible ? .85 : .28;
    });
    updateReadout(measurement,frame.scan);
  }
  return {update,carts,arms};
}

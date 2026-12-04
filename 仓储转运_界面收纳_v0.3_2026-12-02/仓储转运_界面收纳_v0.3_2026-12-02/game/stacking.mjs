import {closeHudMenus} from './hud.mjs';
import * as THREE from './vendor/three-187/three.module.js';
import {OrbitControls} from './vendor/three-187/OrbitControls.js';
import {GLTFLoader} from './vendor/three-187/GLTFLoader.js';
import {createCase,validateCase,checkPlacement,dropHeight,evaluate,validatePlan,baselinePlan,makePlan,occupiedBoxes} from './stacking-core.mjs';

const $=id=>document.getElementById(id),SAVE='warehouse_open_stacking_v1',clone=o=>JSON.parse(JSON.stringify(o));
let input=createCase(),placements=[],selected=null,rotationY=0,point={x:0,z:0},history=[],reference=null,ghost=null,ghostEdges=null,preview=null,ready=false,cameraTarget=null;
let saveError='';
try{const raw=localStorage.getItem(SAVE);if(raw){const s=JSON.parse(raw);validateCase(s.input);const p=validatePlan(s.input,s.plan);input=s.input;placements=p.placements;}}catch(e){saveError='存档未载入：'+e.message;}
const scene=new THREE.Scene();scene.background=new THREE.Color('#cbd3d7');scene.fog=new THREE.Fog('#cbd3d7',28,65);
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));renderer.setSize(innerWidth,innerHeight);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
renderer.domElement.setAttribute('tabindex','0');renderer.domElement.setAttribute('aria-label','仓库视图。点击地面设置落点，方向键微调，R 旋转，空格放置。');$('world').append(renderer.domElement);
const camera=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,.1,150),controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.maxPolarAngle=Math.PI/2-.03;controls.minDistance=4;controls.maxDistance=35;controls.target.set(0,.7,0);camera.position.set(10,10,13);controls.update();controls.addEventListener('start',()=>cameraTarget=null);
scene.add(new THREE.HemisphereLight('#e4f2ff','#8a877b',2));
const sun=new THREE.DirectionalLight('#fff3df',3.3);sun.position.set(-5,14,7);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-15,right:15,top:15,bottom:-15,near:1,far:45});sun.shadow.bias=-.0003;sun.shadow.normalBias=.025;scene.add(sun);
const fillLight=new THREE.DirectionalLight('#d2e3f2',.8);fillLight.position.set(8,6,-5);scene.add(fillLight);
const room=new THREE.Group(),cargoGroup=new THREE.Group(),placedGroup=new THREE.Group(),ghostGroup=new THREE.Group();scene.add(room,cargoGroup,placedGroup,ghostGroup);
const templates={},loader=new GLTFLoader(),raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2(),groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
let toastTimer;
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4000);}
function disposeGroup(group){group.traverse(o=>{if(o.geometry&&!o.geometry.userData.teacher)o.geometry.dispose();for(const m of [].concat(o.material??[])){if(!m.userData.teacher){if(m.map&&!m.map.userData.teacher)m.map.dispose();m.dispose();}}});group.clear();}
function fitAsset(name,w,h,d){
  const original=templates[name]??templates.box,model=original.clone(true);const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  model.position.add(new THREE.Vector3(-center.x,-bounds.min.y,-center.z));const group=new THREE.Group();group.add(model);group.scale.set(w/Math.max(size.x,.001),h/Math.max(size.y,.001),d/Math.max(size.z,.001));return group;
}
function naturalAsset(name,height){const model=templates[name].clone(true),b=new THREE.Box3().setFromObject(model),s=b.getSize(new THREE.Vector3()),center=b.getCenter(new THREE.Vector3());model.position.add(new THREE.Vector3(-center.x,-b.min.y,-center.z));const wrapper=new THREE.Group();wrapper.add(model);wrapper.scale.setScalar(height/s.y);return wrapper;}
function block(parent,x,y,z,w,h,d,color,roughness=.85){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness}));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function paintRect(parent,x,z,w,d,color,thickness=.035){block(parent,x,0.018,z-d/2,w,.015,thickness,color);block(parent,x,0.018,z+d/2,w,.015,thickness,color);block(parent,x-w/2,.018,z,thickness,.015,d,color);block(parent,x+w/2,.018,z,thickness,.015,d,color);}
function sign(parent,text,w,h,x,y,z){const canvas=document.createElement('canvas');canvas.width=768;canvas.height=192;const ctx=canvas.getContext('2d');ctx.fillStyle='#253943';ctx.fillRect(0,0,768,192);ctx.fillStyle='#f1c459';ctx.font='bold 68px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,384,96);const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:t}));mesh.position.set(x,y,z);parent.add(mesh);}
function buildRoom(){
  disposeGroup(room);const a=input.stackArea,cx=a.x,cz=a.z,w=Math.max(17,a.length+10),d=Math.max(16,a.width+10);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(w+20,d+20),new THREE.MeshStandardMaterial({color:'#b8b9b5',roughness:.95}));floor.rotation.x=-Math.PI/2;floor.position.set(cx,-.015,cz);floor.receiveShadow=true;room.add(floor);
  const concrete=fitAsset('concrete',w,.001,d);concrete.position.set(cx,-.005,cz);concrete.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=true;}});room.add(concrete);
  const back=new THREE.Mesh(new THREE.BoxGeometry(w,5.8,.2),new THREE.MeshStandardMaterial({color:'#d3d6d2',roughness:.9}));back.position.set(cx,2.9,cz-d/2);back.receiveShadow=true;room.add(back);
  for(const dx of [-w/4,w/4]){const wall=fitAsset('wallSide_windows',.08,5.5,w/2);wall.rotation.y=Math.PI/2;wall.position.set(cx+dx,0,cz-d/2+.13);room.add(wall);}
  const side=fitAsset('wallSide_windows',.08,5.5,d);side.position.set(cx+w/2,0,cz);room.add(side);
  for(const x of [-w/2,w/2])for(const z of [-d/2,0,d/2]){block(room,cx+x,2.9,cz+z,.16,5.8,.16,'#51636e');block(room,cx+x,.35,cz+z,.24,.7,.24,'#dcb44a');}
  for(const z of [-d/2,0]){block(room,cx,5.65,cz+z,w,.2,.15,'#546875');for(let i=0;i<7;i++){const beam=block(room,cx-w/2+i*w/7+w/14,5.2,cz+z,w/7,.055,.07,'#778b95');beam.rotation.z=(i%2?1:-1)*.28;}block(room,cx,5.2,cz+z,w,.07,.09,'#778b95');}
  sign(room,'OPEN STACKING',4,.62,cx,3.7,cz-d/2+.27);
  for(const x of [-4,3]){const fixture=block(room,cx+x,5.35,cz-3,2.6,.04,.26,'#faf5e5');fixture.material.emissive=new THREE.Color('#e5dabd');fixture.material.emissiveIntensity=.25;}
  paintRect(room,cx,cz,a.length,a.width,'#d9aa37',.045);
  const bounds=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(a.length,a.maxHeight,a.width)),new THREE.LineBasicMaterial({color:'#617482',transparent:true,opacity:.18}));bounds.position.set(cx,a.maxHeight/2,cz);room.add(bounds);
  for(const x of [-a.length/2,a.length/2]){block(room,cx+x,.035,cz-a.width/2,.11,.04,.11,'#d49f21');block(room,cx+x,.035,cz+a.width/2,.11,.04,.11,'#d49f21');}
  const forklift=naturalAsset('forklift',2.25);forklift.position.set(cx-a.length/2-2.45,0,cz+1);forklift.rotation.y=-.45;room.add(forklift);
  paintRect(room,cx+a.length/2+2.4,cz-1.5,3.6,4.8,'#b99846',.025);
  for(let i=0;i<3;i++){const pallet=naturalAsset('pallet',.14);pallet.position.set(cx-5.6,.14*i,cz-4.5);room.add(pallet);}
  for(let i=0;i<2;i++){const wood=fitAsset('woodBox',1.1,.9,.85);wood.position.set(cx-5.5+i*1.2,0,cz-6);room.add(wood);}
  $('scene-caption').textContent=`开放堆垛区 · ${a.length} × ${a.width} × ${a.maxHeight} m`;
}
function makeCargo(b){const name=b.appearance==='woodBox'?'woodBox':'box';return fitAsset(name,b.length,b.height,b.width);}
function buildCargo(){
  disposeGroup(cargoGroup);const remaining=input.incomingBoxes.filter(b=>!placements.some(p=>p.boxId===b.id)),a=input.stackArea;
  remaining.slice(0,12).forEach((b,i)=>{const model=makeCargo(b),col=i%3,row=Math.floor(i/3);model.position.set(a.x+a.length/2+1.2+col*1.15,0,a.z-3.25+row*1.18);model.userData.boxId=b.id;cargoGroup.add(model);});
}
function buildPlaced(){
  disposeGroup(placedGroup);
  for(const b of occupiedBoxes(input,placements)){
    const model=makeCargo(b);model.position.set(b.position.x,b.position.y,b.position.z);model.rotation.y=b.rotationY*Math.PI/180;placedGroup.add(model);
    const lines=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.length,b.height,b.width)),new THREE.LineBasicMaterial({color:'#6e5737',transparent:true,opacity:.35}));lines.position.set(b.position.x,b.position.y+b.height/2,b.position.z);lines.rotation.y=b.rotationY*Math.PI/180;placedGroup.add(lines);
  }
}
function remaining(){return input.incomingBoxes.filter(b=>!placements.some(p=>p.boxId===b.id));}
function currentBox(){return input.incomingBoxes.find(b=>b.id===selected);}
function updatePreview(updateInputs=true){
  const b=currentBox();$('rotate').disabled=!b;$('position-x').disabled=!b;$('position-z').disabled=!b;
  if(updateInputs){$('position-x').value=finitePoint(point.x)?point.x.toFixed(2):'';$('position-z').value=finitePoint(point.z)?point.z.toFixed(2):'';}
  if(!b){$('selected-id').textContent='这一批已完成';$('selected-size').textContent='查看本局评分，或比较参考排法';$('drop-y').textContent='—';$('placement-status').textContent='全部来货已放入。仍可撤销或导出方案。';$('placement-status').classList.remove('invalid');$('place').disabled=true;disposeGroup(ghostGroup);ghost=null;preview=null;return;}
  const all=occupiedBoxes(input,placements),y=finitePoint(point.x)&&finitePoint(point.z)?dropHeight(b,point.x,point.z,rotationY,all):NaN;
  const row={boxId:b.id,position:{x:point.x,y,z:point.z},rotationY};preview={row,...checkPlacement(input,b,row,all)};
  $('selected-id').textContent=b.id;$('selected-size').textContent=`${b.length.toFixed(2)} × ${b.width.toFixed(2)} × ${b.height.toFixed(2)} m · ${rotationY}°`;$('drop-y').textContent=Number.isFinite(y)?y.toFixed(2)+' m':'—';
  $('placement-status').textContent=preview.valid?`可以放置 · 底面支撑 ${(preview.support*100).toFixed(0)}%` : preview.reasons.join(' ');$('placement-status').classList.toggle('invalid',!preview.valid);$('place').disabled=!preview.valid;
  if(!ghost||ghost.userData.boxId!==b.id){disposeGroup(ghostGroup);ghost=makeCargo(b);ghost.userData.boxId=b.id;ghost.traverse(o=>{if(o.isMesh){o.material=[].concat(o.material).map(m=>{const c=m.clone();c.userData={};c.transparent=true;c.opacity=.42;c.depthWrite=false;c.color=new THREE.Color('#45966c');return c;});o.castShadow=false;}});ghostGroup.add(ghost);ghostEdges=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.length,b.height,b.width)),new THREE.LineBasicMaterial({color:'#1c7c4e',depthTest:false}));ghostGroup.add(ghostEdges);}
  ghostGroup.visible=Number.isFinite(y);if(ghostGroup.visible){ghost.position.set(point.x,y+.015,point.z);ghost.rotation.y=rotationY*Math.PI/180;ghost.traverse(o=>{if(o.isMesh)for(const m of o.material)m.color.set(preview.valid?'#45966c':'#bf5252');});ghostEdges.position.set(point.x,y+b.height/2+.015,point.z);ghostEdges.rotation.y=rotationY*Math.PI/180;ghostEdges.material.color.set(preview.valid?'#1c7c4e':'#b72d2d');}
  $('rotate').textContent=`旋转 90° · ${rotationY}°`;
  document.querySelectorAll('.cargo-item').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.boxId===selected)));
}
function finitePoint(n){return Number.isFinite(n);}
function save(){try{localStorage.setItem(SAVE,JSON.stringify({input,plan:makePlan(input,placements)}));$('save-status').textContent='进度已自动保存到本机';}catch{$('save-status').textContent='浏览器未能保存，请导出方案备份';}}
function snapshot(){return {input:clone(input),placements:clone(placements)};}
function remember(){history.push(snapshot());if(history.length>40)history.shift();}
function refresh(rebuild=false){
  if(rebuild){disposeGroup(ghostGroup);ghost=null;ghostEdges=null;rotationY=currentBox()?.allowedOrientations?.[0]??0;buildRoom();reference=null;const a=input.stackArea;point={x:a.x,z:a.z};}
  const list=remaining();if(!list.some(b=>b.id===selected)){selected=list[0]?.id??null;rotationY=currentBox()?.allowedOrientations?.[0]??0;disposeGroup(ghostGroup);ghost=null;}
  const container=$('cargo-list');container.replaceChildren();
  for(const b of list){const button=document.createElement('button');button.className='cargo-item';button.dataset.boxId=b.id;button.setAttribute('aria-pressed',String(selected===b.id));button.innerHTML='<svg class="box-symbol" viewBox="0 0 28 28" aria-hidden="true"><path d="m3 8 11-5 11 5-11 5L3 8Zm0 0v12l11 5 11-5V8M14 13v12M8 5.5l11 5"/></svg><span><span class="cargo-name"></span><span class="dims"></span></span><span class="status-dot"></span>';button.querySelector('.cargo-name').textContent=b.id;button.querySelector('.dims').textContent=[b.length,b.width,b.height].map(v=>v.toFixed(2)).join(' × ');button.onclick=()=>{selected=b.id;rotationY=b.allowedOrientations?.[0]??0;updatePreview();};container.append(button);}
  $('stack-progress').max=input.incomingBoxes.length;$('stack-progress').value=placements.length;$('cargo-empty').hidden=list.length!==0;$('cargo-count').textContent=`${placements.length} / ${input.incomingBoxes.length}`;$('scenario-label').textContent=input.source.includes('demo')?'演示货单 · 游戏设定':input.caseId;
  const m=evaluate(input,makePlan(input,placements));$('score').textContent=m.score;$('score-caption').textContent=m.completion===1?'已完成，可与参考方案比较':placements.length?'继续完成整批货物':'先放好第一件';$('metric-completion').textContent=`${m.placed} / ${m.total}`;$('metric-fill').textContent=m.placed||input.actualState.boxes.length?(m.fill*100).toFixed(1)+'%':'—';$('metric-support').textContent=m.placed||input.actualState.boxes.length?(m.minSupport*100).toFixed(1)+'%':'—';$('metric-height').textContent=m.height.toFixed(2)+' m';$('metric-envelope').textContent=m.envelopeVolume?`${m.footprintArea.toFixed(2)} m² / ${m.envelopeVolume.toFixed(2)} m³`:'—';$('rule-support').textContent=(input.rules.minSupport*100).toFixed(0)+'%';$('mass-note').textContent=m.centerOfMass?`质量加权重心高 ${m.centerOfMass.y.toFixed(2)} m；未做物理稳定性验证。`:'质量未知或总质量为零，不计算真实重心。';
  $('undo').disabled=!history.length;$('reset').disabled=!placements.length;$('comparison').hidden=true;$('compare').disabled=!input.incomingBoxes.length;
  buildCargo();buildPlaced();updatePreview();save();
}
function commit(){if(!ready||!selected||!preview?.valid)return;try{const p=validatePlan(input,makePlan(input,[...placements,preview.row]));remember();placements=p.placements;refresh();toast(placements.length===input.incomingBoxes.length?'整批货物已放好，看看本局表现。':'已放置 '+p.placements.at(-1).boxId);}catch(e){toast(e.message);}}
function rotate(){const b=currentBox();if(!b)return;const options=b.allowedOrientations??[0,90];rotationY=options[(options.indexOf(rotationY)+1)%options.length];updatePreview();}
$('place').onclick=commit;$('rotate').onclick=rotate;
$('undo').onclick=()=>{const s=history.pop();if(!s)return;const caseChanged=JSON.stringify(input)!==JSON.stringify(s.input);input=s.input;placements=s.placements;refresh(caseChanged);if(caseChanged)setView('overview');toast('已撤销，可继续调整。');};
for(const axis of ['x','z'])$('position-'+axis).addEventListener('input',()=>{point[axis]=$('position-'+axis).valueAsNumber;updatePreview(false);});
let down=null;
renderer.domElement.addEventListener('pointerdown',e=>down={x:e.clientX,y:e.clientY});
renderer.domElement.addEventListener('pointerup',e=>{if(!down||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return;const rect=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);const target=raycaster.ray.intersectPlane(groundPlane,new THREE.Vector3());if(target){point={x:Math.round(target.x*10)/10,z:Math.round(target.z*10)/10};updatePreview();}});
window.addEventListener('keydown',e=>{if(e.target.closest('input,textarea,select,button,a,summary')||!ready)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$('undo').click();return;}if(e.key.toLowerCase()==='r'){e.preventDefault();rotate();}if(e.code==='Space'){e.preventDefault();commit();}const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(moves[e.key]){e.preventDefault();const step=e.shiftKey?.01:.1;point.x=Math.round((point.x+moves[e.key][0]*step)*100)/100;point.z=Math.round((point.z+moves[e.key][1]*step)*100)/100;updatePreview();}});
function setView(view){const a=input.stackArea,s=Math.max(a.length,a.width,3),mobile=innerWidth<761;let pos,target=new THREE.Vector3(a.x,.5,a.z);if(view==='top')pos=new THREE.Vector3(a.x,a.maxHeight+s*2.3,a.z+.01);else if(view==='focus')pos=new THREE.Vector3(a.x+s*1.3,a.maxHeight+s*.95,a.z+s*1.55);else{target=new THREE.Vector3(a.x+.5,.7,a.z-1);pos=new THREE.Vector3(a.x+(mobile?10:11),mobile?12:10,a.z+(mobile?13:12));}cameraTarget={position:pos,target};for(const id of ['overview','focus','top'])$('view-'+id).setAttribute('aria-pressed',String(id===view));}
for(const view of ['overview','focus','top'])$('view-'+view).onclick=()=>setView(view);
const toolPanels=['settings','help','import-panel','cargo-panel','score-panel','precision'];let panelTrigger=null;
function showPanel(id,open,restoreFocus=true){
  if(open){panelTrigger=document.activeElement;closeHudMenus();for(const name of toolPanels)$(name).hidden=name!==id;}else $(id).hidden=true;
  for(const button of document.querySelectorAll('button[aria-controls]'))if(toolPanels.includes(button.getAttribute('aria-controls')))button.setAttribute('aria-expanded',String(!$(button.getAttribute('aria-controls')).hidden));
  if(open)$(id).querySelector('input,button,textarea')?.focus();else if(restoreFocus&&panelTrigger){const trigger=panelTrigger.getClientRects().length?panelTrigger:$('game-menu').querySelector('summary');trigger.focus();}
}
for(const disclosure of document.querySelectorAll('details[data-ui-details]'))disclosure.addEventListener('toggle',()=>{if(disclosure.open){const id=toolPanels.find(id=>!$(id).hidden);if(id)showPanel(id,false,false);}});
for(const [button,id]of [['cargo-toggle','cargo-panel'],['score-toggle','score-panel'],['precision-toggle','precision']])$(button).onclick=()=>showPanel(id,$(id).hidden);
$('settings-toggle').onclick=()=>{const a=input.stackArea;$('case-count').value=input.incomingBoxes.length;$('case-seed').value=input.generation?.seed??42;$('case-length').value=a.length;$('case-width').value=a.width;$('case-height').value=a.maxHeight;$('case-support').value=input.rules.minSupport;showPanel('settings',$('settings').hidden);};
$('help-toggle').onclick=()=>showPanel('help',$('help').hidden);$('import-toggle').onclick=()=>showPanel('import-panel',$('import-panel').hidden);
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>showPanel(b.dataset.close,false));
window.addEventListener('keydown',e=>{if(e.key==='Escape'){const id=toolPanels.find(id=>!$(id).hidden);if(id){showPanel(id,false);renderer.domElement.focus();}}});
$('new-case').onclick=()=>{try{const next=createCase({seed:$('case-seed').valueAsNumber,count:$('case-count').valueAsNumber,length:$('case-length').valueAsNumber,width:$('case-width').valueAsNumber,maxHeight:$('case-height').valueAsNumber});next.rules.minSupport=Number($('case-support').value);validateCase(next);remember();input=next;placements=[];selected=null;refresh(true);setView('overview');showPanel('settings',false);toast('新货单已生成。尺寸与来货为游戏设定。');}catch(e){toast(e.message);}};
$('reset').onclick=()=>{if(!placements.length)return;remember();placements=[];selected=null;refresh();showPanel('settings',false);toast('本局摆放已清空，可撤销。');};
function download(data,prefix){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=prefix+'-'+input.caseId.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,70)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-case').onclick=()=>download(input,'工况');$('export-plan').onclick=()=>download({...makePlan(input,placements),evaluation:evaluate(input,makePlan(input,placements))},'方案');
$('import-file').onchange=async()=>{try{const file=$('import-file').files[0];if(!file)return;if(file.size>2_000_000)throw Error('文件超过 2 MB，请选择当前模式的工况或方案。');$('import-text').value=await file.text();$('import-status').textContent='文件已读取，点击下方按钮校验。';}catch(e){$('import-status').textContent=e.message;}};
$('import-apply').onclick=()=>{try{if($('import-text').value.length>2_000_000)throw Error('JSON 超过 2 MB。');const data=JSON.parse($('import-text').value);if(data.schemaVersion==='packing-case/1'){validateCase(data);remember();input=clone(data);placements=[];selected=null;refresh(true);setView('overview');}else{const next=validatePlan(input,data);remember();placements=next.placements;refresh();}showPanel('import-panel',false);$('import-status').textContent='';toast('校验通过，已载入。');}catch(e){$('import-status').textContent='未载入，当前进度保留。'+e.message;}};
$('compare').onclick=async()=>{const button=$('compare');button.disabled=true;button.textContent='正在计算同货单参考方案…';await new Promise(r=>setTimeout(r,30));try{reference??=baselinePlan(input);const a=evaluate(input,makePlan(input,placements)),b=evaluate(input,reference),tbody=$('comparison-body');tbody.replaceChildren();for(const [label,key,fmt]of [['完成件数','placed',n=>n],['游戏分','score',n=>n],['紧凑度','fill',n=>(n*100).toFixed(1)+'%'],['最低支撑','minSupport',n=>(n*100).toFixed(1)+'%']]){const tr=document.createElement('tr');for(const v of [label,fmt(a[key]),fmt(b[key])]){const td=document.createElement('td');td.textContent=v;tr.append(td);}tbody.append(tr);}$('comparison').hidden=false;}catch(e){toast(e.message);}finally{button.disabled=false;button.textContent='比较参考排法';}};
$('load-reference').onclick=()=>{if(!reference)return;try{const p=validatePlan(input,reference);remember();placements=p.placements;selected=null;refresh();toast('参考方案已载入。撤销可回到自己的方案。');}catch(e){toast(e.message);}};
$('reload').onclick=()=>location.reload();
window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
let last=performance.now();function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-last)/1000,.1);last=now;if(cameraTarget){const t=1-Math.exp(-dt*5);camera.position.lerp(cameraTarget.position,t);controls.target.lerp(cameraTarget.target,t);if(camera.position.distanceTo(cameraTarget.position)<.015)cameraTarget=null;}controls.update();renderer.render(scene,camera);}requestAnimationFrame(frame);
try{
  const names=['forklift','box','woodBox','pallet','wallSide_windows','concrete'];let loaded=0;
  await Promise.all(names.map(async name=>{const gltf=await loader.loadAsync('./assets/teacher/'+name+'.glb');templates[name]=gltf.scene;gltf.scene.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.geometry.userData.teacher=true;for(const m of [].concat(o.material)){m.userData.teacher=true;if(m.map)m.map.userData.teacher=true;}}});$('loading-message').textContent=`已载入 ${++loaded} / ${names.length} 组资源`; }));
  refresh(true);setView('overview');ready=true;$('loading').hidden=true;if(saveError)toast(saveError);
}catch(e){console.error(e);$('loading-message').textContent='模型未能载入：'+e.message+'。请完整解压并通过启动文件打开。';$('reload').hidden=false;}

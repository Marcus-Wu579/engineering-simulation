// Shared by player placement, imported scripts and the reference planner.
export const EPS=1e-6;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const fail=(ok,message)=>{if(!ok)throw new Error(message);};
const idOK=id=>typeof id==='string'&&id.length>0&&id.length<=80;
const copy=o=>JSON.parse(JSON.stringify(o));
export function createCase({seed=42,count=12,length=2.4,width=2.4,maxHeight=3}={}){
  fail(Number.isSafeInteger(seed)&&seed>=0&&seed<=0xffffffff,'种子需要是 0–4294967295 的整数。');
  fail(Number.isInteger(count)&&count>=1&&count<=60,'来货数量需要在 1–60 件之间。');
  let state=seed>>>0;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  // Game dimensions; the texture source does not establish industrial carton specifications.
  const sizes=[[1.2,.8,.6],[.8,.6,.6],[.6,.6,.4],[1,.6,.5]];
  const incomingBoxes=Array.from({length:count},(_,i)=>{const [length,width,height]=sizes[Math.floor(random()*sizes.length)];return {id:'BOX-'+String(i+1).padStart(3,'0'),length,width,height,weight:null,allowedOrientations:[0,90],appearance:i%4===3?'woodBox':'box'};});
  const c={schemaVersion:'packing-case/1',layout:'open-floor/1',caseId:`open-${seed}-${count}-${length}x${width}x${maxHeight}`,source:'teacher-assets-synthetic-demo',units:{length:'m',mass:'kg',upAxis:'Y'},stackArea:{x:0,z:0,length,width,maxHeight},rules:{minSupport:.8},actualState:{version:0,boxes:[]},incomingBoxes,generation:{seed,note:'尺寸与数量为游戏设定；质量未知，不代表企业货流分布。'}};
  validateCase(c);return c;
}
export function footprint(box,row){
  const l=row.rotationY===90?box.width:box.length,w=row.rotationY===90?box.length:box.width;
  return {left:row.position.x-l/2,right:row.position.x+l/2,front:row.position.z-w/2,back:row.position.z+w/2,y:row.position.y,top:row.position.y+box.height,length:l,width:w};
}
function unionArea(rects){
  const cuts=[...new Set(rects.flatMap(r=>[r.left,r.right]))].sort((a,b)=>a-b);let area=0;
  for(let i=1;i<cuts.length;i++){
    const left=cuts[i-1],right=cuts[i],spans=rects.filter(r=>r.left<=left+EPS&&r.right>=right-EPS).sort((a,b)=>a.front-b.front);let end=-Infinity;
    for(const s of spans){if(s.back<=end)continue;area+=(right-left)*(s.back-Math.max(s.front,end));end=s.back;}
  }return area;
}
export function checkPlacement(c,box,row,occupied){
  const reasons=[];let support=0,centerSupported=false;
  if(!row?.position||!['x','y','z'].every(k=>finite(row.position[k])))return {valid:false,reasons:['落点坐标必须是有限数值。'],support,centerSupported};
  if(![0,90].includes(row.rotationY)||!(box.allowedOrientations??[0,90]).includes(row.rotationY))return {valid:false,reasons:['该箱不允许此朝向。'],support,centerSupported};
  const a=c.stackArea,s=footprint(box,row),rects=[];
  if(s.left<a.x-a.length/2-EPS||s.right>a.x+a.length/2+EPS||s.front<a.z-a.width/2-EPS||s.back>a.z+a.width/2+EPS)reasons.push('箱体超出堆垛区边界。');
  if(s.y< -EPS||s.top>a.maxHeight+EPS)reasons.push('箱体低于地面或超过限高。');
  for(const o of occupied){
    const b=footprint(o,o),r={left:Math.max(s.left,b.left),right:Math.min(s.right,b.right),front:Math.max(s.front,b.front),back:Math.min(s.back,b.back)};
    if(r.right-r.left<=EPS||r.back-r.front<=EPS)continue;
    if(Math.min(s.top,b.top)-Math.max(s.y,b.y)>EPS)reasons.push(`与 ${o.id} 重叠。`);
    if(Math.abs(s.y-b.top)<=EPS){rects.push(r);centerSupported ||= row.position.x>=r.left-EPS&&row.position.x<=r.right+EPS&&row.position.z>=r.front-EPS&&row.position.z<=r.back+EPS;}
  }
  if(Math.abs(s.y)<=EPS){support=1;centerSupported=true;}else{support=Math.min(1,unionArea(rects)/(box.length*box.width));}
  if(support+EPS<c.rules.minSupport)reasons.push(`底面支撑 ${(support*100).toFixed(0)}%，低于本局 ${(c.rules.minSupport*100).toFixed(0)}% 规则。`);
  if(!centerSupported)reasons.push('箱底中心没有承托。');
  return {valid:reasons.length===0,reasons,support,centerSupported,bounds:s};
}
export function dropHeight(box,x,z,rotationY,occupied){
  const s=footprint(box,{position:{x,y:0,z},rotationY});let y=0;
  for(const o of occupied){const b=footprint(o,o);if(Math.min(s.right,b.right)-Math.max(s.left,b.left)>EPS&&Math.min(s.back,b.back)-Math.max(s.front,b.front)>EPS)y=Math.max(y,b.top);}
  return Math.round(y*1e6)/1e6;
}
function validateBox(b){
  fail(idOK(b?.id),'箱号需要是 1–80 字符的文本。');
  fail(['length','width','height'].every(k=>finite(b[k])&&b[k]>0&&b[k]<=30),b.id+' 的尺寸必须为正数，且不超过 30 米。');
  fail(b.weight==null||(finite(b.weight)&&b.weight>=0),b.id+' 的质量无效。');
  fail(b.allowedOrientations==null||(Array.isArray(b.allowedOrientations)&&b.allowedOrientations.length>0&&b.allowedOrientations.every(v=>v===0||v===90)),b.id+' 的允许朝向无效。');
}
export function validateCase(c){
  fail(c?.schemaVersion==='packing-case/1'&&c.layout==='open-floor/1','请选择开放叠放工况（packing-case/1、open-floor/1）。');
  fail(idOK(c.caseId)&&idOK(c.source),'工况需要编号与来源。');
  fail(c.units?.length==='m'&&c.units?.mass==='kg'&&c.units?.upAxis==='Y','工况需要米、千克和 Y 向上坐标。');
  const a=c.stackArea;
  fail(a&&['x','z','length','width','maxHeight'].every(k=>finite(a[k]))&&a.length>=1&&a.length<=12&&a.width>=1&&a.width<=12&&a.maxHeight>=.5&&a.maxHeight<=8&&Math.abs(a.x)<=20&&Math.abs(a.z)<=20,'堆垛区长宽需在 1–12 米，高度在 0.5–8 米，中心距原点不超过 20 米。');
  fail(c.rules&&finite(c.rules.minSupport)&&c.rules.minSupport>=.5&&c.rules.minSupport<=1,'最低支撑比例需要在 50%–100% 之间。');
  fail(Number.isSafeInteger(c.actualState?.version)&&c.actualState.version>=0&&Array.isArray(c.actualState.boxes)&&Array.isArray(c.incomingBoxes)&&c.actualState.boxes.length+c.incomingBoxes.length<=100&&c.incomingBoxes.length<=60,'工况需有初始状态与来货清单，新来货最多 60 件，总箱数最多 100。');
  const ids=new Set();
  for(const b of [...c.actualState.boxes,...c.incomingBoxes]){validateBox(b);fail(!ids.has(b.id),'工况箱号重复：'+b.id);ids.add(b.id);}
  const occupied=[];
  for(const b of c.actualState.boxes){const check=checkPlacement(c,b,b,occupied);fail(check.valid,'已有垛 '+b.id+'：'+check.reasons.join(' '));occupied.push(b);}
  return c;
}
export function makePlan(c,placements,source='player'){
  return {schemaVersion:'packing-plan/1',layout:'open-floor/1',caseId:c.caseId,stateVersion:c.actualState.version,planId:c.caseId+'-'+source,source,placements:copy(placements),unplaced:c.incomingBoxes.filter(b=>!placements.some(r=>r.boxId===b.id)).map(b=>({boxId:b.id,reason:'尚未放置'}))};
}
export function validatePlan(c,p){
  validateCase(c);
  fail(p?.schemaVersion==='packing-plan/1'&&p.layout==='open-floor/1','请选择开放叠放方案（packing-plan/1、open-floor/1）。');
  fail(p.caseId===c.caseId,'方案工况编号与当前货单不同。');
  fail(p.stateVersion===c.actualState.version,'方案的初始垛态版本已变化，请重新求解。');
  fail(Array.isArray(p.placements)&&p.placements.length<=c.incomingBoxes.length,'方案落位清单无效。');
  const catalog=new Map(c.incomingBoxes.map(b=>[b.id,b])),seen=new Set(),occupied=[...c.actualState.boxes],rows=[];
  for(const r of p.placements){
    fail(idOK(r?.boxId)&&catalog.has(r.boxId),'方案包含未知箱号。');fail(!seen.has(r.boxId),'方案箱号重复：'+r.boxId);seen.add(r.boxId);
    const box=catalog.get(r.boxId),check=checkPlacement(c,box,r,occupied);fail(check.valid,box.id+'：'+check.reasons.join(' '));
    const row={boxId:box.id,position:{x:r.position.x,y:Math.max(0,r.position.y),z:r.position.z},rotationY:r.rotationY};rows.push(row);occupied.push({...box,...row,id:box.id});
  }
  return makePlan(c,rows,typeof p.source==='string'?p.source.slice(0,80):'import');
}
export function occupiedBoxes(c,placements){const cat=new Map(c.incomingBoxes.map(b=>[b.id,b]));return [...c.actualState.boxes,...placements.map(r=>({...cat.get(r.boxId),...r,id:r.boxId}))];}
export function evaluate(c,p){
  const valid=validatePlan(c,p),all=occupiedBoxes(c,valid.placements),supports=[],acc=[];
  for(const b of all){supports.push(checkPlacement(c,b,b,acc).support);acc.push(b);}
  let fill=0,envelopeVolume=0,volume=0,height=0,footprintArea=0,centerOfMass=null;
  if(all.length){
    const shapes=all.map(b=>footprint(b,b));height=Math.max(...shapes.map(s=>s.top));footprintArea=(Math.max(...shapes.map(s=>s.right))-Math.min(...shapes.map(s=>s.left)))*(Math.max(...shapes.map(s=>s.back))-Math.min(...shapes.map(s=>s.front)));
    envelopeVolume=footprintArea*height;volume=all.reduce((v,b)=>v+b.length*b.width*b.height,0);fill=Math.min(1,volume/envelopeVolume);
    if(all.every(b=>b.weight!=null)&&all.reduce((w,b)=>w+b.weight,0)>0){const m=all.reduce((w,b)=>w+b.weight,0);centerOfMass={x:all.reduce((v,b)=>v+b.weight*b.position.x,0)/m,y:all.reduce((v,b)=>v+b.weight*(b.position.y+b.height/2),0)/m,z:all.reduce((v,b)=>v+b.weight*b.position.z,0)/m};}
  }
  const completion=c.incomingBoxes.length?valid.placements.length/c.incomingBoxes.length:0,minSupport=supports.length?Math.min(...supports):0;
  return {placed:valid.placements.length,total:c.incomingBoxes.length,completion,fill,volume,envelopeVolume,footprintArea,height,minSupport,centerOfMass,score:Math.round(100*completion*(.55*fill+.45*minSupport)),scoringVersion:'geometry-score/1'};
}
export function baselinePlan(c){
  validateCase(c);const placed=[],occupied=[...c.actualState.boxes];
  for(const box of [...c.incomingBoxes].sort((a,b)=>b.length*b.width*b.height-a.length*a.width*a.height||a.id.localeCompare(b.id))){
    let best=null;
    for(const rotationY of box.allowedOrientations??[0,90]){
      const l=rotationY===90?box.width:box.length,w=rotationY===90?box.length:box.width,a=c.stackArea;
      const xs=new Set([a.x-a.length/2+l/2,a.x+a.length/2-l/2]),zs=new Set([a.z-a.width/2+w/2,a.z+a.width/2-w/2]);
      for(const o of occupied){const b=footprint(o,o);xs.add(b.right+l/2);xs.add(b.left+l/2);zs.add(b.back+w/2);zs.add(b.front+w/2);}
      for(const x of xs)for(const z of zs){
        const y=dropHeight(box,x,z,rotationY,occupied),r={boxId:box.id,position:{x:Math.round(x*1e6)/1e6,y,z:Math.round(z*1e6)/1e6},rotationY};
        if(!checkPlacement(c,box,r,occupied).valid)continue;
        const shapes=[...occupied.map(o=>footprint(o,o)),footprint(box,r)];
        const vol=(Math.max(...shapes.map(s=>s.right))-Math.min(...shapes.map(s=>s.left)))*(Math.max(...shapes.map(s=>s.back))-Math.min(...shapes.map(s=>s.front)))*Math.max(...shapes.map(s=>s.top));
        const cost=vol+y*.001;
        if(!best||cost<best.cost-EPS)best={row:r,cost};
      }
    }
    if(best){placed.push(best.row);occupied.push({...box,...best.row,id:box.id});}
  }return makePlan(c,placed,'reference-greedy');
}

import { WORKSPACE, reachableLeg } from './arm-workspace.js';
import { armClearsStack } from './playback.js';
import {
  BED, BUFFER_FRONT, BUFFER_REAR, DECK, DOCK_Z,
  EXCEPTION_Z, FOLD, INFEED_CAPACITY, INFEED_FRONT_X, INFEED_PITCH, INFEED_ROWS, INSPECTION_X, LANES, LAYOUT,
  LOAD_X, MAIN_X, PALLET, REVIEW_AISLE_X, REVIEW_PALLET_X, REVIEW_PALLET_Z, REVIEW_SLOTS, ROW_AREA, SLOTS, TOOL_X,
  admits, cartonOnBranch, parkingPose, pose, translate,
} from './rail-layout.js';

const stop = p => ({ ...p, pitch:0 });
const dockHeight = (p,y) => ({ ...p,y });
const yawDelta = (a,b) => ((b-a+540)%360)-180;
const ease = t => t*t*(3-2*t);
const mix = (a,b,t) => ({
  x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t, z:a.z+(b.z-a.z)*t,
  rotationY:t===1 ? b.rotationY : a.rotationY+yawDelta(a.rotationY,b.rotationY)*t,
  pitch:(a.pitch??0)*(1-t)+(b.pitch??0)*t,
  gap:(a.gap??WORKSPACE.clamp.restGap)*(1-t)+(b.gap??WORKSPACE.clamp.restGap)*t,
});
const duration = (from,to) => Math.round(Math.abs(to-from)*455);
const stageWeights = [1,3,2,0,4,5];

function makeTimeline(input) {
  const waiting=input.incomingBoxes.filter(admits);
  const receiving=INFEED_ROWS.map((_,i)=>waiting.slice(i*INFEED_CAPACITY,(i+1)*INFEED_CAPACITY));
  const boxes=new Map(receiving.flatMap((row,index)=>row.map((box,slot)=>[box.id,{
    initial:pose(INFEED_FRONT_X-slot*INFEED_PITCH,BED,INFEED_ROWS[index]),steps:[],
  }])));
  return {
    events:[], tracks:{ boxes,carts:new Map(LANES.flatMap(lane=>[0,1].map(i=>[lane.id+(i+1),{initial:parkingPose(lane,i),steps:[]}]))),
      reviewer:new Map(),
      arms:new Map(LANES.map(l=>[l.id,{initial:{railX:ROW_AREA.x,tool:FOLD},steps:[]}])),
    },
    end:0, checkpoints:[0], moves:[], releases:[], readings:[], rejected:[], cleared:[], staged:[],
    reviewPositions:[], registerEnd:580,
    input, receiving, infeedFree:580, reviewPalletCount:0,
  };
}

function event(t, start, ms, meta, changes = []) {
  const end=start+Math.max(1,ms);
  const section={start,end,...meta};
  t.events.push(section);
  t.end=Math.max(t.end,end);
  for(const [type,id,from,to,draw] of changes) {
    const tracks=t.tracks[type];
    if(!tracks.has(id)) tracks.set(id,{initial:null,steps:[]});
    const track=tracks.get(id);
    track.steps.push({start,end,from,to,draw});
  }
  return end;
}

function frames(t) {
  for(const map of Object.values(t.tracks)) for(const track of map.values()) track.steps.sort((a,b)=>a.start-b.start);
  t.events.sort((a,b)=>a.start-b.start);
  t.releases.sort((a,b)=>a.time-b.time);
  t.moves.sort((a,b)=>a.start-b.start);
  const points=[...new Set([0,t.end,...t.events.flatMap(e=>[e.start,e.end])])].sort((a,b)=>a-b);
  t.sections=points.slice(0,-1).map((start,i)=>{
    const active=t.events.filter(ev=>ev.start<=start && ev.end>start);
    const overlay=active.filter(ev=>!ev.advance).reduce((best,ev)=>!best||stageWeights[ev.stage]>stageWeights[best.stage] ? ev : best,null);
    return {start,end:points[i+1],active,...(overlay?{stage:overlay.stage,label:overlay.label,boxId:overlay.boxId}:{
      stage:2,label:'等待下一处交接',
    })};
  });
  function sampleTracks(map,time) {
    const poses=new Map();
    for(const [id,track] of map) {
      const step=track.steps.findLast(s=>s.start<=time);
      const fraction=!step?0:Math.min(1,(time-step.start)/(step.end-step.start));
      const state=!step?track.initial:fraction===1?step.to:step.draw?.(fraction)??mix(step.from,step.to,ease(fraction));
      if(state) poses.set(id,state);
    }
    return poses;
  }
  t.frameAt=(time,section)=>{
    const active=section?.active??[];
    const boxes=sampleTracks(t.tracks.boxes,time);
    const scan=active.find(e=>e.scan);
    const lanes=LANES.map(lane=>{
      const here=active.filter(e=>e.lane===lane.id);
      const work=here.find(e=>e.stage===5)??here.find(e=>e.stage===4)??here.find(e=>e.stage===2);
      const buffered=[...boxes.values()].filter(p=>p.x>=BUFFER_REAR-.002&&p.x<=BUFFER_FRONT+.002&&
        Math.abs(p.z-lane.drive)<.001&&Math.abs(p.y-BED)<.002).length;
      return {id:lane.id,buffered,label:work?.label??'待命',cart:work?.cart,boxId:work?.boxId,stage:work?.stage};
    });
    const focus=active.find(e=>e.boxId===section?.boxId && e.stage===section?.stage)??active[0];
    const reviewSlots=REVIEW_SLOTS.map(()=>null);
    const waitingReviews=new Map();
    for(const {id,slot,at,until} of t.reviewPositions) {
      if(at<=time && time<until) waitingReviews.set(id,slot);
    }
    for(const [id,slot] of waitingReviews) reviewSlots[slot]=id;
    return {
      boxes, reviewPalletCount:t.reviewPalletCount,
      reviewer:sampleTracks(t.tracks.reviewer,time).get('review'),
      reviewBoxId:active.find(e=>e.manual)?.boxId,
      staged:t.staged.filter(x=>x.time<=time).map(x=>x.id),
      transfers:active.filter(e=>e.transfer!=null).map(e=>({key:e.transfer,progress:(time-e.start)/(e.end-e.start)})),
      rejected:t.rejected.filter(x=>x.time<=time).map(x=>x.id),
      reviewBench:waitingReviews.size,reviewSlots,
      reviewWait:active.find(e=>e.reviewWait)?.boxId,
      carts:sampleTracks(t.tracks.carts,time), arms:sampleTracks(t.tracks.arms,time),
      focusCart:focus?.cart??(focus?.lane??'A')+'1',focusArm:focus?.lane??'A',scan:!!scan,scanBoxId:scan?.boxId,scanLane:scan?.infeedLane,lanes,
      measured:t.readings.filter(x=>x.time<=time).map(x=>x.id),
      landed:t.releases.filter(x=>x.time<=time).map(x=>x.row),
    };
  };
  t.initial=t.frameAt(0,t.sections[0]); t.final=t.frameAt(t.end,null);
  return t;
}

function register(t) {
  event(t,0,t.registerEnd,{stage:0,label:'来料登记 · 货箱已在卸货滚筒区排队'});
  t.checkpoints.push(t.registerEnd);
}

function feed(t,box,index,earliestOnMain,measureOnly=false,reviewWait=false) {
  const lane=Math.floor(index/INFEED_CAPACITY);
  const queue=t.receiving[lane];
  const slot=index%INFEED_CAPACITY;
  const laneZ=INFEED_ROWS[lane];
  const front=pose(INFEED_FRONT_X,BED,laneZ);
  const detector=pose(INSPECTION_X,BED,laneZ);
  const entry=pose(MAIN_X,BED,laneZ);
  const approachMs=570, scanMs=650, mergeMs=700;
  const start=Math.max(t.infeedFree,earliestOnMain-approachMs-scanMs-mergeMs);
  if(start>t.infeedFree) event(t,t.infeedFree,start-t.infeedFree,
    {stage:1,wait:true,reviewWait,boxId:box.id,label:reviewWait ? '卸货道挡停，等待复核区腾位' : '卸货道挡停，等待下游放行'});
  const atGate=event(t,start,approachMs,{stage:1,boxId:box.id,label:'从卸货道直行进入质检门'},
    [['boxes',box.id,front,detector]]);
  const advance=queue.slice(slot+1).map((next,i)=>['boxes',next.id,
    pose(front.x-(i+1)*INFEED_PITCH,BED,laneZ),pose(front.x-i*INFEED_PITCH,BED,laneZ)]);
  if(advance.length) event(t,atGate+30,610,{stage:1,boxId:box.id,advance:true,label:'卸货滚筒道补位'},advance);
  const measured=event(t,atGate,scanMs,{stage:1,boxId:box.id,label:'读取箱号、外尺寸和质量',scan:true,infeedLane:lane});
  t.readings.push({time:measured,id:box.id});
  t.measureEnd??=measured;
  if(measureOnly) return measured;
  t.infeedFree=event(t,measured,mergeMs,{stage:2,boxId:box.id,transfer:'receiving-'+laneZ,label:'质检后直行进入主线'},
    [['boxes',box.id,detector,entry]]);
  return t.infeedFree;
}

export function createRailIntake(input) {
  const t=makeTimeline(input);
  register(t);
  const first=input.incomingBoxes.find(admits);
  if(first) feed(t,first,0,t.registerEnd,true);
  t.measureEnd??=t.end;
  t.intakeEnd=t.end;
  return frames(t);
}

function reserve(intervals,earliest,length) {
  let start=earliest;
  for(const interval of intervals) {
    if(start+length<=interval.start) break;
    start=Math.max(start,interval.end);
  }
  intervals.push({start,end:start+length});
  intervals.sort((a,b)=>a.start-b.start);
  return start;
}

function cartTrack(t,start,ms,lane,id,from,to,label,loads=[]) {
  const changes=[['carts',id,from,to]];
  for(const item of loads) {
    changes.push(['boxes',item.box.id,pose(from.x+item.slot,DECK,from.z),pose(to.x+item.slot,DECK,to.z)]);
  }
  return event(t,start,ms,{stage:4,boxId:loads[0]?.box.id,lane:lane.id,cart:id,label:id+' '+label},changes);
}

function dispatchArm(t, lane, id, axle, item, enter, currentArm) {
  const {box,row,slot,old}=item;
  const z=pose(5+TOOL_X,0,ROW_AREA.z+row.position.z);
  const grip={...pose(5+TOOL_X,DECK+box.height,DOCK_Z),gap:box.width};
  const ready=pose(grip.x,1.22,DOCK_Z);
  const open=p=>({...p,gap:box.width+WORKSPACE.clamp.openExtra});
  const stackBase=t.input.layout === LAYOUT ? PALLET.height : 0;
  const targetY=row.position.y+stackBase;
  const high=Math.max(.84,targetY,...old.map(b=>b.position.y+stackBase+b.height+WORKSPACE.liftClearance));
  const lifted=dockHeight(grip,high+box.height);
  const target={...dockHeight(z,targetY+box.height),rotationY:row.rotationY,gap:box.width};
  const targetHigh=dockHeight(target,high+box.height);
  const railX=ROW_AREA.x+row.position.x-TOOL_X;
  const dx=railX-5;
  const nearby=old.map(b=>({...b,position:{...b.position,y:b.position.y+stackBase,x:ROW_AREA.x+b.position.x-dx-5}}));
  const stops=[FOLD,ready,open(grip),lifted,targetHigh,open(target)];
  if(!stops.slice(1).every((p,i)=>reachableLeg(stops[i],p)&&armClearsStack(stops[i],p,nearby,box.width))) {
    throw new Error(box.id+' 的连续垛位轨迹超出行程或夹爪净空。');
  }
  let time=enter;
  let arm=currentArm;
  const world=p=>translate(p,dx,lane.z);
  const cargo=p=>dockHeight(world(p),p.y-box.height);
  const move=(stage,label,ms,tool,extra=[],base=railX)=>{
    const to={railX:base,tool};
    const draw=f=>({railX:armFrom.railX+(to.railX-armFrom.railX)*ease(f),tool:mix(armFrom.tool,tool,ease(f))});
    const armFrom=arm;
    time=event(t,time,ms,{stage,label:lane.id+' 线 · '+label,boxId:box.id,lane:lane.id,cart:id},
      [['arms',lane.id,armFrom,to,draw],...extra]);
    arm=to;
  };
  const cartPosition=pose(railX+TOOL_X-slot,0,lane.drive);
  const targetRail={railX,tool:FOLD};
  const railTravel=Math.abs(arm.railX-railX);
  const reposition=Math.max(360,Math.round(Math.abs(cartPosition.x-axle.position.x)*550));
  const railDuration=railTravel>.0001?350+Math.round(railTravel*590):0;
  if(railDuration) move(4,'空臂收拢沿轨横移',railDuration,FOLD,[],railX);
  const cartEnd=cartTrack(t,enter,reposition,lane,id,axle.position,cartPosition,'载货对准停靠线',axle.loads);
  time=Math.max(time,cartEnd);
  move(4,'底座与车辆锁止，侧夹下降',410,ready);
  move(4,'张爪对准箱体',380,open(grip));
  move(4,'夹爪闭合',235,grip);
  move(4,'垂直抬离车台',530,lifted,[['boxes',box.id,cargo(grip),cargo(lifted)]]);
  const carried=time;
  move(5,'越过既有货垛',720,targetHigh,[['boxes',box.id,cargo(lifted),cargo(targetHigh)]]);
  move(5,'垂直降至支撑面',500,target,[['boxes',box.id,cargo(targetHigh),stop(cargo(target))]]);
  move(5,'张开夹具并确认落位',245,open(target));
  const release=time;
  t.releases.push({row,time});
  move(5,'空夹爪垂直退出',300,open(targetHigh));
  move(5,'抬高退至交接侧',440,open(lifted));
  move(5,'轨道侧收拢',590,ready);
  move(5,'空臂锁入收拢姿态',310,FOLD);
  t.moves.push({loadStart:item.loadStart,start:enter,carried,end:time,release,boxId:box.id});
  return {time,arm:targetRail,cartPosition};
}

function unloadTrip(t,line,batch,depart) {
  const {lane}=line;
  const id=batch.id;
  let time=Math.max(depart,line.driveFree);
  let position=pose(LOAD_X,0,lane.drive);
  const firstX=ROW_AREA.x+batch.items[0].row.position.x-batch.items[0].slot;
  line.dockFree=time+Math.round(Math.max(360,(firstX-position.x)*550)*.56)+110;
  let loads=[...batch.items];
  for(const item of batch.items) {
    const result=dispatchArm(t,lane,id,{position,loads},item,time,line.arm);
    time=result.time; position=result.cartPosition; line.arm=result.arm;
    loads=loads.filter(load=>load!==item);
  }
  const park=parkingPose(lane,batch.index);
  const across=450, home=Math.max(350,Math.round(Math.abs(position.x-park.x)*440));
  const returnStart=reserve(line.returnSlots,time,across+home+450);
  let previous=position;
  for(const [ms,next,label] of [
    [across,pose(position.x,0,lane.back),'空车退入回程通道'],
    [home,pose(park.x,0,lane.back),'返回待命位'],
    [450,park,'停入待命位'],
  ]) {
    time=cartTrack(t,Math.max(time,returnStart),ms,lane,id,previous,next,label);
    if(previous===position) line.driveFree=time;
    previous=next;
  }
  line.available[batch.index]=time;
}

function prepareCart(t,line,batch,arrival) {
  const lane=line.lane;
  const park=parkingPose(lane,batch.index);
  const delta=Math.abs(park.x-LOAD_X);
  const side=390, along=delta>.001?Math.round(delta*440):0, out=430;
  const turn=reserve(line.returnSlots,Math.max(0,line.available[batch.index],line.dockFree-side-along,arrival-side-along-out),
    side+along+out);
  let time=cartTrack(t,turn,side,lane,batch.id,park,pose(park.x,0,lane.back),'驶出待命位');
  if(along) time=cartTrack(t,time,along,lane,batch.id,pose(park.x,0,lane.back),pose(LOAD_X,0,lane.back),'沿回程侧靠近出口');
  batch.ready=cartTrack(t,time,out,lane,batch.id,pose(LOAD_X,0,lane.back),pose(LOAD_X,0,lane.drive),'接替装车位并锁止');
}

function crossTransfer(t,start,box,from,to,lane,label) {
  return event(t,start,670,{stage:2,boxId:box.id,lane,transfer:from.z,label},
    [['boxes',box.id,from,to,f=>{
      // The pop-up belts lift a few millimetres while the carton moves sideways.
      const p=mix(from,to,ease(f));
      p.y+=Math.max(0,.019*Math.sin(Math.PI*f)-.007);
      return p;
    }]]);
}

function moveToReviewPallet(t, box, table, index, start) {
  const pallet=Math.floor(index/3);
  const side=pallet%2;
  const targetX=REVIEW_PALLET_X[side];
  const targetZ=REVIEW_PALLET_Z[Math.floor(pallet/2)]+(.48-(index%3)*.48);
  const parked=pose(REVIEW_AISLE_X,0,table.z+.08);
  const holding=pose(REVIEW_AISLE_X+.28,.88,table.z-.30);
  const atAisle=pose(REVIEW_AISLE_X+.18,.88,4.40);
  const atRow=pose(REVIEW_AISLE_X+.12,.88,targetZ);
  const over=pose(targetX,.88,targetZ);
  const feet=pose(REVIEW_AISLE_X+(side ? .24 : -.23),0,targetZ+.12);
  const target=pose(targetX,PALLET.height,targetZ);
  let time=start;
  let worker=parked;
  let cargo=table;
  if(!t.tracks.reviewer.size) t.tracks.reviewer.set('review',{initial:parked,steps:[]});
  const move=(ms,label,person,boxPose)=>{
    const changes=[['reviewer','review',worker,person]];
    if(boxPose) changes.push(['boxes',box.id,cargo,boxPose]);
    time=event(t,time,ms,{stage:2,boxId:box.id,manual:!!boxPose,review:true,label},changes);
    worker=person;
    cargo=boxPose??cargo;
  };
  move(360,'复核台读取异常件',parked);
  move(520,'复核员取箱',parked,holding);
  const pickup=time;
  t.cleared.push({id:box.id,time});
  move(820,'复核员送往周转笼',pose(REVIEW_AISLE_X,0,4.79),atAisle);
  move(Math.max(380,Math.round((4.4-targetZ)*460)),'沿复核区通道搬运',
    pose(REVIEW_AISLE_X,0,targetZ+.40),atRow);
  move(440,'对准周转笼',feet,over);
  move(440,'复核件放入周转笼',{...feet,y:-.58},target);
  t.staged.push({id:box.id,time});
  move(350,'复核员离开托盘',pose(REVIEW_AISLE_X,0,targetZ+.30));
  move(Math.max(440,Math.round((parked.z-targetZ-.30)*460)),'复核员返回工作台',parked);
  return {pickup,end:time};
}

function queueForReview(t, box, at, slotFree, worker) {
  const slots=REVIEW_SLOTS.map(x=>pose(x,BED,EXCEPTION_Z));
  let time=at;
  t.rejected.push({id:box.id,time});
  for(let slot=slots.length-1;slot>0;slot--) {
    const start=Math.max(time,slotFree[slot-1]);
    const end=event(t,start,duration(slots[slot].x,slots[slot-1].x),{
      stage:2,boxId:box.id,review:true,label:'异常支线补位 · '+(slot+1)+' 号位移至 '+slot+' 号位',
    },[['boxes',box.id,slots[slot],slots[slot-1]]]);
    t.reviewPositions.push({id:box.id,slot,at:time,until:end});
    slotFree[slot]=end;
    time=end;
  }
  const trip=moveToReviewPallet(t,box,slots[0],worker.count,Math.max(time,worker.free));
  t.reviewPositions.push({id:box.id,slot:0,at:time,until:trip.pickup});
  slotFree[0]=trip.pickup;
  worker.count++;
  worker.free=trip.end;
}

export function appendRailPacking(_intake,input,plan) {
  const t=makeTimeline(input);
  register(t);
  const planned=new Map(plan.placements.map(r=>[r.boxId,r]));
  const lines=new Map(LANES.map(lane=>[lane.id,{lane,arm:{railX:ROW_AREA.x,tool:FOLD},
    pending:0,batch:null,batches:0,available:[0,0],dockFree:0,driveFree:0,rearFree:0,frontFree:0,returnSlots:[],
    old:input.actualState.boxes.filter(b=>b.zoneId===lane.id)}]));
  const admissible=input.incomingBoxes.filter(admits);
  const exceptionTotal=admissible.filter(box=>!planned.has(box.id)).length;
  t.reviewPalletCount=Math.ceil(exceptionTotal/3);
  for(const box of admissible) if(planned.has(box.id)) lines.get(box.outlet).pending++;
  for(const line of lines.values()){
    const order=input.incomingBoxes.filter(b=>b.outlet===line.lane.id&&planned.has(b.id)).map(b=>b.id);
    const ordered=plan.placements.filter(r=>r.zoneId===line.lane.id).map(r=>r.boxId);
    if(order.join('|')!==ordered.join('|')) throw new Error(line.lane.id+' 支线的方案顺序与输送先后不一致。');
  }
  const trunk=[];
  const reviewSlotFree=REVIEW_SLOTS.map(()=>0);
  const reviewer={count:0,free:0};
  for(const [index,box] of admissible.entries()) {
    const row=planned.get(box.id);
    const line=lines.get(box.outlet);
    const entryZ=INFEED_ROWS[Math.floor(index/INFEED_CAPACITY)];
    const exitZ=row?line.lane.drive:EXCEPTION_Z;
    const clearX=row?BUFFER_REAR:REVIEW_SLOTS.at(-1);
    const clearPose=pose(clearX,BED,exitZ);
    const headway=trunk.reduce((start,p)=>p.z<=exitZ+.60
      ?Math.max(start,p.clear-duration(entryZ,p.z)+350):start,0);
    const exitFree=row?line.rearFree:reviewSlotFree.at(-1);
    const releaseAt=exitFree-duration(entryZ,exitZ);
    const leave=feed(t,box,index,Math.max(headway,releaseAt),false,!row && releaseAt>=headway);
    const entry=pose(MAIN_X,BED,entryZ);
    const branch=pose(MAIN_X,BED,exitZ);
    let time=event(t,leave,duration(entryZ,exitZ),{stage:2,boxId:box.id,lane:row?box.outlet:null,
      label:row?'单向分流至 '+box.outlet+' 口':'单向送至复核支线'},
      [['boxes',box.id,entry,branch,f=>mix(entry,branch,f)]]);
    if(!row){
      time=crossTransfer(t,time,box,branch,clearPose,null,'横移进复核短支线');
      trunk.push({z:exitZ,clear:time});
      queueForReview(t,box,time,reviewSlotFree,reviewer);
      continue;
    }
    if(!line.batch){
      const index=line.batches++%2;
      line.batch={index,id:line.lane.id+(index+1),items:[]};
      prepareCart(t,line,line.batch,time);
    }
    const batch=line.batch;
    time=crossTransfer(t,time,box,branch,clearPose,box.outlet,box.outlet+' 口横移进后积放位');
    trunk.push({z:exitZ,clear:time});
    const buffer=cartonOnBranch(BUFFER_FRONT,box.length,exitZ);
    const frontStart=Math.max(time,line.frontFree);
    if(frontStart>time) event(t,time,frontStart-time,{stage:2,wait:true,lane:box.outlet,boxId:box.id,label:'后积放位等待前位空闲'});
    time=event(t,frontStart,520,{stage:2,boxId:box.id,lane:box.outlet,label:'已进入前积放位'},
      [['boxes',box.id,clearPose,buffer]]);
    line.rearFree=time;
    const slot=SLOTS[batch.items.length];
    const endX=LOAD_X+slot;
    const next=pose(endX,DECK,exitZ);
    const loadStart=Math.max(time,batch.ready);
    if(loadStart>time) event(t,time,loadStart-time,{stage:2,wait:true,lane:box.outlet,boxId:box.id,label:'前积放位等待小车停靠'});
    time=event(t,loadStart,Math.round((endX-BUFFER_FRONT)*740),{stage:4,boxId:box.id,lane:box.outlet,cart:batch.id,
      label:batch.id+' 已停稳，下斜带直接送箱上车'},
      [['boxes',box.id,buffer,next,f=>cartonOnBranch(BUFFER_FRONT+(endX-BUFFER_FRONT)*(f*f*(3-2*f)),box.length,exitZ)]]);
    line.frontFree=time;
    batch.items.push({row,box,slot,loadStart,old:[...line.old]});
    line.old.push({...box,position:row.position,rotationY:row.rotationY});
    line.pending--;
    if(batch.items.length===SLOTS.length || !line.pending) {
      const label=batch.items.length===SLOTS.length?'两箱装满，发车':'批次尾箱，放行';
      const depart=event(t,time,240,{stage:4,boxId:box.id,lane:box.outlet,cart:batch.id,label:batch.id+' '+label});
      unloadTrip(t,line,batch,depart);
      line.batch=null;
    }
  }
  t.measureEnd??=t.registerEnd;
  t.intakeEnd=t.infeedFree;
  t.checkpoints.push(t.end);
  return frames(t);
}

export function sampleRail(t,time,preferredStage=null,preferredBox=null) {
  const interval=t.sections.find(part=>time<part.end);
  if(!interval) return {section:null,frame:t.final};
  const event=interval.active.find(part=>!part.advance && part.stage===preferredStage && (!preferredBox||part.boxId===preferredBox));
  const section=event?{...interval,stage:event.stage,label:event.label,boxId:event.boxId}:interval;
  return {section,frame:t.frameAt(time,section)};
}

export function stageRange(t,stage,cursor) {
  let ranges;
  if(stage===4 || stage===5) {
    ranges=t.moves.map(move=>({boxId:move.boxId,start:stage===4?move.loadStart:move.carried,
      end:stage===4?move.carried:move.release,label:stage===4?'已装车转运并夹起货箱':'落位已确认'}));
  } else {
    const clips=new Map();
    for(const event of t.events.filter(event=>event.stage===stage && !event.wait && !event.advance && !event.review)) {
      const key=event.boxId;
      const clip=clips.get(key);
      clips.set(key,clip?{...clip,end:event.end,label:event.label}:event);
    }
    ranges=[...clips.values()];
  }
  ranges.sort((a,b)=>a.start-b.start);
  return ranges.find(range=>range.end>cursor)??ranges[0];
}

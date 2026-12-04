export const SAVE_SCHEMA='teacher-challenge/1';
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function angleError(a,b,offsets=[0,Math.PI]){return Math.min(...offsets.map(o=>Math.abs(Math.atan2(Math.sin(a-b-o),Math.cos(a-b-o)))));}
export function rotateXZ(x,z,heading){return {x:Math.cos(heading)*x+Math.sin(heading)*z,z:-Math.sin(heading)*x+Math.cos(heading)*z};}
export function headingOf(q){return Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.y*q.y+q.z*q.z));}
export function goalCheck(cargo,target){
  if(!cargo||!target)return {ok:false,reason:'没有对应的货物或目标。'};
  const off=rotateXZ(cargo.rootToBottomLocal?.x??0,cargo.rootToBottomLocal?.z??0,cargo.heading);
  const root={x:cargo.position.x-off.x,y:cargo.position.y-(cargo.rootToBottomLocal?.y??0),z:cargo.position.z-off.z};
  const ref=target.referencePoint?.position??target.position;
  const positionError=Math.hypot(root.x-ref.x,root.y-ref.y,root.z-ref.z),yawError=angleError(cargo.heading,target.heading,target.acceptedYawOffsets??[0,Math.PI]);
  const distance=target.distanceTolerance??.2,angle=target.angleTolerance??.349066,bounds=target.boundsTolerance??.5;
  let reason='位置与朝向正确';
  if(cargo.held)reason='先降低货叉，将货物释放到承托面。';
  else if(!cargo.grounded)reason='货物还没有落稳承托面。';
  else if((cargo.upDot??1)<.96)reason='托盘倾斜，请扶正后重放。';
  else if((cargo.speed??0)>.16||(cargo.angularSpeed??0)>.3)reason='等待货物停止移动。';
  else if(positionError>distance+1e-5)reason=Math.abs(root.y-ref.y)>.15?'请调整货叉到目标货位高度。':'请把货物对准指定框线。';
  else if(yawError>angle+1e-5)reason='托盘朝向还没有对准。';
  else if(Math.abs(root.x-ref.x)>=bounds||Math.abs(root.z-ref.z)>=bounds)reason='托盘超出目标容差。';
  return {ok:reason==='位置与朝向正确',reason,positionError,headingError:yawError};
}
export function pickupCheck(vehicle,fork,cargo){
  const horizontal=Math.hypot(fork.x-cargo.position.x,fork.z-cargo.position.z),heightError=fork.y-(cargo.position.y+.055);
  const yaw=angleError(vehicle.heading,cargo.heading,cargo.square?[0,Math.PI/2,Math.PI,Math.PI*1.5]:[0,Math.PI]);
  let reason='可以取货';
  if(Math.abs(vehicle.speed)>.55)reason='先减速停车，再举升取货。';
  else if(horizontal>.30)reason='继续缓慢插入，让货叉对准托盘中心。';
  else if(yaw>.30)reason='先把车身方向对准托盘。';
  else if(heightError<-.10||heightError>.17)reason='降低货叉，对准托盘底部插口。';
  return {ok:reason==='可以取货',reason,distance:horizontal,heightError,headingError:yaw};
}
export function releaseCheck(cargo,supportY,speed){
  let reason='可以放货';
  if(Math.abs(speed)>.5)reason='先刹车停稳，再放货。';
  else if(supportY==null||!Number.isFinite(supportY))reason='下方没有承托面，请调整落点。';
  else if(cargo.position.y-supportY>.16)reason='继续降低货叉，让托盘接近承托面。';
  else if(cargo.position.y-supportY<-.08)reason='货物与承托面相交，请稍微抬高。';
  return {ok:reason==='可以放货',reason};
}
export function createRun(level,vehicleId){return {schemaVersion:SAVE_SCHEMA,levelId:level.id,vehicleId,status:'active',elapsed:0,collisions:0,lastCollisionAt:-10,delivered:[],settleTime:0,completedAt:null,recoveries:0};}
export function truckResults(level,cargoStates){
  return (level.truckObjectives??[]).map(objective=>{
    const truck=level.trucks?.find(t=>t.id===objective.truckId),bounds=truck?.trigger?.bounds;
    if(!bounds)return {...objective,ok:false,count:0,reason:'挂车触发范围缺失'};
    const inside=cargoStates.filter(c=>{const cs=Math.abs(Math.cos(c.heading)),sn=Math.abs(Math.sin(c.heading)),hx=(cs*c.width+sn*c.length)/2,hz=(sn*c.width+cs*c.length)/2,p=c.position;return p.x+hx>bounds.min.x&&p.x-hx<bounds.max.x&&p.z+hz>bounds.min.z&&p.z-hz<bounds.max.z&&p.y+c.height>bounds.min.y&&p.y<bounds.max.y;});
    const count=objective.mode==='unload'?inside.length:inside.filter(c=>goalCheck(c,level.targets.find(t=>t.id===c.targetId)).ok).length;
    return {...objective,count,ok:count===objective.requiredPlacedCount};
  });
}
export function addCollision(run){if(run.status!=='active'||run.elapsed-run.lastCollisionAt<1)return false;run.collisions++;run.lastCollisionAt=run.elapsed;return true;}
export function tickMission(run,level,cargoStates,dt){
  if(run.status!=='active')return run;
  if(!Number.isFinite(dt)||dt<0||dt>10)throw Error('计时时间无效。');
  run.elapsed+=dt;
  const matched=cargoStates.filter(c=>goalCheck(c,level.targets.find(t=>t.id===c.targetId)).ok).map(c=>c.id);
  run.delivered=matched;
  if(level.cargo.length&&matched.length===level.cargo.length&&truckResults(level,cargoStates).every(t=>t.ok))run.settleTime+=dt;else run.settleTime=0;
  if(run.settleTime>=2){run.status='complete';run.completedAt=run.elapsed;}
  return run;
}
export function resultFor(run,level){
  const done=run.status==='complete',timeBonus=Math.floor(run.elapsed/60)<=Math.floor((level.timeLimitSeconds??300)/60),collisionBonus=run.collisions<=(level.maxCollisions??8);
  return {complete:done,coins:done?(level.rewards.main+(timeBonus?level.rewards.time:0)+(collisionBonus?level.rewards.collision:0)):0,stars:done?1+Number(timeBonus)+Number(collisionBonus):0,timeBonus:done&&timeBonus,collisionBonus:done&&collisionBonus,elapsed:run.completedAt??run.elapsed,collisions:run.collisions,placed:run.delivered.length,total:level.cargo.length};
}
const finiteVec=p=>p&&['x','y','z'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k])&&Math.abs(p[k])<10000);
export function validateSave(save,levels){
  if(save?.schemaVersion!==SAVE_SCHEMA)throw Error('存档版本无效。');
  const level=levels.find(l=>l.id===save.run?.levelId);if(!level)throw Error('存档关卡不存在。');
  const run=save.run,v=save.vehicle;
  if(!['active','paused','complete'].includes(run.status)||!Number.isFinite(run.elapsed)||run.elapsed<0||!Number.isSafeInteger(run.collisions)||run.collisions<0||![0,1,2,3].includes(run.vehicleId))throw Error('存档进度无效。');
  if(!Array.isArray(run.delivered)||new Set(run.delivered).size!==run.delivered.length||run.delivered.some(id=>!level.cargo.some(c=>c.id===id))||!Number.isFinite(run.settleTime)||run.settleTime<0||!Number.isFinite(run.lastCollisionAt)||!Number.isSafeInteger(run.recoveries)||run.recoveries<0||(run.completedAt!==null&&(!Number.isFinite(run.completedAt)||run.completedAt<0)))throw Error('存档完成记录无效。');
  if(!finiteVec(v?.position)||!['heading','lift','tilt','side'].every(k=>Number.isFinite(v[k]))||v.lift<0||v.lift>1||v.tilt< -5||v.tilt>10||Math.abs(v.side)>1)throw Error('存档车辆位置或关节无效。');
  if(!Array.isArray(save.cargo)||save.cargo.length!==level.cargo.length)throw Error('存档货物缺失。');
  const ids=new Set();for(const c of save.cargo){if(!level.cargo.some(b=>b.id===c.id)||ids.has(c.id)||!finiteVec(c.position)||!Number.isFinite(c.heading))throw Error('存档货物位置或箱号无效。');if(c.quaternion!=null){const q=c.quaternion;if(typeof q!=='object'||!['x','y','z','w'].every(k=>Number.isFinite(q[k]))||Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)>.01)throw Error('存档货物旋转无效。');}ids.add(c.id);}
  if(save.held!=null&&!ids.has(save.held))throw Error('存档载货关联无效。');return save;
}
export function makeTutorial(){
  const cargo=[{id:'training-a',palletId:0,position:{x:0,y:0,z:-2},heading:0,width:.8044,length:1.2018,height:.8574,square:false,targetId:'training-zone-a',appearance:{modelKey:'Pallet_4'}}];
  return {id:'training',number:0,title:'先学会一托货',sourceType:'new-tutorial',scene:'training',timeLimitSeconds:300,maxCollisions:8,rewards:{main:100,time:25,collision:25},spawn:{x:0,y:0,z:-6,heading:0},cargo,targets:cargo.map((c,i)=>({id:c.targetId,position:{x:i*3,y:0,z:4},heading:0,width:c.width,length:c.length,height:c.height,square:false,distanceTolerance:.2,angleTolerance:.349066,boundsTolerance:.5,acceptedYawOffsets:[0,Math.PI]}))};
}

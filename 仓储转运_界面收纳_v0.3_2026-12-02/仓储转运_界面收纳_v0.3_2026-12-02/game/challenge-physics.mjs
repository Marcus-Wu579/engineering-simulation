import RAPIER from './vendor/rapier-0.21.0/rapier.mjs';
import * as THREE from './vendor/three-187/three.module.js';
import {clamp,headingOf,pickupCheck,releaseCheck,rotateXZ} from './challenge-core.mjs';
let initialized;export function initPhysics(){return initialized??=RAPIER.init();}
const yawQ=a=>({x:0,y:Math.sin(a/2),z:0,w:Math.cos(a/2)});
const groups=(member,filter)=>(member<<16)|filter;
export class ChallengePhysics{
  constructor({level,vehicleSpec}){
    this.level=level;this.spec=vehicleSpec;this.world=new RAPIER.World({x:0,y:-9.81,z:0});this.world.timestep=1/60;
    this.events=new RAPIER.EventQueue(true);this.cargo=new Map();this.held=null;this.attachment=null;this.motion={lift:0,tilt:0,side:0,steering:0,travelled:0};this.lastInteraction='';this.pending=[];
    const p=level.spawn.position??level.spawn,b=vehicleSpec.bodyBounds,center={x:(b.min.x+b.max.x)/2,y:(b.min.y+b.max.y)/2,z:(b.min.z+b.max.z)/2};
    this.chassis=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x,p.y+.03,p.z).setRotation(yawQ(level.spawn.heading)).enabledRotations(false,true,false).setLinearDamping(.35).setAngularDamping(2).setCcdEnabled(true));
    this.bodyCollider=this.world.createCollider(RAPIER.ColliderDesc.cuboid((b.max.x-b.min.x)/2,(b.max.y-b.min.y)/2,(b.max.z-b.min.z)/2).setTranslation(center.x,center.y,center.z).setMass(1000).setFriction(.6).setCollisionGroups(groups(2,5)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(1000),this.chassis);
    this.vehicle=this.world.createVehicleController(this.chassis);this.vehicle.indexUpAxis=1;this.vehicle.setIndexForwardAxis=2;
    this.wheels=vehicleSpec.wheelColliders;
    for(const [i,w]of this.wheels.entries()){
      const pos=w.pose.position,raw=w.sourceRaw;
      this.vehicle.addWheel({x:pos.x,y:pos.y+(raw.m_Center?.y??.18),z:pos.z},{x:0,y:-1,z:0},{x:-1,y:0,z:0},raw.m_SuspensionDistance??.2,raw.m_Radius??.22);
      this.vehicle.setWheelSuspensionStiffness(i,150);this.vehicle.setWheelSuspensionCompression(i,8);this.vehicle.setWheelSuspensionRelaxation(i,10);this.vehicle.setWheelMaxSuspensionForce(i,50000);this.vehicle.setWheelMaxSuspensionTravel(i,.2);this.vehicle.setWheelFrictionSlip(i,5);this.vehicle.setWheelSideFrictionStiffness(i,1);
    }
    for(const c of level.cargo){const body=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(c.position.x,c.position.y+c.height/2+.015,c.position.z).setRotation(yawQ(c.heading)).setLinearDamping(1.8).setAngularDamping(2).setCcdEnabled(true));const collider=this.world.createCollider(RAPIER.ColliderDesc.cuboid(c.width/2,c.height/2,c.length/2).setMass(100).setFriction(.9).setRestitution(0).setCollisionGroups(groups(4,7)),body);this.cargo.set(c.id,{definition:c,body,collider});}
  }
  async addScene(scene,onProgress){
    scene.updateMatrixWorld(true);const meshes=[];scene.traverse(o=>{if(o.isMesh&&o.geometry?.attributes.position){let parent=o,skip=false;while(parent){if(/water|sky|decal|glass/i.test(parent.name)){skip=true;break;}parent=parent.parent;}if(!skip)meshes.push(o);}});
    const v=new THREE.Vector3();
    for(const [i,o]of meshes.entries()){
      const a=o.geometry.attributes.position,vertices=new Float32Array(a.count*3);for(let j=0;j<a.count;j++){v.fromBufferAttribute(a,j).applyMatrix4(o.matrixWorld);vertices[j*3]=v.x;vertices[j*3+1]=v.y;vertices[j*3+2]=v.z;}
      const ix=o.geometry.index,indices=ix?Uint32Array.from(ix.array):Uint32Array.from({length:a.count},(_,i)=>i);
      if(o.matrixWorld.determinant()<0)for(let j=0;j<indices.length;j+=3){const t=indices[j+1];indices[j+1]=indices[j+2];indices[j+2]=t;}
      this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setFriction(.9).setCollisionGroups(groups(1,7)));
      onProgress?.(i+1,meshes.length);if(i%5===0&&typeof window!=='undefined')await new Promise(r=>setTimeout(r,0));
    }
  }
  pose(){const p=this.chassis.translation(),q=this.chassis.rotation(),v=this.chassis.linvel(),heading=headingOf(q);return {position:{x:p.x,y:p.y,z:p.z},quaternion:{x:q.x,y:q.y,z:q.z,w:q.w},heading,speed:v.x*Math.sin(heading)+v.z*Math.cos(heading),...this.motion};}
  supportAt(position,excludeBody,maxDistance=6){
    const start={x:position.x,y:position.y+.04,z:position.z};
    const hit=this.world.castRay(new RAPIER.Ray(start,{x:0,y:-1,z:0}),maxDistance,true,undefined,undefined,undefined,excludeBody,c=>c.parent()?.handle!==this.chassis.handle);
    return hit?start.y-hit.timeOfImpact:null;
  }
  cargoStates(){return [...this.cargo].map(([id,c])=>{const p=c.body.translation(),q=c.body.rotation(),v=c.body.linvel(),a=c.body.angvel(),position={x:p.x,y:p.y-c.definition.height/2,z:p.z},support=this.supportAt(position,c.body,.15);return {...c.definition,position,heading:headingOf(q),quaternion:{x:q.x,y:q.y,z:q.z,w:q.w},held:id===this.held,grounded:id!==this.held&&support!==null&&Math.abs(position.y-support)<.10,speed:Math.hypot(v.x,v.y,v.z),angularSpeed:Math.hypot(a.x,a.y,a.z),upDot:1-2*(q.x*q.x+q.z*q.z)};});}
  tryInteract(rig){
    rig.setState(this.pose());const f=rig.getForkPose(),pose=this.pose();
    if(this.held){const c=this.cargoStates().find(c=>c.id===this.held),support=this.supportAt(c.position,this.cargo.get(c.id).body,8),check=releaseCheck(c,support,pose.speed);if(!check.ok)return check;
      const entry=this.cargo.get(this.held);entry.body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);entry.collider.setCollisionGroups(groups(4,7));entry.body.setLinvel({x:0,y:0,z:0},true);entry.body.setAngvel({x:0,y:0,z:0},true);this.pending.push({type:'release',id:this.held});this.held=null;this.attachment=null;return {ok:true,reason:'货物已释放，请等待落位确认。'};
    }
    const states=this.cargoStates().sort((a,b)=>Math.hypot(a.position.x-f.x,a.position.z-f.z)-Math.hypot(b.position.x-f.x,b.position.z-f.z));
    if(!states.length)return {ok:false,reason:'当前没有待搬运托盘。'};
    const c=states[0],check=pickupCheck(pose,f,c);if(!check.ok)return check;
    this.held=c.id;const e=this.cargo.get(c.id);e.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);e.collider.setCollisionGroups(groups(4,5));
    const inverse=new THREE.Quaternion(f.quaternion.x,f.quaternion.y,f.quaternion.z,f.quaternion.w).invert();const offset=new THREE.Vector3(c.position.x-f.x,c.position.y-f.y,c.position.z-f.z).applyQuaternion(inverse);
    this.attachment={offset,headingOffset:c.heading-pose.heading};this.safeHeldPose=this.pose();this.pending.push({type:'pickup',id:c.id});return {ok:true,reason:'已取起托盘，适当抬高后运往目标。'};
  }
  step(dt,input={},rig){
    dt=Math.min(dt,1/30);const before=this.pose();this.world.timestep=dt;const controls=this.spec.control;
    this.motion.lift=clamp(this.motion.lift+(input.lift??0)*(controls.forkVerticalNormalizedSpeed??.3)*dt,0,1);
    this.motion.tilt=clamp(this.motion.tilt+(input.tilt??0)*4.5*dt,-5,10);this.motion.side=clamp(this.motion.side+(input.side??0)*dt,-1,1);
    this.motion.steering+=(clamp(input.steer??0,-1,1)-this.motion.steering)*Math.min(1,dt*7);
    const throttle=clamp(input.throttle??0,-1,1),maxSpeed=(controls.maxSpeed??20)/3.6;
    for(const [i,w]of this.wheels.entries()){
      const steerWheel=controls.steeringMode===1?w.axle.startsWith('rear'):w.axle.startsWith('front');this.vehicle.setWheelSteering(i,steerWheel?this.motion.steering*.55:0);
      this.vehicle.setWheelEngineForce(i,Math.abs(before.speed)<maxSpeed?throttle*900:0);this.vehicle.setWheelBrake(i,input.brake?220:throttle===0?8:0);
    }
    const heldHandle=this.cargo.get(this.held)?.body.handle;
    this.vehicle.updateVehicle(dt,undefined,undefined,c=>c.parent()?.handle!==this.chassis.handle&&(heldHandle==null||c.parent()?.handle!==heldHandle));
    rig.setState(this.pose());
    if(input.interact){const r=this.tryInteract(rig);this.lastInteraction=r.reason;}
    else if((input.lift??0)>0&&!this.held){const f=rig.getForkPose();if(this.cargoStates().some(c=>pickupCheck(this.pose(),f,c).ok)){const r=this.tryInteract(rig);this.lastInteraction=r.reason;}}
    if(this.held){
      const e=this.cargo.get(this.held),f=rig.getForkPose();if(!this.attachment){const p=e.body.translation(),inv=new THREE.Quaternion(f.quaternion.x,f.quaternion.y,f.quaternion.z,f.quaternion.w).invert();this.attachment={offset:new THREE.Vector3(p.x-f.x,p.y-e.definition.height/2-f.y,p.z-f.z).applyQuaternion(inv),headingOffset:headingOf(e.body.rotation())-before.heading};this.safeHeldPose=before;}
      const q=new THREE.Quaternion(f.quaternion.x,f.quaternion.y,f.quaternion.z,f.quaternion.w),offset=this.attachment.offset.clone().applyQuaternion(q),next={x:f.x+offset.x,y:f.y+offset.y+e.definition.height/2,z:f.z+offset.z},cur=e.body.translation();
      const velocity={x:next.x-cur.x,y:next.y-cur.y,z:next.z-cur.z};
      const rot=q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),this.attachment.headingOffset)),oldQ=e.body.rotation(),from=new THREE.Quaternion(oldQ.x,oldQ.y,oldQ.z,oldQ.w);
      // A small contact margin permits resting on the floor; rotation samples prevent corner clipping.
      const shape=new RAPIER.Cuboid(e.definition.width/2-.004,e.definition.height/2-.004,e.definition.length/2-.004);
      const hit=Math.hypot(velocity.x,velocity.y,velocity.z)>.002?this.world.castShape(cur,oldQ,velocity,shape,.001,1,false,undefined,undefined,e.collider,this.chassis):null;
      let blocked=Boolean(hit&&hit.time_of_impact<.98);const samples=Math.max(1,Math.ceil(from.angleTo(rot)/.04));
      for(let i=1;!blocked&&i<=samples;i++){const t=i/samples,at={x:cur.x+velocity.x*t,y:cur.y+velocity.y*t,z:cur.z+velocity.z*t},r=from.clone().slerp(rot,t);this.world.intersectionsWithShape(at,r,shape,()=>{blocked=true;return false;},undefined,undefined,e.collider,this.chassis);}
      if(blocked){const safe=this.safeHeldPose??before;this.chassis.setTranslation(safe.position,true);this.chassis.setRotation(safe.quaternion,true);this.chassis.setLinvel({x:0,y:0,z:0},true);this.chassis.setAngvel({x:0,y:0,z:0},true);for(const k of ['lift','tilt','side'])this.motion[k]=safe[k];rig.setState(this.pose());this.lastInteraction='载货前方有障碍，请降低速度并调整路线。';}
      else{e.body.setNextKinematicTranslation(next);e.body.setNextKinematicRotation(rot);this.safeHeldPose=this.pose();}
    }
    this.world.step(this.events);
    this.events.drainContactForceEvents(e=>{if(e.collider1()!==this.bodyCollider.handle&&e.collider2()!==this.bodyCollider.handle)return;const force=e.totalForce();if(Math.hypot(force.x,force.z)>1800&&Math.abs(before.speed)>.65)this.pending.push({type:'collision'});});
    this.motion.travelled+=this.pose().speed*dt;
    rig.setState(this.pose());
    if(this.held&&(input.lift??0)<0){const c=this.cargoStates().find(c=>c.id===this.held);if(releaseCheck(c,this.supportAt(c.position,this.cargo.get(c.id).body),this.pose().speed).ok)this.tryInteract(rig);}
    if(this.pose().position.y< -8||!Number.isFinite(this.pose().position.x)){this.recover();this.lastInteraction='车辆已返回出生点，计入一次复位。';}
    return {events:this.pending.splice(0),message:this.lastInteraction};
  }
  recover(){if(this.held){const e=this.cargo.get(this.held),c=e.definition;e.body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);e.collider.setCollisionGroups(groups(4,7));e.body.setTranslation({x:c.position.x,y:c.position.y+c.height/2+.01,z:c.position.z},true);e.body.setRotation(yawQ(c.heading),true);e.body.setLinvel({x:0,y:0,z:0},true);e.body.setAngvel({x:0,y:0,z:0},true);}this.held=null;this.attachment=null;const p=this.level.spawn.position??this.level.spawn;this.chassis.setTranslation({x:p.x,y:p.y+.04,z:p.z},true);this.chassis.setRotation(yawQ(this.level.spawn.heading),true);this.chassis.setLinvel({x:0,y:0,z:0},true);this.chassis.setAngvel({x:0,y:0,z:0},true);Object.assign(this.motion,{lift:0,tilt:0,side:0,steering:0});this.pending.push({type:'recover'});}
  serialize(){return {vehicle:this.pose(),cargo:this.cargoStates(),held:this.held};}
  restore(s){this.chassis.setTranslation(s.vehicle.position,true);this.chassis.setRotation(yawQ(s.vehicle.heading),true);this.chassis.setLinvel({x:0,y:0,z:0},true);Object.assign(this.motion,{lift:s.vehicle.lift,tilt:s.vehicle.tilt,side:s.vehicle.side});for(const c of s.cargo){const e=this.cargo.get(c.id);e.body.setTranslation({x:c.position.x,y:c.position.y+e.definition.height/2,z:c.position.z},true);e.body.setRotation(c.quaternion??yawQ(c.heading),true);e.body.setLinvel({x:0,y:0,z:0},true);e.body.setAngvel({x:0,y:0,z:0},true);}this.held=s.held??null;if(this.held){this.cargo.get(this.held).body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);this.cargo.get(this.held).collider.setCollisionGroups(groups(4,5));}this.attachment=null;}
  free(){if(this.world){this.world.free();this.events.free();this.world=null;}}
}

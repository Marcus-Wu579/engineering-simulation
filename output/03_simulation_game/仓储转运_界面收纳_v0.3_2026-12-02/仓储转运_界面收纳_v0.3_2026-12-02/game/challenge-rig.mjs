import * as THREE from './vendor/three-187/three.module.js';
export class VehicleRig{
  constructor(template,spec){this.root=new THREE.Group();this.root.add(template.clone(true));this.spec=spec;this.joints=spec.mechanicalParts.map(p=>({source:p,node:this.root.getObjectByName(p.name)})).filter(p=>p.node);this.socket=this.root.getObjectByName('socket_fork_surface');this.wheels=[];this.root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}if(/reifen/.test(o.name)){this.wheels.push({node:o,base:o.quaternion.clone(),front:/vorne/.test(o.name)});}});this.lastState=null;}
  setState(s){this.lastState=s;this.root.position.copy(s.position);this.root.quaternion.copy(s.quaternion??new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.heading));
    for(const {source:p,node}of this.joints){
      if(p.class==='RotatingMechanicalPart'){node.rotation.x=s.tilt*Math.PI/180;continue;}
      const vertical=Math.abs(p.maxLocal.y-p.minLocal.y)>.001,t=vertical?s.lift:(1-s.side)/2;
      node.position.set(p.minLocal.x+(p.maxLocal.x-p.minLocal.x)*t,p.minLocal.y+(p.maxLocal.y-p.minLocal.y)*t,p.minLocal.z+(p.maxLocal.z-p.minLocal.z)*t);
    }
    for(const w of this.wheels){const spin=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),(s.travelled??0)/.23);w.node.quaternion.copy(w.base).multiply(spin);if(w.front)w.node.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),(s.steering??0)*.55));}
    this.root.updateMatrixWorld(true);
  }
  getForkPose(){const p=new THREE.Vector3(),q=new THREE.Quaternion();this.socket.getWorldPosition(p);this.socket.getWorldQuaternion(q);return {x:p.x,y:p.y,z:p.z,heading:this.lastState.heading,quaternion:{x:q.x,y:q.y,z:q.z,w:q.w}};}
  cockpit(enabled){this.root.traverse(o=>{if(o.isMesh&&/fenster|glass|window/i.test(o.name))o.visible=!enabled;});}
}

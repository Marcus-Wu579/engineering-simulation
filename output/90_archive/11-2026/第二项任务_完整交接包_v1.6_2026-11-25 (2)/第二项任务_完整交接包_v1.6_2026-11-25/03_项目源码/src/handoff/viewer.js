import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

export function createViewer(container){
 const scene=new THREE.Scene();scene.background=new THREE.Color('#e9eee5');
 const camera=new THREE.PerspectiveCamera(36,1,.001,100);
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
 const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.enablePan=false;
 scene.add(new THREE.HemisphereLight(0xffffff,0x6c7f64,3));const light=new THREE.DirectionalLight(0xfff5e3,3);light.position.set(3,5,4);scene.add(light);
 let object=null;const draw=()=>renderer.render(scene,camera);
 function resize(){const {width,height}=container.getBoundingClientRect();if(width<=0||height<=0)return;camera.aspect=width/height;camera.updateProjectionMatrix();renderer.setSize(width,height);draw();}
 function clear(){if(object){scene.remove(object);object.traverse(x=>{x.geometry?.dispose();x.material?.dispose();});object=null;}draw();}
 function show({length,width,height}){
  clear();container.replaceChildren(renderer.domElement);object=new THREE.Group();
  const box=new THREE.Mesh(new THREE.BoxGeometry(length,height,width),new THREE.MeshStandardMaterial({color:0xc4a67a,roughness:.75,metalness:0}));box.position.y=height/2;object.add(box);
  const edge=new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),new THREE.LineBasicMaterial({color:0x6f765c}));edge.position.copy(box.position);object.add(edge);
  const max=Math.max(length,width,height);controls.target.set(0,height/2,0);camera.position.set(max*2,height/2+max*1.35,max*2.25);camera.near=max/1000;camera.far=max*40;camera.updateProjectionMatrix();scene.add(object);controls.update();resize();
 }
 new ResizeObserver(resize).observe(container);
 controls.addEventListener('change',draw);
 return {show,clear,resize};
}

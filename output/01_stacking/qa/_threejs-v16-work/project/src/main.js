import './style.css';
import { initScene } from './scene.js';
import { makeCase } from './cargo.js';
import { SCENE } from './config.js';

const $=(id)=>document.getElementById(id);
$('warehouse-size').textContent=`仓库 ${SCENE.warehouse.length} × ${SCENE.warehouse.width} × ${SCENE.warehouse.height} m`;
$('stack-size').textContent=`堆垛区域 ${SCENE.stackArea.length} × ${SCENE.stackArea.width} m`;
let current=null;let app=null;let showDimensions=false;
function selectCargo(item){
  $('selection-empty').hidden=!!item;$('selection-details').hidden=!item;
  if(!item)return;
  const b=item.box;$('box-id').textContent=b.id;$('box-kind').textContent=item.kind==='existing'?'已有存量货':'新增来料 · 待放置';
  $('box-size').textContent=[b.length,b.width,b.height].map(v=>Math.round(v*1000)).join(' × ')+' mm';
  $('box-weight').textContent=b.weight.toFixed(3)+' kg（设定值）';
}
function generate(){
  if(!$('cargo-form').reportValidity())return false;
  try{
    const data=makeCase({count:Number($('count').value),seed:Number($('seed').value),profile:$('profile').value,existing:$('preset').value==='stocked'});
    app.update(data);current=data;selectCargo(null);$('form-error').hidden=true;
    $('incoming-count').textContent=data.incomingBoxes.length+' 件';$('existing-count').textContent=data.existingBoxes.length+' 件';
    $('cargo-volume').textContent=data.incomingBoxes.reduce((v,b)=>v+b.length*b.width*b.height,0).toFixed(3)+' m³';
    $('batch-status').textContent=`批次 ${data.generation.seed} · ${data.incomingBoxes.length} 件来料已生成`;
    return true;
  }catch(error){$('form-error').textContent=error.message;$('form-error').hidden=false;return false;}
}
function changeView(name){app?.view(name);document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===name)));$('scene-caption').textContent={overall:'仓库全景',cell:'机械臂与开放堆垛工位',top:'场地俯视布局'}[name];}
try{
  app=initScene($('viewport'),selectCargo);$('load-status').remove();generate();
  // Local test/export hooks for reproducing the scene draft, not an algorithm API.
  window.sceneDraft={...app,getCase:()=>structuredClone(current)};
}catch(error){
  $('load-status').className='webgl-error';$('load-status').textContent='三维画面未能启动。请在 Chrome 或 Edge 中打开，并确认浏览器已开启硬件加速。错误：'+error.message;
  $('cargo-form').querySelectorAll('button').forEach(b=>b.disabled=true);$('export-case').disabled=true;
}
$('cargo-form').addEventListener('submit',e=>{e.preventDefault();generate();});
$('preset').addEventListener('change',()=>{if(app)generate();});
$('new-batch').addEventListener('click',()=>{$('seed').value=String(crypto.getRandomValues(new Uint32Array(1))[0]%2147483648);generate();});
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>changeView(b.dataset.view)));
$('reset-view').addEventListener('click',()=>changeView('overall'));
$('show-bounds').addEventListener('click',()=>{showDimensions=!showDimensions;app?.dimensions(showDimensions);$('show-bounds').textContent=showDimensions?'隐藏区域尺寸':'显示区域尺寸';});
$('export-case').addEventListener('click',()=>{if(!current)return;const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`scene-seed-${current.generation.seed}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});

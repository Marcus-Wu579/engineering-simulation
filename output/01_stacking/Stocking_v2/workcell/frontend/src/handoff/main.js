import './style.css';
import {catalog,research,STEPS,SCENARIOS,geometryDimensions,createResearchHandoff} from './data.js';

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shapes=[
 '<path d="M8 6H5v22h22V6h-3M11 3h10v6H11zM10 17l4 4 8-9"/>',
 '<path d="M4 11V4h7m10 0h7v7m0 10v7h-7M11 28H4v-7m12-12 7 4v8l-7 4-7-4v-8z"/>',
 '<circle cx="16" cy="5" r="3"/><circle cx="5" cy="25" r="3"/><circle cx="27" cy="25" r="3"/><path d="m14 8-7 14m11-14 7 14M16 9v10M9 25h14"/>',
 '<path d="M4 5h24v18H4zM16 23v6m-7 0h14m-10-17 8 4-8 4z"/>',
 '<path d="M4 28h24M9 25v-6l8-8m3-5 7 3-3 7-7-5m-8 8 6 3M7 25h9"/><circle cx="9" cy="17" r="3"/><circle cx="19" cy="8" r="3"/>',
 '<path d="M27 12a12 12 0 0 0-22-3M5 20a12 12 0 0 0 22 3M4 3v7h7m17 19v-7h-7"/>',
];
const icon=i=>`<svg viewBox="0 0 32 32" aria-hidden="true">${shapes[i]}</svg>`;
let stepIndex=0,category='cartons',selected=null,viewer=null,viewerPromise=null,geometryRequest=0,toastTimer;
const candidateIds=new Set();

function selectStep(index){
 stepIndex=index;const s=STEPS[index];
 document.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.step)===index)));
 for(const [id,key] of [['step-label','title'],['step-description','subtitle'],['step-start','start'],['step-complete','complete'],['step-owner','owner'],['step-recipient','recipient'],['step-equipment','equipment'],['step-recovery','recovery']])$(id).textContent=s[key];
 $('step-input').innerHTML=s.input.map(x=>`<li>${esc(x)}</li>`).join('');
 $('step-output').innerHTML=s.output.map(x=>`<li>${esc(x)}</li>`).join('');
 $('previous').disabled=index===0;$('next').disabled=index===STEPS.length-1;
}
function setTab(name){
 for(const tab of ['engineering','workflow','catalog','handoff'])$(tab).hidden=tab!==name;
 document.querySelectorAll('[data-tab]').forEach(b=>{if(b.dataset.tab===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 if(name==='catalog')viewer?.resize();
}
function renderScenario(key){
 const s=SCENARIOS[key];
 $('state-title').textContent=s.title;$('state-message').textContent=s.message;$('state-recovery').textContent=s.recovery;
 selectStep(STEPS.findIndex(x=>x.id===s.step));
}
function records(){
 if(category==='equipment')return [...catalog.equipment,...catalog.equipmentSupplement];
 return category==='assets'?catalog.assetReview:catalog[category];
}
const keyOf=row=>row.id||row.file;
const nameOf=row=>row.model||row.file;
function recordDetail(row){
 if(category==='cartons')return {first:`${row.length_mm} × ${row.width_mm} × ${row.height_mm} mm`,second:row.dimension_basis};
 if(category==='pallets')return {first:`${row.long_side_mm} × ${row.short_side_mm} × ${row.height_mm} mm`,second:'官网规格；项目工位未选定'};
 if(category==='equipment')return {first:row.type,second:row.application||'设备候选；适配待核'};
 return {first:row.status,second:row.limit};
}
function renderRecords(){
 const q=$('search').value.trim().toLocaleLowerCase();
 const rows=records().filter(r=>(!q||JSON.stringify([nameOf(r),r.maker,r.supplier,r.type,r.use]).toLocaleLowerCase().includes(q))&&(category!=='cartons'||!$('external-only').checked||geometryDimensions(r)));
 if(selected&&!rows.some(row=>keyOf(row)===selected)){selected=null;geometryRequest++;viewer?.clear();$('spec-empty').hidden=false;$('spec-content').hidden=true;}
 $('external-only').disabled=category!=='cartons';
 $('result-count').textContent=`显示 ${rows.length} 条 · 每条记录代表规格或模型，不代表一件到货`;
 $('record-list').innerHTML=rows.length?rows.map(r=>{const d=recordDetail(r);return `<button class="record-row" data-record="${esc(keyOf(r))}" aria-pressed="${selected===keyOf(r)}"><div><strong>${esc(nameOf(r))}</strong><span>${esc(r.supplier||r.maker||r.use||'')}</span></div><div class="row-size">${esc(d.first)}<span>${esc(d.second)}</span></div><i class="row-arrow" aria-hidden="true"></i></button>`;}).join(''):'<p class="muted">未找到匹配记录。可以清除搜索，或关闭外径筛选。</p>';
 $('record-list').querySelectorAll('[data-record]').forEach(b=>b.addEventListener('click',()=>selectRecord(b.dataset.record)));
}
function pair(label,value){return `<div><dt>${esc(label)}</dt><dd>${esc(value??'未知')}</dd></div>`;}
async function showGeometry(dims,note){
 const request=++geometryRequest;
 $('view-note').textContent=note;
 if(!dims){viewer?.clear();$('dimension-view').innerHTML='<p>缺少可用的完整外尺寸<br>本条仅查看资料，不生成外廓。</p>';return;}
 if(!viewer){
  try{viewerPromise??=import('./viewer.js').then(({createViewer})=>createViewer($('dimension-view')));viewer=await viewerPromise;}
  catch(error){$('dimension-view').innerHTML='<p>三维预览暂不可用。尺寸和来源仍可在下方查阅。</p>';return;}
 }
 if(request!==geometryRequest)return;
 viewer.show(dims);
}
async function selectRecord(id){
 selected=id;const r=records().find(row=>keyOf(row)===id);if(!r)return;
 $('spec-empty').hidden=true;$('spec-content').hidden=false;$('spec-name').textContent=nameOf(r);
 let dims=null,values='',note='',limit='',status='公开规格候选，未完成选型';
 if(category==='cartons'){
  dims=geometryDimensions(r);status=r.dimension_basis;values=pair('列示尺寸',`${r.length_mm} × ${r.width_mm} × ${r.height_mm} mm`)+pair('实际装货质量',r.actual_loaded_mass_kg===null?'未知':r.actual_loaded_mass_kg+' kg')+pair('目录包装限重',r.package_max_content_mass_kg===null?'未公布':r.package_max_content_mass_kg+' kg')+pair('箱顶允许载荷','未知');
  note=dims?'官方标称外径，按米制显示包围盒；不是已创建的货物。':'内外径不明，不能据此生成有效堆垛几何。';limit=r.note;
 }else if(category==='pallets'){
  dims={length:r.long_side_mm/1000,width:r.short_side_mm/1000,height:r.height_mm/1000};values=pair('归一长边 × 短边',`${r.long_side_mm} × ${r.short_side_mm} mm`)+pair('高度',r.height_mm+' mm')+pair('约空重',r.empty_mass_kg_approx+' kg')+pair('安全工作载荷',r.safe_working_load_kg+' kg');note='仅预览托盘外廓，不包含铺板、叉孔和碰撞模型。';limit=r.note;
 }else if(category==='equipment'){
  dims=r.geometry|| (r.outer_long_mm&&r.outer_short_mm&&r.height_mm?{length:r.outer_long_mm/1000,width:r.outer_short_mm/1000,height:r.height_mm/1000}:null);
  values=r.specifications?r.specifications.map(x=>pair(x.label,x.value+'；'+x.condition)).join(''):pair('标称负载',r.rated_payload_kg+' kg')+pair('标称臂展',r.reach_m===null?'不适用':r.reach_m+' m')+pair('整机外廓',dims?`${r.outer_long_mm} × ${r.outer_short_mm} × ${r.height_mm} mm`:'未知；底座不代替外廓');
  note='三维仅显示规格尺寸包围盒，不代表完整设备、抓具附件或可达空间。';limit=r.missing||r.note;
 }else{
  status=r.status;values=pair('用途',r.use)+pair('使用限制',r.limit);note='模型清单用于接手审核，未直接载入历史仓库。';limit=r.limit;
 }
 $('spec-status').textContent=status;$('spec-values').innerHTML=values;$('spec-limit').textContent=limit;
 $('spec-source').innerHTML=r.url?`<a class="source-link" href="${esc(r.url)}" target="_blank" rel="noopener">打开官方来源 ↗</a><p class="muted">${esc(r.source_page||'官方目录，核对日期2026-11-24')}</p>`:r.file!=='warehouse-shell.glb'?`<a class="source-link" href="${r.file==='vgp20-envelope.glb'?'./handoff-assets/':'./assets/models/'}${esc(r.file)}" download>下载模型文件</a>`:'<p class="muted">历史外壳尺寸没有场地依据，待重新确认。</p>';
 $('add-candidate').hidden=category!=='cartons';$('add-candidate').textContent=candidateIds.has(id)?'从候选中移除':'加入候选清单';
 renderRecords();await showGeometry(dims,note);
}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function exportResearch(){
 const payload=createResearchHandoff([...candidateIds]);
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='场景研究交接_v0.2.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('已导出研究资料。仓库、货单与执行状态保持为空。');
}

$('stage-buttons').innerHTML=STEPS.map((s,i)=>`<button class="stage-button" data-step="${i}" aria-pressed="false">${icon(i)}<span>${s.title}</span></button>`).join('');
for(const [id,range] of [['preparation',[0,1,2]],['operation',[3,4,5]]])$(id).innerHTML=range.map(i=>`<button class="flow-node" data-step="${i}" aria-pressed="false">${icon(i)}<span>${STEPS[i].title}</span></button>`).join('');
document.querySelectorAll('[data-step]').forEach(b=>b.addEventListener('click',()=>selectStep(Number(b.dataset.step))));
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));
$('previous').addEventListener('click',()=>selectStep(Math.max(0,stepIndex-1)));$('next').addEventListener('click',()=>selectStep(Math.min(STEPS.length-1,stepIndex+1)));
$('scenario').innerHTML=Object.entries(SCENARIOS).map(([key,s])=>`<option value="${key}">${s.label}</option>`).join('');$('scenario').addEventListener('change',()=>renderScenario($('scenario').value));
document.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>{category=b.dataset.category;selected=null;geometryRequest++;document.querySelectorAll('[data-category]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));$('search').value='';$('spec-empty').hidden=false;$('spec-content').hidden=true;viewer?.clear();renderRecords();}));
$('search').addEventListener('input',renderRecords);$('external-only').addEventListener('change',renderRecords);
$('add-candidate').addEventListener('click',()=>{if(!selected||category!=='cartons')return;if(candidateIds.has(selected))candidateIds.delete(selected);else candidateIds.add(selected);$('candidate-count').textContent=`候选箱型 ${candidateIds.size} 种 · 尚未生成货单`;$('add-candidate').textContent=candidateIds.has(selected)?'从候选中移除':'加入候选清单';});
$('export').addEventListener('click',exportResearch);$('export-second').addEventListener('click',exportResearch);
$('tour').addEventListener('click',()=>$('tour-dialog').showModal());
$('open-decisions').innerHTML=catalog.openDecisions.map(d=>`<div class="decision"><span>待明确</span><div><strong>${esc(d.label)}</strong><p>${esc(d.impact)}<br>${esc(d.owner)}</p></div></div>`).join('');
$('reference-problem').textContent=research.referenceDesign.problem;
$('selection-body').innerHTML=research.referenceDesign.selections.map(s=>`<tr><th>${esc(s.model)}<small>${esc(s.status)}</small></th><td>${esc(s.spec)}</td><td>${esc(s.why)}<details><summary>进入执行前还要核对</summary><p>${esc(s.validationGate)}</p></details></td></tr>`).join('');
$('pain-points').innerHTML=research.painPoints.map(p=>`<article class="pain-point"><div class="pain-title"><span>${esc(p.id)} · ${esc(p.priority)}</span><h3>${esc(p.title)}</h3></div><p>${esc(p.projectResponse)}</p><dl><dt>需要的数据</dt><dd>${esc(p.dataNeeded)}</dd><dt>怎样验证</dt><dd>${esc(p.verification)}</dd><dt>建议接手</dt><dd>${esc(p.owner)}</dd></dl><div class="evidence-links">${p.evidence.map(id=>{const s=research.sources.find(s=>s.id===id);return `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.publisher)}来源 ↗</a>`;}).join('')}</div></article>`).join('');
$('case-sources').innerHTML=research.sources.map(s=>`<div class="source-row"><h3><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)} ↗</a></h3><p>${esc(s.kind)} · ${esc(s.location)}</p><p>${esc(s.fact)}</p><small>${esc(s.limit)}</small></div>`).join('');
renderScenario('normal');renderRecords();setTab('engineering');
window.handoffDraft={getResearch:()=>createResearchHandoff([...candidateIds])};

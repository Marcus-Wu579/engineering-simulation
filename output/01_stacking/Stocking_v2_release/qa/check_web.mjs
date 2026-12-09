import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {readInput, readPlan} from '../workcell/frontend/src/execution.js';
import {createRailIntake, appendRailPacking, sampleRail} from '../workcell/frontend/src/rail-playback.js';

const [workcell, warehouse] = process.argv.slice(2);
for (const origin of [workcell, warehouse]) assert.equal(new URL(origin).hostname, '127.0.0.1');
const evidence = {workcell: [], warehouse: []};
async function post(origin, path, payload) {
  return fetch(new URL(path, origin), {method: 'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify(payload), signal: AbortSignal.timeout(60000)});
}
const page = await fetch(new URL('/execution.html', workcell));
assert.equal(page.status, 200);
const html = await page.text();
assert.ok(html.includes('id="solve"'));
const bundle = html.match(/<script[^>]*src="([^"]+)"/)[1];
const js = await (await fetch(new URL(bundle, workcell))).text();
assert.ok(js.includes('本地优化算法 v2') && js.includes('/api/solve'));
const samples = new URL('../workcell/02_接口与联调样例/', import.meta.url);
for (const name of (await readdir(samples)).sort()) {
  const data = JSON.parse((await readFile(new URL(name+'/case.json', samples),'utf8')).replace(/^\uFEFF/,''));
  const start = performance.now();
  const res = await post(workcell,'/api/solve',data);
  const payload = await res.json();
  const roundTripMs = +(performance.now()-start).toFixed(2);
  if (name.startsWith('03_')) {
    assert.equal(res.status,422);
    assert.match(payload.error,/EX-002/);
    evidence.workcell.push({name,status:422,roundTripMs,error:payload.error});
    continue;
  }
  assert.equal(res.status,200);
  const input = readInput(data);
  const plan = readPlan(payload, input);
  assert.equal(plan.source,'stocking-v2');
  assert.equal(plan.diagnostics.staticVerified,true);
  const timeline = appendRailPacking(createRailIntake(input),input,plan);
  const landed = sampleRail(timeline,timeline.end).frame.landed.length;
  assert.equal(landed,name.startsWith('01_') ? 10 : 6);
  evidence.workcell.push({name,status:200,roundTripMs,solverMs:plan.elapsedMs,landed,
    refused:plan.unplaced.length,diagnostics:plan.diagnostics});
}
assert.equal((await fetch(warehouse)).status,200);
for (const [count, size] of [[1000,[30000,20000,8000]],[2,[1,1,1]]]) {
  const seed = 19;
  const start = performance.now();
  const preview = await (await post(warehouse,'/api/parcels',{count,seed})).json();
  assert.equal(preview.parcels.length,count);
  const submitted = await post(warehouse,'/api/pack',{count,seed,warehouse:size,iterations:count===2?1:6});
  assert.equal(submitted.status,202);
  const {job_id} = await submitted.json();
  let job;
  do {
    assert.ok(performance.now()-start<180000,'Job timeout');
    await new Promise(resolve=>setTimeout(resolve,200));
    job = await (await fetch(new URL('/api/jobs/'+job_id,warehouse))).json();
  } while (['queued','running'].includes(job.status));
  assert.equal(job.status,'succeeded',JSON.stringify(job));
  const result = await (await fetch(new URL('/api/datasets/'+encodeURIComponent(job.dataset),warehouse))).json();
  assert.equal(result.summary.static_equilibrium_verified,true);
  assert.equal(result.summary.parcel_count,count);
  assert.equal(result.placements.length+Object.keys(result.summary.unplaced).length,count);
  if (count === 2) assert.equal(result.placements.length,0);
  evidence.warehouse.push({job_id, dataset:job.dataset,count,seed,placed:result.placements.length,
    status:result.summary.plan_status,roundTripSeconds:(performance.now()-start)/1000,
    envelopeM3:result.summary.occupied_envelope_volume_m3,unplaced:result.summary.unplaced});
}
const output = new URL('http-'+randomUUID()+'.json',import.meta.url);
await writeFile(output,JSON.stringify(evidence,null,2),{flag:'wx'});
console.log(output.href, JSON.stringify(evidence));

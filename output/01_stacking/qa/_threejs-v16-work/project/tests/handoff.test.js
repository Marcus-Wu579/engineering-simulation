import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const file = new URL('../src/handoff/data.js', import.meta.url);
const app = fs.existsSync(file) ? await import(file.href) : {};

test('only published external carton dimensions can become geometry input', () => {
  assert.equal(typeof app.geometryDimensions, 'function', 'handoff geometry eligibility is not implemented');
  assert.equal(app.geometryDimensions({dimension_basis:'官网未注明内径或外径',length_mm:200,width_mm:150,height_mm:100}), null);
  assert.deepEqual(app.geometryDimensions({dimension_basis:'外径，另保留内径',length_mm:337,width_mm:182,height_mm:81}), {length:.337,width:.182,height:.081});
  assert.equal(app.geometryDimensions({dimension_basis:'外径，另保留内径',length_mm:NaN,width_mm:182,height_mm:81}), null);
});

test('research export preserves unknowns and cannot become a shipment or executed state', () => {
  assert.equal(typeof app.createResearchHandoff, 'function', 'research handoff is not implemented');
  const result=app.createResearchHandoff(['DHL-SG-Box-2']);
  assert.equal(result.purpose,'scene-research-handoff');
  assert.equal(result.warehouse,null);
  assert.equal(result.stackArea,null);
  assert.equal(result.shipment,null);
  assert.equal(result.actualState,null);
  assert.equal(result.plan,null);
  assert.equal(result.candidates.cartons.length,1);
  assert.equal(result.candidates.cartons[0].actual_loaded_mass_kg,null);
  assert.equal(result.candidates.cartons[0].package_max_content_mass_kg,1);
  assert.equal(result.candidates.cartons[0].box_top_load_limit_kg,null);
  assert.throws(()=>app.createResearchHandoff(['missing-id']),/未知/);
});

test('every process node has an actionable handoff and completion condition', () => {
  assert.equal(app.STEPS?.length,6,'process handoffs are not implemented');
  for(const step of app.STEPS){
    for(const key of ['id','title','start','complete','input','output','owner','recipient','recovery']) assert.ok(step[key]?.length,`${step.id}: ${key}`);
  }
  const payload=app.createResearchHandoff([]);
  assert.equal(payload.candidates.cartons.length,0,'no default parcel selection');
  assert.equal(payload.capabilities.physics,false);
  assert.equal(payload.capabilities.optimization,false);
});

test('a concrete modeling reference stays separate from a validated site and equipment integration', () => {
  const result=app.createResearchHandoff([]);
  assert.ok(result.referenceDesign,'missing reference proposal');
  assert.equal(result.referenceDesign.integrationValidated,false);
  assert.equal(result.referenceDesign.wholeWarehouseCoverageValidated,false);
  assert.ok(result.referenceDesign.selections.some(s=>s.id==='IRB-460-110-2.4'));
  assert.equal(result.warehouse,null);
  assert.equal(result.shipment,null);
  assert.ok(result.painPoints.every(p=>p.evidence.length&&p.projectResponse&&p.verification));
});

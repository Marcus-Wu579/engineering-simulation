import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

for(const project of process.argv.slice(2)){
  const { demoRailInput }=await import(pathToFileURL(resolve(project,'src/execution.js')).href);
  const { createRailIntake, appendRailPacking, sampleRail }=await import(pathToFileURL(resolve(project,'src/rail-playback.js')).href);
  for(const count of [8,12,16,24,30]){
    const input=demoRailInput('empty',count,42);
    const flow=appendRailPacking(createRailIntake(input),input,{placements:[]});
    const p=flow.sections.map(s=>({s:s.start,...sampleRail(flow,s.start).frame}));
    const full=p.find(v=>v.reviewBench===4 && v.reviewWait);
    const firstFour=p.find(v=>v.reviewBench===4);
    const next=full && flow.rejected.find(v=>v.id===full.reviewWait);
    console.log(JSON.stringify({project,count,peak:Math.max(...p.map(v=>v.reviewBench)),end:flow.end,
      full:full?.s,firstFour:firstFour?.s,blocked:full?.reviewWait,slots:full?.reviewSlots,admitted:next?.time,
      cleared:full && flow.cleared.find(v=>v.time>full.s)?.time,staged:flow.final.staged.length}));
  }
}

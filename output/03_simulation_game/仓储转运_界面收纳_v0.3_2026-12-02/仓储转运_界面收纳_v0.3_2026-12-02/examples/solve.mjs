// Replace baselinePlan with the team's algorithm, preserving the plan schema.
import {readFile,writeFile} from 'node:fs/promises';
import {baselinePlan,validateCase,validatePlan,evaluate} from '../game/stacking-core.mjs';
const [inputFile,outputFile]=process.argv.slice(2);
if(!inputFile||!outputFile){console.error('用法：node examples/solve.mjs 工况.json 方案.json');process.exit(1);}
try{const input=validateCase(JSON.parse(await readFile(inputFile,'utf8')));const plan=validatePlan(input,baselinePlan(input));await writeFile(outputFile,JSON.stringify({...plan,evaluation:evaluate(input,plan)},null,2));console.log(`已放置 ${plan.placements.length}/${input.incomingBoxes.length} 件，输出 ${outputFile}`);}catch(e){console.error(e.message);process.exitCode=1;}

import './style.css';
import './execution.css';
import { initScene } from './scene.js';
import { SCENE } from './config.js';
import { WORKSPACE, READY_TCP, reachableLeg } from './arm-workspace.js';
import { BELT_LENGTH, CELL, SCAN_DISTANCE, STAGES, beltPose, stagingPositions } from './workcell.js';
import { demoInput, planGeometry, readInput, readPlan } from './execution.js';

const el = id => document.getElementById(id);
const byId = box => box.id;
let app;
let initial;
let input;
let plan;
let selected;
let active;
let mode = 'idle';
let priorResult;
let confirmed = new Map();
let prepared = 0;
let busy = false;
let stageIndex = 0;
let phaseNote = '点击工序按钮逐段演示，或直接运行算法。';
const EXECUTING = new Set(['single','auto','stage']);

function report(message = '') {
  el('execution-error').textContent = message;
  el('execution-error').hidden = !message;
}

function snapshot() {
  return {
    ...input,
    actualState: {
      version: input.actualState.version + confirmed.size,
      boxes: [...input.actualState.boxes, ...confirmed.values()],
    },
    incomingBoxes: input.incomingBoxes.filter(box => !confirmed.has(box.id)),
  };
}

function resetScene(atBuffer = false) {
  active = null;
  plan = null;
  el('result-notice').hidden = true;
  selected = null;
  mode = 'idle';
  confirmed = new Map();
  prepared = atBuffer ? 3 : 0;
  stageIndex = atBuffer ? 3 : 0;
  phaseNote = atBuffer ? STAGES[3].detail : '点击工序按钮逐段演示，或直接运行算法。';
  const zone = atBuffer ? CELL.buffer : { ...CELL.unloading, x: -9.7, z: -6.25 };
  const staging = stagingPositions(input.incomingBoxes, zone);
  app.update({ existingBoxes: input.actualState.boxes, incomingBoxes: input.incomingBoxes, staging });
}

function load(raw) {
  input = readInput(raw);
  initial = structuredClone(input);
  priorResult = null;
  resetScene();
  report();
  refresh();
}

function setPlan(candidate) {
  if (active) throw new Error('请先完成当前箱子的移动，或重置后再导入。');
  const current = snapshot();
  const accepted = readPlan(candidate, current);
  if (confirmed.size) {
    input = current;
    resetScene(true);
  }
  plan = accepted;
  const boxes = new Map(input.incomingBoxes.map(box => [byId(box), box]));
  app.preview(plan.placements.map(row => ({ ...row, box: boxes.get(row.boxId) })));
  mode = 'idle';
  report();
  refresh();
}

function rowStatus(id) {
  if (confirmed.has(id)) return '已落位';
  if (active?.row.boxId === id) return '搬运中';
  if (plan?.unplaced.some(row => row.boxId === id)) return '未放置';
  if (plan?.placements.some(row => row.boxId === id)) return '待执行';
  return '待规划';
}

function refreshDetails() {
  const old = input.actualState.boxes.find(box => box.id === selected);
  const box = old ?? input.incomingBoxes.find(item => item.id === selected);
  const panel = el('details');
  panel.hidden = !box;
  el('details-empty').hidden = !!box;
  if (!box) return;
  const row = plan?.placements.find(item => item.boxId === selected);
  const failure = plan?.unplaced.find(item => item.boxId === selected);
  const fields = [
    ['箱号', box.id], ['状态', old ? '已有货物 · 固定' : rowStatus(box.id)],
    ['长 × 宽 × 高', [box.length, box.width, box.height].join(' × ') + ' m'],
    ['重量', box.weight == null ? '待提供' : box.weight + ' kg'],
    ['箱型与依据', [box.model, box.source].filter(Boolean).join(' · ') || '导入工况'],
  ];
  if (row) fields.push(
    ['目标位置 · 工位局部 X/Y/Z', ['x', 'y', 'z'].map(axis => row.position[axis]).join(' / ') + ' m'],
    ['目标朝向', row.rotationY + '°'],
    ['底部支撑', Math.round(row.supportRatio * 1000) / 10 + '%'],
    ['承托来源', row.supports.map(id => id === 'floor' ? '地面' : id).join('、')],
  );
  if (failure) fields.push(['未放置原因', failure.reason]);
  panel.replaceChildren(...fields.map(([label, value]) => {
    const div = document.createElement('div');
    const term = document.createElement('dt');
    const desc = document.createElement('dd');
    term.textContent = label;
    desc.textContent = value;
    div.append(term, desc);
    return div;
  }));
}

function choose(id) {
  selected = id;
  refreshDetails();
  for (const button of el('queue').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.box === id));
  }
}

const nextRow = () => plan?.placements.find(row => !confirmed.has(row.boxId));

function refresh() {
  const running = EXECUTING.has(mode);
  const hasPending = !!nextRow();
  el('step').disabled = busy || running || !hasPending;
  el('play').disabled = busy || running || !hasPending;
  el('pause').disabled = !running;
  el('solve').disabled = busy || !!active || !snapshot().incomingBoxes.length;
  el('show-result').disabled = !plan || busy;
  el('reset').disabled = busy;
  el('input-file').disabled = busy;
  el('case-preset').disabled = busy;
  el('save-state').disabled = busy || !!active;
  el('demo-plan').disabled = busy || !!active;
  el('height-event').disabled = busy || !!active || !plan || !snapshot().incomingBoxes.length;
  for (const control of el('batch-form').elements) control.disabled = busy || !!active;
  el('plan-file').disabled = busy || !!active;
  el('version').textContent = '状态版本 ' + snapshot().actualState.version;
  el('counts').textContent = '旧箱 ' + input.actualState.boxes.length + ' · 已放 ' + confirmed.size +
    ' · 未放置 ' + (plan?.unplaced.length ?? 0) + ' 件';
  el('source-note').textContent = plan?.source === 'fixed-demo'
    ? '当前使用预设坐标的固定样例。'
    : input.generation ? 'DHL 箱型外尺寸 · 模拟抽样 · 种子 ' + input.generation.seed
    : '工况 ' + input.caseId + ' · 来源 ' + input.source;
  el('execution-status').textContent = busy ? STAGES[stageIndex].title + '处理中' : ({
    idle: plan ? (hasPending ? '方案已预览' : '方案无可执行项') : '等待方案',
    single: '正在执行一件', auto: '连续执行中', stage: '正在执行当前工序', paused: '已暂停',
    complete: '本轮执行完毕',
  })[mode];
  el('phase').textContent = phaseNote;
  for (const [index, button] of [...el('stage-buttons').children].entries()) {
    button.disabled = busy || running;
    button.setAttribute('aria-pressed', String(index === stageIndex));
  }
  const queue = el('queue');
  const buttons = [...queue.querySelectorAll('button')];
  if (buttons.length !== input.incomingBoxes.length ||
      buttons.some((button, i) => button.dataset.box !== input.incomingBoxes[i].id)) {
    queue.replaceChildren(...input.incomingBoxes.map(box => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.dataset.box = box.id;
      button.addEventListener('click', () => choose(box.id));
      button.append(document.createElement('span'), document.createElement('span'));
      li.append(button);
      return li;
    }));
  }
  for (const button of queue.querySelectorAll('button')) {
    const id = button.dataset.box;
    const status = rowStatus(id);
    button.firstElementChild.textContent = id;
    button.lastElementChild.textContent = status;
    button.lastElementChild.classList.toggle('failed', status === '未放置');
    button.setAttribute('aria-pressed', String(id === selected));
  }
  refreshDetails();
}

function stageInfo(index, message = STAGES[index].detail) {
  stageIndex = index;
  phaseNote = message;
  refresh();
}

function interpolate(start, end, fraction) {
  const t = fraction * fraction * (3 - 2 * fraction);
  return Object.fromEntries(Object.keys(start).map(key => [key, start[key] + (end[key] - start[key]) * t]));
}

function animateIntake(duration, draw) {
  const start = performance.now();
  return new Promise(resolve => {
    function frame(time) {
      const progress = Math.min(1, Math.max(0, (time - start) / duration));
      draw(progress);
      if (progress < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}

function moveIntake(id, from, to, ms) {
  return animateIntake(ms, progress => app.moveBox(id, interpolate(from, to, progress)));
}

function runBelt(id, from, to, ms) {
  return animateIntake(ms, progress => {
    const t = progress * progress * (3 - 2 * progress);
    app.moveBox(id, beltPose(from + (to - from) * t));
  });
}

async function scanBox(box) {
  const start = app.boxPose(box.id);
  const entry = beltPose(0);
  await moveIntake(box.id, start, entry, 260);
  await runBelt(box.id, 0, SCAN_DISTANCE, 270);
  app.scan(true);
  await animateIntake(210, () => {});
  app.scan(false);
}

async function prepareThrough(last) {
  while (prepared < last) {
    const boxes = snapshot().incomingBoxes;
    stageInfo(prepared);
    if (prepared === 0) {
      const slots = stagingPositions(boxes, CELL.unloading);
      await Promise.all(boxes.map(box => moveIntake(box.id, app.boxPose(box.id), slots.get(box.id), 730)));
    } else if (prepared === 1 && boxes.length) {
      const sample = boxes[0];
      stageInfo(1, sample.id + ' · 检查外尺寸。重量缺失时显示待提供。');
      await scanBox(sample);
      stageInfo(1, sample.id + ' 已到测量门。下一工序将依次处理剩余来料。');
    } else if (prepared === 2) {
      const slots = stagingPositions(boxes, CELL.buffer);
      for (const [index, box] of boxes.entries()) {
        if (index > 0) {
          stageInfo(2, box.id + ' · 经过测量门');
          await scanBox(box);
        }
        stageInfo(2, box.id + ' · 沿输送带进入缓存区');
        await runBelt(box.id, SCAN_DISTANCE, BELT_LENGTH, 820);
        const from = beltPose(BELT_LENGTH);
        const end = slots.get(box.id);
        const overSlot = { ...end, y: from.y };
        await moveIntake(box.id, from, overSlot, 245);
        await moveIntake(box.id, overSlot, end, 225);
      }
    }
    prepared++;
  }
}


function showNotice(title, message, result) {
  el('result-title').textContent = title;
  el('result-summary').textContent = message;
  const list = el('result-items');
  list.replaceChildren();
  if (result) {
    const geometry = planGeometry(input, result);
    if (geometry) {
      const metrics = document.createElement('p');
      metrics.textContent = '包络体积 ' + geometry.envelope.toFixed(3) + ' m³ · 包络内未用 ' + geometry.voidVolume.toFixed(3) +
        ' m³ · 最小箱间水平净距 ' + (geometry.minimumHorizontalGap == null ? '无适用箱对' : Math.round(geometry.minimumHorizontalGap * 1000) + ' mm（几何值）');
      list.append(metrics);
    }
  }
  if (result?.unplaced.length) {
    const ul = document.createElement('ul');
    for (const row of result.unplaced) {
      const li = document.createElement('li');
      li.className = 'result-fail';
      li.textContent = row.boxId + ' · ' + row.reason;
      ul.append(li);
    }
    list.append(ul);
  }
  if (result?.comparison) {
    const comparison = renderComparison(result.comparison);
    if (comparison) list.append(comparison);
  }
  el('result-details').hidden = !list.childElementCount;
  el('result-notice').hidden = false;
}

function showResult() {
  if (!plan) return;
  const title = !plan.unplaced.length ? '全部来料可放置' : plan.placements.length ? '部分来料可放置' : '未找到可执行位置';
  const source = plan.source === 'stocking-geometry-baseline' ? '本地基线' :
    plan.source === 'fixed-demo' ? '固定样例' : '导入方案';
  const time = Number.isFinite(plan.elapsedMs) ? ' · ' + plan.elapsedMs + ' ms' : '';
  const comparison = priorResult ? ' · 仅重算剩余来料，版本 ' + plan.stateVersion : '';
  showNotice(title, source + ' · 可放 ' + plan.placements.length + ' 件 · 未放 ' + plan.unplaced.length + ' 件' + time + comparison, plan);
  if (priorResult) {
    const revision = document.createElement('p');
    revision.textContent = '修正前的方案版本 ' + priorResult.stateVersion + '，本次版本 ' + plan.stateVersion + '。';
    el('result-items').append(revision);
  }
}

function renderComparison(comparison) {
  const a = comparison.compact, b = comparison.firstFit;
  if (![a,b].every(stats => stats && ['placed','unplaced','envelopeM3','heightM','elapsedMs']
      .every(key => Number.isFinite(stats[key])))) return null;
  const block = document.createElement('section');
  block.className = 'comparison';
  const title = document.createElement('h3');
  title.textContent = '同一批货的两种摆放策略';
  const table = document.createElement('table');
  const rows = [
    ['指标', '紧凑优先', '找到即放'],
    ['放置件数', a.placed, b.placed],
    ['外接体积 m³', a.envelopeM3.toFixed(3), b.envelopeM3.toFixed(3)],
    ['最高垛 m', a.heightM.toFixed(3), b.heightM.toFixed(3)],
    ['求解 ms', a.elapsedMs, b.elapsedMs],
  ];
  rows.forEach((cells,index) => {
    const row = table.insertRow();
    for (const value of cells) {
      const cell = document.createElement(index === 0 ? 'th' : 'td');
      cell.textContent = String(value);
      row.append(cell);
    }
  });
  const note = document.createElement('p');
  const difference = b.envelopeM3 - a.envelopeM3;
  if (!comparison.samePlacedBoxes) note.textContent = '两种策略放下的箱号集合不同。本批先比较完成件数。';
  else if (Math.abs(difference) < .0005) note.textContent = '本批放入相同箱件，外接体积基本相同。';
  else note.textContent = '本批放入相同箱件，紧凑优先的外接体积' +
    (difference > 0 ? '少 ' : '多 ') + Math.abs(difference).toFixed(3) + ' m³。';
  block.append(title, table, note);
  return block;
}


async function withBusy(action) {
  if (busy || active) return;
  busy = true;
  report();
  refresh();
  try {
    await action();
    return true;
  } catch (error) {
    const message = error.message === 'Failed to fetch' ? '连不上求解服务，请用新版启动文件打开页面。' : error.message;
    report(message);
    showNotice('本次操作失败', message);
  } finally {
    busy = false;
    refresh();
  }
}

async function requestPlan(imported = null, auto = false) {
  const succeeded = await withBusy(async () => {
    if (imported) readPlan(imported, snapshot());
    await prepareThrough(3);
    stageInfo(3, '正在读取当前垛态和来料…');
    if (imported) {
      setPlan(imported);
    } else {
      const response = await fetch('/api/solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...snapshot(), motionProfile: 'local-demo-arm/1' }),
        signal: AbortSignal.timeout(20000),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) throw new Error(payload?.error ?? '当前服务没有返回有效方案。请用新版启动文件启动后再试。');
      setPlan(payload);
    }
    stageInfo(3, plan.placements.length ? '已生成目标位置。点击「转运与抓取」或「单步放一件」。' : '当前方案没有可执行位置，详情见结果。');
    showResult();
  });
  if (succeeded && auto && nextRow()) execute('auto');
}

function makeMove(row) {
  const box = input.incomingBoxes.find(item => item.id === row.boxId);
  const start = app.boxPose(row.boxId);
  const { x, z, deckHeight } = WORKSPACE.handoff;
  const target = { x: SCENE.stackArea.x + row.position.x, y: row.position.y,
    z: SCENE.stackArea.z + row.position.z, rotationY: row.rotationY };
  const cart = app.agvPose();
  const underBox = { ...start, rotationY: 90 };
  const deck = { ...start, y: deckHeight };
  const aisle = { ...deck, z: CELL.aisleZ };
  const handoff = { ...deck, x, z };
  const currentStack = snapshot().actualState.boxes;
  const carryHeight = row.motion?.carryBottom ?? Math.max(.84, deckHeight, target.y,
    Math.max(0, ...currentStack.map(box => box.position.y + box.height)) + WORKSPACE.liftClearance);
  const raised = { ...handoff, y: carryHeight };
  const overTarget = { ...target, y: raised.y };
  const armIdle = READY_TCP;
  const grip = { ...handoff, y: handoff.y + box.height };
  const release = { ...target, y: target.y + box.height };
  const pickupHigh = { ...raised, y: raised.y + box.height };
  const targetHigh = { ...overTarget, y: overTarget.y + box.height };
  const checkpoints = [armIdle, grip, pickupHigh, targetHigh, release, targetHigh, armIdle];
  if (!checkpoints.slice(1).every((point, index) => reachableLeg(checkpoints[index], point))) {
    throw new Error(row.boxId + ' 的交接、抬升或落位超出示意工作空间，请调整工况后重算。');
  }
  const parkAisle = { ...cart, z: CELL.aisleZ, rotationY: 0 };
  const receiveAisle = { ...underBox, z: CELL.aisleZ, rotationY: 0 };
  return {
    row, box, elapsed: 0, index: 0,
    sections: [
      { stage: 4, label: '空车驶入通道', ms: 410, from: start, to: start, car: [cart, parkAisle] },
      { stage: 4, label: '空车驶往缓存区', ms: 640, from: start, to: start, car: [parkAisle, receiveAisle] },
      { stage: 4, label: '空车转向并对接箱子', ms: 530, from: start, to: start, car: [receiveAisle, underBox] },
      { stage: 4, label: '箱子升到车台', ms: 360, from: start, to: deck, agv: 90 },
      { stage: 4, label: '载货返回通道', ms: 580, from: deck, to: aisle, agv: 90 },
      { stage: 4, label: '沿通道送往交接位', ms: 840, from: aisle, to: handoff, agv: 0 },
      { stage: 4, label: '吸具下降接触箱顶', ms: 440, from: handoff, to: handoff, tool: [armIdle, grip] },
      { stage: 4, label: '吸取并抬升', ms: 520, from: handoff, to: raised, arm: true },
      { stage: 5, label: '移向目标并旋转', ms: 820, from: raised, to: overTarget, arm: true },
      { stage: 5, label: '下降到目标面', ms: 560, from: overTarget, to: target, arm: true },
      { stage: 5, label: '释放后垂直抬起吸具', ms: 330, from: target, to: target, tool: [release, targetHigh] },
      { stage: 5, label: '收臂回待机位', ms: 490, from: target, to: target, tool: [targetHigh, armIdle] },
    ],
  };
}


function tick(time) {
  const delta = Math.max(0, time - lastTime);
  lastTime = time;
  if (active && EXECUTING.has(mode)) {
    const phase = active.sections[active.index];
    active.elapsed += delta;
    const progress = Math.min(1, active.elapsed / phase.ms);
    const pose = interpolate(phase.from, phase.to, progress);
    app.moveBox(active.row.boxId, pose);
    if (phase.agv != null) app.moveAgv(pose.x, pose.z, phase.agv);
    if (phase.car) {
      const cart = interpolate(...phase.car, progress);
      app.moveAgv(cart.x, cart.z, cart.rotationY);
    }
    if (phase.tool) app.armTool(interpolate(...phase.tool, progress));
    if (phase.arm) app.armTool({ ...pose, y: pose.y + active.box.height });
    if (progress === 1) {
      active.elapsed = 0;
      active.index++;
      const following = active.sections[active.index];
      if (!following) {
        const { box, row } = active;
        app.moveBox(row.boxId, phase.to, true);
        app.armTool(null);
        confirmed.set(row.boxId, { ...box, position: row.position, rotationY: row.rotationY });
        active = mode === 'auto' && nextRow() ? checkedMove(nextRow()) : null;
        if (!active) mode = nextRow() ? 'idle' : 'complete';
        stageInfo(active ? 4 : 5, row.boxId + ' 已确认落位。');
      } else {
        if (mode === 'stage' && following.stage !== phase.stage) mode = 'paused';
        stageInfo(following.stage, active.row.boxId + ' · ' + (mode === 'paused' ? '已停在工序交接点' : following.label));
      }
    }
  }
  requestAnimationFrame(tick);
}
let lastTime = performance.now();

function checkedMove(row) {
  try { return makeMove(row); }
  catch (error) { report(error.message); showNotice('示意轨迹无法执行', error.message); return null; }
}

function execute(nextMode) {
  if (busy || !nextRow() || prepared < 3) return;
  active ??= checkedMove(nextRow());
  if (!active) return;
  mode = nextMode;
  lastTime = performance.now();
  const phase = active.sections[active.index];
  stageInfo(phase.stage, active.row.boxId + ' · ' + phase.label);
}

function activateStage(index) {
  if (busy || EXECUTING.has(mode)) return;
  app.view(STAGES[index].camera);
  const completed = index < 3 && index < prepared;
  if (completed) { stageInfo(index, STAGES[index].title + '已完成。重置全流程后可重新演示。'); return; }
  if (index < 3) { withBusy(() => prepareThrough(index + 1)); return; }
  if (index === 3) {
    if (active) { stageInfo(index, '请先完成当前箱子的落位。'); return; }
    if (plan) showResult(); else requestPlan();
    return;
  }
  if (index === 6) {
    if (active) { stageInfo(index, '箱子仍在搬运，落位后可以导出。'); return; }
    stageInfo(index);
    saveState();
    return;
  }
  if (!nextRow()) { stageInfo(index, '请先运行算法，或导入一份有可执行项的方案。'); return; }
  const expected = active?.sections[active.index].stage ?? 4;
  if (expected !== index) { stageInfo(index, '请先执行「' + STAGES[expected].title + '」。'); return; }
  execute('stage');
}

function saveState() {
  if (active) { report('请在箱子落位后再导出已确认状态。'); return; }
  report();
  download(snapshot());
}


function download(data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'packing-case.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function listenFile(id, handler) {
  el(id).addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try { handler(JSON.parse(await file.text())); }
    catch (error) { report(error.message); showNotice('导入失败', error.message); }
  });
}

try {
  app = initScene(el('viewport'), item => choose(item?.box.id ?? null), { execution: true });
  STAGES.forEach((stage,index) => {
    const button = document.createElement('button');
    button.textContent = stage.title;
    button.addEventListener('click', () => activateStage(index));
    el('stage-buttons').append(button);
  });
  el('load-status').remove();
  load(demoInput());
  requestAnimationFrame(tick);
  function generateBatch() {
    if (!el('batch-form').reportValidity()) return;
    load(demoInput(el('case-preset').value, Number(el('batch-count').value), Number(el('batch-seed').value)));
  }
  el('case-preset').addEventListener('change', generateBatch);
  el('batch-form').addEventListener('submit', event => { event.preventDefault(); generateBatch(); });
  el('solve').addEventListener('click', () => requestPlan(null, true));
  el('dismiss-result').addEventListener('click', () => { el('result-notice').hidden = true; });
  el('show-result').addEventListener('click', () => { showResult(); el('result-details').open = true; });
  el('demo-plan').addEventListener('click', () => withBusy(async () => {
    const [caseResponse, planResponse] = await Promise.all([
      fetch('./integration/case.json'), fetch('./integration/plan.json'),
    ]);
    if (!caseResponse.ok || !planResponse.ok) throw new Error('离线样例读取失败。');
    load(await caseResponse.json());
    const example = await planResponse.json();
    await prepareThrough(3);
    setPlan(example);
    stageInfo(3, '离线方案已加载，可逐件执行。');
    showResult();
  }));
  el('height-event').addEventListener('click', () => {
    if (!plan || active) return;
    const current = snapshot();
    const carton = current.incomingBoxes.find(box => box.id === selected) ?? current.incomingBoxes[0];
    if (!carton) return;
    priorResult = plan;
    carton.height = Math.round((carton.height + .05) * 1000) / 1000;
    carton.source = '模拟测量修正 · 箱高增加 50 mm';
    current.actualState.version++;
    input = current;
    resetScene(true);
    stageInfo(3, carton.id + ' · 模拟箱高增加 50 mm。旧方案失效，只重算剩余来料。');
    requestPlan();
  });
  el('step').addEventListener('click', () => execute('single'));
  el('play').addEventListener('click', () => execute('auto'));
  el('pause').addEventListener('click', () => { mode = 'paused'; refresh(); });
  el('reset').addEventListener('click', () => {
    const version = snapshot().actualState.version + 1;
    priorResult = null;
    input = structuredClone(initial);
    input.actualState.version = version;
    resetScene();
    report();
    refresh();
  });
  el('save-state').addEventListener('click', saveState);
  listenFile('input-file', raw => load(raw));
  listenFile('plan-file', raw => requestPlan(raw));
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    app.view(button.dataset.view);
    document.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  }));
  app.view('work', true);
  document.querySelector('[data-view=work]').setAttribute('aria-pressed', 'true');
} catch (error) {
  const loading = el('load-status');
  if (loading) loading.textContent = '三维场景启动失败。';
  report(error.message);
  document.querySelectorAll('main input, main button, main select').forEach(control => { control.disabled = true; });
}









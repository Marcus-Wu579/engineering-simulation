import './style.css';
import './execution.css';
import { initScene } from './scene.js';
import { BED, DECK, EXCEPTION_CAPACITY, PALLET, palletIndex } from './rail-layout.js';
import { STAGES, transportIssue } from './workcell.js';
import { demoRailInput as demoInput, planGeometry, railInput as readInput, readPlan } from './execution.js';
import { appendRailPacking as appendPacking, createRailIntake as createIntake, sampleRail as sample, stageRange } from './rail-playback.js';

const el = id => document.getElementById(id);
const byId = box => box.id;
const REVIEW_DEMO_COUNT = 12;
let app;
let initial;
let input;
let plan;
let selected;
let priorResult;
let intake;
let timeline;
let current;
let cursor = 0;
let stopAt = null;
let resumeAt = null;
let pending = null;
let stageIndex = 0;
let phaseNote = '';
let targetsVisible = false;
let hoveredRegion = null;
let lastTime = performance.now();
let motionActive = false;
let preferredStage = null;
let preferredBox = null;
let stepMessage = '';

function report(message = '') {
  el('execution-error').textContent = message;
  el('execution-error').hidden = !message;
}

function snapshot() {
  const landed = new Map(current.frame.landed.map(row => [row.boxId, row]));
  return {
    ...input,
    actualState: {
      version: input.actualState.version + landed.size,
      boxes: [...input.actualState.boxes, ...input.incomingBoxes.filter(box => landed.has(box.id)).map(box => {
        const { position, rotationY, zoneId } = landed.get(box.id);
        return { ...box, position, rotationY, zoneId };
      })],
    },
    incomingBoxes: input.incomingBoxes.filter(box => !landed.has(box.id)),
  };
}

function resetScene(atBuffer = false, initialTimeline = createIntake(input, atBuffer)) {
  plan = null;
  el('result-notice').hidden = true;
  selected = null;
  stopAt = resumeAt = null;
  preferredStage = null;
  preferredBox = null;
  timeline = intake = initialTimeline;
  targetsVisible = false;
  stageIndex = atBuffer ? 3 : 0;
  app.update({ existingBoxes: input.actualState.boxes,
    incomingBoxes: input.incomingBoxes.filter(box => !transportIssue(box)), staging: timeline.initial.boxes });
  seek(0, atBuffer ? '已保留落位箱，剩余来料重新从入口组织。' : '可直接分段观看，或播放全流程。');
}

function viewScene(name, immediate = false) {
  app.view(name, immediate, el('loading-lane').value);
  el('loading-controls').hidden = name !== 'loading';
  el('review-panel').hidden = name !== 'exception';
  document.querySelectorAll('[data-view]').forEach(button =>
    button.setAttribute('aria-pressed', String(button.dataset.view === name)));
}

function load(raw, initialTimeline) {
  input = readInput(raw);
  initial = structuredClone(input);
  priorResult = null;
  resetScene(false, initialTimeline);
  report();
  refresh();
}

function setPlan(accepted, playback) {
  timeline = playback;
  plan = accepted;
  const boxes = new Map(input.incomingBoxes.map(box => [byId(box), box]));
  app.preview(plan.placements.map(row => ({ ...row, box: boxes.get(row.boxId) })));
  seek(cursor, cursor === timeline.end ? '当前方案没有可执行项，原因见算法结果。' : undefined);
  report();
  refresh();
}

function rowStatus(id) {
  if (confirmedPlacement(id)) return '已落位';
  if (current.frame.staged.includes(id)) return '已入周转笼';
  if (current.frame.reviewBoxId===id) return '复核转运中';
  if (current.frame.rejected.includes(id)) return '在复核区';
  if (current.frame.reviewWait===id) return '上游等候';
  const active = current.section?.active.find(event=>event.boxId===id);
  if (active) return active.stage < 4 ? '进料中' : '搬运中';
  if (plan?.unplaced.some(row => row.boxId === id)) return '未放置';
  if (transportIssue(input.incomingBoxes.find(box=>box.id===id))) return '待处理';
  if (!current.frame.measured.includes(id)) return '待测量';
  if (!plan) return '已测量';
  if (plan?.placements.some(row => row.boxId === id)) return '待执行';
  return '待规划';
}

function renderFields(panel, fields) {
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
    ['出料口 / 垛位', box.outlet + ' / ' + row.zoneId],
    ['目标位置 · 工位局部 X/Y/Z', ['x', 'y', 'z'].map(axis => row.position[axis]).join(' / ') + ' m'],
    ['目标朝向', row.rotationY + '°'],
    ['底部支撑', Math.round(row.supportRatio * 1000) / 10 + '%'],
    ['承托来源', row.supports.map(id => id === 'floor' ? row.zoneId+'-'+(palletIndex(box,row.position,row.rotationY)+1)+' 托盘' : id).join('、')],
  );
  const issue = failure?.reason || (!old && !confirmedPlacement(box.id) && transportIssue(box));
  if (issue) fields.push(['待处理原因', issue]);
  renderFields(panel, fields);
}

function choose(id) {
  selected = id;
  refreshDetails();
  for (const button of el('queue').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.box === id));
  }
}

const confirmedPlacement = id => current.frame.landed.some(row => row.boxId === id);
const nextRelease = () => timeline.releases.find(release => cursor < release.time);
const clock = ms => new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(14, 19);

function stageLocks() {
  const eventLock = stage => timeline.events.some(event=>event.stage===stage) ? '' : '本批没有这段工序';
  const packingLock = !plan ? '先生成算法方案' : !timeline.moves.length ? '当前方案没有可放置项' : '';
  return [
    eventLock(0),
    eventLock(1),
    plan ? eventLock(2) : '先生成分流及摆放方案',
    pending ? '正在生成方案' : '',
    packingLock,
    packingLock,
    !current.frame.landed.length ? '完成至少一箱码放后可保存' : '',
  ];
}

function refreshMetrics() {
  const measured = current.frame.measured;
  const lookup = new Map(input.incomingBoxes.map(box => [box.id, box]));
  const latest = lookup.get(measured.at(-1));
  const weighed = measured.map(id => lookup.get(id)).filter(box => box.weight != null);
  const volume = measured.map(id => lookup.get(id)).reduce((sum, box) => sum + cartonVolume(box), 0);
  const knownMass = weighed.reduce((sum, box) => sum + box.weight, 0);
  renderFields(el('batch-metrics'), [
    ['已测外尺寸 / 本批来料', measured.length + ' / ' + lookup.size + ' 件'],
    ['最近一箱', latest ? latest.id + ' · ' + (latest.weight == null ? '质量待提供' : latest.weight.toFixed(2) + ' kg') : '—'],
    ['最近一箱外尺寸', latest ? cartonSize(latest) : '—'],
    ['已测体积', volume.toFixed(3) + ' m³'],
    ['异常复核区暂存', current.frame.reviewBench + ' / ' + EXCEPTION_CAPACITY + ' 件'],
    ...(current.frame.staged.length ? [['已入周转笼', current.frame.staged.length + ' 件']] : []),
    ['已知质量合计', weighed.length ? knownMass.toFixed(2) + ' kg（' + weighed.length + ' 件）' : '—'],
  ]);
  const { frame } = current;
  renderFields(el('drawer-batch'), [
    ['已测 / 本批', measured.length + ' / ' + lookup.size + ' 件'],
    ['已确认落位 / 计划', frame.landed.length + ' / ' + (plan?.placements.length ?? '—') + ' 件'],
    ['累计已测质量', weighed.length ? knownMass.toFixed(2) + ' kg（' + weighed.length + ' 件）' : '—'],
    ['累计已测体积', (volume * 1000).toFixed(1) + ' L'],
    ['复核支线与复核台', frame.reviewBench + ' / ' + EXCEPTION_CAPACITY + ' 件'],
    ['已入周转笼', frame.staged.length + ' 件'],
  ]);
  const reviewText = frame.reviewBench + ' / ' + EXCEPTION_CAPACITY + ' 位已占用';
  const full = frame.reviewBench === EXCEPTION_CAPACITY;
  let movement = '进箱口可放行';
  if (full) movement = '暂存已满，等待复核员腾位';
  else if (frame.reviewSlots.at(-1)) movement = '进箱口已占用，等待前移';
  else if (frame.reviewBoxId) movement = '人工转运 ' + frame.reviewBoxId;
  if (frame.reviewWait) {
    movement = (full ? '暂存已满，' : '支线补位中，') + frame.reviewWait + ' 在进料端等候';
  }
  const text = reviewText + ' · ' + movement;
  if (el('review-status').textContent !== text) el('review-status').textContent = text;
  el('review-slots').replaceChildren(...frame.reviewSlots.map((id,index) => {
    const slot = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = (index+1) + ' 号位' + (index===0 ? ' · 复核台' : index===EXCEPTION_CAPACITY-1 ? ' · 进箱口' : '');
    const item = document.createElement('span');
    item.textContent = id ?? '空位';
    slot.toggleAttribute('data-occupied',!!id);
    slot.append(label,item);
    return slot;
  }));
  el('drawer-lanes').replaceChildren(...frame.lanes.map(lane => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = lane.id + ' 线 · ' + lineActivity(lane);
    const count = document.createElement('span');
    count.textContent = lane.buffered + ' / 2';
    row.append(label,count);
    return row;
  }));
}

const lineActivity = lane => ({2:'分流中',4:'转运中',5:'码放中'})[lane.stage] ?? '待命';
const cartonVolume = box => box.length * box.width * box.height;
const cartonSize = box => [box.length, box.width, box.height].map(m => Math.round(m * 1000)).join(' × ') + ' mm';

function measurementBox(frame) {
  const id = frame.scan ? frame.scanBoxId : frame.measured.at(-1);
  return input.incomingBoxes.find(box => box.id === id);
}

function refreshScanReadout() {
  const { section, frame } = current;
  const row = section?.stage === 5 ? plan?.placements.find(item => item.boxId === section.boxId) : null;
  if (row && (!frame.scan || preferredStage === 5)) {
    el('scan-ticket').textContent = '落位检查（演示） · ' + row.boxId;
    renderFields(el('scan-values'), [
      ['箱底离地', Math.round((row.position.y + PALLET.height) * 1000) + ' mm'],
      ['目标朝向', row.rotationY + '°'],
      ['箱底支撑', (row.supportRatio * 100).toFixed(1) + '%'],
      ['落位状态', confirmedPlacement(row.boxId) ? '已释放' : '待释放'],
    ]);
    return;
  }
  const box = measurementBox(frame);
  const measured = frame.measured.length;
  el('scan-ticket').textContent = '测量读数（演示） · ' +
    (frame.scan ? '正在测量 ' + box.id : box ? '最近一箱 ' + box.id : '待测');
  renderFields(el('scan-values'), [
    ['外尺寸', box ? cartonSize(box) : '—'],
    ['质量', box ? box.weight == null ? '待提供' : box.weight.toFixed(2) + ' kg' : '—'],
    ['体积', box ? (cartonVolume(box) * 1000).toFixed(1) + ' L' : '—'],
    [frame.scan ? '本批顺序' : '已测 / 本批', (measured + Number(frame.scan)) + ' / ' + input.incomingBoxes.length],
  ]);
}

function showTargets() {
  app?.targets(stopAt === null && !!plan?.placements.length && (targetsVisible || hoveredRegion?.id === 'stack'));
}

function showRegion(region) {
  hoveredRegion = region;
  const hint = el('scene-hint');
  hint.hidden = !region;
  if (region) {
    const measured = current && measurementBox(current.frame);
    hint.querySelector('strong').textContent = region.title;
    hint.querySelector('span').textContent = ({
      receiving: '来料在四条滚筒道排队，沿原方向通过质检门。',
      infeed: '四条卸货道在质检后各自直连主线，光电确认空位才放箱。',
      service: '留出人员通道，复核件集中到可叉运的周转笼。',
      collection: '复核件集中到周转笼，每笼最多三箱，可从底部整笼叉取。当前已入笼 ' + current.frame.staged.length + ' 件。',
      exception: '短支线与复核台合计四位。取走台上的箱子后，其余箱子依次向前补位。',
      measure: measured ? measured.id + ' · ' + cartonSize(measured) +
        ' · ' + (measured.weight == null ? '质量待提供' : measured.weight.toFixed(2) + ' kg') : '纸箱从卸货道直行过门，桌上屏幕显示箱号、外尺寸和质量。',
      buffer: '弹出式横移带保持箱体朝向。前后各有一个积放位，车到位后放行。',
      stack: '每列四块独立托盘，外侧留叉孔。第一层踩实托盘面，箱底留在同一块托盘内。',
      load: '车辆停稳后，动力下斜带与滚筒车顶直接交接。',
      cart: '双箱车台设有挡停，载满两箱或批尾即发车。',
      arm: '空臂沿轨移动，到相应箱位锁止后夹取和码放。',
      parking: '两辆小车轮换，完成交接后经独立回程道停回本位。',
    })[region.id] ?? '';
    hint.style.left = Math.max(8, Math.min(region.x + 12, region.width - hint.offsetWidth - 8)) + 'px';
    hint.style.top = Math.max(8, Math.min(region.y + 14, region.height - hint.offsetHeight - 8)) + 'px';
  }
  showTargets();
}

function refresh() {
  const running = stopAt !== null;
  const locked = running || !!pending;
  const remaining = input.incomingBoxes.length - current.frame.landed.length;
  const locks = stageLocks();
  el('step').disabled = running || !nextRelease();
  el('play').disabled = running || !!pending || (!timeline.end && !remaining);
  el('pause').disabled = !running && !(resumeAt > cursor);
  el('pause').textContent = running || !(resumeAt > cursor) ? '暂停' : '继续播放';
  el('cancel').disabled = !running && !pending && !motionActive && resumeAt === null;
  el('solve').disabled = !!pending || running || !!plan || !remaining;
  el('solve').textContent = pending ? '正在生成方案…' : plan ? '方案已生成' : '生成算法方案';
  el('play').textContent = cursor > 0 && cursor === timeline.end && plan ? '从头重播' :
    cursor > 0 ? '继续全流程' : '播放全流程';
  el('show-result').disabled = !plan;
  el('input-file').disabled = locked;
  el('case-preset').disabled = locked;
  el('save-state').disabled = running || !!pending;
  el('demo-plan').disabled = locked;
  el('review-demo').disabled = locked;
  el('height-event').disabled = running || !!pending || !plan || !remaining;
  for (const control of el('batch-form').elements) control.disabled = locked;
  el('plan-file').disabled = locked;
  el('version').textContent = '状态版本 ' + (input.actualState.version + current.frame.landed.length);
  el('counts').textContent = '旧箱 ' + input.actualState.boxes.length + ' · 来料 ' + input.incomingBoxes.length +
    ' · 已放 ' + current.frame.landed.length +
    ' · 未放置 ' + (plan?.unplaced.length ?? 0) + ' 件';
  el('source-note').textContent = plan?.source === 'review-demo'
    ? '满位演示 · ' + REVIEW_DEMO_COUNT + ' 箱预设送复核。点击「继续全流程」查看取箱、补位和再次放行。'
    : plan?.source === 'fixed-demo'
    ? '当前使用预设坐标的固定样例。'
    : input.generation && input.source === 'synthetic-demo' ? 'DHL 箱型外尺寸 · 演示批次 ' + input.generation.seed
    : '工况 ' + input.caseId + ' · 来源 ' + input.source;
  el('execution-status').textContent = running ? '播放中 · ' + STAGES[stageIndex].title :
    pending ? '正在求解或载入方案' : resumeAt > cursor ? '已暂停' : motionActive ? '停在工序交接点' :
    plan && cursor === timeline.end ? '本批演示完成' : plan ? '方案可查看' : '等待演示';
  el('phase').textContent = phaseNote;
  el('stage-guidance').textContent = running ? '可暂停或拖动回看。三条支线的当前动作显示在画面下方。' :
    '点工序定位并播放该段。单步停在下一箱落位确认，保存只导出已确认垛态。';
  const chips = current.frame.lanes.map(lane=>{
    const chip = document.createElement('span');
    chip.textContent = lane.id+' 线 · '+lineActivity(lane);
    chip.textContent += ' · 积放 '+lane.buffered+'/2';
    chip.title=lane.label;
    if(lane.stage!=null) chip.dataset.running='';
    return chip;
  });
  el('line-status').replaceChildren(...chips);
  for (const [index, button] of [...el('stage-buttons').children].entries()) {
    button.disabled = running || !!locks[index];
    button.title = locks[index];
    if (index === stageIndex && !locks[index]) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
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
    const box = input.incomingBoxes.find(item => item.id === id);
    button.firstElementChild.textContent = id + ' · ' + box.outlet;
    button.lastElementChild.textContent = status;
    button.lastElementChild.classList.toggle('failed', status === '未放置' || status === '待处理' || status === '在复核区' || status === '已入周转笼');
    button.setAttribute('aria-pressed', String(id === selected));
  }
  refreshDetails();
  refreshMetrics();
  refreshScanReadout();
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
      metrics.textContent = '垛体投影外框 ' + geometry.footprint.toFixed(2) + ' m² · 包络体积 ' +
        geometry.envelope.toFixed(3) + ' m³ · 包络填充率 ' + (geometry.fillRatio * 100).toFixed(1) +
        '% · 最小箱间水平净距 ' + (geometry.minimumHorizontalGap == null ? '无适用箱对' : Math.round(geometry.minimumHorizontalGap * 1000) + ' mm（几何值）');
      list.append(metrics);
    }
    if (result.placements.length) {
      const placed = new Set(result.placements.map(row => row.boxId));
      const planned = input.incomingBoxes.filter(box => placed.has(box.id));
      const weighed = planned.filter(box => box.weight != null);
      const mass = document.createElement('p');
      const total = weighed.reduce((sum, box) => sum + box.weight, 0);
      mass.textContent = (weighed.length ? '方案内已知质量 ' + total.toFixed(2) + ' kg（' + weighed.length + ' / ' + planned.length + ' 件）。' :
        '方案内箱件的质量待提供。') + '摆放依据为几何支撑、工位边界及示意轨迹。';
      list.append(mass);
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


function seek(time, message, redraw = true) {
  const previous = current;
  cursor = Math.max(0, Math.min(time, timeline.end));
  current = sample(timeline, cursor, preferredStage, preferredBox);
  const { frame, section } = current;
  const landed = new Set(frame.landed.map(row => row.boxId));
  const rejected = new Set(frame.rejected);
  motionActive = !!section?.active.some(event=>event.stage!==0);
  stageIndex = section?.stage ?? (plan && timeline.moves.length ? 5 : cursor >= intake.end ? 3 : 0);
  const outstanding = input.incomingBoxes.length - frame.landed.length - frame.rejected.length;
  const completion = plan && !section ? '本批演示完成 · 已落位 ' + frame.landed.length + ' 件 · 已送复核 ' +
    frame.rejected.length + ' 件' + (outstanding ? ' · 设备范围外待处理 ' + outstanding + ' 件' : '') :
    '测量示例已完成，可以生成算法方案。';
  phaseNote = message ?? (section ? [section.boxId, section.label].filter(Boolean).join(' · ') : completion);
  if (message?.startsWith('本段完成') && preferredStage !== null) stageIndex = preferredStage;
  const ids = redraw ? input.incomingBoxes.map(box=>box.id) : new Set([...frame.boxes.keys(),...previous.frame.boxes.keys()]);
  for (const id of ids) {
    const pose=frame.boxes.get(id);
    if (redraw || previous?.frame.boxes.get(id) !== pose || previous.frame.landed.length !== frame.landed.length ||
        previous.frame.rejected.length !== frame.rejected.length) app.moveBox(id, pose, landed.has(id), rejected.has(id));
  }
  app.fleet(frame,measurementBox(frame));
  showTargets();
  const progress = el('progress');
  progress.max = Math.max(1, timeline.end);
  progress.value = cursor;
  progress.disabled = !timeline.end;
  el('playback-time').textContent = clock(cursor) + ' / ' + clock(timeline.end);
  if (redraw || message || section?.start !== previous?.section?.start || frame.scanBoxId !== previous?.frame.scanBoxId ||
      frame.landed.length !== previous?.frame.landed.length || frame.measured.length !== previous?.frame.measured.length ||
      frame.rejected.length !== previous?.frame.rejected.length || frame.reviewBench !== previous?.frame.reviewBench ||
      frame.staged.length !== previous?.frame.staged.length ||
      frame.lanes.some((lane,i)=>lane.buffered!==previous?.frame.lanes[i].buffered)) refresh();
}

function playTo(time, message = '') {
  stepMessage=message;
  resumeAt = null;
  stopAt = time > cursor ? time : null;
  if (stopAt !== null) {
    targetsVisible = false;
    showTargets();
  }
  lastTime = performance.now();
  refresh();
}

function tick(time) {
  const delta = Math.max(0, time - lastTime);
  lastTime = time;
  if (stopAt !== null) {
    const next = Math.min(stopAt, cursor + Math.min(delta, 120));
    if (next >= stopAt) {
      stopAt = null;
      seek(next,stepMessage || undefined);
    } else seek(next, undefined, false);
  }
  requestAnimationFrame(tick);
}

function stopPlayback() {
  const job = pending;
  pending = null;
  job?.abort();
  stopAt = resumeAt = null;
}

function cancelPlayback() {
  stopPlayback();
  seek(cursor, '已结束本次播放，保留当前位置和已落位结果。');
}

async function requestPlan(imported = null, auto = false, offline = false) {
  if (pending) return;
  const checkedInput = snapshot();
  const job = new AbortController();
  pending = job;
  report();
  if (auto && !offline) playTo(intake.end);
  else refresh();
  const signal = AbortSignal.any([job.signal, AbortSignal.timeout(20000)]);
  try {
    let candidate = imported;
    let caseData = checkedInput;
    if (offline) {
      const responses = await Promise.all(['case','plan'].map(name => fetch('./integration/' + name + '.json', { signal })));
      if (responses.some(response => !response.ok)) throw new Error('离线样例读取失败。');
      const [rawInput, rawPlan] = await Promise.all(responses.map(response => response.json()));
      caseData = readInput(rawInput);
      candidate = rawPlan;
    } else if (!candidate) {
      const response = await fetch('/api/solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(caseData),
        signal,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? '求解服务没有返回有效方案。');
      candidate = payload;
    }
    if (pending !== job) return;
    const accepted = readPlan(candidate, caseData);
    const rebase = caseData.actualState.version !== input.actualState.version;
    const base = offline ? createIntake(caseData) : rebase ? createIntake(caseData, true, current.frame.boxes) : intake;
    const playback = appendPacking(base, caseData, accepted);
    const previousIntakeEnd = intake.end;
    const playbackWasPaused = resumeAt !== null;
    const wasAtEnd = cursor >= previousIntakeEnd;
    if (offline) load(caseData, base);
    else if (rebase) {
      input = caseData;
      resetScene(true, base);
    }
    setPlan(accepted, playback);
    if (auto && !playbackWasPaused && (stopAt === previousIntakeEnd || wasAtEnd)) playTo(timeline.end);
    if (auto && playbackWasPaused && resumeAt === previousIntakeEnd) resumeAt = timeline.end;
    showResult();
  } catch (error) {
    if (pending !== job) return;
    const message = error instanceof TypeError ? '连不上求解服务，请从启动补垛执行台.bat 打开页面。' :
      error.name === 'TimeoutError' ? '求解或载入超过 20 秒。' : error.message;
    report(message);
    showNotice('本次操作失败', message);
  } finally {
    if (pending === job) {
      pending = null;
      refresh();
    }
  }
}

function activateStage(index) {
  if (stopAt !== null || stageLocks()[index]) return;
  if (index === 6) {
    saveState();
    return;
  }
  if (index === 3) {
    if (plan) previewTargets();
    else requestPlan().then(() => { if (plan && stopAt === null) previewTargets(); });
    return;
  }
  const chosen=stageRange(timeline,index,cursor);
  if(!chosen) return;
  preferredStage=index;
  preferredBox=chosen.boxId;
  seek(cursor>=chosen.start&&cursor<chosen.end?cursor:chosen.start);
  const isException = index === 2 && plan?.unplaced.some(row=>row.boxId===chosen.boxId);
  viewScene(isException ? 'exception' : STAGES[index].camera);
  playTo(chosen.end, '本段完成 · '+chosen.label);
}

function previewTargets() {
  showResult();
  targetsVisible = !!plan.placements.length;
  stageIndex = 3;
  phaseNote = targetsVisible ? '方案预览 · 青色轮廓标出待放目标。' : '方案预览 · 本批没有可放置项。';
  viewScene(STAGES[3].camera);
  showTargets();
  refresh();
}

function saveState() {
  if (stopAt !== null) return;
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
    try {
      const data = JSON.parse(await file.text());
      if (pending || stopAt !== null) throw new Error('请在暂停或结束播放后导入。');
      handler(data);
    }
    catch (error) { report(error.message); showNotice('导入失败', error.message); }
  });
}

try {
  app = initScene(el('viewport'), item => choose(item?.box.id ?? null), { execution: true, onHover: showRegion });
  el('layout-metrics').textContent = '3 条分流支线 · 6 辆双箱车 · 12 块叉运托盘';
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
  el('solve').addEventListener('click', () => requestPlan());
  el('dismiss-result').addEventListener('click', () => { el('result-notice').hidden = true; });
  el('show-result').addEventListener('click', () => { showResult(); el('result-details').open = true; });
  el('demo-plan').addEventListener('click', () => requestPlan(null, false, true));
  el('review-demo').addEventListener('click', () => {
    const demo = readInput({...demoInput('empty',REVIEW_DEMO_COUNT,42),caseId:'demo-review-12-42'});
    const accepted = readPlan({
      schemaVersion:'packing-plan/1', layout:demo.layout, caseId:demo.caseId, stateVersion:demo.actualState.version,
      planId:'review-queue-demo', source:'review-demo', placements:[],
      unplaced:demo.incomingBoxes.map(box=>({boxId:box.id,reason:'连续异常来料演示'})),
    },demo);
    const base = createIntake(demo);
    const playback = appendPacking(base,demo,accepted);
    const full = playback.sections.find(({start}) => {
      const {frame} = sample(playback,start);
      return frame.reviewBench === EXCEPTION_CAPACITY && frame.reviewWait;
    });
    el('case-preset').value = 'empty';
    el('batch-count').value = REVIEW_DEMO_COUNT;
    el('batch-seed').value = 42;
    load(demo,base);
    setPlan(accepted,playback);
    viewScene('exception');
    seek(full?.start ?? 0, full ? '四位均满，后续箱在上游等候。继续播放可查看腾位与放行。' : undefined);
  });
  el('height-event').addEventListener('click', () => {
    if (!plan || pending || stopAt !== null) return;
    const current = snapshot();
    const carton = current.incomingBoxes.find(box => box.id === selected) ?? current.incomingBoxes[0];
    if (!carton) return;
    priorResult = plan;
    carton.height = Math.round((carton.height + .05) * 1000) / 1000;
    carton.source = '模拟测量修正 · 箱高增加 50 mm';
    current.actualState.version++;
    input = current;
    resetScene(true, createIntake(input, true, sample(timeline, cursor).frame.boxes));
    seek(0, carton.id + ' · 模拟箱高增加 50 mm，按当前垛态重算。');
    requestPlan();
  });
  el('step').addEventListener('click', () => {
    const release = nextRelease();
    if (!release) return;
    targetsVisible = false;
    preferredStage=5;
    preferredBox=release.row.boxId;
    playTo(release.time,'已确认落位 · '+release.row.boxId+' · '+release.row.zoneId+' 列');
  });
  el('play').addEventListener('click', () => {
    targetsVisible = false;
    preferredStage=null;
    preferredBox=null;
    if (!plan) { requestPlan(null, true); return; }
    if (cursor === timeline.end) seek(0);
    playTo(timeline.end);
  });
  el('pause').addEventListener('click', () => {
    if (stopAt !== null) {
      resumeAt = stopAt;
      stopAt = null;
      refresh();
    } else if (resumeAt > cursor) playTo(resumeAt,stepMessage);
  });
  el('cancel').addEventListener('click', cancelPlayback);
  el('progress').addEventListener('input', event => {
    resumeAt = stopAt ?? resumeAt ?? timeline.end;
    stopAt = null;
    preferredStage = null;
    preferredBox = null;
    seek(Number(event.target.value));
  });
  el('reset').addEventListener('click', () => {
    const version = input.actualState.version + timeline.final.landed.length + 1;
    stopPlayback();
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
  document.querySelectorAll('[data-view]').forEach(button =>
    button.addEventListener('click', () => viewScene(button.dataset.view)));
  el('loading-datum').textContent = '带面 ' + BED.toFixed(2) + ' m → 车台 ' + DECK.toFixed(2) + ' m';
  el('loading-lane').addEventListener('change', () => viewScene('loading'));
  viewScene('work', true);
} catch (error) {
  const loading = el('load-status');
  if (loading) loading.textContent = '三维场景启动失败。';
  report(error.message);
  document.querySelectorAll('main input, main button, main select').forEach(control => { control.disabled = true; });
}









/* Local Chinese guidance for the MIT-licensed Splarg game; gameplay stays upstream. */
(function () {
  'use strict';
  var phrases = {
    'CONTINUE YOUR SHIFT': '继续上次班次',
    'FIVE-MINUTE RUSH →': '限时搬运挑战 →',
    'TAKE A DOCK SHIFT': '自由工作班次',
    'Your forklift, cargo and pay are where you left them.': '恢复上次的叉车位置、货物和班次进度。',
    "Straight into the driver's seat. Local routes, bonus targets and a medal to chase.": '直接驾驶叉车，在五分钟内完成取货、运送和入仓。',
    'Clock in, explore the harbour and work at your own pace. No rush timer.': '先到打卡点按空格开工，再按自己的节奏探索、接货和送货。',
    'DOCKLANDS SHIFT SIMULATOR': '港区叉车转运模拟器',
    'WELCOME TO THE DOCK': '欢迎来到港区',
    'SPACE at the green time clock starts your shift.': '走到绿色打卡点，按空格开始工作。',
    'Walk to your forklift and press F to get in.': '走近叉车，按 F 上车。',
    'Line up the front forks. Approach slowly, then raise E.': '让前货叉对准箱件，慢速接近，按 E 举起。',
    'Aim for the inner ring. Stop and lower Q to deliver.': '对准目标内圈，停车后按 Q 放下完成交付。',
    'Dispatch is bringing the next load. P opens the pause menu.': '调度正在安排下一单。按 P 可查看操作说明。',
    'Your shift saves automatically. P opens the controls.': '班次会自动保存。按 P 查看按键。',
    'BRAKE BEFORE GETTING OUT': '停车后再下车',
    'NO SAFE SPACE TO GET OUT': '附近没有可下车的空位',
    'FIVE MINUTES. MAKE THEM COUNT.': '五分钟搬运挑战开始',
    'E to lift · Q to deliver · SHIFT to brake': 'E 举升取货 · Q 降叉交付 · Shift 刹车',
    'SPACE at the clock to start your shift': '到打卡点按空格开始工作',
    'Press SPACE to clock in': '按空格打卡开工',
    'Press F to enter forklift': '按 F 驾驶叉车',
    'Press SPACE to sleep or clock in first': '先去打卡开工，或按空格休息',
    'Brake before getting out': '停车后再下车',
    'Lower forks [Q], then raise [E] to collect': '先按 Q 降叉，再按 E 举起取货',
    'Forks aligned · slow down and raise [E] to lift': '货叉已对准，减速后按 E 举起',
    'Stop, then lower [Q]': '停车后按 Q 放下',
    'Not enough room to set down · back up a little': '放货空间不足，请稍微后退',
    'SET DOWN · RAISE [E] TO RELOAD': '已放下，按 E 可重新取货',
    'SHIFT RESUMED · CARGO AND PAY RESTORED': '已恢复班次、货物和收入',
    'FORKLIFT RECOVERED': '叉车已复位',
    'Any carried crate is back at its pickup point': '所载箱件已回到取货点',
    'END SHIFT & BANK PAY': '结束班次并结算',
    'RECOVER FORKLIFT': '复位叉车',
    'BACK TO MENU': '返回主菜单',
    'FORKLIFT UPGRADES': '叉车升级',
    'FIRST PERSON': '第一人称',
    'First Person': '第一人称',
    'Rotate view': '旋转视角',
    'Raise / Lower forks': '举升 / 降低货叉',
    'Mount forklift': '上车 / 下车',
    'Move / Steer': '移动 / 转向',
    'Zoom out / in': '缩小 / 放大',
    'Toggle map': '切换地图',
    'SHIFT COMPLETE': '班次完成',
    'FORKS EMPTY': '货叉空载',
    'CARGO ON BOARD': '已载货',
    'HIGH LOAD: SLOWER': '高位载货：限速',
    'FRAGILE · INTACT': '易损货物：完好',
    'FRAGILE · BUMPED': '易损货物：发生碰撞',
    'LORRY ARRIVING': '货车即将到达',
    'PERFECT ZONE': '精准落位区',
    'DELIVERY ZONE': '可交付区域',
    'PERFECT DROP': '精准落位',
    'GOOD DROP': '良好落位',
    'JOB COMPLETE': '本单完成',
    'OFF DUTY': '尚未开工',
    'ON SHIFT': '工作中',
    'CLOCK IN': '打卡点',
    'NEXT JOB': '等待下一单',
    'FORKLIFT': '叉车',
    'PICKUP': '取货点',
    'PAUSED': '已暂停',
    'RESUME': '继续游戏',
    'FULLSCREEN': '全屏',
    'CONTINUE': '继续',
    'DELIVERED': '已交付',
    'DISPATCH': '调度',
    'Carrying →': '正在搬运 →',
    'Saving is unavailable in this browser. Keep this tab open to retain this session.': '当前无法保存，请保持页面打开。',
    'Lorry → Warehouses': '货车 → 仓库',
    'Warehouse → Lorry': '仓库 → 货车'
  };
  var entries = Object.entries(phrases).sort(function (a, b) { return b[0].length - a[0].length; });
  function translate(text) {
    if (!text || !/[A-Za-z]/.test(text)) return text;
    entries.forEach(function (p) { text = text.split(p[0]).join(p[1]); });
    return text.replace(/\bFORKS ([\d.]+)m/g, '货叉高度 $1m')
      .replace(/\bBOXES: (\d+)/g, '已交付：$1 件')
      .replace(/\bDAY (\d+)/g, '第 $1 天')
      .replace(/\bJob #(\d+): /g, '第 $1 单：')
      .replace(/\bJOB (\d+)/g, '第 $1 单')
      .replace(/\bBANK: /g, '累计收入：')
      .replace(/\bTODAY: /g, '本班收入：');
  }
  globalThis.ForkliftGuide = { translate: translate };
  if (typeof document === 'undefined') return;

  document.querySelector('#titleScreen h1').innerHTML = '叉车转运<br>模拟体验';
  document.querySelector('.title-badge').textContent = '本地试玩底座 · 原作 v1.41';
  document.querySelector('.subtitle').textContent = '取货 · 运送 · 入仓 · 落位';
  document.querySelector('#titleScreen .foot').textContent = '原作 Splarg · I Don’t Give A Forklift · MIT许可；本版提供离线依赖与中文引导';
  document.querySelector('#titleScreen .controls').innerHTML = 'WASD / 方向键：驾驶与转向　E / Q：举升与降叉　Shift：刹车<br>对准箱件后按 E 取货；开到目标圈，停车后按 Q 落位。<br>F：上车 / 下车　空格：互动与打卡　P / Esc：暂停及按键说明<br>V：第一人称　R：旋转视角　Z / X：缩放　Tab：地图<br>建议电脑键盘操作；原有手柄操作保留。';
  document.querySelector('#saveNote').textContent = '驾驶页体验取送货；开放叠放页可自由摆放、评分，并导入算法方案。';
  document.querySelector('#helpStrip').textContent = 'WASD 驾驶 · E/Q 升降货叉 · Shift 刹车 · F 上下车 · 空格互动 · P 暂停';
  document.querySelector('#mapKey').textContent = '▲ 当前位置 · □ 箱件 · ◎ 目标 · Tab 切换地图';
  document.querySelector('#loadError h2').textContent = '游戏未能启动';
  document.querySelector('#loadErrorText').textContent = '请完整解压文件包并使用启动文件打开。';
  document.querySelector('#loadError button').textContent = '重新加载';

  var style = document.createElement('style');
  style.textContent = 'body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}#titleScreen h1{font-family:inherit;letter-spacing:5px;line-height:1.2}.mode-button{font-family:inherit}.mode-button small,#titleScreen .controls{font-family:inherit;line-height:1.85}#titleScreen .foot{max-width:650px;line-height:1.7}#ui,#missionPanel,#driveHUD,#pausePanel,#summaryScreen>div,#shopScreen>div{font-family:inherit!important}';
  document.head.appendChild(style);
  var ids = ['titleScreen', 'pauseScreen', 'summaryScreen', 'ui', 'missionPanel', 'driveHUD', 'navDist', 'prompt', 'bonusPopup', 'shopScreen', 'dayBanner'];
  function translateNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      var result = translate(node.nodeValue);
      if (result !== node.nodeValue) node.nodeValue = result;
    } else if (node.nodeType === Node.ELEMENT_NODE && !/^(CANVAS|SCRIPT|STYLE)$/.test(node.tagName)) {
      Array.from(node.childNodes).forEach(translateNode);
    }
  }
  ids.forEach(function (id) {
    var el = document.getElementById(id);
    translateNode(el);
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        if (r.type === 'characterData') translateNode(r.target);
        else Array.from(r.addedNodes).forEach(translateNode);
      });
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
})();

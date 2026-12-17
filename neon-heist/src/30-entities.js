/* ============================================================
   实体工厂：玩家、行人、警员、路线采样、WebAudio 合成音效
   （全部用代码生成，不加载任何外部资源）
   ============================================================ */

const view = { w: 1280, h: 720, dpr: 1 };
const cam = { x: 1000, y: 1000, zoom: 1.15 };

const game = {
  state: 'menu',            // menu | playing | paused | over
  time: 0,                  // 本局模拟时间（暂停时不走）
  animTime: 0,              // 环境动画时间（霓虹呼吸、警灯闪烁、菜单镜头）
  player: null,
  npcs: [],
  cops: [],
  particles: [],
  cash: 0,
  shownCash: 0,
  robs: 0,
  stars: 0,
  maxStars: 0,
  attackCd: 0,
  hideTimer: 0,
  inHideout: false,
  activeHideout: null,
  promptTarget: null,
  promptEmpty: null,
  promptKey: '',
  nextCopId: 1,
  nextNpcId: 1,
  policeRespawn: 0,
  shake: 0,
  shakeMag: 0,
  danger: 0,
  flowPlayerKey: '',
  muted: false,
  arrestingCop: null,
  // ---- 2.0 车辆状态 ----
  cars: [],                // 可驾驶的民用车辆（动态实体）
  policeCars: [],          // 警车（独立 AI，和步行 cops 分开管理）
  nextVehicleId: 1,
  drivingCarId: null,      // 玩家正在驾驶的车辆 id；null = 步行
  promptCar: null,         // 当前提示可上的车辆
  driveWarn: '',           // 驾驶 HUD 的临时警告，例如“车速太快”
  driveWarnUntil: 0,
  driveState: '驻车',
  sirenCar: null,          // 当前用于警笛声道的最近警车
  // ---- 3.0 车辆犯罪互动 ----
  carRobs: 0,              // 本局车内抢劫成功次数（与总得手数 game.robs 分开统计）
  carRobEval: null,        // 当前驾驶状态下最近一次车窗抢劫评估（HUD / 调试共用）
  carRobMsg: null,         // 驾驶 HUD 的临时抢劫反馈 {text, kind, until}
  lastCarRob: null,        // 最近一次车内抢劫结果（调试 / 回归测试用）
};

/* ---------------- 路线（折线）采样 ---------------- */
function makeRoute(points, closed = true) {
  const pts = points.map(p => Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });
  const cum = [0];
  let total = 0;
  const segCount = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cum.push(total);
  }
  return { points: pts, closed, cum, total, segCount };
}
function sampleRoute(route, s) {
  let d = route.closed ? ((s % route.total) + route.total) % route.total : clamp(s, 0, route.total);
  let i = 0;
  while (i < route.segCount - 1 && route.cum[i + 1] < d) i++;
  const a = route.points[i], b = route.points[(i + 1) % route.points.length];
  const segLen = route.cum[i + 1] - route.cum[i];
  const t = segLen > 0 ? (d - route.cum[i]) / segLen : 0;
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: Math.atan2(b.y - a.y, b.x - a.x) };
}
function wrapRouteS(s, route) {
  return ((s % route.total) + route.total) % route.total;
}

/* 行人环走的街区：内圈 3×3 个街区（它们的四周都是主干道） */
const RING_BLOCKS = [[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3]];
/* 3.1：y=350 与 x=1610 拓宽后，街区块的数学边界缩小了。行人的环线故意冻结在 3.0 的街区外沿，
   不去跟随新边界 —— 这样 18 个路人的路线与相对街景的位置保持和以前一样（仍然在路缘外 16px）。 */
const NPC_ROUTE_RANGES = [[0, 298], [402, 718], [822, 1138], [1242, 1558], [1662, 2000]];
const NPC_ROUTES = RING_BLOCKS.map(([r, c]) => {
  const x0 = NPC_ROUTE_RANGES[c][0], x1 = NPC_ROUTE_RANGES[c][1];
  const y0 = NPC_ROUTE_RANGES[r][0], y1 = NPC_ROUTE_RANGES[r][1];
  const off = 16; // 贴着街区外沿、在道路最边上走（像人在路边溜达）
  return makeRoute([[x0 - off, y0 - off], [x1 + off, y0 - off], [x1 + off, y1 + off], [x0 - off, y1 + off]], true);
});

/* 0 星时巡逻警的固定大环线（全部位于道路中心线） */
const PATROL_ROUTES = [
  makeRoute([[770, 1190], [1610, 1190], [1610, 1610], [770, 1610]], true),
  makeRoute([[1190, 770], [1610, 770], [1610, 1190], [1190, 1190]], true),
];

/* ---------------- 玩家 / 行人工厂 ---------------- */
function makePlayer() {
  return {
    x: PLAYER_START.x, y: PLAYER_START.y, vx: 0, vy: 0, angle: 0,
    walkPhase: 0, moving: false, attackAnim: 0, dustTimer: 0,
    look: PLAYER_LOOK, scale: 1.22, radius: PLAYER_RADIUS,
  };
}

function randomWallet() {
  return 20 + Math.floor(Math.random() * 25) * 5; // $20 ~ $140，逢五
}

function buildNpc(rng, routeIndex, s, dir, speedOverride) {
  const route = NPC_ROUTES[routeIndex];
  const hat = rng() < 0.36;
  const look = {
    body: NPC_CLOTHES[Math.floor(rng() * NPC_CLOTHES.length)],
    bodyDark: '#2a2c40',
    skin: NPC_SKIN[Math.floor(rng() * NPC_SKIN.length)],
    hair: NPC_HAIR[Math.floor(rng() * NPC_HAIR.length)],
    hat,
    hatColor: hat ? NPC_HATS[Math.floor(rng() * NPC_HATS.length)] : null,
    pack: rng() < 0.28,
    packColor: rng() < 0.5 ? '#3a4763' : '#6a4b56',
    stripe: rng() < 0.35,
    badge: false,
  };
  const p = sampleRoute(route, s);
  const speed = speedOverride || (46 + Math.floor(rng() * 25));
  const dirAngle = dir > 0 ? p.angle : p.angle + Math.PI;
  const n = {
    id: 0, routeIndex, route, s: wrapRouteS(s, route), dir, speed,
    x: p.x, y: p.y, angle: dirAngle, moving: true, walkPhase: rng() * TAU,
    look, scale: 0.96 + rng() * 0.18,
    money: randomWallet(), refill: 0, panic: 0, bubble: 0, bubbleType: '',
    // 3.0：记录被抢来源与时间；debugAnchor 仅由自动化调试接口设置，正常游玩始终为 null
    lastRobbedAt: -1, lastRobbedBy: null, debugAnchor: null,
  };
  return n;
}

function createNpcs() {
  const rng = mulberry32(0x0BADC0DE);
  const npcs = [];
  for (let ri = 0; ri < NPC_ROUTES.length; ri++) {
    const route = NPC_ROUTES[ri];
    for (let k = 0; k < 2; k++) {
      let s, dir, speed = 0;
      if (ri === 0 && k === 0) {
        // 开局站在玩家右上方的路边，让玩家一上来就看见「可以抢」的提示
        s = 348 + 348 + (734 - 605);
        dir = 1;
        speed = 46;
      } else if (ri === 0 && k === 1) {
        s = (348 + 348 + (734 - 605) + route.total * 0.46);
        dir = -1;
      } else {
        s = ((ri * 0.371 + k * 0.507 + rng() * 0.13) % 1) * route.total;
        dir = rng() < 0.5 ? 1 : -1;
      }
      const npc = buildNpc(rng, ri, s, dir, speed || undefined);
      npc.id = game.nextNpcId++;
      npcs.push(npc);
    }
  }
  return npcs;
}

/* ---------------- 2.0 车辆工厂 ----------------
   六辆可驾驶车的位置都经过挑选：
     - 落日橘：升级后的原车库待修车（街区内部的可达庭院，从南侧开口可开回马路）
     - 其余五辆停在远离 NPC 人行线的道路外侧车道，且不压到 16 个路口的中心线导航路径
   x/y 是车辆旋转中心，angle 是车头朝向（0 = 向右 / 东）。 */
const DRIVABLE_CAR_SPAWNS = [
  { type: 'sedan',  name: '落日橘', color: '#e86b58', accent: '#ffe0c8', stripe: '#fff1df', x: 548,  y: 1062,   angle: Math.PI / 2 },
  { type: 'sports', name: '午夜紫', color: '#7656e8', accent: '#e6d9ff', stripe: '#f5eeff', x: 190,  y: 804,    angle: 0 },
  { type: 'van',    name: '薄荷糖', color: '#8ed8c8', accent: '#f2fff8', stripe: '#ffffff', x: 620,  y: 1644.5, angle: 0 },
  { type: 'sports', name: '极光青', color: '#26bfc9', accent: '#deffff', stripe: '#ffffff', x: 606,  y: 314,    angle: Math.PI },
  { type: 'sedan',  name: '雾港蓝', color: '#4c84d9', accent: '#cfe2ff', stripe: '#eaf1ff', x: 1642, y: 1786,   angle: -Math.PI / 2 },
  { type: 'van',    name: '琥珀黄', color: '#e3a63e', accent: '#fff2c4', stripe: '#fff7d9', x: 317,  y: 1460,   angle: Math.PI / 2 },
];

function createVehicleBase(id, spec, opts) {
  return {
    id, kind: opts.kind || 'civilian', type: spec.key, spec,
    name: opts.name || spec.label, color: opts.color || '#e86b58', accent: opts.accent || '#ffe0c8',
    stripe: opts.stripe || '#ffffff',
    x: opts.x, y: opts.y, angle: opts.angle || 0, vx: 0, vy: 0, speed: 0, forwardSpeed: 0,
    maxSpeed: opts.maxSpeed || spec.maxSpeed,
    steerAngle: 0, steerInput: 0, throttle: 0, handbrake: false,
    driver: null, occupied: false,
    wheelSpin: 0, lean: 0, collisionCd: 0, hitCd: 0, scrapeCd: 0, smokeTimer: 0,
    lastImpact: 0, blocked: false, driftTimer: 0, lateralSpeed: 0, yawRate: 0,
    prevHandbrake: false, accelSoundCd: 0, lastBlocker: null, exhaustTimer: 0,
    // 3.0：车窗抢劫的伸手动画（robSide：+1 右侧 / -1 左侧 / 0 无）
    robAnim: 0, robSide: 0,
    seed: (id * 1.37 + (opts.x || 0) * 0.013) % TAU,
  };
}

/** 每局开始时生成所有可驾驶车辆（重置车辆 = 全新对象，绝不残留上一局状态） */
function createCars() {
  return DRIVABLE_CAR_SPAWNS.map(spawn => {
    const spec = VEHICLE_TYPES[spawn.type];
    return createVehicleBase(game.nextVehicleId++, spec, {
      kind: 'civilian', name: spawn.name, color: spawn.color, accent: spawn.accent, stripe: spawn.stripe,
      x: spawn.x, y: spawn.y, angle: spawn.angle,
    });
  });
}

/** 警车基础实体；由 40-logic.js 的 spawnPoliceCar 摆到路网节点上并规划路线 */
function createPoliceCarBase(x, y, angle, maxSpeed) {
  const spec = VEHICLE_TYPES.police;
  const car = createVehicleBase(game.nextVehicleId++, spec, {
    kind: 'police', name: '巡逻警车', color: '#2d4a98', accent: '#eef4ff', stripe: '#ffffff',
    x, y, angle, maxSpeed,
  });
  car.driver = 'ai';
  car.status = 'chase';
  car.fade = 1; car.retreatT = 0;
  car.path = []; car.targetNode = -1; car.direct = false;
  car.navTimer = 0; car.stuckT = 0; car.recoveryT = 0; car.reverseTimer = 0; car.lastNodeReached = -1;
  car.aggro = 1;
  return car;
}

/* ---------------- 警员工厂 ---------------- */
function createCop(x, y, status, extras = {}) {
  const seed = (x * 0.0137 + y * 0.0271 + game.nextCopId * 1.71) % TAU;
  const cop = {
    id: game.nextCopId++,
    x, y, angle: extras.angle ?? 0, status,
    tx: null, ty: null, direct: false, stuckT: 0,
    route: extras.route || null, s: extras.s || 0, dir: extras.dir || 1,
    fade: 1, retreatT: 0,
    speedMul: 0.96 + ((game.nextCopId * 7) % 5) * 0.02,
    seed, look: COP_LOOK, scale: 1.16, walkPhase: (game.nextCopId * 1.9) % TAU,
  };
  if (cop.route) {
    const p = sampleRoute(cop.route, cop.s);
    cop.x = p.x; cop.y = p.y; cop.angle = cop.dir > 0 ? p.angle : p.angle + Math.PI;
  }
  return cop;
}

/* 候选刷警点：沿八条主干道中心线、离路口一段距离处取点，方便让追兵从远处赶来 */
const SPAWN_POINTS = (() => {
  const pts = [];
  for (const rx of ROADS) {
    for (let y = 70; y <= 1930; y += 62) {
      let nearCross = false;
      for (const ry of ROADS) if (Math.abs(y - ry) < 100) nearCross = true;
      if (nearCross) continue;
      pts.push({ x: rx, y });
    }
  }
  for (const ry of ROADS) {
    for (let x = 70; x <= 1930; x += 62) {
      let nearCross = false;
      for (const rx of ROADS) if (Math.abs(x - rx) < 100) nearCross = true;
      if (nearCross) continue;
      pts.push({ x, y: ry });
    }
  }
  return pts.filter(p => !hitsObstacle(p.x, p.y, 16));
})();

const PATROL_SPAWN_FRACTIONS = [0.05, 0.42, 0.74, 0.91];

function spawnChaser() {
  const p = game.player;
  let candidates = [];
  for (const q of SPAWN_POINTS) {
    const d2 = dist2(q.x, q.y, p.x, p.y);
    // 3.0：增援从更远的街区赶来（≥680px），给刚得手的玩家留出反应/逃进藏身处的时间，避免刚作案就被贴脸逮捕
    if (d2 < 680 * 680) continue;
    let crowded = false;
    for (const c of game.cops) {
      if (c.status !== 'retreat' && dist2(q.x, q.y, c.x, c.y) < 46 * 46) { crowded = true; break; }
    }
    if (crowded) continue;
    candidates.push({ q, d2 });
  }
  if (candidates.length === 0) {
    // 玩家把警力引到地图中间时退而求其次：选离得最远的候选点
    let far = SPAWN_POINTS[0], farD = -1;
    for (const q of SPAWN_POINTS) {
      const d = dist2(q.x, q.y, p.x, p.y);
      if (d > farD) { farD = d; far = q; }
    }
    candidates.push({ q: far, d2: farD });
  }
  const pick = candidates[Math.floor(Math.random() * candidates.length)].q;
  const ang = Math.atan2(p.y - pick.y, p.x - pick.x) + (Math.random() - 0.5) * 0.8;
  const cop = createCop(pick.x, pick.y, 'chase', { angle: ang });
  // 增援落点的小红蓝闪光
  spawnSpawnRing(pick.x, pick.y);
  return cop;
}

function spawnPatrol(index) {
  const route = PATROL_ROUTES[index % PATROL_ROUTES.length];
  const p = game.player;
  let bestS = 0, bestD = -1;
  for (const f of PATROL_SPAWN_FRACTIONS) {
    const s = f * route.total;
    const sp = sampleRoute(route, s);
    const d = dist2(sp.x, sp.y, p.x, p.y);
    if (d > bestD) { bestD = d; bestS = s; }
  }
  return createCop(0, 0, 'patrol', { route, s: bestS, dir: index % 2 === 0 ? 1 : -1 });
}

/* ---------------- WebAudio 轻量合成音效（无外部音频） ----------------
   v1 的事件音都是临时建振荡器、播完即弃。
   v2.0 的「引擎声」和「警笛声」是持续音，各只创建一组常驻节点（引擎 1 次 + 警笛 1 次），
   之后每帧只 setTargetAtTime 改频率/音量，不再新建节点、不用 setInterval。
   所有入口都先检查 muted；静音时持续音立即归零，新事件音直接跳过。 */
const Sound = (() => {
  let ac = null;
  let muted = false;
  let engineNodes = null;
  let sirenNodes = null;
  const debug = {
    muted: false, loopsCreated: 0, mutedSkipped: 0,
    engineActive: false, engineGain: 0, engineHz: 52,
    sirenActive: false, sirenGain: 0,
    events: { ui: 0, start: 0, enterCar: 0, exitCar: 0, engineStart: 0, accelerate: 0, collision: 0, handbrake: 0, deny: 0 },
  };

  function ensure() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    } catch (err) {
      ac = null;
    }
    return ac;
  }

  function tone(freq, opts = {}) {
    if (muted) { debug.mutedSkipped++; return; }
    const a = ensure();
    if (!a) return;
    try {
      const { end = freq, dur = 0.12, type = 'sine', vol = 0.05, delay = 0 } = opts;
      const t0 = a.currentTime + delay;
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (end !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.018, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain); gain.connect(a.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.04);
    } catch (err) { /* 音效失败不影响游戏 */ }
  }

  function markEvent(name) {
    if (muted) { debug.mutedSkipped++; return false; }
    debug.events[name] = (debug.events[name] || 0) + 1;
    return true;
  }

  /** 引擎常驻节点组：主锯齿波 + 低八度三角波 → 低通 → 主增益。只在第一次需要发声时创建 */
  function initEngine(a) {
    if (engineNodes || !a) return;
    try {
      const osc = a.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 52;
      const sub = a.createOscillator(); sub.type = 'triangle'; sub.frequency.value = 26;
      const filter = a.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 280; filter.Q.value = 0.8;
      const subGain = a.createGain(); subGain.gain.value = 0.55;
      const gain = a.createGain(); gain.gain.value = 0;
      osc.connect(filter); sub.connect(subGain); subGain.connect(filter); filter.connect(gain); gain.connect(a.destination);
      osc.start(); sub.start();
      engineNodes = { osc, sub, filter, gain };
      debug.loopsCreated++;
    } catch (err) { engineNodes = null; }
  }

  /** 警笛常驻节点组：一个低频 LFO 调制一个锯齿/方波载波（单组节点，不按警车数量复制） */
  function initSiren(a) {
    if (sirenNodes || !a) return;
    try {
      const osc = a.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 760;
      const lfo = a.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 1.6;
      const lfoGain = a.createGain(); lfoGain.gain.value = 250;
      const filter = a.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 1700;
      const gain = a.createGain(); gain.gain.value = 0;
      lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
      osc.connect(filter); filter.connect(gain); gain.connect(a.destination);
      osc.start(); lfo.start();
      sirenNodes = { osc, lfo, filter, gain };
      debug.loopsCreated++;
    } catch (err) { sirenNodes = null; }
  }

  /** 每帧调用：rpm 0..1（由车速/档位算出），load 0..1（油门开度），active=是否在驾驶 */
  function updateEngine(rpm, load, active) {
    rpm = Number.isFinite(rpm) ? clamp(rpm, 0, 1) : 0;
    load = Number.isFinite(load) ? clamp(load, 0, 1) : 0;
    const audible = !!active && !muted;
    debug.engineActive = audible;
    debug.engineHz = 52 + rpm * 112 + load * 10;
    const gainTarget = audible ? clamp(0.018 + rpm * 0.022 + load * 0.008, 0.015, 0.05) : 0;
    debug.engineGain = gainTarget;
    if (audible) { const a = ensure(); if (a) initEngine(a); }
    if (!ac || !engineNodes) return;
    try {
      const t = ac.currentTime;
      engineNodes.gain.gain.setTargetAtTime(gainTarget, t, audible ? 0.08 : 0.02);
      engineNodes.osc.frequency.setTargetAtTime(debug.engineHz, t, 0.055);
      engineNodes.sub.frequency.setTargetAtTime(debug.engineHz * 0.5, t, 0.055);
      engineNodes.filter.frequency.setTargetAtTime(240 + rpm * 1150 + load * 180, t, 0.08);
    } catch (err) { /* 忽略 */ }
  }

  /** 每帧调用：active=场上有活动警车，intensity 0..1（越近越响、闪得越快） */
  function updateSiren(active, intensity = 0) {
    intensity = Number.isFinite(intensity) ? clamp(intensity, 0, 1) : 0;
    const audible = !!active && !muted;
    debug.sirenActive = audible;
    const gainTarget = audible ? clamp(0.007 + intensity * 0.017, 0.007, 0.024) : 0;
    debug.sirenGain = gainTarget;
    if (audible) { const a = ensure(); if (a) initSiren(a); }
    if (!ac || !sirenNodes) return;
    try {
      const t = ac.currentTime;
      sirenNodes.gain.gain.setTargetAtTime(gainTarget, t, audible ? 0.12 : 0.04);
      sirenNodes.lfo.frequency.setTargetAtTime(1.25 + intensity * 0.65, t, 0.1);
    } catch (err) { /* 忽略 */ }
  }

  /** 暂停/被捕/重开/静音时立即收起两条持续音，避免暂停或结算时还在响 */
  function silenceLoops() {
    debug.engineGain = 0; debug.sirenGain = 0;
    debug.engineActive = false; debug.sirenActive = false;
    if (!ac) return;
    try {
      const t = ac.currentTime;
      if (engineNodes) { engineNodes.gain.gain.cancelScheduledValues(t); engineNodes.gain.gain.setValueAtTime(0, t); }
      if (sirenNodes) { sirenNodes.gain.gain.cancelScheduledValues(t); sirenNodes.gain.gain.setValueAtTime(0, t); }
    } catch (err) { /* 忽略 */ }
  }

  return {
    ensure,
    setMuted(v) {
      muted = !!v; debug.muted = muted;
      if (muted) silenceLoops();
      else ensure();
    },
    isMuted() { return muted; },
    updateEngine, updateSiren, silenceLoops,
    getState() {
      return {
        muted, contextState: ac ? ac.state : 'none', loopsCreated: debug.loopsCreated,
        mutedSkipped: debug.mutedSkipped,
        engineActive: debug.engineActive, engineGain: debug.engineGain, engineHz: +debug.engineHz.toFixed(2),
        sirenActive: debug.sirenActive, sirenGain: debug.sirenGain,
        events: { ...debug.events },
      };
    },
    ui() { if (!markEvent('ui')) return; tone(720, { end: 920, dur: 0.07, type: 'triangle', vol: 0.035 }); },
    start() {
      if (!markEvent('start')) return;
      tone(392, { dur: 0.1, type: 'triangle', vol: 0.045 });
      tone(523.25, { dur: 0.12, type: 'triangle', vol: 0.045, delay: 0.08 });
      tone(783.99, { dur: 0.16, type: 'triangle', vol: 0.04, delay: 0.16 });
    },
    loot() {
      tone(660, { end: 920, dur: 0.085, type: 'triangle', vol: 0.055 });
      tone(990, { end: 1320, dur: 0.12, type: 'triangle', vol: 0.042, delay: 0.065 });
    },
    swing() { tone(240, { end: 110, dur: 0.09, type: 'sine', vol: 0.032 }); },
    empty() { tone(250, { end: 170, dur: 0.11, type: 'sine', vol: 0.03 }); },
    starUp(level) {
      const base = 150 + level * 14;
      tone(base, { end: base * 1.5, dur: 0.14, type: 'sawtooth', vol: 0.026 });
      tone(560 + level * 38, { dur: 0.1, type: 'square', vol: 0.017, delay: 0.08 });
      tone(690 + level * 42, { dur: 0.13, type: 'square', vol: 0.014, delay: 0.17 });
    },
    starDown() {
      tone(760, { end: 540, dur: 0.14, type: 'sine', vol: 0.045 });
      tone(540, { end: 400, dur: 0.14, type: 'sine', vol: 0.032, delay: 0.11 });
    },
    escape() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { dur: 0.17, type: 'sine', vol: 0.046, delay: i * 0.085 }));
    },
    arrest() {
      [493.88, 392, 329.63, 246.94].forEach((f, i) => tone(f, { dur: 0.17, type: 'triangle', vol: 0.06, delay: i * 0.115 }));
      // 两短一长的警笛
      tone(650, { end: 960, dur: 0.24, type: 'sawtooth', vol: 0.022, delay: 0.06 });
      tone(960, { end: 650, dur: 0.24, type: 'sawtooth', vol: 0.022, delay: 0.32 });
      tone(650, { end: 960, dur: 0.24, type: 'sawtooth', vol: 0.02, delay: 0.58 });
    },
    // ---- 2.0 车辆事件音 ----
    enterCar() {
      if (!markEvent('enterCar')) return;
      tone(170, { end: 230, dur: 0.07, type: 'triangle', vol: 0.05 });
      tone(520, { dur: 0.055, type: 'square', vol: 0.018, delay: 0.085 });
    },
    exitCar() {
      if (!markEvent('exitCar')) return;
      tone(255, { end: 135, dur: 0.11, type: 'triangle', vol: 0.048 });
      tone(110, { dur: 0.07, type: 'sine', vol: 0.038, delay: 0.045 });
    },
    engineStart() {
      if (!markEvent('engineStart')) return;
      tone(86, { end: 148, dur: 0.16, type: 'sawtooth', vol: 0.04 });
      tone(148, { end: 206, dur: 0.18, type: 'sawtooth', vol: 0.035, delay: 0.14 });
      tone(120, { end: 72, dur: 0.2, type: 'triangle', vol: 0.034, delay: 0.31 });
    },
    accelerate() {
      if (!markEvent('accelerate')) return;
      tone(115, { end: 235, dur: 0.22, type: 'sawtooth', vol: 0.028 });
    },
    collision(strength = 1) {
      if (!markEvent('collision')) return;
      const k = clamp(strength, 0, 1.5);
      const vol = clamp(0.022 + k * 0.04, 0.02, 0.075);
      tone(118, { end: 48, dur: 0.13, type: 'triangle', vol });
      tone(70, { end: 40, dur: 0.17, type: 'square', vol: vol * 0.55, delay: 0.012 });
    },
    handbrake() {
      if (!markEvent('handbrake')) return;
      tone(900, { end: 510, dur: 0.22, type: 'sawtooth', vol: 0.026 });
      tone(1020, { end: 620, dur: 0.18, type: 'triangle', vol: 0.018, delay: 0.075 });
    },
    deny() {
      if (!markEvent('deny')) return;
      tone(190, { end: 150, dur: 0.12, type: 'square', vol: 0.03 });
    },
  };
})();

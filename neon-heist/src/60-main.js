/* ============================================================
   启动、主循环、按钮绑定、调试接口
   ============================================================ */

let lastFrame = 0;

function frame(now) {
  const raw = (now - lastFrame) / 1000;
  lastFrame = now;
  const dt = clamp(Number.isFinite(raw) ? raw : 0.016, 0, 0.04);

  if (game.state === 'playing') {
    game.animTime += dt;
    updateGame(dt);
  } else if (game.state === 'menu') {
    // 开始界面：镜头缓慢巡游城市，当作动态背景
    game.animTime += dt;
    cam.x = 1000 + Math.sin(game.animTime * 0.085) * 230;
    cam.y = 1000 + Math.cos(game.animTime * 0.067) * 170;
  } else if (game.state === 'over') {
    game.animTime += dt * 0.65;
  }
  if (game.shake > 0 && game.state !== 'paused') {
    game.shake = Math.max(0, game.shake - dt);
  }

  renderScene();
  if (game.state !== 'menu') drawMinimap();
  requestAnimationFrame(frame);
}

function bindEvents() {
  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp);

  // 切出窗口时松开所有按键并自动暂停，避免回消息时被警员偷偷抓走
  window.addEventListener('blur', () => {
    clearKeys();
    if (game.state === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearKeys();
      if (game.state === 'playing') pauseGame();
    }
  });

  window.addEventListener('resize', () => {
    resizeView();
  });

  dom.startBtn.addEventListener('click', () => {
    if (game.state === 'menu') { Sound.ensure(); startGame(); }
  });
  dom.resumeBtn.addEventListener('click', () => {
    resumeGame();
  });
  dom.restartFromPauseBtn.addEventListener('click', () => {
    Sound.ensure();
    restartGame();
  });
  dom.restartBtn.addEventListener('click', () => {
    if (game.state === 'over') { Sound.ensure(); restartGame(); }
  });
  dom.muteBtn.addEventListener('click', () => {
    Sound.ensure();
    toggleMute();
    dom.muteBtn.blur();
  });
  dom.stage.addEventListener('pointerdown', () => { Sound.ensure(); });
}

/* ---------------- 启动时自检：地图数据是否自洽 ---------------- */
function validateCity() {
  const issues = [];
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  for (let i = 0; i < buildings.length; i++) {
    const a = buildings[i];
    if (a.x < 0 || a.y < 0 || a.x + a.w > WORLD.w || a.y + a.h > WORLD.h) issues.push(`建筑越界: ${i}`);
    for (let j = i + 1; j < buildings.length; j++) {
      if (overlap(a, buildings[j])) issues.push(`建筑重叠: #${i}(${a.x},${a.y},${a.w},${a.h} ${a.label || a.kind}) 与 #${j}(${buildings[j].x},${buildings[j].y},${buildings[j].w},${buildings[j].h} ${buildings[j].label || buildings[j].kind})`);
    }
    for (const h of HIDEOUTS) {
      if (overlap(a, h)) issues.push(`建筑压到藏身处 ${h.name}: 建筑 ${i}`);
    }
  }
  // 3.1：任何建筑都不能压进道路（不管是老窄路还是新拓宽的 152px 宽路）；障碍集合必须与建筑一一对应
  const inRoad = (x, y) => ROADS.some(rx => Math.abs(x - rx) <= roadHalfX(rx)) || ROADS.some(ry => Math.abs(y - ry) <= roadHalfY(ry));
  for (let i = 0; i < buildings.length; i++) {
    const a = buildings[i];
    // 建筑是矩形且路是轴对齐带状：四条边/中心任一点进入道路带即判定压路（等价于矩形与路带有正面积交叠）
    const xs = [a.x + 0.5, a.x + a.w - 0.5], ys = [a.y + 0.5, a.y + a.h - 0.5];
    let onRoad = false;
    for (const x of xs) for (const y of ys) if (inRoad(x, y)) onRoad = true;
    for (const rx of ROADS) { if (a.x < rx + roadHalfX(rx) && a.x + a.w > rx - roadHalfX(rx)) onRoad = true; }
    for (const ry of ROADS) { if (a.y < ry + roadHalfY(ry) && a.y + a.h > ry - roadHalfY(ry)) onRoad = true; }
    if (onRoad) issues.push(`建筑压到车道: #${i} ${a.label || a.kind} (${a.x},${a.y},${a.w},${a.h})`);
  }
  if (OBSTACLES.length !== buildings.length) issues.push('碰撞障碍集合与建筑数量不一致');
  // 3.1：开放驾驶空间的自检 —— 在界内、不与建筑/藏身处重叠、至少一边直接贴着宽路（确保真的能开进去）
  for (const yrd of DRIVE_YARDS) {
    if (yrd.x < 0 || yrd.y < 0 || yrd.x + yrd.w > WORLD.w || yrd.y + yrd.h > WORLD.h) issues.push(`驾驶空间越界: ${yrd.name}`);
    if (!(yrd.w >= 250 && yrd.h >= 190)) issues.push(`驾驶空间过小: ${yrd.name} ${yrd.w}x${yrd.h}`);
    for (let i = 0; i < buildings.length; i++) if (overlap(yrd, buildings[i])) issues.push(`驾驶空间里有建筑: ${yrd.name} 与 #${i} ${buildings[i].label || buildings[i].kind}`);
    for (const h of HIDEOUTS) if (overlap(yrd, h)) issues.push(`驾驶空间压到藏身处: ${yrd.name} 与 ${h.name}`);
    const touchesVerticalWide = Math.abs(yrd.x - (1610 + roadHalfX(1610))) < 0.01 || Math.abs(yrd.x + yrd.w - (1610 - roadHalfX(1610))) < 0.01;
    const touchesHorizontalWide = Math.abs(yrd.y - (350 + roadHalfY(350))) < 0.01 || Math.abs(yrd.y + yrd.h - (350 - roadHalfY(350))) < 0.01;
    if (!touchesVerticalWide && !touchesHorizontalWide) issues.push(`驾驶空间没有直接连通宽路: ${yrd.name}`);
  }
  // 3.1：路网所有节点与路段中线必须容得下一辆警车（极速追捕路线不被新建筑/车道裁切影响）
  const policeSpec = VEHICLE_TYPES.police;
  for (let i = 0; i < ROAD_NODES.length; i++) {
    const n = ROAD_NODES[i];
    for (let j = 0; j < ROAD_ADJ[i].length; j++) {
      const m = ROAD_NODES[ROAD_ADJ[i][j]];
      if (m.id <= n.id) continue;
      const ang = Math.atan2(m.y - n.y, m.x - n.x);
      const len = Math.hypot(m.x - n.x, m.y - n.y);
      const steps = Math.max(2, Math.ceil(len / 16));
      for (let s = 0; s <= steps; s++) {
        const x = n.x + (m.x - n.x) * s / steps, y = n.y + (m.y - n.y) * s / steps;
        if (vehicleHitsStatic({ x, y, angle: ang, spec: policeSpec }, x, y, ang)) { issues.push(`路网边被占用: 节点 ${n.id}-${m.id} 在 (${Math.round(x)},${Math.round(y)})`); break; }
      }
    }
  }
  if (hitsObstacle(PLAYER_START.x, PLAYER_START.y, PLAYER_RADIUS)) issues.push('玩家出生点被挡住');
  for (const r of NPC_ROUTES) {
    for (const p of r.points) {
      if (hitsObstacle(p.x, p.y, 14)) issues.push('行人路线点撞到障碍');
    }
    // 沿整条环线采样（3.1 建筑重排后防止“拐角能过、中段却穿楼”）
    for (let i = 0; i < r.points.length; i++) {
      const a = r.points[i], b = r.points[(i + 1) % r.points.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.ceil(len / 16);
      for (let s = 1; s < steps; s++) {
        const x = a.x + (b.x - a.x) * s / steps, y = a.y + (b.y - a.y) * s / steps;
        if (hitsObstacle(x, y, 14)) { issues.push('行人路线中段撞到障碍'); break; }
      }
    }
  }
  for (const r of PATROL_ROUTES) {
    for (const p of r.points) {
      if (hitsObstacle(p.x, p.y, 14)) issues.push('巡逻路线点撞到障碍');
    }
  }
  // 2.0：所有可驾驶车辆出生点必须合法，且彼此不重叠、不压建筑/藏身处、不出界
  for (let i = 0; i < DRIVABLE_CAR_SPAWNS.length; i++) {
    const s = DRIVABLE_CAR_SPAWNS[i];
    const spec = VEHICLE_TYPES[s.type];
    if (!spec) { issues.push(`车辆 ${s.name} 使用了未知车型 ${s.type}`); continue; }
    const box = { x: s.x, y: s.y, angle: s.angle, spec };
    if (vehicleHitsStatic(box, s.x, s.y, s.angle)) issues.push(`车辆出生点撞到建筑/藏身处/边界: ${s.name} (${s.x},${s.y})`);
    for (let j = 0; j < i; j++) {
      const t = DRIVABLE_CAR_SPAWNS[j];
      const ts = VEHICLE_TYPES[t.type];
      if (ts && obbHitsOBB(box, { x: t.x, y: t.y, angle: t.angle, spec: ts }, 4)) issues.push(`车辆出生点彼此重叠: ${s.name} 与 ${t.name}`);
    }
  }
  if (!Number.isFinite(CAR_PHYSICS_MAX_DT) || CAR_PHYSICS_MAX_DT <= 0) issues.push('车辆物理子步常量异常');
  return issues;
}

/* 调试/自动化测试接口：只读取快照与设置局面，不参与正常玩法 */
window.__NEON_HEIST__ = {
  get state() { return game.state; },
  get snapshot() {
    const p = game.player;
    const f = (car) => {
      const sp = Math.hypot(car.vx, car.vy);
      return {
        id: car.id, kind: car.kind, type: car.type, name: car.name, specLabel: car.spec.label,
        x: +car.x.toFixed(2), y: +car.y.toFixed(2), angle: +car.angle.toFixed(4),
        vx: +car.vx.toFixed(2), vy: +car.vy.toFixed(2),
        speed: +sp.toFixed(2), forwardSpeed: +car.forwardSpeed.toFixed(2), lateralSpeed: +car.lateralSpeed.toFixed(2),
        speedKmh: vehicleSpeedKmh(sp), maxSpeed: car.maxSpeed,
        steerAngle: +car.steerAngle.toFixed(4), throttle: car.throttle, handbrake: !!car.handbrake, braking: !!car.braking,
        occupied: !!car.driver, driver: car.driver, status: car.status || null, fade: car.fade === undefined ? 1 : +car.fade.toFixed(2),
        path: Array.isArray(car.path) ? [...car.path] : undefined, direct: !!car.direct, blocked: !!car.blocked,
        targetNode: car.targetNode === undefined ? undefined : car.targetNode,
      };
    };
    const drivingCar = getDrivingCar();
    return {
      state: game.state,
      time: +game.time.toFixed(2),
      cash: game.cash,
      shownCash: Math.round(game.shownCash),
      robs: game.robs,
      stars: game.stars,
      maxStars: game.maxStars,
      inHideout: game.inHideout,
      hideout: game.activeHideout ? game.activeHideout.name : null,
      hideTimer: +game.hideTimer.toFixed(3),
      player: p ? { x: +p.x.toFixed(1), y: +p.y.toFixed(1), angle: +p.angle.toFixed(3), vx: +p.vx.toFixed(1), vy: +p.vy.toFixed(1), attackAnim: +p.attackAnim.toFixed(3) } : null,
      cops: game.cops.map(c => ({ id: c.id, x: +c.x.toFixed(1), y: +c.y.toFixed(1), angle: +c.angle.toFixed(3), status: c.status, fade: +c.fade.toFixed(2) })),
      npcs: game.npcs.map(n => ({
        id: n.id, x: +n.x.toFixed(1), y: +n.y.toFixed(1), money: n.money, refill: +n.refill.toFixed(1),
        panic: +n.panic.toFixed(2), bubble: +n.bubble.toFixed(2),
        lastRobbedBy: n.lastRobbedBy || null, lastRobbedAt: +n.lastRobbedAt.toFixed?.(2) ?? n.lastRobbedAt ?? -1,
        anchored: !!n.debugAnchor,
      })),
      camera: { x: +cam.x.toFixed(1), y: +cam.y.toFixed(1), zoom: +cam.zoom.toFixed(3) },
      muted: game.muted,
      attackCd: +game.attackCd.toFixed(3),
      // ---- 2.0 车辆扩展字段（不改变上面任何 v1 字段的名称和语义） ----
      drivingCarId: game.drivingCarId,
      driving: !!drivingCar,
      drivingCar: drivingCar ? f(drivingCar) : null,
      driveState: game.driveState,
      driveWarn: game.driveWarn && game.time < game.driveWarnUntil ? game.driveWarn : '',
      promptCarId: game.promptCar ? game.promptCar.id : null,
      cars: game.cars.map(f),
      policeCars: game.policeCars.map(f),
      arrestedByKind: game.arrestingCop ? (game.arrestingCop.kind === 'police' ? 'police_car' : 'foot') : null,
      // ---- 3.0 车辆犯罪扩展字段 ----
      carRobs: game.carRobs,
      lastCarRob: game.lastCarRob ? {
        ...game.lastCarRob,
        ...(game.lastCarRob.witnessIds ? { witnessIds: [...game.lastCarRob.witnessIds] } : {}),
        ...(game.lastCarRob.scaredIds ? { scaredIds: [...game.lastCarRob.scaredIds] } : {}),
      } : null,
      carRobMsg: game.carRobMsg && game.time < game.carRobMsg.until ? { text: game.carRobMsg.text, kind: game.carRobMsg.kind, until: +game.carRobMsg.until.toFixed(2) } : null,
      carRobState: game.carRobEval ? publicCarRobEval(game.carRobEval) : null,
    };
  },
  get city() {
    return {
      buildings: buildings.length, roads: ROADS.length, hideouts: HIDEOUTS.map(h => ({ ...h })), obstacles: OBSTACLES.length, blocks: blocks.length,
      vehicles: DRIVABLE_CAR_SPAWNS.length, vehicleTypes: Object.keys(VEHICLE_TYPES),
      roadNodes: ROAD_NODES.length, roadEdges: ROAD_ADJ.reduce((s, a) => s + a.length, 0) / 2,
      // ---- 3.1 驾驶空间扩展字段 ----
      roadWidths: { vertical: { ...ROAD_WIDTHS.vertical }, horizontal: { ...ROAD_WIDTHS.horizontal } },
      driveYards: DRIVE_YARDS.map(y => ({ ...y })),
    };
  },
  get audioState() { return Sound.getState(); },
  get minimapIcons() { return getMinimapIcons(); },
  /** 3.0 调试：当前车窗抢劫评估（含附近每个侧窗范围内 NPC 的相对位置/是否被挡/是否空钱包） */
  get vehicleCrime() { return publicCarRobEval(evaluateVehicleRobbery(getDrivingCar(), true)); },
  /** 3.0 调试：当前驾驶车辆速度（px/s 与 km/h）及抢劫速度上限 */
  get vehicleSpeed() {
    const car = getDrivingCar();
    if (!car) return null;
    const speed = Math.hypot(car.vx, car.vy);
    return {
      carId: car.id, speed: +speed.toFixed(2), speedKmh: vehicleSpeedKmh(speed), forwardSpeed: +car.forwardSpeed.toFixed(2),
      maxSpeed: car.maxSpeed, robberySpeedLimit: CAR_ROB_MAX_SPEED, lowEnoughToRob: speed <= CAR_ROB_MAX_SPEED + 1e-6,
    };
  },
  /** 3.0 调试：模拟按一次空格的车内抢劫（遵守真实冷却/速度/位置/遮挡规则，返回详细结果，不改写规则） */
  simulateCarRobbery() {
    if (game.state !== 'playing') return { attempted: false, success: false, reason: 'not_playing' };
    if (game.drivingCarId === null) return { attempted: false, success: false, reason: 'not_driving' };
    if (game.attackCd > 0) return { attempted: false, success: false, reason: 'cooldown', cooldown: +game.attackCd.toFixed(3) };
    tryAttack();
    const r = game.lastCarRob ? { ...game.lastCarRob } : { success: false, reason: 'unknown' };
    return { attempted: true, ...r };
  },
  /** 3.0 调试：查询指定 NPC 是否已被抢空 / 是否仍在冷却 / 最后一次被谁抢 */
  npcRobbed(id) {
    const n = game.npcs.find(v => v.id === id);
    if (!n) return null;
    return { id: n.id, money: n.money, refill: +n.refill.toFixed(2), robbed: n.money <= 0 && n.refill > 0, panic: +n.panic.toFixed(2), bubble: +n.bubble.toFixed(2), lastRobbedBy: n.lastRobbedBy || null, lastRobbedAt: +n.lastRobbedAt.toFixed?.(2) ?? n.lastRobbedAt ?? -1, x: +n.x.toFixed(1), y: +n.y.toFixed(1), anchored: !!n.debugAnchor };
  },
  /** 3.0 调试：把某个 NPC 临时固定在指定坐标（做隔墙/距离/侧窗判定的确定性测试；重开游戏即清除） */
  placeNpcAt(id, x, y, angle = 0) {
    const n = game.npcs.find(v => v.id === id);
    if (!n) return false;
    n.debugAnchor = { x, y, angle };
    n.x = x; n.y = y; if (Number.isFinite(angle)) n.angle = angle;
    n.moving = false; n.panic = 0; n.bubble = 0;
    return true;
  },
  /** 3.0 调试：解除 NPC 的调试固定，回到原街道环线继续走 */
  releaseNpc(id) {
    const n = game.npcs.find(v => v.id === id);
    if (!n) return false;
    n.debugAnchor = null;
    return true;
  },
  validateCity,
  /** 把整张静态城市缩成小图（dataURL），用于检查全城布局 */
  mapPreview(maxSize = 1400) {
    if (!worldCanvas) return null;
    const s = Math.min(1, maxSize / worldCanvas.width);
    const c = document.createElement('canvas');
    c.width = Math.round(worldCanvas.width * s); c.height = Math.round(worldCanvas.height * s);
    c.getContext('2d').drawImage(worldCanvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  },
  /** 调试查询：某个点按 r 半径是否撞到建筑/汽车 */
  blocked(x, y, r = 14) { return hitsObstacle(x, y, r); },
  /** 调试查询：当前流场在某格是否可行走、离玩家多少步 */
  flowAt(x, y) {
    const c = navCellOf(x, y); const i = c.gy * NAV_COLS + c.gx;
    return { walkable: !!navWalkable[i], dist: flowDist[i] };
  },
  start() { startGame(); },
  restart() { restartGame(); },
  pause() { pauseGame(); },
  resume() { resumeGame(); },
  attack() { return tryAttack(); },
  simulate(seconds, step = 1 / 60) { simulate(seconds, step); return this.snapshot; },
  teleport(x, y) {
    if (!game.player) return;
    // 调试传送优先作为「步行传送」：若正在驾驶，先把司机从车里摘出来再放到坐标上
    if (game.drivingCarId !== null) {
      const car = getDrivingCar();
      if (car) { car.driver = null; car.occupied = false; car.throttle = 0; car.handbrake = false; car.vx = 0; car.vy = 0; car.speed = 0; car.forwardSpeed = 0; }
      game.drivingCarId = null; game.driveState = '驻车';
      game.carRobEval = null; game.carRobMsg = null; game.promptTarget = null;
    }
    game.player.x = x; game.player.y = y; game.player.vx = 0; game.player.vy = 0;
    rebuildFlow(x, y); game.flowPlayerKey = navCellKey(x, y); snapCameraToPlayer();
  },
  setStars(n) {
    if (game.state !== 'playing') return;
    game.stars = clamp(Math.floor(n), 0, MAX_STARS);
    game.maxStars = Math.max(game.maxStars, game.stars);
    syncPolice();
  },
  // 测试用：把玩家放到指定 id 的路人旁边一个合法的、够得着的位置
  placeNearNpc(id) {
    const n = game.npcs.find(v => v.id === id);
    if (!n || !game.player) return false;
    for (const rad of [47, 56, 64]) {
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        const x = n.x + Math.cos(a) * rad, y = n.y + Math.sin(a) * rad;
        if (x < 30 || y < 30 || x > WORLD.w - 30 || y > WORLD.h - 30) continue;
        if (footPositionBlocked(x, y) || getHideoutAt(x, y)) continue;
        game.player.x = x; game.player.y = y; game.player.vx = 0; game.player.vy = 0;
        rebuildFlow(x, y); game.flowPlayerKey = navCellKey(x, y); snapCameraToPlayer();
        return true;
      }
    }
    return false;
  },

  /* ---------------- 2.0 车辆调试 / 自动化接口 ---------------- */
  /** 把步行玩家放到指定车辆旁边一个合法的下车落点（不自动上车）；id 可为数字或省略=第一辆空车 */
  placeNearCar(id, preferSide = 1) {
    if (!game.player || game.drivingCarId !== null) return false;
    const car = id === undefined ? game.cars.find(c => !c.driver) : game.cars.find(c => c.id === id);
    if (!car) return false;
    for (const side of [preferSide, -preferSide]) {
      const pt = getCarExitPoint(car, side);
      if (isVehicleExitSpotFree(car, pt.x, pt.y)) {
        game.player.x = pt.x; game.player.y = pt.y; game.player.vx = 0; game.player.vy = 0; game.player.angle = car.angle;
        rebuildFlow(pt.x, pt.y); game.flowPlayerKey = navCellKey(pt.x, pt.y); snapCameraToPlayer();
        return true;
      }
    }
    return false;
  },
  /** 调试：让玩家立刻上指定车（仍然检查车辆存在、空载和距离；配合 placeNearCar 或真实 E 键使用） */
  enterCar(id) {
    const car = id === undefined ? null : game.cars.find(c => c.id === id);
    return tryEnterVehicle(car);
  },
  /** 调试：尝试正常下车（会检查速度与两侧碰撞） */
  exitCar() { return tryExitVehicle(); },
  /** 调试：重置某辆车的状态/位置（用于碰撞、帧率测试布局；默认选中的是玩家车或指定 id） */
  teleportCar(id, x, y, angle, vx = 0, vy = 0) {
    const car = (id === null || id === undefined) ? (getDrivingCar() || game.cars[0]) : (game.cars.find(c => c.id === id) || game.policeCars.find(c => c.id === id));
    if (!car) return false;
    car.x = x; car.y = y;
    if (Number.isFinite(angle)) car.angle = angle;
    car.vx = Number.isFinite(vx) ? vx : 0; car.vy = Number.isFinite(vy) ? vy : 0;
    car.speed = Math.hypot(car.vx, car.vy);
    car.forwardSpeed = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
    car.lateralSpeed = -car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle);
    car.steerAngle = 0; car.lean = 0; car.blocked = false; car.path = []; car.direct = false; car.navTimer = 0;
    if (car.id === game.drivingCarId) {
      game.player.x = x; game.player.y = y; game.player.vx = car.vx; game.player.vy = car.vy;
      game.player.angle = car.angle; rebuildFlow(x, y); game.flowPlayerKey = navCellKey(x, y); snapCameraToPlayer();
    }
    return true;
  },
  /** 调试：直接设置当前按住的驾驶/移动键（做确定性物理对比时用；正常游玩用真实键盘） */
  holdKeys(codes = []) { keys.clear(); for (const c of codes) keys.add(c); },
  /** 调试：把某个步行警员挪到指定位置（测试驾驶/步行逮捕边界用，正常游戏不会调用） */
  teleportCop(id, x, y) {
    const c = game.cops.find(v => v.id === id);
    if (!c) return false;
    c.x = x; c.y = y; c.tx = null; c.ty = null; c.direct = false; c.stuckT = 0; c.vehicleHitAt = 0;
    return true;
  },
  /** 调试：查询某辆车旁边能不能下车（返回两侧四元组） */
  exitInfo() {
    const car = getDrivingCar(); if (!car) return null;
    const r = getCarExitPoint(car, 1), l = getCarExitPoint(car, -1);
    return {
      speed: +Math.hypot(car.vx, car.vy).toFixed(2), speedLimit: CAR_EXIT_MAX_SPEED,
      rightFree: isVehicleExitSpotFree(car, r.x, r.y), leftFree: isVehicleExitSpotFree(car, l.x, l.y),
      right: { x: +r.x.toFixed(1), y: +r.y.toFixed(1) }, left: { x: +l.x.toFixed(1), y: +l.y.toFixed(1) },
    };
  },
  /** 调试：检查当前状态里的关键数值是否全部有限（NaN/Infinity 检查） */
  finiteCheck() {
    const p = game.player;
    if (!p) return false;
    const nums = [p.x, p.y, p.angle, p.vx, p.vy, game.time, cam.x, cam.y, cam.zoom];
    for (const car of game.cars.concat(game.policeCars)) {
      nums.push(car.x, car.y, car.angle, car.vx, car.vy, car.forwardSpeed, car.lateralSpeed, car.speed, car.steerAngle, car.lean, car.maxSpeed);
    }
    return nums.every(Number.isFinite);
  },
  /** 调试：对当前玩家状态一步推进，不依赖主循环（用于测试暂停/恢复等） */
  setPlayerVelocity(vx, vy) { if (game.player && game.drivingCarId === null) { game.player.vx = vx; game.player.vy = vy; } },
  /** 调试：检查某辆车是否压进建筑/藏身处或与其它车重叠 */
  carCollisionInfo(id) {
    const car = (id === null || id === undefined) ? (getDrivingCar() || game.cars[0]) : (game.cars.find(c => c.id === id) || game.policeCars.find(c => c.id === id));
    if (!car) return null;
    const hitsStatic = vehicleHitsStatic(car);
    let overlapVehicle = null;
    for (const other of game.cars.concat(game.policeCars)) {
      if (other === car) continue;
      if (obbHitsOBB(car, other)) { overlapVehicle = other.id; break; }
    }
    return { id: car.id, hitsStatic, overlapVehicle, x: +car.x.toFixed(2), y: +car.y.toFixed(2), angle: +car.angle.toFixed(3) };
  },
};

function init() {
  cacheDom();
  resizeView();
  initMinimap();
  buildWorld();
  bindEvents();
  prepareMenu();

  const issues = validateCity();
  if (issues.length) console.warn('[NEON HEIST] 地图自检发现问题：', issues);

  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

init();

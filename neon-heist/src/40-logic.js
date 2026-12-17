/* ============================================================
   游戏逻辑：输入、移动、抢劫、通缉、追捕、藏身、逮捕、结算
   ============================================================ */

const keys = new Set();
const MOVE_KEY_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
// 2.0：Shift 也要作为「按住的键」被追踪（手刹），但不拦截浏览器组合键逻辑
const HELD_KEY_CODES = new Set([...MOVE_KEY_CODES, 'ShiftLeft', 'ShiftRight']);
const STEP_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function blurActive() {
  const el = document.activeElement;
  if (el && typeof el.blur === 'function') el.blur();
}

/* ---------------- 键盘输入 ---------------- */
function handleKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const code = e.code;

  if (HELD_KEY_CODES.has(code)) {
    if (game.state === 'playing') {
      keys.add(code);
      e.preventDefault();
    }
    return;
  }
  if (code === 'Space') {
    if (e.repeat) { if (game.state === 'playing') e.preventDefault(); return; }
    if (game.state === 'playing') {
      e.preventDefault();
      // 3.0：空格同时是「步行抢劫」与「车内车窗抢劫」的按键，由 tryAttack 按当前状态分流，不新增键位
      tryAttack();
    }
    else if (game.state === 'menu') { e.preventDefault(); startGame(); }
    else if (game.state === 'paused') { e.preventDefault(); resumeGame(); }
    return;
  }
  if (code === 'KeyE') {
    if (e.repeat) return;
    if (game.state === 'playing') { e.preventDefault(); tryToggleVehicle(); }
    return;
  }
  if (code === 'Enter' || code === 'NumpadEnter') {
    if (e.repeat) return;
    if (game.state === 'menu') { e.preventDefault(); startGame(); }
    else if (game.state === 'over') { e.preventDefault(); restartGame(); }
    else if (game.state === 'paused') { e.preventDefault(); resumeGame(); }
    return;
  }
  if (code === 'KeyR') {
    if (e.repeat) return;
    if (game.state === 'over') { e.preventDefault(); restartGame(); }
    return;
  }
  if (code === 'KeyP' || code === 'Escape') {
    if (e.repeat) return;
    if (game.state === 'playing' || game.state === 'paused') { e.preventDefault(); togglePause(); }
    return;
  }
  if (code === 'KeyM') {
    if (!e.repeat) toggleMute();
  }
}
function handleKeyUp(e) {
  if (HELD_KEY_CODES.has(e.code)) keys.delete(e.code);
}
function clearKeys() { keys.clear(); }

/* ---------------- 状态切换 ---------------- */
function resetRun() {
  game.time = 0;
  game.attackCd = 0;
  game.cash = 0; game.shownCash = 0; game.robs = 0;
  game.stars = 0; game.maxStars = 0;
  game.hideTimer = 0; game.inHideout = false; game.activeHideout = null;
  game.promptTarget = null; game.promptEmpty = null; game.promptKey = '';
  game.particles.length = 0;
  game.nextCopId = 1; game.nextNpcId = 1;
  game.policeRespawn = 0;
  game.shake = 0; game.shakeMag = 0; game.danger = 0;
  game.flowPlayerKey = '';
  game.arrestingCop = null;
  // 2.0：清掉上一局所有车辆引用，再生成全新的车辆实体
  game.nextVehicleId = 1;
  game.drivingCarId = null;
  game.promptCar = null;
  game.driveWarn = '';
  game.driveWarnUntil = 0;
  game.driveState = '驻车';
  game.sirenCar = null;
  // 3.0：清空车辆犯罪互动状态（每局全新）
  game.carRobs = 0;
  game.carRobEval = null;
  game.carRobMsg = null;
  game.lastCarRob = null;
  game.player = makePlayer();
  game.cars = createCars();
  game.policeCars = [];
  game.npcs = createNpcs();
  game.cops = [spawnPatrol(0), spawnPatrol(1)];
  Sound.silenceLoops();
  Sound.updateEngine(0, 0, false);
  Sound.updateSiren(false, 0);
  rebuildFlow(game.player.x, game.player.y);
  game.flowPlayerKey = navCellKey(game.player.x, game.player.y);
  resetHudForRun();
}
function navCellKey(x, y) {
  const c = navCellOf(x, y);
  return c.gx + ',' + c.gy;
}

function prepareMenu() {
  resetRun();
  game.state = 'menu';
  applyStateUI();
}

function startGame() {
  Sound.ensure();
  blurActive();
  clearKeys();
  resetRun();
  game.state = 'playing';
  cam.zoom = computeZoom();
  snapCameraToPlayer();
  applyStateUI();
  updateHudForRun();
  showBanner('夜猫城 · 行动开始', '按 空格 抢钱 · 靠近车辆按 E 上路', 'cyan');
  Sound.start();
}

function restartGame() {
  startGame();
}

function pauseGame() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  clearKeys();
  // 暂停时所有模拟停止，发动机/警笛持续音也立即收声；恢复后由下一帧 updateVehicleAudio 接回
  Sound.silenceLoops();
  applyStateUI();
}

function resumeGame() {
  if (game.state !== 'paused') return;
  game.state = 'playing';
  Sound.ensure();
  blurActive();
  applyStateUI();
}

function togglePause() {
  if (game.state === 'playing') pauseGame();
  else if (game.state === 'paused') resumeGame();
}

function toggleMute() {
  game.muted = !game.muted;
  Sound.setMuted(game.muted);
  updateMuteButton();
  if (!game.muted && game.state === 'playing') Sound.ui();
  // 静音时 Sound.setMuted 已把引擎/警笛持续增益立即归零；取消静音后下一帧 updateVehicleAudio 会按车速恢复
}

/* ---------------- 物理：分轴移动 + 圆形碰撞（贴墙可滑行） ---------------- */
function moveEntity(e, dx, dy, r) {
  let movedX = false, movedY = false;
  if (dx !== 0) {
    const nx = clamp(e.x + dx, WORLD_PAD + r, WORLD.w - WORLD_PAD - r);
    if (nx !== e.x && !hitsObstacle(nx, e.y, r)) { e.x = nx; movedX = true; }
  }
  if (dy !== 0) {
    const ny = clamp(e.y + dy, WORLD_PAD + r, WORLD.h - WORLD_PAD - r);
    if (ny !== e.y && !hitsObstacle(e.x, ny, r)) { e.y = ny; movedY = true; }
  }
  return { movedX, movedY };
}
/** 警员版本：除了建筑，藏身处内部对警员也是不可穿越的（在门口守着） */
function moveCop(c, dx, dy) {
  let movedX = false, movedY = false;
  const r = 14;
  if (dx !== 0) {
    const nx = clamp(c.x + dx, WORLD_PAD + r, WORLD.w - WORLD_PAD - r);
    if (nx !== c.x && !hitsObstacle(nx, c.y, r) && !getHideoutAt(nx, c.y)) { c.x = nx; movedX = true; }
  }
  if (dy !== 0) {
    const ny = clamp(c.y + dy, WORLD_PAD + r, WORLD.h - WORLD_PAD - r);
    if (ny !== c.y && !hitsObstacle(c.x, ny, r) && !getHideoutAt(c.x, ny)) { c.y = ny; movedY = true; }
  }
  return { movedX, movedY };
}

/* ---------------- 步行：动态车辆也是实体，玩家不能穿过停着的车 ---------------- */
function footPositionBlocked(x, y, excludeCar = null, radius = PLAYER_RADIUS) {
  if (x < WORLD_PAD + radius || y < WORLD_PAD + radius || x > WORLD.w - WORLD_PAD - radius || y > WORLD.h - WORLD_PAD - radius) return true;
  if (hitsObstacle(x, y, radius)) return true;
  for (const car of game.cars) {
    if (car === excludeCar) continue;
    if (pointHitsCar(x, y, radius, car)) return true;
  }
  for (const car of game.policeCars) {
    if (car === excludeCar) continue;
    if (pointHitsCar(x, y, radius, car)) return true;
  }
  return false;
}
function movePlayerOnFoot(p, dx, dy) {
  let movedX = false, movedY = false;
  if (dx !== 0) {
    const nx = clamp(p.x + dx, WORLD_PAD + p.radius, WORLD.w - WORLD_PAD - p.radius);
    if (nx !== p.x && !footPositionBlocked(nx, p.y)) { p.x = nx; movedX = true; }
  }
  if (dy !== 0) {
    const ny = clamp(p.y + dy, WORLD_PAD + p.radius, WORLD.h - WORLD_PAD - p.radius);
    if (ny !== p.y && !footPositionBlocked(p.x, ny)) { p.y = ny; movedY = true; }
  }
  return { movedX, movedY };
}

/* ---------------- 玩家步行移动 ---------------- */
function updatePlayer(dt) {
  const p = game.player;
  let ix = 0, iy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
  const l = Math.hypot(ix, iy);
  if (l > 0) { ix /= l; iy /= l; }
  const targetVx = ix * PLAYER_MAX_SPEED, targetVy = iy * PLAYER_MAX_SPEED;
  const k = 1 - Math.exp(-dt * 17);
  p.vx += (targetVx - p.vx) * k;
  p.vy += (targetVy - p.vy) * k;
  if (Math.abs(p.vx) < 0.8) p.vx = 0;
  if (Math.abs(p.vy) < 0.8) p.vy = 0;

  const beforeX = p.x, beforeY = p.y;
  const dx = p.vx * dt, dy = p.vy * dt;
  const res = movePlayerOnFoot(p, dx, dy);
  if (dx !== 0 && !res.movedX) p.vx = 0;
  if (dy !== 0 && !res.movedY) p.vy = 0;

  const moved = Math.hypot(p.x - beforeX, p.y - beforeY);
  p.moving = moved > 0.015;
  if (p.moving) p.walkPhase += moved * 0.095;
  if (ix !== 0 || iy !== 0) {
    p.angle = turnToward(p.angle, Math.atan2(iy, ix), 1 - Math.exp(-dt * 18));
  }
  if (p.attackAnim > 0) p.attackAnim = Math.max(0, p.attackAnim - dt);
  // 跑步时脚边扬起小灰尘
  if (p.moving && Math.hypot(p.vx, p.vy) > 140) {
    p.dustTimer -= dt;
    if (p.dustTimer <= 0) {
      p.dustTimer = 0.115;
      spawnDust(p.x - p.vx * 0.025 + (Math.random() - 0.5) * 8, p.y - p.vy * 0.025 + (Math.random() - 0.5) * 8);
    }
  }
  if (!p.moving) p.dustTimer = 0;
}

/* ============================================================
   2.0 车辆驾驶：物理、碰撞、上下车
   ------------------------------------------------------------
   物理用「航向 + 世界速度」模型：
     1. 方向盘与航向角按速度相关的转向增益变化（低速灵敏、高速稳定；静止时不会自转）
     2. 把世界速度分解为车头方向 vf 与侧向 vl
     3. 油门/刹车/倒车/滑行阻力作用在 vf 上；抓地力让 vl 指数衰减
     4. 手刹把侧向抓地从 grip 降到 handbrakeGrip，同时放大转向响应 → 甩尾漂移
     5. 按世界速度做子步进位移，每个子步 ≤ CAR_STEP_MAX px，用 OBB SAT 检查碰撞，
        只有无碰撞的位置才提交；撞墙/撞车会减速并被挡住，绝不会卡进建筑
   ============================================================ */
function getDrivingCar() {
  if (game.drivingCarId === null) return null;
  for (const car of game.cars) if (car.id === game.drivingCarId) return car;
  return null;
}
function vehicleSpeedKmh(speedPx) {
  const v = Number.isFinite(speedPx) ? Math.abs(speedPx) : 0;
  return Math.round(v * VEHICLE_KMH_FACTOR);
}
function setDriveWarning(text, seconds = 1.8) {
  game.driveWarn = text;
  game.driveWarnUntil = game.time + seconds;
}
function readDrivingControls() {
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  return {
    throttle: (up ? 1 : 0) - (down ? 1 : 0),
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    handbrake: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}
function computeVehicleDriveState(car, controls) {
  const speed = Math.hypot(car.vx, car.vy);
  if (speed < 3 && Math.abs(car.forwardSpeed) < 3) return '驻车';
  if (car.handbrake) return speed > 35 ? '手刹漂移' : '手刹';
  if (car.forwardSpeed < -3) return '倒车';
  if (controls && controls.throttle > 0 && car.forwardSpeed >= -1) return '加速';
  if (controls && controls.throttle < 0 && car.forwardSpeed > 3) return '刹车';
  if (car.braking) return '刹车';
  return '滑行';
}

/** 检查车辆旋转矩形放在 (x,y,angle) 是否合法；返回 null 表示可放，否则返回阻挡类型 */
function checkVehiclePlacement(car, x, y, angle) {
  if (vehicleHitsStatic(car, x, y, angle)) return { kind: 'world', other: null };
  const candidate = { x, y, angle, spec: car.spec };
  const playerCar = car.kind === 'civilian' && car.id === game.drivingCarId ? car : getDrivingCar();
  for (const other of game.cars) {
    if (other === car) continue;
    // 警车追捕时把玩家车留给「接触判定」处理，否则警车会在贴上前一像素被物理挡住；
    // 路边的无人停靠车也不该成为追捕的死墙（例如南港货车场入口的雾港蓝），
    // 警车驶过时由 shoveParkedCarsForPolice 把它们撞开挪到旁边（不影响玩家车/其他车辆之间的碰撞）。
    if (car.kind === 'police' && (other === playerCar || (other.kind === 'civilian' && !other.driver && other.id !== game.drivingCarId))) continue;
    if (obbHitsOBB(candidate, other)) return { kind: 'vehicle', other };
  }
  for (const other of game.policeCars) {
    if (other === car) continue;
    if (obbHitsOBB(candidate, other)) return { kind: 'vehicle', other };
  }
  return null;
}

/** 平移子步进：只提交不碰撞的位移；撞墙或撞车时减速并尝试沿单轴滑行 */
function moveVehicleSubsteps(car, dt) {
  car.blocked = false;
  car.lastBlocker = null;
  let dx = car.vx * dt, dy = car.vy * dt;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) { car.vx = 0; car.vy = 0; return; }
  const total = Math.hypot(dx, dy);
  if (total < 1e-6) return;
  const steps = Math.max(1, Math.ceil(total / CAR_STEP_MAX));
  const sx = dx / steps, sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    const bx = car.x, by = car.y;
    const block = checkVehiclePlacement(car, bx + sx, by + sy, car.angle);
    if (!block) { car.x = bx + sx; car.y = by + sy; continue; }
    car.blocked = true; car.lastBlocker = block;
    // 撞上后先试单轴滑行，避免斜着蹭墙直接卡死；只有这条轴也不通才停下并轻微回弹
    const hitX = checkVehiclePlacement(car, bx + sx, by, car.angle);
    const hitY = checkVehiclePlacement(car, bx, by + sy, car.angle);
    if (hitX === null && (Math.abs(sx) >= Math.abs(sy) || hitY !== null)) {
      car.x = bx + sx; car.vy = 0; car.vx *= 0.72;
    } else if (hitY === null) {
      car.y = by + sy; car.vx = 0; car.vy *= 0.72;
    } else {
      car.vx *= -0.06; car.vy *= -0.06;
      break;
    }
  }
}

/**
 * 警车把挡路的无人民用车辆顶开：沿远离警车的方向（或侧向）寻找最近的无碰撞位置，
 * 把停靠车挪过去并给一点被撞飞的惯性。只在警车与无人车重叠时触发，不改变玩家/民用车的物理。
 */
function shoveParkedCarsForPolice(car) {
  if (car.kind !== 'police') return;
  for (const other of game.cars) {
    if (other.driver || other.id === game.drivingCarId) continue;
    if (!obbHitsOBB(car, other, 1)) continue;
    let dx = other.x - car.x, dy = other.y - car.y;
    let len = Math.hypot(dx, dy);
    if (len < 0.01) { dx = car.vx; dy = car.vy; len = Math.hypot(dx, dy) || 1; }
    dx /= len; dy /= len;
    const dirs = [[dx, dy], [-dy, dx], [dy, -dx], [-dx, -dy]];
    let cleared = false;
    for (const [ux, uy] of dirs) {
      for (let d = 1.5; d <= 110; d += 1.5) {
        const nx = other.x + ux * d, ny = other.y + uy * d;
        if (nx < 0 || ny < 0 || nx > WORLD.w || ny > WORLD.h) continue;
        if (checkVehiclePlacement(other, nx, ny, other.angle) !== null) continue;
        const shove = clamp(Math.max(Math.hypot(car.vx, car.vy) * 0.65, 70), 0, 180);
        other.x = nx; other.y = ny;
        other.vx = ux * shove; other.vy = uy * shove; other.speed = shove;
        cleared = true; break;
      }
      if (cleared) break;
    }
  }
}

function handleVehicleImpact(car, impactSpeed, blocker, preVx = car.vx, preVy = car.vy) {
  if (!Number.isFinite(impactSpeed) || impactSpeed < 35) return;
  if (car.collisionCd > 0) return;
  car.collisionCd = CAR_COLLISION_CD;
  // 撞到别的车时，用撞击前的速度方向把冲击传给静止/无人的民用车辆（让它被撞得挪一点）。
  // 注意必须用撞击前的速度：碰撞响应对 car.vx 的衰减/回弹会把方向改掉甚至变成反向。
  if (blocker && blocker.kind === 'vehicle' && blocker.other && blocker.other.kind === 'civilian' && !blocker.other.driver && impactSpeed > 70) {
    const other = blocker.other;
    const sp = Math.hypot(preVx, preVy) || 1;
    const ux = preVx / sp, uy = preVy / sp;
    const impulse = Math.min(90, impactSpeed * 0.32);
    if (checkVehiclePlacement(other, other.x + ux * 3, other.y + uy * 3, other.angle) === null) {
      other.vx += ux * impulse; other.vy += uy * impulse;
      other.speed = Math.hypot(other.vx, other.vy);
    }
  }
  Sound.collision(clamp(impactSpeed / 390, 0.15, 1));
  const fx = car.x + Math.cos(car.angle) * car.spec.halfLength * 0.85;
  const fy = car.y + Math.sin(car.angle) * car.spec.halfLength * 0.85;
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * TAU, sp = 30 + Math.random() * 70;
    game.particles.push({ kind: 'spark', x: fx, y: fy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 1.4 + Math.random() * 1.6, color: '#ffd58a', life: 0.25 + Math.random() * 0.2, maxLife: 0.45 });
  }
  if (car.id === game.drivingCarId) {
    game.shake = Math.max(game.shake, 0.12 + Math.min(0.18, impactSpeed / 1500));
    game.shakeMag = Math.max(game.shakeMag, 4.5 + Math.min(4, impactSpeed / 80));
    if (impactSpeed > 130) addFloatText(car.x, car.y - 30, '砰！', '#ffdcb0', 13, 0.6);
  }
}

/** 单个物理子步（dt ≤ CAR_PHYSICS_MAX_DT）：全部基于 dt 积分，帧率无关 */
function stepVehiclePhysics(car, controls, dt) {
  const spec = car.spec;
  const maxSpeed = Number.isFinite(car.maxSpeed) && car.maxSpeed > 0 ? car.maxSpeed : spec.maxSpeed;
  let vx = Number.isFinite(car.vx) ? car.vx : 0;
  let vy = Number.isFinite(car.vy) ? car.vy : 0;
  let angle = Number.isFinite(car.angle) ? car.angle : 0;
  const throttle = clamp(Number.isFinite(controls.throttle) ? controls.throttle : 0, -1, 1);
  const steerIn = clamp(Number.isFinite(controls.steer) ? controls.steer : 0, -1, 1);
  const handbrake = !!controls.handbrake;
  if (!(dt > 0)) return;

  // 1) 方向盘：平滑打角，高速时自动收小一点角度
  const speedAbs0 = Math.hypot(vx, vy);
  const ca0 = Math.cos(angle), sa0 = Math.sin(angle);
  const vf0 = vx * ca0 + vy * sa0;
  const speedNorm0 = clamp(speedAbs0 / maxSpeed, 0, 1);
  const steerLimit = spec.maxSteer * lerp(1, 0.6, speedNorm0);
  const targetSteer = steerIn * steerLimit;
  let steerAngle = car.steerAngle + (targetSteer - car.steerAngle) * (1 - Math.exp(-spec.steerResponse * dt));

  // 2) 航向角：纵摆响应与车速挂钩；静止时 engage=0，绝不会原地旋转
  const engage = clamp(Math.abs(vf0) / spec.steerEngageSpeed, 0, 1);
  const highSpeedFactor = lerp(1, spec.highSpeedSteer, speedNorm0);
  let yawRate = (steerAngle / spec.maxSteer) * spec.turnRate * engage * highSpeedFactor * Math.sign(vf0 || 1);
  if (handbrake) yawRate *= spec.handbrakeYaw;
  if (!Number.isFinite(yawRate)) yawRate = 0;
  let newAngle = angle + yawRate * dt;
  if (newAngle > Math.PI) newAngle -= TAU; else if (newAngle < -Math.PI) newAngle += TAU;
  // 防「原地旋转穿墙」：贴墙/贴车时打方向，若只转朝向就会让 OBB 扫进障碍，则保持原朝向、不产生这次偏航
  if (Math.abs(yawRate) > 1e-6 && checkVehiclePlacement(car, car.x, car.y, newAngle) !== null) {
    yawRate = 0; newAngle = angle;
  }
  angle = newAngle;

  // 3) 新航向下分解速度：vf 车头方向，vl 侧向（正=向车右侧滑动）
  const ca = Math.cos(angle), sa = Math.sin(angle);
  let vf = vx * ca + vy * sa;
  let vl = -vx * sa + vy * ca;
  let braking = false;

  // 4) 油门 / 刹车 / 倒车 / 滑行阻力，全部用 dt
  if (throttle > 0.01) {
    if (vf < -2) { vf = Math.min(0, vf + spec.brake * throttle * dt); braking = true; }
    else {
      const curve = 1 - 0.45 * clamp(vf / maxSpeed, 0, 1);
      vf = Math.min(maxSpeed, vf + spec.accel * curve * throttle * dt);
    }
  } else if (throttle < -0.01) {
    const t = -throttle;
    if (vf > 2) { vf = Math.max(0, vf - spec.brake * t * dt); braking = true; }
    else {
      const curve = 1 - 0.35 * clamp(-vf / spec.reverseMax, 0, 1);
      vf = Math.max(-spec.reverseMax, vf - spec.reverseAccel * curve * t * dt);
    }
  } else {
    vf *= Math.exp(-spec.coastDrag * dt);
    const rr = spec.rollResist * dt;
    if (Math.abs(vf) <= rr) vf = 0; else vf -= Math.sign(vf) * rr;
  }
  if (handbrake) vf *= Math.exp(-spec.handbrakeDrag * dt);

  // 5) 侧向抓地：普通行驶抓地高（很快回正）；手刹时抓地锐减 → 车身侧滑甩尾
  const speedNorm = clamp(Math.abs(vf) / maxSpeed, 0, 1);
  const grip = handbrake ? spec.handbrakeGrip : spec.grip * lerp(1, spec.highSpeedGrip, speedNorm);
  vl *= Math.exp(-grip * dt);
  if (Math.abs(vl) < 0.04) vl = 0;

  // 6) 合成世界速度并封顶（纵向不超过车型极速，漂移时总速度硬上限 maxSpeed×1.12，绝不无限加速）
  vx = ca * vf - sa * vl;
  vy = sa * vf + ca * vl;
  const total = Math.hypot(vx, vy);
  const cap = maxSpeed * 1.12;
  if (total > cap) { const k = cap / total; vx *= k; vy *= k; vf *= k; vl *= k; }
  if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vf) || !Number.isFinite(vl) || !Number.isFinite(steerAngle)) {
    vx = 0; vy = 0; vf = 0; vl = 0; steerAngle = 0; angle = 0;
  }
  car.vx = vx; car.vy = vy; car.angle = angle; car.steerAngle = steerAngle;
  car.throttle = throttle; car.handbrake = handbrake; car.braking = braking;
  car.forwardSpeed = vf; car.lateralSpeed = vl; car.speed = Math.hypot(vx, vy); car.yawRate = yawRate;
  const leanTarget = clamp(-yawRate * Math.abs(vf) * 0.00055, -0.075, 0.075);
  car.lean += (leanTarget - car.lean) * (1 - Math.exp(-dt * 8));
  if (Math.abs(vf) < 0.12 && Math.abs(vl) < 0.12) {
    car.vx = 0; car.vy = 0; car.speed = 0; car.forwardSpeed = 0; car.lateralSpeed = 0; car.yawRate = 0;
  }

  // 7) 平移子步进 + 碰撞反馈
  const preVx = car.vx, preVy = car.vy;
  const preImpact = Math.hypot(preVx, preVy);
  moveVehicleSubsteps(car, dt);
  if (car.kind === 'police') shoveParkedCarsForPolice(car);
  if (car.blocked) {
    car.speed = Math.hypot(car.vx, car.vy);
    car.forwardSpeed = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
    car.lateralSpeed = -car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle);
    handleVehicleImpact(car, preImpact, car.lastBlocker, preVx, preVy);
  }
  car.wheelSpin += car.forwardSpeed * dt * 0.14;
}

/** 把一帧拆成 ≤ CAR_PHYSICS_MAX_DT 的物理积分子步（30fps 自动拆 2 步，与 60fps 对齐） */
function updateVehicleDynamics(car, controls, dt) {
  if (!(dt > 0)) return;
  let left = dt;
  while (left > 1e-9) {
    const step = Math.min(left, CAR_PHYSICS_MAX_DT);
    stepVehiclePhysics(car, controls, step);
    left -= step;
  }
}

function updateDriving(dt) {
  const car = getDrivingCar();
  const p = game.player;
  if (!car || !p) return;
  const controls = readDrivingControls();
  const prevThrottle = car.throttle || 0;
  updateVehicleDynamics(car, controls, dt);
  // 加速音效只在油门从松到踩的瞬间触发一次（不会每帧创建振荡器）
  if (controls.throttle > 0 && prevThrottle <= 0 && car.accelSoundCd <= 0) {
    Sound.accelerate(); car.accelSoundCd = 0.9;
  }
  if (controls.handbrake && !car.prevHandbrake && Math.abs(car.forwardSpeed) > 80) Sound.handbrake();
  car.prevHandbrake = controls.handbrake;
  // 手刹漂移的轮胎烟与胎痕粒子（有上限，由 50-render 绘制）
  if (controls.handbrake && Math.abs(car.forwardSpeed) > 85) {
    car.smokeTimer -= dt;
    if (car.smokeTimer <= 0) {
      car.smokeTimer = 0.05;
      emitDriftFx(car);
    }
  } else car.smokeTimer = 0;
  // 玩家坐标始终同步到车辆中心，摄像机/小地图/步行警察的 BFS 都跟着车走
  p.x = car.x; p.y = car.y; p.vx = car.vx; p.vy = car.vy; p.angle = car.angle;
  p.moving = false; p.attackAnim = 0; p.dustTimer = 0;
  game.driveState = computeVehicleDriveState(car, controls);
}

/** 漂移烟/胎痕（在 40 里只负责生成，在 50 里画）；避免在低帧率下无限堆积 */
function emitDriftFx(car) {
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  const rgb = car.kind === 'police' ? '110,150,255' : '225,225,235';
  // 后轮两条
  for (const side of [-1, 1]) {
    const lx = -car.spec.halfLength * 0.62, ly = side * (car.spec.halfWidth - 2);
    const wx = car.x + lx * ca - ly * sa, wy = car.y + lx * sa + ly * ca;
    game.particles.push({ kind: 'smoke', x: wx, y: wy, vx: (Math.random() - 0.5) * 18, vy: (Math.random() - 0.5) * 18 - 6, r: 3 + Math.random() * 2.5, life: 0.42, maxLife: 0.42, color: rgb });
    game.particles.push({ kind: 'skid', x: wx, y: wy, vx: 0, vy: 0, r: 2.5, life: 1.9, maxLife: 1.9, color: 'rgba(8,10,20,0.42)' });
  }
  // 强烈侧滑时前轮也留一点
  if (Math.abs(car.lateralSpeed) > 55) {
    const lx = car.spec.halfLength * 0.62;
    const wx = car.x + lx * ca, wy = car.y + lx * sa;
    game.particles.push({ kind: 'skid', x: wx, y: wy, vx: 0, vy: 0, r: 2.1, life: 1.3, maxLife: 1.3, color: 'rgba(8,10,20,0.34)' });
  }
}

/** 无人驾驶的民用车辆：保留惯性、自然滑行减速，直到停下 */
function updateFreeCars(dt) {
  const driving = getDrivingCar();
  for (const car of game.cars) {
    if (car === driving) continue;
    if (Math.hypot(car.vx, car.vy) > 0.35) {
      updateVehicleDynamics(car, { throttle: 0, steer: 0, handbrake: false }, dt);
      car.throttle = 0; car.handbrake = false; car.braking = false; car.steerInput = 0;
    } else if (car.vx !== 0 || car.vy !== 0 || car.steerAngle !== 0 || car.lean !== 0) {
      car.vx = 0; car.vy = 0; car.speed = 0; car.forwardSpeed = 0; car.lateralSpeed = 0;
      car.yawRate = 0; car.steerAngle = 0; car.lean = 0; car.throttle = 0; car.handbrake = false; car.braking = false;
    }
  }
}

function nearestEnterableCar(maxDist = CAR_ENTER_RANGE) {
  if (game.drivingCarId !== null || !game.player) return null;
  const p = game.player;
  let best = null, bestD = maxDist;
  for (const car of game.cars) {
    if (car.driver) continue;
    const q = pointToOBB(p.x, p.y, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth);
    if (q.dist <= bestD) { bestD = q.dist; best = car; }
  }
  return best;
}

function tryEnterVehicle(car = null) {
  if (game.state !== 'playing' || game.drivingCarId !== null) return false;
  if (!car) car = nearestEnterableCar(CAR_ENTER_RANGE);
  if (!car || !game.cars.includes(car) || car.driver) return false;
  const p = game.player;
  const q = pointToOBB(p.x, p.y, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth);
  if (q.dist > CAR_ENTER_RANGE + 0.01) return false;
  // 同一时间只能驾驶一辆：驾驶权只记在 drivingCarId 一处；上车后步行角色隐藏、坐标交给车辆
  game.drivingCarId = car.id;
  car.driver = 'player'; car.occupied = true;
  car.prevHandbrake = false; car.accelSoundCd = 0; car.throttle = 0; car.handbrake = false; car.braking = false;
  p.x = car.x; p.y = car.y; p.vx = car.vx; p.vy = car.vy; p.angle = car.angle;
  p.attackAnim = 0; p.dustTimer = 0; p.moving = false;
  game.inHideout = false; game.activeHideout = null; game.hideTimer = 0;
  game.promptCar = null; game.driveWarn = ''; game.driveWarnUntil = 0; game.driveState = '驻车';
  game.carRobEval = null; game.carRobMsg = null;
  updatePromptHidden();
  Sound.enterCar();
  Sound.engineStart();
  return true;
}

function getCarExitPoint(car, side) {
  const offset = car.spec.halfWidth + PLAYER_RADIUS + CAR_EXIT_SIDE_GAP;
  const rx = -Math.sin(car.angle), ry = Math.cos(car.angle); // 车的右侧方向（局部 +y）
  return { x: car.x + rx * offset * side, y: car.y + ry * offset * side };
}
function isVehicleExitSpotFree(car, x, y) {
  if (x < WORLD_PAD + CAR_EXIT_CHECK_RADIUS || y < WORLD_PAD + CAR_EXIT_CHECK_RADIUS || x > WORLD.w - WORLD_PAD - CAR_EXIT_CHECK_RADIUS || y > WORLD.h - WORLD_PAD - CAR_EXIT_CHECK_RADIUS) return false;
  if (hitsObstacle(x, y, CAR_EXIT_CHECK_RADIUS)) return false;
  for (const other of game.cars) {
    if (other === car) continue;
    if (pointHitsCar(x, y, CAR_EXIT_CHECK_RADIUS, other)) return false;
  }
  for (const other of game.policeCars) {
    if (pointHitsCar(x, y, CAR_EXIT_CHECK_RADIUS, other)) return false;
  }
  return true;
}

function tryExitVehicle() {
  if (game.state !== 'playing') return false;
  const car = getDrivingCar();
  if (!car) return false;
  const speed = Math.hypot(car.vx, car.vy);
  if (speed > CAR_EXIT_MAX_SPEED) {
    setDriveWarning(`车速太快！先减速到 ${CAR_EXIT_MAX_SPEED} px/s 以下再按 E 下车`, 1.8);
    addFloatText(car.x, car.y - 34, '太快了，先减速！', '#ffd9a8', 13, 0.9);
    Sound.deny();
    return false;
  }
  // 先试右侧（副驾侧），再试左侧（驾驶侧）；两侧落点都要做建筑/其他车辆/边界碰撞检测
  let spot = null, chosenSide = 0;
  for (const side of [1, -1]) {
    const pt = getCarExitPoint(car, side);
    if (isVehicleExitSpotFree(car, pt.x, pt.y)) { spot = pt; chosenSide = side; break; }
  }
  if (!spot) {
    setDriveWarning('两侧都被挡住了，没法下车！', 1.8);
    addFloatText(car.x, car.y - 34, '下不了车！', '#ffb2a8', 13, 0.9);
    Sound.deny();
    return false;
  }
  const p = game.player;
  // 脱离驾驶：车辆留在原地，油门清零但保留当前低速惯性，交给 updateFreeCars 自然滑行停下
  car.driver = null; car.occupied = false;
  car.throttle = 0; car.handbrake = false; car.braking = false; car.prevHandbrake = false; car.steerInput = 0;
  game.drivingCarId = null;
  p.x = spot.x; p.y = spot.y; p.vx = 0; p.vy = 0; p.angle = car.angle; p.moving = false; p.attackAnim = 0; p.dustTimer = 0;
  game.driveWarn = ''; game.driveWarnUntil = 0; game.driveState = '驻车'; game.promptCar = null;
  game.carRobEval = null; game.carRobMsg = null;
  game.inHideout = false; game.activeHideout = null; game.hideTimer = 0;
  game.flowPlayerKey = '';
  rebuildFlow(p.x, p.y);
  game.flowPlayerKey = navCellKey(p.x, p.y);
  updatePromptHidden();
  Sound.exitCar();
  return true;
}

function tryToggleVehicle() {
  if (game.state !== 'playing') return false;
  if (game.drivingCarId !== null) return tryExitVehicle();
  return tryEnterVehicle();
}

/* ---------------- 行人：沿各自街区的环线闲逛，被抢后惊慌快走 ---------------- */
function updateNpcs(dt) {
  for (const n of game.npcs) {
    if (n.panic > 0) n.panic = Math.max(0, n.panic - dt);
    if (n.bubble > 0) n.bubble = Math.max(0, n.bubble - dt);
    if (n.refill > 0) {
      n.refill -= dt;
      if (n.refill <= 0) {
        n.refill = 0;
        n.money = randomWallet();
        n.bubble = 0.9;
        n.bubbleType = 'refill';
      }
    }
    // 仅自动化调试用：把某个 NPC 临时固定在指定坐标（正常游玩 debugAnchor 永远为 null）
    if (n.debugAnchor) {
      n.x = n.debugAnchor.x; n.y = n.debugAnchor.y;
      if (Number.isFinite(n.debugAnchor.angle)) n.angle = n.debugAnchor.angle;
      n.moving = false;
      continue;
    }
    const mult = n.panic > 0 ? 1.85 : 1;
    n.s = wrapRouteS(n.s + n.dir * n.speed * mult * dt, n.route);
    const sp = sampleRoute(n.route, n.s);
    n.x = sp.x; n.y = sp.y;
    const ta = n.dir > 0 ? sp.angle : sp.angle + Math.PI;
    n.angle = turnToward(n.angle, ta, 1 - Math.exp(-dt * 15));
    n.moving = true;
    n.walkPhase += dt * (n.panic > 0 ? 14.5 : (5.4 + n.speed * 0.045));
  }
}

/* ---------------- 警员更新（固定巡逻 / 流场追捕 / 撤退） ---------------- */
function chooseCopStep(c) {
  const cell = navCellOf(c.x, c.y);
  const idx = cell.gy * NAV_COLS + cell.gx;
  let best = flowDist[idx];
  let bx = -1, by = -1;
  for (const [ox, oy] of STEP_DIRS) {
    const nx = cell.gx + ox, ny = cell.gy + oy;
    if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
    const ni = ny * NAV_COLS + nx;
    if (!navWalkable[ni]) continue;
    const d = flowDist[ni];
    if (d < 0) continue;
    if (best < 0 || d < best) { best = d; bx = nx; by = ny; }
  }
  if (bx >= 0) {
    // 沿 BFS 流场走向步数更少的相邻格中心
    c.tx = (bx + 0.5) * NAV_GRID;
    c.ty = (by + 0.5) * NAV_GRID;
    c.direct = false;
    return;
  }
  // 已经在玩家附近、隔墙的格子或没有更近的格：如果有直线视线，直接朝玩家最后一段冲刺
  const p = game.player;
  if (!segmentBlocked(c.x, c.y, p.x, p.y)) {
    c.tx = p.x; c.ty = p.y; c.direct = true;
  } else {
    c.tx = null; c.ty = null; c.direct = false;
  }
}

function updateCops(dt) {
  const p = game.player;
  for (const c of game.cops) {
    if (c.status === 'patrol') {
      // 0 星时沿固定大圈散步
      c.s = wrapRouteS(c.s + c.dir * PATROL_SPEED * dt, c.route);
      const sp = sampleRoute(c.route, c.s);
      c.x = sp.x; c.y = sp.y;
      const ta = c.dir > 0 ? sp.angle : sp.angle + Math.PI;
      c.angle = turnToward(c.angle, ta, 1 - Math.exp(-dt * 9));
      c.walkPhase += dt * 5.4;
      continue;
    }
    if (c.status === 'retreat') {
      // 失去目标：转身离开并逐渐淡出
      c.retreatT += dt;
      c.fade = Math.max(0, 1 - c.retreatT / 1.8);
      const dx = c.x - p.x, dy = c.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      moveEntity(c, (dx / d) * 150 * dt, (dy / d) * 150 * dt, 14);
      c.walkPhase += dt * 13;
      c.angle = turnToward(c.angle, Math.atan2(dy, dx), 1 - Math.exp(-dt * 11));
      continue;
    }
    // chase：沿流场一格一格追，追到玩家附近后如果有视线就直冲
    if (c.direct) { c.tx = p.x; c.ty = p.y; }
    if (c.tx === null || c.tx === undefined) chooseCopStep(c);
    if (c.tx === null || c.tx === undefined) continue;
    const dx = c.tx - c.x, dy = c.ty - c.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.4) { c.tx = null; c.ty = null; continue; }
    const speed = CHASE_SPEED[game.stars] * c.speedMul;
    const step = Math.min(d, speed * dt);
    const bx = c.x, by = c.y;
    const res = moveCop(c, (dx / d) * step, (dy / d) * step);
    const moved = Math.hypot(c.x - bx, c.y - by);
    if (moved > 0.01) c.angle = turnToward(c.angle, Math.atan2(c.ty - c.y, c.tx - c.x), 1 - Math.exp(-dt * 18));
    c.walkPhase += moved * 0.10;
    if (moved < step * 0.15) {
      c.stuckT += dt;
      if (c.stuckT > 0.22) { c.tx = null; c.ty = null; c.stuckT = 0; }
    } else c.stuckT = 0;
  }
  // 淡出结束的撤退警员从列表移除
  for (let i = game.cops.length - 1; i >= 0; i--) {
    const c = game.cops[i];
    if (c.status === 'retreat' && c.fade <= 0) game.cops.splice(i, 1);
  }
  // 0 星时，警力恢复为固定数量的巡逻警（从远处重新上岗）
  if (game.stars === 0) {
    game.policeRespawn -= dt;
    if (game.policeRespawn <= 0) {
      const patrols = game.cops.filter(c => c.status === 'patrol').length;
      if (patrols < PATROL_COUNT) {
        game.cops.push(spawnPatrol(patrols));
        game.policeRespawn = 0.85;
      }
    }
  }
}

/* ============================================================
   2.0 警车：道路图导航 + 车辆转向物理追捕
   ------------------------------------------------------------
   · 警车不直接按坐标覆盖，而是和玩家车共用同一套车辆物理（加速/转向/碰撞）
   · 路线规划走 16 节点主干道路网（Dijkstra，见 10-city.js）
   · 每个警车每 POLICE_CAR_NAV_INTERVAL 秒重规划一次（通缉越高越频繁），不是每帧 A*
   · 只有玩家在开车、两车距离足够近且视线无遮挡时才进入 direct 直线冲刺；
     玩家步行时警车不会直线追人，只沿道路开到玩家附近的路口待命
   · 5★ 三辆；3★ 一辆；4★ 两辆且极速更高；0~2★ 不出警车
   ============================================================ */
function planPoliceCarRoute(car) {
  const p = game.player;
  const target = closestRoadNode(p.x, p.y);
  // 重新规划时车可能还在「驶向前一个路口」的半路上：必须保留这个当前目标节点，
  // 否则会把还没到达的节点从路径里删掉，导致车在路段中间就朝新目标斜着拐、撞向街区。
  let start = car.path && car.path.length > 0 ? car.path[0] : closestRoadNode(car.x, car.y);
  const startNode = ROAD_NODES[start];
  if (Math.hypot(startNode.x - car.x, startNode.y - car.y) > 640 && !(car.path && car.path.length > 0)) start = closestRoadNode(car.x, car.y);
  const distToStart = Math.hypot(ROAD_NODES[start].x - car.x, ROAD_NODES[start].y - car.y);
  const route = findRoadPath(start, target);
  // 还没到 start（或在 start 之外的位置）时，把 start 本身放在路径最前面继续开过去
  if (distToStart > POLICE_CAR_ARRIVE * 0.8 && (car.path && car.path.length > 0 || start === closestRoadNode(car.x, car.y))) {
    car.path = route[0] === start ? route : [start, ...route];
  } else {
    car.path = route;
  }
  car.targetNode = target;
  car.navTimer = POLICE_CAR_NAV_INTERVAL[Math.max(3, game.stars)] || 0.4;
  car.lastPathAt = game.time;
}

/** 选一个离玩家够远、不压到其他车/警察/路边停靠车的路网节点作为警车刷新点 */
function pickPoliceSpawnNode(excludeCar = null) {
  const p = game.player;
  const candidates = [];
  for (const n of ROAD_NODES) {
    if (Math.hypot(n.x - p.x, n.y - p.y) < 560) continue;
    let crowded = false;
    for (const pc of game.policeCars) {
      if (pc === excludeCar || pc.status === 'retreat') continue;
      if (dist2(n.x, n.y, pc.x, pc.y) < 130 * 130) { crowded = true; break; }
    }
    for (const c of game.cars) {
      if (c === excludeCar) continue;
      if (obbHitsOBB({ x: n.x, y: n.y, angle: 0, spec: VEHICLE_TYPES.police }, c, 18)) { crowded = true; break; }
    }
    if (!crowded) candidates.push(n);
  }
  if (candidates.length === 0) {
    // 退而求其次：选离玩家最远、并且离其他警车最远的节点（节点本身在路中央，不会压到建筑）
    let best = ROAD_NODES[0], bestScore = -Infinity;
    for (const n of ROAD_NODES) {
      let score = Math.hypot(n.x - p.x, n.y - p.y);
      for (const pc of game.policeCars) {
        if (pc === excludeCar) continue;
        score = Math.min(score, Math.hypot(n.x - pc.x, n.y - pc.y));
      }
      for (const c of game.cars) {
        if (c === excludeCar) continue;
        if (obbHitsOBB({ x: n.x, y: n.y, angle: 0, spec: VEHICLE_TYPES.police }, c, 18)) score -= 500;
      }
      if (score > bestScore) { bestScore = score; best = n; }
    }
    return best;
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function spawnPoliceCar() {
  const node = pickPoliceSpawnNode();
  const maxSpeed = POLICE_CAR_MAX_SPEED[Math.max(3, game.stars)] || 300;
  const car = createPoliceCarBase(node.x, node.y, 0, maxSpeed);
  planPoliceCarRoute(car);
  if (car.path.length > 0) {
    const next = ROAD_NODES[car.path[0]];
    car.angle = Math.atan2(next.y - car.y, next.x - car.x);
  } else {
    car.angle = Math.atan2(game.player.y - car.y, game.player.x - car.x);
  }
  game.policeCars.push(car);
  spawnSpawnRing(car.x, car.y);
  return car;
}

/** 卡住/被撞到边缘的警车重新投放到远处路网节点，避免永久堵在角落 */
function respawnPoliceCar(car) {
  const node = pickPoliceSpawnNode(car);
  car.x = node.x; car.y = node.y;
  car.vx = 0; car.vy = 0; car.speed = 0; car.forwardSpeed = 0; car.lateralSpeed = 0;
  car.steerAngle = 0; car.steerInput = 0; car.throttle = 0; car.handbrake = false; car.lean = 0;
  car.path = []; car.targetNode = -1; car.direct = false; car.stuckT = 0; car.collisionCd = 0.3;
  car.navTimer = 0;
  planPoliceCarRoute(car);
  if (car.path.length > 0) {
    const next = ROAD_NODES[car.path[0]];
    car.angle = Math.atan2(next.y - car.y, next.x - car.x);
  }
  spawnSpawnRing(car.x, car.y);
}

/** 按通缉星数同步警车编队：3★=1、4★=2、5★=3；降星或通缉清零时多余警车退场 */
function syncPoliceCars() {
  const p = game.player;
  const stars = game.stars;
  const target = POLICE_CAR_COUNT[stars] || 0;
  if (stars >= 3) {
    for (const car of game.policeCars) {
      if (car.status === 'chase') { car.maxSpeed = POLICE_CAR_MAX_SPEED[stars]; car.aggro = 0.85 + (stars - 3) * 0.15; }
    }
    let active = game.policeCars.filter(c => c.status === 'chase');
    if (active.length > target) {
      active.sort((a, b) => dist2(b.x, b.y, p.x, p.y) - dist2(a.x, a.y, p.x, p.y));
      for (let i = target; i < active.length; i++) {
        const c = active[i];
        c.status = 'retreat'; c.retreatT = 0; c.fade = 1; c.direct = false;
      }
    } else {
      let need = target - active.length, guard = 0;
      while (need > 0 && guard < 5) { spawnPoliceCar(); need--; guard++; }
    }
    // 升星时新加入的警车也要拿到当前星的极速；现有警车加速更积极（4/5★）
    for (const car of game.policeCars) if (car.status === 'chase') car.maxSpeed = POLICE_CAR_MAX_SPEED[stars];
  } else {
    for (const car of game.policeCars) {
      if (car.status !== 'retreat') {
        car.status = 'retreat'; car.retreatT = 0; car.fade = 1; car.direct = false; car.path = [];
        car.throttle = 0; car.handbrake = false;
      }
    }
  }
}

function updatePoliceCars(dt) {
  const playerCar = getDrivingCar();
  const p = game.player;
  for (const car of game.policeCars) {
    car.collisionCd = Math.max(0, car.collisionCd - dt);
    car.hitCd = Math.max(0, car.hitCd - dt);
    if (car.status === 'retreat') {
      // 失去目标：松开油门靠惯性淡出，不突然消失、也不瞬移
      car.retreatT += dt;
      car.fade = Math.max(0, 1 - car.retreatT / 1.5);
      updateVehicleDynamics(car, { throttle: 0, steer: 0, handbrake: false }, dt);
      car.throttle = 0; car.handbrake = false; car.braking = false;
      continue;
    }
    const txPlayer = playerCar ? playerCar.x : p.x, tyPlayer = playerCar ? playerCar.y : p.y;
    const distPlayer = Math.hypot(txPlayer - car.x, tyPlayer - car.y);
    const los = !segmentBlocked(car.x, car.y, txPlayer, tyPlayer);
    // 只在玩家真正开车、且有直线视线时才允许脱离路网直冲；否则老老实实沿路网开
    if (playerCar) {
      if (car.direct) {
        if (!los || distPlayer > POLICE_CAR_DIRECT_LOST) { car.direct = false; car.navTimer = 0; }
      } else if (los && distPlayer < POLICE_CAR_DIRECT_RANGE) {
        car.direct = true; car.path = [];
      }
    } else car.direct = false;

    car.navTimer -= dt;
    if (!car.direct && car.navTimer <= 0) planPoliceCarRoute(car);

    let tx, ty, direct = false;
    if (car.direct && playerCar) {
      direct = true;
      // 轻微预判提前量，让警车更像在拦截而不是永远追车尾
      const lead = 0.07;
      tx = playerCar.x + playerCar.vx * lead; ty = playerCar.y + playerCar.vy * lead;
    } else if (car.path.length > 0) {
      const node = ROAD_NODES[car.path[0]];
      tx = node.x; ty = node.y;
    } else {
      // 已经到目标路口、玩家又不在附近可见范围：停车待命（发动机怠速），等下一次重规划
      updateVehicleDynamics(car, { throttle: 0, steer: 0, handbrake: Math.hypot(car.vx, car.vy) > 1 }, dt);
      car.throttle = 0; car.handbrake = false; car.braking = false;
      continue;
    }

    const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
    const angErr = angleDelta(car.angle, desiredAngle);
    const distT = Math.hypot(tx - car.x, ty - car.y);
    // PD 转向：P 项纠航向偏差，D 项用当前偏航角速度抑制高速摆动，避免警车在直道上左右画龙撞墙
    const steer = clamp(angErr * 1.85 - (car.yawRate || 0) * 0.48, -1, 1);
    let targetSpeed = car.maxSpeed;
    if (direct) {
      if (Math.abs(angErr) > 0.45) targetSpeed *= clamp(1 - (Math.abs(angErr) - 0.45) * 0.9, 0.38, 1);
    } else {
      if (Math.abs(angErr) > 0.35) targetSpeed *= clamp(1 - (Math.abs(angErr) - 0.35) * 1.0, 0.35, 1);
      // 看下一个路口是不是要转弯：是的话提前 220px 开始收油/刹车，把车速压到能画过 90° 弯的 30% 左右
      if (car.path.length > 1 && distT < 220) {
        const a = ROAD_NODES[car.path[0]], b = ROAD_NODES[car.path[1]];
        const turn = Math.abs(angleDelta(Math.atan2(a.y - car.y, a.x - car.x), Math.atan2(b.y - a.y, b.x - a.x)));
        const approach = clamp(1 - distT / 220, 0, 1);
        targetSpeed *= lerp(1, 0.30, clamp(turn / 1.2, 0, 1) * approach);
      }
    }
    const fwd = car.forwardSpeed;
    let throttle = 0;
    if (fwd < targetSpeed - 14) throttle = 1;
    else if (fwd > targetSpeed + 20) throttle = -1;
    // 车头方向已经完全背对目标、且速度还很快时先减速再掉头（不原地倒转）
    updateVehicleDynamics(car, { throttle, steer, handbrake: false }, dt);

    // 到达当前目标节点：切换下一个节点；注意只在非 direct 时结算，避免冲刺时被误清空
    if (!car.direct && car.path.length > 0) {
      const node = ROAD_NODES[car.path[0]];
      if (Math.hypot(node.x - car.x, node.y - car.y) < POLICE_CAR_ARRIVE) {
        car.path.shift();
        car.lastNodeReached = node.id;
      }
    }

    // 卡死恢复：连续被挡/几乎不动超过阈值就重新投放到远处节点，绝不让警车永远卡住
    if (car.blocked || (Math.abs(car.speed) < 10 && throttle > 0)) car.stuckT += dt;
    else car.stuckT = Math.max(0, car.stuckT - dt * 2);
    if (car.stuckT > 1.0) respawnPoliceCar(car);
  }
  for (let i = game.policeCars.length - 1; i >= 0; i--) {
    const car = game.policeCars[i];
    if (car.status === 'retreat' && car.fade <= 0) game.policeCars.splice(i, 1);
  }
}

/** 车辆撞到行人/步行警员：不涉及生命值，给惊慌/减速/火花/音效等反馈 */
function updateVehiclePeopleInteractions(dt) {
  for (const car of game.cars) {
    const sp = Math.hypot(car.vx, car.vy);
    if (sp < CAR_HIT_NPC_SPEED) continue;
    // 行人：被撞惊慌、跳字、车轻微掉速；同一个行人 0.8 秒内只触发一次
    for (const n of game.npcs) {
      if (n.hitAt && game.time < n.hitAt) continue;
      if (!circleHitsOBB(n.x, n.y, 11, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth)) continue;
      n.hitAt = game.time + CAR_HIT_COOLDOWN;
      n.panic = 2.6; n.bubble = 1.2; n.bubbleType = 'stung';
      car.vx *= 0.92; car.vy *= 0.92; car.speed = Math.hypot(car.vx, car.vy);
      addFloatText(n.x, n.y - 32, '哎哟！', '#ffd9a8', 13, 0.7);
      if (car.hitCd <= 0) {
        car.hitCd = CAR_COLLISION_CD * 1.5;
        Sound.collision(clamp(sp / 390, 0.15, 0.5));
        spawnSparks(n.x, n.y, '#ffe0b0', 4);
        if (car.id === game.drivingCarId) { game.shake = Math.max(game.shake, 0.1); game.shakeMag = Math.max(game.shakeMag || 0, 3.5); }
      }
    }
    // 步行警员：被撞会被顶开、丢线索并让车明显掉速，但不会因为车撞警员就直接加星/结束游戏
    for (const c of game.cops) {
      if (c.status === 'retreat') continue;
      if (c.vehicleHitAt && game.time < c.vehicleHitAt) continue;
      if (!circleHitsOBB(c.x, c.y, 14, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth)) continue;
      c.vehicleHitAt = game.time + CAR_HIT_COOLDOWN;
      const q = pointToOBB(c.x, c.y, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth);
      let nx = q.nx, ny = q.ny; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      moveCop(c, nx * 22, ny * 22);
      c.tx = null; c.ty = null; c.stuckT = 0;
      car.vx *= 0.78; car.vy *= 0.78; car.speed = Math.hypot(car.vx, car.vy);
      addFloatText(c.x, c.y - 32, '哎哟！', '#ffe0a8', 13, 0.7);
      if (car.hitCd <= 0) {
        car.hitCd = CAR_COLLISION_CD * 1.5;
        Sound.collision(clamp(sp / 390, 0.2, 0.65));
        spawnSparks(c.x, c.y, '#ffe0b0', 6);
        if (car.id === game.drivingCarId) { game.shake = Math.max(game.shake, 0.16); game.shakeMag = Math.max(game.shakeMag || 0, 4.5); }
      }
    }
  }
}

function updateVehicleTimers(dt) {
  for (const car of game.cars.concat(game.policeCars)) {
    if (car.collisionCd > 0) car.collisionCd = Math.max(0, car.collisionCd - dt);
    if (car.accelSoundCd > 0) car.accelSoundCd = Math.max(0, car.accelSoundCd - dt);
    if (car.hitCd > 0) car.hitCd = Math.max(0, car.hitCd - dt);
    if (car.robAnim > 0) car.robAnim = Math.max(0, car.robAnim - dt);
  }
}

/** 按当前通缉星数同步警力：★ 越多，追捕警员越多；逃出通缉时追兵撤退 */
function syncPolice() {
  const p = game.player;
  if (game.stars > 0) {
    // 巡逻中的警员立刻响应警情
    for (const c of game.cops) {
      if (c.status === 'patrol') {
        c.status = 'chase'; c.route = null; c.s = 0;
        c.tx = null; c.ty = null; c.direct = false; c.stuckT = 0;
      }
    }
    const active = game.cops.filter(c => c.status === 'chase');
    const target = CHASE_COUNT[game.stars];
    if (active.length > target) {
      // 消星后：让离玩家最远的几名警员失去线索、退场
      active.sort((a, b) => dist2(b.x, b.y, p.x, p.y) - dist2(a.x, a.y, p.x, p.y));
      for (let i = target; i < active.length; i++) {
        const c = active[i];
        c.status = 'retreat'; c.retreatT = 0; c.fade = 1; c.tx = null; c.direct = false;
      }
    } else {
      // 升星后：从远处道路调来增援
      const add = target - active.length;
      for (let i = 0; i < add; i++) game.cops.push(spawnChaser());
    }
  } else {
    // 通缉清零：所有警员撤退，稍后再恢复巡逻
    for (const c of game.cops) {
      if (c.status !== 'retreat') {
        c.status = 'retreat'; c.retreatT = 0; c.fade = 1; c.tx = null; c.direct = false;
      }
    }
    game.policeRespawn = Math.max(game.policeRespawn, 0.9);
  }
  // 2.0：按通缉星同步警车（3★=1、4★=2、5★=3；降星/清零时退场）
  syncPoliceCars();
  updateWantedHUD();
}

/* ---------------- 空格：攻击 / 抢钱 ---------------- */
function nearestRobbable(maxDist) {
  const p = game.player;
  let best = null, bd = maxDist * maxDist;
  for (const n of game.npcs) {
    if (n.money <= 0 || n.refill > 0) continue;
    const d = dist2(p.x, p.y, n.x, n.y);
    if (d <= bd) { bd = d; best = n; }
  }
  return best;
}
function nearestEmptyNpc(maxDist) {
  const p = game.player;
  let best = null, bd = maxDist * maxDist;
  for (const n of game.npcs) {
    if (n.refill <= 0) continue;
    const d = dist2(p.x, p.y, n.x, n.y);
    if (d <= bd) { bd = d; best = n; }
  }
  return best;
}

/* ---------------- 3.0 车辆犯罪：车窗抢劫 ----------------
   共用：commitRobbery 负责发钱 / 清空钱包 / 通缉 +1★ / 警察响应；步行与车内都走它。
   独立：evaluateVehicleRobbery 只负责判定「现在按空格能不能抢到谁」。 */

/** 车身到 NPC 的连线是否被建筑或其它车辆挡住（不允许隔墙 / 隔车抢劫） */
function carRobOccluded(car, npc) {
  if (segmentBlocked(car.x, car.y, npc.x, npc.y)) return true;
  const dx = npc.x - car.x, dy = npc.y - car.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return false;
  const steps = Math.max(2, Math.ceil(d / 6));
  const vehicles = game.cars.concat(game.policeCars);
  const reachGuard = car.spec.halfLength + CAR_ROB_LENGTH_PAD + car.spec.halfWidth + CAR_ROB_SIDE_REACH + 12;
  for (const other of vehicles) {
    if (other === car) continue;
    if (Math.hypot(other.x - car.x, other.y - car.y) > reachGuard + other.spec.halfLength) continue;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = car.x + dx * t, py = car.y + dy * t;
      if (circleHitsOBB(px, py, 0.5, other.x, other.y, other.angle, other.spec.halfLength, other.spec.halfWidth)) return true;
    }
  }
  return false;
}

/**
 * 评估当前驾驶状态下能否实施车窗抢劫（不修改任何玩法状态）。
 * - 低速：车辆总速度 ≤ CAR_ROB_MAX_SPEED（3.1 实测定值；HUD 用 km/h 提示，调试值仍是 px/s）
 * - 位置：把 NPC 换算到车身局部坐标；必须位于车侧（左/右），沿车身方向不能超出半个车长太多
 * - 视线：车身→NPC 不能被建筑或其它车辆挡住
 * 返回的 target 是满足位置+视线且有 $ 的最近 NPC（速度太快时仍会返回 target，供 HUD 提示「减速再抢」）。
 */
function evaluateVehicleRobbery(car, detailed = false) {
  if (!car) {
    return {
      active: false, carId: null, speed: 0, speedKmh: 0, speedLimit: CAR_ROB_MAX_SPEED, lowSpeed: false,
      targetId: null, targetMoney: 0, side: 0, targetLocal: null, canRob: false, code: 'not_driving', kind: 'muted',
      hint: '', occluded: false, emptyNear: false, ...(detailed ? { near: [] } : {}),
    };
  }
  const speed = Math.hypot(car.vx, car.vy);
  const lowSpeed = Number.isFinite(speed) && speed <= CAR_ROB_MAX_SPEED + 1e-6;
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  const hl = car.spec.halfLength, hw = car.spec.halfWidth;
  let target = null, bestScore = Infinity, targetSide = 0, targetLocal = null;
  let occluded = false, emptyNear = false, robbableInZone = false;
  const near = detailed ? [] : null;

  for (const n of game.npcs) {
    const dx = n.x - car.x, dy = n.y - car.y;
    const lx = dx * ca + dy * sa;      // 沿车头方向（前正后负）
    const ly = -dx * sa + dy * ca;     // 车的局部 +y 是右侧
    const lateral = Math.abs(ly);
    const inSideZone = Math.abs(lx) <= hl + CAR_ROB_LENGTH_PAD &&
      lateral >= hw - CAR_ROB_SIDE_INSET && lateral <= hw + CAR_ROB_SIDE_REACH;
    if (!inSideZone) continue;

    const side = ly >= 0 ? 1 : -1;
    const robbable = n.money > 0 && n.refill <= 0;
    let reason = 'ok';
    let eligible = false;
    if (!robbable) {
      reason = 'empty'; emptyNear = true;
    } else if (carRobOccluded(car, n)) {
      reason = 'occluded'; occluded = true;
    } else {
      eligible = true; robbableInZone = true;
      // 优先离车身侧面最近的目标；同等距离靠车头更顺手
      const score = Math.max(0, lateral - hw) + Math.abs(lx) * 0.25;
      if (score < bestScore) { bestScore = score; target = n; targetSide = side; targetLocal = { lx: +lx.toFixed(1), ly: +ly.toFixed(1) }; }
    }
    if (detailed) {
      near.push({
        id: n.id, x: +n.x.toFixed(1), y: +n.y.toFixed(1), lx: +lx.toFixed(1), ly: +ly.toFixed(1),
        side, inSide: true, robbable, reason, eligible, distance: +Math.max(0, lateral - hw).toFixed(1),
      });
    }
  }

  // 反馈只优化这行字与配色：可抢 / 需要减速 / 障碍 / 空钱包 / 无目标。
  // 码表显示 km/h，这里的限速也用 km/h，避免玩家在心算 px/s 时错过稍纵即逝的侧窗。
  const limitKmh = CAR_ROB_SPEED_LIMIT_KMH;
  let code, kind, hint;
  if (target) {
    if (lowSpeed) {
      code = 'ready'; kind = 'ready';
      hint = `可以抢！按 空格 车窗抢劫 · 目标 $${target.money}`;
    } else {
      code = 'too_fast'; kind = 'fast';
      hint = `车速太快（${Math.round(vehicleSpeedKmh(speed))} km/h）· 减速到 ${limitKmh} km/h 以下再抢`;
    }
  } else if (occluded) {
    code = 'occluded'; kind = 'muted'; hint = '隔着障碍，够不到路人';
  } else if (emptyNear) {
    code = 'empty'; kind = 'muted'; hint = '路人的钱包已经空了 · 等 TA 缓过来';
  } else if (!lowSpeed && robbableInZone) {
    code = 'too_fast'; kind = 'fast'; hint = `车速太快 · 减速到 ${limitKmh} km/h 以下再抢`;
  } else {
    code = 'no_target'; kind = 'muted'; hint = `附近没有可互动目标 · 靠到路人侧面（≤ ${limitKmh} km/h）`;
  }

  return {
    active: true, carId: car.id, speed: +speed.toFixed(2), speedKmh: vehicleSpeedKmh(speed), speedLimit: CAR_ROB_MAX_SPEED,
    lowSpeed, targetId: target ? target.id : null, targetMoney: target ? target.money : 0,
    side: target ? targetSide : 0, targetLocal, canRob: !!(lowSpeed && target),
    code, kind, hint, occluded, emptyNear, anyRobbableInZone: robbableInZone,
    target: target || null, ...(detailed ? { near } : {}),
  };
}

/** 把评估结果转成可安全序列化给调试接口的纯对象（去掉 NPC / 车辆对象引用） */
function publicCarRobEval(e) {
  if (!e) return null;
  const out = {
    active: !!e.active, carId: e.carId ?? null, speed: e.speed ?? 0, speedKmh: e.speedKmh ?? 0,
    speedLimit: e.speedLimit ?? CAR_ROB_MAX_SPEED, lowSpeed: !!e.lowSpeed,
    targetId: e.targetId ?? null, targetMoney: e.targetMoney ?? 0, side: e.side ?? 0,
    targetLocal: e.targetLocal ? { ...e.targetLocal } : null, canRob: !!e.canRob,
    code: e.code || 'no_target', kind: e.kind || 'muted', hint: e.hint || '',
    occluded: !!e.occluded, emptyNear: !!e.emptyNear,
  };
  if (Array.isArray(e.near)) out.near = e.near.map(n => ({ ...n }));
  return out;
}

/**
 * 共用抢劫结算（步行与车内都走这里）：
 * 清空钱包 → 冷却 24~36 秒 → NPC 惊慌 → 加现金 → 飘字/金币 → 每单 +1★ → 现有 syncPolice 响应。
 * opts: { source:'foot'|'car', car, side, scareNearby }
 */
function commitRobbery(target, opts = {}) {
  if (!target || target.money <= 0 || target.refill > 0) return null;
  const p = game.player;
  const source = opts.source === 'car' ? 'car' : 'foot';
  const amount = target.money;

  target.money = 0;
  target.refill = WALLET_REFILL_MIN + Math.random() * WALLET_REFILL_SPAN;
  target.panic = 2.0;
  target.bubble = 1.0;
  target.bubbleType = 'stung';
  target.lastRobbedAt = game.time;
  target.lastRobbedBy = source;

  if (source === 'car' && opts.car) {
    game.carRobs += 1;
    opts.car.robAnim = CAR_ROB_ANIM;
    opts.car.robSide = opts.side || 1;
  }
  game.cash += amount;
  game.robs += 1;
  game.shake = source === 'car' ? 0.12 : 0.16;
  game.shakeMag = source === 'car' ? 3.2 : 4.5;
  Sound.loot();
  spawnCoins(target.x, target.y, amount);
  addFloatText(target.x, target.y - 24, '+$' + amount, '#ffe18a', 19, 1.05);
  updateMoneyHUD(true);

  let starGained = false;
  if (game.stars < MAX_STARS) {
    game.stars += 1;
    game.maxStars = Math.max(game.maxStars, game.stars);
    starGained = true;
    Sound.starUp(game.stars);
    syncPolice();
    animateNewStar(game.stars);
    showWantedBanner(game.stars);
  } else {
    const anchor = source === 'car' && opts.car ? opts.car : p;
    addFloatText(anchor.x, anchor.y - (source === 'car' ? 42 : 32), '已是五星通缉！', '#ff98aa', 13, 1.0);
  }

  // 车内作案：附近 NPC 惊慌（只加速逃跑，不改变钱包/路线）
  const scaredIds = [];
  if (opts.scareNearby) {
    for (const other of game.npcs) {
      if (other === target) continue;
      if (Math.hypot(other.x - target.x, other.y - target.y) <= CAR_ROB_PANIC_RADIUS) {
        other.panic = Math.max(other.panic, 1.6);
        scaredIds.push(other.id);
      }
    }
  }
  return { success: true, source, amount, targetId: target.id, cash: game.cash, robs: game.robs, stars: game.stars, starGained, scaredIds };
}

/** 哪些非撤退警员在目击范围内且视线通畅（用于犯罪暴露反馈，不另建通缉系统） */
function collectVehicleRobWitnesses(target) {
  const ids = [];
  for (const c of game.cops) {
    if (c.status === 'retreat') continue;
    if (Math.hypot(c.x - target.x, c.y - target.y) > CAR_ROB_WITNESS_RANGE) continue;
    if (!segmentBlocked(c.x, c.y, target.x, target.y)) ids.push(c.id);
  }
  for (const pc of game.policeCars) {
    if (pc.status === 'retreat' || pc.fade <= 0) continue;
    if (Math.hypot(pc.x - target.x, pc.y - target.y) > CAR_ROB_WITNESS_RANGE) continue;
    if (!segmentBlocked(pc.x, pc.y, target.x, target.y)) ids.push('police-car-' + pc.id);
  }
  return ids;
}

/** 执行一次车窗抢劫尝试（调用前由 tryAttack 处理攻击冷却并置 attackCd）；返回详细结果供调试/测试 */
function tryVehicleRobbery() {
  const car = getDrivingCar();
  if (!car) return { attempted: false, success: false, reason: 'not_driving' };
  const evalr = evaluateVehicleRobbery(car);
  game.carRobEval = evalr;
  const time = +game.time.toFixed(2);

  // 1) 侧窗里有可抢目标、但车速超过上限：拒绝并明确提示减速（高速掠过绝不发钱）
  if (evalr.target && !evalr.lowSpeed) {
    const text = `车速太快（${Math.round(vehicleSpeedKmh(evalr.speed))} km/h）！减到 ${CAR_ROB_SPEED_LIMIT_KMH} km/h 以下再抢`;
    game.carRobMsg = { text, kind: 'bad', until: game.time + 1.8 };
    addFloatText(car.x, car.y - 40, '太快了，抓不到！', '#ffd9a8', 13, 0.9);
    Sound.deny();
    game.lastCarRob = { success: false, reason: 'too_fast', code: evalr.code, speed: evalr.speed, targetId: evalr.targetId, time };
    return { attempted: true, ...game.lastCarRob, message: text };
  }

  // 2) 没有合法目标：隔墙 / 空钱包 / 附近没人，分别给出明确反馈。
  //    先判断目标再判断车速：没人在窗边时空按空格只提示「没有目标」，不误报超速。
  if (!evalr.target) {
    let text, reason = evalr.code;
    if (reason === 'occluded') {
      text = '隔着墙或障碍，抢不到！';
      addFloatText(car.x, car.y - 40, '隔着障碍！', '#cfd4e8', 12, 0.85);
      Sound.swing();
    } else if (reason === 'empty') {
      text = '这个路人的钱包已经空了';
      Sound.empty();
    } else {
      reason = reason === 'too_fast' ? 'too_fast' : 'no_target';
      text = `附近没有可下手的目标 · 靠到路人侧面（≤ ${CAR_ROB_SPEED_LIMIT_KMH} km/h）`;
      Sound.swing();
    }
    game.carRobMsg = { text, kind: 'bad', until: game.time + 1.8 };
    game.lastCarRob = { success: false, reason, code: evalr.code, speed: evalr.speed, targetId: evalr.targetId, time };
    return { attempted: true, ...game.lastCarRob, message: text };
  }

  // 3) 目标存在但（理论上）速度不合格：同样绝不出手，保证所有入口都无法绕过限速
  if (!evalr.lowSpeed) {
    const text = `车速太快（${Math.round(vehicleSpeedKmh(evalr.speed))} km/h）！减到 ${CAR_ROB_SPEED_LIMIT_KMH} km/h 以下再抢`;
    game.carRobMsg = { text, kind: 'bad', until: game.time + 1.8 };
    Sound.deny();
    game.lastCarRob = { success: false, reason: 'too_fast', code: 'too_fast', speed: evalr.speed, targetId: evalr.targetId, time };
    return { attempted: true, ...game.lastCarRob, message: text };
  }

  // 3) 成功：复用共用抢劫结算；目击者在结算前采样（此时状态仍是现场状态）
  const target = evalr.target;
  const witnessIds = collectVehicleRobWitnesses(target);
  const witnessed = witnessIds.length > 0;
  const committed = commitRobbery(target, { source: 'car', car, side: evalr.side || 1, scareNearby: true });
  if (!committed) {
    game.carRobMsg = { text: '钱包已经空了', kind: 'bad', until: game.time + 1.6 };
    return { attempted: true, success: false, reason: 'empty', time };
  }
  const starText = committed.starGained ? '通缉 +1★' : `已是 ${MAX_STARS}★ 通缉`;
  const text = `得手 +$${committed.amount} · ${starText} · ${witnessed ? '被警员目击！' : '路人尖叫，有人报案'}`;
  game.carRobMsg = { text, kind: 'ok', until: game.time + 2.4 };
  game.lastCarRob = {
    success: true, source: 'car', targetId: target.id, amount: committed.amount, cash: committed.cash, robs: committed.robs,
    stars: committed.stars, starGained: committed.starGained, side: evalr.side, speed: evalr.speed, lowSpeed: true,
    witnessed, witnessIds: witnessIds.slice(), scaredIds: committed.scaredIds.slice(), time,
  };
  return { attempted: true, ...game.lastCarRob, message: text };
}

/** 空格统一入口：步行 = 原版抢劫/空挥；驾驶 = 车窗抢劫。返回值仍是 boolean（调试接口另有详细结果） */
function tryAttack() {
  if (game.state !== 'playing' || game.attackCd > 0) return false;
  if (game.drivingCarId !== null) {
    const car = getDrivingCar();
    if (!car) return false;
    game.attackCd = ATTACK_COOLDOWN;
    return !!tryVehicleRobbery().success;
  }
  const p = game.player;
  game.attackCd = ATTACK_COOLDOWN;
  p.attackAnim = ATTACK_ANIM;
  const target = nearestRobbable(PICK_RADIUS);
  if (!target) {
    Sound.swing();
    const empty = nearestEmptyNpc(PICK_RADIUS);
    if (empty) {
      Sound.empty();
      addFloatText(empty.x, empty.y - 30, '钱包空空…', '#d5d8e8', 12, 0.8);
    }
    return false;
  }
  // 立刻转向目标并得手；所有奖励/通缉/通缉星联动都在 commitRobbery 里，与 3.0 车内抢劫共用
  p.angle = Math.atan2(target.y - p.y, target.x - p.x);
  commitRobbery(target, { source: 'foot' });
  return true;
}

function showWantedBanner(level) {
  const starsTxt = '★'.repeat(level);
  if (level >= MAX_STARS) {
    showBanner('全城通缉 ' + starsTxt, '全体警力出动——快找绿色藏身处！', 'pink');
  } else if (level === 1) {
    showBanner('通缉等级 ' + starsTxt, `有人报了警 · ${CHASE_COUNT[level]} 名警员出动`, 'red');
  } else if (level >= 3 && POLICE_CAR_COUNT[level] > 0) {
    showBanner('通缉升级 ' + starsTxt, `${CHASE_COUNT[level]} 名警员 + ${POLICE_CAR_COUNT[level]} 辆警车追捕`, level >= 4 ? 'pink' : 'red');
  } else {
    showBanner('通缉升级 ' + starsTxt, `${CHASE_COUNT[level]} 名警员追捕 · 他们更快了`, 'red');
  }
}

/* ---------------- 藏身处：待在绿色区域里逐个消星 ---------------- */
function updateHideout(dt) {
  const p = game.player;
  // 2.0：藏身处只对步行生效。车既开不进去，坐在车里也不能消星；必须下车才行
  if (game.drivingCarId !== null) {
    game.inHideout = false; game.activeHideout = null; game.hideTimer = 0;
    return;
  }
  const h = getHideoutAt(p.x, p.y);
  game.inHideout = !!h;
  game.activeHideout = h;
  if (h && game.stars > 0) {
    game.hideTimer += dt;
    if (game.hideTimer >= HIDE_STAR_TIME) {
      game.hideTimer -= HIDE_STAR_TIME;
      if (game.hideTimer < 0) game.hideTimer = 0;
      loseStar();
    }
  } else {
    game.hideTimer = 0;
  }
}

function loseStar() {
  const p = game.player;
  if (game.stars <= 0) return;
  game.stars -= 1;
  Sound.starDown();
  spawnSparks(p.x, p.y, '#7bf2b4', 10);
  addFloatText(p.x, p.y - 28, '−1 ★', '#8bffc1', 19, 1.0);
  if (game.stars > 0) {
    showBanner('甩掉一条尾巴', `还剩 ${game.stars} ★ · 继续藏好，别出声`, 'green');
    syncPolice();
  } else {
    game.hideTimer = 0;
    Sound.escape();
    spawnSparks(p.x, p.y, '#b2ffd4', 16);
    showBanner('脱身成功', '警员失去了目标 · 风声过去了', 'green');
    syncPolice();
  }
}

/* ---------------- 逮捕判定 ---------------- */
function checkArrest() {
  if (game.inHideout || game.state !== 'playing') return;
  const p = game.player;
  const playerCar = getDrivingCar();
  if (playerCar) {
    // ---- 驾驶状态：不沿用步行 34px 判定 ----
    // 1) 警车：用两辆车的 OBB SAT（带少量宽容 pad）判定实际接触/贴身，碰到即被别停
    for (const pc of game.policeCars) {
      if (pc.status === 'retreat' || pc.fade <= 0) continue;
      if (obbHitsOBB(pc, playerCar, 9)) { arrest(pc); return; }
    }
    // 2) 步行警员：只有车几乎停下（<35px/s）且警员贴到车门旁、视线无遮挡时才拉门逮捕；
    //    行驶中的车不会因 34px 内有个步行警察就被抓
    const carSpeed = Math.hypot(playerCar.vx, playerCar.vy);
    if (carSpeed < CAR_FOOT_ARREST_SPEED) {
      for (const c of game.cops) {
        if (c.status === 'retreat') continue;
        const near = circleHitsOBB(c.x, c.y, CAR_FOOT_ARREST_PAD, playerCar.x, playerCar.y, playerCar.angle, playerCar.spec.halfLength, playerCar.spec.halfWidth);
        if (!near) continue;
        if (segmentBlocked(c.x, c.y, playerCar.x, playerCar.y)) continue;
        arrest(c);
        return;
      }
    }
    return;
  }
  // ---- 步行状态：完全沿用 v1 的 34px + 视线遮挡规则 ----
  for (const c of game.cops) {
    if (c.status === 'retreat') continue;
    const dx = c.x - p.x, dy = c.y - p.y;
    if (dx * dx + dy * dy > ARREST_DIST * ARREST_DIST) continue;
    if (segmentBlocked(c.x, c.y, p.x, p.y)) continue;
    arrest(c);
    return;
  }
}

function arrest(cop) {
  if (game.state !== 'playing') return;
  game.state = 'over';
  game.arrestingCop = cop;
  clearKeys();
  game.shownCash = game.cash;
  game.danger = 0;
  game.shake = 0.5; game.shakeMag = 12;
  Sound.silenceLoops();
  Sound.arrest();
  updateMoneyHUD(false);
  updatePromptHidden();
  triggerArrestFlash();
  showGameOverScreen(cop);
}

/* ---------------- 粒子与飘字 ---------------- */
function addFloatText(x, y, text, color, size, life) {
  game.particles.push({ kind: 'text', x, y, vx: 0, vy: -30, text, color, size: size || 15, life: life || 0.9, maxLife: life || 0.9 });
}
function spawnCoins(x, y, amount) {
  const count = 8 + Math.min(5, Math.floor(amount / 28));
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU, sp = 55 + Math.random() * 135;
    game.particles.push({
      kind: 'coin', x: x + (Math.random() - 0.5) * 10, y: y - 4 + (Math.random() - 0.5) * 10,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.8 - 28,
      r: 3.1 + Math.random() * 1.7, angle: Math.random() * TAU, spin: (Math.random() - 0.5) * 12,
      life: 0.62 + Math.random() * 0.28, maxLife: 0.9,
    });
  }
  spawnSparks(x, y, '#ffe28a', 6);
}
function spawnSparks(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU, sp = 35 + Math.random() * 115;
    game.particles.push({
      kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 14,
      r: 1.6 + Math.random() * 2.4, color, life: 0.38 + Math.random() * 0.32, maxLife: 0.7,
    });
  }
}
function spawnDust(x, y) {
  game.particles.push({
    kind: 'dust', x, y, vx: (Math.random() - 0.5) * 18, vy: (Math.random() - 0.5) * 18 - 6,
    r: 3 + Math.random() * 3, life: 0.34, maxLife: 0.34,
  });
}
function spawnSpawnRing(x, y) {
  game.particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, r: 9, speed: 70, color: '#ff5c79', life: 0.42, maxLife: 0.42 });
  game.particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, r: 4, speed: 90, color: '#58c8ff', life: 0.42, maxLife: 0.42 });
}
function updateParticles(dt) {
  const ps = game.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) { ps.splice(i, 1); continue; }
    if (p.kind === 'coin') {
      p.x += p.vx * dt; p.y += p.vy * dt;
      const drag = Math.exp(-3.4 * dt);
      p.vx *= drag; p.vy = p.vy * drag + 26 * dt;
      p.angle += p.spin * dt;
    } else if (p.kind === 'spark') {
      p.x += p.vx * dt; p.y += p.vy * dt;
      const drag = Math.exp(-4.2 * dt);
      p.vx *= drag; p.vy *= drag;
    } else if (p.kind === 'dust') {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.r += dt * 7;
    } else if (p.kind === 'smoke') {
      p.x += p.vx * dt; p.y += p.vy * dt;
      const drag = Math.exp(-2.2 * dt);
      p.vx *= drag; p.vy *= drag;
      p.r += dt * 11;
    } else if (p.kind === 'skid') {
      // 胎痕静止留在地面，只随时间淡出
    } else if (p.kind === 'ring') {
      p.r += p.speed * dt;
    } else if (p.kind === 'text') {
      p.y += p.vy * dt;
      p.vy *= Math.exp(-1.8 * dt);
    }
  }
  if (ps.length > 360) ps.splice(0, ps.length - 360);
}

/* ---------------- 摄像机 ----------------
   3.1：镜头允许越出地图边缘（地图外画为夜色海湾）。以前镜头死贴世界边界，玩家走到角落/东岸或南港车场时
   会被压到屏幕最边上，正好被左上角现金、右下角小地图或底部驾驶 HUD 挡住；现在玩家始终留在屏幕中央附近，
   四个 HUD 区域永远不会盖住车和人。 */
function snapCameraToPlayer() {
  const p = game.player;
  if (!p) return;
  cam.x = p.x;
  cam.y = p.y;
}
function updateCamera(dt) {
  const p = game.player;
  // 保留原有的速度前瞻（朝行驶方向多看一点），但不再把镜头夹回世界矩形里
  const tx = p.x + p.vx * 0.13;
  const ty = p.y + p.vy * 0.13;
  const k = 1 - Math.exp(-dt * 6.2);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
}

/* ---------------- 发动机/警笛持续音：每帧只改参数，不新建节点 ---------------- */
function updateVehicleAudio() {
  const car = getDrivingCar();
  if (car) {
    const maxSpeed = car.maxSpeed || car.spec.maxSpeed;
    const rpm = clamp(Math.abs(car.forwardSpeed) / maxSpeed, 0, 1);
    const load = clamp(Math.abs(car.throttle), 0, 1);
    Sound.updateEngine(rpm, load, true);
  } else {
    Sound.updateEngine(0, 0, false);
  }
  const p = game.player;
  let nearest = Infinity, sirenCar = null;
  for (const pc of game.policeCars) {
    if (pc.status === 'retreat' || pc.fade <= 0) continue;
    const d = Math.hypot(pc.x - p.x, pc.y - p.y);
    if (d < nearest) { nearest = d; sirenCar = pc; }
  }
  game.sirenCar = sirenCar;
  const sirenOn = !!sirenCar && game.stars >= 3;
  const intensity = sirenOn ? clamp(1 - nearest / 560, 0.15, 1) : 0;
  Sound.updateSiren(sirenOn, intensity);
}

/* ---------------- 主更新 ---------------- */
function updateGame(dt) {
  const p = game.player;
  game.time += dt;
  if (game.attackCd > 0) game.attackCd = Math.max(0, game.attackCd - dt);
  if (game.driveWarn && game.time >= game.driveWarnUntil) { game.driveWarn = ''; game.driveWarnUntil = 0; }
  updateVehicleTimers(dt);

  // 玩家：在驾驶座里就只更新车辆，步行角色隐藏；否则正常步行（并会被停着的车挡住）
  if (game.drivingCarId !== null) updateDriving(dt);
  else updatePlayer(dt);
  updateNpcs(dt);
  updateFreeCars(dt);

  // 玩家（或所驾驶的车辆）换格或短间隔后重算步行警察用的 BFS 流场
  flowAge += dt;
  const key = navCellKey(p.x, p.y);
  if (flowAge >= NAV_REBUILD_INTERVAL || (key !== game.flowPlayerKey && flowAge >= 0.05)) {
    rebuildFlow(p.x, p.y);
    game.flowPlayerKey = key;
  }

  updateCops(dt);
  updatePoliceCars(dt);
  updateVehiclePeopleInteractions(dt);
  updateHideout(dt);
  checkArrest();
  if (game.state !== 'playing') return;

  updateParticles(dt);
  updateCamera(dt);
  updateVehicleAudio();
  updateLiveHud(dt);
}

/** 供调试/测试使用的一步推进（不受 requestAnimationFrame 影响） */
function simulate(seconds, step = 1 / 60) {
  let left = seconds;
  while (left > 0 && game.state === 'playing') {
    const dt = Math.min(step, left);
    updateGame(dt);
    left -= dt;
  }
}

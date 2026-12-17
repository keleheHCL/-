/* ============================================================
   游戏逻辑：输入、移动、抢劫、通缉、追捕、藏身、逮捕、结算
   ============================================================ */

const keys = new Set();
const MOVE_KEY_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const STEP_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function blurActive() {
  const el = document.activeElement;
  if (el && typeof el.blur === 'function') el.blur();
}

/* ---------------- 键盘输入 ---------------- */
function handleKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const code = e.code;

  if (MOVE_KEY_CODES.has(code)) {
    if (game.state === 'playing') {
      keys.add(code);
      e.preventDefault();
    }
    return;
  }
  if (code === 'Space') {
    if (e.repeat) { if (game.state === 'playing') e.preventDefault(); return; }
    if (game.state === 'playing') { e.preventDefault(); tryAttack(); }
    else if (game.state === 'menu') { e.preventDefault(); startGame(); }
    else if (game.state === 'paused') { e.preventDefault(); resumeGame(); }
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
  if (MOVE_KEY_CODES.has(e.code)) keys.delete(e.code);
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
  game.player = makePlayer();
  game.npcs = createNpcs();
  game.cops = [spawnPatrol(0), spawnPatrol(1)];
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
  resetRun();
  game.state = 'playing';
  cam.zoom = computeZoom();
  snapCameraToPlayer();
  applyStateUI();
  updateHudForRun();
  showBanner('夜猫城 · 行动开始', '先找个路人，按 空格 下手', 'cyan');
  Sound.start();
}

function restartGame() {
  startGame();
}

function pauseGame() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  clearKeys();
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

/* ---------------- 玩家移动 ---------------- */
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
  const res = moveEntity(p, dx, dy, p.radius);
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

function tryAttack() {
  if (game.state !== 'playing' || game.attackCd > 0) return false;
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

  // 立刻转向目标并得手
  p.angle = Math.atan2(target.y - p.y, target.x - p.x);
  const amount = target.money;
  target.money = 0;
  target.refill = WALLET_REFILL_MIN + Math.random() * WALLET_REFILL_SPAN;
  target.panic = 2.0;
  target.bubble = 1.0;
  target.bubbleType = 'stung';

  game.cash += amount;
  game.robs += 1;
  game.shake = 0.16; game.shakeMag = 4.5;
  Sound.loot();
  spawnCoins(target.x, target.y, amount);
  addFloatText(target.x, target.y - 24, '+$' + amount, '#ffe18a', 19, 1.05);
  updateMoneyHUD(true);

  // 每得手一次通缉 +1 ★（封顶 5 星）；升星后立刻增加、加速追兵
  if (game.stars < MAX_STARS) {
    game.stars += 1;
    game.maxStars = Math.max(game.maxStars, game.stars);
    Sound.starUp(game.stars);
    syncPolice();
    animateNewStar(game.stars);
    showWantedBanner(game.stars);
  } else {
    addFloatText(p.x, p.y - 32, '已是五星通缉！', '#ff98aa', 13, 1.0);
  }
  return true;
}

function showWantedBanner(level) {
  const starsTxt = '★'.repeat(level);
  if (level >= MAX_STARS) {
    showBanner('全城通缉 ' + starsTxt, '全体警力出动——快找绿色藏身处！', 'pink');
  } else if (level === 1) {
    showBanner('通缉等级 ' + starsTxt, `有人报了警 · ${CHASE_COUNT[level]} 名警员出动`, 'red');
  } else {
    showBanner('通缉升级 ' + starsTxt, `${CHASE_COUNT[level]} 名警员追捕 · 他们更快了`, level >= 4 ? 'pink' : 'red');
  }
}

/* ---------------- 藏身处：待在绿色区域里逐个消星 ---------------- */
function updateHideout(dt) {
  const p = game.player;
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
    } else if (p.kind === 'ring') {
      p.r += p.speed * dt;
    } else if (p.kind === 'text') {
      p.y += p.vy * dt;
      p.vy *= Math.exp(-1.8 * dt);
    }
  }
  if (ps.length > 240) ps.splice(0, ps.length - 240);
}

/* ---------------- 摄像机 ---------------- */
function snapCameraToPlayer() {
  const p = game.player;
  const vw = view.w / cam.zoom, vh = view.h / cam.zoom;
  cam.x = vw >= WORLD.w ? WORLD.w / 2 : clamp(p.x, vw / 2, WORLD.w - vw / 2);
  cam.y = vh >= WORLD.h ? WORLD.h / 2 : clamp(p.y, vh / 2, WORLD.h - vh / 2);
}
function updateCamera(dt) {
  const p = game.player;
  const vw = view.w / cam.zoom, vh = view.h / cam.zoom;
  const lookX = clamp(p.x + p.vx * 0.13, 0, WORLD.w);
  const lookY = clamp(p.y + p.vy * 0.13, 0, WORLD.h);
  const tx = vw >= WORLD.w ? WORLD.w / 2 : clamp(lookX, vw / 2, WORLD.w - vw / 2);
  const ty = vh >= WORLD.h ? WORLD.h / 2 : clamp(lookY, vh / 2, WORLD.h - vh / 2);
  const k = 1 - Math.exp(-dt * 6.2);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
}

/* ---------------- 主更新 ---------------- */
function updateGame(dt) {
  const p = game.player;
  game.time += dt;
  if (game.attackCd > 0) game.attackCd = Math.max(0, game.attackCd - dt);

  updatePlayer(dt);
  updateNpcs(dt);

  // 玩家换格或短间隔后重算流场
  flowAge += dt;
  const key = navCellKey(p.x, p.y);
  if (flowAge >= NAV_REBUILD_INTERVAL || (key !== game.flowPlayerKey && flowAge >= 0.05)) {
    rebuildFlow(p.x, p.y);
    game.flowPlayerKey = key;
  }

  updateCops(dt);
  updateHideout(dt);
  checkArrest();
  if (game.state !== 'playing') return;

  updateParticles(dt);
  updateCamera(dt);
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

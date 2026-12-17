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
    for (const car of CARS) {
      if (overlap(a, car)) issues.push(`建筑压到汽车: 建筑 ${i}`);
    }
  }
  if (hitsObstacle(PLAYER_START.x, PLAYER_START.y, PLAYER_RADIUS)) issues.push('玩家出生点被挡住');
  for (const r of NPC_ROUTES) {
    for (const p of r.points) {
      if (hitsObstacle(p.x, p.y, 14)) issues.push('行人路线点撞到障碍');
    }
  }
  for (const r of PATROL_ROUTES) {
    for (const p of r.points) {
      if (hitsObstacle(p.x, p.y, 14)) issues.push('巡逻路线点撞到障碍');
    }
  }
  return issues;
}

/* 调试/自动化测试接口：只读取快照与设置局面，不参与正常玩法 */
window.__NEON_HEIST__ = {
  get state() { return game.state; },
  get snapshot() {
    const p = game.player;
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
      cops: game.cops.map(c => ({ id: c.id, x: +c.x.toFixed(1), y: +c.y.toFixed(1), status: c.status, fade: +c.fade.toFixed(2) })),
      npcs: game.npcs.map(n => ({ id: n.id, x: +n.x.toFixed(1), y: +n.y.toFixed(1), money: n.money, refill: +n.refill.toFixed(1), panic: +n.panic.toFixed(2) })),
      camera: { x: +cam.x.toFixed(1), y: +cam.y.toFixed(1), zoom: +cam.zoom.toFixed(3) },
      muted: game.muted,
      attackCd: +game.attackCd.toFixed(3),
    };
  },
  get city() { return { buildings: buildings.length, roads: ROADS.length, hideouts: HIDEOUTS.map(h => ({ ...h })), obstacles: OBSTACLES.length, blocks: blocks.length }; },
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
  simulate(seconds) { simulate(seconds); return this.snapshot; },
  teleport(x, y) {
    if (!game.player) return;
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
        if (hitsObstacle(x, y, PLAYER_RADIUS + 1) || getHideoutAt(x, y)) continue;
        game.player.x = x; game.player.y = y; game.player.vx = 0; game.player.vy = 0;
        rebuildFlow(x, y); game.flowPlayerKey = navCellKey(x, y); snapCameraToPlayer();
        return true;
      }
    }
    return false;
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

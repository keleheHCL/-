/* ============================================================
   DOM 界面同步 + 动态画面渲染（角色、霓虹、粒子、小地图）
   ============================================================ */

const dom = {};
let ctx = null;
let miniCtx = null;
let miniDpr = 1;
let bannerTimer = null;
const reducedMotion = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)')) || { matches: false };

const WANTED_TEXTS = [
  '风平浪静 · 巡警在远处散步',
  `小打小闹 · ${CHASE_COUNT[1]} 名警员出动`,
  `案情升级 · ${CHASE_COUNT[2]} 名警员追捕`,
  `全城戒备 · ${CHASE_COUNT[3]} 名警员 + ${POLICE_CAR_COUNT[3]} 辆警车围堵`,
  `重案通缉 · ${CHASE_COUNT[4]} 名警员 + ${POLICE_CAR_COUNT[4]} 辆警车追捕`,
  `头号公敌 · ${CHASE_COUNT[5]} 名警员 + ${POLICE_CAR_COUNT[5]} 辆警车全城搜捕`,
];

function cacheDom() {
  const $ = id => document.getElementById(id);
  dom.game = $('game'); dom.stage = $('stage');
  dom.dangerVignette = $('dangerVignette'); dom.flash = $('flash');
  dom.hud = $('hud'); dom.cashValue = $('cashValue'); dom.robCount = $('robCount'); dom.cashComment = $('cashComment');
  dom.cashCard = dom.cashValue.closest('.cash-card');
  dom.wantedCard = $('wantedCard'); dom.starsEl = $('stars'); dom.wantedText = $('wantedText'); dom.muteBtn = $('muteBtn');
  dom.starEls = Array.from(dom.starsEl.querySelectorAll('.star'));
  dom.prompt = $('prompt'); dom.promptBar = null;
  dom.driveHud = $('driveHud'); dom.driveName = $('driveName'); dom.driveType = $('driveType');
  dom.driveSpeed = $('driveSpeed'); dom.driveState = $('driveState'); dom.driveWarn = $('driveWarn');
  dom.driveInteract = $('driveInteract');
  dom.miniMap = $('miniMap');
  dom.banner = $('banner'); dom.bannerTitle = dom.banner.querySelector('strong'); dom.bannerSub = dom.banner.querySelector('span');
  dom.startScreen = $('startScreen'); dom.startBtn = $('startBtn');
  dom.pauseScreen = $('pauseScreen'); dom.resumeBtn = $('resumeBtn'); dom.restartFromPauseBtn = $('restartFromPauseBtn');
  dom.overScreen = $('overScreen'); dom.overCash = $('overCash'); dom.overRobs = $('overRobs'); dom.overStars = $('overStars');
  dom.overTime = $('overTime'); dom.overSub = $('overSub'); dom.overVerdict = $('overVerdict'); dom.restartBtn = $('restartBtn');
}

/* ---------------- 画布尺寸 / 缩放 ---------------- */
function computeZoom() {
  return clamp(Math.min(view.w / 1180, view.h / 760), 0.7, 1.25);
}
function resizeView() {
  view.w = Math.max(320, window.innerWidth || 1280);
  view.h = Math.max(320, window.innerHeight || 720);
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (dom.stage) {
    dom.stage.width = Math.max(1, Math.round(view.w * view.dpr));
    dom.stage.height = Math.max(1, Math.round(view.h * view.dpr));
    ctx = dom.stage.getContext('2d');
  }
  cam.zoom = computeZoom();
  // 3.1：镜头以玩家为中心并允许越界显示夜色海湾，缩放变化时无需再夹回世界矩形
  if (game.state === 'playing' || game.state === 'over') {
    if (game.player) snapCameraToPlayer();
  }
}
function initMinimap() {
  miniDpr = Math.min(window.devicePixelRatio || 1, 2);
  dom.miniMap.width = 200 * miniDpr;
  dom.miniMap.height = 200 * miniDpr;
  miniCtx = dom.miniMap.getContext('2d');
}

/* ---------------- 广播横幅 ---------------- */
function showBanner(title, sub, kind = 'gold') {
  if (!dom.banner) return;
  if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
  dom.banner.dataset.kind = kind;
  dom.bannerTitle.textContent = title;
  dom.bannerSub.textContent = sub;
  dom.banner.classList.remove('show');
  void dom.banner.offsetWidth; // 重启 CSS 过渡
  dom.banner.classList.add('show');
  bannerTimer = setTimeout(() => { dom.banner.classList.remove('show'); bannerTimer = null; }, 2400);
}
function hideBanner() {
  if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
  if (dom.banner) dom.banner.classList.remove('show');
}

/* ---------------- HUD 更新 ---------------- */
function cashCommentFor() {
  if (game.robs === 0) return '挑个路人，先开张';
  if (game.stars >= 5) return '全城都在找你';
  if (game.robs < 3) return '手气不错，继续？';
  if (game.cash >= 700) return '今晚收获颇丰';
  if (game.stars >= 3) return '见好就收？';
  return '趁警笛还没响';
}
function updateMoneyHUD(bump) {
  if (!dom.cashValue) return;
  dom.cashValue.textContent = formatMoney(game.shownCash);
  dom.robCount.textContent = String(game.robs);
  dom.cashComment.textContent = cashCommentFor();
  if (bump && !reducedMotion.matches && dom.cashCard && typeof dom.cashCard.animate === 'function') {
    dom.cashCard.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.065)' }, { transform: 'scale(1)' }],
      { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' }
    );
  }
}
function updateWantedHUD() {
  if (!dom.wantedCard) return;
  const s = game.stars;
  dom.wantedCard.dataset.level = String(s);
  dom.starEls.forEach((el, i) => el.classList.toggle('lit', i < s));
  dom.starsEl.setAttribute('aria-label', `${s} 星通缉`);
  dom.wantedText.textContent = WANTED_TEXTS[s] || '';
}
function animateNewStar(level) {
  if (reducedMotion.matches) return;
  const el = dom.starEls[level - 1];
  if (el && typeof el.animate === 'function') {
    el.animate(
      [{ transform: 'scale(1.9) rotate(-14deg)', filter: 'brightness(2)' }, { transform: 'scale(1) rotate(0deg)', filter: 'brightness(1)' }],
      { duration: 430, easing: 'cubic-bezier(.2,1.5,.35,1)' }
    );
  }
}
function updateMuteButton() {
  if (!dom.muteBtn) return;
  dom.muteBtn.setAttribute('aria-pressed', String(game.muted));
  dom.muteBtn.setAttribute('aria-label', game.muted ? '打开声音（M）' : '关闭声音（M）');
  dom.muteBtn.title = game.muted ? '声音：关（M）' : '声音：开（M）';
}
function resetHudForRun() {
  if (!dom.cashValue) return;
  dom.cashValue.textContent = '0';
  dom.robCount.textContent = '0';
  dom.cashComment.textContent = '挑个路人，先开张';
  dom.wantedCard.dataset.level = '0';
  dom.wantedText.textContent = WANTED_TEXTS[0];
  dom.starEls.forEach(el => el.classList.remove('lit'));
  dom.starsEl.setAttribute('aria-label', '0 星通缉');
  hideBanner();
  updatePromptHidden();
  dom.dangerVignette.style.opacity = '0';
  dom.flash.style.opacity = '0';
  updateMuteButton();
  resetDriveHud();
  if (dom.overCash) dom.overCash.innerHTML = '<small>$</small>0';
}
function updateHudForRun() {
  updateMoneyHUD(false);
  updateWantedHUD();
  updateMuteButton();
}

function applyStateUI() {
  const s = game.state;
  dom.game.dataset.state = s;
  dom.startScreen.hidden = s !== 'menu';
  dom.pauseScreen.hidden = s !== 'paused';
  dom.overScreen.hidden = s !== 'over';
  dom.hud.setAttribute('aria-hidden', s === 'menu' ? 'true' : 'false');
  const inCar = game.drivingCarId !== null && (s === 'playing' || s === 'paused');
  dom.game.dataset.driving = inCar ? 'true' : 'false';
  if (s !== 'playing') {
    hideBanner();
    updatePromptHidden();
    game.danger = 0;
    if (dom.dangerVignette) dom.dangerVignette.style.opacity = '0';
  }
}

/* ---------------- 2.0 驾驶 HUD ---------------- */
const DRIVE_HUD_STATE_CLASSES = ['is-warn', 'is-drift', 'is-crime', 'is-crime-ok', 'is-crime-bad'];
function resetDriveHud() {
  game.driveWarn = ''; game.driveWarnUntil = 0; game.driveState = '驻车';
  game.carRobEval = null; game.carRobMsg = null; game.promptTarget = null;
  if (dom.game) dom.game.dataset.driving = 'false';
  if (!dom.driveHud) return;
  dom.driveHud.classList.remove(...DRIVE_HUD_STATE_CLASSES);
  dom.driveWarn.textContent = '';
  if (dom.driveInteract) dom.driveInteract.textContent = '';
}
function hideDriveHudDom() {
  if (dom.game.dataset.driving !== 'false') dom.game.dataset.driving = 'false';
  game.carRobEval = null;
  if (dom.driveHud) {
    const had = DRIVE_HUD_STATE_CLASSES.some(cls => dom.driveHud.classList.contains(cls));
    if (had) dom.driveHud.classList.remove(...DRIVE_HUD_STATE_CLASSES);
    if (dom.driveWarn.textContent) dom.driveWarn.textContent = '';
  }
  if (dom.driveInteract && dom.driveInteract.textContent) dom.driveInteract.textContent = '';
}
function updateDriveHudDom(car, robEval) {
  if (!dom.driveHud || !car) return;
  if (dom.game.dataset.driving !== 'true') dom.game.dataset.driving = 'true';
  const name = car.name, type = car.spec.label;
  if (dom.driveName.textContent !== name) dom.driveName.textContent = name;
  if (dom.driveType.textContent !== type) dom.driveType.textContent = type;
  const kmh = String(vehicleSpeedKmh(Math.hypot(car.vx, car.vy)));
  if (dom.driveSpeed.textContent !== kmh) dom.driveSpeed.textContent = kmh;
  const state = game.driveState || '驻车';
  if (dom.driveState.textContent !== state) dom.driveState.textContent = state;
  const warn = game.driveWarn && game.time < game.driveWarnUntil ? game.driveWarn : '';
  dom.driveHud.classList.toggle('is-warn', !!warn);
  dom.driveHud.classList.toggle('is-drift', state === '手刹漂移');
  if (dom.driveWarn.textContent !== (warn || '')) dom.driveWarn.textContent = warn || '';

  // 3.0：车窗抢劫交互行。临时结果（成功/失败）优先显示 1.8~2.4 秒，否则显示实时目标/车速提示
  const msg = game.carRobMsg && game.time < game.carRobMsg.until ? game.carRobMsg : null;
  let crimeText = '', crimeCls = '';
  if (msg) {
    crimeText = msg.text;
    crimeCls = msg.kind === 'ok' ? 'is-crime-ok' : msg.kind === 'bad' ? 'is-crime-bad' : 'is-crime';
  } else if (robEval) {
    crimeText = robEval.hint || '';
    crimeCls = robEval.canRob ? 'is-crime' : robEval.kind === 'fast' ? 'is-crime-bad' : '';
  }
  if (dom.driveInteract && dom.driveInteract.textContent !== crimeText) dom.driveInteract.textContent = crimeText;
  dom.driveHud.classList.toggle('is-crime', crimeCls === 'is-crime');
  dom.driveHud.classList.toggle('is-crime-ok', crimeCls === 'is-crime-ok');
  dom.driveHud.classList.toggle('is-crime-bad', crimeCls === 'is-crime-bad');
  dom.driveHud.setAttribute('aria-label', `驾驶状态：${name}，${type}，${kmh} 公里每小时，${state}${crimeText ? '。' + crimeText : ''}`);
}

/* ---------------- 情境提示 ---------------- */
function setPrompt(mode, key, text, progress, hasBar) {
  const sig = mode + '|' + key + '|' + text + '|' + (hasBar ? 'bar' : '');
  if (sig !== game.promptKey) {
    game.promptKey = sig;
    dom.prompt.className = 'context-prompt visible' + (mode === 'safe' ? ' safe' : mode === 'empty' ? ' empty' : mode === 'drive' ? ' drive' : '');
    dom.prompt.innerHTML = '';
    const k = document.createElement('span'); k.className = 'key'; k.textContent = key; dom.prompt.appendChild(k);
    const t = document.createElement('span'); t.textContent = text; dom.prompt.appendChild(t);
    dom.promptBar = null;
    if (hasBar) {
      const bar = document.createElement('span'); bar.className = 'prompt-bar';
      const fill = document.createElement('i'); bar.appendChild(fill); dom.prompt.appendChild(bar);
      dom.promptBar = fill;
    }
    dom.prompt.setAttribute('aria-label', text);
  }
  if (dom.promptBar && progress !== null && progress !== undefined) {
    dom.promptBar.style.transform = 'scaleX(' + clamp(progress, 0, 1).toFixed(3) + ')';
  }
}
function updatePromptHidden() {
  game.promptTarget = null;
  game.promptEmpty = null;
  if (!dom.prompt) return;
  if (game.promptKey !== 'hidden') {
    game.promptKey = 'hidden';
    dom.prompt.className = 'context-prompt';
    dom.prompt.innerHTML = '';
    dom.promptBar = null;
  }
}

/** 每帧（仅 playing）同步：数字滚动、驾驶 HUD / 情境提示、危险红晕 */
function updateLiveHud(dt) {
  if (game.state !== 'playing' || !dom.cashValue) return;
  const p = game.player;

  // 现金数字滚动
  const diff = game.cash - game.shownCash;
  if (diff !== 0) {
    const step = Math.max(55, Math.abs(diff) * 8.5) * dt;
    game.shownCash = Math.abs(diff) <= step ? game.cash : game.shownCash + Math.sign(diff) * step;
    dom.cashValue.textContent = formatMoney(game.shownCash);
  }

  const drivingCar = getDrivingCar();
  let targetDanger = 0;

  if (drivingCar) {
    // ---- 驾驶中：显示驾驶 HUD，不使用步行情境提示（警告/车窗抢劫提示都在驾驶 HUD 里） ----
    updatePromptHidden();
    const robEval = evaluateVehicleRobbery(drivingCar);
    game.carRobEval = robEval;
    // 复用步行时给可抢目标画的脚下金色虚线环；必须放在 updatePromptHidden 之后（它会把 promptTarget 清空）
    game.promptTarget = robEval.target || null;
    game.promptEmpty = null; game.promptCar = null;
    if (game.carRobMsg && game.time >= game.carRobMsg.until) game.carRobMsg = null;
    updateDriveHudDom(drivingCar, robEval);
    let nearestCar = Infinity;
    for (const pc of game.policeCars) {
      if (pc.status === 'retreat' || pc.fade <= 0) continue;
      nearestCar = Math.min(nearestCar, Math.hypot(pc.x - p.x, pc.y - p.y));
    }
    if (nearestCar < 430) targetDanger = clamp(1 - (nearestCar - 45) / 385, 0, 1);
    // 车速很低时，靠近的步行警员也能拉门；给一点红晕提醒
    const carSpeed = Math.hypot(drivingCar.vx, drivingCar.vy);
    if (carSpeed < CAR_FOOT_ARREST_SPEED) {
      for (const c of game.cops) {
        if (c.status === 'retreat') continue;
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < 140) targetDanger = Math.max(targetDanger, clamp(1 - (d - 30) / 110, 0, 1) * 0.8);
      }
    }
  } else {
    hideDriveHudDom();

    // ---- 步行提示优先级：藏身处 > E 驾驶车辆 > 可抢路人 > 空钱包 ----
    if (game.inHideout && game.stars > 0) {
      game.promptTarget = null; game.promptCar = null;
      setPrompt('safe', '藏身', '屏住呼吸，警员正在失去线索…', clamp(game.hideTimer / HIDE_STAR_TIME, 0, 1), true);
    } else if (game.inHideout) {
      game.promptTarget = null; game.promptCar = null;
      setPrompt('safe', '安全', '这里是藏身处 · 风声已经过去了', null, false);
    } else {
      const nearCar = nearestEnterableCar(CAR_ENTER_RANGE);
      if (nearCar) {
        game.promptCar = nearCar; game.promptTarget = null; game.promptEmpty = null;
        setPrompt('drive', 'E', `驾驶「${nearCar.name}」· ${nearCar.spec.label}`, null, false);
      } else {
        game.promptCar = null;
        const target = nearestRobbable(PICK_RADIUS);
        if (target) {
          game.promptTarget = target;
          game.promptEmpty = null;
          setPrompt('loot', 'SPACE', `抢走 TA 的 $${target.money}`, null, false);
        } else {
          game.promptTarget = null;
          const empty = nearestEmptyNpc(PICK_RADIUS);
          if (empty) {
            game.promptEmpty = empty;
            setPrompt('empty', '空', '这位路人的钱包已经被掏空了', null, false);
          } else {
            game.promptEmpty = null;
            updatePromptHidden();
          }
        }
      }
    }

    // 危险红晕：附近有非撤退步行警员时逐渐加深（步行时只有他们会逮捕你）
    let nearest = Infinity;
    for (const c of game.cops) {
      if (c.status === 'retreat') continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < nearest) nearest = d;
    }
    if (!game.inHideout && nearest < ARREST_DIST + 170) {
      targetDanger = clamp(1 - (nearest - ARREST_DIST) / 170, 0, 1);
    }
  }

  game.danger += (targetDanger - game.danger) * (1 - Math.exp(-dt * 6));
  dom.dangerVignette.style.opacity = (game.danger * 0.92).toFixed(3);
}

function triggerArrestFlash() {
  if (!dom.flash) return;
  if (!reducedMotion.matches && typeof dom.flash.animate === 'function') {
    dom.flash.animate([{ opacity: 0.72 }, { opacity: 0 }], { duration: 540, easing: 'ease-out' });
  }
}

function getVerdict(cash, robs) {
  if (robs === 0) return { title: '空手而归', note: '连一分钱都没摸到，巡警就替你戴上了手铐。' };
  if (cash < 250) return { title: '新手小毛贼', note: '手气还行，胆量还差一点点。' };
  if (cash < 650) return { title: '街区快手', note: '警笛还没听够？下一次先看好藏身处。' };
  if (cash < 1300) return { title: '夜猫城大盗', note: '分局的墙上，已经贴上了你的画像。' };
  return { title: '都市传奇', note: '今晚之后，夜猫城会记住你的名字。' };
}

/** 被逮捕：填结算信息并显示「你被逮捕了！」浮层（本次赚到的钱最醒目） */
function showGameOverScreen() {
  const verdict = getVerdict(game.cash, game.robs);
  dom.overCash.innerHTML = '';
  const $d = document.createElement('small'); $d.textContent = '$';
  dom.overCash.appendChild($d);
  dom.overCash.appendChild(document.createTextNode(formatMoney(game.cash)));
  dom.overRobs.textContent = game.robs + ' 次';
  dom.overStars.textContent = game.maxStars + ' ★';
  dom.overTime.textContent = formatTime(game.time);
  const byPoliceCar = game.arrestingCop && game.arrestingCop.kind === 'police';
  dom.overSub.textContent = byPoliceCar
    ? '警车把你别停在路边，手铐“咔哒”一声。今晚的横财到此为止。'
    : (game.maxStars >= 5
      ? '全城警灯为你亮起，手铐“咔哒”一声。今晚的横财到此为止。'
      : '霓虹熄灭，手铐“咔哒”一声。今晚的横财到此为止。');
  dom.overVerdict.innerHTML = '';
  const $s = document.createElement('strong'); $s.textContent = verdict.title;
  dom.overVerdict.appendChild($s);
  dom.overVerdict.appendChild(document.createTextNode(' · ' + verdict.note));
  applyStateUI();
}

/* ============================================================
   动态角色绘制（俯视角小人：圆肩 + 头 + 摆动的手脚）
   ============================================================ */
function drawHuman(c, x, y, angle, look, scale, walkPhase, moving) {
  c.save();
  c.translate(x, y);
  // 脚下阴影
  c.fillStyle = 'rgba(4, 7, 16, 0.38)';
  c.beginPath(); c.ellipse(2.2, 4.4, 12.6 * scale, 11.2 * scale, 0, 0, TAU); c.fill();
  c.rotate(angle);
  c.scale(scale, scale);

  const swing = moving ? Math.sin(walkPhase) * 4.2 : 0;
  const bob = moving ? Math.cos(walkPhase * 2) * 0.35 : 0;

  // 背包（在身体后侧，也就是朝向后脑勺的一边）
  if (look.pack) {
    c.fillStyle = look.packColor || '#34536b';
    c.strokeStyle = '#131728'; c.lineWidth = 1.4;
    rrPath(c, -11.8, -6.4 + bob * 0.3, 7.8, 12.8, 3.3); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.16)'; rrPath(c, -10.8, -5.3, 2.2, 10.6, 1.1); c.fill();
    c.fillStyle = 'rgba(8,12,26,0.3)'; c.fillRect(-8.2, -4.5, 1.2, 9);
  }

  // 两只脚：随步伐前后交替，形成俯视走路的样子
  c.fillStyle = '#141626';
  c.beginPath(); c.ellipse(swing, -5.1, 4.7, 3.25, 0, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(-swing, 5.1, 4.7, 3.25, 0, 0, TAU); c.fill();
  c.fillStyle = look.shoe || '#2b2d45';
  c.beginPath(); c.ellipse(swing + 1.0, -5.1, 2.5, 1.5, 0, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(-swing + 1.0, 5.1, 2.5, 1.5, 0, 0, TAU); c.fill();

  // 两只手：与脚反相摆动
  const handSwing = moving ? -swing * 0.8 : 0;
  c.strokeStyle = 'rgba(19,17,30,0.78)'; c.lineWidth = 1.05; c.fillStyle = look.skin;
  for (const side of [-1, 1]) {
    const hx = handSwing * side + 2.4, hy = side * 12.1;
    c.beginPath(); c.arc(hx, hy, 3.3, 0, TAU); c.fill(); c.stroke();
  }

  // 躯干（肩宽，纵向椭圆；+x 为面朝方向）
  c.fillStyle = look.body;
  c.strokeStyle = '#151526'; c.lineWidth = 1.8;
  c.beginPath(); c.ellipse(0, bob * 0.2, 9.7, 11.4, 0, 0, TAU); c.fill(); c.stroke();
  // 衣服受光与褶皱
  c.fillStyle = 'rgba(255,255,255,0.12)';
  c.beginPath(); c.ellipse(-1.3, -2.9 + bob * 0.2, 5.6, 5.5, -0.25, 0, TAU); c.fill();
  c.fillStyle = 'rgba(6,8,20,0.16)';
  c.beginPath(); c.ellipse(-3.1, 4.9, 5.2, 4.9, 0.3, 0, TAU); c.fill();
  if (look.stripe) {
    c.fillStyle = 'rgba(12,19,36,0.58)'; rrPath(c, -4.4, -9.5, 3.7, 19, 1.85); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.24)'; c.fillRect(-3.1, -8.6, 1.2, 17.2);
  }

  // 后脑勺的头发（或帽子），随后叠上一张朝前的小脸
  c.fillStyle = look.hair; c.strokeStyle = '#131424'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(-1.25, 0, 7.35, 0, TAU); c.fill(); c.stroke();
  if (look.hat) {
    c.fillStyle = look.hatColor;
    c.beginPath(); c.arc(-0.95, 0, 6.7, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.24)'; c.lineWidth = 1;
    c.beginPath(); c.arc(-1.0, 0, 4.8, Math.PI * 1.04, Math.PI * 1.62); c.stroke();
    c.fillStyle = 'rgba(7,11,24,0.30)';
    rrPath(c, 2.6, -4.7, 4.2, 9.4, 2.1); c.fill();
    if (look.badge) {
      fillCircle(c, -1.1, 0, 2.0, '#ffd166');
      fillCircle(c, -1.5, -0.4, 0.75, '#fff4cf');
    }
  } else {
    c.strokeStyle = 'rgba(255,255,255,0.2)'; c.lineWidth = 1;
    c.beginPath(); c.arc(-1.25, 0, 5.1, Math.PI * 1.03, Math.PI * 1.55); c.stroke();
    // 长发的小发尾
    fillCircle(c, -6.0, -3.6, 2.7, look.hair);
    fillCircle(c, -6.0, 3.6, 2.7, look.hair);
  }

  // 脸（朝前伸出的肤色椭圆）
  c.fillStyle = look.skin;
  c.beginPath(); c.arc(2.65, 0, 5.4, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(35,22,30,0.35)'; c.lineWidth = 0.8;
  c.beginPath(); c.arc(2.65, 0, 5.25, Math.PI * 0.62, Math.PI * 1.38); c.stroke();
  // 小眼睛：让朝向更明显
  c.fillStyle = '#1c1728';
  c.beginPath(); c.arc(5.5, -1.95, 0.92, 0, TAU); c.fill();
  c.beginPath(); c.arc(5.5, 1.95, 0.92, 0, TAU); c.fill();

  c.restore();
}

function drawWalletBubble(c, x, y, text, hasMoney) {
  const bob = Math.sin(game.animTime * 3.2 + x * 0.05) * 1.2;
  const yy = y + bob;
  c.save();
  if (hasMoney) { c.shadowColor = 'rgba(255, 200, 84, 0.7)'; c.shadowBlur = 9; }
  c.fillStyle = hasMoney ? '#ffd166' : 'rgba(29, 35, 56, 0.92)';
  rrPath(c, x - 10.5, yy - 17, 21, 16, 7.5); c.fill();
  c.shadowBlur = 0;
  c.strokeStyle = hasMoney ? '#8e6013' : 'rgba(255,255,255,0.25)'; c.lineWidth = 1.2; c.stroke();
  // 小尾巴
  c.fillStyle = hasMoney ? '#ffd166' : 'rgba(29, 35, 56, 0.92)';
  c.beginPath(); c.moveTo(x - 4, yy - 2.2); c.lineTo(x, yy + 3); c.lineTo(x + 4, yy - 2.2); c.closePath(); c.fill();
  c.strokeStyle = hasMoney ? '#8e6013' : 'rgba(255,255,255,0.25)'; c.lineWidth = 1.1;
  c.beginPath(); c.moveTo(x - 4, yy - 1.6); c.lineTo(x, yy + 3); c.lineTo(x + 4, yy - 1.6); c.stroke();
  c.fillStyle = hasMoney ? '#3a2606' : 'rgba(235,238,250,0.62)';
  c.font = '800 12px Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, x, yy - 8.8);
  c.restore();
}

function drawEmote(c, x, y, text, color, alpha) {
  if (alpha <= 0) return;
  const bob = Math.sin(game.animTime * 14) * 1.8;
  const yy = y - 12 + bob;
  c.save();
  c.globalAlpha = clamp(alpha * 2.2, 0, 1);
  c.fillStyle = 'rgba(14, 17, 32, 0.9)';
  rrPath(c, x - 10, yy - 17, 20, 17, 8.5); c.fill();
  c.strokeStyle = color; c.lineWidth = 1.5; c.stroke();
  c.fillStyle = 'rgba(14, 17, 32, 0.9)';
  c.beginPath(); c.moveTo(x - 3.5, yy - 1); c.lineTo(x, yy + 4); c.lineTo(x + 3.5, yy - 1); c.closePath(); c.fill();
  c.fillStyle = color;
  c.font = '900 13px "Arial Black", "Microsoft YaHei", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, x, yy - 8.6);
  c.restore();
}

function drawPlayer(c) {
  const p = game.player;
  const t = game.animTime;
  const safe = game.inHideout;
  const rgb = safe ? '120,244,182' : '94,242,224';

  // 脚下光环 + 朝向小箭头
  c.save();
  c.translate(p.x, p.y);
  const pulse = Math.sin(t * 3.2) * 0.9;
  c.fillStyle = `rgba(${rgb},0.08)`; fillCircle(c, 0, 0, 19.4 + pulse * 0.6, c.fillStyle);
  c.strokeStyle = `rgba(${rgb},0.78)`; c.lineWidth = 1.8;
  c.beginPath(); c.arc(0, 0, 19.2 + pulse, 0, TAU); c.stroke();
  c.rotate(p.angle);
  c.fillStyle = `rgba(${rgb},0.96)`;
  c.beginPath(); c.moveTo(25.6, 0); c.lineTo(18.8, -4.5); c.lineTo(18.8, 4.5); c.closePath(); c.fill();
  c.restore();

  drawHuman(c, p.x, p.y, p.angle, p.look, p.scale, p.walkPhase, p.moving);

  // 空格挥击的青色弧光
  if (p.attackAnim > 0) {
    const k = 1 - p.attackAnim / ATTACK_ANIM;
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.angle);
    const start = -1.08 + k * 1.05, end = start + 1.05;
    c.globalAlpha = 0.92 * (1 - k * 0.45);
    c.lineCap = 'round';
    c.strokeStyle = '#5ef2e0'; c.lineWidth = 5.2; c.shadowColor = 'rgba(94,242,224,0.9)'; c.shadowBlur = 12;
    c.beginPath(); c.arc(0, 0, 33 + k * 6, start, end); c.stroke();
    c.shadowBlur = 0; c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 1.9;
    c.beginPath(); c.arc(0, 0, 35.6 + k * 6, start + 0.16, end - 0.12); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.36)'; c.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      const a = start + 0.28 + i * 0.24;
      c.beginPath(); c.moveTo(Math.cos(a) * 25.5, Math.sin(a) * 25.5); c.lineTo(Math.cos(a) * 31, Math.sin(a) * 31); c.stroke();
    }
    c.restore();
  }

  // 在藏身处内消星：玩家头顶/身周的绿色进度环
  if (game.inHideout && game.stars > 0) {
    const prog = clamp(game.hideTimer / HIDE_STAR_TIME, 0, 1);
    c.save();
    c.translate(p.x, p.y);
    c.lineWidth = 4.2; c.lineCap = 'round';
    c.strokeStyle = 'rgba(5, 25, 20, 0.65)'; c.beginPath(); c.arc(0, 0, 27.5, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(121,245,180,0.3)'; c.lineWidth = 3.6; c.beginPath(); c.arc(0, 0, 27.5, 0, TAU); c.stroke();
    c.strokeStyle = '#8dffc3'; c.lineWidth = 3.6;
    c.beginPath(); c.arc(0, 0, 27.5, -Math.PI / 2, -Math.PI / 2 + TAU * prog); c.stroke();
    c.restore();
  }
}

function drawNpc(c, n) {
  // 当前「空格就能抢到」的目标：脚下一圈金色虚线，方便辨认
  if (game.promptTarget === n) {
    c.save(); c.translate(n.x, n.y);
    c.strokeStyle = 'rgba(255, 209, 102, 0.88)'; c.lineWidth = 1.6;
    c.setLineDash([4.5, 4.5]); c.lineDashOffset = -game.animTime * 24;
    c.beginPath(); c.arc(0, 0, 22.5, 0, TAU); c.stroke();
    c.restore();
  }
  drawHuman(c, n.x, n.y, n.angle, n.look, n.scale, n.walkPhase, true);
  if (n.bubble > 0) {
    if (n.bubbleType === 'stung') drawEmote(c, n.x, n.y - 30, '!', '#ff7388', n.bubble);
    else drawEmote(c, n.x, n.y - 30, '$', '#8af2be', n.bubble);
  } else if (game.player) {
    const d2 = dist2(n.x, n.y, game.player.x, game.player.y);
    if (d2 < 132 * 132) {
      if (n.refill <= 0 && n.money > 0) drawWalletBubble(c, n.x, n.y - 27, '$', true);
      else drawWalletBubble(c, n.x, n.y - 27, '–', false);
    }
  }
}

function drawCop(c, cop) {
  const gray = cop.status === 'retreat';
  const alpha = gray ? cop.fade : 1;
  const blink = Math.sin(game.animTime * 11 + cop.seed) > 0;
  const beaconCol = blink ? '#ff6b82' : '#6ad9ff';
  const rgb = blink ? '255, 92, 121' : '84, 200, 255';
  const glowK = cop.status === 'chase' ? 1 : cop.status === 'patrol' ? 0.55 : 0.25;

  c.save();
  c.globalAlpha = alpha;
  // 脚下红蓝警灯晕
  c.save();
  c.globalCompositeOperation = 'lighter';
  const g = c.createRadialGradient(cop.x, cop.y, 4, cop.x, cop.y, 36);
  g.addColorStop(0, `rgba(${rgb}, ${0.30 * glowK})`);
  g.addColorStop(0.55, `rgba(${rgb}, ${0.09 * glowK})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  fillCircle(c, cop.x, cop.y, 36, g);
  c.restore();

  drawHuman(c, cop.x, cop.y, cop.angle, cop.look, cop.scale, cop.walkPhase, true);

  // 头顶闪烁的警灯（红/蓝交替）
  const bx = cop.x, by = cop.y - 27;
  c.save();
  c.fillStyle = 'rgba(11, 15, 28, 0.85)'; fillCircle(c, bx, by, 5.6, c.fillStyle);
  c.strokeStyle = 'rgba(255,255,255,0.26)'; c.lineWidth = 1; c.beginPath(); c.arc(bx, by, 5.6, 0, TAU); c.stroke();
  c.shadowColor = beaconCol; c.shadowBlur = 12;
  fillCircle(c, bx, by, 3.4, beaconCol);
  c.restore();
  c.restore();
}

/* ============================================================
   2.0 动态车辆绘制（Canvas 2D 几何图形：车身 / 车窗 / 轮胎 / 车灯 / 警灯）
   车辆局部坐标：+x 为车头方向，+y 为车右侧；所有部件随车旋转。
   ============================================================ */
function drawCarGlass(c, x, y, w, h, r = 3) {
  const g = c.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#2a4862'); g.addColorStop(0.5, '#15283f'); g.addColorStop(1, '#0e1b2d');
  rrPath(c, x, y, w, h, r); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(5, 11, 22, 0.85)'; c.lineWidth = 1; c.stroke();
  // 玻璃反光
  c.fillStyle = 'rgba(158, 226, 245, 0.28)';
  rrPath(c, x + 1.8, y + 1.5, w - 3.6, Math.min(2.2, h * 0.22), 1); c.fill();
}

function drawPoliceLightbar(c, car, hw) {
  const blink = Math.sin(game.animTime * 11 + car.seed) > 0;
  const bx = -car.spec.halfLength * 0.10;
  c.save();
  rrPath(c, bx - 2.7, -hw * 0.52, 5.4, hw * 1.04, 2); c.fillStyle = '#0d1424'; c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 0.7; c.stroke();
  const lamps = [
    { y: -hw * 0.24, on: blink, col: '#ff5c79', dim: '#7c2238' },
    { y: hw * 0.24, on: !blink, col: '#55ceff', dim: '#1c4d7c' },
  ];
  for (const l of lamps) {
    c.save();
    if (l.on) { c.shadowColor = l.col; c.shadowBlur = 11; }
    rrPath(c, bx - 1.9, l.y - hw * 0.20, 3.8, hw * 0.40, 1.4);
    c.fillStyle = l.on ? l.col : l.dim; c.fill();
    c.restore();
  }
  c.restore();
}

function drawVehicle(c, car) {
  const spec = car.spec, hl = spec.halfLength, hw = spec.halfWidth;
  const type = spec.key;
  const isPlayer = car.id === game.drivingCarId;
  const isPolice = car.kind === 'police';
  const occupied = !!car.driver;
  const alpha = isPolice && car.status === 'retreat' ? car.fade : 1;
  const t = game.animTime;

  c.save();
  c.globalAlpha = alpha;

  // 0) 被选中的待上车辆：青色虚线描边 + 头顶 E 提示
  if (game.promptCar === car) {
    c.save();
    c.translate(car.x, car.y); c.rotate(car.angle);
    c.strokeStyle = 'rgba(94, 242, 224, 0.82)'; c.lineWidth = 1.6;
    c.setLineDash([6, 6]); c.lineDashOffset = -t * 22;
    rrPath(c, -hl - 7, -hw - 7, hl * 2 + 14, hw * 2 + 14, 11); c.stroke();
    c.restore();
    drawEmote(c, car.x, car.y - hw - 24, 'E', '#5ef2e0', 1);
  }

  // 1) 警车地面红蓝光晕（闪烁）
  if (isPolice) {
    const blink = Math.sin(t * 11 + car.seed) > 0;
    const rgb = blink ? '255, 92, 121' : '84, 200, 255';
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(car.x, car.y, 6, car.x, car.y, 64);
    g.addColorStop(0, `rgba(${rgb}, ${0.25 * (car.status === 'chase' ? 1 : 0.45)})`);
    g.addColorStop(0.55, `rgba(${rgb}, 0.08)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    fillCircle(c, car.x, car.y, 64, g);
    c.restore();
  }

  // 2) 车头灯光锥（有人驾驶或警车时点亮）
  if (occupied || isPolice) {
    c.save();
    c.translate(car.x, car.y); c.rotate(car.angle);
    c.globalCompositeOperation = 'lighter';
    const len = isPlayer ? 90 : 58;
    for (const sy of [-hw * 0.56, hw * 0.56]) {
      const g = c.createLinearGradient(hl, 0, hl + len, 0);
      g.addColorStop(0, isPolice ? 'rgba(190,225,255,0.20)' : 'rgba(255,232,160,0.21)');
      g.addColorStop(1, 'rgba(255,232,160,0)');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(hl - 2, sy - 3.2); c.lineTo(hl + len, sy * 1.6 - 12); c.lineTo(hl + len, sy * 1.6 + 12); c.lineTo(hl - 2, sy + 3.2); c.closePath(); c.fill();
    }
    c.restore();
  }

  // 3) 地面投影（沿世界右下偏移）
  c.save();
  c.translate(car.x + 3.6, car.y + 5.6); c.rotate(car.angle);
  c.fillStyle = 'rgba(3, 6, 14, 0.46)';
  rrPath(c, -hl - 1, -hw + 1, hl * 2 + 3.5, hw * 2, type === 'van' ? 7 : 10); c.fill();
  c.restore();

  // 4) 车身（带轻微侧倾 lean 偏移）
  c.save();
  c.translate(car.x, car.y); c.rotate(car.angle);
  c.translate(0, car.lean * 2.4);
  const radius = type === 'van' ? 6 : type === 'sports' ? 11 : 9;

  // 4a) 轮胎：前轮随方向盘转动，后轮固定
  const tireW = type === 'van' ? 10.5 : 11.5, tireH = type === 'van' ? 5.8 : 5.1;
  const wheelX = type === 'sports' ? hl * 0.62 : hl * 0.58;
  c.fillStyle = '#0c0f1b';
  for (const [wx, front] of [[wheelX, true], [-wheelX * 0.94, false]]) {
    for (const sy of [-1, 1]) {
      c.save();
      c.translate(wx, sy * (hw - 1.6));
      if (front) c.rotate(car.steerAngle * 0.85);
      rrPath(c, -tireW / 2, -tireH / 2, tireW, tireH, 2.1); c.fill();
      c.fillStyle = 'rgba(150, 165, 200, 0.34)'; c.fillRect(-tireW * 0.22, -0.65, tireW * 0.44, 1.3);
      c.fillStyle = '#0c0f1b';
      c.restore();
    }
  }

  // 4b) 车身底漆：上亮下暗的纵向渐变 + 深色描边
  const bg = c.createLinearGradient(0, -hw, 0, hw);
  bg.addColorStop(0, car.accent);
  bg.addColorStop(0.30, car.color);
  bg.addColorStop(0.78, car.color);
  bg.addColorStop(1, '#1a2136');
  rrPath(c, -hl, -hw, hl * 2, hw * 2, radius);
  c.fillStyle = bg; c.fill();
  c.strokeStyle = '#0c1120'; c.lineWidth = 1.9; c.stroke();
  // 车身下侧暗部 + 腰线高光
  c.fillStyle = 'rgba(4, 9, 22, 0.18)';
  rrPath(c, -hl + 1.6, hw * 0.20, hl * 2 - 3.2, hw * 0.74, radius * 0.7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.20)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(-hl * 0.82, -hw * 0.72); c.lineTo(hl * 0.70, -hw * 0.72); c.stroke();

  // 后视镜（在玻璃之前，露在车身两侧）
  c.fillStyle = isPolice ? '#1d315f' : car.color;
  c.strokeStyle = 'rgba(10,14,28,0.7)'; c.lineWidth = 0.8;
  for (const sy of [-1, 1]) {
    rrPath(c, hl * 0.26, sy * (hw + 0.2) - 1.4, 4.4, 2.8, 1.3); c.fill(); c.stroke();
  }

  // 4c) 按车型绘制赛车线、玻璃、车顶、细节
  if (type === 'sedan') {
    // 引擎盖两道淡色饰线
    c.fillStyle = car.stripe; c.globalAlpha = 0.55;
    c.fillRect(hl * 0.62, -1.1, hl * 0.30, 1.3); c.fillRect(hl * 0.62, 2.2, hl * 0.30, 1.0);
    c.globalAlpha = 1;
    drawCarGlass(c, -hl * 0.64, -hw * 0.79, hl * 1.20, hw * 1.58, 6);
    // 车顶
    rrPath(c, -hl * 0.34, -hw * 0.67, hl * 0.54, hw * 1.34, 4);
    c.fillStyle = car.color; c.fill();
    c.strokeStyle = 'rgba(8,12,24,0.45)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.15)'; rrPath(c, -hl * 0.29, -hw * 0.59, hl * 0.42, hw * 0.34, 2); c.fill();
    c.fillStyle = car.stripe; c.globalAlpha = 0.65; c.fillRect(-hl * 0.26, -1.2, hl * 0.38, 2.4); c.globalAlpha = 1;
    // 后备箱饰条
    c.fillStyle = 'rgba(10,15,30,0.32)'; c.fillRect(-hl * 0.90, -hw * 0.52, 2.6, hw * 1.04);
  } else if (type === 'sports') {
    // 贯穿式双赛车条纹
    c.fillStyle = car.stripe; c.globalAlpha = 0.85;
    c.fillRect(-hl * 0.90, -3.9, hl * 1.80, 2.2); c.fillRect(-hl * 0.90, 1.7, hl * 1.80, 2.2);
    c.globalAlpha = 1;
    // 前盖进气口
    c.fillStyle = 'rgba(8,13,26,0.6)';
    rrPath(c, hl * 0.58, -hw * 0.56, hl * 0.16, hw * 0.30, 1.5); c.fill();
    rrPath(c, hl * 0.58, hw * 0.26, hl * 0.16, hw * 0.30, 1.5); c.fill();
    drawCarGlass(c, -hl * 0.58, -hw * 0.82, hl * 1.14, hw * 1.64, 7);
    rrPath(c, -hl * 0.28, -hw * 0.62, hl * 0.40, hw * 1.24, 4);
    c.fillStyle = car.color; c.fill(); c.strokeStyle = 'rgba(8,12,24,0.45)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = car.stripe; c.globalAlpha = 0.8; c.fillRect(-hl * 0.24, -3.4, hl * 0.31, 1.7); c.fillRect(-hl * 0.24, 1.7, hl * 0.31, 1.7); c.globalAlpha = 1;
    // 车尾扰流板
    c.fillStyle = '#0d1322'; rrPath(c, -hl - 2.2, -hw * 0.90, 4.6, hw * 1.80, 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(-hl - 1.8, -hw * 0.86, 1.2, hw * 1.72);
    // 尾部扩散器
    c.fillStyle = 'rgba(8,12,24,0.5)'; c.fillRect(-hl + 0.4, -hw * 0.46, 2.4, hw * 0.92);
  } else if (type === 'van') {
    // 车头短引擎盖
    c.fillStyle = car.stripe; c.globalAlpha = 0.55;
    c.fillRect(hl * 0.68, -hw * 0.5, hl * 0.22, hw * 1.0); c.globalAlpha = 1;
    drawCarGlass(c, hl * 0.14, -hw * 0.82, hl * 0.40, hw * 1.64, 5);
    // 货厢大顶棚
    rrPath(c, -hl * 0.84, -hw * 0.80, hl * 0.94, hw * 1.60, 4);
    c.fillStyle = car.color; c.fill();
    c.fillStyle = 'rgba(6,12,26,0.20)'; c.fill();
    c.strokeStyle = 'rgba(8,12,24,0.42)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.13)'; rrPath(c, -hl * 0.80, -hw * 0.74, hl * 0.84, hw * 0.38, 2); c.fill();
    // 顶棚加强筋
    c.strokeStyle = 'rgba(8,14,28,0.28)'; c.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const gx = -hl * 0.84 + (hl * 0.94) * i / 5;
      c.beginPath(); c.moveTo(gx, -hw * 0.73); c.lineTo(gx, hw * 0.73); c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,0.13)';
    c.fillRect(-hl * 0.74, -hw * 0.55, hl * 0.72, 1.4); c.fillRect(-hl * 0.74, hw * 0.50, hl * 0.72, 1.4);
    // 后门缝与把手
    c.strokeStyle = 'rgba(8,12,24,0.55)'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-hl * 0.16, -hw * 0.78); c.lineTo(-hl * 0.16, hw * 0.78); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(-hl * 0.84, -hw * 0.74, 1.4, hw * 1.48);
  } else if (type === 'police') {
    drawCarGlass(c, -hl * 0.60, -hw * 0.80, hl * 1.14, hw * 1.60, 6);
    // 白色警车车顶
    rrPath(c, -hl * 0.35, -hw * 0.68, hl * 0.56, hw * 1.36, 4);
    c.fillStyle = '#eff4ff'; c.fill();
    c.strokeStyle = 'rgba(14, 24, 48, 0.55)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#2b4c9d'; c.fillRect(-hl * 0.35, -hw * 0.13, hl * 0.56, 3.6);
    // 引擎盖 POLICE 字样
    c.save(); c.translate(hl * 0.72, 0); c.fillStyle = 'rgba(12, 20, 38, 0.75)'; c.font = '900 5px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('POLICE', 0, 0); c.restore();
    drawPoliceLightbar(c, car, hw);
    // 车头防撞杠
    c.fillStyle = '#121a2c'; rrPath(c, hl - 0.8, -hw * 0.72, 3.4, hw * 1.44, 1.5); c.fill();
    c.strokeStyle = 'rgba(190,210,240,0.35)'; c.lineWidth = 0.8; c.stroke();
  }

  // 4d) 车身细节：门把手 / 加油盖 / 轮拱
  c.fillStyle = 'rgba(5, 10, 22, 0.5)';
  for (const wx of [wheelX, -wheelX * 0.94]) {
    for (const sy of [-1, 1]) {
      rrPath(c, wx - 6.2, sy * (hw - 0.3) - 1.1, 12.4, 2.2, 1.1); c.fill();
    }
  }
  if (type !== 'police') {
    c.fillStyle = 'rgba(5,10,22,0.34)';
    rrPath(c, -hl * 0.02, -hw * 0.94, 4.6, 1.4, 0.7); c.fill();
    rrPath(c, -hl * 0.02, hw * 0.94 - 1.4, 4.6, 1.4, 0.7); c.fill();
  }

  // 4e) 车灯：前黄白、后红；刹车/手刹时尾灯更亮
  const lampY = hw * 0.66;
  c.save();
  if (occupied || isPolice) { c.shadowColor = isPolice ? '#a8d8ff' : '#ffe5a0'; c.shadowBlur = 8; }
  c.fillStyle = occupied || isPolice ? '#fff2be' : '#d6c791';
  rrPath(c, hl - 4.4, -lampY - 1.5, 3.5, 3.0, 1.3); c.fill();
  rrPath(c, hl - 4.4, lampY - 1.5, 3.5, 3.0, 1.3); c.fill();
  c.restore();
  const brakeOn = occupied && (car.braking || car.handbrake);
  c.save();
  if (brakeOn) { c.shadowColor = '#ff5a70'; c.shadowBlur = 11; }
  c.fillStyle = brakeOn ? '#ff7a86' : '#d8455d';
  rrPath(c, -hl + 1.1, -lampY - 1.4, 2.8, 2.8, 1.2); c.fill();
  rrPath(c, -hl + 1.1, lampY - 1.4, 2.8, 2.8, 1.2); c.fill();
  c.restore();
  if (brakeOn) {
    c.fillStyle = 'rgba(255, 90, 110, 0.16)'; fillCircle(c, -hl - 3, 0, 7, c.fillStyle);
  }

  // 3.0：车窗抢劫伸手动画（只在按下空格得手后播放 0.3s）：从对应一侧车窗伸出金色手臂 / 钱币闪光
  if (car.robAnim > 0 && car.robSide) {
    const k = clamp(1 - car.robAnim / CAR_ROB_ANIM, 0, 1);
    const sy = car.robSide;
    const rx = hl * 0.04;
    const reach = 10 + k * CAR_ROB_SIDE_REACH * 0.78;
    const ry = sy * (hw + reach);
    c.save();
    c.globalAlpha = clamp(1 - k * 0.75, 0, 1);
    c.lineCap = 'round';
    c.strokeStyle = '#ffe18a'; c.lineWidth = 2.6; c.shadowColor = 'rgba(255, 209, 102, 0.9)'; c.shadowBlur = 8;
    c.beginPath(); c.moveTo(rx, sy * (hw - 1)); c.quadraticCurveTo(rx + 6 * k, sy * (hw + reach * 0.55), rx, ry); c.stroke();
    c.shadowBlur = 0; c.fillStyle = '#ffe9a8'; fillCircle(c, rx, ry, 3.8 - k * 1.4, '#ffe9a8');
    c.strokeStyle = 'rgba(255, 225, 138, 0.72)'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(rx, ry, 7 + k * 5, 0, TAU); c.stroke();
    c.restore();
  }

  c.restore(); // 结束车身旋转坐标
  c.restore(); // 结束 globalAlpha
}

function drawHideoutPulse(c) {
  const t = game.animTime;
  for (let i = 0; i < HIDEOUTS.length; i++) {
    const h = HIDEOUTS[i];
    const active = game.activeHideout === h;
    const a = clamp(0.26 + 0.12 * Math.sin(t * 2.6 + i * 1.7) + (active ? 0.34 : 0), 0, 1);
    c.save();
    c.strokeStyle = `rgba(121, 245, 180, ${a})`;
    c.lineWidth = active ? 3 : 2;
    c.shadowColor = 'rgba(95, 238, 170, 0.9)'; c.shadowBlur = active ? 22 : 10;
    rrPath(c, h.x - 3.5, h.y - 3.5, h.w + 7, h.h + 7, 18); c.stroke();
    c.restore();
  }
}

function drawParticle(c, p) {
  const fade = clamp(p.life / p.maxLife, 0, 1);
  if (p.kind === 'dust') {
    c.fillStyle = `rgba(208, 198, 178, ${0.2 * fade})`;
    fillCircle(c, p.x, p.y, p.r, c.fillStyle);
  } else if (p.kind === 'smoke') {
    c.save();
    c.globalAlpha = clamp(fade * 0.28, 0, 1);
    c.fillStyle = `rgb(${p.color})`;
    fillCircle(c, p.x, p.y, p.r, c.fillStyle);
    c.restore();
  } else if (p.kind === 'skid') {
    c.save();
    c.globalAlpha = clamp(fade * 1.4, 0, 1);
    c.fillStyle = p.color;
    fillCircle(c, p.x, p.y, p.r, c.fillStyle);
    c.restore();
  } else if (p.kind === 'spark') {
    c.save();
    c.globalAlpha = clamp(fade * 1.5, 0, 1);
    c.fillStyle = p.color;
    fillCircle(c, p.x, p.y, p.r, p.color);
    c.restore();
  } else if (p.kind === 'coin') {
    c.save();
    c.translate(p.x, p.y); c.rotate(p.angle);
    c.globalAlpha = clamp(fade * 2.4, 0, 1);
    c.fillStyle = '#ffd166';
    c.beginPath(); c.ellipse(0, 0, p.r, p.r * 0.78, 0, 0, TAU); c.fill();
    c.strokeStyle = '#9c6a16'; c.lineWidth = 1; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 0.9;
    c.beginPath(); c.ellipse(-p.r * 0.18, -p.r * 0.18, p.r * 0.5, p.r * 0.35, 0, Math.PI * 0.9, Math.PI * 1.75); c.stroke();
    c.restore();
  } else if (p.kind === 'ring') {
    c.save();
    c.globalAlpha = fade * 0.9;
    c.strokeStyle = p.color; c.lineWidth = 2.5;
    c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.stroke();
    c.restore();
  } else if (p.kind === 'text') {
    c.save();
    c.globalAlpha = clamp(p.life / (p.maxLife * 0.32), 0, 1);
    c.font = `800 ${p.size}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = 4.2; c.strokeStyle = 'rgba(6, 10, 22, 0.82)';
    c.strokeText(p.text, p.x, p.y);
    c.fillStyle = p.color;
    c.fillText(p.text, p.x, p.y);
    c.restore();
  }
}

function renderScene() {
  if (!ctx || !worldCanvas) return;
  const c = ctx;
  const w = view.w, h = view.h;
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  // 3.1：地图外是夜色海湾 —— 镜头越出城市边缘时不再是一片死黑，而是带细碎波光的暗蓝水面
  const seaG = c.createLinearGradient(0, 0, w, h);
  seaG.addColorStop(0, '#0a1826'); seaG.addColorStop(1, '#0d1424');
  c.fillStyle = seaG; c.fillRect(0, 0, w, h);
  if (game.state !== 'menu') {
    c.save();
    const step = 34, ox = (step - ((cam.x * cam.zoom) % step)) % step, oy = (step - ((cam.y * cam.zoom) % step)) % step;
    for (let y = oy, row = 0; y < h + step; y += step, row++) {
      for (let x = ox + (row % 2 ? step / 2 : 0); x < w + step; x += step) {
        const tw = 0.5 + 0.5 * Math.sin(game.animTime * 0.9 + x * 0.021 + y * 0.017);
        c.fillStyle = `rgba(116, 190, 224, ${0.035 + tw * 0.055})`;
        c.fillRect(x, y, 2.2, 1.4);
      }
    }
    c.restore();
  }

  // 屏幕震动（抢到钱的爽快感 + 被逮捕的重击）
  let shx = 0, shy = 0;
  if (game.shake > 0) {
    const mag = game.shakeMag * Math.min(1, game.shake / 0.12);
    shx = (Math.random() * 2 - 1) * mag;
    shy = (Math.random() * 2 - 1) * mag;
  }

  c.save();
  c.translate(w / 2 + shx, h / 2 + shy);
  c.scale(cam.zoom, cam.zoom);
  c.translate(-cam.x, -cam.y);

  // 只把可视范围内的静态地图贴上来（源画布可能是 1~1.6 倍分辨率）
  const vw = w / cam.zoom + 24, vh = h / cam.zoom + 24;
  const rx0 = Math.max(0, cam.x - vw / 2), ry0 = Math.max(0, cam.y - vh / 2);
  const rx1 = Math.min(WORLD.w, cam.x + vw / 2), ry1 = Math.min(WORLD.h, cam.y + vh / 2);
  if (rx1 > rx0 && ry1 > ry0) {
    const kx = worldCanvas.width / WORLD.w, ky = worldCanvas.height / WORLD.h;
    const sx = Math.floor(rx0 * kx), sy = Math.floor(ry0 * ky);
    const sw = Math.min(worldCanvas.width - sx, Math.ceil((rx1 - rx0) * kx));
    const sh = Math.min(worldCanvas.height - sy, Math.ceil((ry1 - ry0) * ky));
    c.drawImage(worldCanvas, sx, sy, sw, sh, rx0, ry0, rx1 - rx0, ry1 - ry0);
  }

  // 藏身处呼吸光边
  drawHideoutPulse(c);

  // 2.0：轮胎痕先画在地面上（位于所有角色和车辆之下）
  for (const p of game.particles) if (p.kind === 'skid') drawParticle(c, p);

  // 所有角色 + 车辆按 y 排序绘制，下面的盖住上面的；玩家在车内时隐藏步行小人
  if (game.player) {
    const driving = game.drivingCarId !== null;
    const actors = [];
    for (const n of game.npcs) actors.push({ y: n.y, kind: 'npc', ref: n });
    for (const car of game.cars) actors.push({ y: car.y, kind: 'vehicle', ref: car });
    for (const pc of game.policeCars) actors.push({ y: pc.y, kind: 'vehicle', ref: pc });
    if (!driving) actors.push({ y: game.player.y + 0.2, kind: 'player', ref: game.player });
    for (const cop of game.cops) actors.push({ y: cop.y, kind: 'cop', ref: cop });
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) {
      if (a.kind === 'npc') drawNpc(c, a.ref);
      else if (a.kind === 'vehicle') drawVehicle(c, a.ref);
      else if (a.kind === 'player') drawPlayer(c);
      else drawCop(c, a.ref);
    }
  }

  // 粒子、金币、飘字都压在角色上面（轮胎痕已在地面层画过）
  for (const p of game.particles) if (p.kind !== 'skid') drawParticle(c, p);

  c.restore();
}

/* ---------------- 右下角小地图 ---------------- */
/** 汇总小地图上所有动态图标（2.0）：坐标已换算成 200×200 小地图空间并夹在边界内 */
function getMinimapIcons() {
  const S = 200 / WORLD.w;
  const cp = (v, pad) => clamp(v, pad, 200 - pad);
  const icons = { civilCars: [], policeCars: [], footCops: [], player: null };
  for (const car of game.cars) {
    if (car.id === game.drivingCarId) continue; // 正在驾驶的车辆由玩家金色箭头代表
    icons.civilCars.push({ id: car.id, x: cp(car.x * S, 5), y: cp(car.y * S, 5), angle: car.angle });
  }
  for (const pc of game.policeCars) {
    if (pc.status === 'retreat' || pc.fade <= 0) continue;
    icons.policeCars.push({ id: pc.id, x: cp(pc.x * S, 5), y: cp(pc.y * S, 5), angle: pc.angle });
  }
  for (const c of game.cops) {
    if (c.status === 'retreat') continue;
    icons.footCops.push({ id: c.id, x: cp(c.x * S, 4), y: cp(c.y * S, 4) });
  }
  if (game.player) icons.player = { x: cp(game.player.x * S, 5), y: cp(game.player.y * S, 5), angle: game.player.angle, driving: game.drivingCarId !== null };
  return icons;
}

function drawMinimap() {
  if (!miniCtx) return;
  const m = miniCtx;
  const S = 200 / WORLD.w;
  const t = game.animTime;
  m.setTransform(miniDpr, 0, 0, miniDpr, 0, 0);
  m.clearRect(0, 0, 200, 200);
  m.fillStyle = '#0b1222'; m.fillRect(0, 0, 200, 200);

  // 3.1：道路按各主干道的真实宽度画（y=350 与 x=1610 为 152px 宽路）
  m.fillStyle = '#36425f';
  for (const rx of ROADS) { const h = roadHalfX(rx); m.fillRect((rx - h) * S, 0, h * 2 * S, 200); }
  for (const ry of ROADS) { const h = roadHalfY(ry); m.fillRect(0, (ry - h) * S, 200, h * 2 * S); }

  // 街区与建筑
  for (const b of blocks) {
    m.fillStyle = isParkBlock(b) ? '#153b34' : '#19263e';
    rrPath(m, b.x0 * S, b.y0 * S, b.w * S, b.h * S, 1.5); m.fill();
  }
  // 3.1：两处开放驾驶空间在小地图上画成偏亮的沥青色块（和真实空地/碰撞范围一致）
  for (const yard of DRIVE_YARDS) {
    m.fillStyle = '#33465f';
    rrPath(m, yard.x * S, yard.y * S, yard.w * S, yard.h * S, 1);
    m.fill();
    m.strokeStyle = 'rgba(255, 214, 138, 0.30)'; m.lineWidth = 0.7; m.stroke();
  }
  m.fillStyle = '#2d4064';
  for (const b of buildings) m.fillRect(b.x * S, b.y * S, b.w * S, b.h * S);
  m.fillStyle = 'rgba(255,255,255,0.05)';
  for (const b of buildings) m.fillRect(b.x * S, b.y * S, b.w * S, 1.1);

  // 藏身处：发光的绿色块
  m.save();
  m.shadowColor = 'rgba(96, 230, 166, 0.95)'; m.shadowBlur = 8;
  for (const h of HIDEOUTS) {
    m.fillStyle = game.activeHideout === h ? '#a6ffcf' : '#5be7a6';
    rrPath(m, h.x * S, h.y * S, h.w * S, h.h * S, 1.8); m.fill();
  }
  m.restore();

  const icons = getMinimapIcons();

  // 2.0：普通可驾驶车辆（未驾驶的都画出来，包括玩家附近的；正在驾驶的由下方金色箭头代表）
  // 图标坐标已由 getMinimapIcons 夹进 [5,195]，永不越出小地图边界
  for (const car of icons.civilCars) {
    m.save();
    m.translate(car.x, car.y); m.rotate(car.angle);
    m.shadowColor = 'rgba(94, 242, 224, 0.8)'; m.shadowBlur = 4;
    m.fillStyle = '#5ef2e0'; m.strokeStyle = '#071422'; m.lineWidth = 1.1;
    rrPath(m, -3.4, -2.0, 6.8, 4.0, 1.5); m.fill();
    m.shadowBlur = 0; m.stroke();
    m.restore();
  }

  // 警车：闪烁的红蓝「车形」矩形，和步行警员的小圆点明确区分
  for (const pc of icons.policeCars) {
    const blink = Math.sin(t * 9 + pc.id * 1.37) > 0.15;
    const col = blink ? '#ff5c79' : '#55ceff';
    m.save();
    m.translate(pc.x, pc.y); m.rotate(pc.angle);
    m.shadowColor = col; m.shadowBlur = 6;
    m.fillStyle = '#eef4ff'; rrPath(m, -3.8, -2.1, 7.6, 4.2, 1.6); m.fill();
    m.shadowBlur = 0;
    m.strokeStyle = col; m.lineWidth = 1.3; rrPath(m, -3.8, -2.1, 7.6, 4.2, 1.6); m.stroke();
    m.fillStyle = col; rrPath(m, -1.5, -1.5, 3.0, 3.0, 1.0); m.fill();
    m.restore();
  }

  // 步行警员：红/蓝闪烁的小圆点（正在撤退的淡出，不显示）
  for (const c of icons.footCops) {
    const blink = Math.sin(t * 9 + c.id * 1.37) > 0.15;
    const col = blink ? '#ff5c79' : '#55ceff';
    m.save();
    m.shadowColor = col; m.shadowBlur = 5;
    m.fillStyle = col;
    fillCircle(m, c.x, c.y, 2.9, col);
    m.restore();
  }

  // 玩家：金色小箭头，朝向与世界坐标一致；开车时同样由它表示玩家位置
  if (icons.player) {
    const pl = icons.player;
    m.save();
    m.strokeStyle = `rgba(255, 209, 102, ${0.45 + 0.25 * Math.sin(t * 5)})`; m.lineWidth = 1.2;
    m.beginPath(); m.arc(pl.x, pl.y, 5.6 + Math.sin(t * 5) * 1.3, 0, TAU); m.stroke();
    m.translate(pl.x, pl.y); m.rotate(pl.angle);
    m.fillStyle = '#ffd166'; m.strokeStyle = '#1b1728'; m.lineWidth = 1.2;
    m.beginPath(); m.moveTo(6.8, 0); m.lineTo(-4.1, 3.9); m.lineTo(-2.2, 0); m.lineTo(-4.1, -3.9); m.closePath();
    m.fill(); m.stroke();
    m.restore();
  }

  // 指南针
  m.fillStyle = 'rgba(255,255,255,0.62)';
  m.font = '700 8px Consolas, monospace'; m.textAlign = 'left'; m.textBaseline = 'top';
  m.fillText('N', 7, 6);
  m.beginPath(); m.moveTo(18, 7); m.lineTo(15.4, 12); m.lineTo(20.6, 12); m.closePath(); m.fill();

  // 细边框
  m.strokeStyle = 'rgba(255,255,255,0.10)'; m.lineWidth = 1;
  m.strokeRect(0.5, 0.5, 199, 199);
}

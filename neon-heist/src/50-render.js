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
  `全城戒备 · ${CHASE_COUNT[3]} 名警员围堵`,
  `重案通缉 · ${CHASE_COUNT[4]} 名警员追捕`,
  `头号公敌 · ${CHASE_COUNT[5]} 名警员全城搜捕`,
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
  if (game.state === 'playing' || game.state === 'over') {
    // 窗口尺寸变化后，让玩家尽量留在视野里
    if (game.player) {
      const vw = view.w / cam.zoom, vh = view.h / cam.zoom;
      cam.x = vw >= WORLD.w ? WORLD.w / 2 : clamp(cam.x, vw / 2, WORLD.w - vw / 2);
      cam.y = vh >= WORLD.h ? WORLD.h / 2 : clamp(cam.y, vh / 2, WORLD.h - vh / 2);
    }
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
  if (s !== 'playing') {
    hideBanner();
    updatePromptHidden();
    game.danger = 0;
    if (dom.dangerVignette) dom.dangerVignette.style.opacity = '0';
  }
}

/* ---------------- 情境提示 ---------------- */
function setPrompt(mode, key, text, progress, hasBar) {
  const sig = mode + '|' + key + '|' + text + '|' + (hasBar ? 'bar' : '');
  if (sig !== game.promptKey) {
    game.promptKey = sig;
    dom.prompt.className = 'context-prompt visible' + (mode === 'safe' ? ' safe' : mode === 'empty' ? ' empty' : '');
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

/** 每帧（仅 playing）同步：数字滚动、情境提示、危险红晕 */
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

  // 情境提示：藏身进度 > 可抢目标 > 空钱包
  if (game.inHideout && game.stars > 0) {
    game.promptTarget = null;
    setPrompt('safe', '藏身', '屏住呼吸，警员正在失去线索…', clamp(game.hideTimer / HIDE_STAR_TIME, 0, 1), true);
  } else if (game.inHideout) {
    game.promptTarget = null;
    setPrompt('safe', '安全', '这里是藏身处 · 风声已经过去了', null, false);
  } else {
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

  // 危险红晕：附近有非撤退警员时逐渐加深
  let nearest = Infinity;
  for (const c of game.cops) {
    if (c.status === 'retreat') continue;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < nearest) nearest = d;
  }
  let targetDanger = 0;
  if (!game.inHideout && nearest < ARREST_DIST + 170) {
    targetDanger = clamp(1 - (nearest - ARREST_DIST) / 170, 0, 1);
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
  dom.overSub.textContent = game.maxStars >= 5
    ? '全城警灯为你亮起，手铐“咔哒”一声。今晚的横财到此为止。'
    : '霓虹熄灭，手铐“咔哒”一声。今晚的横财到此为止。';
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
  c.fillStyle = '#0b1620'; c.fillRect(0, 0, w, h);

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

  // 所有角色按 y 排序绘制，下面的角色盖住上面的
  if (game.player) {
    const actors = [];
    for (const n of game.npcs) actors.push({ y: n.y, kind: 'npc', ref: n });
    actors.push({ y: game.player.y + 0.2, kind: 'player', ref: game.player });
    for (const cop of game.cops) actors.push({ y: cop.y, kind: 'cop', ref: cop });
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) {
      if (a.kind === 'npc') drawNpc(c, a.ref);
      else if (a.kind === 'player') drawPlayer(c);
      else drawCop(c, a.ref);
    }
  }

  // 粒子、金币、飘字都压在角色上面
  for (const p of game.particles) drawParticle(c, p);

  c.restore();
}

/* ---------------- 右下角小地图 ---------------- */
function drawMinimap() {
  if (!miniCtx) return;
  const m = miniCtx;
  const S = 200 / WORLD.w;
  const t = game.animTime;
  m.setTransform(miniDpr, 0, 0, miniDpr, 0, 0);
  m.clearRect(0, 0, 200, 200);
  m.fillStyle = '#0b1222'; m.fillRect(0, 0, 200, 200);

  // 道路
  m.fillStyle = '#36425f';
  for (const rx of ROADS) m.fillRect((rx - ROAD_HALF) * S, 0, ROAD_HALF * 2 * S, 200);
  for (const ry of ROADS) m.fillRect(0, (ry - ROAD_HALF) * S, 200, ROAD_HALF * 2 * S);

  // 街区与建筑
  for (const b of blocks) {
    m.fillStyle = isParkBlock(b) ? '#153b34' : '#19263e';
    rrPath(m, b.x0 * S, b.y0 * S, b.w * S, b.h * S, 1.5); m.fill();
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

  // 警员：红/蓝闪烁的点（正在撤退的淡出，不显示）
  for (const c of game.cops) {
    if (c.status === 'retreat') continue;
    const blink = Math.sin(t * 9 + c.seed) > 0.15;
    const col = blink ? '#ff5c79' : '#55ceff';
    m.save();
    m.shadowColor = col; m.shadowBlur = 5;
    m.fillStyle = col;
    fillCircle(m, c.x * S, c.y * S, 2.9, col);
    m.restore();
  }

  // 玩家：金色小箭头，朝向与世界坐标一致
  const p = game.player;
  if (p) {
    const px = p.x * S, py = p.y * S;
    m.save();
    m.strokeStyle = `rgba(255, 209, 102, ${0.45 + 0.25 * Math.sin(t * 5)})`; m.lineWidth = 1.2;
    m.beginPath(); m.arc(px, py, 5.6 + Math.sin(t * 5) * 1.3, 0, TAU); m.stroke();
    m.translate(px, py); m.rotate(p.angle);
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

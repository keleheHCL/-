/* ============================================================
   霓虹追缉 · Neon Heist
   一个零依赖的单文件 Canvas 2D 俯视角开放世界小游戏
   ------------------------------------------------------------
   代码结构：
     00-core      工具函数、常量、配色
     10-city      城市数据（街区、建筑、藏身处）与碰撞/寻路网格
     20-world     静态世界预渲染（道路、屋顶、公园、霓虹）
     30-entities  玩家、行人、警察、音效工厂
     40-logic     输入、移动、抢劫、通缉、追捕、藏身、结算
     50-render    动态画面、角色、粒子、小地图
     60-main      启动、主循环、按钮绑定、调试接口
   ============================================================ */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const len2 = (x, y) => Math.hypot(x, y);
const dist2 = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; };
const pointInRect = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** 最短角度差值（处理 -π/π 环绕） */
function angleDelta(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
/** 平滑转到目标朝向 */
function turnToward(from, to, t) {
  return from + angleDelta(from, to) * t;
}
/** 可复现随机数（用于静态地图装饰，保证每次打开画面一致） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 圆角矩形路径（不依赖较新的 ctx.roundRect） */
function rrPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}
function ellipsePath(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}
function fillCircle(ctx, x, y, r, color) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = color; ctx.fill();
}
function fillEllipse(ctx, x, y, rx, ry, color) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = color; ctx.fill();
}
function formatMoney(n) { return Math.round(n).toLocaleString('en-US'); }
function formatTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

/* ---------------- 核心数值（调整手感看这里） ---------------- */
const WORLD = { w: 2000, h: 2000 };
const WORLD_PAD = 12;                  // 地图边缘留白（撞墙后的落点）
const ROAD_HALF = 52;                  // 半条路宽（道路总宽 104）
const ROADS = [350, 770, 1190, 1610];  // 四条纵向、四条横向主干道的中心线
const PLAYER_START = { x: 560, y: 770 };

const PLAYER_RADIUS = 14;
const PLAYER_MAX_SPEED = 238;          // 像素/秒
const PICK_RADIUS = 72;                // 能从多近抢到行人的钱包
const ATTACK_ANIM = 0.22;              // 挥击动画时长
const ATTACK_COOLDOWN = 0.32;
const ARREST_DIST = 34;                // 警员中心离玩家多近就算「靠近/撞到」
const HIDE_STAR_TIME = 0.85;           // 藏在绿区多少秒消掉一颗星
const WALLET_REFILL_MIN = 24;          // 空钱包重新鼓起来的秒数
const WALLET_REFILL_SPAN = 12;
const MAX_STARS = 5;

// 通缉星数 → 追捕你的警员总数（★ 越多，警员越多、速度越快、越积极）
const CHASE_COUNT = [0, 3, 5, 7, 10, 13];
const CHASE_SPEED = [0, 170, 187, 205, 226, 250];
const PATROL_COUNT = 2;
const PATROL_SPEED = 62;

// 警员的 BFS 寻路网格（16px/格，125×125）。clearance=15 略大于警员半径，保证沿格心走不撞墙。
const NAV_GRID = 16;
const NAV_COLS = Math.ceil(WORLD.w / NAV_GRID);
const NAV_ROWS = Math.ceil(WORLD.h / NAV_GRID);
const NAV_CELLS = NAV_COLS * NAV_ROWS;
const NAV_CLEARANCE = 15;
const NAV_REBUILD_INTERVAL = 0.18;

/* ---------------- 配色 ---------------- */
const NEON = {
  pink: '#ff6ea9',
  cyan: '#58f0e0',
  gold: '#ffd166',
  orange: '#ff9d5c',
  lime: '#9ef27a',
  lilac: '#c4a1ff',
  cream: '#ffe9c7',
};

// 建筑屋顶色板：base 主色 / dark 暗面 / edge 受光边
const ROOFS = {
  brick:  { base: '#ab504a', dark: '#833b3c', edge: '#d2715d' },
  amber:  { base: '#b88a3c', dark: '#8f6c32', edge: '#dcac57' },
  teal:   { base: '#287672', dark: '#1c595b', edge: '#449c95' },
  violet: { base: '#66518f', dark: '#4b3b70', edge: '#8973b8' },
  slate:  { base: '#3e5d84', dark: '#2d4668', edge: '#5b80a9' },
  rose:   { base: '#914b79', dark: '#6d375f', edge: '#b56597' },
  copper: { base: '#9c6047', dark: '#794836', edge: '#bd7f60' },
  pine:   { base: '#2d6658', dark: '#214d44', edge: '#4a8b79' },
  cream:  { base: '#9f8d77', dark: '#7c6c5b', edge: '#c0af95' },
  navy:   { base: '#354b7a', dark: '#27375d', edge: '#50699d' },
};

const NPC_CLOTHES = ['#e26a85', '#6f9fe0', '#57b9a2', '#b47ddd', '#e98651', '#d3b39e', '#79c2e6', '#d9736f', '#58a57e', '#c38ab6', '#4b9cac', '#dc8c60', '#e2a0be', '#8f9ae6'];
const NPC_HAIR = ['#2b2031', '#4c2f25', '#5d4733', '#1e1b29', '#8a8fa4', '#a2673f'];
const NPC_SKIN = ['#f3c9a5', '#e8b78f', '#cb916d', '#a37355', '#f7d6bc'];
const NPC_HATS = [NEON.orange, NEON.lime, '#7fa2ea', '#d18cda', '#f08f9b', NEON.cyan];

/* 玩家和警员的外观（给 drawHuman 用） */
const PLAYER_LOOK = {
  body: '#ffcf4a', bodyDark: '#b98a24', skin: '#f6cfa8', hair: '#33233d',
  hat: true, hatColor: '#35c9bd', pack: true, packColor: '#1d989c', stripe: true, badge: false,
};
const COP_LOOK = {
  body: '#3b5fb3', bodyDark: '#28407f', skin: '#f0c39d', hair: '#1c223d',
  hat: true, hatColor: '#1f3165', pack: false, stripe: false, badge: true,
};

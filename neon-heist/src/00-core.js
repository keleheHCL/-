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
const ROAD_HALF = 52;                  // 标准街道半宽（道路总宽 104）；宽路按下面的 ROAD_WIDTHS 单独配置
const ROADS = [350, 770, 1190, 1610];  // 四条纵向、四条横向主干道的中心线
/* 3.1 驾驶空间：道路中心线不变，只把北环（y=350）与东岸大道（x=1610）各拓宽到 152px。
   vertical 按 x 中心线（南北走向）索引；horizontal 按 y 中心线（东西走向）索引。 */
const ROAD_WIDTHS = {
  vertical:   { 350: 104, 770: 104, 1190: 104, 1610: 152 },
  horizontal: { 350: 152, 770: 104, 1190: 104, 1610: 104 },
};
const roadHalfX = x => (ROAD_WIDTHS.vertical[x] || ROAD_HALF * 2) / 2;   // x 处南北向道路的半宽
const roadHalfY = y => (ROAD_WIDTHS.horizontal[y] || ROAD_HALF * 2) / 2; // y 处东西向道路的半宽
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

/* ---------------- 2.0 车辆系统数值（全部集中在这里） ----------------
   单位说明：位置 px，速度 px/s，加速度 px/s²，转向/角速度 rad/s。
   HUD 的 km/h 仅用 VEHICLE_KMH_FACTOR 做显示换算，物理始终用 px/s。
   车型区分：轿车均衡、跑车快但高速更滑更灵敏、厢式车慢且稳但体积大。 */
const VEHICLE_KMH_FACTOR = 0.36;       // 300 px/s → 108 km/h，390 → 140 km/h，240 → 86 km/h
const CAR_ENTER_RANGE = 48;            // 玩家中心到车身（OBB）多近可以按 E 上车
const CAR_EXIT_MAX_SPEED = 45;         // 车速高于此值禁止下车（px/s）
const CAR_EXIT_SIDE_GAP = 5;           // 下车时额外留出的安全间隙
const CAR_EXIT_CHECK_RADIUS = PLAYER_RADIUS + 1;
const CAR_STEP_MAX = 6;                // 碰撞子步：每个子步最多前进多少 px，防止高速穿墙
const CAR_WORLD_PAD = 6;               // 车身边缘离地图外框的最小距离
const CAR_HIT_NPC_SPEED = 35;          // 车撞到行人/警员的最小速度门槛
const CAR_HIT_COOLDOWN = 0.8;          // 行人被同一辆车反复碰撞的冷却时间
const CAR_COLLISION_CD = 0.16;         // 碰撞音效/火花的最小触发间隔
const CAR_FOOT_ARREST_SPEED = 35;      // 车几乎停住时，步行警员可以拉开车门逮捕
const CAR_FOOT_ARREST_PAD = 18;        // 步行警员到车身多近可以抓司机

/* ---------------- 3.0 车辆犯罪：车窗抢劫（Vehicle Crime） ----------------
   低速 + 车侧车窗位 + 视线无遮挡 + 按空格 才会出手；阈值/范围都集中在这里。
   3.1 Vehicle Experience：只放宽手感参数（实测对比 70/90/110 px/s 与 60~68px 侧距后定值），不改判定结构。 */
const CAR_ROB_MAX_SPEED = 90;          // 3.1：缓慢行驶也能抢（总速度 px/s；90 ≈ 32.4 km/h。高速掠过仍会被拒绝）
const CAR_ROB_SIDE_REACH = 64;         // 3.1：NPC 中心到车身侧面的最大横向距离 px（左右窗对称；不必贴死在车边）
const CAR_ROB_LENGTH_PAD = 10;         // 沿车身方向允许超出车头/车尾的容差 px（并排停靠时车角也能够到）
const CAR_ROB_SIDE_INSET = 6;          // NPC 可略贴进车身投影的容差 px
const CAR_ROB_ANIM = 0.3;              // 车窗伸手动画时长（秒）
const CAR_ROB_PANIC_RADIUS = 125;      // 车内抢劫时附近路人惊慌的半径 px
const CAR_ROB_WITNESS_RANGE = 220;     // 附近步行警员目击反馈的感知半径 px
const CAR_ROB_SPEED_LIMIT_KMH = Math.max(1, Math.round(CAR_ROB_MAX_SPEED * VEHICLE_KMH_FACTOR)); // HUD 限速显示（km/h，与码表一致）
const POLICE_CAR_COUNT = [0, 0, 0, 1, 2, 3];            // 通缉 0~5★ 同时出动的警车数（3★ 起）
const POLICE_CAR_MAX_SPEED = [0, 0, 0, 312, 342, 372];  // 各星警车极速 px/s：3★ 已快过普通轿车，5★ 逼近跑车（4/5★ 追得更凶）
const POLICE_CAR_ACCEL = 228;          // 警车加速度 px/s²
const POLICE_CAR_DIRECT_RANGE = 360;   // 直线视线下多近可以脱离路网直冲玩家车辆
const POLICE_CAR_DIRECT_LOST = 460;    // 超过这个距离或丢失视线就回到路网导航
const POLICE_CAR_ARRIVE = 92;          // 提前 92px 切换下一个节点；给转向响应留出余量，让警车在路口内画弧而不是到中心才硬拐
const POLICE_CAR_NAV_INTERVAL = [0, 0, 0, 0.42, 0.3, 0.24]; // 通缉越高，重新规划路线越积极
const CAR_PHYSICS_MAX_DT = 1 / 60;     // 物理单步积分上限：30fps 会拆成两个子步，与 60fps 结果对齐并防止失稳

const VEHICLE_TYPES = {
  sedan: {
    key: 'sedan', label: '普通轿车',
    maxSpeed: 300, accel: 195, reverseMax: 115, reverseAccel: 135, brake: 390,
    halfLength: 28, halfWidth: 15,
    maxSteer: 0.56, steerResponse: 8.5, turnRate: 2.3, highSpeedSteer: 0.44, steerEngageSpeed: 70,
    grip: 6.8, highSpeedGrip: 0.80, handbrakeGrip: 1.45, handbrakeYaw: 1.22,
    coastDrag: 0.8, rollResist: 34, handbrakeDrag: 0.5,
  },
  sports: {
    key: 'sports', label: '跑车',
    maxSpeed: 390, accel: 265, reverseMax: 130, reverseAccel: 150, brake: 440,
    halfLength: 30, halfWidth: 15,
    maxSteer: 0.60, steerResponse: 9.5, turnRate: 2.55, highSpeedSteer: 0.40, steerEngageSpeed: 75,
    grip: 5.8, highSpeedGrip: 0.66, handbrakeGrip: 1.15, handbrakeYaw: 1.30,
    coastDrag: 0.7, rollResist: 30, handbrakeDrag: 0.42,
  },
  van: {
    key: 'van', label: '厢式车',
    maxSpeed: 240, accel: 122, reverseMax: 100, reverseAccel: 115, brake: 320,
    halfLength: 32, halfWidth: 18,
    maxSteer: 0.50, steerResponse: 6.4, turnRate: 1.72, highSpeedSteer: 0.50, steerEngageSpeed: 65,
    grip: 7.8, highSpeedGrip: 0.90, handbrakeGrip: 1.70, handbrakeYaw: 1.12,
    coastDrag: 0.95, rollResist: 38, handbrakeDrag: 0.6,
  },
  police: {
    key: 'police', label: '警车',
    maxSpeed: 300, accel: POLICE_CAR_ACCEL, reverseMax: 115, reverseAccel: 145, brake: 420,
    halfLength: 29, halfWidth: 15.5,
    maxSteer: 0.55, steerResponse: 9.0, turnRate: 2.4, highSpeedSteer: 0.46, steerEngageSpeed: 70,
    grip: 7.4, highSpeedGrip: 0.84, handbrakeGrip: 1.70, handbrakeYaw: 1.12,
    coastDrag: 0.85, rollResist: 36, handbrakeDrag: 0.55,
  },
};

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

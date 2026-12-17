/* ============================================================
   城市数据：5×5 个街区块，由 4×4 条主干道分隔
   坐标系：世界像素，左上 (0,0)，右下 (2000,2000)
   ============================================================ */

const PINK = NEON.pink, CYAN = NEON.cyan, GOLD = NEON.gold, ORANGE = NEON.orange, LIME = NEON.lime, LILAC = NEON.lilac;

// 四条纵向道路把 x 切成 5 列；四条横向道路把 y 切成 5 行（边缘街区略宽）
const COL_RANGES = [[0, 298], [402, 718], [822, 1138], [1242, 1558], [1662, 2000]];
const ROW_RANGES = [[0, 298], [402, 718], [822, 1138], [1242, 1558], [1662, 2000]];
const BLOCK_KINDS = [
  ['apt',       'warehouse', 'park',   'shops', 'hotel'],
  ['shops',     'apt',       'plaza',  'safeA', 'tower'],
  ['safeB',     'garage',    'bank',   'apt',   'mall'],
  ['hotel',     'safeC',     'market', 'apt',   'safeD'],
  ['park',      'apt',       'shops',  'park',  'warehouse'],
];

const blocks = [];
for (let r = 0; r < 5; r++) {
  for (let c = 0; c < 5; c++) {
    const [x0, x1] = COL_RANGES[c];
    const [y0, y1] = ROW_RANGES[r];
    blocks.push({ r, c, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, kind: BLOCK_KINDS[r][c] });
  }
}
const blockAt = (r, c) => blocks[r * 5 + c];

/* 四个藏身处：全部是建筑围合出来的绿色庭院/公园，入口不与任何建筑重叠 */
const HIDEOUTS = [
  { id: 'cat',    name: '猫眼巷',   label: '猫眼巷后院', x: 1324, y: 490,  w: 152, h: 150 },
  { id: 'west',   name: '西岸公园', label: '西岸公园',   x: 72,   y: 934,  w: 174, h: 152 },
  { id: 'laurel', name: '月桂庭院', label: '月桂庭院',   x: 500,  y: 1344, w: 130, h: 122 },
  { id: 'harbor', name: '旧港暗巷', label: '旧港暗巷',   x: 1734, y: 1340, w: 176, h: 140 },
];

function getHideoutAt(x, y) {
  for (let i = 0; i < HIDEOUTS.length; i++) {
    if (pointInRect(x, y, HIDEOUTS[i])) return HIDEOUTS[i];
  }
  return null;
}

/* ---------------- 建筑清单 ----------------
   addB(x, y, w, h, 屋顶色板, 类型, 招牌文字, 霓虹灯色)
   kind: apt 公寓 / shops 商铺 / tower 高楼 / hotel 酒店 / warehouse 仓库
-------------------------------------------- */
const buildings = [];
function addB(x, y, w, h, roof, kind, label = null, sign = null) {
  buildings.push({ x, y, w, h, roof, kind, label, sign: sign || GOLD });
}

// ── 第 0 行：北区 ───────────────────────────────
// r0c0 松石公寓（x:0..298, y:0..298）
addB(14, 14, 136, 136, 'rose', 'apt', '松石公寓', PINK);
addB(170, 14, 114, 100, 'amber', 'apt', '洗衣房', CYAN);
addB(14, 170, 82, 114, 'slate', 'apt');
addB(116, 170, 168, 114, 'teal', 'apt', '松石东座', LIME);
// r0c1 北仓（x:402..718）
addB(416, 14, 170, 98, 'copper', 'warehouse', '北仓 03', GOLD);
addB(606, 14, 98, 158, 'slate', 'warehouse', '冷库', CYAN);
addB(416, 196, 288, 88, 'brick', 'warehouse', '夜猫物流', PINK);
// r0c2 是松针口袋公园（无建筑）
// r0c3 北街商铺（x:1242..1558）
addB(1256, 14, 152, 98, 'rose', 'shops', '霓虹便利', CYAN);
addB(1428, 14, 114, 98, 'amber', 'shops', '阿福当铺', PINK);
addB(1256, 132, 104, 152, 'teal', 'shops', '唱片行', GOLD);
addB(1380, 132, 162, 88, 'brick', 'shops', '茶餐厅', LIME);
addB(1380, 240, 90, 44, 'slate', 'shops');
// r0c4 星辰旅馆与停车楼（x:1662..2000）
addB(1676, 14, 164, 136, 'violet', 'hotel', '星辰旅馆', PINK);
addB(1860, 14, 126, 270, 'slate', 'tower', '停车楼', CYAN);
addB(1676, 170, 164, 114, 'copper', 'shops', '海风咖啡', GOLD);

// ── 第 1 行 ─────────────────────────────────────
// r1c0 夜猫百货街（x:0..298, y:402..718）
addB(14, 416, 108, 164, 'teal', 'shops', '夜猫百货', GOLD);
addB(142, 416, 142, 104, 'amber', 'shops', '阿婆面馆', PINK);
addB(142, 540, 82, 164, 'brick', 'shops', '旧书店', CYAN);
addB(242, 540, 42, 164, 'slate', 'apt');
addB(14, 600, 108, 104, 'slate', 'shops', '白鹭药房', LIME);
// r1c1 白鹭公寓群（x:402..718, y:402..718）—— 开局就在这个街区的南侧路边
addB(416, 416, 132, 132, 'rose', 'apt', '白鹭公寓', PINK);
addB(568, 416, 136, 72, 'amber', 'apt');
addB(568, 508, 136, 102, 'teal', 'apt', '夜猫旅社', CYAN);
addB(416, 568, 132, 136, 'slate', 'apt', '青柠公寓', GOLD);
addB(568, 630, 136, 74, 'brick', 'apt');
// r1c2 霓虹广场（x:822..1138, y:402..718）
addB(836, 416, 162, 108, 'rose', 'shops', '霓虹剧场', PINK);
addB(1018, 416, 106, 54, 'amber', 'shops', '24H', CYAN);
addB(836, 544, 68, 80, 'teal', 'shops');
addB(1018, 490, 106, 134, 'slate', 'shops', '电玩城', CYAN);
addB(836, 644, 104, 60, 'brick', 'shops');
addB(960, 644, 164, 60, 'amber', 'shops', '周末夜市', PINK);
// r1c3 猫眼巷后院（藏身处 1，x:1242..1558, y:402..718）
addB(1258, 418, 284, 60, 'rose', 'hotel', '猫眼旅馆', PINK);
addB(1258, 494, 60, 196, 'slate', 'apt');
addB(1482, 492, 60, 118, 'teal', 'shops');
addB(1380, 648, 162, 54, 'brick', 'shops', '老猫茶室', GOLD);
// r1c4 新星大厦（x:1662..2000, y:402..718）
addB(1676, 416, 164, 204, 'violet', 'tower', '新星大厦', CYAN);
addB(1860, 416, 126, 118, 'teal', 'shops', '潮玩店', PINK);
addB(1860, 554, 126, 66, 'brick', 'shops', '拉面馆', GOLD);
addB(1676, 644, 148, 60, 'slate', 'shops');
addB(1848, 644, 138, 60, 'amber', 'shops');

// ── 第 2 行 ─────────────────────────────────────
// r2c0 西岸公园（藏身处 2，无建筑，x:0..298, y:822..1138）
// r2c1 鲸鱼汽修（x:402..718, y:822..1138）
addB(416, 836, 158, 104, 'teal', 'shops', '鲸鱼汽修', CYAN);
addB(594, 836, 110, 154, 'amber', 'warehouse');
addB(416, 964, 104, 160, 'rose', 'shops', '轮胎店', GOLD);
addB(620, 1050, 84, 74, 'slate', 'shops');
// r2c2 市中心金融街（x:822..1138, y:822..1138）
addB(836, 836, 148, 120, 'violet', 'tower', '夜猫银行', GOLD);
addB(1004, 836, 120, 160, 'slate', 'tower', '鼎盛中心', CYAN);
addB(836, 980, 88, 144, 'rose', 'shops', '金饰行', GOLD);
addB(1004, 1016, 120, 108, 'amber', 'shops', '糕点铺', PINK);
// r2c3 枫叶公寓（x:1242..1558, y:822..1138）
addB(1256, 836, 128, 150, 'rose', 'apt', '枫叶公寓', GOLD);
addB(1404, 836, 138, 116, 'amber', 'apt');
addB(1256, 1006, 84, 118, 'teal', 'shops');
addB(1360, 1000, 110, 114, 'slate', 'apt', '东湖公寓', CYAN);
addB(1490, 972, 52, 152, 'brick', 'apt');
// r2c4 东岸百货（x:1662..2000, y:822..1138）
addB(1676, 836, 174, 124, 'teal', 'tower', '东岸百货', GOLD);
addB(1870, 836, 116, 164, 'rose', 'shops', '电影院', PINK);
addB(1676, 990, 94, 134, 'amber', 'shops');
addB(1790, 1020, 120, 104, 'slate', 'shops', '唱片集市', CYAN);

// ── 第 3 行 ─────────────────────────────────────
// r3c0 月桂酒店街区（x:0..298, y:1242..1558）
addB(14, 1256, 146, 154, 'violet', 'hotel', '月桂酒店', PINK);
addB(180, 1256, 104, 94, 'amber', 'shops', '酒馆', GOLD);
addB(180, 1370, 104, 70, 'teal', 'shops');
addB(14, 1430, 146, 114, 'rose', 'shops', '花店', LIME);
addB(180, 1460, 104, 84, 'slate', 'shops');
// r3c1 月桂庭院（藏身处 3，x:402..718, y:1242..1558）
addB(418, 1258, 134, 60, 'rose', 'shops', '月桂市场', GOLD);
addB(650, 1258, 54, 142, 'teal', 'shops');
addB(418, 1438, 74, 106, 'brick', 'shops');
addB(566, 1502, 138, 42, 'slate', 'shops');
// r3c2 夜猫市场（x:822..1138, y:1242..1558）
addB(836, 1256, 168, 114, 'brick', 'shops', '夜猫市场', GOLD);
addB(1024, 1256, 100, 84, 'amber', 'shops');
addB(836, 1390, 84, 154, 'teal', 'shops', '花鸟店', CYAN);
addB(1024, 1360, 100, 110, 'violet', 'shops', '旧物仓', PINK);
// r3c3 港湾公寓（x:1242..1558, y:1242..1558）
addB(1256, 1256, 134, 154, 'slate', 'apt', '港湾公寓', CYAN);
addB(1410, 1256, 132, 134, 'rose', 'apt');
addB(1256, 1430, 84, 114, 'teal', 'shops');
addB(1410, 1410, 60, 134, 'amber', 'apt');
addB(1490, 1410, 52, 134, 'brick', 'apt');
// r3c4 旧港暗巷（藏身处 4，x:1662..2000, y:1242..1558）
addB(1676, 1256, 84, 62, 'violet', 'shops', '旧港杂货', GOLD);
addB(1820, 1256, 166, 56, 'copper', 'warehouse', '旧港仓', CYAN);
addB(1676, 1338, 48, 140, 'slate', 'apt');
addB(1928, 1332, 58, 118, 'rose', 'shops');
addB(1800, 1500, 186, 44, 'brick', 'shops', '鱼市', PINK);

// ── 第 4 行：南区 ───────────────────────────────
// r4c0 南岸公园（无建筑）
// r4c1 松林小筑（x:402..718, y:1662..2000）
addB(416, 1676, 128, 134, 'amber', 'apt', '松林小筑', GOLD);
addB(564, 1676, 140, 104, 'teal', 'apt');
addB(416, 1830, 124, 156, 'rose', 'apt', '南湾公寓', PINK);
addB(564, 1800, 140, 120, 'slate', 'apt');
addB(564, 1940, 140, 46, 'brick', 'shops');
// r4c2 南城戏院（x:822..1138, y:1662..2000）
addB(836, 1676, 164, 118, 'violet', 'shops', '南城戏院', PINK);
addB(1020, 1676, 104, 104, 'teal', 'shops');
addB(836, 1814, 94, 172, 'brick', 'shops', '夜宵铺', GOLD);
addB(1020, 1800, 104, 110, 'amber', 'shops');
addB(1020, 1930, 104, 56, 'slate', 'shops');
// r4c3 街头篮球公园（无建筑）
// r4c4 南港仓库（x:1662..2000, y:1662..2000）
addB(1676, 1676, 132, 144, 'teal', 'warehouse', '南港仓', CYAN);
addB(1860, 1676, 126, 104, 'copper', 'warehouse');
addB(1676, 1840, 114, 146, 'brick', 'warehouse');
addB(1830, 1800, 156, 186, 'slate', 'warehouse', '夜航船坞', GOLD);

/* 街边停放的一辆待修小车（也是实体障碍物，不能穿过去） */
const CARS = [{ x: 532, y: 1030, w: 32, h: 64, color: '#e36d5b' }];
const OBSTACLES = buildings.concat(CARS);

/* ---------------- 碰撞：圆 vs 矩形 ---------------- */
function hitsObstacle(x, y, r) {
  for (let i = 0; i < OBSTACLES.length; i++) {
    const o = OBSTACLES[i];
    if (x + r <= o.x || x - r >= o.x + o.w || y + r <= o.y || y - r >= o.y + o.h) continue;
    const nx = clamp(x, o.x, o.x + o.w);
    const ny = clamp(y, o.y, o.y + o.h);
    const dx = x - nx, dy = y - ny;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}
function pointInObstacle(x, y) {
  for (let i = 0; i < OBSTACLES.length; i++) {
    const o = OBSTACLES[i];
    if (x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h) return true;
  }
  return false;
}
/** 两点之间有没有被建筑挡住（采样判定；用于逮捕视线与警员最后一步的直追） */
function segmentBlocked(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return pointInObstacle(x1, y1);
  const steps = Math.ceil(d / 6);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (pointInObstacle(x1 + dx * t, y1 + dy * t)) return true;
  }
  return false;
}

/* ---------------- 寻路网格：用 BFS 流场让警员绕过建筑 ----------------
   以玩家为中心，对全图可行走格做广度优先搜索，得到「每格到玩家的步数」；
   警员每次都朝相邻的、步数更小的格子中心走，就能自动绕过任何建筑。
------------------------------------------------------------------- */
const navWalkable = new Uint8Array(NAV_CELLS);
for (let gy = 0; gy < NAV_ROWS; gy++) {
  for (let gx = 0; gx < NAV_COLS; gx++) {
    const cx = (gx + 0.5) * NAV_GRID, cy = (gy + 0.5) * NAV_GRID;
    navWalkable[gy * NAV_COLS + gx] = hitsObstacle(cx, cy, NAV_CLEARANCE) ? 0 : 1;
  }
}
const flowDist = new Int32Array(NAV_CELLS);
const flowQueue = new Int32Array(NAV_CELLS);
let flowAge = 0;

function navCellOf(x, y) {
  return {
    gx: clamp(Math.floor(x / NAV_GRID), 0, NAV_COLS - 1),
    gy: clamp(Math.floor(y / NAV_GRID), 0, NAV_ROWS - 1),
  };
}

function rebuildFlow(px, py) {
  flowDist.fill(-1);
  let head = 0, tail = 0;
  const pgx = clamp(Math.floor(px / NAV_GRID), 0, NAV_COLS - 1);
  const pgy = clamp(Math.floor(py / NAV_GRID), 0, NAV_ROWS - 1);
  const startIdx = pgy * NAV_COLS + pgx;

  if (navWalkable[startIdx]) {
    flowDist[startIdx] = 0;
    flowQueue[tail++] = startIdx;
  } else {
    // 玩家贴在墙边或挤在窄缝里时，取离玩家最近的一圈可行格作为多源起点
    let sources = [];
    for (let rad = 1; rad <= 4 && sources.length === 0; rad++) {
      for (let oy = -rad; oy <= rad; oy++) {
        for (let ox = -rad; ox <= rad; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== rad) continue;
          const nx = pgx + ox, ny = pgy + oy;
          if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
          const ni = ny * NAV_COLS + nx;
          if (!navWalkable[ni]) continue;
          const cx = (nx + 0.5) * NAV_GRID, cy = (ny + 0.5) * NAV_GRID;
          sources.push({ idx: ni, d: (cx - px) * (cx - px) + (cy - py) * (cy - py) });
        }
      }
    }
    sources.sort((a, b) => a.d - b.d);
    const limit = Math.min(8, sources.length);
    for (let i = 0; i < limit; i++) {
      const si = sources[i].idx;
      if (flowDist[si] === -1) {
        flowDist[si] = 0;
        flowQueue[tail++] = si;
      }
    }
  }

  while (head < tail) {
    const idx = flowQueue[head++];
    const d = flowDist[idx] + 1;
    const x = idx % NAV_COLS;
    const y = (idx / NAV_COLS) | 0;
    if (x > 0) {
      const n = idx - 1;
      if (navWalkable[n] && flowDist[n] === -1) { flowDist[n] = d; flowQueue[tail++] = n; }
    }
    if (x < NAV_COLS - 1) {
      const n = idx + 1;
      if (navWalkable[n] && flowDist[n] === -1) { flowDist[n] = d; flowQueue[tail++] = n; }
    }
    if (y > 0) {
      const n = idx - NAV_COLS;
      if (navWalkable[n] && flowDist[n] === -1) { flowDist[n] = d; flowQueue[tail++] = n; }
    }
    if (y < NAV_ROWS - 1) {
      const n = idx + NAV_COLS;
      if (navWalkable[n] && flowDist[n] === -1) { flowDist[n] = d; flowQueue[tail++] = n; }
    }
  }
  flowAge = 0;
}

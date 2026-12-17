/* ============================================================
   城市数据：5×5 个街区块，由 4×4 条主干道分隔
   坐标系：世界像素，左上 (0,0)，右下 (2000,2000)
   ============================================================ */

const PINK = NEON.pink, CYAN = NEON.cyan, GOLD = NEON.gold, ORANGE = NEON.orange, LIME = NEON.lime, LILAC = NEON.lilac;

// 3.1：y=350 与 x=1610 两条主干道由 104 拓宽到 152px，相邻街区块各让出 24px。
// 四条纵向道路把 x 切成 5 列；四条横向道路把 y 切成 5 行（街区块边缘即人行道外沿）。
const COL_RANGES = [[0, 298], [402, 718], [822, 1138], [1242, 1534], [1686, 2000]];
const ROW_RANGES = [[0, 274], [426, 718], [822, 1138], [1242, 1534], [1686, 2000]];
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

/* 3.1 开放驾驶空间：两处真正的沥青装卸广场（不是假地面），对应街区块里的仓库已让位或压成沿边矮棚。
   区域只作为铺装/标线/验证数据，不参与碰撞 —— 可驾驶范围就是几何上真实存在的空地。
   北仓货运广场：r0c1 南半部 316×204；南港货车场：r4c4 南半部 306×224。 */
const DRIVE_YARDS = [
  { id: 'north', name: '北仓货运广场', x: 402, y: 70,  w: 316, h: 204, entry: 'south' },
  { id: 'south', name: '南港货车场',   x: 1686, y: 1766, w: 306, h: 224, entry: 'west' },
];
function getDriveYardAt(x, y) {
  for (const yrd of DRIVE_YARDS) if (x >= yrd.x && x <= yrd.x + yrd.w && y >= yrd.y && y <= yrd.y + yrd.h) return yrd;
  return null;
}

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

// ── 第 0 行：北区（3.1：y≤274）──────────────────────────────
// r0c0 松石公寓（x:0..298, y:0..274）：南侧两栋随北环拓宽内收 14px
addB(14, 14, 136, 136, 'rose', 'apt', '松石公寓', PINK);
addB(170, 14, 114, 100, 'amber', 'apt', '洗衣房', CYAN);
addB(14, 156, 82, 104, 'slate', 'apt');
addB(116, 156, 168, 104, 'teal', 'apt', '松石东座', LIME);
// r0c1 北仓货运广场（x:402..718, y:0..274）：拆掉夜猫物流、保留的两栋仓库压成北沿矮装卸棚，下方是开放沥青广场
addB(416, 8, 146, 60, 'copper', 'warehouse', '北仓 03', GOLD);
addB(574, 8, 132, 60, 'slate', 'warehouse', '冷库', CYAN);
// r0c2 是松针口袋公园（无建筑）
// r0c3 北街商铺（x:1242..1534, y:0..274）
addB(1256, 14, 152, 98, 'rose', 'shops', '霓虹便利', CYAN);
addB(1424, 14, 102, 98, 'amber', 'shops', '阿福当铺', PINK);
addB(1256, 132, 104, 128, 'teal', 'shops', '唱片行', GOLD);
addB(1376, 132, 150, 88, 'brick', 'shops', '茶餐厅', LIME);
addB(1376, 222, 90, 38, 'slate', 'shops');
// r0c4 星辰旅馆与停车楼（x:1686..2000, y:0..274）
addB(1700, 14, 150, 136, 'violet', 'hotel', '星辰旅馆', PINK);
addB(1860, 14, 126, 246, 'slate', 'tower', '停车楼', CYAN);
addB(1700, 166, 150, 94, 'copper', 'shops', '海风咖啡', GOLD);

// ── 第 1 行（3.1：y 426..718，北侧临街建筑从 416 内收到 430）──────
// r1c0 夜猫百货街（x:0..298）
addB(14, 430, 108, 138, 'teal', 'shops', '夜猫百货', GOLD);
addB(142, 430, 142, 90, 'amber', 'shops', '阿婆面馆', PINK);
addB(142, 540, 82, 164, 'brick', 'shops', '旧书店', CYAN);
addB(242, 540, 42, 164, 'slate', 'apt');
addB(14, 600, 108, 104, 'slate', 'shops', '白鹭药房', LIME);
// r1c1 白鹭公寓群（x:402..718）—— 开局就在这个街区的南侧路边；青柠公寓南墙仍为 y=704
addB(416, 430, 132, 118, 'rose', 'apt', '白鹭公寓', PINK);
addB(568, 430, 136, 58, 'amber', 'apt');
addB(568, 508, 136, 102, 'teal', 'apt', '夜猫旅社', CYAN);
addB(416, 568, 132, 136, 'slate', 'apt', '青柠公寓', GOLD);
addB(568, 630, 136, 74, 'brick', 'apt');
// r1c2 霓虹广场（x:822..1138）
addB(836, 430, 162, 94, 'rose', 'shops', '霓虹剧场', PINK);
addB(1018, 430, 106, 42, 'amber', 'shops', '24H', CYAN);
addB(836, 544, 68, 80, 'teal', 'shops');
addB(1018, 490, 106, 134, 'slate', 'shops', '电玩城', CYAN);
addB(836, 644, 104, 60, 'brick', 'shops');
addB(960, 644, 164, 60, 'amber', 'shops', '周末夜市', PINK);
// r1c3 猫眼巷后院（藏身处 1，x:1242..1534）—— 藏身处矩形保持原位，四周建筑内收但保留南侧通道
addB(1258, 430, 260, 52, 'rose', 'hotel', '猫眼旅馆', PINK);
addB(1258, 494, 60, 196, 'slate', 'apt');
addB(1482, 492, 48, 118, 'teal', 'shops');
addB(1372, 648, 148, 54, 'brick', 'shops', '老猫茶室', GOLD);
// r1c4 新星大厦（x:1686..2000）
addB(1700, 430, 150, 190, 'violet', 'tower', '新星大厦', CYAN);
addB(1866, 430, 120, 104, 'teal', 'shops', '潮玩店', PINK);
addB(1866, 548, 120, 72, 'brick', 'shops', '拉面馆', GOLD);
addB(1700, 634, 146, 70, 'slate', 'shops');
addB(1862, 634, 124, 70, 'amber', 'shops');

// ── 第 2 行（x:1242..1534 / 1686..2000 东岸内收；左三列与上一行不变）──
// r2c0 西岸公园（藏身处 2，无建筑，x:0..298, y:822..1138）
// r2c1 鲸鱼汽修（x:402..718）—— 保持原样：两排建筑间 100px 窄通道用于“两侧被挡无法下车”回归
addB(416, 836, 158, 104, 'teal', 'shops', '鲸鱼汽修', CYAN);
addB(594, 836, 110, 154, 'amber', 'warehouse');
addB(416, 964, 104, 160, 'rose', 'shops', '轮胎店', GOLD);
addB(620, 1050, 84, 74, 'slate', 'shops');
// r2c2 市中心金融街（x:822..1138）
addB(836, 836, 148, 120, 'violet', 'tower', '夜猫银行', GOLD);
addB(1004, 836, 120, 160, 'slate', 'tower', '鼎盛中心', CYAN);
addB(836, 980, 88, 144, 'rose', 'shops', '金饰行', GOLD);
addB(1004, 1016, 120, 108, 'amber', 'shops', '糕点铺', PINK);
// r2c3 枫叶公寓（x:1242..1534）
addB(1256, 836, 128, 150, 'rose', 'apt', '枫叶公寓', GOLD);
addB(1400, 836, 126, 116, 'amber', 'apt');
addB(1256, 1006, 84, 118, 'teal', 'shops');
addB(1360, 1000, 110, 114, 'slate', 'apt', '东湖公寓', CYAN);
addB(1480, 972, 48, 152, 'brick', 'apt');
// r2c4 东岸百货（x:1686..2000）
addB(1700, 836, 160, 124, 'teal', 'tower', '东岸百货', GOLD);
addB(1870, 836, 116, 164, 'rose', 'shops', '电影院', PINK);
addB(1700, 990, 76, 134, 'amber', 'shops');
addB(1790, 1020, 120, 104, 'slate', 'shops', '唱片集市', CYAN);

// ── 第 3 行（y 1242..1534，南侧临街建筑上收 24px）──────────────
// r3c0 月桂酒店街区（x:0..298）
addB(14, 1256, 146, 154, 'violet', 'hotel', '月桂酒店', PINK);
addB(180, 1256, 104, 94, 'amber', 'shops', '酒馆', GOLD);
addB(180, 1370, 104, 70, 'teal', 'shops');
addB(14, 1424, 146, 104, 'rose', 'shops', '花店', LIME);
addB(180, 1452, 104, 76, 'slate', 'shops');
// r3c1 月桂庭院（藏身处 3，x:402..718）—— 藏身处原位；南侧建筑让出 36px 通道
addB(418, 1258, 134, 60, 'rose', 'shops', '月桂市场', GOLD);
addB(650, 1258, 54, 142, 'teal', 'shops');
addB(418, 1438, 74, 92, 'brick', 'shops');
addB(566, 1502, 138, 28, 'slate', 'shops');
// r3c2 夜猫市场（x:822..1138）
addB(836, 1256, 168, 114, 'brick', 'shops', '夜猫市场', GOLD);
addB(1024, 1256, 100, 84, 'amber', 'shops');
addB(836, 1390, 84, 138, 'teal', 'shops', '花鸟店', CYAN);
addB(1024, 1360, 100, 110, 'violet', 'shops', '旧物仓', PINK);
// r3c3 港湾公寓（x:1242..1534）
addB(1256, 1256, 134, 154, 'slate', 'apt', '港湾公寓', CYAN);
addB(1400, 1256, 126, 134, 'rose', 'apt');
addB(1256, 1430, 84, 92, 'teal', 'shops');
addB(1408, 1410, 58, 114, 'amber', 'apt');
addB(1478, 1410, 48, 114, 'brick', 'apt');
// r3c4 旧港暗巷（藏身处 4，x:1686..2000）—— 藏身处原位；西侧让道后保留南侧入口
addB(1700, 1256, 84, 62, 'violet', 'shops', '旧港杂货', GOLD);
addB(1820, 1256, 166, 56, 'copper', 'warehouse', '旧港仓', CYAN);
addB(1688, 1338, 36, 140, 'slate', 'apt');
addB(1928, 1332, 58, 118, 'rose', 'shops');
addB(1800, 1490, 186, 40, 'brick', 'shops', '鱼市', PINK);

// ── 第 4 行：南区（3.1：y≥1686）─────────────────────────────
// r4c0 南岸公园（无建筑，x:0..298, y:1686..2000）
// r4c1 松林小筑（x:402..718）
addB(416, 1700, 128, 134, 'amber', 'apt', '松林小筑', GOLD);
addB(564, 1700, 140, 104, 'teal', 'apt');
addB(416, 1854, 124, 132, 'rose', 'apt', '南湾公寓', PINK);
addB(564, 1820, 140, 100, 'slate', 'apt');
addB(564, 1940, 140, 46, 'brick', 'shops');
// r4c2 南城戏院（x:822..1138）
addB(836, 1700, 164, 104, 'violet', 'shops', '南城戏院', PINK);
addB(1020, 1700, 104, 100, 'teal', 'shops');
addB(836, 1814, 94, 172, 'brick', 'shops', '夜宵铺', GOLD);
addB(1020, 1820, 104, 90, 'amber', 'shops');
addB(1020, 1930, 104, 56, 'slate', 'shops');
// r4c3 街头篮球公园（无建筑，x:1242..1534, y:1686..2000）
// r4c4 南港货车场（x:1686..2000, y:1686..2000）：拆掉两栋无名仓库；南港仓/夜航船坞压成北沿矮棚，南侧是开放货车场
addB(1700, 1698, 140, 64, 'teal', 'warehouse', '南港仓', CYAN);
addB(1856, 1698, 130, 64, 'slate', 'warehouse', '夜航船坞', GOLD);

/* 2.0：街上的汽车已经升级为动态实体（见 30-entities.js 的 DRIVABLE_CAR_SPAWNS），
   不再烘焙进静态地图。建筑仍是步行/警员/静态碰撞的唯一来源；车辆碰撞由 OBB 专管。 */
const OBSTACLES = buildings;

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

/* ============================================================
   2.0 车辆几何与碰撞：旋转矩形（OBB）
   ------------------------------------------------------------
   车辆用真实朝向的旋转矩形做碰撞，不用小圆去拼车身：
     - 车身 vs 建筑/藏身处 AABB：SAT（分离轴）4 条轴，精确、不会穿角
     - 车身 vs 车身：SAT 4 条轴（两车各两条局部轴）
     - 车身 vs 行人/警员：圆 vs OBB 最近点
   高速穿墙靠「子步进」解决：将每帧位移切成每段最多 CAR_STEP_MAX px 的小段，
   每小段都检查碰撞，只有无碰撞的位置才提交，因此车永远不会卡进建筑内部。
   ============================================================ */

function obbHitsAABB(x, y, angle, hl, hw, rect, pad = 0) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const Rhl = hl + pad, Rhw = hw + pad;
  // 先用世界 X/Y 轴（AABB 的两条轴）快速排除；这同时就是 SAT 的 x/y 轴测试
  const ex = Math.abs(ca) * Rhl + Math.abs(sa) * Rhw;
  const ey = Math.abs(sa) * Rhl + Math.abs(ca) * Rhw;
  const bx = rect.x + rect.w / 2, by = rect.y + rect.h / 2, bhx = rect.w / 2, bhy = rect.h / 2;
  const dx = x - bx, dy = y - by;
  if (Math.abs(dx) > ex + bhx || Math.abs(dy) > ey + bhy) return false;
  // 再测试 OBB 的两条局部轴：X 轴 (ca,sa) 与 Y 轴 (-sa,ca)
  let dist = Math.abs(dx * ca + dy * sa);
  let other = bhx * Math.abs(ca) + bhy * Math.abs(sa);
  if (dist > Rhl + other) return false;
  dist = Math.abs(-dx * sa + dy * ca);
  other = bhx * Math.abs(sa) + bhy * Math.abs(ca);
  if (dist > Rhw + other) return false;
  return true;
}

/** 两个旋转矩形（车辆）的 SAT 碰撞；pad 可让判定提前/宽松（用于警车贴近逮捕判定） */
function obbHitsOBB(a, b, pad = 0) {
  const ac = Math.cos(a.angle), as = Math.sin(a.angle);
  const bc = Math.cos(b.angle), bs = Math.sin(b.angle);
  const ahl = a.spec.halfLength + pad, ahw = a.spec.halfWidth + pad;
  const bhl = b.spec.halfLength + pad, bhw = b.spec.halfWidth + pad;
  const dx = b.x - a.x, dy = b.y - a.y;
  // 四根候选轴：a的X/a的Y/b的X/b的Y
  const axes = [[ac, as], [-as, ac], [bc, bs], [-bs, bc]];
  for (let i = 0; i < 4; i++) {
    const nx = axes[i][0], ny = axes[i][1];
    const dist = Math.abs(dx * nx + dy * ny);
    const ra = ahl * Math.abs(ac * nx + as * ny) + ahw * Math.abs(-as * nx + ac * ny);
    const rb = bhl * Math.abs(bc * nx + bs * ny) + bhw * Math.abs(-bs * nx + bc * ny);
    if (dist > ra + rb) return false;
  }
  return true;
}

/** 点/圆到车辆旋转矩形的最近距离（用于 E 上车交互、上下车落点与碰撞反馈） */
function circleHitsOBB(px, py, r, x, y, angle, hl, hw) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const dx = px - x, dy = py - y;
  const lx = dx * ca + dy * sa;
  const ly = -dx * sa + dy * ca;
  const qx = clamp(lx, -hl, hl), qy = clamp(ly, -hw, hw);
  return dist2(lx, ly, qx, qy) < r * r;
}
function pointToOBB(px, py, x, y, angle, hl, hw) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const dx = px - x, dy = py - y;
  const lx = dx * ca + dy * sa;
  const ly = -dx * sa + dy * ca;
  const qx = clamp(lx, -hl, hl), qy = clamp(ly, -hw, hw);
  return { dist: Math.hypot(lx - qx, ly - qy), nx: (lx - qx) * ca + (ly - qy) * -sa, ny: (lx - qx) * sa + (ly - qy) * ca };
}
function pointHitsCar(px, py, r, car) {
  return circleHitsOBB(px, py, r, car.x, car.y, car.angle, car.spec.halfLength, car.spec.halfWidth);
}

/** 车辆是否碰到任何建筑或藏身处（藏身处对车等于一堵墙：车不能开进去获得保护） */
function vehicleHitsStatic(car, x = car.x, y = car.y, angle = car.angle) {
  const hl = car.spec.halfLength, hw = car.spec.halfWidth;
  // 地图边界：用 OBB 在世界轴上的投影半径夹取，保证车身整体留在图内
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const ex = Math.abs(ca) * hl + Math.abs(sa) * hw;
  const ey = Math.abs(sa) * hl + Math.abs(ca) * hw;
  if (x - ex < CAR_WORLD_PAD || x + ex > WORLD.w - CAR_WORLD_PAD) return true;
  if (y - ey < CAR_WORLD_PAD || y + ey > WORLD.h - CAR_WORLD_PAD) return true;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    // 便宜的包围盒粗筛再上 SAT
    if (x + ex < b.x || x - ex > b.x + b.w || y + ey < b.y || y - ey > b.y + b.h) continue;
    if (obbHitsAABB(x, y, angle, hl, hw, b)) return true;
  }
  for (let i = 0; i < HIDEOUTS.length; i++) {
    if (obbHitsAABB(x, y, angle, hl, hw, HIDEOUTS[i])) return true;
  }
  return false;
}

/* ---------------- 2.0 车辆道路导航图 ----------------
   城市有 4×4 = 16 个主干道交叉口；把交叉口作为节点、相邻交叉口之间的路段作为边，
   得到一张 16 节点、24 条边的无向路网。警车沿这张路网用 Dijkstra 规划路线，
   再配合车辆转向物理沿路口的中心点行驶；只有在玩家车辆附近且视线无遮挡时才直线冲刺。
   道路中心线天然避开 NPC 人行路线与初始停靠的车辆；玩家把车停在路中时，
   警车会以碰撞/追逐方式处理（玩家留在车里会被碰到，弃车后警车则会忽略空车继续赶路）。 */
const ROAD_NODES = [];
for (let r = 0; r < 4; r++) {
  for (let c = 0; c < 4; c++) ROAD_NODES.push({ id: r * 4 + c, r, c, x: ROADS[c], y: ROADS[r] });
}
const ROAD_ADJ = ROAD_NODES.map(node => {
  const out = [];
  if (node.r > 0) out.push(node.id - 4);
  if (node.r < 3) out.push(node.id + 4);
  if (node.c > 0) out.push(node.id - 1);
  if (node.c < 3) out.push(node.id + 1);
  return out;
});

function closestRoadNode(x, y) {
  let best = 0, bd = Infinity;
  for (const n of ROAD_NODES) {
    const d = dist2(x, y, n.x, n.y);
    if (d < bd) { bd = d; best = n.id; }
  }
  return best;
}

/** 16 节点路网上的 Dijkstra；返回从 startId 之后到 targetId 的节点序列（不含起点） */
function findRoadPath(startId, targetId) {
  if (startId === targetId) return [];
  const n = ROAD_NODES.length;
  const dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[startId] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1, ud = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
    if (u < 0) break;
    done[u] = true;
    if (u === targetId) break;
    for (const v of ROAD_ADJ[u]) {
      const w = Math.hypot(ROAD_NODES[u].x - ROAD_NODES[v].x, ROAD_NODES[u].y - ROAD_NODES[v].y);
      const nd = dist[u] + w;
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; }
    }
  }
  if (prev[targetId] === -1) return [];
  const path = [];
  for (let cur = targetId; cur !== startId; cur = prev[cur]) {
    path.push(cur);
    if (cur === -1) return [];
  }
  path.reverse();
  return path;
}

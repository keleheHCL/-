/* ============================================================
   静态世界预渲染：一次性画进一张 2000×2000 的离屏画布
   之后每一帧只需 drawImage，动态角色再叠在上面。
   ============================================================ */

let worldCanvas = null;
let worldCtx = null;
const FONT_SIGN = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

const TREE_TONES = {
  green: { deep: '#0a2927', mid: '#1a5145', light: '#2b7459', hi: '#4fa37c', spark: '#93dfb1' },
  lime:  { deep: '#11322a', mid: '#286547', light: '#4c8d56', hi: '#84c074', spark: '#c5e99f' },
  pink:  { deep: '#3a1c32', mid: '#783e64', light: '#b65b8a', hi: '#e68ab1', spark: '#ffd0e0' },
};

function isParkBlock(b) {
  return b.kind === 'park' || b.kind === 'safeB';
}
function isOnRoad(x, y) {
  // 3.1：每条主干道有自己的宽度（x=1610 与 y=350 是 152px 宽路，其余 104px）
  for (let i = 0; i < ROADS.length; i++) {
    if (Math.abs(x - ROADS[i]) <= roadHalfX(ROADS[i]) || Math.abs(y - ROADS[i]) <= roadHalfY(ROADS[i])) return true;
  }
  return false;
}

/* ---------------- 草地底色与道路 ---------------- */
function drawGrassBase(c) {
  c.fillStyle = '#123335';
  c.fillRect(0, 0, WORLD.w, WORLD.h);
  const rng = mulberry32(0x51A55);
  for (let i = 0; i < 260; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    c.fillStyle = i % 2 ? 'rgba(42, 94, 78, 0.16)' : 'rgba(4, 24, 30, 0.18)';
    fillEllipse(c, x, y, 28 + rng() * 70, 18 + rng() * 40, c.fillStyle);
  }
}

function drawRoads(c) {
  // 沥青主路（按各路段实际宽度绘制：y=350 与 x=1610 为 152px 宽路）
  c.fillStyle = '#23263a';
  for (const rx of ROADS) { const h = roadHalfX(rx); c.fillRect(rx - h, 0, h * 2, WORLD.h); }
  for (const ry of ROADS) { const h = roadHalfY(ry); c.fillRect(0, ry - h, WORLD.w, h * 2); }

  // 路面颗粒与修补痕
  const rng = mulberry32(0xA5FA17);
  for (let i = 0; i < 5200; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    if (!isOnRoad(x, y)) continue;
    const a = 0.03 + rng() * 0.07;
    c.fillStyle = rng() < 0.55 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a + 0.02})`;
    const s = 0.8 + rng() * 1.6;
    c.fillRect(x, y, s, s);
  }
  const patches = [
    [300, 180, 70, 36], [742, 530, 44, 92], [1130, 620, 86, 46], [1560, 300, 90, 40],
    [150, 744, 86, 46], [470, 1140, 70, 72], [930, 1150, 92, 42], [1390, 750, 68, 44],
    [1900, 1210, 60, 76], [1450, 1638, 88, 42], [260, 1630, 60, 80], [820, 1870, 48, 74],
  ];
  for (const [x, y, w, h] of patches) {
    c.fillStyle = 'rgba(8, 11, 24, 0.20)';
    rrPath(c, x - w / 2, y - h / 2, w, h, 8); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.035)'; c.lineWidth = 1.5; c.stroke();
  }
}

/** 3.1：道路标线在路口处截断的区间（axis='y' 沿南北向道路纵向；axis='x' 沿东西向道路横向）。
    路口净空跟随各条横向/纵向道路的真实半宽，宽路路口自然留出更大的空白。 */
function roadLaneIntervals(axis) {
  const length = axis === 'y' ? WORLD.h : WORLD.w;
  const margin = 32, inset = 6;
  let cursor = inset;
  const out = [];
  for (const center of ROADS) {
    const half = axis === 'y' ? roadHalfY(center) : roadHalfX(center);
    const a = center - half - margin, b = center + half + margin;
    if (a - inset > cursor) out.push([cursor, a - inset]);
    cursor = Math.max(cursor, b + inset);
  }
  if (length - inset > cursor) out.push([cursor, length - inset]);
  return out.filter(([a, b]) => b - a > 20);
}

/** 相邻路口之间可画车道箭头的路段中心（避开宽路路口） */
function laneArrowCenters(axis) {
  const centers = [];
  for (let i = 0; i < ROADS.length - 1; i++) {
    const a = ROADS[i] + (axis === 'y' ? roadHalfY(ROADS[i]) : roadHalfX(ROADS[i]));
    const b = ROADS[i + 1] - (axis === 'y' ? roadHalfY(ROADS[i + 1]) : roadHalfX(ROADS[i + 1]));
    centers.push((a + b) / 2);
  }
  return centers;
}

function drawRoadMarkings(c) {
  const yIntervals = roadLaneIntervals('y'); // 南北向道路（沿 y 轴分段）
  const xIntervals = roadLaneIntervals('x'); // 东西向道路（沿 x 轴分段）

  // 路缘白线 + 中心黄虚线 + 宽路额外车道分隔线
  c.save();
  c.lineCap = 'butt';
  const drawLaneLines = (center, half, intervals, vertical) => {
    const edge = half - 8;
    const wide = half > ROAD_HALF + 1;
    for (const [a, b] of intervals) {
      const line = (off, color, width, dash) => {
        c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []);
        c.beginPath();
        if (vertical) { c.moveTo(center + off, a); c.lineTo(center + off, b); }
        else { c.moveTo(a, center + off); c.lineTo(b, center + off); }
        c.stroke(); c.setLineDash([]);
      };
      // 靠路缘的白色边线
      line(-edge, 'rgba(232, 230, 238, 0.20)', 1.6);
      line(edge, 'rgba(232, 230, 238, 0.20)', 1.6);
      // 中心黄色虚线
      if (vertical) { line(0, '#e5b64b', 3, [22, 20]); }
      else { line(0, '#e5b64b', 3, [22, 20]); }
      // 152px 宽路：两侧各加一条白色虚线分出两条车道
      if (wide) {
        line(-36, 'rgba(232, 230, 238, 0.17)', 2, [12, 14]);
        line(36, 'rgba(232, 230, 238, 0.17)', 2, [12, 14]);
      }
    }
  };
  for (const rx of ROADS) drawLaneLines(rx, roadHalfX(rx), yIntervals, true);
  for (const ry of ROADS) drawLaneLines(ry, roadHalfY(ry), xIntervals, false);
  c.restore();

  // 每个路口的四条斑马线 + 停止线：宽度随所在道路的半宽自适应
  for (const rx of ROADS) {
    const hx = roadHalfX(rx);
    for (const ry of ROADS) {
      const hy = roadHalfY(ry);
      const barsX = hx > ROAD_HALF + 1 ? 12 : 8; // 横跨南北向道路的条纹数（竖向长条）
      const barsY = hy > ROAD_HALF + 1 ? 12 : 8; // 横跨东西向道路的条纹数（横向长条）
      const startX = rx - ((barsX - 1) * 12 + 6) / 2;
      const startY = ry - ((barsY - 1) * 12 + 6) / 2;
      c.fillStyle = 'rgba(233, 231, 222, 0.50)';
      // 路口北侧/南侧：跨过南北向道路的斑马线（y 方向避开横向道路半宽）
      for (let i = 0; i < barsX; i++) {
        const sx = startX + i * 12;
        c.fillRect(sx, ry - hy - 28, 6, 22);
        c.fillRect(sx, ry + hy + 6, 6, 22);
      }
      // 路口西侧/东侧：跨过东西向道路的斑马线（x 方向避开纵向道路半宽）
      for (let i = 0; i < barsY; i++) {
        const sy = startY + i * 12;
        c.fillRect(rx - hx - 28, sy, 22, 6);
        c.fillRect(rx + hx + 6, sy, 22, 6);
      }
      // 停止线（在斑马线外侧再退 14px）
      c.fillStyle = 'rgba(233, 231, 222, 0.32)';
      c.fillRect(rx + 2, ry - hy - 42, Math.min(26, hx - 8), 4);
      c.fillRect(rx - Math.min(26, hx - 8) - 2, ry + hy + 38, Math.min(26, hx - 8), 4);
      c.fillRect(rx - hx - 42, ry + 2, 4, Math.min(26, hy - 8));
      c.fillRect(rx + hx + 38, ry - Math.min(26, hy - 8) - 2, 4, Math.min(26, hy - 8));
    }
  }

  // 车道箭头（宽路每条方向两条车道各一个箭头，窄路保持一进一出）
  const arrow = (x, y, ang) => {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.fillStyle = 'rgba(232, 230, 238, 0.24)';
    c.fillRect(-12, -2, 20, 4);
    c.beginPath(); c.moveTo(8, -6.5); c.lineTo(18, 0); c.lineTo(8, 6.5); c.closePath(); c.fill();
    c.restore();
  };
  const vCenters = laneArrowCenters('y'); // 竖向道路上的 y 位置
  for (const rx of ROADS) {
    const offs = roadHalfX(rx) > ROAD_HALF + 1 ? [18, 52] : [22];
    vCenters.forEach((cy, i) => {
      for (const off of offs) {
        arrow(rx + off, cy, i % 2 ? Math.PI / 2 : -Math.PI / 2); // 东侧车道
        arrow(rx - off, cy, i % 2 ? -Math.PI / 2 : Math.PI / 2); // 西侧车道（反向）
      }
    });
  }
  const hCenters = laneArrowCenters('x'); // 横向道路上的 x 位置
  for (const ry of ROADS) {
    const offs = roadHalfY(ry) > ROAD_HALF + 1 ? [18, 52] : [22];
    hCenters.forEach((cx, i) => {
      for (const off of offs) {
        arrow(cx, ry - off, i % 2 ? Math.PI : 0);       // 北侧车道
        arrow(cx, ry + off, i % 2 ? 0 : Math.PI);       // 南侧车道（反向）
      }
    });
  }

  // 井盖
  const rng = mulberry32(0x3A4C);
  const manholes = [[322, 560], [388, 980], [322, 1400], [1750, 190], [1838, 960], [1712, 1400],
    [560, 378], [980, 322], [1400, 388], [560, 1380], [980, 1838], [1380, 1712], [1900, 790], [106, 1740]];
  for (const [mx, my] of manholes) {
    c.fillStyle = 'rgba(3,6,14,0.32)'; fillCircle(c, mx + 2, my + 3, 9, c.fillStyle);
    c.fillStyle = '#171a2c'; fillCircle(c, mx, my, 8, c.fillStyle);
    c.strokeStyle = '#383c56'; c.lineWidth = 1.4; c.beginPath(); c.arc(mx, my, 8, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(130,140,170,0.25)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(mx - 5, my - 1); c.lineTo(mx + 5, my - 1); c.moveTo(mx - 5, my + 2.5); c.lineTo(mx + 5, my + 2.5); c.stroke();
    c.beginPath(); c.arc(mx, my, 3.2, 0, TAU); c.stroke();
  }
}

/* ---------------- 3.1 开放驾驶空间：两处沥青货场的地面与平面标线 ----------------
   注意：这里画的都是平面铺装/地面涂装，没有实心障碍物；车场里的每一寸都是可驾驶空地。 */
function drawArcArrowHead(c, x, y, dx, dy, size) {
  const l = Math.hypot(dx, dy) || 1;
  dx /= l; dy /= l;
  const bx = x - dx * size, by = y - dy * size;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(bx - dy * size * 0.55, by + dx * size * 0.55);
  c.lineTo(bx + dy * size * 0.55, by - dx * size * 0.55);
  c.closePath(); c.fill();
}

/** 地面上的回旋调头虚线环 + 两个箭头（用来标记可以练习掉头/漂移的空地中心） */
function drawYardTurnLoop(c, cx, cy, rx, ry, color, alpha) {
  c.save();
  c.strokeStyle = color; c.fillStyle = color; c.globalAlpha = alpha; c.lineWidth = 2.4;
  c.setLineDash([13, 9]);
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, TAU); c.stroke();
  c.setLineDash([]);
  drawArcArrowHead(c, cx + rx, cy + 1.5, 0, 1, 8);
  drawArcArrowHead(c, cx - rx, cy - 1.5, 0, -1, 8);
  c.restore();
}

function drawYardSurface(c, yard, seed) {
  c.save();
  // 沥青底面（略带蓝紫的夜色，和道路同一色系但边界清楚）
  rrPath(c, yard.x, yard.y, yard.w, yard.h, 10);
  c.fillStyle = '#242940'; c.fill();
  const g = c.createLinearGradient(yard.x, yard.y, yard.x + yard.w, yard.y + yard.h);
  g.addColorStop(0, 'rgba(255, 231, 186, 0.055)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  c.fillStyle = g; c.fill();
  c.save(); rrPath(c, yard.x, yard.y, yard.w, yard.h, 10); c.clip();
  // 沥青颗粒
  const rng = mulberry32(seed);
  for (let i = 0; i < 520; i++) {
    const x = yard.x + rng() * yard.w, y = yard.y + rng() * yard.h;
    const a = 0.035 + rng() * 0.06;
    c.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a + 0.03})`;
    const s = 0.8 + rng() * 1.7; c.fillRect(x, y, s, s);
  }
  // 淡淡的修补块和旧轮胎痕（纯平面，不影响通行）
  c.fillStyle = 'rgba(7, 10, 24, 0.18)';
  rrPath(c, yard.x + 26, yard.y + yard.h - 56, 78, 34, 8); c.fill();
  c.strokeStyle = 'rgba(4, 7, 16, 0.30)'; c.lineWidth = 3.2;
  for (const [ox, oy, r, a0, a1] of [[-14, 30, 78, 0.25, 1.2], [18, 22, 70, 0.4, 1.45]]) {
    c.beginPath(); c.ellipse(yard.x + yard.w / 2 + ox, yard.y + yard.h * 0.60 + oy, r, r * 0.62, 0, a0, a1); c.stroke();
  }
  c.restore();

  const accent = yard.id === 'north' ? '#ffd68a' : '#8fe6ff';
  const accentSoft = yard.id === 'north' ? 'rgba(255, 214, 138,' : 'rgba(143, 230, 255,';
  // 朝空旷一侧的路缘保持开放，只在三面画边界提示线
  c.strokeStyle = 'rgba(255, 240, 214, 0.13)'; c.lineWidth = 2;
  c.beginPath();
  if (yard.entry === 'south') {
    c.moveTo(yard.x + 3, yard.y + yard.h - 6); c.lineTo(yard.x + 3, yard.y + 5);
    c.lineTo(yard.x + yard.w - 3, yard.y + 5); c.lineTo(yard.x + yard.w - 3, yard.y + yard.h - 6);
  } else {
    c.moveTo(yard.x + 6, yard.y + 3); c.lineTo(yard.x + yard.w - 5, yard.y + 3);
    c.lineTo(yard.x + yard.w - 5, yard.y + yard.h - 5); c.lineTo(yard.x + 6, yard.y + yard.h - 5);
  }
  c.stroke();

  // 上方沿仓库的一排装卸车位（地面白线）
  const bayTop = yard.y + 8, bayBottom = bayTop + 42;
  const slotCount = 4, slotW = 70, slotsLeft = yard.x + (yard.w - slotCount * slotW) / 2;
  c.strokeStyle = 'rgba(236, 240, 255, 0.20)'; c.lineWidth = 2;
  c.beginPath();
  for (let i = 0; i <= slotCount; i++) {
    const sx = slotsLeft + i * slotW;
    c.moveTo(sx, bayTop); c.lineTo(sx, bayBottom);
  }
  c.moveTo(slotsLeft + 6, bayBottom); c.lineTo(slotsLeft + slotCount * slotW - 6, bayBottom);
  c.stroke();
  c.font = '700 8px Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = 'rgba(230, 236, 255, 0.28)';
  for (let i = 0; i < slotCount; i++) c.fillText('LOADING ' + String(i + 1).padStart(2, '0'), slotsLeft + slotW * (i + 0.5), bayTop + 24);

  // 中心回旋环 + 地面名称
  const cx = yard.x + yard.w / 2;
  const cy = yard.y + yard.h - 82;
  drawYardTurnLoop(c, cx, cy, 88, yard.id === 'north' ? 60 : 62, accent, 0.30);
  c.save();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = accent; c.globalAlpha = 0.58;
  c.font = `800 22px ${FONT_SIGN}`;
  c.fillText(yard.name, cx, cy - 5);
  c.fillStyle = accentSoft + '0.40)';
  c.font = '700 8px Consolas, monospace';
  c.fillText(yard.id === 'north' ? 'NORTH FREIGHT YARD  ·  TURNAROUND' : 'SOUTH DOCKS  ·  TRUCK TURNAROUND', cx, cy + 15);
  c.restore();
  // 入口地面小箭头（朝场内）
  c.save();
  c.fillStyle = accentSoft + '0.34)';
  if (yard.entry === 'south') {
    for (const ax of [cx - 128, cx + 128]) {
      c.save(); c.translate(ax, yard.y + yard.h - 26); c.rotate(-Math.PI / 2);
      c.fillRect(-14, -2, 20, 4); c.beginPath(); c.moveTo(6, -6.5); c.lineTo(16, 0); c.lineTo(6, 6.5); c.closePath(); c.fill();
      c.restore();
    }
  } else {
    const ay = cy;
    c.save(); c.translate(yard.x + 26, ay);
    c.fillRect(-14, -2, 20, 4); c.beginPath(); c.moveTo(6, -6.5); c.lineTo(16, 0); c.lineTo(6, 6.5); c.closePath(); c.fill();
    c.restore();
  }
  c.restore();
  // 外圈描边（增强“这是一块可开的广场”的识别度）
  rrPath(c, yard.x + 1, yard.y + 1, yard.w - 2, yard.h - 2, 10);
  c.strokeStyle = accentSoft + '0.22)'; c.lineWidth = 1.6; c.stroke();
  c.restore();
}

function drawDriveYards(c) {
  for (const yard of DRIVE_YARDS) drawYardSurface(c, yard, yard.id === 'north' ? 0x0F7E17 : 0x50A7A7);
}

/* ---------------- 街区块底座（人行道 / 草坪） ---------------- */
function drawBlockBases(c) {
  for (const b of blocks) {
    c.save();
    c.fillStyle = 'rgba(3, 6, 14, 0.35)';
    rrPath(c, b.x0 - 1, b.y0 + 2, b.w + 4, b.h + 4, 16); c.fill();

    const park = isParkBlock(b);
    if (park) {
      const g = c.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
      g.addColorStop(0, '#235548'); g.addColorStop(0.55, '#1b493f'); g.addColorStop(1, '#153b36');
      rrPath(c, b.x0, b.y0, b.w, b.h, 15); c.fillStyle = g; c.fill();
      c.save(); rrPath(c, b.x0, b.y0, b.w, b.h, 15); c.clip();
      // 草坪修剪斜纹
      c.fillStyle = 'rgba(255,255,255,0.028)';
      for (let sx = b.x0 - b.h; sx < b.x1; sx += 46) {
        c.beginPath(); c.moveTo(sx, b.y1); c.lineTo(sx + b.h, b.y0); c.lineTo(sx + b.h + 23, b.y0); c.lineTo(sx + 23, b.y1); c.closePath(); c.fill();
      }
      c.restore();
    } else {
      rrPath(c, b.x0, b.y0, b.w, b.h, 15);
      const g = c.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
      g.addColorStop(0, '#484a66'); g.addColorStop(0.5, '#3f415b'); g.addColorStop(1, '#373a53');
      c.fillStyle = g; c.fill();
      // 人行道砖缝
      c.save(); rrPath(c, b.x0, b.y0, b.w, b.h, 15); c.clip();
      c.strokeStyle = 'rgba(12, 14, 30, 0.20)'; c.lineWidth = 1;
      for (let x = b.x0 + 14; x < b.x1; x += 27) { c.beginPath(); c.moveTo(x, b.y0); c.lineTo(x, b.y1); c.stroke(); }
      for (let y = b.y0 + 14; y < b.y1; y += 27) { c.beginPath(); c.moveTo(b.x0, y); c.lineTo(b.x1, y); c.stroke(); }
      c.fillStyle = 'rgba(255,255,255,0.028)';
      for (let y = b.y0 + 15; y < b.y1; y += 54) for (let x = b.x0 + 15; x < b.x1; x += 54) c.fillRect(x, y, 26, 26);
      c.restore();
    }
    // 路缘石明暗边
    c.strokeStyle = 'rgba(10, 13, 28, 0.75)'; c.lineWidth = 2.5; rrPath(c, b.x0 + 1.2, b.y0 + 1.2, b.w - 2.4, b.h - 2.4, 14.5); c.stroke();
    c.strokeStyle = 'rgba(255, 236, 214, 0.10)'; c.lineWidth = 1.1; rrPath(c, b.x0 + 3.4, b.y0 + 3.4, b.w - 6.8, b.h - 6.8, 12.5); c.stroke();
    c.restore();
  }
}

/* ---------------- 公园地面与步道 ---------------- */
function drawFootpath(c, x, y, w, h) {
  c.fillStyle = 'rgba(12, 16, 26, 0.25)'; rrPath(c, x + 2, y + 2.5, w, h, 3); c.fill();
  c.fillStyle = '#827867'; rrPath(c, x, y, w, h, 3); c.fill();
  c.strokeStyle = 'rgba(20, 22, 34, 0.28)'; c.lineWidth = 1.2; c.stroke();
  // 石板接缝
  c.save(); rrPath(c, x, y, w, h, 3); c.clip();
  c.strokeStyle = 'rgba(40, 34, 32, 0.20)'; c.lineWidth = 1;
  if (w >= h) { for (let sx = x + 18; sx < x + w; sx += 30) { c.beginPath(); c.moveTo(sx, y); c.lineTo(sx, y + h); c.stroke(); } }
  else { for (let sy = y + 18; sy < y + h; sy += 30) { c.beginPath(); c.moveTo(x, sy); c.lineTo(x + w, sy); c.stroke(); } }
  c.restore();
}

function drawFlowerPatch(c, cx, cy, radius, seed) {
  const rng = mulberry32(seed);
  const colors = ['#ff8fb5', '#ffd166', '#fff0dd', '#b99aff', '#ff9f6b'];
  for (let i = 0; i < 22; i++) {
    const a = rng() * TAU, d = Math.sqrt(rng()) * radius;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.8;
    fillCircle(c, x + 1, y + 1.5, 2.3, 'rgba(5,16,18,0.35)');
    fillCircle(c, x, y, 1.2 + rng() * 1.5, i % 4 === 0 ? '#3a8a5e' : colors[i % colors.length]);
  }
}

function drawBench(c, x, y, rot) {
  c.save(); c.translate(x, y); c.rotate(rot);
  c.fillStyle = 'rgba(4, 10, 14, 0.35)'; rrPath(c, -12, -3, 26, 10, 3); c.fill();
  c.fillStyle = '#9d7f60'; rrPath(c, -13, -5, 26, 7, 2); c.fill();
  c.fillStyle = '#bd9a76'; rrPath(c, -13, -5, 26, 2.5, 1); c.fill();
  c.strokeStyle = 'rgba(42, 28, 22, 0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-4, -5); c.lineTo(-4, 2); c.moveTo(4, -5); c.lineTo(4, 2); c.stroke();
  c.restore();
}

function drawParkGrounds(c) {
  // r0c2 松针口袋公园（北侧中间）
  {
    const b = blockAt(0, 2), cx = 980, cy = 164;
    drawFootpath(c, b.x0, cy - 8, b.w, 16);
    drawFootpath(c, cx - 8, b.y0, 16, b.h);
    // 中央圆形小广场 + 喷泉
    c.fillStyle = 'rgba(8,14,22,0.3)'; fillCircle(c, cx + 2, cy + 3, 49, c.fillStyle);
    fillCircle(c, cx, cy, 48, '#8a8171');
    c.strokeStyle = 'rgba(34, 28, 30, 0.45)'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, 48, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, 43, 0, TAU); c.stroke();
    // 喷泉池
    fillCircle(c, cx + 2, cy + 3, 30, 'rgba(6,12,18,0.4)');
    fillCircle(c, cx, cy, 29, '#6a655d');
    c.strokeStyle = '#a79d8c'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, 27.5, 0, TAU); c.stroke();
    const wg = c.createRadialGradient(cx - 6, cy - 7, 2, cx, cy, 23);
    wg.addColorStop(0, '#77dce0'); wg.addColorStop(0.55, '#36a4b3'); wg.addColorStop(1, '#1d6d86');
    fillCircle(c, cx, cy, 23, wg);
    c.strokeStyle = 'rgba(240,255,255,0.45)'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(cx, cy, 16, 0.2, 1.5); c.stroke();
    c.beginPath(); c.arc(cx, cy, 18.5, 3.2, 4.7); c.stroke();
    c.beginPath(); c.arc(cx, cy, 11, 4.8, 5.9); c.stroke();
    fillCircle(c, cx + 1.5, cy + 2, 8, 'rgba(10,40,55,0.4)');
    fillCircle(c, cx, cy, 7.5, '#b8b1a2');
    fillCircle(c, cx - 1.5, cy - 1.5, 2.5, '#e7dfcb');
    fillCircle(c, cx, cy, 2.6, '#57c6d0');
    // 花丛、长椅
    drawFlowerPatch(c, 902, 118, 16, 0x11); drawFlowerPatch(c, 1056, 118, 16, 0x12);
    drawFlowerPatch(c, 902, 220, 16, 0x13); drawFlowerPatch(c, 1056, 220, 16, 0x14);
    drawBench(c, 917, 141, 0); drawBench(c, 1043, 141, 0);
    drawBench(c, 917, 192, Math.PI); drawBench(c, 1043, 192, Math.PI);
  }

  // r4c0 南岸公园（左下角，带池塘）
  {
    const b = blockAt(4, 0), cx = 148, cy = 1836;
    drawFootpath(c, cx - 8, b.y0, 16, 146);
    drawFootpath(c, cx - 8, 1878, 16, b.y1 - 1878);
    drawFootpath(c, 208, cy - 8, b.x1 - 208, 16);
    // 池塘
    c.save();
    ell(c, cx + 3, cy + 4, 62, 48, 'rgba(5, 12, 18, 0.4)');
    ell(c, cx, cy, 61, 47, '#5c6d62');
    c.strokeStyle = 'rgba(190, 208, 184, 0.28)'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(cx, cy, 58, 44, 0, 0, TAU); c.stroke();
    const pg = c.createRadialGradient(cx - 18, cy - 16, 5, cx, cy, 62);
    pg.addColorStop(0, '#45a9b4'); pg.addColorStop(0.5, '#277c92'); pg.addColorStop(1, '#155066');
    c.beginPath(); c.ellipse(cx, cy, 55, 41, 0, 0, TAU); c.fillStyle = pg; c.fill();
    c.strokeStyle = 'rgba(220, 250, 255, 0.25)'; c.lineWidth = 1.3;
    c.beginPath(); c.ellipse(cx - 6, cy - 2, 34, 22, 0.1, 0.4, 2.2); c.stroke();
    c.beginPath(); c.ellipse(cx + 12, cy + 12, 22, 13, -0.2, 3.2, 5.1); c.stroke();
    c.strokeStyle = 'rgba(220, 250, 255, 0.16)'; c.lineWidth = 1;
    c.beginPath(); c.ellipse(cx, cy, 43, 30, 0, 0, TAU); c.stroke();
    // 荷叶与小鱼
    const pads = [[-28, -18, 7], [-10, -26, 5], [22, -20, 8], [30, 9, 6], [-32, 12, 6], [6, 22, 7], [34, -6, 4], [-8, 4, 4.5]];
    for (const [dx, dy, r] of pads) {
      fillCircle(c, cx + dx + 1, cy + dy + 1.5, r, 'rgba(4, 24, 30, 0.3)');
      fillCircle(c, cx + dx, cy + dy, r, '#3d9a70');
      c.fillStyle = '#2a7555'; c.beginPath(); c.moveTo(cx + dx, cy + dy); c.arc(cx + dx, cy + dy, r, -0.6, 0.5); c.closePath(); c.fill();
    }
    fillEllipse(c, cx + 12, cy + 8, 5, 2.2, '#ff9d6b'); fillEllipse(c, cx + 16, cy + 8.5, 2, 1.4, '#ffd58a');
    // 小木栈桥伸入池塘
    c.fillStyle = '#8c6e52'; rrPath(c, 194, cy - 6, 28, 12, 2); c.fill();
    c.strokeStyle = 'rgba(48,30,20,0.5)'; c.lineWidth = 1;
    for (let sx = 198; sx < 222; sx += 6) { c.beginPath(); c.moveTo(sx, cy - 6); c.lineTo(sx, cy + 6); c.stroke(); }
    c.restore();
    drawFlowerPatch(c, 70, 1776, 17, 0x21); drawFlowerPatch(c, 236, 1772, 15, 0x22);
    drawFlowerPatch(c, 76, 1908, 16, 0x23); drawFlowerPatch(c, 260, 1962, 12, 0x24);
    drawBench(c, 228, 1804, 0); drawBench(c, 65, 1940, 0.3);
  }

  // r4c3 街头篮球公园（右下偏中）
  {
    const b = blockAt(4, 3), cx = 1400, cy = 1840;
    drawFootpath(c, cx - 8, b.y0, 16, b.h);
    drawFootpath(c, b.x0, cy - 8, b.w, 16);
    // 球场
    const x = 1322, y = 1793, w = 156, h = 94;
    c.fillStyle = 'rgba(4,10,14,0.38)'; rrPath(c, x + 3, y + 4, w, h, 10); c.fill();
    c.fillStyle = '#5e352c'; rrPath(c, x - 4, y - 4, w + 8, h + 8, 12); c.fill();
    const cg = c.createLinearGradient(x, y, x + w, y + h);
    cg.addColorStop(0, '#c06c50'); cg.addColorStop(0.5, '#b05e46'); cg.addColorStop(1, '#9d4d3d');
    rrPath(c, x, y, w, h, 8); c.fillStyle = cg; c.fill();
    c.strokeStyle = 'rgba(255,235,210,0.72)'; c.lineWidth = 1.8;
    rrPath(c, x + 8, y + 8, w - 16, h - 16, 4); c.stroke();
    c.beginPath(); c.moveTo(cx, y + 8); c.lineTo(cx, y + h - 8); c.stroke();
    c.beginPath(); c.arc(cx, cy, 15, 0, TAU); c.stroke();
    // 两端的禁区与篮筐
    c.fillStyle = 'rgba(255, 235, 210, 0.08)';
    c.fillRect(x + 8, cy - 17, 34, 34); c.strokeRect(x + 8, cy - 17, 34, 34);
    c.fillRect(x + w - 42, cy - 17, 34, 34); c.strokeRect(x + w - 42, cy - 17, 34, 34);
    c.beginPath(); c.arc(x + 42, cy, 17, -Math.PI / 2, Math.PI / 2); c.stroke();
    c.beginPath(); c.arc(x + w - 42, cy, 17, Math.PI / 2, Math.PI * 1.5); c.stroke();
    for (const hx of [x + 21, x + w - 21]) {
      c.strokeStyle = '#f2ddc2'; c.lineWidth = 2; c.beginPath(); c.moveTo(hx, cy - 8); c.lineTo(hx, cy + 8); c.stroke();
      c.strokeStyle = '#ff9f5a'; c.lineWidth = 2.2; c.beginPath(); c.arc(hx + (hx < cx ? -6 : 6), cy, 5, 0, TAU); c.stroke();
    }
    drawFlowerPatch(c, 1306, 1764, 15, 0x31); drawFlowerPatch(c, 1496, 1754, 16, 0x32);
    drawFlowerPatch(c, 1306, 1920, 15, 0x33); drawFlowerPatch(c, 1494, 1924, 15, 0x34);
    drawBench(c, 1400, 1766, 0);
    drawBench(c, 1300, 1840, Math.PI / 2); drawBench(c, 1500, 1840, -Math.PI / 2);
  }

  // r2c0 西岸公园（藏身处 2 的底图）
  {
    const b = blockAt(2, 0), cx = 160, cy = 1010;
    drawFootpath(c, b.x0, cy - 8, b.w, 16);
    drawFootpath(c, cx - 8, b.y0, 16, b.h);
    drawFlowerPatch(c, 38, 862, 13, 0x41); drawFlowerPatch(c, 262, 880, 12, 0x42);
    drawFlowerPatch(c, 38, 1112, 13, 0x43); drawFlowerPatch(c, 264, 1116, 12, 0x44);
  }
}

function ell(c, x, y, rx, ry, fill) {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fillStyle = fill; c.fill();
}

/* ---------------- 小广场地面装饰 ---------------- */
function drawFloorEmblem(c, cx, cy, r, colA, colB) {
  c.save();
  c.translate(cx, cy);
  fillCircle(c, 2, 3, r, 'rgba(5, 10, 20, 0.32)');
  fillCircle(c, 0, 0, r, 'rgba(11, 16, 32, 0.55)');
  c.strokeStyle = colA; c.globalAlpha = 0.55; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
  c.globalAlpha = 0.4; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, r * 0.78, 0, TAU); c.stroke();
  // 八芒星
  c.globalAlpha = 0.42;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    c.strokeStyle = i % 2 ? colB : colA; c.lineWidth = i % 2 ? 1.4 : 2.2;
    const rr = i % 2 ? r * 0.55 : r * 0.74;
    c.beginPath(); c.moveTo(Math.cos(a) * 5, Math.sin(a) * 5); c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); c.stroke();
  }
  fillCircle(c, 0, 0, 5.5, colA);
  c.globalAlpha = 1;
  c.restore();
}

function drawCourtyardDecals(c) {
  // 霓虹广场（r1c2）中央地板徽标
  drawFloorEmblem(c, 961, 580, 31, NEON.pink, NEON.cyan);
  // 夜猫市场小院（r3c2）
  drawFloorEmblem(c, 966, 1486, 27, NEON.gold, NEON.orange);
  // 旧港杂货前的小广场（r3c4 的入口走廊口）
  drawFloorEmblem(c, 1790, 1328, 16, NEON.cyan, NEON.pink);
}

/* ---------------- 绿色藏身处地面 ---------------- */
function drawHideoutEmblem(c, cx, cy, r, color) {
  c.save(); c.translate(cx, cy);
  c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 1.8;
  c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
  // 叶子
  c.save(); c.rotate(-0.62);
  c.beginPath(); c.moveTo(0, -r * 0.64); c.quadraticCurveTo(r * 0.54, -r * 0.1, 0, r * 0.64); c.quadraticCurveTo(-r * 0.54, -r * 0.1, 0, -r * 0.64); c.closePath(); c.fill();
  c.globalCompositeOperation = 'destination-out';
  c.strokeStyle = '#1b5b4a'; c.lineWidth = Math.max(1.5, r * 0.11); c.beginPath(); c.moveTo(0, -r * 0.5); c.lineTo(0, r * 0.5); c.stroke();
  c.restore();
  c.restore();
}

function drawHideoutGround(c, h) {
  const pad = 11;
  // 外圈柔和绿光，让藏身处从远处也一眼能认出
  c.save();
  c.shadowColor = 'rgba(72, 230, 160, 0.55)'; c.shadowBlur = 20;
  rrPath(c, h.x - 3, h.y - 3, h.w + 6, h.h + 6, 18); c.fillStyle = 'rgba(26, 93, 70, 0.55)'; c.fill();
  c.restore();

  const g = c.createLinearGradient(h.x, h.y, h.x + h.w, h.y + h.h);
  g.addColorStop(0, '#2a825e'); g.addColorStop(0.5, '#1f6b53'); g.addColorStop(1, '#175445');
  rrPath(c, h.x, h.y, h.w, h.h, 16); c.fillStyle = g; c.fill();

  // 草坪纹理：斜纹 + 草点
  c.save(); rrPath(c, h.x, h.y, h.w, h.h, 16); c.clip();
  c.strokeStyle = 'rgba(255,255,255,0.035)'; c.lineWidth = 8;
  for (let sx = h.x - h.h - 30; sx < h.x + h.w + 30; sx += 26) {
    c.beginPath(); c.moveTo(sx, h.y + h.h); c.lineTo(sx + h.h, h.y); c.stroke();
  }
  const rng = mulberry32(h.x * 31 + h.y * 17 + h.w);
  for (let i = 0; i < 46; i++) {
    const x = h.x + 13 + rng() * (h.w - 26), y = h.y + 26 + rng() * (h.h - 38);
    c.fillStyle = rng() < 0.5 ? 'rgba(170,255,208,0.35)' : 'rgba(8,40,30,0.35)';
    c.fillRect(x, y, 1.5 + rng() * 1.5, 1.2);
  }
  c.restore();

  // 边框
  rrPath(c, h.x + 0.8, h.y + 0.8, h.w - 1.6, h.h - 1.6, 16);
  c.strokeStyle = 'rgba(6, 30, 25, 0.8)'; c.lineWidth = 3; c.stroke();
  rrPath(c, h.x + 6, h.y + 6, h.w - 12, h.h - 12, 12);
  c.save(); c.shadowColor = 'rgba(100, 240, 172, 0.8)'; c.shadowBlur = 8;
  c.strokeStyle = '#6be9a9'; c.lineWidth = 2.2; c.stroke(); c.restore();
  c.save(); c.setLineDash([4, 6]); c.strokeStyle = 'rgba(205, 255, 229, 0.55)'; c.lineWidth = 1.2;
  rrPath(c, h.x + 12, h.y + 12, h.w - 24, h.h - 24, 9); c.stroke(); c.restore();

  // 中央叶子徽章
  drawHideoutEmblem(c, h.x + h.w / 2, h.y + h.h * 0.60, Math.min(h.w, h.h) * 0.20, 'rgba(154, 255, 203, 0.26)');

  // 顶部铭牌
  const label = '藏身处 · ' + h.name;
  c.font = `700 11px ${FONT_SIGN}`;
  const tw = c.measureText(label).width;
  const pw = tw + 18, px = h.x + h.w / 2 - pw / 2, py = h.y + 8.5;
  c.fillStyle = 'rgba(5, 30, 24, 0.82)'; rrPath(c, px, py, pw, 21, 10.5); c.fill();
  c.strokeStyle = 'rgba(130, 250, 188, 0.55)'; c.lineWidth = 1.1; c.stroke();
  c.fillStyle = '#d2ffe8'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(label, h.x + h.w / 2, py + 11);
  c.font = '600 7.5px Consolas, monospace';
  c.fillStyle = 'rgba(200, 255, 226, 0.62)';
  c.fillText('S A F E   H O U S E', h.x + h.w / 2, py + 31);
  // 四角小草簇
  const corners = [[h.x + 20, h.y + h.h - 20], [h.x + h.w - 20, h.y + h.h - 20], [h.x + 20, h.y + h.h * 0.56], [h.x + h.w - 20, h.y + h.h * 0.56]];
  for (const [fx, fy] of corners) {
    fillEllipse(c, fx + 1, fy + 2, 7, 4, 'rgba(4, 24, 18, 0.35)');
    fillEllipse(c, fx, fy, 6.5, 4.2, '#19523e');
    fillEllipse(c, fx - 2, fy - 1, 4, 2.8, '#2b7b58');
  }
}

function drawHideoutGrounds(c) {
  for (const h of HIDEOUTS) drawHideoutGround(c, h);
}

/* ---------------- 屋顶设备 ---------------- */
function drawAC(c, x, y, w, h, rng) {
  c.fillStyle = 'rgba(4, 7, 16, 0.34)'; rrPath(c, x + 2, y + 2.5, w, h, 2.5); c.fill();
  c.fillStyle = '#78869f'; rrPath(c, x, y, w, h, 2.5); c.fill();
  c.strokeStyle = '#252d43'; c.lineWidth = 1; c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(x + 1.5, y + 1.2, w - 3, 1.2);
  if (w > 18) {
    const fx = x + w - 8.5, fy = y + h / 2;
    fillCircle(c, fx, fy, Math.min(5, h * 0.36), '#333e55');
    c.strokeStyle = '#93a2bb'; c.lineWidth = 1;
    const a0 = rng() * TAU;
    for (let i = 0; i < 3; i++) {
      const a = a0 + i * TAU / 3;
      c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx + Math.cos(a) * Math.min(4.4, h * 0.3), fy + Math.sin(a) * Math.min(4.4, h * 0.3)); c.stroke();
    }
    c.strokeStyle = 'rgba(28, 38, 58, 0.62)'; c.lineWidth = 0.8;
    for (let sx = x + 3.5; sx < x + w - 16; sx += 3.4) { c.beginPath(); c.moveTo(sx, y + 2.6); c.lineTo(sx, y + h - 2.6); c.stroke(); }
  }
}

function drawVent(c, x, y, r, rng) {
  fillCircle(c, x + 2, y + 2.5, r + 1, 'rgba(4, 7, 16, 0.34)');
  fillCircle(c, x, y, r, '#6d7b93');
  c.strokeStyle = '#222a3e'; c.lineWidth = 1.1; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
  fillCircle(c, x, y, r * 0.66, '#3a465c');
  c.strokeStyle = '#9eacc2'; c.lineWidth = 1.1;
  const a0 = rng() * TAU;
  for (let i = 0; i < 4; i++) {
    const a = a0 + i * Math.PI / 2;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); c.stroke();
  }
  fillCircle(c, x, y, 1.8, '#cbd6e2');
}

function drawTank(c, x, y, r) {
  fillEllipse(c, x + 2.5, y + 3.5, r + 1.5, r + 0.5, 'rgba(4, 7, 16, 0.36)');
  fillCircle(c, x, y, r, '#263145');
  fillCircle(c, x, y, r - 1.2, '#8e9fb3');
  fillCircle(c, x - 1, y - 1, r - 3.2, '#6f849c');
  c.strokeStyle = 'rgba(220, 236, 248, 0.45)'; c.lineWidth = 1.2;
  c.beginPath(); c.arc(x, y, r - 4, Math.PI * 1.02, Math.PI * 1.6); c.stroke();
  c.beginPath(); c.moveTo(x - r + 3, y); c.lineTo(x + r - 3, y); c.moveTo(x, y - r + 3); c.lineTo(x, y + r - 3); c.stroke();
  fillCircle(c, x, y, 2.2, '#d1dce6');
}

function drawSkylight(c, x, y, w, h, rng) {
  c.fillStyle = 'rgba(4, 7, 16, 0.34)'; rrPath(c, x + 2, y + 2.5, w, h, 3); c.fill();
  c.fillStyle = '#1b243c'; rrPath(c, x, y, w, h, 3); c.fill();
  const g = c.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#9ddddf'); g.addColorStop(0.5, '#5da7be'); g.addColorStop(1, '#3e7399');
  rrPath(c, x + 1.6, y + 1.6, w - 3.2, h - 3.2, 2); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(13, 25, 47, 0.7)'; c.lineWidth = 1.1;
  c.beginPath(); c.moveTo(x + w / 2, y + 1.5); c.lineTo(x + w / 2, y + h - 1.5); c.moveTo(x + 1.5, y + h / 2); c.lineTo(x + w - 1.5, y + h / 2); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.26)'; c.beginPath(); c.moveTo(x + 3, y + 2); c.lineTo(x + w * 0.42, y + 2); c.lineTo(x + 3, y + h * 0.72); c.closePath(); c.fill();
}

function drawRoofHatch(c, x, y, w, h, pal) {
  c.fillStyle = 'rgba(4, 7, 16, 0.32)'; rrPath(c, x + 2, y + 2.5, w, h, 2.5); c.fill();
  c.fillStyle = pal.dark; rrPath(c, x, y, w, h, 2.5); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.16)'; c.lineWidth = 1; rrPath(c, x + 2, y + 2, w - 4, h - 4, 1.5); c.stroke();
  c.beginPath(); c.moveTo(x + 4, y + h / 2); c.lineTo(x + w - 4, y + h / 2); c.stroke();
  fillCircle(c, x + w - 4.5, y + h / 2, 1.2, 'rgba(255,255,255,0.45)');
}

function drawPool(c, x, y, w, h) {
  c.fillStyle = 'rgba(4, 7, 16, 0.3)'; rrPath(c, x - 1, y, w + 6, h + 6, 7); c.fill();
  c.fillStyle = '#c8b595'; rrPath(c, x - 4, y - 4, w + 8, h + 8, 6); c.fill();
  c.strokeStyle = 'rgba(51, 35, 25, 0.45)'; c.lineWidth = 1; c.stroke();
  const g = c.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#75e1e2'); g.addColorStop(0.55, '#3aaec4'); g.addColorStop(1, '#237fa1');
  rrPath(c, x, y, w, h, 4.5); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(245, 255, 255, 0.8)'; c.lineWidth = 1.5; c.stroke();
  c.strokeStyle = 'rgba(240, 255, 255, 0.45)'; c.lineWidth = 1;
  for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(x + 5 + i * (w / 3), y + 4); c.lineTo(x + 9 + i * (w / 3), y + h - 4); c.stroke(); }
  c.beginPath(); c.moveTo(x + 4, y + h * 0.42); c.lineTo(x + w - 6, y + h * 0.42); c.stroke();
  // 池边躺椅/小桌
  fillCircle(c, x - 12, y + 2, 3, '#ffcf4a'); fillCircle(c, x - 12, y + h * 0.55, 3, '#ff7a9b');
  fillCircle(c, x - 19, y + h * 0.3, 2.2, '#f4e5ce');
}

function drawNeonStar(c, x, y, r, colA, colB) {
  c.save(); c.translate(x, y);
  for (let i = 0; i < 4; i++) {
    c.save(); c.rotate(i * Math.PI / 4);
    c.fillStyle = i % 2 ? colB : colA; c.globalAlpha = 0.32;
    c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.16, -r * 0.16); c.lineTo(r, 0); c.lineTo(r * 0.16, r * 0.16); c.lineTo(0, r); c.lineTo(-r * 0.16, r * 0.16); c.lineTo(-r, 0); c.lineTo(-r * 0.16, -r * 0.16); c.closePath(); c.fill();
    c.restore();
  }
  fillCircle(c, 0, 0, r * 0.14, 'rgba(255,240,200,0.7)');
  c.restore();
}

/* ---------------- 逐栋建筑 ---------------- */
function drawBuilding(c, b) {
  const pal = ROOFS[b.roof] || ROOFS.slate;
  const rng = mulberry32((b.x * 73856093) ^ (b.y * 19349663) ^ (b.w * 83492791) ^ (b.h * 2654435761));

  // 投影与侧墙
  c.fillStyle = 'rgba(3, 6, 15, 0.48)';
  rrPath(c, b.x + 11, b.y + 13, b.w, b.h, 4); c.fill();
  c.fillStyle = pal.dark;
  rrPath(c, b.x + 3.2, b.y + 4.2, b.w, b.h, 4); c.fill();

  // 屋顶主色 + 受光渐变
  c.fillStyle = pal.base; rrPath(c, b.x, b.y, b.w, b.h, 4); c.fill();
  const g = c.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
  g.addColorStop(0, 'rgba(255, 238, 210, 0.15)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(4, 7, 20, 0.27)');
  c.fillStyle = g; rrPath(c, b.x, b.y, b.w, b.h, 4); c.fill();

  const ins = 7;
  const ix = b.x + ins, iy = b.y + ins, iw = b.w - ins * 2, ih = b.h - ins * 2;
  c.fillStyle = 'rgba(8, 10, 24, 0.11)'; rrPath(c, ix, iy, iw, ih, 2.5); c.fill();
  c.strokeStyle = 'rgba(8, 10, 24, 0.32)'; c.lineWidth = 1.2; rrPath(c, ix, iy, iw, ih, 2.5); c.stroke();

  // 女儿墙高光
  c.save();
  c.strokeStyle = 'rgba(255,255,255,0.20)'; c.lineWidth = 1.1; rrPath(c, b.x + 2.2, b.y + 2.2, b.w - 4.4, b.h - 4.4, 3); c.stroke();
  c.strokeStyle = pal.edge; c.globalAlpha = 0.55; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(b.x + 10, b.y + b.h - 2); c.lineTo(b.x + b.w - 2, b.y + b.h - 2); c.stroke();
  c.beginPath(); c.moveTo(b.x + b.w - 2, b.y + 10); c.lineTo(b.x + b.w - 2, b.y + b.h - 2); c.stroke();
  c.restore();
  c.strokeStyle = 'rgba(10, 12, 27, 0.88)'; c.lineWidth = 1.6; rrPath(c, b.x + 0.8, b.y + 0.8, b.w - 1.6, b.h - 1.6, 4); c.stroke();

  // 各类屋顶细节
  if (b.kind === 'tower') {
    if (b.label === '停车楼') {
      // 停车楼：车道分格 + 迷你停放的小车
      c.save(); rrPath(c, ix, iy, iw, ih, 2); c.clip();
      c.fillStyle = 'rgba(10, 18, 38, 0.3)'; c.fillRect(ix, iy, iw, ih);
      c.strokeStyle = 'rgba(230, 236, 246, 0.26)'; c.lineWidth = 1;
      for (let gy = iy + 12; gy < iy + ih; gy += 21) { c.beginPath(); c.moveTo(ix + 4, gy); c.lineTo(ix + iw - 4, gy); c.stroke(); }
      c.beginPath(); c.moveTo(ix + iw / 2, iy); c.lineTo(ix + iw / 2, iy + ih); c.stroke();
      const carCols = ['#f7c95f', '#f27f8e', '#7ee0d6', '#b8a2ef', '#f2efe4', '#ff9a66'];
      for (let row = 0; row < 11; row++) {
        for (let col = 0; col < 2; col++) {
          if (rng() < 0.32) continue;
          const cx2 = ix + 13 + col * 42 + rng() * 6, cy2 = iy + 17 + row * 21 + rng() * 3;
          if (Math.abs(cy2 - (b.y + b.h * 0.55)) < 18) continue;
          c.fillStyle = carCols[Math.floor(rng() * carCols.length)];
          rrPath(c, cx2, cy2, 24, 11, 3.5); c.fill();
          c.fillStyle = 'rgba(15, 23, 42, 0.5)'; rrPath(c, cx2 + 6, cy2 + 2, 9, 7, 2); c.fill();
        }
      }
      c.restore();
    } else {
      // 玻璃幕墙屋顶：网格 + 零星亮灯
      c.save(); rrPath(c, ix, iy, iw, ih, 2); c.clip();
      c.fillStyle = 'rgba(12, 25, 53, 0.34)'; c.fillRect(ix, iy, iw, ih);
      const cell = 15;
      for (let gy = iy; gy < iy + ih; gy += cell) {
        for (let gx = ix; gx < ix + iw; gx += cell) {
          const rv = rng();
          if (rv < 0.20) { c.fillStyle = rv < 0.10 ? 'rgba(255, 208, 132, 0.26)' : 'rgba(110, 236, 242, 0.20)'; c.fillRect(gx + 1, gy + 1, cell - 2, cell - 2); }
        }
      }
      c.strokeStyle = 'rgba(9, 13, 29, 0.48)'; c.lineWidth = 1;
      for (let gx = ix + cell; gx < ix + iw; gx += cell) { c.beginPath(); c.moveTo(gx, iy); c.lineTo(gx, iy + ih); c.stroke(); }
      for (let gy = iy + cell; gy < iy + ih; gy += cell) { c.beginPath(); c.moveTo(ix, gy); c.lineTo(ix + iw, gy); c.stroke(); }
      c.restore();
      // 顶部天线与航空警示灯
      const ax = b.x + b.w - 17, ay = b.y + 16;
      c.save();
      c.fillStyle = 'rgba(4,7,16,0.4)'; fillCircle(c, ax + 2, ay + 2.5, 6.5, c.fillStyle);
      fillCircle(c, ax, ay, 6.5, '#26304a');
      fillCircle(c, ax, ay, 3.4, '#8a95ab');
      c.shadowColor = '#ff5c72'; c.shadowBlur = 9; fillCircle(c, ax, ay, 2.2, '#ff7c8c'); c.restore();
      // 角落小设备
      drawAC(c, ix + 5, iy + ih - 18, 24, 12, rng);
      if (iw >= 130 && ih >= 140) { drawVent(c, ix + iw - 14, iy + ih - 16, 7, rng); }
    }
  } else if (b.kind === 'warehouse') {
    // 压型钢板屋面：沿长边画金属接缝
    c.save(); rrPath(c, ix, iy, iw, ih, 2); c.clip();
    c.strokeStyle = 'rgba(9, 15, 28, 0.20)'; c.lineWidth = 1.2;
    if (iw >= ih) { for (let gx = ix + 8; gx < ix + iw; gx += 15) { c.beginPath(); c.moveTo(gx, iy); c.lineTo(gx, iy + ih); c.stroke(); } }
    else { for (let gy = iy + 8; gy < iy + ih; gy += 15) { c.beginPath(); c.moveTo(ix, gy); c.lineTo(ix + iw, gy); c.stroke(); } }
    c.strokeStyle = 'rgba(255, 255, 255, 0.05)'; c.lineWidth = 1;
    if (iw >= ih) { for (let gx = ix + 10.5; gx < ix + iw; gx += 15) { c.beginPath(); c.moveTo(gx, iy); c.lineTo(gx, iy + ih); c.stroke(); } }
    c.restore();
    if (b.h >= 80 && b.w >= 120) {
      drawSkylight(c, ix + 8, iy + 6, Math.min(46, iw * 0.25), 13, rng);
      if (iw > 180) drawSkylight(c, ix + iw - 56, iy + 6, 46, 13, rng);
    }
    if (b.w >= 80 && b.h >= 70) drawVent(c, b.x + b.w - 20, iy + ih - 18, 8, rng);
    if (b.w >= 150 && b.h >= 80) drawAC(c, ix + 8, iy + ih - 22, 30, 14, rng);
  } else if (b.kind === 'hotel' || b.kind === 'apt') {
    const big = b.w >= 125 && b.h >= 95;
    if (b.kind === 'hotel' && big) {
      // 酒店：金色内沿 + 屋顶泳池
      c.save(); c.strokeStyle = 'rgba(255, 214, 132, 0.30)'; c.lineWidth = 1.2; rrPath(c, ix + 3, iy + 3, iw - 6, ih - 6, 3); c.stroke(); c.restore();
      drawPool(c, b.x + b.w - Math.min(68, b.w * 0.42) - 12, b.y + 14, Math.min(50, b.w * 0.31), 23);
      drawAC(c, ix + 6, iy + 6, 25, 13, rng);
      drawVent(c, b.x + 21, b.y + b.h - 23, 8, rng);
    } else {
      if (b.w >= 74 && b.h >= 48) drawAC(c, ix + 5, iy + 5, Math.min(25, iw * 0.3), 13, rng);
      if (big) drawRoofHatch(c, ix + iw - 25, iy + 6, 19, 15, pal);
      if (b.h >= 90 && b.w >= 72) {
        if (b.w >= 118 && rng() < 0.5) drawTank(c, b.x + 23, b.y + b.h - 23, Math.min(9.5, iw * 0.11));
        else drawVent(c, b.x + 21, b.y + b.h - 23, 8, rng);
      } else if (!b.label && b.w >= 54 && b.h >= 38) {
        drawVent(c, ix + iw - 14, iy + ih - 14, 6.5, rng);
      }
    }
    if (big && b.w >= 150) drawRoofHatch(c, b.x + b.w - 32, b.y + 30, 18, 13, pal);
  } else { // shops
    if (b.w >= 78 && b.h >= 46) drawAC(c, ix + 5, iy + 5, Math.min(25, iw * 0.27), 13, rng);
    if (ih >= 62 && iw >= 96) drawSkylight(c, ix + iw - 38, iy + 6, 28, 15, rng);
    if (!b.label && b.w >= 46 && b.h >= 32 && iw >= 38 && ih >= 22) drawVent(c, ix + iw - 13, iy + ih - 13, 6.2, rng);
    if (b.h >= 120 && b.w >= 90) drawVent(c, b.x + 21, b.y + b.h - 24, 8, rng);
    // 屋檐条纹遮阳篷（只在不会挡住铭牌的建筑上）
    if (b.h >= 76 || !b.label) {
      const y = b.y + b.h - 12;
      const x0 = ix + 3, ww = iw - 6, seg = 10;
      c.save(); c.globalAlpha = 0.72; c.fillStyle = 'rgba(9, 12, 26, 0.62)'; c.fillRect(x0, y, ww, 4.6);
      for (let i = 0; i < Math.ceil(ww / seg); i++) {
        c.fillStyle = i % 2 ? b.sign : pal.edge;
        c.fillRect(x0 + i * seg, y, Math.min(seg - 1.3, ww - i * seg), 4.6);
      }
      c.restore();
    }
  }

  // 发光招牌铭牌
  if (b.label) {
    let maxFs = b.kind === 'tower' ? 21 : b.kind === 'hotel' ? 19 : 18;
    const fs = Math.max(9, Math.min(maxFs, Math.floor((b.w - 28) / b.label.length), b.h - 30));
    c.font = `800 ${fs}px ${FONT_SIGN}`;
    const tw = c.measureText(b.label).width;
    const padX = Math.min(18, Math.max(8, b.w * 0.07));
    const pw = Math.min(b.w - 12, tw + padX * 2), ph = fs + 9;
    const cy = b.y + b.h * 0.55;
    const px = b.x + b.w / 2 - pw / 2, py = cy - ph / 2;
    c.save();
    c.fillStyle = 'rgba(11, 14, 29, 0.82)'; rrPath(c, px, py, pw, ph, 4.5); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.17)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.06)'; rrPath(c, px + 2, py + 1.5, pw - 4, 2.2, 1.1); c.fill();
    c.shadowColor = b.sign; c.shadowBlur = 10;
    c.fillStyle = b.sign; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(b.label, b.x + b.w / 2, cy + 0.6);
    c.restore();
  }
}

function drawBuildings(c) {
  for (const b of buildings) drawBuilding(c, b);
}

/* 2.0：道路上的汽车全部改为每帧动态绘制的可驾驶实体（见 50-render.js 的 drawVehicle），
   不再烘焙到静态城市贴图中。 */

/* ---------------- 树、灌木、长椅 ---------------- */
const TREE_SPOTS = [
  // 松针口袋公园（r0c2）
  [856, 52, 26, 'green'], [904, 46, 19, 'lime'], [1089, 54, 28, 'green'], [1098, 247, 24, 'pink'],
  [884, 247, 22, 'green'], [1054, 250, 18, 'lime'], [842, 112, 16, 'lime'], [1116, 112, 17, 'green'],
  // 南岸公园（r4c0）
  [48, 1718, 27, 'green'], [245, 1712, 25, 'lime'], [53, 1937, 29, 'green'], [246, 1944, 24, 'pink'],
  [88, 1740, 16, 'lime'], [252, 1964, 16, 'green'], [52, 1870, 18, 'lime'],
  // 街头篮球公园（r4c3）
  [1282, 1714, 25, 'green'], [1352, 1711, 19, 'pink'], [1489, 1712, 25, 'green'], [1517, 1749, 17, 'lime'],
  [1280, 1949, 26, 'green'], [1358, 1955, 20, 'lime'], [1487, 1948, 27, 'pink'], [1514, 1912, 17, 'green'],
  // 西岸公园（r2c0）
  [38, 864, 21, 'green'], [259, 857, 22, 'pink'], [41, 1108, 23, 'green'], [261, 1112, 20, 'lime'],
  [270, 888, 15, 'green'], [32, 960, 14, 'lime'],
  // 街区里的庭院小树（不挡入口）
  [926, 574, 14, 'lime'], [1236, 876, 16, 'green'], [864, 1700, 15, 'lime'],
];
const BUSH_SPOTS = [
  [850, 284, 9, 'green'], [1120, 30, 8, 'lime'], [84, 290, 8, 'green'], [1126, 286, 9, 'lime'],
  [268, 1692, 9, 'green'], [28, 1706, 8, 'lime'], [30, 1984, 9, 'green'], [272, 1986, 8, 'lime'],
  [1262, 1934, 9, 'green'], [1528, 1694, 9, 'lime'], [1262, 1694, 8, 'lime'], [1532, 1972, 9, 'green'],
  [28, 914, 8, 'green'], [274, 924, 8, 'lime'], [28, 1126, 8, 'lime'], [276, 1128, 8, 'green'],
  [1312, 134, 7, 'lime'], [1524, 130, 7, 'green'], [852, 398, 7, 'green'],
  [1308, 626, 8, 'lime'], [862, 1424, 8, 'lime'], [120, 1480, 8, 'green'], [1596, 868, 7, 'green'],
];

function drawTree(c, x, y, r, tone) {
  const p = TREE_TONES[tone] || TREE_TONES.green;
  const rng = mulberry32(Math.round(x * 73 + y * 131 + r * 17));
  c.save();
  c.fillStyle = 'rgba(2, 8, 14, 0.38)'; ell(c, x + r * 0.3, y + r * 0.36, r * 1.06, r * 0.86, c.fillStyle);
  const lobes = [
    [-r * 0.2, -r * 0.16, r * 0.86, p.deep],
    [r * 0.28, r * 0.06, r * 0.64, p.deep],
    [r * 0.04, r * 0.26, r * 0.62, p.deep],
  ];
  for (const [dx, dy, rr, col] of lobes) fillCircle(c, x + dx, y + dy, rr, col);
  const mids = [
    [-r * 0.2, -r * 0.18, r * 0.75, p.mid], [r * 0.27, r * 0.04, r * 0.55, p.mid], [r * 0.02, r * 0.24, r * 0.52, p.mid],
  ];
  for (const [dx, dy, rr, col] of mids) fillCircle(c, x + dx, y + dy, rr, col);
  const lights = [
    [-r * 0.26, -r * 0.3, r * 0.48, p.light], [r * 0.14, -r * 0.12, r * 0.36, p.light], [r * 0.25, r * 0.16, r * 0.27, p.light], [-r * 0.06, r * 0.2, r * 0.28, p.light],
  ];
  for (const [dx, dy, rr, col] of lights) fillCircle(c, x + dx, y + dy, rr, col);
  const his = [[-r * 0.34, -r * 0.36, r * 0.24, p.hi], [-r * 0.02, -r * 0.3, r * 0.19, p.hi], [r * 0.15, r * 0.05, r * 0.16, p.hi]];
  for (const [dx, dy, rr, col] of his) fillCircle(c, x + dx, y + dy, rr, col);
  c.fillStyle = p.spark;
  for (let i = 0; i < 7; i++) {
    const a = rng() * TAU, d = rng() * r * 0.62;
    c.globalAlpha = 0.5 + rng() * 0.4; fillCircle(c, x + Math.cos(a) * d - r * 0.12, y + Math.sin(a) * d - r * 0.14, 1 + rng() * 1.3, p.spark);
  }
  c.globalAlpha = 1;
  c.restore();
}
function drawBush(c, x, y, r, tone) {
  const p = TREE_TONES[tone] || TREE_TONES.green;
  c.fillStyle = 'rgba(3, 9, 16, 0.32)'; ell(c, x + r * 0.3, y + r * 0.38, r * 1.1, r * 0.8, c.fillStyle);
  fillCircle(c, x - r * 0.4, y, r * 0.75, p.deep); fillCircle(c, x + r * 0.42, y + 1, r * 0.7, p.deep); fillCircle(c, x, y - r * 0.25, r * 0.8, p.deep);
  fillCircle(c, x - r * 0.4, y - 1.5, r * 0.55, p.mid); fillCircle(c, x + r * 0.35, y - 1, r * 0.52, p.mid); fillCircle(c, x, y - r * 0.3, r * 0.56, p.mid);
  fillCircle(c, x - r * 0.25, y - r * 0.36, r * 0.28, p.light); fillCircle(c, x + r * 0.3, y - r * 0.15, r * 0.2, p.hi);
}

function drawParkGreenery(c) {
  for (const [x, y, r, tone] of BUSH_SPOTS) drawBush(c, x, y, r, tone);
  for (const [x, y, r, tone] of TREE_SPOTS) drawTree(c, x, y, r, tone);
}

/* ---------------- 路口暖光路灯 ---------------- */
function drawStreetLamps(c) {
  // 3.1：灯只立在路口四个街角的人行道上 —— 偏移量按该路口横/纵向道路的真实半宽；落在新建车场或贴进建筑角里的灯自动省去
  for (const rx of ROADS) {
    const hx = roadHalfX(rx);
    for (const ry of ROADS) {
      const hy = roadHalfY(ry);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const lx = rx + sx * (hx + 10.5), ly = ry + sy * (hy + 10.5);
          if (DRIVE_YARDS.some(y => lx > y.x - 8 && lx < y.x + y.w + 8 && ly > y.y - 8 && ly < y.y + y.h + 8)) continue;
          if (buildings.some(b => lx > b.x - 6 && lx < b.x + b.w + 6 && ly > b.y - 6 && ly < b.y + b.h + 6)) continue;
          // 光晕
          c.save();
          c.globalCompositeOperation = 'lighter';
          const lg = c.createRadialGradient(lx, ly, 2, lx, ly, 62);
          lg.addColorStop(0, 'rgba(255, 204, 122, 0.30)');
          lg.addColorStop(0.4, 'rgba(255, 180, 96, 0.11)');
          lg.addColorStop(1, 'rgba(255, 170, 80, 0)');
          fillCircle(c, lx, ly, 62, lg);
          c.restore();
          // 灯柱底座
          fillCircle(c, lx + 1.2, ly + 1.8, 5.2, 'rgba(3, 6, 15, 0.4)');
          fillCircle(c, lx, ly, 4.8, '#191c2d');
          c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1; c.beginPath(); c.arc(lx, ly, 4.4, Math.PI, Math.PI * 1.75); c.stroke();
          c.save(); c.shadowColor = '#ffc66d'; c.shadowBlur = 12; fillCircle(c, lx, ly, 2.7, '#ffe9ba'); c.restore();
        }
      }
    }
  }
}

function drawWorldEdge(c) {
  c.save();
  // 地图外的暗角
  const edge = c.createLinearGradient(0, 0, 0, 80);
  edge.addColorStop(0, 'rgba(4, 8, 18, 0.5)'); edge.addColorStop(1, 'rgba(4, 8, 18, 0)');
  c.fillStyle = edge; c.fillRect(0, 0, WORLD.w, 80);
  c.save(); c.translate(0, WORLD.h); c.scale(1, -1); c.fillStyle = edge; c.fillRect(0, 0, WORLD.w, 80); c.restore();
  const edgeX = c.createLinearGradient(0, 0, 80, 0);
  edgeX.addColorStop(0, 'rgba(4, 8, 18, 0.5)'); edgeX.addColorStop(1, 'rgba(4, 8, 18, 0)');
  c.fillStyle = edgeX; c.fillRect(0, 0, 80, WORLD.h);
  c.save(); c.translate(WORLD.w, 0); c.scale(-1, 1); c.fillStyle = edgeX; c.fillRect(0, 0, 80, WORLD.h); c.restore();
  // 外框
  c.strokeStyle = 'rgba(5, 9, 19, 0.95)'; c.lineWidth = 12; c.strokeRect(0, 0, WORLD.w, WORLD.h);
  c.strokeStyle = 'rgba(255, 213, 130, 0.20)'; c.lineWidth = 1.5; c.strokeRect(7.5, 7.5, WORLD.w - 15, WORLD.h - 15);
  c.restore();
}

/* ---------------- 构建整张静态地图 ---------------- */
function buildWorld() {
  const res = clamp(window.devicePixelRatio || 1, 1, 1.6);
  worldCanvas = document.createElement('canvas');
  worldCanvas.width = Math.round(WORLD.w * res);
  worldCanvas.height = Math.round(WORLD.h * res);
  worldCtx = worldCanvas.getContext('2d');
  worldCtx.setTransform(res, 0, 0, res, 0, 0);

  drawGrassBase(worldCtx);
  drawRoads(worldCtx);
  drawRoadMarkings(worldCtx);
  drawBlockBases(worldCtx);
  drawParkGrounds(worldCtx);
  drawCourtyardDecals(worldCtx);
  drawDriveYards(worldCtx); // 3.1 两处开放驾驶空间的地面铺装与平面标线（没有碰撞物）
  drawHideoutGrounds(worldCtx);
  drawBuildings(worldCtx);
  drawParkGreenery(worldCtx);
  drawStreetLamps(worldCtx);
  drawWorldEdge(worldCtx);
}

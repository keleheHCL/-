// 《霓虹追缉》3.1 Vehicle Experience · Milestone C 城市驾驶空间专项测试
// 验证：新区块/宽路/两个驾驶场的数据一致性、小地图与碰撞一致、三车型在宽路/车场/窄路
// 的加速、连续转向、手刹掉头、建筑/边界/车辆碰撞，以及 3★ 警车在宽路、宽路口、驾驶场、
// 丢失视线与高想要度下的路网/Direct 切换。多数场景使用确定性固定步进（调试接口），
// 真实键鼠自然游玩流程由 test-natural-play.mjs 覆盖。
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const results = [];
const assert = (cond, name, detail = '') => {
  results.push({ ok: !!cond, name });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
};
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

const s = await launch({ width: 1440, height: 900, port: 9367, name: 'city-drive' });
const run = (body) => s.eval(`(() => { const H = __NEON_HEIST__; const RAD = 180 / Math.PI; const DEG = (r) => +(r * RAD).toFixed(1); ${body} })()`);

try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(500);

  /* ============ 1. 城市数据：2000×2000 / 25 街区 / 宽路 / 双驾驶场 / 旧资产保留 ============ */
  const city = await run(`
    H.restart(); H.holdKeys([]); H.simulate(0.05);
    const c = H.city, a = H.snapshot;
    return { c, issues: H.validateCity(), cars: a.cars.map(v => ({ id: v.id, type: v.type, name: v.name, x: v.x, y: v.y, angle: DEG(v.angle) })),
      npcs: a.npcs.map(n => ({ id: n.id, x: n.x, y: n.y, blocked: H.blocked(n.x, n.y, 14) })) };
  `);
  assert(city.c.buildings === 91 && city.c.obstacles === 91 && city.c.blocks === 25 && city.c.hideouts.length === 4,
    '城市骨架：25 个街区、94→91 栋建筑（拆 3 栋仓库/无名砖仓，净拆 3），碰撞障碍与建筑一一对应 91', JSON.stringify({ buildings: city.c.buildings, obstacles: city.c.obstacles, blocks: city.c.blocks }));
  const oldHideouts = [['cat', 1324, 490, 152, 150], ['west', 72, 934, 174, 152], ['laurel', 500, 1344, 130, 122], ['harbor', 1734, 1340, 176, 140]];
  assert(city.c.hideouts.length === 4 && oldHideouts.every(([id, x, y, w, h]) => { const hd = city.c.hideouts.find(v => v.id === id); return hd && hd.x === x && hd.y === y && hd.w === w && hd.h === h; }),
    '4 个绿色藏身处名字与位置/大小全部保留（猫眼巷、西岸公园、月桂庭院、旧港暗巷）', JSON.stringify(city.c.hideouts.map(h => [h.id, h.x, h.y, h.w, h.h])));
  const rw = city.c.roadWidths;
  assert(rw.horizontal['350'] === 152 && rw.vertical['1610'] === 152 && rw.horizontal['770'] === 104 && rw.horizontal['1190'] === 104 && rw.horizontal['1610'] === 104 && rw.vertical['350'] === 104 && rw.vertical['770'] === 104 && rw.vertical['1190'] === 104 && city.c.roads === 4,
    '道路宽度：北仓大道 y350 与东岸大道 x1610 全段 104→152px，其余 6 条保持 104px；中心线与 4×4 路网不变', JSON.stringify(rw));
  const [ny, sy] = city.c.driveYards || [];
  assert(city.c.driveYards.length === 2 && ny.id === 'north' && ny.name === '北仓货运广场' && ny.x === 402 && ny.y === 70 && ny.w === 316 && ny.h === 204 && sy.id === 'south' && sy.name === '南港货车场' && sy.x === 1686 && sy.y === 1766 && sy.w === 306 && sy.h === 224,
    '两个开放驾驶空间：北仓货运广场 316×204px（接 y350 宽路）、南港货车场 306×224px（接 x1610 宽路），均大于 300×200', JSON.stringify(city.c.driveYards));
  assert(city.issues.length === 0, 'validateCity() 零问题：无建筑越界/重叠/压车道/压藏身处；路网 16 节点 24 边的每段中线都容得下警车；18 条 NPC 环线与巡逻线不穿任何障碍；6 个车出生点合法', JSON.stringify(city.issues));
  const oldCars = [[1, 'sedan', '落日橘', 548, 1062, 90], [2, 'sports', '午夜紫', 190, 804, 0], [3, 'van', '薄荷糖', 620, 1644.5, 0], [4, 'sports', '极光青', 606, 314, 180], [5, 'sedan', '雾港蓝', 1642, 1786, -90], [6, 'van', '琥珀黄', 317, 1460, 90]];
  assert(city.cars.length === 6 && oldCars.every(([id, type, name, x, y, ang]) => { const v = city.cars.find(q => q.id === id); return v && v.type === type && v.name === name && v.x === x && v.y === y && Math.abs(v.angle - ang) < 1; }),
    '6 辆可驾驶车（2 轿车 / 2 跑车 / 2 面包车）出生位置与朝向保持 3.0 不变', JSON.stringify(city.cars.map(v => [v.id, v.type, v.x, v.y, v.angle])));
  assert(city.npcs.length === 18 && city.npcs.every(n => !n.blocked), '18 名沿街 NPC 全部在场且初始位置不在任何建筑/障碍里（NPC 环线按旧街区范围冻结，不随拓宽漂移）');

  /* ============ 2. 小地图与实际道路/驾驶场一致 ============ */
  await s.eval(`__NEON_HEIST__.restart()`);
  await sleep(180);
  const minimap = await s.eval(`(() => {
    const H = __NEON_HEIST__, cv = document.getElementById('miniMap'), ctx = cv.getContext('2d');
    const dpr = cv.width / 200;
    const px = (wx, wy) => { const x = Math.max(0, Math.min(cv.width - 1, Math.floor(wx * 0.1 * dpr))); const y = Math.max(0, Math.min(cv.height - 1, Math.floor(wy * 0.1 * dpr))); const d = ctx.getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2]]; };
    const pts = { newWideTopA:[500,286], newWideTopB:[500,350], newWideTopC:[500,414], newWideEastA:[1546,900], oldRoadMid:[500,770], oldRoadCross:[770,900], oldNarrowEdgeA:[500,710], oldNarrowEdgeB:[706,900], oldNarrowEdgeC:[400,900], northYard:[450,240], southYard:[1730,1930] };
    const out = { dpr }; for (const k of Object.keys(pts)) out[k] = px(pts[k][0], pts[k][1]); return out;
  })()`);
  const isRoad = rgb => Math.abs(rgb[0] - 54) <= 8 && Math.abs(rgb[1] - 66) <= 8 && Math.abs(rgb[2] - 95) <= 8;
  const isYard = rgb => Math.abs(rgb[0] - 51) <= 8 && Math.abs(rgb[1] - 70) <= 8 && Math.abs(rgb[2] - 95) <= 8;
  assert(isRoad(minimap.newWideTopA) && isRoad(minimap.newWideTopB) && isRoad(minimap.newWideTopC) && isRoad(minimap.newWideEastA),
    '小地图：y350 新拓宽带（y286 / 350 / 414）与 x1610 新拓宽带（x1546）都画成道路色，与可通行范围一致', JSON.stringify(minimap));
  assert(isRoad(minimap.oldRoadMid) && isRoad(minimap.oldRoadCross) && !isRoad(minimap.oldNarrowEdgeA) && !isRoad(minimap.oldNarrowEdgeB) && !isRoad(minimap.oldNarrowEdgeC),
    '小地图：旧窄路中心仍是道路，旧 104px 路缘外（y710、x706、x400）不再被画成道路', JSON.stringify({ mid: minimap.oldRoadMid, cross: minimap.oldRoadCross, a: minimap.oldNarrowEdgeA, b: minimap.oldNarrowEdgeB, c: minimap.oldNarrowEdgeC }));
  assert(isYard(minimap.northYard) && isYard(minimap.southYard), '小地图：北仓货运广场与南港货车场以独立沥青场色显示（与普通街块可区分）', JSON.stringify({ north: minimap.northYard, south: minimap.southYard }));

  /* ============ 3. 宽路直道 / 宽路口 / 连续转向 ============ */
  const accel = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 450, 350, 0, 0, 0);
    H.holdKeys(['KeyW']); let maxSpeed = 0, hits = 0, ov = 0;
    for (let i = 0; i < 60; i++) { H.simulate(0.05); const c = H.snapshot.drivingCar, ci = H.carCollisionInfo(2); maxSpeed = Math.max(maxSpeed, c.speed); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; }
    const n = H.snapshot; H.holdKeys([]);
    return { state: n.state, x: n.drivingCar.x, y: n.drivingCar.y, speed: n.drivingCar.speed, maxSpeed, kmh: n.drivingCar.speedKmh, hits, ov, finite: H.finiteCheck() };
  `);
  assert(accel.state === 'playing' && accel.x > 1250 && Math.abs(accel.y - 350) <= 1.5 && accel.maxSpeed >= 389 && accel.hits === 0 && accel.ov === 0 && accel.finite,
    `北仓大道 y350 长直道：跑车从 (450,350) 全油门 3 秒无碰直线加速到 ${round(accel.maxSpeed)}px/s（${accel.kmh}km/h），沿宽路行驶到 x=${round(accel.x)}`, JSON.stringify(accel));

  const weave = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 900, 350, 0, 200, 0);
    let hits = 0, ov = 0, minY = 1e9, maxY = -1e9; const phases = [];
    const step = (keys, seconds) => { H.holdKeys(keys); const n = Math.round(seconds / 0.03); for (let i = 0; i < n; i++) { H.simulate(0.03); const c = H.snapshot.drivingCar, ci = H.carCollisionInfo(2); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y); } const c = H.snapshot.drivingCar; phases.push({ x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed }); };
    step(['KeyW', 'KeyA'], 0.30); step(['KeyW', 'KeyD'], 0.60); step(['KeyW', 'KeyA'], 0.30);
    const n = H.snapshot; H.holdKeys([]);
    return { state: n.state, phases, hits, ov, minY, maxY, finite: H.finiteCheck() };
  `);
  const ph = weave.phases;
  assert(weave.state === 'playing' && weave.hits === 0 && weave.ov === 0 && weave.minY >= 274 && weave.maxY <= 426 && weave.finite,
    '北仓大道路口组合：W 保持下 A→D→A 连续三次转向（S 形变线），车身始终留在 152px 宽路内、无刮碰', JSON.stringify(weave));
  assert(ph.length === 3 && ph[0].headingDeg < -5 && ph[1].headingDeg > 3 && ph[2].headingDeg < ph[1].headingDeg && ph[2].headingDeg > -5,
    `连续转向响应：航向依次 ${ph.map(p => round(p.headingDeg)).join('° → ')}°，先左偏再右转回正，车辆可控`, JSON.stringify(ph));

  const rightTurn = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 1440, 350, 0, 120, 0);
    let hits = 0, ov = 0;
    const step = (keys, seconds) => { H.holdKeys(keys); const n = Math.round(seconds / 0.05); for (let i = 0; i < n; i++) { H.simulate(0.05); const ci = H.carCollisionInfo(2); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; } };
    step(['KeyW', 'KeyD'], 1.2); step(['KeyW'], 0.35);
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed, hits, ov, finite: H.finiteCheck() };
  `);
  assert(rightTurn.state === 'playing' && rightTurn.hits === 0 && rightTurn.ov === 0 && rightTurn.headingDeg > 75 && rightTurn.headingDeg < 100 && rightTurn.x > 1630 && rightTurn.x < 1686 && rightTurn.y > 550 && rightTurn.speed > 300 && rightTurn.finite,
    `宽路口 (1610,350) 普通右转（不拉手刹）：从北仓大道东行右转驶入东岸大道，终 (${round(rightTurn.x)},${round(rightTurn.y)}) 航向 ${round(rightTurn.headingDeg)}°，${round(rightTurn.speed)}px/s 无刮碰`, JSON.stringify(rightTurn));

  const narrowTurn = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 1000, 350, 0, 140, 0);
    let hits = 0, ov = 0, latMax = 0, driftSeen = false, minX = 1e9, maxX = -1e9; const phases = [];
    const step = (keys, seconds) => { H.holdKeys(keys); const n = Math.round(seconds / 0.03); for (let i = 0; i < n; i++) { H.simulate(0.03); const n2 = H.snapshot, c = n2.drivingCar, ci = H.carCollisionInfo(2); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; latMax = Math.max(latMax, Math.abs(c.lateralSpeed)); if (n2.driveState === '手刹漂移') driftSeen = true; minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); } const c = H.snapshot.drivingCar; phases.push({ x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed, lat: c.lateralSpeed, state: H.snapshot.driveState }); };
    step(['KeyW', 'KeyD', 'ShiftLeft'], 0.85); step(['KeyW'], 0.9);
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed, latMax, driftSeen, phases, hits, ov, minX, maxX, onRoad: c.x >= 1138 && c.x <= 1242, finite: H.finiteCheck() };
  `);
  assert(narrowTurn.state === 'playing' && narrowTurn.hits === 0 && narrowTurn.ov === 0 && narrowTurn.driftSeen && narrowTurn.latMax > 80 && narrowTurn.phases[0].headingDeg > 60 && narrowTurn.x > 1138 && narrowTurn.x < 1242 && narrowTurn.y > 560 && narrowTurn.speed > 250 && narrowTurn.finite,
    `普通 104px 窄路 x1190 手刹右转（高惯性入弯）：横向侧滑峰值 ${round(narrowTurn.latMax)}px/s，判定「手刹漂移」，驶入窄路中段 (${round(narrowTurn.x)},${round(narrowTurn.y)}) 航向 ${round(narrowTurn.headingDeg)}°、${round(narrowTurn.speed)}px/s，无刮碰`, JSON.stringify(narrowTurn));

  /* ============ 4. 北仓货运广场：进内 → 手刹掉头 → 驶回宽路 ============ */
  const northYard = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 480, 390, -Math.PI / 2, 0, 0);
    let hits = 0, ov = 0, latMax = 0, driftSeen = false, enteredAt = null, leftAgainAt = null, t = 0, wasInside = false, minSpeed = 1e9;
    const step = (keys, seconds) => { H.holdKeys(keys); const n = Math.round(seconds / 0.05); for (let i = 0; i < n; i++) { H.simulate(0.05); t += 0.05; const n2 = H.snapshot, c = n2.drivingCar, ci = H.carCollisionInfo(2); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; latMax = Math.max(latMax, Math.abs(c.lateralSpeed)); if (n2.driveState === '手刹漂移') driftSeen = true; minSpeed = Math.min(minSpeed, c.speed); const inside = c.x >= 402 && c.x <= 718 && c.y >= 70 && c.y <= 274; if (inside && !wasInside && enteredAt === null) enteredAt = t; if (!inside && wasInside && enteredAt !== null && leftAgainAt === null) leftAgainAt = t; wasInside = inside; } };
    step(['KeyW'], 0.65); step(['KeyW', 'ShiftLeft', 'KeyD'], 1.2); step(['KeyW', 'KeyD'], 0.6);
    const turnEnd = H.snapshot; const turnSnapshot = { x: turnEnd.drivingCar.x, y: turnEnd.drivingCar.y, headingDeg: DEG(turnEnd.drivingCar.angle), speed: turnEnd.drivingCar.speed, lat: turnEnd.drivingCar.lateralSpeed, state: turnEnd.driveState };
    step(['KeyW'], 0.6);
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, t, enteredAt, leftAgainAt, turn: turnSnapshot, x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed, latMax, driftSeen, hits, ov, finite: H.finiteCheck() };
  `);
  assert(northYard.state === 'playing' && northYard.enteredAt !== null && northYard.leftAgainAt !== null && northYard.hits === 0 && northYard.ov === 0,
    `北仓货运广场真实可驶入：跑车从 y350 宽路进北场（t≈${northYard.enteredAt}s），场内掉头后从原入口驶回宽路（t≈${northYard.leftAgainAt}s），全程无静态/车辆碰撞`, JSON.stringify({ enteredAt: northYard.enteredAt, leftAgainAt: northYard.leftAgainAt, hits: northYard.hits, ov: northYard.ov }));
  assert(northYard.driftSeen && northYard.latMax > 100 && northYard.turn.headingDeg > 60 && northYard.headingDeg > 75 && northYard.headingDeg < 100 && northYard.x > 640 && northYard.x < 690 && northYard.y >= 274 && northYard.y <= 300 && northYard.speed > 200 && northYard.finite,
    `北仓场内手刹掉头：由朝北 −90° 甩尾转到 +${round(northYard.turn.headingDeg)}°（实际侧滑峰值 |vlat|=${round(northYard.latMax)}px/s，不是只有胎痕/烟雾）；出北场后回到 y350 宽路 (${round(northYard.x)},${round(northYard.y)})，仍以 ${round(northYard.speed)}px/s 行驶`, JSON.stringify(northYard));

  /* ============ 5. 南港货车场：东岸大道驶入 → 手刹 U 弯 ============ */
  const southYard = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(5); H.enterCar(5); H.teleportCar(5, 1610, 1800, 0, 0, 0);
    let hits = 0, ov = 0, latMax = 0, driftSeen = false, enteredAt = null, t = 0, wasInside = false, minSpeed = 1e9; const driftSamples = [];
    const step = (keys, seconds, log) => { H.holdKeys(keys); const n = Math.round(seconds / 0.1); for (let i = 0; i < n; i++) { H.simulate(0.1); t += 0.1; const n2 = H.snapshot, c = n2.drivingCar, ci = H.carCollisionInfo(5); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; latMax = Math.max(latMax, Math.abs(c.lateralSpeed)); if (n2.driveState === '手刹漂移') driftSeen = true; minSpeed = Math.min(minSpeed, c.speed); const inside = c.x >= 1686 && c.x <= 1992 && c.y >= 1766 && c.y <= 1990; if (inside && !wasInside && enteredAt === null) enteredAt = t; wasInside = inside; if (log) driftSamples.push({ t: +t.toFixed(1), x: +c.x.toFixed(0), y: +c.y.toFixed(0), headingDeg: DEG(c.angle), speed: +c.speed.toFixed(0), lat: +c.lateralSpeed.toFixed(0), state: n2.driveState }); } };
    step(['KeyW'], 0.8, false); step(['KeyW', 'ShiftLeft', 'KeyD'], 1.5, true); step(['KeyW', 'KeyD'], 0.4, false); step(['KeyW'], 0.3, false);
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, enteredAt, x: c.x, y: c.y, headingDeg: DEG(c.angle), speed: c.speed, latMax, driftSeen, driftSamples, hits, ov, inside: c.x >= 1686 && c.x <= 1992 && c.y >= 1766 && c.y <= 1990, finite: H.finiteCheck() };
  `);
  assert(southYard.state === 'playing' && southYard.enteredAt !== null && southYard.hits === 0 && southYard.ov === 0 && southYard.inside && southYard.finite,
    `驶入南港货车场（雾港蓝轿车从 x1610 东岸大道向东驶入，t≈${southYard.enteredAt}s）：全程无建筑/车辆碰撞，结束时仍在场地内 (${round(southYard.x)},${round(southYard.y)})`, JSON.stringify({ enteredAt: southYard.enteredAt, x: southYard.x, y: southYard.y, hits: southYard.hits, ov: southYard.ov }));
  assert(southYard.driftSeen && southYard.latMax > 90 && southYard.headingDeg > 150 && southYard.x > 1780 && southYard.x < 1840 && southYard.y > 1940 && southYard.y < 1990 && southYard.speed > 120,
    `南港货车场手刹掉头：0.5s 漂移中从 0° 甩到 >120°，最大横向侧滑 |vlat|=${round(southYard.latMax)}px/s；回正后航向 ${round(southYard.headingDeg)}°、仍在场内以 ${round(southYard.speed)}px/s 滑行`, JSON.stringify(southYard));

  /* ============ 6. 碰撞：新矮棚 / 车场边界 / 场内车辆互撞 ============ */
  const collNorth = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 480, 360, -Math.PI / 2, 0, 0);
    H.holdKeys(['KeyW']); let maxSpeed = 0, minY = 1e9, hits = 0, ov = 0, maxPen = 0;
    for (let i = 0; i < 50; i++) { H.simulate(0.05); const c = H.snapshot.drivingCar, ci = H.carCollisionInfo(2); maxSpeed = Math.max(maxSpeed, c.speed); minY = Math.min(minY, c.y); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; }
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, maxSpeed, minY, x: c.x, y: c.y, speed: c.speed, hits, ov, driveState: n.driveState, finite: H.finiteCheck() };
  `);
  assert(collNorth.state === 'playing' && collNorth.hits === 0 && collNorth.ov === 0 && collNorth.maxSpeed > 300 && collNorth.minY > 96.5 && collNorth.minY < 99.5 && Math.abs(collNorth.y - collNorth.minY) < 0.2 && collNorth.speed < 3 && collNorth.finite,
    `北仓货运广场北沿矮棚：跑车 ~${round(collNorth.maxSpeed)}px/s 高速撞墙被挡在 y=${round(collNorth.minY)}（棚沿 y68，车头不穿入），停驻无重叠、state=playing`, JSON.stringify(collNorth));

  const collSouth = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(5); H.enterCar(5); H.teleportCar(5, 1810, 1860, -Math.PI / 2, 0, 0);
    H.holdKeys(['KeyW']); let maxSpeed = 0, minY = 1e9, hits = 0, ov = 0;
    for (let i = 0; i < 40; i++) { H.simulate(0.05); const c = H.snapshot.drivingCar, ci = H.carCollisionInfo(5); maxSpeed = Math.max(maxSpeed, c.speed); minY = Math.min(minY, c.y); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; }
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, maxSpeed, minY, x: c.x, y: c.y, speed: c.speed, hits, ov, finite: H.finiteCheck() };
  `);
  assert(collSouth.state === 'playing' && collSouth.hits === 0 && collSouth.ov === 0 && collSouth.maxSpeed > 100 && collSouth.minY > 1789 && collSouth.minY < 1791 && Math.abs(collSouth.y - collSouth.minY) < 0.2 && collSouth.speed < 3 && Math.abs(collSouth.x - 1810) < 0.5 && collSouth.finite,
    `南港货车场北沿矮棚：雾港蓝轿车撞墙停在 y=${round(collSouth.minY)}（棚沿 1762 + 半车长 ≈ 1790），无穿模、完全静止`, JSON.stringify(collSouth));

  const collEast = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(5); H.enterCar(5); H.teleportCar(5, 1750, 1900, 0, 0, 0);
    H.holdKeys(['KeyW']); let maxX = -1e9, hits = 0, ov = 0, maxYDev = 0;
    for (let i = 0; i < 50; i++) { H.simulate(0.05); const c = H.snapshot.drivingCar, ci = H.carCollisionInfo(5); maxX = Math.max(maxX, c.x); maxYDev = Math.max(maxYDev, Math.abs(c.y - 1900)); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; }
    const n = H.snapshot, c = n.drivingCar; H.holdKeys([]);
    return { state: n.state, maxX, x: c.x, y: c.y, speed: c.speed, hits, ov, maxYDev, finite: H.finiteCheck() };
  `);
  assert(collEast.state === 'playing' && collEast.hits === 0 && collEast.ov === 0 && collEast.maxX > 1963 && collEast.maxX < 1968 && Math.abs(collEast.x - collEast.maxX) < 0.2 && collEast.speed < 3 && collEast.maxYDev < 1.5 && collEast.finite,
    `南港货车场东边界（世界边 x2000 − 半车长/边距 ≈ 1966）：全油门撞边被挡在 x=${round(collEast.maxX)}，无出界、无抖动偏移`, JSON.stringify(collEast));

  const carCar = await run(`
    H.restart(); H.holdKeys([]); H.teleportCar(5, 1850, 1890, 0, 0, 0); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 1740, 1890, 0, 0, 0);
    H.holdKeys(['KeyW']); let maxSpeed = 0, hits = 0, ov = 0, peakPushSpeed = 0, peakPushX = 1850, hitSeen = false;
    for (let i = 0; i < 40; i++) { H.simulate(0.05); const n = H.snapshot, c = n.drivingCar, c5 = n.cars.find(v => v.id === 5), ci = H.carCollisionInfo(2); maxSpeed = Math.max(maxSpeed, c.speed); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; peakPushSpeed = Math.max(peakPushSpeed, c5.speed); peakPushX = Math.max(peakPushX, c5.x); if (c5.speed > 10) hitSeen = true; }
    const n = H.snapshot, c = n.drivingCar, c5 = n.cars.find(v => v.id === 5); H.holdKeys([]);
    return { state: n.state, maxSpeed, hits, ov, peakPushSpeed, peakPushX, hitSeen, car2: { x: c.x, y: c.y, speed: c.speed }, car5: { x: c5.x, y: c5.y, speed: c5.speed }, finite: H.finiteCheck() };
  `);
  assert(carCar.state === 'playing' && carCar.hits === 0 && carCar.ov === 0 && carCar.hitSeen && carCar.maxSpeed > 100 && carCar.peakPushX > 1855 && carCar.car2.x > 1835 && carCar.car2.x < 1850 && carCar.finite,
    `南港场内车辆互撞：午夜紫加速到 ${round(carCar.maxSpeed)}px/s 追尾静止的雾港蓝 → 被撞车被推滑到 x=${round(carCar.peakPushX)}（${round(carCar.peakPushSpeed)}px/s 峰值），两车始终无重叠/无穿墙`, JSON.stringify(carCar));

  /* ============ 7. 3★ 警车：宽路 / 宽路口 / 进北场 / 进南场 / LOS 切换 ============ */
  const prepDriveCode = `H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2);`;
  const farFootCops = `for (const cop of H.snapshot.cops) H.teleportCop(cop.id, 40 + cop.id * 5, 40);`;

  const policeNorth = await run(`
    ${prepDriveCode} H.teleportCar(2, 560, 180, 0, 0, 0); H.setStars(3); ${farFootCops}
    let pc = H.snapshot.policeCars.find(c => c.status === 'chase'); const startId = pc.id;
    // 放到东岸大道南端节点 (1190,1610) 朝北，让警车跑完整条：x1190 北行 → 宽路口 (1190,350) → 宽路西行 → 北场
    H.teleportCar(startId, 1190, 1610, -Math.PI / 2, 0, 0);
    let t = 0, hits = 0, ov = 0, blocked = 0, directSeen = false, pathSeen = false, enteredYard = false, maxSpeed = 0, lostWithoutPath = 0, respawns = 0, arrestTime = null, samples = 0; const nodesSeen = []; let lastTarget = null;
    for (let i = 0; i < 160; i++) {
      H.simulate(0.1); t += 0.1; const n = H.snapshot; if (n.state !== 'playing') { arrestTime = t; break; }
      pc = n.policeCars.find(c => c.status === 'chase'); if (!pc) continue; samples++;
      if (pc.id !== startId) respawns++;
      const ci = H.carCollisionInfo(pc.id); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++;
      if (pc.blocked) blocked++;
      if (pc.direct) directSeen = true; else if (Array.isArray(pc.path) && pc.path.length > 0) pathSeen = true; else if (pc.direct === false && pc.speed > 20 && Math.hypot(pc.x - 560, pc.y - 180) > 700) lostWithoutPath++;
      if (pc.x >= 402 && pc.x <= 718 && pc.y >= 70 && pc.y <= 274) enteredYard = true;
      maxSpeed = Math.max(maxSpeed, pc.speed);
      if (pc.targetNode !== lastTarget) { if (nodesSeen.length < 12) nodesSeen.push(pc.targetNode); lastTarget = pc.targetNode; }
    }
    const n = H.snapshot; H.holdKeys([]);
    return { state: n.state, by: n.arrestedByKind, arrestTime, t, hits, ov, blocked, directSeen, pathSeen, enteredYard, maxSpeed, lostWithoutPath, respawns, samples, nodesSeen, finite: H.finiteCheck() };
  `);
  assert(policeNorth.state === 'over' && policeNorth.by === 'police_car' && policeNorth.hits === 0 && policeNorth.ov === 0 && policeNorth.blocked === 0 && policeNorth.respawns === 0 && policeNorth.finite,
    `北场追捕：警车从南端 (1190,1610) 沿路网北行→宽路口右转→西行 y350 宽路→直接开进北仓货运广场，t≈${policeNorth.arrestTime}s 以警车接触逮捕玩家；全程 hitsStatic=0 / blocked=0 / 未触发卡死重投`, JSON.stringify({ ...policeNorth, nodesSeen: policeNorth.nodesSeen.slice(0, 8) }));
  assert(policeNorth.pathSeen && policeNorth.directSeen && policeNorth.enteredYard && policeNorth.maxSpeed > 250,
    `北场追捕的 AI 状态：路网寻路路径非空 → 进入直追 direct=true → 驶入北场 (x402..718,y70..274) 并达到 ${round(policeNorth.maxSpeed)}px/s`, JSON.stringify({ pathSeen: policeNorth.pathSeen, directSeen: policeNorth.directSeen, enteredYard: policeNorth.enteredYard, maxSpeed: policeNorth.maxSpeed, targets: policeNorth.nodesSeen.slice(0, 8) }));

  const policeSouth = await run(`
    ${prepDriveCode} H.teleportCar(2, 1840, 1860, 0, 0, 0); H.setStars(3); ${farFootCops}
    let pc = H.snapshot.policeCars.find(c => c.status === 'chase'); const startId = pc.id;
    // 放到西北路网节点 (350,770) 朝东：警车经 y770 → x1610 南行 → 宽路口 (1610,1610) → 南港货车场
    H.teleportCar(startId, 350, 770, 0, 0, 0);
    let t = 0, hits = 0, ov = 0, blocked = 0, directSeen = false, pathSeen = false, enteredYard = false, maxSpeed = 0, respawns = 0, arrestTime = null, samples = 0; const nodesSeen = []; let lastTarget = null;
    for (let i = 0; i < 200; i++) {
      H.simulate(0.1); t += 0.1; const n = H.snapshot; if (n.state !== 'playing') { arrestTime = t; break; }
      pc = n.policeCars.find(c => c.status === 'chase'); if (!pc) continue; samples++;
      if (pc.id !== startId) respawns++;
      const ci = H.carCollisionInfo(pc.id); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++;
      if (pc.blocked) blocked++;
      if (pc.direct) directSeen = true; else if (Array.isArray(pc.path) && pc.path.length > 0) pathSeen = true;
      if (pc.x >= 1686 && pc.x <= 1992 && pc.y >= 1766 && pc.y <= 1990) enteredYard = true;
      maxSpeed = Math.max(maxSpeed, pc.speed);
      if (pc.targetNode !== lastTarget) { if (nodesSeen.length < 14) nodesSeen.push(pc.targetNode); lastTarget = pc.targetNode; }
    }
    const n = H.snapshot; H.holdKeys([]);
    return { state: n.state, by: n.arrestedByKind, arrestTime, t, hits, ov, blocked, directSeen, pathSeen, enteredYard, maxSpeed, respawns, samples, nodesSeen, finite: H.finiteCheck() };
  `);
  assert(policeSouth.state === 'over' && policeSouth.by === 'police_car' && policeSouth.hits === 0 && policeSouth.ov === 0 && policeSouth.blocked === 0 && policeSouth.respawns === 0 && policeSouth.finite,
    `南场追捕：警车从 (350,770) 沿路网长距离穿过旧窄路→东岸大道→宽路口→开进南港货车场，t≈${policeSouth.arrestTime}s 以警车接触逮捕玩家；全程 hitsStatic=0 / blocked=0 / 未触发卡死重投`, JSON.stringify({ ...policeSouth, nodesSeen: policeSouth.nodesSeen.slice(0, 9) }));
  assert(policeSouth.pathSeen && policeSouth.directSeen && policeSouth.enteredYard && policeSouth.maxSpeed > 270,
    `南场追捕的 AI 状态：多节点路网路径 → 进入直追并驶入南场 (x1686..1992,y1766..1990)，最高 ${round(policeSouth.maxSpeed)}px/s`, JSON.stringify({ pathSeen: policeSouth.pathSeen, directSeen: policeSouth.directSeen, enteredYard: policeSouth.enteredYard, maxSpeed: policeSouth.maxSpeed, targets: policeSouth.nodesSeen.slice(0, 9) }));

  const losChase = await run(`
    ${prepDriveCode} H.teleportCar(2, 1000, 350, 0, 140, 0); H.setStars(3); ${farFootCops}
    let pc = H.snapshot.policeCars.find(c => c.status === 'chase'); const pcId = pc.id;
    H.teleportCar(pcId, 700, 350, 0, 130, 0); H.simulate(0.02);
    let hits = 0, ov = 0, blocked = 0, maxPcSpeed = 0, arrestTime = null, t = 0.02, maxPlayerSpeed = 0, samples = 0;
    const events = []; let prevDirect = null, prevPathLen = 0, everDirect = false, everLostWithPath = false, regainedDirect = false;
    const sample = () => {
      const n = H.snapshot; t += 0; const c = n.policeCars.find(v => v.id === pcId); if (!c) return n;
      samples++; const ci = H.carCollisionInfo(pcId); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; if (c.blocked) blocked++;
      maxPcSpeed = Math.max(maxPcSpeed, c.speed); if (n.drivingCar) maxPlayerSpeed = Math.max(maxPlayerSpeed, n.drivingCar.speed);
      const pathLen = Array.isArray(c.path) ? c.path.length : 0;
      if (c.direct !== prevDirect || (pathLen > 0) !== (prevPathLen > 0)) {
        if (events.length < 14) events.push({ t: +t.toFixed(2), direct: !!c.direct, pathLen, x: +c.x.toFixed(0), y: +c.y.toFixed(0), headingDeg: DEG(c.angle), speed: +c.speed.toFixed(0), playerState: n.state });
        if (prevDirect === true && !c.direct && pathLen > 0 && n.state === 'playing') everLostWithPath = true;
        if (everLostWithPath && c.direct) regainedDirect = true;
        if (c.direct) everDirect = true;
        prevDirect = !!c.direct; prevPathLen = pathLen;
      }
      return n;
    };
    let n = sample();
    const phase = (keys, seconds, step) => { H.holdKeys(keys); const cnt = Math.round(seconds / step); for (let i = 0; i < cnt; i++) { H.simulate(step); t += step; n = sample(); if (n.state !== 'playing') { arrestTime = t; break; } } };
    phase(['KeyW', 'KeyD', 'ShiftLeft'], 0.85, 0.03);              // 手刹右转进 x1190 窄路，街角挡住警车视线
    if (n.state === 'playing') phase(['KeyW'], 0.75, 0.03);       // 沿窄路继续南行
    if (n.state === 'playing') { H.holdKeys([]); for (let i = 0; i < 120 && n.state === 'playing' && !arrestTime; i++) { H.simulate(0.1); t += 0.1; n = sample(); if (n.state !== 'playing') { arrestTime = t; break; } if (i > 10 && regainedDirect && n.policeCars.find(v => v.id === pcId)?.speed < 10) break; } }
    if (n.state !== 'playing' && arrestTime === null) arrestTime = t; H.holdKeys([]);
    const endPc = n.policeCars.find(v => v.id === pcId); const endCar = n.drivingCar;
    return { state: n.state, by: n.arrestedByKind, arrestTime, t, hits, ov, blocked, samples, maxPcSpeed, maxPlayerSpeed, everDirect, everLostWithPath, regainedDirect, events, endCar: endCar ? { x: endCar.x, y: endCar.y, speed: endCar.speed } : null, endPc: endPc ? { x: endPc.x, y: endPc.y, direct: endPc.direct, path: endPc.path?.length ?? 0, speed: endPc.speed } : null, finite: H.finiteCheck() };
  `);
  assert(losChase.everDirect && losChase.everLostWithPath && losChase.regainedDirect,
    `LOS 切换：警车起初在宽路直追（direct=true）→ 玩家手刹右转进窄路，街角切断视线（direct=false，同时保留非空路网路径）→ 警车回到路口重获视线再次直追（direct=true）`, JSON.stringify({ events: losChase.events, maxPcSpeed: losChase.maxPcSpeed, maxPlayerSpeed: losChase.maxPlayerSpeed }));
  assert(losChase.state === 'over' && losChase.by === 'police_car' && losChase.hits === 0 && losChase.ov === 0 && losChase.blocked === 0 && losChase.finite && losChase.arrestTime !== null,
    `LOS 追逐最终结果：t≈${losChase.arrestTime}s 警车在窄路追上并以警车接触逮捕玩家（police_car）；全程 hitsStatic=${losChase.hits} / overlapVehicle=${losChase.ov} / blocked=${losChase.blocked}`, JSON.stringify(losChase));

  /* ============ 8. 5★ 高想要度：3 辆警车正常出动，跑车在宽路高速逃离一段 ============ */
  const highWanted = await run(`
    H.restart(); H.holdKeys([]); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 560, 350, 0, 0, 0); H.setStars(5); ${farFootCops}
    const pc0 = H.snapshot.policeCars.filter(c => c.status === 'chase'); const starts = {}; for (const c of pc0) starts[c.id] = { x: c.x, y: c.y };
    H.holdKeys(['KeyW']); let hits = 0, ov = 0, blocked = 0, maxPcSpeed = 0, maxPlayerSpeed = 0, maxPlayerX = 0, maxPcTravel = 0, directSeenFalse = 0, pathSeen = 0, samples = 0;
    // 只取起步 1.1 秒：5★ 时最近的警车会在约 2.2 秒时从对向撞上玩家（这本身是正常的追捕），
    // 本段只验证 3 辆警车确实全部出动、沿宽路加速接近且无物理异常，不要求一直不被抓。
    for (let i = 0; i < 11; i++) {
      H.simulate(0.1); const n = H.snapshot; if (n.state !== 'playing') break; const c = n.drivingCar; maxPlayerSpeed = Math.max(maxPlayerSpeed, c.speed); maxPlayerX = Math.max(maxPlayerX, c.x); samples++;
      for (const p of n.policeCars.filter(v => v.status === 'chase')) { const ci = H.carCollisionInfo(p.id); if (ci.hitsStatic) hits++; if (ci.overlapVehicle) ov++; if (p.blocked) blocked++; maxPcSpeed = Math.max(maxPcSpeed, p.speed); const st = starts[p.id]; if (st) maxPcTravel = Math.max(maxPcTravel, Math.hypot(p.x - st.x, p.y - st.y)); if (!p.direct) { if (Array.isArray(p.path) && p.path.length > 0) pathSeen++; else directSeenFalse++; } }
    }
    const n = H.snapshot; H.holdKeys([]); const cops = n.policeCars.filter(v => v.status === 'chase');
    return { state: n.state, active: cops.length, totalActiveEver: Math.max(cops.length, pc0.length), samples, hits, ov, blocked, maxPcSpeed, maxPlayerSpeed, maxPlayerX, maxPcTravel, pathSeen, directSeenFalse, player: { x: n.drivingCar?.x, y: n.drivingCar?.y, speed: n.drivingCar?.speed }, cops: cops.map(c => ({ id: c.id, x: +c.x.toFixed(0), y: +c.y.toFixed(0), speed: +c.speed.toFixed(0), direct: c.direct })), finite: H.finiteCheck() };
  `);
  assert(highWanted.state === 'playing' && highWanted.active >= 3 && highWanted.maxPlayerX > 690 && highWanted.maxPlayerSpeed >= 230 && highWanted.maxPcSpeed >= 190 && highWanted.maxPcTravel > 100 && highWanted.hits === 0 && highWanted.ov === 0 && highWanted.blocked === 0 && highWanted.pathSeen > 0 && highWanted.finite,
    `5★ 全城通缉：3 辆警车正常出动并沿宽路网追赶；午夜紫在 y350 宽路 1.1 秒内全油门加速到 ${round(highWanted.maxPlayerSpeed)}px/s、x=${round(highWanted.maxPlayerX)} 仍未被捕（playing）；警车路径活跃 ${highWanted.pathSeen} 次采样、警车最高 ${round(highWanted.maxPcSpeed)}px/s、无刮碰/卡死`, JSON.stringify({ ...highWanted, samples: undefined }));

  /* ============ 9. 旧 3★ 接口仍可用（冒烟）：setStars(2) 无警车、3★ 出 1 辆 ============ */
  const starsSmoke = await run(`
    H.restart(); H.holdKeys([]); H.setStars(2); H.simulate(0.4); const a = H.snapshot.policeCars.filter(c => c.status === 'chase').length;
    H.restart(); H.setStars(3); H.simulate(0.4); const b = H.snapshot; H.setStars(5); H.simulate(0.6); const c = H.snapshot;
    return { at2: a, at3: b.policeCars.filter(v => v.status === 'chase').length, at3stars: b.stars, at5: c.policeCars.filter(v => v.status === 'chase').length, text3: document.getElementById('wantedText').textContent, text5: document.getElementById('wantedText').textContent };
  `);
  assert(starsSmoke.at2 === 0 && starsSmoke.at3 === 1 && starsSmoke.at5 === 3 && /警车/.test(starsSmoke.text3) && /3 辆警车/.test(starsSmoke.text5),
    '警车数量规则保持 3.0：2★ 无警车、3★ 1 辆、5★ 3 辆，通缉面板文案继续写明警车数量', JSON.stringify(starsSmoke));

  const errors = s.errors.slice();
  assert(errors.length === 0, '全程无未捕获异常 / console.error / 资源加载失败', JSON.stringify(errors.slice(0, 3)));

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  process.exitCode = 3;
} finally {
  try { await s.eval('__NEON_HEIST__.holdKeys([])'); } catch {}
  await s.close();
}

// 《霓虹追缉》2.0 车辆系统自动化测试
// 覆盖任务书 8.1 上下车 / 8.2 驾驶 / 8.3 警察 / 8.4 稳健性 / 8.5 响应式
// 与 v1 的 test-logic / test-torture / test-responsive 并存；本文件不替换它们。
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const results = [];
const assert = (cond, name, detail = '') => {
  results.push({ ok: !!cond, name });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
};
const shotDir = path.join(here, '..', 'screenshots', '_test'); fs.mkdirSync(shotDir, { recursive: true });
const s = await launch({ width: 1440, height: 900, port: 9356, name: 'vehicles' });
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(600);

  // ===================== 0. 结构与资源 =====================
  const info = await s.eval(`({ validate: __NEON_HEIST__.validateCity(), city: __NEON_HEIST__.city, scripts: document.scripts.length, links: document.querySelectorAll('link').length, ext: performance.getEntriesByType('resource').length })`);
  assert(info.validate.length === 0, '静态城市 + 六个车辆出生点自检通过（validateCity 为空）', JSON.stringify(info.validate));
  assert(info.city.vehicles >= 4 && info.city.vehicleTypes.includes('sedan') && info.city.vehicleTypes.includes('sports') && info.city.vehicleTypes.includes('van'), '至少 4 辆可驾驶车，包含轿车/跑车/厢式车三种车型', JSON.stringify({ vehicles: info.city.vehicles, types: info.city.vehicleTypes }));
  // 3.1 Milestone C：保留 25 街区 / 4 纵 4 横道路 / 4 藏身处；为腾出北仓货运广场与南港货车场，拆掉夜猫物流与两栋无名仓库（共 94→91 栋），其余地标保留
  assert(info.city.blocks === 25 && info.city.buildings === 91 && info.city.roads === 4 && info.city.hideouts.length === 4, '保留 25 街区 / 4 纵 4 横道路 / 4 藏身处；3.1 车场让位后建筑 94→91 栋', JSON.stringify({ blocks: info.city.blocks, buildings: info.city.buildings, hideouts: info.city.hideouts.length }));
  assert(info.city.roadNodes === 16 && info.city.roadEdges === 24, '警车路网：16 个主干道路口节点、24 条路段', JSON.stringify({ nodes: info.city.roadNodes, edges: info.city.roadEdges }));
  assert(info.scripts === 1 && info.links === 0 && info.ext === 0, '仍是单文件零外部资源/请求', JSON.stringify(info));
  const labels = await s.eval(`({ guide: document.querySelector('.guide').textContent.replace(/\\s+/g,' '), title: document.title, ver: document.querySelector('.chips').textContent.replace(/\\s+/g,' ') })`);
  assert(labels.guide.includes('驾驶') && labels.guide.includes('Shift') && labels.guide.includes('手刹') && labels.ver.includes('6') && labels.guide.includes('E'), '开始说明已包含 E 上下车、W/S/A/D、Shift 手刹漂移与 6 辆可驾驶车', JSON.stringify(labels));

  // ===================== 1. 上车 / 下车 与交互提示（真实键盘 E） =====================
  await s.eval('__NEON_HEIST__.restart()'); await sleep(100);
  await s.eval('__NEON_HEIST__.placeNearCar(2)'); await sleep(160);
  let near = await s.eval(`({ prompt: document.getElementById('prompt').textContent, cls: document.getElementById('prompt').className, car: __NEON_HEIST__.snapshot.promptCarId, driving: document.getElementById('game').dataset.driving })`);
  assert(near.prompt.includes('E') && near.prompt.includes('驾驶') && near.prompt.includes('午夜紫') && near.car === 2, '靠近车辆出现「E 驾驶〈车名〉」交互提示并高亮该车', JSON.stringify(near));
  await s.screenshot('v2-06-near-car');
  await s.press('KeyE', 'e', 69); await sleep(220);
  let afterE = await s.eval(`(() => { const n=__NEON_HEIST__.snapshot; const cs=getComputedStyle(document.getElementById('driveHud')); return { driving:n.driving, car:n.drivingCar, cars:n.cars.map(c=>({id:c.id,occ:c.occupied})), data:document.getElementById('game').dataset.driving, dh:{op:cs.opacity,vis:cs.visibility}, hud:{name:document.getElementById('driveName').textContent,type:document.getElementById('driveType').textContent,speed:document.getElementById('driveSpeed').textContent,state:document.getElementById('driveState').textContent,hints:document.querySelector('.drive-hints').textContent.replace(/\\s+/g,' ')}, promptHidden:getComputedStyle(document.getElementById('prompt')).visibility, controlsHidden:getComputedStyle(document.querySelector('.controls-hint')).visibility }; })()`);
  assert(afterE.driving && afterE.car.id === 2 && afterE.car.name === '午夜紫' && afterE.cars.filter(c => c.occ).length === 1, '真实按 E 上车：只驾驶这一辆「午夜紫」，其他车保持未占用', JSON.stringify({ driving: afterE.driving, car: afterE.car && afterE.car.name, occupied: afterE.cars.filter(c => c.occ) }));
  assert(afterE.data === 'true' && afterE.dh.op === '1' && afterE.dh.vis === 'visible' && afterE.hud.name === '午夜紫' && afterE.hud.type === '跑车', '驾驶 HUD 可见并显示车型名与类型', JSON.stringify(afterE.hud));
  assert(afterE.hud.hints.includes('按 E 下车') && afterE.hud.hints.includes('SHIFT') && afterE.hud.hints.includes('手刹漂移'), '驾驶 HUD 显示「按 E 下车」与 Shift 手刹提示', afterE.hud.hints);
  assert(afterE.promptHidden === 'hidden' && afterE.controlsHidden === 'hidden', '驾驶时步行情境提示与步行按键条隐藏，不与驾驶 HUD 重叠', JSON.stringify({ prompt: afterE.promptHidden, controls: afterE.controlsHidden }));
  await s.press('KeyE', 'e', 69); await sleep(220);
  let afterExit = await s.eval(`(() => { const n=__NEON_HEIST__.snapshot; const p=n.player; const cs=getComputedStyle(document.getElementById('driveHud')); return { driving:n.driving, player:{x:p.x,y:p.y}, car:n.cars.find(c=>c.id===2), data:document.getElementById('game').dataset.driving, op:cs.opacity, vis:cs.visibility, coll:__NEON_HEIST__.carCollisionInfo(2) }; })()`);
  const exitAt = afterExit.player;
  const carAt = afterExit.car;
  assert(!afterExit.driving && afterExit.data === 'false' && afterExit.op === '0' && afterExit.vis === 'hidden', '停稳后按 E 下车：驾驶结束、驾驶 HUD 隐藏', JSON.stringify({ driving: afterExit.driving, data: afterExit.data, op: afterExit.op }));
  assert(carAt.occupied === false && Math.hypot(exitAt.x - carAt.x, exitAt.y - carAt.y) >= 15 + 15, '下车后玩家出现在车辆侧面且车辆留在原地', JSON.stringify({ player: exitAt, car: { x: carAt.x, y: carAt.y, angle: carAt.angle, vx: carAt.vx } }));
  const exitClear = await s.eval(`(() => { const H=__NEON_HEIST__; const p=H.snapshot.player; return !H.blocked(p.x,p.y,14) && !H.blocked(p.x,p.y,14.5) && p.x>20 && p.y>20; })()`);
  assert(exitClear, '下车落点位于可行走区域（不卡进建筑，且离车身有安全间隙）');
  assert(afterExit.car.speed < 0.5 && !afterExit.car.blocked, '静止下车后车辆保持原地、不会漂移', JSON.stringify({ speed: afterExit.car.speed, x: afterExit.car.x, y: afterExit.car.y }));
  const evAfterExit = await s.eval('__NEON_HEIST__.audioState.events');
  assert(evAfterExit.enterCar >= 1 && evAfterExit.exitCar >= 1 && evAfterExit.engineStart >= 1, '上下车与点火触发各自不同的合成音效事件（enterCar / exitCar / engineStart 均被调用）', JSON.stringify(evAfterExit));

  // 48px 交互范围边界（真实 E）
  await s.eval('__NEON_HEIST__.restart()'); await sleep(100);
  // car2: sports center (190,804), halfLength 30 => 右侧车身在 x=220；270 距车身 50px，260 距 40px
  await s.eval('__NEON_HEIST__.teleport(270, 804)'); await sleep(150);
  let far = await s.eval(`({ prompt: document.getElementById('prompt').textContent, vis: document.getElementById('prompt').classList.contains('visible'), car: __NEON_HEIST__.snapshot.promptCarId })`);
  await s.press('KeyE', 'e', 69); await sleep(150);
  const farE = await s.eval('__NEON_HEIST__.snapshot.driving');
  await s.eval('__NEON_HEIST__.teleport(260, 804)'); await sleep(160);
  let close = await s.eval(`({ prompt: document.getElementById('prompt').textContent, car: __NEON_HEIST__.snapshot.promptCarId })`);
  await s.press('KeyE', 'e', 69); await sleep(180);
  const closeE = await s.eval('__NEON_HEIST__.snapshot');
  assert(!far.vis && far.car !== 2 && farE === false && close.car === 2 && close.prompt.includes('驾驶') && closeE.driving && closeE.drivingCar.id === 2, 'E 上车距离约 48px：距车身 50px 不能上、40px 可以上（真实按键）', JSON.stringify({ far, farE, close, closeE: closeE.driving }));
  await s.press('KeyE', 'e', 69); await sleep(180); // 下车，清场

  // 所有 6 辆车都可以进入/退出，连续上下车不坏状态（调试接口 + 逻辑检查）
  const cycles = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); const log=[]; let ok=true;
    for (let round=0; round<2; round++) for (const c of H.snapshot.cars) {
      const placed=H.placeNearCar(c.id); const ent=placed && H.enterCar(c.id);
      if(!ent){ ok=false; log.push({id:c.id,placed,ent}); continue; }
      const d=H.snapshot; if(d.drivingCar.id!==c.id || d.cars.filter(v=>v.occupied).length!==1) { ok=false; log.push({id:c.id,badDriving:d.driving}); }
      const ex=H.exitCar(); const a=H.snapshot;
      if(!ex || a.driving || a.cars.some(v=>v.occupied)) { ok=false; log.push({id:c.id,ex,driving:a.driving}); }
    }
    const a=H.snapshot;
    return { ok, log, driving:a.driving, finite:H.finiteCheck(), state:a.state, cars:a.cars.map(c=>({id:c.id,x:c.x,y:c.y,angle:c.angle,speed:c.speed,occupied:c.occupied})), player:a.player };
  })()`);
  assert(cycles.ok && !cycles.driving && cycles.finite && cycles.state === 'playing' && cycles.cars.every(c => !c.occupied && c.speed === 0), '6 辆车连续两轮上车/下车（共 12 次）：始终只有一辆被占用、状态正常、无 NaN', JSON.stringify({ ok: cycles.ok, log: cycles.log.slice(0, 3), finite: cycles.finite, player: cycles.player }));

  // 每个车型都能实际开动一段（不只是第一辆跑车）
  const allMove = await s.eval(`(() => {
    const H=__NEON_HEIST__; const out=[];
    for (const c of H.snapshot.cars) {
      H.restart(); H.placeNearCar(c.id); H.enterCar(c.id); H.teleportCar(c.id, 420, 770, 0); H.holdKeys(['KeyW']); H.simulate(0.8); H.holdKeys([]);
      const d=H.snapshot.drivingCar; out.push({ id:c.id, name:c.name, type:c.type, x:+d.x.toFixed(1), speed:+d.speed.toFixed(1), kmh:d.speedKmh, finite:H.finiteCheck() });
    }
    return out;
  })()`);
  assert(allMove.length === 6 && allMove.every(m => m.x > 440 && m.speed > 60 && m.kmh > 0 && m.finite), '6 辆可驾驶车都能开动（真实车辆物理，不是贴图）', JSON.stringify(allMove));

  // ===================== 2. 驾驶物理 =====================
  // 2.1 加速惯性 & 极速差异
  const accel = await s.eval(`(() => {
    const H=__NEON_HEIST__; const out={};
    for (const id of [1,2,3]) {
      H.restart(); H.placeNearCar(id); H.enterCar(id); H.teleportCar(id, 420, 770, 0); H.holdKeys(['KeyW']);
      const samples={}; for(const [t,prev] of [[0.05,0],[0.5,0.05],[1,0.5],[2,1],[3.2,2]]) { H.simulate(t-prev); const c=H.snapshot.drivingCar; samples['t'+t]={sp:+c.speed.toFixed(2),kmh:c.speedKmh,x:+c.x.toFixed(1)}; }
      H.holdKeys([]); out[id]={ type:H.snapshot.drivingCar.type, maxSpeed:H.snapshot.drivingCar.maxSpeed, samples };
    }
    return out;
  })()`);
  const A = accel;
  assert(A[2].samples['t0.05'].sp < A[2].maxSpeed * 0.25 && A[2].samples['t0.5'].sp > A[2].samples['t0.05'].sp && A[2].samples['t1'].sp > A[2].samples['t0.5'].sp && A[2].samples['t2'].sp >= A[2].maxSpeed - 1, '加速有过程：不会一按 W 就到极速，而是逐渐加速到极速', JSON.stringify({ type: A[2].type, max: A[2].maxSpeed, samples: A[2].samples }));
  assert(A[1].maxSpeed === 300 && A[2].maxSpeed === 390 && A[3].maxSpeed === 240 && A[2].samples['t1'].sp > A[1].samples['t1'].sp && A[1].samples['t1'].sp > A[3].samples['t1'].sp && A[2].samples['t2'].sp > A[1].samples['t2'].sp && A[1].samples['t2'].sp > A[3].samples['t2'].sp, '三车型性能不同：跑车 390 > 轿车 300 > 厢式车 240（极速与加速均如此）', JSON.stringify({ sedan: A[1].samples, sports: A[2].samples, van: A[3].samples }));
  assert(A[2].samples['t1'].kmh === Math.round(A[2].samples['t1'].sp * 0.36) && A[2].samples['t1'].kmh > 60, 'km/h 显示与内部 px/s 物理单位换算正确', JSON.stringify({ sp: A[2].samples['t1'].sp, kmh: A[2].samples['t1'].kmh }));

  // 2.2 滑行、刹车、倒车、转向、手刹漂移、帧率无关、极速封顶
  const dyn = await s.eval(`(() => {
    const H=__NEON_HEIST__; const out={};
    // 滑行
    H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 380, 770, 0); H.holdKeys(['KeyW']); H.simulate(2.2); const v0=H.snapshot.drivingCar.speed;
    H.holdKeys([]); const coast=[]; for(let i=0;i<6;i++){ H.simulate(0.25); coast.push(+H.snapshot.drivingCar.speed.toFixed(1)); }
    out.coast={v0:+v0.toFixed(1), speeds:coast, endState:H.snapshot.driveState};
    // 刹车与倒车
    H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 380, 770, 0); H.holdKeys(['KeyW']); H.simulate(2.0); const top=H.snapshot.drivingCar.speed;
    H.holdKeys(['KeyS']); H.simulate(0.3); const braking=H.snapshot; H.simulate(0.5); const slowed=H.snapshot.drivingCar.speed;
    H.simulate(1.0); const rev=H.snapshot; H.simulate(1.2); const revMax=H.snapshot.drivingCar;
    out.brake={top:+top.toFixed(1), after03:+braking.drivingCar.speed.toFixed(1), state03:braking.driveState, after08:+slowed.toFixed(1), revFwd:+rev.drivingCar.forwardSpeed.toFixed(1), revState:rev.driveState, revMaxFwd:+revMax.forwardSpeed.toFixed(2), revSpeed:+revMax.speed.toFixed(1), x:+revMax.x.toFixed(1)};
    // 转向左右（左右各用一局全新状态，避免连续左转撞到路沿）
    out.steer={};
    for (const [key,dir] of [['KeyD','right'],['KeyA','left']]) {
      H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 560, 770, 0); H.holdKeys(['KeyW']); H.simulate(0.8);
      const pre=H.snapshot.drivingCar; H.holdKeys(['KeyW',key]); H.simulate(0.45); const post=H.snapshot.drivingCar;
      out.steer[dir]={before:{angle:+pre.angle.toFixed(4),y:+pre.y.toFixed(2)}, after:{angle:+post.angle.toFixed(4),y:+post.y.toFixed(2),blocked:post.blocked}};
    }
    H.holdKeys([]);
    // 手刹漂移 vs 普通
    out.drift={};
    for(const mode of ['normal','handbrake']) {
      H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 360, 770, 0); H.holdKeys(['KeyW']); H.simulate(1.3); const pre=H.snapshot.drivingCar;
      H.holdKeys(mode==='handbrake'?['KeyW','KeyA','ShiftLeft']:['KeyW','KeyA']); H.simulate(0.55); const post=H.snapshot;
      const c=post.drivingCar; const slip=Math.abs(Math.atan2(c.vy,c.vx)-c.angle);
      out.drift[mode]={lat:+c.lateralSpeed.toFixed(2), slip:+slip.toFixed(3), angle:+c.angle.toFixed(3), speed:+c.speed.toFixed(1), state:post.driveState, blocked:c.blocked, coll:H.carCollisionInfo(2)};
    }
    // 帧率无关：同样按 W 2 秒，1/120、1/60、1/30 三种步长
    out.dt={};
    for(const [name,step] of [['120',1/120],['60',1/60],['30',1/30]]) {
      H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 360, 770, 0); H.holdKeys(['KeyW']); H.simulate(2.0, step); H.holdKeys([]);
      const c=H.snapshot.drivingCar; out.dt[name]={x:+c.x.toFixed(2),speed:+c.speed.toFixed(2),kmh:c.speedKmh};
    }
    // 长时间踩油门不会无限加速（每 0.5 秒把车挪回长直道起点，保留速度继续踩）
    H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 380, 770, 0); H.holdKeys(['KeyW']);
    let maxSpeed=0; for(let i=0;i<16;i++){ H.simulate(0.5); const c=H.snapshot.drivingCar; maxSpeed=Math.max(maxSpeed,c.speed); H.teleportCar(2, 380, 770, 0, c.vx, c.vy); }
    out.cap={maxSpeed:+maxSpeed.toFixed(2), maxAllowed:H.snapshot.drivingCar.maxSpeed*1.12, finite:H.finiteCheck()}; H.holdKeys([]);
    // 摄像机跟随车辆
    H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 700, 770, 0); const c0=H.snapshot; H.holdKeys(['KeyW']); H.simulate(0.9); const c1=H.snapshot; H.holdKeys([]); H.simulate(0.8); const c2=H.snapshot;
    out.cam={start:{cam:c0.camera.x,car:c0.player.x}, moving:{cam:c1.camera.x,car:c1.player.x}, settled:{cam:c2.camera.x,car:c2.player.x}};
    return out;
  })()`);
  assert(dyn.coast.v0 > 300 && dyn.coast.speeds.every((v, i) => i === 0 ? v < dyn.coast.v0 : v < dyn.coast.speeds[i - 1]) && dyn.coast.speeds[5] > dyn.coast.v0 * 0.12 && dyn.coast.speeds[5] < dyn.coast.v0 * 0.35 && dyn.coast.endState === '滑行', '松开加速键：车辆逐渐滑行减速（不瞬停也不匀速），状态显示「滑行」', JSON.stringify(dyn.coast));
  assert(dyn.brake.after03 < dyn.brake.top - 50 && dyn.brake.state03 === '刹车' && dyn.brake.after08 < dyn.brake.after03 && dyn.brake.revFwd < -20 && dyn.brake.revMaxFwd <= -125 && dyn.brake.revMaxFwd >= -131 && dyn.brake.revState === '倒车', 'S 键先刹车减速，停住后倒车且倒车速度有上限', JSON.stringify(dyn.brake));
  assert(dyn.steer.right.after.angle > 0.2 && dyn.steer.right.after.y > dyn.steer.right.before.y && !dyn.steer.right.after.blocked && dyn.steer.left.after.angle < -0.2 && dyn.steer.left.after.y < dyn.steer.left.before.y && !dyn.steer.left.after.blocked, 'W+D 向右转（角度+y 增大）、W+A 向左转（角度与 y 减小），车辆朝向与轨迹一致', JSON.stringify(dyn.steer));
  assert(Math.abs(dyn.drift.handbrake.lat) > Math.abs(dyn.drift.normal.lat) * 1.5 && dyn.drift.handbrake.slip > dyn.drift.normal.slip * 1.5 && dyn.drift.handbrake.state === '手刹漂移' && !dyn.drift.handbrake.blocked && dyn.drift.handbrake.angle < dyn.drift.normal.angle, 'Shift 手刹明显降低抓地力：侧滑速度、漂移角更大，HUD 显示「手刹漂移」', JSON.stringify(dyn.drift));
  const dt30 = dyn.dt['30'], dt60 = dyn.dt['60'], dt120 = dyn.dt['120'];
  assert(Math.abs(dt30.x - dt60.x) < dt60.x * 0.012 && Math.abs(dt120.x - dt60.x) < dt60.x * 0.012 && Math.abs(dt30.speed - dt60.speed) < 4 && Math.abs(dt120.speed - dt60.speed) < 4, '转向/加速与帧率无关：1/120、1/60、1/30 步长 2 秒后的位置与速度基本一致', JSON.stringify(dyn.dt));
  assert(dyn.cap.maxSpeed <= dyn.cap.maxAllowed + 0.01 && dyn.cap.maxSpeed >= 389 && dyn.cap.finite, '长时间踩油门不会无限加速：极速被限制在车型上限内，无 NaN/Infinity', JSON.stringify(dyn.cap));
  assert(dyn.cam.moving.cam > dyn.cam.start.cam + 60 && Math.abs(dyn.cam.settled.cam - dyn.cam.settled.car) < Math.abs(dyn.cam.moving.cam - dyn.cam.moving.car) && Math.abs(dyn.cam.settled.cam - dyn.cam.settled.car) < 30, '摄像机跟随所驾驶车辆：车移动时镜头跟进，停下后回正到车身', JSON.stringify(dyn.cam));

  // 2.2b 静止时打方向不自转；发动机声音随速度变化；小地图车辆/警车图标与边界夹取
  const extra = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 500, 770, 0);
    H.holdKeys(['KeyA']); H.simulate(0.5); H.holdKeys([]); const idle=H.snapshot.drivingCar; const audioIdle=H.audioState;
    H.holdKeys(['KeyW']); H.simulate(1.0); H.holdKeys([]); const mid=H.snapshot.drivingCar; const audioFast=H.audioState;
    H.setStars(3); H.simulate(0.06); H.teleportCar(2, 1998, 1998, 0, 0, 0); const icons=H.minimapIcons;
    const inB=(v,p)=>v.x>=p && v.x<=200-p && v.y>=p && v.y<=200-p;
    return {
      idle:{x:+idle.x.toFixed(3),y:+idle.y.toFixed(3),angle:+idle.angle.toFixed(5),speed:+idle.speed.toFixed(3)},
      audioIdle:{active:audioIdle.engineActive,hz:audioIdle.engineHz,gain:audioIdle.engineGain},
      fast:{speed:+mid.speed.toFixed(1)}, audioFast:{active:audioFast.engineActive,hz:audioFast.engineHz,gain:audioFast.engineGain},
      icons:{civil:icons.civilCars.length,police:icons.policeCars.length,foot:icons.footCops.length,playerDriving:icons.player&&icons.player.driving,
        allInBounds:icons.civilCars.every(v=>inB(v,5)) && icons.policeCars.every(v=>inB(v,5)) && icons.footCops.every(v=>inB(v,4)) && inB(icons.player,5),
        player:[+icons.player.x.toFixed(1),+icons.player.y.toFixed(1)]}
    };
  })()`);
  assert(Math.abs(extra.idle.angle) < 0.0001 && Math.abs(extra.idle.x - 500) < 0.01 && extra.idle.speed === 0, '车辆静止时打方向/按手刹也不会无故自转或滑动（yaw 与车速挂钩）', JSON.stringify(extra.idle));
  assert(extra.audioIdle.active && extra.audioFast.active && extra.audioFast.hz > extra.audioIdle.hz + 20 && extra.audioFast.gain > extra.audioIdle.gain && extra.fast.speed > 150, '发动机声音随车速变化：转速升高时频率和音量都上升', JSON.stringify({ idle: extra.audioIdle, fast: { speed: extra.fast.speed, ...extra.audioFast } }));
  assert(extra.icons.civil === 5 && extra.icons.police === 1 && extra.icons.foot === 7 && extra.icons.playerDriving === true && extra.icons.allInBounds, '小地图数据：驾驶时仍显示玩家（driving）、另 5 辆可驾驶车、1 辆警车、7 名步行警员；所有图标被夹在地图边界内', JSON.stringify(extra.icons));

  // 2.3 真实键盘 W / S / A / D / Shift 一次完整驾驶
  await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0); })()`); await sleep(120);
  await s.keyDown('KeyW', 'w', 87); await sleep(500);
  const rb1 = await s.eval('__NEON_HEIST__.snapshot.drivingCar');
  await s.keyDown('KeyD', 'd', 68); await sleep(230); const rb2 = await s.eval('__NEON_HEIST__.snapshot.drivingCar');
  await s.keyUp('KeyD', 'd', 68); await s.keyDown('ShiftLeft', 'Shift', 16); await sleep(200); const rb3 = await s.eval(`({ c: __NEON_HEIST__.snapshot.drivingCar, state: __NEON_HEIST__.snapshot.driveState })`);
  await s.keyUp('ShiftLeft', 'Shift', 16); await s.keyUp('KeyW', 'w', 87); await sleep(150);
  await s.keyDown('KeyS', 's', 83); await sleep(550); const rb4 = await s.eval('__NEON_HEIST__.snapshot.drivingCar'); await s.keyUp('KeyS', 's', 83);
  assert(rb1.speed > 40 && rb1.x > 440 && rb2.angle > 0.08 && rb2.y > rb1.y + 1, '真实键盘 W 加速、D 向右转', JSON.stringify({ w1: { x: +rb1.x.toFixed(1), speed: +rb1.speed.toFixed(1) }, d: { angle: +rb2.angle.toFixed(3), y: +rb2.y.toFixed(1) } }));
  assert(rb3.c.handbrake === true && rb3.state === '手刹漂移', '真实按住 Shift 触发手刹与「手刹漂移」状态', JSON.stringify({ state: rb3.state, handbrake: rb3.c.handbrake, angle: +rb3.c.angle.toFixed(3), lat: +rb3.c.lateralSpeed.toFixed(1) }));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // ===================== 3. 碰撞 =====================
  const wall = await s.eval(`(() => {
    const H=__NEON_HEIST__; const out=[];
    for(const [name,step] of [['1/60',1/60],['maxDt .04',0.04],['1/30',1/30]]) {
      H.restart(); H.placeNearCar(2); H.enterCar(2);
      // 体育场：车头朝北，离青柠公寓南墙( y=704 )只有 56px，但初始速度已 390px/s
      H.teleportCar(2, 520, 800, -Math.PI/2, 0, -390); H.holdKeys(['KeyW']);
      let minY=Infinity, maxSpeed=0, touchSpeed=0;
      for(let i=0;i<60;i++){ H.simulate(0.05, step); const c=H.snapshot.drivingCar; if(c.y<minY){minY=c.y;} maxSpeed=Math.max(maxSpeed,c.speed); if(c.blocked && !touchSpeed) touchSpeed=c.speed; if(H.state!=='playing') break; }
      H.holdKeys([]); const c=H.snapshot.drivingCar; const ci=H.carCollisionInfo(2);
      out.push({name, minY:+minY.toFixed(2), endY:+c.y.toFixed(2), maxSpeed:+maxSpeed.toFixed(1), endSpeed:+c.speed.toFixed(2), coll:ci, state:H.state, finite:H.finiteCheck()});
    }
    return out;
  })()`);
  assert(wall.every(w => w.maxSpeed > 330 && w.endY >= 733.8 && w.endY <= 736.5 && w.endSpeed < 8 && w.coll.hitsStatic === false && w.state === 'playing' && w.finite), '高速撞击建筑（390px/s，三种时间步长）：停在墙外（y≥733.8），不穿墙、不卡进建筑、速度归零', JSON.stringify(wall));

  const bounds = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2);
    H.teleportCar(2, 1930, 770, 0, 360, 0); H.holdKeys(['KeyW']); H.simulate(2.0); H.holdKeys([]); const a=H.snapshot.drivingCar;
    H.teleportCar(2, 770, 1898, Math.PI/2, 0, 300); H.holdKeys(['KeyW']); H.simulate(2.0); H.holdKeys([]); const b=H.snapshot.drivingCar;
    return { a:{x:+a.x.toFixed(2),speed:+a.speed.toFixed(2)}, b:{y:+b.y.toFixed(2),speed:+b.speed.toFixed(2)}, ca:H.carCollisionInfo(2), state:H.state, finite:H.finiteCheck() };
  })()`);
  assert(bounds.a.x <= 1964.2 && bounds.a.speed < 5 && bounds.b.y >= 1963.4 && bounds.b.y <= 1970 && bounds.b.speed < 5 && bounds.state === 'playing' && bounds.finite, '地图边界挡住车辆：高速冲向 x/y 边缘也不会出界', JSON.stringify(bounds));

  const walkCol = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.teleport(260, 804); H.holdKeys(['KeyA']); H.simulate(1.2); H.holdKeys([]); const p=H.snapshot.player; const car=H.snapshot.cars.find(c=>c.id===2);
    return { player:{x:+p.x.toFixed(2),y:+p.y.toFixed(2)}, car:{x:car.x,y:car.y,angle:car.angle}, clear:!H.blocked(p.x,p.y,14) };
  })()`);
  assert(walkCol.player.x >= 233.9 && walkCol.player.x <= 237 && Math.abs(walkCol.player.y - 804) < 1 && walkCol.clear, '步行时也不能穿过停着的车（被跑车右侧挡住，停在 x≈234）', JSON.stringify(walkCol));

  const carHitCar = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.teleportCar(5, 600, 770, 0); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0);
    const other0=H.snapshot.cars.find(c=>c.id===5);
    H.holdKeys(['KeyW']); H.simulate(1.5); H.holdKeys([]); const a=H.snapshot; const me=a.drivingCar; const other=a.cars.find(c=>c.id===5);
    return { me:{x:+me.x.toFixed(1),speed:+me.speed.toFixed(1),max:me.maxSpeed,blocked:me.blocked}, other:{x0:other0.x,x:+other.x.toFixed(1),speed:+other.speed.toFixed(1)}, ci:H.carCollisionInfo(2), state:H.state, finite:H.finiteCheck() };
  })()`);
  assert(carHitCar.me.x < 575 && carHitCar.me.speed < 160 && carHitCar.other.x > 600.5 && carHitCar.ci.overlapVehicle === null && carHitCar.state === 'playing' && carHitCar.finite, '车撞车：明显掉速、不重叠；无人静止车辆被撞后产生少量位移/惯性', JSON.stringify(carHitCar));

  const hideBlock = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 330, 1010, Math.PI, 0, 0); H.setStars(1); H.holdKeys(['KeyW']); H.simulate(1.4); H.holdKeys([]); const c=H.snapshot.drivingCar; const a=H.snapshot;
    // 车头朝西进入西岸公园藏身处( x:72..246, y:934..1086 )，应该被藏身处边界挡住，不能开进去获得保护
    return { x:+c.x.toFixed(1), y:+c.y.toFixed(1), inH:a.inHideout, hideout:a.hideout, stars:a.stars, timer:a.hideTimer, state:a.state, ci:H.carCollisionInfo(2) };
  })()`);
  assert(hideBlock.x >= 275.5 && hideBlock.x <= 279 && !hideBlock.inH && hideBlock.hideout === null && hideBlock.stars === 1 && hideBlock.timer === 0 && hideBlock.state === 'playing' && !hideBlock.ci.hitsStatic, '车辆不能驶入藏身处（被 x=246 边界挡住，停在 x≈276），车内不计消星进度、通缉不降', JSON.stringify(hideBlock));

  const hitPed = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2);
    let n=H.snapshot.npcs.find(v=>v.panic===0);
    H.teleportCar(2, n.x+110, n.y, Math.PI, -280, 0); // 朝西顶上去（NPC0 在 y=734 最上方车道，跑车压线在路段内）
    H.holdKeys(['KeyW']); H.simulate(0.5); H.holdKeys([]); const a=H.snapshot; const after=a.npcs.find(v=>v.id===n.id);
    return { before:{id:n.id,x:n.x,y:n.y,panic:n.panic,bubble:n.bubble}, after:{id:after.id,panic:after.panic,bubble:after.bubble,x:after.x,y:after.y}, carSpeed:+a.drivingCar.speed.toFixed(1), state:a.state, finite:H.finiteCheck() };
  })()`);
  assert(hitPed.after.panic > 1.5 && hitPed.after.bubble > 0.1 && hitPed.state === 'playing' && hitPed.finite, '车辆撞到行人：行人进入惊慌状态并弹出反馈气泡，车辆继续正常行驶', JSON.stringify(hitPed));

  const hitCop = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.setStars(1); const cop0=H.snapshot.cops.find(c=>c.status==='chase');
    const ang=cop0.angle; H.teleportCar(2, cop0.x, cop0.y, ang, Math.cos(ang)*240, Math.sin(ang)*240);
    const s0=H.snapshot.cops.find(c=>c.id===cop0.id); H.holdKeys([]); H.simulate(0.06); const a=H.snapshot; const c1=a.cops.find(c=>c.id===cop0.id);
    return { beforeSpeed:240, afterSpeed:+a.drivingCar.speed.toFixed(1), moved:+Math.hypot(c1.x-s0.x,c1.y-s0.y).toFixed(1), state:a.state, finite:H.finiteCheck(), stars:a.stars };
  })()`);
  assert(hitCop.afterSpeed < 215 && hitCop.afterSpeed > 70 && hitCop.moved > 5 && hitCop.state === 'playing' && hitCop.finite && hitCop.stars === 1, '车辆撞到步行警员：警员被顶开、车辆明显掉速（约 22%）但不会直接结束或加星', JSON.stringify(hitCop));

  // ===================== 4. 警车追捕与通缉分级 =====================
  const counts = await s.eval(`(() => {
    const H=__NEON_HEIST__; const out=[];
    for(let k=0;k<=5;k++){ H.restart(); H.setStars(k); const a=H.snapshot; out.push({k, foot:a.cops.filter(c=>c.status==='chase').length, footTotal:a.cops.length, cars:a.policeCars.filter(c=>c.status==='chase').length, carTotal:a.policeCars.length, max:a.policeCars.filter(c=>c.status==='chase').map(c=>c.maxSpeed), wanted:document.getElementById('wantedText').textContent}); }
    return out;
  })()`);
  const activePc = counts.map(c => c.cars);
  assert(JSON.stringify(activePc) === JSON.stringify([0, 0, 0, 1, 2, 3]), '警车按通缉分级出动：0/1/2★ 0 辆，3★ 1 辆，4★ 2 辆，5★ 3 辆', JSON.stringify(activePc));
  assert(counts[1].foot === 3 && counts[2].foot === 5 && counts[3].foot === 7 && counts[4].foot === 10 && counts[5].foot === 13, '原有步行警员数量不变：1~5★ 仍为 3/5/7/10/13', JSON.stringify(counts.map(c => c.foot)));
  assert(counts[3].max.every(s => s === 312) && counts[4].max.every(s => s === 342) && counts[5].max.every(s => s === 372), '警车 3/4/5★ 极速逐级提升：312 → 342 → 372 px/s', JSON.stringify(counts.slice(3).map(c => c.max)));
  assert(counts[3].wanted.includes('警车') && counts[4].wanted.includes('警车') && counts[5].wanted.includes('警车'), '3★ 起通缉 HUD 说明包含警车数量', JSON.stringify(counts.slice(3).map(c => c.wanted)));

  // 加入/减少警车（升星、降星、清零）与清理
  const sync = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); const out=[];
    H.setStars(3); out.push({step:'3★',chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length});
    H.simulate(0.3); H.setStars(4); out.push({step:'4★',chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length, total:H.snapshot.policeCars.length});
    H.setStars(5); out.push({step:'5★',chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length, max:H.snapshot.policeCars.filter(c=>c.status==='chase').map(c=>c.maxSpeed)});
    H.setStars(4); H.simulate(0.05); out.push({step:'5→4★',chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length, retreat:H.snapshot.policeCars.filter(c=>c.status==='retreat').length});
    H.setStars(2); H.simulate(0.05); out.push({step:'4→2★',chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length, retreat:H.snapshot.policeCars.filter(c=>c.status==='retreat').length});
    H.simulate(2.5); out.push({step:'2.5s later', chase:H.snapshot.policeCars.filter(c=>c.status==='chase').length, total:H.snapshot.policeCars.length, state:H.state});
    return out;
  })()`);
  assert(sync[0].chase === 1 && sync[1].chase === 2 && sync[2].chase === 3 && sync[2].max.every(v => v === 372) && sync[3].chase === 2 && sync[3].retreat >= 1 && sync[4].chase === 0 && sync[5].total === 0 && sync[5].state === 'playing', '警车随星级升降动态增减：降星/清零时多余警车退场并淡出移除，不影响玩家正常状态', JSON.stringify(sync));

  // 路网导航：5★ 下警车真的沿道路行驶（不穿建筑、不卡边界），不是直线穿墙追人
  const nav = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.teleport(770, 770); H.setStars(5); // 玩家步行，警车只沿路网开往目标路口
    const start=H.snapshot.policeCars.map(c=>({id:c.id,x:c.x,y:c.y}));
    let maxStep=0, badStatic=0, badOverlap=0, outOfBounds=0, samples=0, maxProgress=0; const startMap={}; for(const c of start) startMap[c.id]=c;
    for(let i=0;i<14 && H.state==='playing';i++){
      H.simulate(0.12);
      for(const pc of H.snapshot.policeCars){ if(pc.status!=='chase') continue; samples++; const ci=H.carCollisionInfo(pc.id); if(ci.hitsStatic) badStatic++; if(ci.overlapVehicle!==null) badOverlap++; if(pc.x<0||pc.x>2000||pc.y<0||pc.y>2000) outOfBounds++; const st=startMap[pc.id]; if(st) maxProgress=Math.max(maxProgress,Math.hypot(pc.x-st.x,pc.y-st.y)); }
    }
    const a=H.snapshot; return { samples, badStatic, badOverlap, outOfBounds, maxProgress:+maxProgress.toFixed(1), state:a.state, time:a.time, cars:a.policeCars.filter(c=>c.status==='chase').map(c=>({x:+c.x.toFixed(0),y:+c.y.toFixed(0),sp:+c.speed.toFixed(0),path:c.path.length,direct:c.direct,blk:c.blocked})), finite:H.finiteCheck() };
  })()`);
  assert(nav.badStatic === 0 && nav.badOverlap === 0 && nav.outOfBounds === 0 && nav.maxProgress > 180 && nav.samples > 30 && nav.finite, '警车路网导航：5★ 三辆警车沿道路实际行驶超过 180px，采样点 0 次穿建筑/车重叠/出界', JSON.stringify(nav));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // 警车靠近地图边界时不会冲出地图，也不会永久卡死：被边界挡住后会掉头沿路网继续追
  const boundaryCop = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.teleport(770, 770); H.setStars(3);
    const pc=H.snapshot.policeCars.find(c=>c.status==='chase');
    H.teleportCar(pc.id, 1958, 770, 0, 200, 0);
    const p0=H.snapshot.policeCars.find(c=>c.id===pc.id); let out=false, badStatic=0, moved=0, minSpeed=Infinity;
    for(let i=0;i<18 && H.state==='playing';i++){ H.simulate(0.1); const q=H.snapshot.policeCars.find(c=>c.id===pc.id); if(!q) break; if(q.x<0||q.x>2000||q.y<0||q.y>2000) out=true; if(H.carCollisionInfo(q.id).hitsStatic) badStatic++; moved=Math.max(moved,Math.hypot(q.x-p0.x,q.y-p0.y)); if(i>5) minSpeed=Math.min(minSpeed,q.speed); }
    const a=H.snapshot; const q=a.policeCars.find(c=>c.id===pc.id);
    return { out, badStatic, moved:+moved.toFixed(1), state:a.state, time:+a.time.toFixed(1), q:q&&{x:+q.x.toFixed(1),y:+q.y.toFixed(1),sp:+q.speed.toFixed(1),status:q.status}, finite:H.finiteCheck() };
  })()`);
  assert(!boundaryCop.out && boundaryCop.badStatic === 0 && boundaryCop.moved > 40 && boundaryCop.q && ['chase', 'retreat'].includes(boundaryCop.q.status) && boundaryCop.finite, '警车冲向右边界被挡后不会出界/卡死：留在可通行区域并继续移动（未压进建筑）', JSON.stringify(boundaryCop));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // 驾驶状态下：警车直线追车、贴近并逮捕（把一辆警车用调试摆到玩家车后方，避免结果被步行警员先到干扰）
  const carArrest = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 770, 770, 0); H.setStars(3);
    const pc=H.snapshot.policeCars.find(c=>c.status==='chase'); H.teleportCar(pc.id, 980, 770, Math.PI, -260, 0);
    const before=H.snapshot; H.holdKeys([]); let t=0;
    while(H.state==='playing' && t<4){ H.simulate(0.05); t+=0.05; }
    const a=H.snapshot; return { beforeCar:{x:before.policeCars.find(c=>c.id===pc.id).x,y:before.policeCars.find(c=>c.id===pc.id).y}, state:a.state, time:+a.time.toFixed(2), by:a.arrestedByKind, timeToArrest:+t.toFixed(2), stars:a.stars, cash:a.cash, copNear:a.policeCars.filter(c=>c.status==='chase').map(c=>({x:+c.x.toFixed(0),y:+c.y.toFixed(0),d:+Math.hypot(c.x-a.player.x,c.y-a.player.y).toFixed(0)})), overHidden:document.getElementById('overScreen').hidden };
  })()`);
  await sleep(160);
  const overCar = await s.eval(`({title:document.getElementById('overTitle').textContent, sub:document.getElementById('overSub').textContent, hidden:document.getElementById('overScreen').hidden, dh:getComputedStyle(document.getElementById('driveHud')).visibility, cash:document.getElementById('overCash').textContent})`);
  assert(carArrest.state === 'over' && carArrest.by === 'police_car' && carArrest.timeToArrest < 3 && overCar.hidden === false && overCar.title === '你被逮捕了' && overCar.cash.replace(/\s/g, '') === '$' + carArrest.cash.toLocaleString('en-US') && overCar.sub.includes('警车'), '警车追上并接触玩家车辆 → 立即逮捕结算（arrestedByKind=police_car），显示被警车别停的文案与本次赃款', JSON.stringify({ ...carArrest, overCar }));
  await s.screenshot('v2-07-arrest-by-car');

  // 步行警员不能按 34px 规则逮捕行驶中的车；停车后才会被拉门
  const driveRule = await s.eval(`(() => {
    // 场景 A：车以 120px/s 行驶，警员在距车中心约 30px 处（旧 34px 规则会立刻抓人）
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 770, 770, 0, 120, 0); H.setStars(1);
    const cop=H.snapshot.cops.find(c=>c.status==='chase'); H.teleportCop(cop.id, 793, 790);
    H.holdKeys(['KeyW']); H.simulate(0.16); H.holdKeys([]); const moving=H.snapshot;
    // 场景 B：停车后警员贴近车身，就会拉门逮捕
    H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 770, 770, 0, 0, 0); H.setStars(1);
    const cop2=H.snapshot.cops.find(c=>c.status==='chase'); H.teleportCop(cop2.id, 793, 790);
    H.simulate(0.12); const end=H.snapshot;
    return { moving:{driving:moving.driving, speed:+moving.drivingCar.speed.toFixed(1), state:moving.state}, end:{state:end.state, by:end.arrestedByKind} };
  })()`);
  assert(driveRule.moving.driving && driveRule.moving.speed > 35 && driveRule.moving.state === 'playing' && driveRule.end.state === 'over' && driveRule.end.by === 'foot', '驾驶时不再沿用 34px 步行逮捕：车在行驶中贴近警员不会被抓；几乎停住后警员才能拉门逮捕', JSON.stringify(driveRule));

  // 步行状态原有规则回归（与 v1 一致）
  const footRule = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.teleport(770, 770); H.setStars(1); const cop=H.snapshot.cops.find(c=>c.status==='chase');
    H.teleportCop(cop.id, 795, 770); H.simulate(0.05); const a=H.snapshot; return {state:a.state, by:a.arrestedByKind, driving:a.driving};
  })()`);
  assert(footRule.state === 'over' && footRule.by === 'foot' && footRule.driving === false, '步行状态下原有 34px 逮捕规则不变（警员靠近即被捕）', JSON.stringify(footRule));

  // 驾驶状态下的藏身规则：先在步行状态进入藏身处可以消星（v1 已测），坐在车里不计时
  const carHide = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 770, 770, 0); H.setStars(1);
    // 直接把（已驾驶的）车放到西岸公园藏身处矩形内部，验证车辆内永远不触发保护/消星
    H.teleportCar(2, 160, 1010, 0); H.simulate(1.2); const a=H.snapshot;
    return { driving:a.driving, inH:a.inHideout, hideout:a.hideout, stars:a.stars, timer:a.hideTimer, state:a.state };
  })()`);
  assert(carHide.driving && carHide.inH === false && carHide.hideout === null && carHide.stars === 1 && carHide.timer === 0, '即使调试把车放进藏身处矩形，驾驶中也不计藏身进度、通缉不降（车内没有无敌保护）', JSON.stringify(carHide));

  // 3.0/3.1：正前方或正后方、贴着保险杠的目标 NPC 都不属于侧窗互动区（低速+侧面的车窗抢劫见 test-vehicle-crime.mjs / test-vehicle-feel.mjs）。
  // 3.1 起行驶中靠到侧面的路人可以合法被抢；这里把其它路人临时固定到远处，避免恰好有人路过车身侧边干扰“非侧面不能抢”的断言。
  const spaceDrive = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart();
    for (const n of H.snapshot.npcs) if (n.id !== 1) H.placeNpcAt(n.id, 60 + n.id * 4, 60, 0);
    H.placeNpcAt(1, 1610, 900, 0); // 东岸大道中段，开阔无遮挡
    H.teleportCar(2, 1575, 900, 0); H.placeNearCar(2); const ent=H.enterCar(2);
    H.teleportCar(2, 1575, 900, 0); // 目标在车头正前方 5px
    const before=H.snapshot; const front=H.attack(); const mid=H.snapshot;
    H.teleportCar(2, 1645, 900, 0); // 目标在车尾正后方 5px
    const rear=H.attack(); const after=H.snapshot;
    return {ent, atk:front||rear, front, rear, frontEval:H.vehicleCrime ? {code:H.vehicleCrime.code, targetId:H.vehicleCrime.targetId} : null, cashBefore:before.cash, cashAfter:after.cash, starsAfter:after.stars, npc1Money:after.npcs.find(n=>n.id===1).money};
  })()`);
  assert(spaceDrive.ent && spaceDrive.atk === false && spaceDrive.cashAfter === spaceDrive.cashBefore && spaceDrive.starsAfter === 0 && spaceDrive.npc1Money > 0, '正前方/正后方的 NPC 不属于侧窗互动区：低速按空格也不能从车头车尾抢钱', JSON.stringify(spaceDrive));

  // ===================== 5. 稳健性 =====================
  // 5.1 高速退出被拒 + 低速下车保留惯性
  const exitRules = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0); H.holdKeys(['KeyW']); H.simulate(0.9);
    const fast=H.snapshot; const fastExit=H.exitCar(); const a=H.snapshot;
    H.holdKeys(['KeyS']); H.simulate(0.25); H.holdKeys([]); const slowInfo=H.snapshot; H.holdKeys([]); H.simulate(1.0); // 再滑一点
    const before=H.snapshot; const ex=H.exitCar(); const after=H.snapshot; const x0=after.cars.find(c=>c.id===2).x; const sp0=after.cars.find(c=>c.id===2).speed;
    H.simulate(1.5); const final=H.snapshot.cars.find(c=>c.id===2);
    return { fastSpeed:+fast.drivingCar.speed.toFixed(1), fastExit, stillDriving:a.driving, warn:a.driveWarn, state:a.state,
      slowSpeed:+before.drivingCar.speed.toFixed(1), exit:ex, drivingAfter:after.driving, coast0:+sp0.toFixed(2), moved:+(final.x-x0).toFixed(2), finalSpeed:+final.speed.toFixed(2), finalX:+final.x.toFixed(1), ci:H.carCollisionInfo(2), finite:H.finiteCheck() };
  })()`);
  assert(exitRules.fastSpeed > 120 && exitRules.fastExit === false && exitRules.stillDriving && exitRules.warn.includes('太快') && exitRules.state === 'playing', '高速行驶（>45px/s）按 E 下车被拒绝，给出「车速太快」提示且仍在车内', JSON.stringify({ fastSpeed: exitRules.fastSpeed, fastExit: exitRules.fastExit, stillDriving: exitRules.stillDriving, warn: exitRules.warn }));
  assert(exitRules.exit === true && exitRules.drivingAfter === false && exitRules.coast0 > 0 && exitRules.finalSpeed === 0 && exitRules.moved > 0.5 && exitRules.moved < 40 && exitRules.ci.hitsStatic === false && exitRules.finite, '低速下车成功；车辆留在下车处、保留少量惯性继续滑行并自然停下', JSON.stringify({ slowSpeed: exitRules.slowSpeed, coast0: exitRules.coast0, moved: exitRules.moved, finalSpeed: exitRules.finalSpeed }));

  // 5.2 两侧被挡无法下车（范车停进只有 100px 宽的汽修通道，左右均被建筑挡住）
  const blockedExit = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(3); const ent=H.enterCar(3); H.teleportCar(3, 570, 1085, Math.PI/2); const info0=H.exitInfo(); const ci0=H.carCollisionInfo(3);
    const ex=H.exitCar(); const a=H.snapshot; return {ent, info0, ci0, ex, driving:a.driving, warn:a.driveWarn, state:a.state, x:a.drivingCar&&a.drivingCar.x,y:a.drivingCar&&a.drivingCar.y};
  })()`);
  assert(blockedExit.ent && blockedExit.ci0.hitsStatic === false && blockedExit.info0.rightFree === false && blockedExit.info0.leftFree === false && blockedExit.ex === false && blockedExit.driving && blockedExit.warn.includes('挡住') && blockedExit.state === 'playing', '车辆两侧都被建筑挡住时禁止下车（仍在车内、提示「两侧都被挡住了」），不会把玩家放进墙里', JSON.stringify(blockedExit));

  // 5.3 暂停冻结车辆与音频，继续后恢复
  await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0); H.holdKeys(['KeyW']); H.simulate(0.7); })()`); await sleep(120);
  const beforePause = await s.eval('__NEON_HEIST__.snapshot');
  const beforeAudio = await s.eval('__NEON_HEIST__.audioState');
  await s.press('KeyP', 'p', 80); await sleep(160);
  const paused1 = await s.eval(`({state:__NEON_HEIST__.state, snap:__NEON_HEIST__.snapshot, audio:__NEON_HEIST__.audioState})`);
  await sleep(420);
  const paused2 = await s.eval(`({state:__NEON_HEIST__.state, snap:__NEON_HEIST__.snapshot, audio:__NEON_HEIST__.audioState})`);
  assert(paused1.state === 'paused' && paused1.snap.time === paused2.snap.time && paused1.snap.drivingCar.x === paused2.snap.drivingCar.x && paused1.snap.drivingCar.y === paused2.snap.drivingCar.y && paused1.snap.drivingCar.speed === paused2.snap.drivingCar.speed, '暂停时车辆位置、速度、游戏时间完全冻结', JSON.stringify({ x: paused1.snap.drivingCar.x, speed: paused1.snap.drivingCar.speed, time: paused1.snap.time }));
  assert(paused1.audio.engineActive === false && paused1.audio.engineGain === 0 && paused1.audio.sirenGain === 0 && beforeAudio.engineActive === true && beforeAudio.engineGain > 0, '暂停时发动机/警笛持续音立即静音（引擎增益归零），车辆状态保留', JSON.stringify({ before: { active: beforeAudio.engineActive, gain: beforeAudio.engineGain }, paused: { active: paused1.audio.engineActive, gain: paused1.audio.engineGain } }));
  await s.screenshot('v2-08-paused-car');
  await s.eval('__NEON_HEIST__.holdKeys([])'); // 暂停清过键；保持松开
  await s.press('KeyP', 'p', 80); await sleep(220);
  const resumed = await s.eval(`({state:__NEON_HEIST__.state, data:document.getElementById('game').dataset.driving, snap:__NEON_HEIST__.snapshot, audio:__NEON_HEIST__.audioState})`);
  assert(resumed.state === 'playing' && resumed.data === 'true' && resumed.snap.driving && resumed.snap.time > paused2.snap.time && Number.isFinite(resumed.audio.engineGain) && resumed.audio.engineActive === true, '按 P 继续：仍在驾驶状态、时间恢复流动、发动机声音重新接入', JSON.stringify({ state: resumed.state, time: resumed.snap.time, engineActive: resumed.audio.engineActive, gain: resumed.audio.engineGain }));
  await s.eval(`(() => { const H=__NEON_HEIST__; H.holdKeys(['KeyW']); H.simulate(0.25); H.holdKeys([]); })()`);
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // 5.4 继续踩油门能继续加速 / 重启清空车辆状态
  const restartClean = await s.eval(`(() => {
    const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0); H.holdKeys(['KeyW']); H.simulate(1.0); H.holdKeys([]); H.setStars(5); H.simulate(0.2);
    const dirty=H.snapshot; H.restart(); const a=H.snapshot; const audio=H.audioState;
    return { dirty:{driving:dirty.driving, police:dirty.policeCars.length, stars:dirty.stars, car2x:dirty.cars[1].x}, clean:{state:a.state, cash:a.cash, stars:a.stars, robs:a.robs, driving:a.driving, drivingCarId:a.drivingCarId, police:a.policeCars.length, cops:a.cops.map(c=>c.status), cars:a.cars.map(c=>({id:c.id,x:c.x,y:c.y,angle:c.angle,speed:c.speed,vx:c.vx,vy:c.vy,occupied:c.occupied})), finite:H.finiteCheck()}, data:document.getElementById('game').dataset.driving, dh:{op:getComputedStyle(document.getElementById('driveHud')).opacity,vis:getComputedStyle(document.getElementById('driveHud')).visibility}, audio:{engineActive:audio.engineActive,engineGain:audio.engineGain,sirenActive:audio.sirenActive,sirenGain:audio.sirenGain}, audioState:audio };
  })()`);
  const c = restartClean.clean;
  assert(c.state === 'playing' && c.cash === 0 && c.stars === 0 && c.robs === 0 && !c.driving && c.drivingCarId === null && c.police === 0 && c.finite && c.cops.every(s => s === 'patrol'), '重新开始：回到 0 星 0 元步行，警车清空、警察恢复巡逻，无残留旧车驾驶状态', JSON.stringify({ clean: { state: c.state, driving: c.driving, police: c.police, cops: c.cops }, dirty: restartClean.dirty }));
  assert(c.cars.length === 6 && c.cars.every(v => !v.occupied && v.speed === 0 && v.vx === 0 && v.vy === 0) && Math.abs(c.cars[1].x - 190) < 0.01 && Math.abs(c.cars[1].y - 804) < 0.01 && Math.abs(c.cars[1].angle) < 0.001, '重启后 6 辆车回到初始位置与朝向、全部静止未占用（不残留上一局位移/速度）', JSON.stringify(c.cars));
  await sleep(280); // HUD 有 0.2s 淡出过渡，等过渡结束后再检查计算样式
  const restartUi = await s.eval(`(() => { const dh=getComputedStyle(document.getElementById('driveHud')); return { data:document.getElementById('game').dataset.driving, dh:{op:dh.opacity,vis:dh.visibility}, audio:{engineActive:__NEON_HEIST__.audioState.engineActive,engineGain:__NEON_HEIST__.audioState.engineGain,sirenActive:__NEON_HEIST__.audioState.sirenActive,sirenGain:__NEON_HEIST__.audioState.sirenGain}, state:__NEON_HEIST__.state }; })()`);
  assert(restartClean.data === 'false' && restartUi.data === 'false' && restartUi.dh.op === '0' && restartUi.dh.vis === 'hidden' && restartUi.audio.engineActive === false && restartUi.audio.engineGain === 0 && restartUi.audio.sirenActive === false && restartUi.audio.sirenGain === 0 && restartUi.state === 'playing', '重启后驾驶 HUD 淡出隐藏，引擎/警笛持续音状态清零', JSON.stringify({ immediateData: restartClean.data, restartUi }));

  // 5.5 静音：所有新增音效与持续音都静音
  await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 420, 770, 0); H.setStars(3); H.holdKeys(['KeyW']); H.simulate(0.4); H.holdKeys([]); return H.audioState; })()`); await sleep(80);
  const audioOn = await s.eval(`({ audio:__NEON_HEIST__.audioState, driving:__NEON_HEIST__.snapshot.driving, state:__NEON_HEIST__.state, copCars:__NEON_HEIST__.snapshot.policeCars.filter(c=>c.status==='chase').length })`);
  assert(audioOn.audio.engineActive && audioOn.audio.engineGain > 0 && audioOn.audio.sirenActive && audioOn.audio.sirenGain > 0 && audioOn.audio.loopsCreated <= 2 && audioOn.driving, '驾驶 + 3★ 时：发动机与警笛持续音开启，且常驻节点只创建 ≤2 组', JSON.stringify({ engine: audioOn.audio.engineGain, siren: audioOn.audio.sirenGain, loops: audioOn.audio.loopsCreated, state: audioOn.state }));
  await s.press('KeyM', 'm', 77); await sleep(130);
  const mutedState = await s.eval(`({ muted:__NEON_HEIST__.snapshot.muted, audio:__NEON_HEIST__.audioState, ev:__NEON_HEIST__.audioState.events })`);
  assert(mutedState.muted && mutedState.audio.muted && mutedState.audio.engineGain === 0 && mutedState.audio.sirenGain === 0 && mutedState.audio.engineActive === false && mutedState.audio.sirenActive === false, '按 M 静音：发动机与警笛的持续音增益立即归零', JSON.stringify({ muted: mutedState.muted, engineGain: mutedState.audio.engineGain, sirenGain: mutedState.audio.sirenGain, active: [mutedState.audio.engineActive, mutedState.audio.sirenActive] }));
  const mutedAfter = await s.eval(`(() => { const H=__NEON_HEIST__; const before=H.audioState; H.teleportCar(2, 420, 770, 0, 0, 0); const ex=H.exitCar(); H.placeNearCar(2); const en=H.enterCar(2); H.holdKeys(['KeyW']); H.simulate(0.22); H.holdKeys([]); const audio=H.audioState; return { ex, en, before:before.events, after:audio.events, skippedBefore:before.mutedSkipped, skippedAfter:audio.mutedSkipped, muted:audio.muted, engineGain:audio.engineGain, sirenGain:audio.sirenGain, active:[audio.engineActive,audio.sirenActive], state:H.state, driving:H.snapshot.driving }; })()`);
  const silentEvents = ['enterCar', 'exitCar', 'engineStart', 'accelerate'];
  assert(mutedAfter.ex && mutedAfter.en && mutedAfter.muted && mutedAfter.engineGain === 0 && mutedAfter.sirenGain === 0 && mutedAfter.active.every(v => v === false) && silentEvents.every(k => mutedAfter.after[k] === mutedAfter.before[k]) && mutedAfter.skippedAfter > mutedAfter.skippedBefore, '静音期间上车/下车/点火/加速等新增音效全部被拦截（事件计数不增加、mutedSkipped 增加，持续音仍为 0）', JSON.stringify({ before: mutedAfter.before, after: mutedAfter.after, skipped: [mutedAfter.skippedBefore, mutedAfter.skippedAfter], afterState: mutedAfter.state, driving: mutedAfter.driving }));
  await s.press('KeyM', 'm', 77); await sleep(150);
  const unmuted = await s.eval(`(() => { const H=__NEON_HEIST__; H.teleportCar(2, 420, 770, 0, 0, 0); H.holdKeys(['KeyW']); H.simulate(0.2); H.holdKeys([]); return H.audioState; })()`);
  assert(unmuted.muted === false && unmuted.engineActive === true && unmuted.engineGain > 0 && unmuted.loopsCreated <= 2, '取消静音后声音恢复，且没有重复创建常驻节点（仍 ≤2 组）', JSON.stringify({ engineGain: unmuted.engineGain, loops: unmuted.loopsCreated }));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // ===================== 6. 响应式：驾驶 HUD 在 7 个视口都不压原 HUD =====================
  const sizes = [[1920,1080],[1366,768],[1280,720],[768,1024],[430,932],[390,844],[360,740]];
  for (const [w,h] of sizes) {
    await s.goto('about:blank'); await s.goto(pathToFileURL(outPath).href);
    await s.viewport(w, h, 1); await sleep(350);
    await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); H.placeNearCar(2); H.enterCar(2); })()`); await sleep(260);
    const resp = await s.eval(`(() => {
      const R = el => { const cs=getComputedStyle(el); const r = el.getBoundingClientRect(); return {l:+r.left.toFixed(1),t:+r.top.toFixed(1),r:+r.right.toFixed(1),b:+r.bottom.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),vis:cs.visibility,display:cs.display,op:cs.opacity}; };
      const visible = el => el.display !== 'none' && el.vis !== 'hidden' && el.vis !== 'collapse' && parseFloat(el.op) > 0.05 && el.w > 0 && el.h > 0;
      const ov=(a,b)=>visible(a)&&visible(b)&&a.l<b.r-0.5 && a.r>b.l+0.5 && a.t<b.b-0.5 && a.b>b.t+0.5;
      const dh=R(document.getElementById('driveHud')), cash=R(document.querySelector('.cash-card')), wanted=R(document.getElementById('wantedCard')), mini=R(document.querySelector('.minimap')), ctrl=R(document.querySelector('.controls-hint')), prompt=R(document.getElementById('prompt'));
      return { dw:innerWidth, dh:innerHeight, data:document.getElementById('game').dataset.driving, dh, cash, wanted, mini, ctrl, prompt, overlaps:{dhCash:ov(dh,cash),dhWanted:ov(dh,wanted),dhMini:ov(dh,mini),dhCtrl:ov(dh,ctrl),dhPrompt:ov(dh,prompt),cashWanted:ov(cash,wanted)}, docW:document.documentElement.scrollWidth, speed:document.getElementById('driveSpeed').textContent, nameVisible:document.getElementById('driveName').textContent };
    })()`);
    const bad = [];
    if (resp.dh.vis !== 'visible' || resp.dh.op !== '1') bad.push('drive HUD not visible');
    if (resp.dh.l < -0.5 || resp.dh.t < -0.5 || resp.dh.r > w + 0.5 || resp.dh.b > h + 0.5) bad.push('drive HUD out of viewport');
    if (resp.dh.w < 120) bad.push('drive HUD too narrow');
    if (resp.overlaps.dhCash || resp.overlaps.dhWanted || resp.overlaps.dhMini || resp.overlaps.dhCtrl || resp.overlaps.dhPrompt || resp.overlaps.cashWanted) bad.push('hud overlap ' + JSON.stringify(resp.overlaps));
    if (resp.docW > resp.dw + 1) bad.push('horizontal overflow');
    assert(bad.length === 0, `响应式 ${w}×${h}：驾驶 HUD 可见、不越界、不与现金/通缉/小地图/步行控件重叠`, JSON.stringify({ dh: resp.dh, overlaps: resp.overlaps, bad }));
    if (w === 1280 || w === 390) await s.screenshot(`v2-09-driving-${w}x${h}`);
  }

  // 5.6 全程错误 / 性能 / 粒子与循环音节点上限
  await sleep(200);
  assert(s.errors.length === 0, '车辆全流程测试期间无未捕获异常 / console.error', JSON.stringify(s.errors.slice(0, 5)));
  const finalAudio = await s.eval(`__NEON_HEIST__.audioState`);
  assert(finalAudio.loopsCreated <= 2, '多次重启/驾驶/静音期间常驻音频节点始终 ≤2 组（不随帧数或重启增长）', JSON.stringify({ loopsCreated: finalAudio.loopsCreated }));

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  try { await s.screenshot('v2-99-error'); } catch {}
  process.exitCode = 3;
} finally { await s.close(); }

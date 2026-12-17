// 《霓虹追缉》3.1 Vehicle Experience · Milestone B 车窗抢劫手感专项测试
// 覆盖：定值 90px/s（≈32.4 km/h）与侧向伸手 64px；停/走左右车窗；>=上限与高速掠过；
// 侧距对称/前后边界不放宽；三车型侧窗；隔车/隔建筑；空钱包/补钱冷却/再次可抢；
// HUD 的 km/h 限速提示、可抢高亮、目标离开后即时恢复。真实键鼠自然游玩见 test-natural-play.mjs。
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
const s = await launch({ width: 1440, height: 900, port: 9365, name: 'vehicle-feel' });
const readHud = async (waitMs = 85) => {
  await sleep(waitMs);
  return s.eval(`({ text:document.getElementById('driveInteract').textContent, cls:document.getElementById('driveHud').className })`);
};
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(500);
  await s.eval(`(() => {
    const H = window.__NEON_HEIST__;
    window.__T31 = {
      isolate(keep, x, y, angle = 0) { for (const n of H.snapshot.npcs) { if (n.id === keep) H.placeNpcAt(n.id, x, y, angle); else H.placeNpcAt(n.id, 900 + (n.id % 6) * 24, 80 + Math.floor(n.id / 6) * 24, 0); } },
      drive(carId, x, y, angle, vx = 0, vy = 0) { H.placeNearCar(carId); const ok = H.enterCar(carId); H.teleportCar(carId, x, y, angle, vx, vy); return ok; },
    };
  })()`);

  // 1) 定值、版本号、开始指南、驾驶 HUD 空闲态
  const cfg = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.start(); H.restart(); T.isolate(1,300,300); T.drive(2,770,770,0); H.simulate(0.02); return { limit:H.vehicleCrime.speedLimit, speedInfo:H.vehicleSpeed, guide:document.querySelector('.guide').textContent.replace(/\\s+/g,' '), footer:document.querySelector('.start-footer').textContent, kicker:document.querySelector('.kicker').textContent }; })()`);
  const idleHud = await readHud();
  assert(cfg.limit === 90 && cfg.speedInfo.robberySpeedLimit === 90 && cfg.kicker.includes('3.1'), '3.1 手感定值：车窗抢劫上限 90px/s（≈32.4 km/h），界面版本号 3.1', JSON.stringify({ limit: cfg.limit, info: cfg.speedInfo.robberySpeedLimit, kicker: cfg.kicker }));
  assert(cfg.guide.includes('32 km/h') && cfg.guide.includes('车窗抢劫') && cfg.footer.includes('3.1'), '开始指南同步说明新的约 32 km/h 车窗抢劫门槛', JSON.stringify({ guide: cfg.guide.includes('32 km/h'), footer: cfg.footer.trim() }));
  assert(idleHud.text.includes('附近没有可互动目标') && idleHud.text.includes('32 km/h') && !idleHud.cls.includes('is-crime-bad'), '驾驶 HUD 空闲态：提示靠近路人侧面并标出 32 km/h 可抢上限，不误亮超速警告', JSON.stringify(idleHud));

  // 2) 完全停车：右侧 / 左侧都能抢；HUD 高亮与成功反馈及时
  const stopped = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const out={};
    H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0); H.simulate(0.02); out.rightEv=H.vehicleCrime; out.rightRes=H.simulateCarRobbery(); out.rightCash=H.snapshot.cash; out.rightSpeed=H.snapshot.lastCarRob.speed; out.rightHud=T31_DOM();
    H.restart(); T.isolate(1,770,720); T.drive(2,770,770,0); H.simulate(0.02); out.leftEv=H.vehicleCrime; out.leftRes=H.simulateCarRobbery(); out.leftCash=H.snapshot.cash; out.leftSide=H.snapshot.lastCarRob.side;
    return out; })()`.replace('T31_DOM()', 'undefined'));
  assert(stopped.rightEv.canRob && stopped.rightEv.side === 1 && stopped.rightRes.success && stopped.rightCash > 0 && stopped.rightSpeed === 0, '完全停车 + 目标在右侧车窗位：可抢并成功得手（速度 0）', JSON.stringify({ ev: { code: stopped.rightEv.code, side: stopped.rightEv.side, speed: stopped.rightEv.speed }, ok: stopped.rightRes.success }));
  assert(stopped.leftEv.canRob && stopped.leftEv.side === -1 && stopped.leftRes.success && stopped.leftCash > 0 && stopped.leftSide === -1, '完全停车 + 目标在左侧车窗位：同样可抢并成功得手（左右一致）', JSON.stringify({ ev: { code: stopped.leftEv.code, side: stopped.leftEv.side, speed: stopped.leftEv.speed }, ok: stopped.leftRes.success }));
  // 可抢目标出现 → HUD
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0); H.simulate(0.02); })()`);
  const readyHud = await readHud();
  assert(readyHud.text.includes('可以抢') && readyHud.text.includes('按 空格 车窗抢劫') && readyHud.text.includes('目标 $') && readyHud.cls.includes('is-crime') && !readyHud.cls.includes('is-crime-bad'), '目标进入侧窗且车速合格：HUD 显示「可以抢！按 空格 车窗抢劫 · 目标 $金额」并金色高亮', JSON.stringify(readyHud));
  // 按空格 → 成功反馈（这里用真实 CDP 空格键）
  const preMoney = await s.eval(`__NEON_HEIST__.snapshot.npcs.find(n=>n.id===1).money`);
  await s.press('Space', ' ', 32, 28); await sleep(110);
  const successHud = await readHud(0);
  const afterSuccess = await s.eval(`(() => { const a=__NEON_HEIST__.snapshot; return { cash:a.cash, stars:a.stars, carRobs:a.carRobs, state:a.state }; })()`);
  assert(successHud.text.includes('得手 +$' + preMoney) && successHud.text.includes('通缉 +1★') && successHud.cls.includes('is-crime-ok') && afterSuccess.cash === preMoney && afterSuccess.stars === 1 && afterSuccess.carRobs === 1 && afterSuccess.state === 'playing', '真实按空格得手：HUD 即时切到绿色成功态「得手 +$金额 · 通缉 +1★」，现金/通缉同步', JSON.stringify({ hud: successHud, after: afterSuccess }));

  // 3) 低速行驶中：左右两侧都能抢，且车没有停
  const moving = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const out={};
    H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0,72,0); out.rEv=H.vehicleCrime; out.rRes=H.simulateCarRobbery(); out.rAfter=H.snapshot;
    H.restart(); T.isolate(1,770,720); T.drive(2,770,770,0,72,0); out.lEv=H.vehicleCrime; out.lRes=H.simulateCarRobbery(); out.lAfter=H.snapshot;
    return { rEv:out.rEv, rRes:out.rRes, rSpeed:out.rRes.speed, rDriving:out.rAfter.driving, rCash:out.rAfter.cash, rStars:out.rAfter.stars, lEv:out.lEv, lRes:out.lRes, lSpeed:out.lRes.speed, lDriving:out.lAfter.driving, lCash:out.lAfter.cash, lStars:out.lAfter.stars }; })()`);
  assert(moving.rEv.canRob && moving.rEv.lowSpeed && moving.rEv.side === 1 && moving.rRes.success && moving.rSpeed > 60 && moving.rSpeed <= 90 && moving.rDriving && moving.rCash > 0 && moving.rStars === 1, '低速行驶中（右侧车窗，约 72px/s ≈ 26 km/h）：不必停车也能成功抢钱、+1★，仍在驾驶座', JSON.stringify({ ok: moving.rRes.success, speed: moving.rSpeed, cash: moving.rCash, stars: moving.rStars }));
  assert(moving.lEv.canRob && moving.lEv.side === -1 && moving.lRes.success && moving.lSpeed > 60 && moving.lSpeed <= 90 && moving.lDriving && moving.lCash > 0 && moving.lStars === 1, '低速行驶中（左侧车窗，约 72px/s）：同样可成功抢钱、+1★', JSON.stringify({ ok: moving.lRes.success, speed: moving.lSpeed, side: moving.lRes.side }));

  // 4) 速度边界：90 可抢、90.2 不可抢；车速太快时明确给出 km/h 减速提示
  const edge = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const out={};
    H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0,90,0); out.at=H.vehicleCrime; out.atRes=H.simulateCarRobbery(); out.atCash=H.snapshot.cash; out.atStars=H.snapshot.stars;
    H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0,90.2,0); out.over=H.vehicleCrime; out.overRes=H.simulateCarRobbery(); out.overCash=H.snapshot.cash; out.overStars=H.snapshot.stars; out.overMoney=H.snapshot.npcs.find(n=>n.id===1).money;
    H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0,125,0); out.fastEv=H.vehicleCrime; return out; })()`);
  const fastHud = await readHud();
  const fastResult = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const pre=H.snapshot; const ev=H.vehicleCrime; const r=H.simulateCarRobbery(); const a=H.snapshot; return { ev, r, cash:a.cash, stars:a.stars, carRobs:a.carRobs, npcMoney:a.npcs.find(n=>n.id===1).money, preMoney:pre.npcs.find(n=>n.id===1).money, state:a.state }; })()`);
  const fastHudAfter = await readHud();
  assert(edge.at.lowSpeed && edge.at.canRob && edge.atRes.success && edge.atCash > 0 && edge.atStars === 1, '速度正好 90px/s（约 32.4 km/h，上限含等于）：可以实施车窗抢劫', JSON.stringify({ speed: edge.at.speed, speedLimit: edge.at.speedLimit, ok: edge.atRes.success }));
  assert(!edge.over.lowSpeed && !edge.over.canRob && edge.over.code === 'too_fast' && edge.over.targetId === 1 && edge.over.speedLimit === 90 && edge.overRes.success === false && edge.overRes.reason === 'too_fast' && edge.overCash === 0 && edge.overStars === 0 && edge.overMoney > 0, '90.2px/s 刚超过上限：判定 too_fast，目标保留供减速提示但不能抢、不发钱不加星、钱包不变', JSON.stringify({ over: { speed: edge.over.speed, code: edge.over.code, limit: edge.over.speedLimit, ok: edge.overRes.success, cash: edge.overCash } }));
  assert(edge.fastEv.speed > 100 && edge.fastEv.speedLimit === 90 && !edge.fastEv.lowSpeed && !edge.fastEv.canRob && edge.fastEv.code === 'too_fast' && edge.fastEv.targetId === 1, '超过上限时即使目标就在侧窗内：保留目标但 canRob=false / too_fast，供 HUD 显示减速提示', JSON.stringify({ ev: { speed: edge.fastEv.speed, lowSpeed: edge.fastEv.lowSpeed, code: edge.fastEv.code, targetId: edge.fastEv.targetId } }));
  assert(fastHud.text.includes('车速太快') && /\d+ km\/h/.test(fastHud.text) && fastHud.text.includes('减速到 32 km/h 以下再抢') && fastHud.cls.includes('is-crime-bad'), '高速靠近侧窗目标：HUD 红色警告「车速太快（当前 km/h）· 减速到 32 km/h 以下再抢」', JSON.stringify(fastHud));
  assert(fastResult.r.attempted && fastResult.r.success === false && fastResult.r.reason === 'too_fast' && fastResult.r.targetId === 1 && fastResult.r.speed > 100 && fastResult.cash === 0 && fastResult.stars === 0 && fastResult.carRobs === 0 && fastResult.npcMoney === fastResult.preMoney && fastResult.state === 'playing', '高速按空格：失败 too_fast，不扣路人钱包、不发钱/不加星/不记车内得手', JSON.stringify({ res: fastResult.r, cash: fastResult.cash, npcMoney: fastResult.npcMoney }));
  assert(fastHudAfter.text.includes('车速太快') && fastHudAfter.text.includes('32 km/h') && fastHudAfter.cls.includes('is-crime-bad'), '高速按空格后的临时失败反馈仍为红色并明确写出 32 km/h 上限', JSON.stringify(fastHudAfter));

  // 5) 高速掠过：车保持高速从路边目标旁开过，期间反复尝试也绝不抢到钱
  const flyby = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,770,820); T.drive(2,670,770,0,160,0); H.holdKeys(['KeyW']);
    let attempts=0, rejects=0, ticksWithTargetInWindow=0, everCanRob=false;
    for(let i=0;i<72;i++){
      H.simulate(1/60); const ev=H.vehicleCrime; const a=H.snapshot; if(ev.targetId===1){ticksWithTargetInWindow++; if(ev.canRob||ev.lowSpeed) everCanRob=true;}
      if(ev.targetId===1 && a.attackCd<=0){ attempts++; const r=H.simulateCarRobbery(); if(r.success) rejects=-999; else if(r.reason==='too_fast') rejects++; }
      if(a.drivingCar.x>905) break;
    }
    H.holdKeys([]); const a=H.snapshot; return { attempts, rejects, ticksWithTargetInWindow, everCanRob, cash:a.cash, stars:a.stars, carRobs:a.carRobs, npcMoney:a.npcs.find(n=>n.id===1).money, endX:+a.drivingCar.x.toFixed(1), endSpeed:+a.drivingCar.speed.toFixed(1), finite:H.finiteCheck() }; })()`);
  assert(flyby.ticksWithTargetInWindow > 0 && flyby.attempts > 0 && flyby.rejects === flyby.attempts && !flyby.everCanRob && flyby.cash === 0 && flyby.stars === 0 && flyby.carRobs === 0 && flyby.npcMoney > 0 && flyby.finite, '高速掠过（≈160–260px/s，约 58–94 km/h 持续开过侧窗）：目标确实经过窗口，但全程不能抢，反复按空格均 too_fast，未抢到钱/星/得手数', JSON.stringify(flyby));

  // 6) 侧距 64px 边界：左右对称；前后不乱扩（车长容差仍为 +10px）；van 同样成立
  const reach = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const out={};
    H.restart(); T.isolate(1,770,849); T.drive(2,770,770,0); H.simulate(0.02); out.rightEdge=H.vehicleCrime;
    H.restart(); T.isolate(1,770,849.5); T.drive(2,770,770,0); H.simulate(0.02); out.rightOver=H.vehicleCrime; out.rightOverRes=H.simulateCarRobbery(); out.rightOverCash=H.snapshot.cash;
    H.restart(); T.isolate(1,770,691); T.drive(2,770,770,0); H.simulate(0.02); out.leftEdge=H.vehicleCrime;
    H.restart(); T.isolate(1,770,690.5); T.drive(2,770,770,0); H.simulate(0.02); out.leftOver=H.vehicleCrime;
    H.restart(); T.isolate(1,810,800); T.drive(2,770,770,0); H.simulate(0.02); out.frontEdge=H.vehicleCrime;
    H.restart(); T.isolate(1,810.5,800); T.drive(2,770,770,0); H.simulate(0.02); out.frontOver=H.vehicleCrime;
    H.restart(); T.isolate(1,730,800); T.drive(2,770,770,0); H.simulate(0.02); out.rearEdge=H.vehicleCrime;
    H.restart(); T.isolate(1,729.5,800); T.drive(2,770,770,0); H.simulate(0.02); out.rearOver=H.vehicleCrime;
    H.restart(); T.isolate(1,770,852); T.drive(3,770,770,0); H.simulate(0.02); out.vanEdge=H.vehicleCrime;
    H.restart(); T.isolate(1,770,852.5); T.drive(3,770,770,0); H.simulate(0.02); out.vanOver=H.vehicleCrime;
    return out; })()`);
  assert(reach.rightEdge.canRob && reach.rightEdge.targetId === 1 && Math.abs(reach.rightEdge.targetLocal.ly - 79) < 0.2 && !reach.rightOver.canRob && reach.rightOver.code === 'no_target' && reach.rightOverRes.success === false && reach.rightOverCash === 0, '跑车右侧窗距离：local ly=+79（半宽15+伸手64）可抢；+79.5 超出 → no_target 不能抢', JSON.stringify({ edge: reach.rightEdge.targetLocal, over: { code: reach.rightOver.code, near: reach.rightOver.near }, cash: reach.rightOverCash }));
  assert(reach.leftEdge.canRob && reach.leftEdge.side === -1 && Math.abs(reach.leftEdge.targetLocal.ly + 79) < 0.2 && !reach.leftOver.canRob && reach.leftOver.code === 'no_target', '跑车左侧窗距离与右侧完全对称：local ly=-79 可抢；-79.5 超出 → no_target', JSON.stringify({ edge: reach.leftEdge.targetLocal, side: reach.leftEdge.side, over: reach.leftOver.code }));
  assert(reach.frontEdge.canRob && Math.abs(reach.frontEdge.targetLocal.lx - 40) < 0.2 && !reach.frontOver.canRob && reach.frontOver.code === 'no_target' && reach.rearEdge.canRob && Math.abs(reach.rearEdge.targetLocal.lx + 40) < 0.2 && !reach.rearOver.canRob && reach.rearOver.code === 'no_target', '车头/车尾方向没有因伸手加大而异常扩张：沿车长最大仍为半长+10px=40（前+40 / 后-40 可，±40.5 不可）', JSON.stringify({ front: reach.frontEdge.targetLocal, frontOver: reach.frontOver.code, rear: reach.rearEdge.targetLocal, rearOver: reach.rearOver.code }));
  assert(reach.vanEdge.canRob && reach.vanEdge.side === 1 && Math.abs(reach.vanEdge.targetLocal.ly - 82) < 0.2 && reach.vanEdge.speedLimit === 90 && !reach.vanOver.canRob && reach.vanOver.code === 'no_target', '厢式车同样按半宽18+伸手64=82px 判定侧窗；82 可、82.5 超出 → no_target', JSON.stringify({ edge: reach.vanEdge.targetLocal, over: { code: reach.vanOver.code, near: reach.vanOver.near } }));

  // 7) 遮挡：隔着另一辆车不能抢；移开后恢复；隔建筑同样不能抢
  const blockCar = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0); H.teleportCar(1,770,805,0); H.simulate(0.02);
    const ev=H.vehicleCrime; const before={ cash:H.snapshot.cash, stars:H.snapshot.stars, money:H.snapshot.npcs.find(n=>n.id===1).money };
    return { ev, before }; })()`);
  const blockHud = await readHud();
  const blockPress = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; const r=H.simulateCarRobbery(); H.simulate(0.02); const a=H.snapshot; return { r, cash:a.cash, stars:a.stars, robs:a.robs, carRobs:a.carRobs, money:a.npcs.find(n=>n.id===1).money }; })()`);
  const blockHudAfter = await readHud();
  const cleared = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.teleportCar(1,300,300,0); H.simulate(0.4); const ev=H.vehicleCrime; const r=H.simulateCarRobbery(); return { ev, r, cash:H.snapshot.cash, stars:H.snapshot.stars }; })()`);
  assert(blockCar.ev.code === 'occluded' && blockCar.ev.targetId === null && !blockCar.ev.canRob && blockCar.ev.near.some(n => n.id === 1 && n.inSide && n.reason === 'occluded') && blockHud.text.includes('隔着障碍') && blockPress.r.attempted && blockPress.r.success === false && blockPress.r.reason === 'occluded' && blockHudAfter.text.includes('隔着墙或障碍') && blockPress.cash === 0 && blockPress.stars === 0 && blockPress.money === blockCar.before.money && blockPress.carRobs === 0, '隔着另一辆车：侧窗几何合格但判定 occluded，HUD 提示隔着障碍/隔着墙或障碍，按空格失败不加钱/星', JSON.stringify({ ev: { code: blockCar.ev.code, near: blockCar.ev.near, targetId: blockCar.ev.targetId }, initialHud: blockHud.text, res: blockPress.r.reason, failHud: blockHudAfter.text }));
  assert(cleared.ev.code === 'ready' && cleared.ev.canRob && cleared.r.success && cleared.cash > 0 && cleared.stars === 1, '阻挡车辆移开、动作冷却结束后视线恢复：同一目标立即可抢并得手（遮挡不是永久失效）', JSON.stringify({ ev: { code: cleared.ev.code, targetId: cleared.ev.targetId }, ok: cleared.r.success, cash: cleared.cash }));
  const blockBld = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,232,622); T.drive(2,299.2,622,Math.PI/2); H.simulate(0.02); const ev=H.vehicleCrime; const r=H.simulateCarRobbery(); return { ev, r, cash:H.snapshot.cash, money:H.snapshot.npcs.find(n=>n.id===1).money }; })()`);
  assert(blockBld.ev.code === 'occluded' && blockBld.ev.targetId === null && !blockBld.ev.canRob && blockBld.r.attempted && blockBld.r.success === false && blockBld.r.reason === 'occluded' && blockBld.cash === 0 && blockBld.money > 0, '隔着建筑（楼墙横在车与 NPC 之间）：仍判定 occluded，不能抢、不加钱', JSON.stringify({ ev: { code: blockBld.ev.code, near: blockBld.ev.near }, res: blockBld.r.reason, cash: blockBld.cash }));

  // 8) 反馈：高速但没目标时不误报超速；目标离开后即时恢复；空钱包/补钱冷却后可再抢
  const fastEmpty = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,300,300); T.drive(2,770,770,0,130,0); H.simulate(0.02); const ev=H.vehicleCrime; const r=H.simulateCarRobbery(); const a=H.snapshot; return { ev, r, cash:a.cash, stars:a.stars }; })()`);
  const fastEmptyHud = await readHud();
  assert(fastEmpty.ev.code === 'no_target' && fastEmpty.r.attempted && fastEmpty.r.success === false && fastEmpty.r.reason === 'no_target' && fastEmpty.cash === 0 && fastEmpty.stars === 0 && fastEmptyHud.text.includes('附近没有可下手的目标') && !fastEmptyHud.text.includes('太快'), '高速但侧窗没有任何路人时按空格：准确提示「附近没有可下手的目标」，不误报超速、不给钱/星', JSON.stringify({ ev: fastEmpty.ev.code, res: fastEmpty.r.reason, hud: fastEmptyHud.text }));

  const cycle1 = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0); H.simulate(0.02); const money=H.snapshot.npcs.find(n=>n.id===1).money; const r1=H.simulateCarRobbery(); const a=H.snapshot; return { money, r1, cash:a.cash, stars:a.stars, refill:a.npcs.find(n=>n.id===1).refill }; })()`);
  const okHud = await readHud();
  const cycle2 = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.simulate(0.4); const ev=H.vehicleCrime; const r=H.simulateCarRobbery(); const a=H.snapshot; return { ev, r, cash:a.cash, robs:a.robs, carRobs:a.carRobs }; })()`);
  const emptyHud = await readHud();
  const cycle3 = await s.eval(`(() => { const H=__NEON_HEIST__; const refill=H.snapshot.npcs.find(n=>n.id===1).refill; H.setStars(0); H.simulate(refill+0.6); const a=H.snapshot; const n=a.npcs.find(n=>n.id===1); return { refill, money:n.money, timer:n.refill, ev:H.vehicleCrime, state:a.state }; })()`);
  const refilledHud = await readHud();
  const cycle4 = await s.eval(`(() => { const H=__NEON_HEIST__; H.simulate(0.36); const r=H.simulateCarRobbery(); const a=H.snapshot; return { r, cash:a.cash, robs:a.robs, carRobs:a.carRobs, stars:a.stars, state:a.state }; })()`);
  assert(cycle1.r1.success && cycle1.r1.amount === cycle1.money && cycle1.cash === cycle1.money && cycle1.stars === 1 && cycle1.refill > 20 && okHud.text.includes('得手 +$' + cycle1.money) && okHud.cls.includes('is-crime-ok'), '首次得手：现金立刻等于目标钱包金额、通缉 +1★、进入 24~36s 补钱冷却，HUD 成功反馈即时', JSON.stringify({ ok: cycle1.r1.success, money: cycle1.money, refill: cycle1.refill, hud: okHud }));
  assert(cycle2.ev.code === 'empty' && cycle2.ev.targetId === null && !cycle2.ev.canRob && cycle2.r.success === false && cycle2.r.reason === 'empty' && cycle2.cash === cycle1.cash && cycle2.robs === 1 && cycle2.carRobs === 1 && emptyHud.text.includes('钱包已经空了'), '空钱包时：反馈「路人的钱包已经空了」，不发钱/不加星/不再计得手（不能重复领奖）', JSON.stringify({ code: cycle2.ev.code, res: cycle2.r.reason, hud: emptyHud.text }));
  assert(cycle3.money > 0 && cycle3.timer === 0 && cycle3.ev.code === 'ready' && cycle3.ev.canRob && cycle3.state === 'playing' && refilledHud.text.includes('可以抢') && refilledHud.cls.includes('is-crime'), '等待补钱冷却结束：路人钱包重新鼓起，同一侧窗重新出现可抢提示', JSON.stringify({ refill: cycle3.refill, money: cycle3.money, timer: cycle3.timer, code: cycle3.ev.code, hud: refilledHud }));
  assert(cycle4.r.success && cycle4.cash === cycle1.cash + cycle4.r.amount && cycle4.robs === 2 && cycle4.carRobs === 2 && cycle4.stars === 1 && cycle4.state === 'playing', '补钱后再次抢劫成功：金额/总得手/车内得手正常累加，通缉正常 +1★', JSON.stringify({ ok: cycle4.r.success, amount: cycle4.r.amount, cash: cycle4.cash, robs: cycle4.robs, carRobs: cycle4.carRobs, stars: cycle4.stars }));

  // 目标离开 -> 提示即时消失
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T31; H.restart(); T.isolate(1,770,820); T.drive(2,770,770,0); H.simulate(0.02); })()`);
  await sleep(80);
  const preLeave = await s.eval(`({ text:document.getElementById('driveInteract').textContent, cls:document.getElementById('driveHud').className })`);
  const left = await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNpcAt(1,300,300); H.simulate(0.02); return { ev:H.vehicleCrime }; })()`);
  const afterLeaveHud = await readHud();
  assert(preLeave.text.includes('可以抢') && left.ev.targetId === null && left.ev.code === 'no_target' && afterLeaveHud.text.includes('附近没有可互动目标') && !afterLeaveHud.cls.includes('is-crime-ok') && !afterLeaveHud.cls.includes('is-crime-bad'), '目标离开侧窗范围后的下一帧：可抢目标与提示即时消失，恢复普通空闲提示', JSON.stringify({ before: preLeave.text, after: { code: left.ev.code, hud: afterLeaveHud } }));

  // 9) 接口与稳定性
  const audit = await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); const names=['snapshot','city','validateCity','attack','simulate','teleportCar','enterCar','exitCar','vehicleCrime','vehicleSpeed','simulateCarRobbery','npcRobbed','placeNpcAt','releaseNpc','minimapIcons','carCollisionInfo']; return { missing:names.filter(k=>!(k in H)), state:H.state, finite:H.finiteCheck() }; })()`);
  assert(audit.missing.length === 0 && audit.state === 'playing' && audit.finite, '保留全部旧调试接口（含 3.0 Vehicle Crime），重开后状态正常、无 NaN/Infinity', JSON.stringify(audit));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);
  assert(s.errors.length === 0, '3.1 手感专项测试全程无未捕获异常 / console.error', JSON.stringify(s.errors.slice(0, 5)));

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  try { await s.screenshot('v31-feel-error'); } catch {}
  process.exitCode = 3;
} finally { await s.close(); }

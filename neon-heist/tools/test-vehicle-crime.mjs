// 《霓虹追缉》3.0+ 车辆犯罪互动（Vehicle Crime）自动化测试
// 覆盖：低速/车速过高、车窗侧位/距离/朝向、隔建筑遮挡、一次只抢一人、防重复领取、
// 共用奖励与通缉、路人惊慌、附近警员目击与警察响应、3★ 警车接入、步行↔驾驶切换、重开重置、调试接口。
// 3.1 说明：只更新了被 Vehicle Experience 明确调整的阈值/侧距边界（35→90 px/s 实测值、54→64px 实测值）与对应提示文案；
// 其余断言保持原要求（防重复、遮挡、共用结算、目击、警车接入等一条不删）。
// 使用真实 CDP 键盘事件（空格/E 等）+ window.__NEON_HEIST__ 调试摆位；不替代原 v1/v2 测试（请一起运行）。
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
const s = await launch({ width: 1440, height: 900, port: 9362, name: 'vehicle-crime' });
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(600);

  // 仅测试页内使用的摆位助手：把非测试 NPC 临时固定到北侧公园，避免其它路人意外进入侧窗
  await s.eval(`(() => {
    const H = window.__NEON_HEIST__;
    window.__T3 = {
      isolate(keep, x, y, angle = 0) {
        for (const n of H.snapshot.npcs) {
          if (n.id === keep) H.placeNpcAt(n.id, x, y, angle);
          else H.placeNpcAt(n.id, 900 + (n.id % 6) * 24, 80 + Math.floor(n.id / 6) * 24, 0);
        }
      },
      park(id, x, y, angle = 0) { H.placeNpcAt(id, x, y, angle); },
      drive(carId, x, y, angle, vx = 0, vy = 0) { H.placeNearCar(carId); const e = H.enterCar(carId); H.teleportCar(carId, x, y, angle, vx, vy); return e; },
      hud() { return { text: document.getElementById('driveInteract').textContent, cls: document.getElementById('driveHud').className, warn: document.getElementById('driveWarn').textContent, display: getComputedStyle(document.getElementById('driveHud')).visibility }; },
    };
  })()`);

  const info0 = await s.eval(`({ validate: __NEON_HEIST__.validateCity(), hasUI: !!document.getElementById('driveInteract'), guide: document.querySelector('.guide').textContent.replace(/\\s+/g,' '), errors: 0 })`);
  assert(info0.validate.length === 0, '3.0 基线自检：静态地图 / 车辆出生点 validateCity() 仍为空', JSON.stringify(info0.validate));
  assert(info0.hasUI && info0.guide.includes('车窗') && info0.guide.includes('空格'), '驾驶 HUD 交互行已存在；开始说明包含「空格 车窗抢劫」', JSON.stringify({ hasUI: info0.hasUI, guideCue: info0.guide.includes('车窗抢劫') }));

  // ===================== B. 车内抢劫基础 =====================
  // B1 停车靠右乘客侧：满足低速 + 车窗侧位 → 可抢，且复用原有奖励/通缉
  const b1 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820);
    const ent=T.drive(2, 770, 770, 0); H.simulate(0.02);
    const ev=H.vehicleCrime; const pre=H.snapshot; const n0=pre.npcs.find(n=>n.id===1); const hudReady=T.hud();
    const res=H.simulateCarRobbery(); H.simulate(0.45); // 等现金卡片滚动动画走完（车静止、NPC 被调试固定）
    const a=H.snapshot; const n1=a.npcs.find(n=>n.id===1); const hudDone=T.hud();
    return {ent,ev,pre:{cash:pre.cash,stars:pre.stars,robs:pre.robs,carRobs:pre.carRobs,money:n0.money},hudReady,res,a:{cash:a.cash,stars:a.stars,maxStars:a.maxStars,robs:a.robs,carRobs:a.carRobs,state:a.state,driving:a.driving,drivingCarId:a.drivingCarId},n1:{money:n1.money,refill:n1.refill,panic:n1.panic,bubble:n1.bubble,lastRobbedBy:n1.lastRobbedBy,lastRobbedAt:n1.lastRobbedAt},hudDone,last:H.npcRobbed(1),lastCarRob:a.lastCarRob,dom:{cash:document.getElementById('cashValue').textContent,robCount:document.getElementById('robCount').textContent,lit:document.querySelectorAll('.star.lit').length,wanted:document.getElementById('wantedText').textContent},finite:H.finiteCheck(),errs:0};
  })()`);
  assert(b1.ent && b1.ev.active && b1.ev.lowSpeed && b1.ev.canRob && b1.ev.code === 'ready' && b1.ev.targetId === 1 && b1.ev.side === 1 && Math.abs(b1.ev.targetLocal.ly - 50) < 0.2 && b1.ev.targetLocal.lx === 0 && b1.ev.speedLimit === 90, '停车低速（0≤90px/s 实测上限）且 NPC 在右侧车窗位（局部 ly=50）→ 判定可抢', JSON.stringify({ ent: b1.ent, ev: { speed: b1.ev.speed, limit: b1.ev.speedLimit, canRob: b1.ev.canRob, code: b1.ev.code, targetId: b1.ev.targetId, local: b1.ev.targetLocal } }));
  assert(b1.hudReady.text.includes('按 空格 车窗抢劫') && b1.hudReady.text.includes('$' + b1.pre.money) && b1.hudReady.cls.includes('is-crime') && !b1.hudReady.cls.includes('is-crime-bad'), 'HUD 实时提示「可以抢！按 空格 车窗抢劫 · 目标 $金额」并高亮车窗目标', JSON.stringify(b1.hudReady));
  assert(b1.res.success && b1.res.source === 'car' && b1.res.amount === b1.pre.money && b1.a.cash === b1.pre.cash + b1.pre.money && b1.a.robs === 1 && b1.a.carRobs === 1 && b1.a.stars === 1 && b1.a.maxStars === 1, '车内抢劫成功：金额进入原现金系统，得手数/车内得手数 +1，通缉 +1★', JSON.stringify({ res: { ok: b1.res.success, amount: b1.res.amount, starGained: b1.res.starGained }, after: b1.a }));
  assert(b1.n1.money === 0 && b1.n1.refill > 20 && b1.n1.lastRobbedBy === 'car' && b1.n1.panic > 1.2 && b1.n1.bubble > 0.3 && b1.last.robbed === true, '被抢 NPC：钱包清空、进入 24~36 秒冷却、惊慌快走并冒气泡，记录被抢来源 car（0.45s 后惊慌/气泡仍在衰减中）', JSON.stringify(b1.n1));
  assert(b1.hudDone.text.includes('得手 +$' + b1.pre.money) && b1.hudDone.text.includes('通缉 +1★') && b1.hudDone.cls.includes('is-crime-ok'), 'HUD 临时反馈显示得手金额、通缉 +1★ 与绿色成功态', JSON.stringify(b1.hudDone));
  assert(b1.dom.cash === b1.a.cash.toLocaleString('en-US') && b1.dom.robCount === '1' && b1.dom.lit === 1 && b1.dom.wanted.includes('3 名警员'), '现金卡片、得手计数、通缉星、通缉说明同步到原有 HUD', JSON.stringify(b1.dom));
  assert(b1.a.state === 'playing' && b1.a.driving && b1.a.drivingCarId === 2 && b1.lastCarRob && b1.lastCarRob.success && b1.finite, '得手后仍在驾驶座（状态正常、无 NaN）', JSON.stringify({ state: b1.a.state, driving: b1.a.driving, finite: b1.finite }));

  // B2 左侧车窗同样可用（方向相对车身）
  const b2 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 720); T.drive(2, 770, 770, 0); H.simulate(0.02);
    const ev=H.vehicleCrime; const pre=H.snapshot; const res=H.simulateCarRobbery(); const a=H.snapshot; return { ev, preMoney:pre.npcs.find(n=>n.id===1).money, res, cash:a.cash, carRobs:a.carRobs, stars:a.stars, state:a.state };
  })()`);
  assert(b2.ev.canRob && b2.ev.side === -1 && b2.ev.targetLocal.ly < 0 && b2.res.success && b2.res.side === -1 && b2.cash === b2.preMoney && b2.carRobs === 1 && b2.stars === 1, '左侧车窗位（局部 ly<0，side=-1）也能成功抢劫', JSON.stringify({ ev: { canRob: b2.ev.canRob, side: b2.ev.side, local: b2.ev.targetLocal }, res: { ok: b2.res.success, side: b2.res.side } }));

  // B3 车身朝向参与判定：车头朝北（-90°）时，右侧是世界坐标 +x（东）
  const b3 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 820, 770); T.drive(2, 770, 770, -Math.PI/2); H.simulate(0.02);
    const evEast=H.vehicleCrime; const res=H.simulateCarRobbery(); const mid=H.snapshot;
    // 重开再测「车头前方」同方向但世界坐标朝北的 NPC 不算侧窗
    H.restart(); T.isolate(1, 770, 720); T.drive(2, 770, 770, -Math.PI/2); H.simulate(0.02); const evFront=H.vehicleCrime; const resFront=H.simulateCarRobbery(); const end=H.snapshot;
    return { evEast, res, cash:mid.cash, star:mid.stars, evFront:{canRob:evFront.canRob,code:evFront.code,targetId:evFront.targetId}, resFront, endCash:end.cash, endStars:end.stars };
  })()`);
  assert(b3.evEast.canRob && b3.evEast.side === 1 && Math.abs(b3.evEast.targetLocal.ly - 50) < 0.2 && b3.res.success && b3.cash > 0 && b3.star === 1, '车辆朝向参与判定：车头朝北时，世界 +x 方向是右侧车窗（局部 ly=+50）', JSON.stringify({ local: b3.evEast.targetLocal, side: b3.evEast.side, ok: b3.res.success }));
  assert(!b3.evFront.canRob && b3.evFront.code === 'no_target' && !b3.resFront.success && b3.endCash === 0 && b3.endStars === 0, '车头正前方的路人不在侧窗互动区 → 不能抢（相对位置影响能否互动）', JSON.stringify({ evFront: b3.evFront, resFront: b3.resFront, cash: b3.endCash }));

  // B4 侧窗距离边界：跑车 halfWidth=15、reach=64 → 最大横向 |ly|=79 可抢，79.5 超出；沿车长方向超车头+10px 也不可
  const b4 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; const out={};
    H.restart(); T.isolate(1, 770, 849); T.drive(2, 770, 770, 0); H.simulate(0.02); out.edge=H.vehicleCrime;
    H.restart(); T.isolate(1, 770, 849.5); T.drive(2, 770, 770, 0); H.simulate(0.02); out.over=H.vehicleCrime; out.overRes=H.simulateCarRobbery(); out.overCash=H.snapshot.cash;
    H.restart(); T.isolate(1, 810.5, 820); T.drive(2, 770, 770, 0); H.simulate(0.02); out.longOver=H.vehicleCrime;
    H.restart(); T.isolate(1, 200, 770); T.drive(2, 770, 770, 0); H.simulate(0.02); out.far=H.vehicleCrime; out.farRes=H.simulateCarRobbery(); out.farCash=H.snapshot.cash;
    return out;
  })()`);
  assert(b4.edge.canRob && b4.edge.targetId === 1 && !b4.over.canRob && b4.over.code === 'no_target' && b4.overRes.success === false && b4.overCash === 0, '车侧距离边界：|ly|=79（车身15+伸手64）可抢；79.5 超出范围 → 不能抢不加钱', JSON.stringify({ edge: { canRob: b4.edge.canRob, ly: b4.edge.targetLocal && b4.edge.targetLocal.ly }, over: { canRob: b4.over.canRob, code: b4.over.code, cash: b4.overCash } }));
  assert(!b4.longOver.canRob && b4.longOver.code === 'no_target' && !b4.far.canRob && b4.far.code === 'no_target' && !b4.farRes.success && b4.farCash === 0, '沿车长方向超过车头+10px 或离车太远都不算车窗范围，不能隔空抢钱', JSON.stringify({ longOver: { canRob: b4.longOver.canRob, code: b4.longOver.code }, far: { canRob: b4.far.canRob, code: b4.far.code, cash: b4.farCash } }));

  // B5 速度阈值：90px/s 及以下可抢，90.2px/s 就不允许；高速绝不给钱（即使紧贴 NPC）
  const b5 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; const out={};
    H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0, 90, 0); out.atLimit=H.vehicleCrime; const rOk=H.simulateCarRobbery(); out.rOk=rOk; out.cashOk=H.snapshot.cash; out.starsOk=H.snapshot.stars;
    // 边界判定：不经过 simulate，直接以 90.2px/s 评估，确认阈值是 <=90（而不是更高）
    H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0, 90.2, 0); out.overLimit=H.vehicleCrime;
    // 高速情景：120px/s 并继续踩油门，HUD/按下空格都必须拒绝
    H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0, 120, 0); H.holdKeys(['KeyW']); H.simulate(0.02); H.holdKeys([]);
    out.fastEv=H.vehicleCrime; out.fastHud=document.getElementById('driveInteract').textContent; const rFast=H.simulateCarRobbery(); H.simulate(0.02); const hudBad=document.getElementById('driveInteract').textContent; const sFast=H.snapshot;
    out.rFast=rFast; out.hudBad=hudBad; out.cashFast=sFast.cash; out.starsFast=sFast.stars; out.carRobsFast=sFast.carRobs; out.npcFast=sFast.npcs.find(n=>n.id===1).money;
    return out;
  })()`);
  assert(b5.atLimit.lowSpeed && b5.atLimit.canRob && b5.rOk.success && b5.cashOk > 0 && b5.starsOk === 1, '速度在阈值 90px/s（含等于，约 32 km/h）时可实施车窗抢劫', JSON.stringify({ speed: b5.atLimit.speed, lowSpeed: b5.atLimit.lowSpeed, canRob: b5.atLimit.canRob, ok: b5.rOk.success }));
  assert(!b5.overLimit.lowSpeed && !b5.overLimit.canRob && b5.overLimit.code === 'too_fast' && b5.overLimit.targetId === 1 && b5.overLimit.speedLimit === 90, '90.2px/s 刚超过阈值即判定 too_fast：不能实施抢劫，但目标仍保留供减速后互动', JSON.stringify({ overLimit: { speed: b5.overLimit.speed, speedLimit: b5.overLimit.speedLimit, lowSpeed: b5.overLimit.lowSpeed, canRob: b5.overLimit.canRob, code: b5.overLimit.code } }));
  assert(!b5.fastEv.lowSpeed && !b5.fastEv.canRob && b5.fastEv.code === 'too_fast' && b5.fastHud.includes('车速太快') && b5.fastHud.includes('减速') && b5.fastHud.includes('32') && b5.rFast.attempted && !b5.rFast.success && b5.rFast.reason === 'too_fast' && b5.hudBad.includes('车速太快') && b5.hudBad.includes('32') && b5.cashFast === 0 && b5.starsFast === 0 && b5.carRobsFast === 0 && b5.npcFast > 0, '高速靠近（≈120px/s）时：HUD 以 km/h 提示车速太快并告知 32 km/h 上限，按空格失败（too_fast），不加钱/不加星/不扣路人钱包', JSON.stringify({ ev: { speed: b5.fastEv.speed, lowSpeed: b5.fastEv.lowSpeed, canRob: b5.fastEv.canRob, code: b5.fastEv.code, hud: b5.fastHud }, rFast: b5.rFast, hudBad: b5.hudBad, cash: b5.cashFast, stars: b5.starsFast, npcMoney: b5.npcFast }));

  // B6 隔着建筑不能抢（跑车停在大楼东侧，NPC 固定在同侧窗距离内但楼墙横在中间）
  const b6 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 232, 622); T.drive(2, 299.2, 622, Math.PI/2);
    const coll=H.carCollisionInfo(2); H.simulate(0.02); const ev=H.vehicleCrime; const hud=document.getElementById('driveInteract').textContent; const res=H.simulateCarRobbery(); H.simulate(0.02); const hudFail=document.getElementById('driveInteract').textContent; const a=H.snapshot;
    return { coll, ev, hud, res, hudFail, cash:a.cash, stars:a.stars, carRobs:a.carRobs, npcMoney:a.npcs.find(n=>n.id===1).money, state:a.state };
  })()`);
  assert(b6.coll.hitsStatic === false && b6.ev.lowSpeed && b6.ev.near.some(n => n.id === 1 && n.inSide && n.reason === 'occluded' && n.eligible === false) && b6.ev.code === 'occluded' && b6.ev.targetId === null && !b6.ev.canRob, '几何上在侧窗范围内但中间隔着建筑：判定 occluded，不是可抢目标', JSON.stringify({ car: b6.coll, ev: { code: b6.ev.code, targetId: b6.ev.targetId, near: b6.ev.near } }));
  assert(b6.hud.includes('隔着障碍') && b6.res.attempted && b6.res.success === false && b6.res.reason === 'occluded' && b6.hudFail.includes('隔着') && b6.cash === 0 && b6.stars === 0 && b6.carRobs === 0 && b6.npcMoney > 0 && b6.state === 'playing', '隔墙按空格：失败原因 occluded，HUD 提示隔墙抢不到，不给钱/不加星', JSON.stringify({ hud: b6.hud, failHud: b6.hudFail, res: b6.res, cash: b6.cash, npcMoney: b6.npcMoney }));

  // B7 一次按键只抢一个 / 目标选择与邻近 NPC 惊慌
  const b7 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.park(2, 740, 830); // 2 号也在右侧但离车身更远（45px > 1 号 35px），只应被吓到、不被抢
    T.drive(2, 770, 770, 0); H.simulate(0.02);
    const ev=H.vehicleCrime; const pre=H.snapshot; const m1=pre.npcs.find(n=>n.id===1).money, m2=pre.npcs.find(n=>n.id===2).money;
    const res=H.simulateCarRobbery(); const a=H.snapshot; const n1=a.npcs.find(n=>n.id===1), n2=a.npcs.find(n=>n.id===2);
    return { evTarget:ev.targetId, near:ev.near.map(n=>({id:n.id,eligible:n.eligible,distance:n.distance})), res, m1, m2, a:{cash:a.cash,robs:a.robs,carRobs:a.carRobs,stars:a.stars}, n1:{money:n1.money,last:n1.lastRobbedBy}, n2:{money:n2.money,refill:n2.refill,panic:n2.panic,last:n2.lastRobbedBy} };
  })()`);
  assert(b7.evTarget === 1 && b7.near.filter(n => n.eligible).length >= 1 && b7.res.success && b7.res.targetId === 1 && b7.res.amount === b7.m1 && b7.a.cash === b7.m1 && b7.a.robs === 1 && b7.a.stars === 1, '一次按空格只抢一个目标：选中离车身最近的 1 号（钱更少），不是同时抢两个', JSON.stringify({ target: b7.evTarget, near: b7.near, res: { ok: b7.res.success, id: b7.res.targetId, amount: b7.res.amount }, after: b7.a }));
  assert(b7.n1.money === 0 && b7.n1.last === 'car' && b7.n2.money === b7.m2 && b7.n2.refill === 0 && b7.n2.last === null && b7.n2.panic >= 1.5, '旁边 2 号 NPC 未被抢（钱包不变）但被吓到：panic ≥ 1.5s', JSON.stringify({ n1: b7.n1, n2: b7.n2, m2: b7.m2 }));

  // B8 防止重复刷钱：冷却中按键无效；冷却后再按（同一空钱包）失败；NPC 离开互动范围也失败
  const b8 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.simulate(0.02);
    const m=H.snapshot.npcs.find(n=>n.id===1).money; const r1=H.simulateCarRobbery(); const after1=H.snapshot;
    const cd=H.simulateCarRobbery(); const mid=H.snapshot; // 冷却 0.32，立即再按
    H.simulate(0.34); const rEmpty=H.simulateCarRobbery(); const a2=H.snapshot; // 仍在侧窗但钱包空
    H.simulate(0.34); H.placeNpcAt(1, 770, 300); H.simulate(0.02); const rGone=H.simulateCarRobbery(); const a3=H.snapshot; // 目标离开侧窗
    return { m, r1, after1:{cash:after1.cash,robs:after1.robs,carRobs:after1.carRobs,stars:after1.stars}, cd, mid:{cash:mid.cash,robs:mid.robs,stars:mid.stars}, rEmpty, a2:{cash:a2.cash,robs:a2.robs,carRobs:a2.carRobs,stars:a2.stars}, rGone, a3:{cash:a3.cash,robs:a3.robs,stars:a3.stars} };
  })()`);
  assert(b8.r1.success && b8.after1.cash === b8.m && b8.after1.robs === 1 && b8.after1.carRobs === 1 && b8.after1.stars === 1, '首次车内抢劫只发一次奖励', JSON.stringify({ m: b8.m, after: b8.after1 }));
  assert(b8.cd.attempted === false && b8.cd.reason === 'cooldown' && b8.mid.cash === b8.m && b8.mid.robs === 1 && b8.mid.stars === 1, '冷却中（0.32s 内）连续按空格不会重复触发', JSON.stringify(b8.cd));
  assert(b8.rEmpty.attempted && b8.rEmpty.success === false && b8.rEmpty.reason === 'empty' && b8.a2.cash === b8.m && b8.a2.robs === 1 && b8.a2.carRobs === 1 && b8.a2.stars === 1, '冷却结束仍对着同一空钱包按空格：失败原因 empty，不再发钱/得手数/通缉', JSON.stringify({ res: b8.rEmpty, after: b8.a2 }));
  assert(b8.rGone.attempted && b8.rGone.success === false && (b8.rGone.reason === 'no_target' || b8.rGone.reason === 'too_fast') && b8.a3.cash === b8.m && b8.a3.robs === 1 && b8.a3.stars === 1, 'NPC 离开侧窗互动范围后再按空格：失败且不继续发奖励', JSON.stringify({ res: b8.rGone, after: b8.a3 }));

  // ===================== C. 真实键盘与 HUD 反馈 =====================
  // C1 真实按空格（三连按只成功一次）+ 车不动、不误触 E
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.holdKeys([]); })()`);
  await sleep(140);
  const c1pre = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; return { hud: T.hud(), ev: H.vehicleCrime, car: H.snapshot.drivingCar, before: H.snapshot.npcs.find(n=>n.id===1).money }; })()`);
  await s.press('Space', ' ', 32, 25); await sleep(35); await s.press('Space', ' ', 32, 25); await sleep(35); await s.press('Space', ' ', 32, 25);
  await sleep(260);
  const c1post = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; const a=H.snapshot; const n=a.npcs.find(n=>n.id===1); return { hud:T.hud(), a:{cash:a.cash,robs:a.robs,carRobs:a.carRobs,stars:a.stars,state:a.state,driving:a.driving,carId:a.drivingCar&&a.drivingCar.id,x:a.drivingCar&&a.drivingCar.x,y:a.drivingCar&&a.drivingCar.y}, npc:{money:n.money,refill:n.refill,panic:n.panic,last:n.lastRobbedBy}, cashDom:document.getElementById('cashValue').textContent, lit:document.querySelectorAll('.star.lit').length, cooldown:a.attackCd }; })()`);
  assert(c1pre.hud.text.includes('按 空格 车窗抢劫') && c1pre.ev.canRob && c1pre.hud.cls.includes('is-crime'), '真实键盘测试前：驾驶 HUD 显示可抢提示并高亮目标', JSON.stringify(c1pre.hud));
  assert(c1post.a.cash === c1pre.before && c1post.a.robs === 1 && c1post.a.carRobs === 1 && c1post.a.stars === 1 && c1post.npc.money === 0 && c1post.npc.last === 'car' && c1post.lit === 1, '真实按三次空格：只有第一次成功发钱（现金 = 目标钱包），之后冷却/空钱包拦截，通缉只 +1★', JSON.stringify({ before: c1pre.before, after: c1post.a, npc: c1post.npc, cashDom: c1post.cashDom, lit: c1post.lit }));
  assert(c1post.hud.text.includes('得手 +$' + c1pre.before) && c1post.hud.text.includes('通缉 +1★') && c1post.hud.cls.includes('is-crime-ok'), '真实车内抢劫后 HUD 显示成功反馈', JSON.stringify(c1post.hud));
  assert(c1post.a.driving && c1post.a.carId === 2 && Math.abs(c1post.a.x - c1pre.car.x) < 0.6 && Math.abs(c1post.a.y - c1pre.car.y) < 0.6 && c1post.a.state === 'playing', '按空格不会误触下车或车辆控制：仍在驾驶座且车未移动', JSON.stringify({ state: c1post.a.state, x: c1post.a.x, y: c1post.a.y }));
  await s.screenshot('v3-01-car-rob');

  // C2 真实按空格失败（高速 + 无目标）与 HUD 反馈
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0, 120, 0); H.holdKeys([]); })()`);
  await sleep(40);
  await s.press('Space', ' ', 32, 25); await sleep(140);
  const c2 = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; const a=H.snapshot; return { hud:T.hud(), cash:a.cash,stars:a.stars,carRobs:a.carRobs,npc:a.npcs.find(n=>n.id===1).money,speed:a.drivingCar.speed,last:a.lastCarRob }; })()`);
  assert(c2.cash === 0 && c2.stars === 0 && c2.carRobs === 0 && c2.npc > 0 && c2.last && c2.last.success === false && c2.last.reason === 'too_fast' && c2.hud.text.includes('车速太快'), '真实高速（≈120px/s）按空格：失败 too_fast，路人钱包/现金/通缉不变，HUD 提示车速太快', JSON.stringify({ speed: c2.speed, last: c2.last, hud: c2.hud, cash: c2.cash, npc: c2.npc }));
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.placeNpcAt(1, 300, 300); H.simulate(0.02); })()`);
  await sleep(100);
  const c2bPre = await s.eval(`(() => { const H=__NEON_HEIST__; return { hud:document.getElementById('driveInteract').textContent }; })()`);
  await s.press('Space', ' ', 32, 25); await sleep(140);
  const c2b = await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; const a=H.snapshot; return { hud:T.hud(), cash:a.cash,stars:a.stars,carRobs:a.carRobs,last:a.lastCarRob }; })()`);
  assert(c2bPre.hud.includes('附近没有可互动目标') && c2b.cash === 0 && c2b.stars === 0 && c2b.carRobs === 0 && c2b.last && c2b.last.success === false && c2b.last.reason === 'no_target' && c2b.hud.text.includes('附近没有') && c2b.hud.cls.includes('is-crime-bad'), '真实无目标时按空格：失败 no_target，无奖励；HUD 提示附近没有可下手目标', JSON.stringify({ pre: c2bPre, last: c2b.last, hud: c2b.hud, cash: c2b.cash }));
  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);

  // ===================== C3. 警察目击 / 响应 / 3★ 警车 =====================
  const c3 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0);
    H.simulate(0.02);
    const ev=H.vehicleCrime; const hudReady=document.getElementById('driveInteract').textContent;
    const cop=H.snapshot.cops[0]; const beforeCops=H.snapshot.cops;
    // 步行巡警会沿路线走；在抢劫瞬间用调试把他摆到目标旁边 50px 处（视线无遮挡），不提前 simulate
    H.teleportCop(cop.id, 820, 820);
    const res=H.simulateCarRobbery(); H.simulate(0.02); const a=H.snapshot; const hud=document.getElementById('driveInteract').textContent; const banner=document.getElementById('banner').textContent;
    return { ev, hudReady, res, a:{cash:a.cash,stars:a.stars,state:a.state}, witnessIds:res.witnessIds, witnessed:res.witnessed, cops:a.cops.map(c=>({id:c.id,status:c.status})), chase:a.cops.filter(c=>c.status==='chase').length, policeCars:a.policeCars.filter(c=>c.status==='chase').length, hud, banner, beforeStatuses:beforeCops.map(c=>c.status) };
  })()`);
  assert(c3.res.success && c3.res.witnessed === true && c3.res.witnessIds.length >= 1 && c3.a.stars === 1 && c3.hud.includes('被警员目击') && c3.banner.includes('通缉等级'), '附近有步行警员（视线内 50px）：得手反馈标为「被警员目击！」，通缉升至 1★，同时弹出原有通缉广播', JSON.stringify({ witnessed: c3.res.witnessed, ids: c3.res.witnessIds, hud: c3.hud, banner: c3.banner }));
  assert(c3.chase === 3 && c3.cops.every(c => c.status === 'chase') && c3.policeCars === 0 && c3.a.state === 'playing', '目击后原警察系统响应：巡逻警转追捕并增援至 1★ 的 3 名步行警员（警车按星数规则暂未出动）', JSON.stringify({ cops: c3.cops, chase: c3.chase }));

  const c4 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.setStars(2); H.simulate(0.02);
    const pre={stars:H.snapshot.stars,chase:H.snapshot.cops.filter(c=>c.status==='chase').length,cars:H.snapshot.policeCars.filter(c=>c.status==='chase').length};
    const res=H.simulateCarRobbery(); H.simulate(0.02); const a=H.snapshot;
    return { pre, res:{success:res.success,starGained:res.starGained,witnessed:res.witnessed}, a:{stars:a.stars,chase:a.cops.filter(c=>c.status==='chase').length,policeCars:a.policeCars.filter(c=>c.status==='chase').map(c=>({id:c.id,max:c.maxSpeed,status:c.status})),wanted:document.getElementById('wantedText').textContent,state:a.state,cash:a.cash}, hud:document.getElementById('driveInteract').textContent };
  })()`);
  assert(c4.pre.stars === 2 && c4.pre.chase === 5 && c4.pre.cars === 0 && c4.res.success && c4.res.starGained && c4.a.stars === 3 && c4.a.chase === 7 && c4.a.policeCars.length === 1 && c4.a.policeCars[0].max === 312 && c4.a.wanted.includes('警车'), '车内抢劫升到 3★：步行追捕警员按原规则增至 7 名，同时 1 辆警车（312px/s）正常出动，通缉 HUD 同步', JSON.stringify({ pre: c4.pre, after: c4.a, hud: c4.hud }));
  assert(c4.a.state === 'playing' && c4.a.cash > 0 && c4.hud.includes('通缉 +1★'), '升 3★ 后驾驶/游戏状态仍正常，现金和 HUD 反馈正常', JSON.stringify({ state: c4.a.state, cash: c4.a.cash, hud: c4.hud }));

  // C4b 车内抢劫升到 3★ 后，刚出动的警车在玩家仍坐在车里时真的开始追（不是只生成一个静止对象）
  const c4b = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.setStars(2); H.simulate(0.02);
    const res=H.simulateCarRobbery(); const a=H.snapshot; const pcId=a.policeCars.find(c=>c.status==='chase')?.id; if(pcId===undefined) return {res:res.success, none:true};
    const p0=a.policeCars.find(c=>c.id===pcId); const d0=Math.hypot(p0.x-a.player.x,p0.y-a.player.y);
    H.simulate(0.6); const b=H.snapshot; const q=b.policeCars.find(c=>c.id===pcId);
    const d1=q?Math.hypot(q.x-b.player.x,q.y-b.player.y):null; const coll=q?H.carCollisionInfo(q.id):null;
    return { res:{success:res.success,stars:b.stars}, none:false, pcId, p0:{x:+p0.x.toFixed(1),y:+p0.y.toFixed(1),status:p0.status,max:p0.maxSpeed}, q:q&&{x:+q.x.toFixed(1),y:+q.y.toFixed(1),status:q.status,speed:+q.speed.toFixed(1),direct:q.direct,path:q.path&&q.path.length}, moved:q?+Math.hypot(q.x-p0.x,q.y-p0.y).toFixed(1):0, d0:+d0.toFixed(1), d1:d1===null?null:+d1.toFixed(1), coll, state:b.state, driving:b.driving, finite:H.finiteCheck() };
  })()`);
  assert(c4b.res && c4b.res.success && c4b.res.stars === 3 && !c4b.none && c4b.p0.status === 'chase' && c4b.p0.max === 312 && c4b.q && c4b.q.status === 'chase' && c4b.moved > 30 && c4b.d1 < c4b.d0 && c4b.state === 'playing' && c4b.driving && c4b.finite && (!c4b.coll || (c4b.coll.hitsStatic === false)), '车内抢劫触发 3★ 后：新警车（312px/s）在玩家仍驾驶时沿路追赶，0.6 秒内实打实接近玩家且未穿建筑/未误逮捕', JSON.stringify(c4b));

  // 5★ 封顶：得手仍加钱，但星数/警力不超上限
  const c5 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.setStars(5); H.simulate(0.02);
    const n0=H.snapshot.npcs.find(n=>n.id===1).money; const res=H.simulateCarRobbery(); H.simulate(0.02); const a=H.snapshot;
    return { n0, res:{success:res.success,starGained:res.starGained,amount:res.amount}, a:{stars:a.stars,policeCars:a.policeCars.filter(c=>c.status==='chase').length,cops:a.cops.filter(c=>c.status==='chase').length,cash:a.cash,carRobs:a.carRobs,state:a.state}, hud:document.getElementById('driveInteract').textContent };
  })()`);
  assert(c5.res.success && c5.res.starGained === false && c5.res.amount === c5.n0 && c5.a.cash === c5.n0 && c5.a.carRobs === 1 && c5.a.stars === 5 && c5.a.policeCars === 3 && c5.a.cops === 13 && c5.a.state === 'playing', '5★ 封顶时车内抢劫仍正常加钱/记得手，但星数与警力维持上限（3 警车 + 13 步行警员）', JSON.stringify({ res: c5.res, after: c5.a }));
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.simulate(0.02); H.simulateCarRobbery(); })()`);

  // ===================== C4. 步行 ↔ 驾驶连续循环 =====================
  await s.eval('__NEON_HEIST__.restart()'); await sleep(70);
  const seq1 = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.simulate(0.02);
    const m1=H.snapshot.npcs.find(n=>n.id===1).money; const rCar=H.simulateCarRobbery(); H.simulate(0.34);
    const w1=H.snapshot;
    // 下车：车停在路口中心，两侧无建筑/车辆
    const ex=H.exitCar(); const afterExit=H.snapshot;
    // 把一个新路人固定到玩家步行可及的位置（避开原车与 1 号），步行抢劫
    T.park(2, afterExit.player.x + 52, afterExit.player.y, 0); const m2=afterExit.npcs.find(n=>n.id===2).money;
    H.simulate(0.02); const walkPre=H.snapshot; const rWalk=H.attack(); H.simulate(0.02); const w2=H.snapshot;
    // 回到车里继续开：在车里抬星到 3★ 让警车参与追捕
    const reEnter=H.enterCar(2); H.setStars(3); H.holdKeys(['KeyW']); H.simulate(0.3); H.holdKeys([]); const w3=H.snapshot;
    return { m1, rCar:{ok:rCar.success,amount:rCar.amount}, w1:{cash:w1.cash,stars:w1.stars,robs:w1.robs,carRobs:w1.carRobs,driving:w1.driving}, ex, afterExit:{driving:afterExit.driving,x:afterExit.player.x,y:afterExit.player.y,state:afterExit.state}, m2, walkPre:{driving:walkPre.driving,inHideout:walkPre.inHideout}, rWalk, w2:{cash:w2.cash,stars:w2.stars,robs:w2.robs,carRobs:w2.carRobs,driving:w2.driving,npc2:w2.npcs.find(n=>n.id===2).lastRobbedBy,npc2Money:w2.npcs.find(n=>n.id===2).money}, reEnter, w3:{driving:w3.driving,carId:w3.drivingCar&&w3.drivingCar.id,speed:w3.drivingCar&&w3.drivingCar.speed,x:w3.drivingCar&&w3.drivingCar.x,stars:w3.stars,policeCars:w3.policeCars.filter(c=>c.status==='chase').length,state:w3.state,carRobs:w3.carRobs,cash:w3.cash,robs:w3.robs}, finite:H.finiteCheck() };
  })()`);
  assert(seq1.rCar.ok && seq1.w1.cash === seq1.m1 && seq1.w1.robs === 1 && seq1.w1.carRobs === 1 && seq1.w1.stars === 1 && seq1.w1.driving, '连续循环 ①：车内抢劫成功 → 现金 +$、得手 1 次、车内 1 次、通缉 1★', JSON.stringify(seq1.w1));
  assert(seq1.ex && !seq1.afterExit.driving && seq1.afterExit.state === 'playing' && !seq1.walkPre.driving, '连续循环 ②：停车后正常下车，回到步行状态', JSON.stringify(seq1.afterExit));
  assert(seq1.rWalk === true && seq1.w2.cash === seq1.w1.cash + seq1.m2 && seq1.w2.stars === 2 && seq1.w2.robs === 2 && seq1.w2.carRobs === 1 && seq1.w2.npc2 === 'foot' && seq1.w2.npc2Money === 0, '连续循环 ③：下车后步行抢劫照常成功（仍用原步行逻辑/共用奖励），现金和通缉继续累加，车内次数不变', JSON.stringify(seq1.w2));
  assert(seq1.reEnter && seq1.w3.driving && seq1.w3.carId === 2 && seq1.w3.speed > 30 && seq1.w3.x > 771 && seq1.w3.stars === 3 && seq1.w3.policeCars === 1 && seq1.w3.state === 'playing' && seq1.w3.cash === seq1.w2.cash && seq1.w3.robs === 2 && seq1.finite, '连续循环 ④：重新上车仍可正常加速驾驶；3★ 警车参与追捕，先前车内+步行两次所得保留', JSON.stringify({ reEnter: seq1.reEnter, w3: seq1.w3, finite: seq1.finite }));
  await s.screenshot('v3-02-after-foot-to-car');

  // ===================== C5. 重启状态重置 =====================
  await s.eval(`(() => { const H=__NEON_HEIST__, T=__T3; H.restart(); T.isolate(1, 770, 820); T.drive(2, 770, 770, 0); H.simulate(0.02); H.simulateCarRobbery(); H.simulate(0.1); })()`);
  const reset = await s.eval(`(() => {
    const H=__NEON_HEIST__, T=__T3; H.restart(); const a=H.snapshot; const c=H.cars || null;
    const cars=a.cars.map(c=>({id:c.id,x:c.x,y:c.y,angle:c.angle,speed:c.speed,vx:c.vx,vy:c.vy,occupied:c.occupied}));
    const npcBad=a.npcs.filter(n=>n.money<=0||n.refill>0||n.panic>0||n.lastRobbedBy!==null||n.anchored);
    return { state:a.state,cash:a.cash,robs:a.robs,carRobs:a.carRobs,stars:a.stars,maxStars:a.maxStars,driving:a.driving,drivingCarId:a.drivingCarId,policeCars:a.policeCars.length,cops:a.cops.map(c=>c.status),cars,npcBad:npcBad.length,npcCount:a.npcs.length,lastCarRob:a.lastCarRob,carRobMsg:a.carRobMsg,carRobState:a.carRobState,lastRobbed:a.npcs.filter(n=>n.lastRobbedBy!==null).length,anchored:a.npcs.filter(n=>n.anchored).length,cashDom:document.getElementById('cashValue').textContent,robDom:document.getElementById('robCount').textContent,lit:document.querySelectorAll('.star.lit').length,dataDrive:document.getElementById('game').dataset.driving,interact:document.getElementById('driveInteract').textContent,finite:H.finiteCheck() };
  })()`);
  await sleep(260);
  const resetUi = await s.eval(`({ dhVis:getComputedStyle(document.getElementById('driveHud')).visibility, dhOp:getComputedStyle(document.getElementById('driveHud')).opacity, dataDrive:document.getElementById('game').dataset.driving })`);
  assert(reset.state === 'playing' && reset.cash === 0 && reset.robs === 0 && reset.carRobs === 0 && reset.stars === 0 && reset.maxStars === 0 && !reset.driving && reset.drivingCarId === null && reset.policeCars === 0 && reset.cops.every(s => s === 'patrol') && reset.finite, '重开游戏：现金/总得手/车内得手/通缉归零，脱离驾驶，警车清空、警察回巡逻', JSON.stringify({ state: reset.state, cash: reset.cash, robs: reset.robs, carRobs: reset.carRobs, stars: reset.stars, cops: reset.cops }));
  assert(reset.npcCount === 18 && reset.npcBad === 0 && reset.lastRobbed === 0 && reset.anchored === 0, '重开游戏：18 个 NPC 钱包/冷却/惊慌/被抢记录/调试锚点全部重置', JSON.stringify({ npcCount: reset.npcCount, npcBad: reset.npcBad, anchored: reset.anchored }));
  assert(reset.cars.length === 6 && reset.cars.every(c => !c.occupied && c.speed === 0 && c.vx === 0 && c.vy === 0) && Math.abs(reset.cars[1].x - 190) < 0.01 && Math.abs(reset.cars[1].y - 804) < 0.01 && Math.abs(reset.cars[1].angle) < 0.001, '重开游戏：6 辆车回到初始位置/朝向，全部静止未占用', JSON.stringify(reset.cars.slice(0, 3)));
  assert(reset.lastCarRob === null && reset.carRobMsg === null && reset.carRobState === null && reset.cashDom === '0' && reset.robDom === '0' && reset.lit === 0 && reset.dataDrive === 'false' && reset.interact === '' && resetUi.dataDrive === 'false' && resetUi.dhVis === 'hidden', '重开游戏：车内抢劫结果/提示/状态清空，HUD 归零且驾驶面板隐藏', JSON.stringify({ lastCarRob: reset.lastCarRob, carRobMsg: reset.carRobMsg, interact: reset.interact, resetUi }));

  // 调试接口保留与新增字段
  const api = await s.eval(`(() => { const H=__NEON_HEIST__; const names=['snapshot','city','validateCity','start','restart','pause','resume','attack','simulate','teleport','setStars','placeNearNpc','teleportCar','enterCar','exitCar','holdKeys','carCollisionInfo','finiteCheck','audioState','minimapIcons']; const missing=names.filter(k=>!(k in H)); const keyNames=['vehicleCrime','vehicleSpeed','simulateCarRobbery','npcRobbed','placeNpcAt','releaseNpc']; const keyTypes=keyNames.map(k=>k+':'+typeof H[k]); return {missing, keyTypes, hasNew:keyNames.every(k=>k in H), vehicleCrime:H.vehicleCrime, vehicleSpeed:H.vehicleSpeed, npc0:H.npcRobbed(1), state:H.state}; })()`);
  assert(api.missing.length === 0 && api.hasNew && api.keyTypes.every(t => /:(function|object)$/.test(t)), '原 window.__NEON_HEIST__ 接口全部保留，并新增 vehicleCrime / vehicleSpeed / simulateCarRobbery / npcRobbed / placeNpcAt / releaseNpc', JSON.stringify({ missing: api.missing, keyTypes: api.keyTypes, vehicleCrimeNotDriving: api.vehicleCrime && api.vehicleCrime.code, vehicleSpeedNotDriving: api.vehicleSpeed }));
  assert(api.vehicleCrime && api.vehicleCrime.active === false && api.vehicleCrime.code === 'not_driving' && api.vehicleCrime.canRob === false && api.vehicleSpeed === null && api.npc0 && api.npc0.robbed === false && api.state === 'playing', '非驾驶状态查询：vehicleCrime 返回 not_driving，vehicleSpeed 为 null，NPC 查询正常', JSON.stringify({ vc: api.vehicleCrime.code, vs: api.vehicleSpeed, npc0: api.npc0 }));

  await s.eval('__NEON_HEIST__.restart()'); await sleep(80);
  assert(s.errors.length === 0, '3.0 车辆犯罪测试全程无未捕获异常 / console.error', JSON.stringify(s.errors.slice(0, 5)));

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  try { await s.screenshot('v3-99-error'); } catch {}
  process.exitCode = 3;
} finally { await s.close(); }

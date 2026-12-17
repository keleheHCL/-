// 《霓虹追缉》3.1 Vehicle Experience · 自然游玩测试（真实 CDP 键盘事件）
// 不使用 placeNpcAt / teleport / teleportCar / placeNearCar / holdKeys：每轮重新加载页面，
// 用 Enter 开始 → 步行找车 → E 上车 → 正常驾驶 → 自然遇到沿街 NPC → 减速靠侧窗 →
// 真实按 Space 在行驶中抢钱 → 加速驶离警察。三轮不同路线：
//   A 夜猫大道东行（直道同向/对向行人）  B 夜猫大道东行后南转 x770  C 夜猫大道东行后南转 x1190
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
const s = await launch({ width: 1440, height: 900, port: 9366, name: 'natural-play' });
const K = { Enter: ['Enter', 'Enter', 13], W: ['KeyW', 'w', 87], S: ['KeyS', 's', 83], A: ['KeyA', 'a', 65], D: ['KeyD', 'd', 68], E: ['KeyE', 'e', 69], Space: ['Space', ' ', 32], Shift: ['ShiftLeft', 'Shift', 16] };
let held = new Set();
async function setKey(name, on) {
  if (on === held.has(name)) return;
  const a = K[name];
  if (on) { await s.keyDown(a[0], a[1], a[2]); held.add(name); } else { await s.keyUp(a[0], a[1], a[2]); held.delete(name); }
}
async function releaseAll() { for (const k of [...held]) { try { await setKey(k, false); } catch {} } }
const norm = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const snap = () => s.eval(`(() => { const H=__NEON_HEIST__, a=H.snapshot, v=H.vehicleCrime; return { state:a.state, time:a.time, cash:a.cash, stars:a.stars, robs:a.robs, carRobs:a.carRobs, driving:!!a.drivingCar, car:a.drivingCar, player:a.player, promptCarId:a.promptCarId, prompt:document.getElementById('prompt').textContent, ev:v, hud:document.getElementById('driveInteract').textContent, hudCls:document.getElementById('driveHud').className, last:a.lastCarRob, npcs:a.npcs, cops:a.cops.filter(c=>c.status==='chase').map(c=>({x:c.x,y:c.y})), policeCars:a.policeCars.filter(c=>c.status==='chase').length }; })()`);
const REACTION_MS = 200;
const routes = [];
const naturalLog = [];
try {
  for (const routeName of ['A', 'B', 'C']) {
    await releaseAll();
    await s.goto(pathToFileURL(outPath).href);
    await s.viewport(1440, 900, 1);
    await sleep(450);
    const t0 = Date.now();
    await s.press('Enter', 'Enter', 13, 35);
    await sleep(260);
    let a = await snap();
    assert(a.state === 'playing', `路线 ${routeName}｜真实 Enter 开始游戏，进入夜猫城`, JSON.stringify({ state: a.state, player: a.player }));
    // 1) 步行找车：真实按住 A 走向最近的跑车 午夜紫（不使用调试摆位）
    await setKey('A', true);
    for (let i = 0; i < 80; i++) { await sleep(32); const x = await s.eval(`__NEON_HEIST__.snapshot.player.x`); if (x <= 228) break; }
    await setKey('A', false);
    await sleep(90);
    a = await snap();
    assert(a.promptCarId === 2 && a.prompt.includes('午夜紫') && a.prompt.includes('E'), `路线 ${routeName}｜步行靠近路边跑车「午夜紫」，自动出现 E 驾驶提示`, JSON.stringify({ player: a.player, promptCarId: a.promptCarId, prompt: a.prompt }));
    await s.press('KeyE', 'e', 69, 32);
    await sleep(190);
    a = await snap();
    assert(a.state === 'playing' && a.car && a.car.type === 'sports' && a.driving, `路线 ${routeName}｜真实按 E 上车，驾驶「午夜紫」跑车`, JSON.stringify({ type: a.car && a.car.type, x: a.car && a.car.x, y: a.car && a.car.y }));
    const limit = await s.eval(`__NEON_HEIST__.vehicleSpeed.robberySpeedLimit`);
    const passSpeed = Math.max(40, limit - 12); // 看着 HUD 约 32km/h 上限，减到约 28km/h 慢速通过
    let success = null; let escape = null; let targets = [];
    if (routeName === 'A') {
      // 直道东行：先正常加速穿行一小段（到 x≥300），再为沿街行人减速
      await setKey('W', true);
      let accelerated = null;
      for (let i = 0; i < 80; i++) { await sleep(25); a = await snap(); if (a.car.x >= 300) { accelerated = { x: a.car.x, speed: a.car.speed, kmh: a.car.speedKmh }; break; } }
      assert(accelerated && accelerated.speed > 130, `路线 A｜正常加速穿行一小段城市（约 ${Math.round(accelerated?.speed || 0)}px/s ≈ ${accelerated?.kmh || 0}km/h）`, JSON.stringify(accelerated));
      // 自然选目标：当前沿街环线上、位于前方车道侧窗可达范围的真实 NPC（不摆位）；只读观察，不修改 NPC。
      targets = a.npcs.filter(n => n.money > 0 && n.y >= 725 && n.y <= 742 && n.x > a.car.x - 5 && n.x < 1300).sort((p, q) => p.x - q.x);
      assert(targets.length > 0, `路线 A｜正常行驶中自然发现沿街行走的路人（NPC #${targets[0]?.id}）`, JSON.stringify({ targets: targets.map(n => ({ id: n.id, x: n.x, y: n.y, money: n.money })) }));
      let currentTarget = targets[0]?.id ?? null; let readySince = null, reactionMarked = false, ticks = 0, attempts = 0, best = null; let elapsed = Date.now();
      while (Date.now() - elapsed < 9000 && a.state === 'playing') {
        a = await snap(); if (a.state !== 'playing') break;
        const c = a.car; const target = targets.find(n => n.id === currentTarget);
        if (!target) break;
        const dx = target.x - c.x; const wantSpeed = dx < 360 ? passSpeed : 190;
        if (c.speed > wantSpeed + 6) { await setKey('W', false); await setKey('S', true); } else if (c.speed < wantSpeed - 8) { await setKey('S', false); await setKey('W', true); } else { await setKey('W', false); await setKey('S', false); }
        if (a.ev.canRob) {
          if (!readySince) { readySince = Date.now(); reactionMarked = false; }
          ticks++; best = { targetId: a.ev.targetId, money: a.ev.targetMoney, speed: +c.speed.toFixed(1), kmh: c.speedKmh, hud: a.hud, x: +c.x.toFixed(1), y: +c.y.toFixed(1) };
          if (!reactionMarked && Date.now() - readySince >= REACTION_MS) {
            reactionMarked = true; attempts++;
            const before = await snap();
            if (before.ev.canRob) {
              const tPress = Date.now();
              await s.press('Space', ' ', 32, 28); await sleep(95);
              a = await snap();
              if (a.last && a.last.success) {
                success = { targetId: a.last.targetId, amount: a.last.amount, speedPx: +a.last.speed.toFixed(1), speedKmh: Math.round(a.last.speed * 0.36), reactionMs: tPress - readySince, pressLatencyMs: Date.now() - tPress, windowMs: Date.now() - readySince, ticks, x: +a.car.x.toFixed(1), y: +a.car.y.toFixed(1), hud: a.hud, hudCls: a.hudCls, cash: a.cash, stars: a.stars, robs: a.robs, carRobs: a.carRobs, state: a.state, driving: !!a.car, preMoney: before.ev.targetMoney };
                break;
              }
            }
          }
        } else { readySince = null; reactionMarked = false; }
        if (c.x > target.x + 100) break;
        await sleep(22);
      }
      if (!success) naturalLog.push({ route: routeName, failed: 'no_drive_by', best });
    } else {
      // 路线 B/C：纯追踪真实键控 —— 夜猫大道东行，到路口右转，沿 x770 或 x1190 继续南下寻找沿街目标
      const southX = routeName === 'B' ? 770 : 1190;
      const turnStartX = southX - 60;
      const wp = [
        { x: turnStartX - 70, y: 804, speed: 190 }, { x: turnStartX - 5, y: 804, speed: 72 },
        { x: turnStartX + 22, y: 808, speed: 62 }, { x: turnStartX + 42, y: 824, speed: 62 },
        { x: southX - 5, y: 848, speed: 62 }, { x: southX, y: 882, speed: 74 },
        { x: southX, y: 1520, speed: passSpeed },
      ];
      let wi = 0, hunting = false, readySince = null, reactionMarked = false, ticks = 0, attempts = 0, best = null, maxKmh = 0;
      const started = Date.now();
      while (wi < wp.length && Date.now() - started < 42000) {
        a = await snap(); if (a.state !== 'playing') break;
        const c = a.car; const w = wp[wi]; const dx = w.x - c.x, dy = w.y - c.y, dist = Math.hypot(dx, dy); const desired = Math.atan2(dy, dx); const err = norm(desired - c.angle);
        if (wi >= wp.length - 1) hunting = true;
        maxKmh = Math.max(maxKmh, c.speedKmh);
        let cap = w.speed;
        if (hunting) cap = passSpeed; else if (wp[wi + 1] && dist < 115) cap = Math.min(cap, wp[wi + 1].speed);
        if (c.speed > cap + 7) { await setKey('W', false); await setKey('S', true); } else if (c.speed > cap - 5) { await setKey('W', false); await setKey('S', false); } else { await setKey('S', false); await setKey('W', true); }
        if (err > 0.045) { await setKey('A', false); await setKey('D', true); } else if (err < -0.045) { await setKey('D', false); await setKey('A', true); } else { await setKey('A', false); await setKey('D', false); }
        if (hunting && a.ev.canRob) {
          if (!readySince) { readySince = Date.now(); reactionMarked = false; }
          ticks++; best = { targetId: a.ev.targetId, money: a.ev.targetMoney, speed: +c.speed.toFixed(1), kmh: c.speedKmh, hud: a.hud, x: +c.x.toFixed(1), y: +c.y.toFixed(1) };
          if (!reactionMarked && Date.now() - readySince >= REACTION_MS) {
            reactionMarked = true; attempts++;
            const before = await snap();
            if (before.ev.canRob) {
              const tPress = Date.now();
              await s.press('Space', ' ', 32, 28); await sleep(95);
              a = await snap();
              if (a.last && a.last.success) {
                success = { targetId: a.last.targetId, amount: a.last.amount, speedPx: +a.last.speed.toFixed(1), speedKmh: Math.round(a.last.speed * 0.36), reactionMs: tPress - readySince, pressLatencyMs: Date.now() - tPress, windowMs: Date.now() - readySince, ticks, x: +a.car.x.toFixed(1), y: +a.car.y.toFixed(1), hud: a.hud, hudCls: a.hudCls, cash: a.cash, stars: a.stars, robs: a.robs, carRobs: a.carRobs, state: a.state, driving: !!a.car, preMoney: before.ev.targetMoney, topSpeedKmh: maxKmh, wpReached: wi };
                break;
              }
            }
          }
        } else if (!a.ev.canRob) { readySince = null; reactionMarked = false; }
        if (dist < (wi === 0 ? 20 : 22)) { wi++; continue; }
        await sleep(22);
      }
      if (!success) naturalLog.push({ route: routeName, failed: 'no_drive_by', wi, best });
    }
    await releaseAll();
    if (success && success.state === 'playing') {
      await sleep(70);
      assert(success.speedPx > 35 && success.speedPx <= limit && success.speedKmh > 0 && success.speedKmh <= 32 && success.amount === success.preMoney && success.cash >= success.amount && success.stars >= 1 && success.robs >= 1 && success.carRobs >= 1 && success.driving, `路线 ${routeName}｜行驶中完成车窗抢劫：速度 ${success.speedPx}px/s（约 ${success.speedKmh}km/h，未停车、未超 ${limit}px/s），目标 #${success.targetId} 钱包 $${success.amount}，通缉 ${success.stars}★`, JSON.stringify(success));
      assert(success.hud.includes('得手 +$' + success.amount) && success.hud.includes('通缉 +1★') && success.hudCls.includes('is-crime-ok'), `路线 ${routeName}｜真实按空格后 HUD 即时反馈得手金额、通缉 +1★ 与成功态`, JSON.stringify({ hud: success.hud, cls: success.hudCls }));
      assert(success.reactionMs >= REACTION_MS - 15 && success.windowMs < 1400 && success.ticks >= 2, `路线 ${routeName}｜可抢侧窗不是一闪而过：看到提示后等了 ${success.reactionMs}ms（约 ${REACTION_MS}ms 反应延迟）再按空格仍成功，从就绪到得手共 ${success.windowMs}ms（观察到 ${success.ticks} 帧）`, JSON.stringify({ reactionMs: success.reactionMs, pressLatencyMs: success.pressLatencyMs, windowMs: success.windowMs, ticks: success.ticks }));
      // 加速驶离警察：沿当前道路前进约 2.2 秒；全程真实 W，不重新摆位
      await setKey('W', true); await sleep(2200); await releaseAll(); await sleep(40);
      const end = await snap();
      const copDist = end.cops.length ? Math.min(...end.cops.map(c => Math.hypot(c.x - end.car.x, c.y - end.car.y))) : null;
      escape = { state: end.state, stars: end.stars, cash: end.cash, x: end.car.x, y: end.car.y, speed: end.car.speed, chaseCops: end.cops.length, policeCars: end.policeCars, nearestCopDist: copDist === null ? null : +copDist.toFixed(1), timeAfterRobMs: 2200 };
      assert(escape.state === 'playing' && escape.cash === success.cash && escape.speed > 100 && escape.chaseCops >= 3 && (copDist === null || copDist > 40), `路线 ${routeName}｜得手后踩油门逃跑约 2.2 秒：仍未被捕（state=playing），现金 $${escape.cash} 保留，${escape.chaseCops} 名警员在追、车辆仍在 ${Math.round(escape.speed)}px/s 行驶`, JSON.stringify(escape));
      try { await s.screenshot('v31-natural-route' + routeName); } catch {}
    } else {
      assert(false, `路线 ${routeName}｜自然游玩：200ms 反应下在行驶中完成车窗抢劫`, JSON.stringify({ success, naturalLog: naturalLog.slice(-1) }));
    }
    assert(s.errors.length === 0, `路线 ${routeName}｜真实键鼠流程无未捕获异常 / console.error`, JSON.stringify(s.errors.slice(0, 3)));
    routes.push({ route: routeName, success, escape, errors: s.errors.length });
  }
  console.log('\nNATURAL SUMMARY');
  for (const r of routes) console.log(JSON.stringify({ route: r.route, speedAtRobKmh: r.success?.speedKmh, reactionMs: r.success?.reactionMs, windowMs: r.success?.windowMs, targetId: r.success?.targetId, escapeState: r.escape?.state, endX: r.escape?.x, endY: r.escape?.y, remainingCops: r.escape?.chaseCops }));
  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  process.exitCode = 3;
} finally {
  await releaseAll();
  await s.close();
}

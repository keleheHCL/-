// 深度稳健性测试：寻路追捕、藏身处可达性、按钮操作、全城缩略图
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const shots = path.join(here, '..', 'screenshots', '_test'); fs.mkdirSync(shots, { recursive: true });
const results = [];
const assert = (cond, name, detail = '') => { results.push({ ok: !!cond, name }); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : '')); };

const s = await launch({ width: 1440, height: 900, port: 9336, name: 'torture' });
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(500);

  // ---------- 全城地图缩略图 ----------
  const dataUrl = await s.eval('__NEON_HEIST__.mapPreview(1400)');
  fs.writeFileSync(path.join(shots, '30-city-map.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));

  // ---------- 藏身处（和中央广场）在寻路网格中可达 ----------
  const reach = await s.eval(`(() => {
    const H = __NEON_HEIST__; H.restart();
    return H.city.hideouts.map(h => ({ name: h.name, atCenter: H.flowAt(h.x + h.w/2, h.y + h.h/2), atCenterMinusY: H.flowAt(h.x + h.w/2, h.y + h.h - 9) }));
  })()`);
  assert(reach.every(h => h.atCenter.walkable && h.atCenter.dist > 0) && reach.every(h => h.atCenterMinusY.walkable && h.atCenterMinusY.dist > 0), '4 个藏身处中心在流场中均可达', JSON.stringify(reach.map(h => ({ name: h.name, dist: h.atCenter.dist, bottom: h.atCenterMinusY.walkable }))));

  // ---------- 追捕稳健性：不同位置与星级，静止玩法最终都会被追上 ----------
  const torture = await s.eval(`(() => {
    const H = __NEON_HEIST__;
    const spots = [[560, 770], [770, 770], [980, 350], [350, 1610], [1190, 770], [1610, 1190], [770, 1400], [1400, 1610], [350, 980]];
    const out = [];
    for (const [x, y] of spots) {
      for (const k of [1, 3, 5]) {
        H.restart(); H.teleport(x, y); H.setStars(k);
        let t = 0, minD = Infinity;
        while (H.state === 'playing' && t < 28) {
          H.simulate(0.25); t += 0.25;
          const a = H.snapshot;
          for (const c of a.cops) if (c.status === 'chase') minD = Math.min(minD, Math.hypot(c.x - a.player.x, c.y - a.player.y));
        }
        const a = H.snapshot;
        out.push({ x, y, k, state: a.state, t: +a.time.toFixed(1), minD: +minD.toFixed(1), chase: a.cops.filter(c => c.status === 'chase').length });
      }
    }
    return out;
  })()`);
  const notCaught = torture.filter(t => t.state !== 'over');
  assert(notCaught.length === 0, '9 个位置 × 1/3/5 星：27 次静止测试全部被警员追上逮捕（追击寻路不卡死）', 'time max=' + Math.max(...torture.map(t => t.t)) + 's; fails=' + JSON.stringify(notCaught));
  const speedEvidence = await s.eval(`(() => {
    const H = __NEON_HEIST__; H.restart(); H.teleport(770, 770); H.setStars(5);
    const p = H.snapshot; H.simulate(0.12); const q = H.snapshot;
    return p.cops.filter((c,i) => c.status === 'chase').map(c => { const b = q.cops.find(v => v.id === c.id); return +Math.hypot(b.x - c.x, b.y - c.y).toFixed(1); }).slice(0, 5);
  })()`);
  console.log('INFO  5星警员 0.12s 位移样本(px):', JSON.stringify(speedEvidence));

  // ---------- 警员不进入藏身处、不在藏身处内逮捕 ----------
  const inside = await s.eval(`(() => {
    const H = __NEON_HEIST__; H.restart(); H.teleport(160, 1010); H.setStars(5);
    H.simulate(6.0);
    const a = H.snapshot; const h = H.city.hideouts.find(v => v.name === '西岸公园');
    const intruders = a.cops.filter(c => c.x >= h.x && c.x <= h.x + h.w && c.y >= h.y && c.y <= h.y + h.h);
    return { state: a.state, stars: a.stars, inH: a.inHideout, intruders: intruders.length, near: a.cops.filter(c => c.status !== 'retreat').map(c => +Math.min(Math.hypot(c.x - h.x, c.y - h.y), 50).toFixed(1)).slice(0, 4) };
  })()`);
  assert(inside.state === 'playing' && inside.stars === 0 && inside.inH === true && inside.intruders === 0, '5 星追兵围到藏身处外也不会进入抓人；藏够后安全归零', JSON.stringify(inside));

  // ---------- 所有警员移动时都不应卡进建筑（抽查追捕过程） ----------
  const wallCheck = await s.eval(`(() => {
    const H = __NEON_HEIST__; H.restart(); H.teleport(770, 980); H.setStars(4);
    let sample = 0, blockedSamples = 0;
    for (let i = 0; i < 12 && H.state === 'playing'; i++) {
      H.simulate(0.25);
      for (const c of H.snapshot.cops) { if (c.status === 'retreat') continue; sample++; if (H.blocked(c.x, c.y, 13.5)) blockedSamples++; }
    }
    return { sample, blockedSamples, state: H.state };
  })()`);
  assert(wallCheck.blockedSamples === 0 && wallCheck.sample > 50, '追捕过程中警员采样点全部位于可行走区域（不穿建筑）', JSON.stringify(wallCheck));

  // ---------- 暂停浮层按钮：继续 / 重新开始 ----------
  await s.eval('__NEON_HEIST__.restart()'); await sleep(100);
  await s.press('KeyP', 'p', 80); await sleep(160);
  let r = await s.eval('(() => { const b=document.getElementById("resumeBtn").getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}; })()');
  await s.click(r.x, r.y); await sleep(150);
  assert((await s.eval('__NEON_HEIST__.state')) === 'playing', '点击暂停面板“继续行动”恢复游戏');
  // 抢一笔再暂停重开
  await s.eval('__NEON_HEIST__.placeNearNpc(2)'); await sleep(340); await s.press('Space', ' ', 32); await sleep(180);
  await s.press('KeyP', 'p', 80); await sleep(160);
  r = await s.eval('(() => { const b=document.getElementById("restartFromPauseBtn").getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}; })()');
  await s.click(r.x, r.y); await sleep(250);
  const restarted = await s.eval('({state:__NEON_HEIST__.state, cash:__NEON_HEIST__.snapshot.cash, stars:__NEON_HEIST__.snapshot.stars, pauseHidden:document.getElementById("pauseScreen").hidden})');
  assert(restarted.state === 'playing' && restarted.cash === 0 && restarted.stars === 0 && restarted.pauseHidden, '点击暂停面板“重新开始这一票”清零并继续', JSON.stringify(restarted));

  // ---------- 按钮静音 ----------
  r = await s.eval('(() => { const b=document.getElementById("muteBtn").getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}; })()');
  await s.click(r.x, r.y); await sleep(100);
  assert((await s.eval('__NEON_HEIST__.snapshot.muted')) === true, '点击右上角按钮静音');
  await s.click(r.x, r.y); await sleep(100);
  assert((await s.eval('__NEON_HEIST__.snapshot.muted')) === false, '再次点击恢复声音');

  // ---------- 重开按钮（结算浮层） ----------
  await s.eval(`(() => { const H=__NEON_HEIST__; H.restart(); H.teleport(560, 770); H.setStars(3); while(H.state==='playing') H.simulate(0.25); })()`);
  await sleep(220);
  r = await s.eval('(() => { const b=document.getElementById("restartBtn").getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}; })()');
  console.log('restart button rect', JSON.stringify(r));
  await s.click(r.x, r.y); await sleep(280);
  const afterClick = await s.eval('({state:__NEON_HEIST__.state, cash:__NEON_HEIST__.snapshot.cash, overHidden:document.getElementById("overScreen").hidden})');
  assert(afterClick.state === 'playing' && afterClick.cash === 0 && afterClick.overHidden, '点击结算浮层“再干一票”重新开始', JSON.stringify(afterClick));

  // ---------- 真实键盘 Enter（暂停时继续）与 Esc 暂停 ----------
  await s.press('Escape', 'Escape', 27); await sleep(160);
  assert((await s.eval('__NEON_HEIST__.state')) === 'paused', 'Esc 暂停');
  await s.press('Enter', 'Enter', 13); await sleep(160);
  assert((await s.eval('__NEON_HEIST__.state')) === 'playing', '暂停时 Enter 继续');

  assert(s.errors.length === 0, '稳健性测试期间无 JS 报错', JSON.stringify(s.errors.slice(0, 4)));
  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  try { await s.screenshot('99-torture-error'); } catch {}
  process.exitCode = 3;
} finally {
  await s.close();
}

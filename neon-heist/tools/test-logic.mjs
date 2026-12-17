// 黑盒 + 调试接口的行为测试（真实 Edge 无头渲染）
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const results = [];
const assert = (cond, name, detail = '') => {
  results.push({ ok: !!cond, name, detail });
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
};
const SHOT = (n) => path.join(here, 'shots', n + '.png');

const s = await launch({ width: 1440, height: 900, port: 9335, name: 'logic' });
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(500);

  // ---------- 1. 加载与地图自洽 ----------
  const validate = await s.eval('__NEON_HEIST__.validateCity()');
  const city = await s.eval('__NEON_HEIST__.city');
  assert(validate.length === 0, '地图自检无重叠/越界/出生点被挡', JSON.stringify(validate));
  assert(city.blocks === 25 && city.buildings > 80 && city.roads === 4 && city.hideouts.length === 4, '城市结构 25 街区 / 4 道路 / 4 藏身处', JSON.stringify({ blocks: city.blocks, buildings: city.buildings, hideouts: city.hideouts.map(h => h.name) }));
  assert(s.errors.length === 0, '加载后无 JS 报错', JSON.stringify(s.errors));
  const resources = await s.eval(`({scripts: document.scripts.length, links: document.querySelectorAll('link').length, imgs: document.querySelectorAll('img').length, res: performance.getEntriesByType('resource').length})`);
  assert(resources.scripts === 1 && resources.links === 0 && resources.imgs === 0 && resources.res === 0, '单文件、零外部资源请求', JSON.stringify(resources));
  await s.screenshot('20-start');

  // ---------- 2. 点击按钮开始，开始说明消失 ----------
  const rect = await s.eval('(() => { const r = document.getElementById("startBtn").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
  await s.click(rect.x, rect.y);
  await sleep(250);
  let st = await s.eval('__NEON_HEIST__.snapshot');
  const overlays = await s.eval('({start:document.getElementById("startScreen").hidden, pause:document.getElementById("pauseScreen").hidden, over:document.getElementById("overScreen").hidden, prompt:document.getElementById("prompt").classList.contains("visible"), promptText:document.getElementById("prompt").textContent})');
  assert(st.state === 'playing' && overlays.start === true && overlays.pause && overlays.over, '点击“开始行动”进入游戏并隐藏开始界面', JSON.stringify({ state: st.state, overlays }));
  assert(overlays.prompt && overlays.promptText.includes('SPACE'), '开局靠近路人自动出现空格抢钱提示', overlays.promptText);
  await sleep(300);
  await s.screenshot('21-play-start');

  // ---------- 3. 空格抢钱：加钱、加星、警察变多并追捕 ----------
  await s.press('Space', ' ', 32);
  await sleep(120);
  await s.screenshot('22-loot');
  await sleep(450);
  st = await s.eval('__NEON_HEIST__.snapshot');
  const hud1 = await s.eval(`({cash:document.getElementById('cashValue').textContent, robs:document.getElementById('robCount').textContent, lit:document.querySelectorAll('.star.lit').length, wanted:document.getElementById('wantedText').textContent, banner:document.getElementById('banner').textContent, prompt:document.getElementById('prompt').textContent})`);
  assert(st.robs === 1 && st.cash > 0 && st.stars === 1, '空格抢到第一笔钱并获得 1 星通缉', JSON.stringify({ cash: st.cash, robs: st.robs, stars: st.stars }));
  assert(st.npcs[0].money === 0 && st.npcs[0].refill > 20, '被抢行人的钱包清空并进入补钱冷却', JSON.stringify(st.npcs[0]));
  assert(st.cops.length === 3 && st.cops.every(c => c.status === 'chase'), '1 星时警力增援到 3 人并全部追捕', JSON.stringify(st.cops));
  assert(hud1.cash === st.cash.toLocaleString('en-US') && hud1.robs === '1' && hud1.lit === 1, 'HUD 金钱、得手次数、通缉星同步', JSON.stringify(hud1));
  assert(hud1.wanted.includes('3 名警员') && hud1.banner.includes('通缉等级'), 'HUD 通缉说明与广播同步', JSON.stringify({ wanted: hud1.wanted, banner: hud1.banner }));
  await s.screenshot('23-after-loot');

  // ---------- 4. 第二次抢劫 → 2 星 / 5 名追兵 ----------
  await s.eval('__NEON_HEIST__.placeNearNpc(2)');
  await sleep(360); // 越过挥击冷却
  await s.press('Space', ' ', 32);
  await sleep(250);
  st = await s.eval('__NEON_HEIST__.snapshot');
  assert(st.state === 'playing' && st.stars === 2 && st.robs === 2 && st.cops.filter(c => c.status === 'chase').length === 5, '第二次抢钱升到 2 星、追兵增加到 5 名', JSON.stringify({ state: st.state, stars: st.stars, robs: st.robs, chase: st.cops.filter(c => c.status === 'chase').length }));

  // ---------- 5. 暂停 / 继续（真实键盘） ----------
  await s.press('KeyP', 'p', 80);
  await sleep(180);
  let pause1 = await s.eval('({state:__NEON_HEIST__.state, hidden:document.getElementById("pauseScreen").hidden, t:__NEON_HEIST__.snapshot.time})');
  await sleep(350);
  let pause2 = await s.eval('({state:__NEON_HEIST__.state, hidden:document.getElementById("pauseScreen").hidden, t:__NEON_HEIST__.snapshot.time})');
  assert(pause1.state === 'paused' && pause1.hidden === false && Math.abs(pause2.t - pause1.t) < 0.02, '按 P 暂停：显示暂停浮层且游戏时间冻结', JSON.stringify({ pause1, pause2 }));
  await s.screenshot('24-paused');
  await s.press('KeyP', 'p', 80);
  await sleep(180);
  st = await s.eval('__NEON_HEIST__.snapshot');
  const pauseHidden = await s.eval('document.getElementById("pauseScreen").hidden');
  assert(st.state === 'playing' && pauseHidden === true && st.time > pause2.t, '再按 P 继续行动', JSON.stringify({ state: st.state, t: st.time, hidden: pauseHidden }));

  // ---------- 6. 移动：WASD + 方向键（真实按键） ----------
  const fresh = async () => { await s.eval('__NEON_HEIST__.restart()'); await sleep(80); };
  await fresh();
  let a = await s.eval('__NEON_HEIST__.snapshot.player');
  await s.keyDown('KeyD', 'd', 68); await sleep(380); await s.keyUp('KeyD', 'd', 68); await sleep(60);
  let b = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(b.x - a.x > 55 && Math.abs(b.y - a.y) < 3, 'D 键向右移动', JSON.stringify({ from: a, to: b }));
  await fresh();
  a = await s.eval('__NEON_HEIST__.snapshot.player');
  await s.keyDown('KeyW', 'w', 87); await sleep(300); await s.keyUp('KeyW', 'w', 87); await sleep(60);
  b = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(a.y - b.y > 30 && Math.abs(b.x - a.x) < 3, 'W 键向上移动', JSON.stringify({ dx: +(b.x - a.x).toFixed(1), dy: +(b.y - a.y).toFixed(1) }));
  await fresh();
  a = await s.eval('__NEON_HEIST__.snapshot.player');
  await s.keyDown('ArrowLeft', 'ArrowLeft', 37); await sleep(320); await s.keyUp('ArrowLeft', 'ArrowLeft', 37); await sleep(60);
  b = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(b.x - a.x < -35, '方向键 ← 移动', JSON.stringify({ dx: +(b.x - a.x).toFixed(1) }));
  await s.keyDown('ArrowDown', 'ArrowDown', 40); await sleep(280); await s.keyUp('ArrowDown', 'ArrowDown', 40); await sleep(60);
  const c = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(c.y - b.y > 25, '方向键 ↓ 移动', JSON.stringify({ dy: +(c.y - b.y).toFixed(1) }));
  // 斜向移动归一化：同时按 S+D，不应超过直线速度
  await fresh();
  a = await s.eval('__NEON_HEIST__.snapshot.player');
  await s.keyDown('KeyS', 's', 83); await s.keyDown('KeyD', 'd', 68); await sleep(400); await s.keyUp('KeyS', 's', 83); await s.keyUp('KeyD', 'd', 68); await sleep(80);
  b = await s.eval('__NEON_HEIST__.snapshot.player');
  const diag = Math.hypot(b.x - a.x, b.y - a.y);
  assert(b.x > a.x + 30 && b.y > a.y + 30 && diag < 238 * 0.48, 'S+D 斜向移动且速度归一化', JSON.stringify({ dx: +(b.x - a.x).toFixed(1), dy: +(b.y - a.y).toFixed(1), dist: +diag.toFixed(1) }));

  // ---------- 7. 建筑碰撞：撞墙停下、可沿墙滑动 ----------
  await fresh();
  // 3.1：北侧 y=350 道路拓宽为 152px，白鹭公寓整体内收 14px（新上沿 y=430，原 y=416）；碰撞断言按新墙位同步，要求不变：贴墙停下、可沿墙滑
  await s.eval('__NEON_HEIST__.teleport(490, 412)');
  await s.keyDown('ArrowDown', 'ArrowDown', 40); await sleep(520); await s.keyUp('ArrowDown', 'ArrowDown', 40); await sleep(80);
  const wall = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(wall.y <= 416.05 && wall.y >= 414.5 && Math.abs(wall.x - 490) < 1, '向下撞白鹭公寓（上沿 y=430）：停在 y≈416 不穿墙', JSON.stringify(wall));
  await s.keyDown('ArrowRight', 'ArrowRight', 39); await sleep(380); await s.keyUp('ArrowRight', 'ArrowRight', 39); await sleep(80);
  const slide = await s.eval('__NEON_HEIST__.snapshot.player');
  assert(slide.x > 515 && Math.abs(slide.y - wall.y) < 2.5, '贴墙时按 → 能沿墙面滑动', JSON.stringify({ from: { x: +wall.x.toFixed(1), y: +wall.y.toFixed(1) }, to: slide }));

  // ---------- 8. 各星级警力数量 ----------
  const forceCounts = await s.eval(`(() => {
    const res = [];
    for (let k = 1; k <= 5; k++) { __NEON_HEIST__.restart(); __NEON_HEIST__.setStars(k); const n = __NEON_HEIST__.snapshot; res.push({ stars: k, total: n.cops.length, chase: n.cops.filter(c => c.status === 'chase').length }); }
    __NEON_HEIST__.restart(); const n0 = __NEON_HEIST__.snapshot;
    return { res, patrolAt0: n0.cops.length, patrolStatus: n0.cops.map(c => c.status) };
  })()`);
  assert(JSON.stringify(forceCounts.res.map(v => v.chase)) === JSON.stringify([3, 5, 7, 10, 13]) && forceCounts.res.every(v => v.total === v.chase), '通缉 1~5 星追捕警员数分别为 3/5/7/10/13', JSON.stringify(forceCounts.res));
  assert(forceCounts.patrolAt0 === 2 && forceCounts.patrolStatus.every(v => v === 'patrol'), '0 星时是 2 名巡逻警', JSON.stringify(forceCounts.patrolStatus));

  // ---------- 9. 五星封顶：满星后再抢仍加钱，但星不再涨 ----------
  const cap = await s.eval(`(() => {
    __NEON_HEIST__.restart();
    __NEON_HEIST__.setStars(5);
    const before = __NEON_HEIST__.snapshot;
    __NEON_HEIST__.placeNearNpc(2);
    const ok = __NEON_HEIST__.attack();
    const after = __NEON_HEIST__.snapshot;
    return { ok, before: { cash: before.cash, stars: before.stars }, after: { cash: after.cash, stars: after.stars, robs: after.robs, cops: after.cops.length }, state: __NEON_HEIST__.state };
  })()`);
  assert(cap.ok && cap.after.cash > cap.before.cash && cap.after.robs === 1 && cap.after.stars === 5 && cap.after.cops === 13, '5 星封顶：再抢仍加钱、得手数 +1，但星数与追兵不再增加', JSON.stringify(cap));

  // ---------- 10. 藏身处：暂停重置进度、逐颗消星、0 星脱身、追兵撤离、藏身中不被捕 ----------
  const hide = await s.eval(`(() => {
    const H = __NEON_HEIST__;
    H.restart(); H.teleport(160, 1010); H.setStars(2);
    H.simulate(0.45);
    const p1 = H.snapshot;
    H.teleport(560, 770); H.simulate(0.08);
    const p2 = H.snapshot;
    H.teleport(160, 1010); H.simulate(0.90);
    const p3 = H.snapshot;
    H.simulate(1.70); // 累计 2.60s：2 星应正好消完
    const p4 = H.snapshot;
    H.simulate(2.3);
    const p5 = H.snapshot;
    H.teleport(560, 770); H.simulate(0.10);
    const p6 = H.snapshot;
    return {
      p1: { t: p1.time, timer: p1.hideTimer, stars: p1.stars, inH: p1.inHideout, hideout: p1.hideout, state: p1.state },
      p2: { timer: p2.hideTimer, stars: p2.stars, inH: p2.inHideout },
      p3: { timer: p3.hideTimer, stars: p3.stars, chase: p3.cops.filter(c => c.status === 'chase').length, state: p3.state },
      p4: { timer: p4.hideTimer, stars: p4.stars, cops: p4.cops.map(c => c.status), state: p4.state, inH: p4.inHideout },
      p5: { cops: p5.cops.map(c => c.status), state: p5.state, stars: p5.stars },
      p6: { state: p6.state, inH: p6.inHideout, stars: p6.stars },
    };
  })()`);
  assert(hide.p1.inH === true && hide.p1.hideout === '西岸公园' && hide.p1.timer > 0.4 && hide.p1.stars === 2 && hide.p1.state === 'playing', '进入绿色藏身处：开始累积消星进度', JSON.stringify(hide.p1));
  assert(hide.p2.inH === false && hide.p2.timer === 0 && hide.p2.stars === 2, '离开藏身处：进度清零，通缉星不减少', JSON.stringify(hide.p2));
  assert(hide.p3.stars === 1 && hide.p3.chase === 3 && hide.p3.state === 'playing', '藏够 0.85 秒消掉第 1 颗星（2→1），追兵同步减少到 3 名', JSON.stringify(hide.p3));
  assert(hide.p4.stars === 0 && hide.p4.state === 'playing' && hide.p4.inH === true && hide.p4.cops.every(v => v !== 'chase'), '连续 2 颗星后归零：脱身成功，追兵全部撤退，藏身中不被捕', JSON.stringify(hide.p4));
  assert(hide.p5.state === 'playing' && hide.p5.stars === 0 && hide.p5.cops.includes('patrol'), '藏身处内继续等待：追兵离开、巡逻警重新上岗', JSON.stringify(hide.p5));
  assert(hide.p6.state === 'playing' && hide.p6.inH === false && hide.p6.stars === 0, '0 星后离开藏身处仍安全（巡警在远处）', JSON.stringify(hide.p6));

  // ---------- 11. 藏身中截屏 ----------
  await s.eval(`(() => { const H = __NEON_HEIST__; H.restart(); H.teleport(160, 1010); H.setStars(3); H.simulate(0.52); })()`);
  await sleep(90);
  const hideSnap = await s.eval(`({state:__NEON_HEIST__.state, stars:__NEON_HEIST__.snapshot.stars, prompt:document.getElementById('prompt').textContent, barTransform:document.querySelector('.prompt-bar i')?.style.transform || ''})`);
  assert(hideSnap.state === 'playing' && hideSnap.stars === 3 && hideSnap.prompt.includes('屏住呼吸'), '藏身中 HUD 显示进度提示', JSON.stringify(hideSnap));
  await s.screenshot('25-hiding');

  // ---------- 12. 追捕、绕过建筑并最终逮捕 ----------
  const chase = await s.eval(`(() => {
    const H = __NEON_HEIST__;
    H.restart(); H.teleport(560, 770); H.setStars(4);
    const s0 = H.snapshot;
    H.simulate(0.9);
    const s1 = H.snapshot;
    const d = (o) => Math.min(...o.cops.filter(c => c.status === 'chase').map(c => Math.hypot(c.x - o.player.x, c.y - o.player.y)));
    return { state0: s0.state, state1: s1.state, cops0: s0.cops.filter(c => c.status === 'chase').length, cops1: s1.cops.filter(c => c.status === 'chase').length, minD0: +d(s0).toFixed(1), minD1: +d(s1).toFixed(1) };
  })()`);
  assert(chase.state0 === 'playing' && chase.cops0 === 10 && chase.cops1 === 10 && chase.minD1 < chase.minD0 - 30, '4 星追捕：10 名警员沿寻路向玩家逼近', JSON.stringify(chase));

  const arrestCase = await s.eval(`(() => {
    const H = __NEON_HEIST__;
    H.restart();
    H.placeNearNpc(2); H.attack(); H.simulate(0.4);
    const mid = H.snapshot;
    H.teleport(770, 980); H.setStars(3);
    let ticks = 0; while (H.state === 'playing' && ticks < 30) { H.simulate(0.5); ticks++; }
    const end = H.snapshot;
    return { cash: mid.cash, robs: mid.robs, state: end.state, time: end.time, stars: end.stars, ticks, closeCops: end.cops.filter(c => c.status !== 'retreat' && Math.hypot(c.x - end.player.x, c.y - end.player.y) < 50).length };
  })()`);
  await sleep(200);
  const overUi = await s.eval(`(() => { const g=id=>document.getElementById(id); return {hidden: g('overScreen').hidden, title:g('overTitle').textContent, cash:g('overCash').textContent, robs:g('overRobs').textContent, stars:g('overStars').textContent, time:g('overTime').textContent, verdict:g('overVerdict').textContent, state:__NEON_HEIST__.state}; })()`);
  assert(arrestCase.state === 'over' && arrestCase.stars >= 3 && arrestCase.closeCops >= 1, '被警员靠近后立即遭到逮捕（state=over）', JSON.stringify(arrestCase));
  assert(overUi.state === 'over' && overUi.hidden === false && overUi.title === '你被逮捕了', '显示“你被逮捕了”结算浮层', JSON.stringify(overUi));
  assert(overUi.cash.replace(/\s/g, '') === '$' + arrestCase.cash.toLocaleString('en-US') && overUi.robs === arrestCase.robs + ' 次', '结算浮层突出显示本次赚到的钱及得手次数', JSON.stringify({ expected: arrestCase.cash, cashText: overUi.cash, robsText: overUi.robs }));
  assert(overUi.stars.endsWith('★') && /^\d\d:\d\d$/.test(overUi.time) && overUi.verdict.length > 4, '结算显示最高通缉、存活时间与评价', JSON.stringify({ stars: overUi.stars, time: overUi.time, verdict: overUi.verdict }));
  await s.screenshot('26-busted');

  // ---------- 13. 被逮捕后按 R 再来一局 ----------
  await s.press('KeyR', 'r', 82);
  await sleep(300);
  const afterR = await s.eval(`({state:__NEON_HEIST__.state, cash:__NEON_HEIST__.snapshot.cash, stars:__NEON_HEIST__.snapshot.stars, robs:__NEON_HEIST__.snapshot.robs, overHidden:document.getElementById('overScreen').hidden, hudCash:document.getElementById('cashValue').textContent, lit:document.querySelectorAll('.star.lit').length})`);
  assert(afterR.state === 'playing' && afterR.cash === 0 && afterR.stars === 0 && afterR.robs === 0 && afterR.overHidden === true && afterR.hudCash === '0' && afterR.lit === 0, '结算界面按 R 重开：金钱、通缉与 HUD 全部清零', JSON.stringify(afterR));

  // ---------- 14. 空钱包不能反复刷钱 + 空钱包会重新鼓起 ----------
  const empty = await s.eval(`(() => {
    const H = __NEON_HEIST__;
    H.restart();
    const n0 = H.snapshot.npcs[0];
    H.placeNearNpc(n0.id); const ok1 = H.attack(); H.simulate(0.4);
    const mid = H.snapshot;
    // 仍然站在这个路人附近（他惊慌快走 0.4s 后大约移动了 35px）
    H.placeNearNpc(n0.id); const ok2 = H.attack(); H.simulate(0.4);
    const after = H.snapshot;
    H.teleport(160, 1010); // 藏起来补星，顺便快进 39 秒等待钱包回血（藏身处内不会被捕）
    H.simulate(39);
    const later = H.snapshot;
    return { ok1, ok2, cashAfterFirst: mid.cash, robsAfterEmptyTry: after.robs, cashAfterEmptyTry: after.cash, refillAfter39: later.npcs[0].refill, moneyAfter39: later.npcs[0].money, stateAfter39: later.state, starsAfter39: later.stars };
  })()`);
  assert(empty.ok1 && empty.ok2 === false && empty.robsAfterEmptyTry === 1 && empty.cashAfterEmptyTry === empty.cashAfterFirst, '同一个空钱包按空格不能重复得手', JSON.stringify(empty));
  assert(empty.stateAfter39 === 'playing' && empty.refillAfter39 === 0 && empty.moneyAfter39 > 0 && empty.starsAfter39 === 0, '冷却结束后路人钱包重新鼓起（可再次被抢）', JSON.stringify({ refill: empty.refillAfter39, money: empty.moneyAfter39, stars: empty.starsAfter39 }));

  // ---------- 15. 静音按钮 / M 键 ----------
  await s.eval('__NEON_HEIST__.restart()');
  await sleep(100);
  await s.press('KeyM', 'm', 77); await sleep(120);
  let mute = await s.eval(`({muted:__NEON_HEIST__.snapshot.muted, pressed:document.getElementById('muteBtn').getAttribute('aria-pressed'), label:document.getElementById('muteBtn').getAttribute('aria-label')})`);
  assert(mute.muted === true && mute.pressed === 'true' && mute.label.includes('打开声音'), '按 M 静音：状态与按钮无障碍属性同步', JSON.stringify(mute));
  await s.press('KeyM', 'm', 77); await sleep(120);
  mute = await s.eval(`({muted:__NEON_HEIST__.snapshot.muted, pressed:document.getElementById('muteBtn').getAttribute('aria-pressed')})`);
  assert(mute.muted === false && mute.pressed === 'false', '再按 M 恢复声音', JSON.stringify(mute));

  // ---------- 16. 最终错误收集 ----------
  await sleep(250);
  assert(s.errors.length === 0, '完整流程运行期间没有未捕获异常/console.error', JSON.stringify(s.errors.slice(0, 5)));

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  if (failed.length) process.exitCode = 2;
} catch (err) {
  console.error('TEST HARNESS ERROR:', err && err.stack || err);
  try { await s.screenshot('99-error'); } catch {}
  process.exitCode = 3;
} finally {
  await s.close();
}

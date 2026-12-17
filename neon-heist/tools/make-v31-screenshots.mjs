// 生成 3.1 的 README 预览截图（真实无头 Edge 渲染；用调试接口摆出便于展示的构图与时机，不改规则）
// 用法：node tools/make-v31-screenshots.mjs
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const shotDir = path.resolve(here, '..', 'screenshots');
const s = await launch({ width: 1440, height: 900, port: 9377, name: 'v31shots' });
const save = async (name) => {
  const file = path.join(shotDir, name);
  const buf = await s.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(file, Buffer.from(buf.data, 'base64'));
  console.log('saved', name, fs.statSync(file).size);
};
const brief = (label) => s.eval(`(() => { const a=__NEON_HEIST__.snapshot; const c=a.drivingCar; return ${JSON.stringify(label)}+': '+JSON.stringify({ state:a.state, stars:a.stars, cash:a.cash, hud:document.getElementById('driveInteract').textContent, drive:document.getElementById('driveState').textContent, speed:document.getElementById('driveSpeed').textContent, car:c&&{x:+c.x.toFixed(1),y:+c.y.toFixed(1),speedKmh:c.speedKmh,heading:+(c.angle*180/Math.PI).toFixed(1),lat:+c.lateralSpeed.toFixed(1)} }); })()`);
try {
  await s.goto(pathToFileURL(outPath).href); await s.viewport(1440, 900, 1); await sleep(1000);
  // 1) 开始界面（3.1 指南）
  await save('start.png');
  await s.eval('__NEON_HEIST__.start()'); await sleep(2600); // 等开局广播自然淡出

  // 2) 行驶中车窗抢劫：提前量 ~26 km/h，车没停，HUD 绿色成功态
  await s.eval(`(() => { const H=__NEON_HEIST__;
    for (const n of H.snapshot.npcs) { if (n.id===1) H.placeNpcAt(n.id,770,820,0); else H.placeNpcAt(n.id,1850+(n.id%6)*16,470+Math.floor(n.id/6)*22,0); }
    H.placeNearCar(2); H.enterCar(2); H.teleportCar(2,770,770,0,0,0); H.simulate(0.45);
    H.teleportCar(2,770,770,0,72,0); H.simulate(0.02); H.simulateCarRobbery(); H.simulate(0.06);
  })()`);
  await sleep(70); console.log(await brief('rolling')); await save('v31-rolling-rob.png');

  // 3) 北仓大道：152px 多车宽路 + 东岸大道大路口（约 100 km/h 驶过）
  await s.eval('__NEON_HEIST__.holdKeys([]); __NEON_HEIST__.restart()'); await sleep(2550);
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(2); H.enterCar(2); H.teleportCar(2,820,350,0,0,0); H.simulate(0.15); H.holdKeys(['KeyW']); H.simulate(1.1); H.holdKeys([]); H.simulate(0.02); })()`);
  await sleep(60); console.log(await brief('boulevard')); await save('v31-boulevard.png');

  // 4) 北仓货运广场：手刹甩尾掉头中
  await s.eval('__NEON_HEIST__.holdKeys([]); __NEON_HEIST__.restart()'); await sleep(2550);
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(2); H.enterCar(2); H.teleportCar(2,480,390,-Math.PI/2,0,0); H.simulate(0.1);
    H.holdKeys(['KeyW']); H.simulate(0.65,0.05); H.holdKeys(['KeyW','ShiftLeft','KeyD']); H.simulate(1.0,0.05); H.simulate(0.02); })()`);
  await sleep(70); console.log(await brief('north-yard')); await save('v31-north-yard.png');
  await s.eval('__NEON_HEIST__.holdKeys([])');

  // 5) 南港货车场：雾港蓝驶入后手刹掉头
  await s.eval('__NEON_HEIST__.holdKeys([]); __NEON_HEIST__.restart()'); await sleep(2550);
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(5); H.enterCar(5); H.teleportCar(5,1610,1800,0,0,0); H.simulate(0.15);
    H.holdKeys(['KeyW']); H.simulate(0.8,0.05); H.holdKeys(['KeyW','ShiftLeft','KeyD']); H.simulate(1.2,0.05); H.simulate(0.02); })()`);
  await sleep(70); console.log(await brief('south-yard')); await save('v31-south-yard.png');
  await s.eval('__NEON_HEIST__.holdKeys([])');
  console.log('ERRORS:', JSON.stringify(s.errors));
} finally { await s.close(); }

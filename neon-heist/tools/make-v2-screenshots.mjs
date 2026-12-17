// 生成 2.0 的 README 预览截图（真实 Edge 无头 + 真实渲染，仅用调试接口摆出便于展示的追捕构图）
// 用法：node tools/make-v2-screenshots.mjs
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const s = await launch({ width: 1440, height: 900, port: 9357, name: 'v2shots' });
const save = async (name) => {
  const file = path.join(here, '..', 'screenshots', name);
  const buf = await s.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const fs = await import('node:fs'); fs.writeFileSync(file, Buffer.from(buf.data, 'base64'));
  console.log('saved', file);
};
try {
  await s.goto(pathToFileURL(outPath).href); await s.viewport(1440, 900, 1); await sleep(900);
  await s.screenshot('v2-start-final');
  await s.eval('__NEON_HEIST__.start()'); await sleep(2600); // 等开局广播自然淡出

  // 1) 玩家驾驶：手刹漂移中（刚才已经等过开局广播自然淡出，这里不再 reset 以免它重新出现）
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 360, 770, 0); H.holdKeys(['KeyW']); H.simulate(1.3); H.holdKeys(['KeyW','KeyA','ShiftLeft']); H.simulate(0.34); })()`);
  await sleep(90);
  console.log('DRIVE SNAP:', JSON.stringify(await s.eval(`(() => { const a=__NEON_HEIST__.snapshot; return {state:a.state, driving:a.driving, car:a.drivingCar&&{x:a.drivingCar.x,y:a.drivingCar.y,speed:a.drivingCar.speed,kmh:a.drivingCar.speedKmh,lat:a.drivingCar.lateralSpeed,state:a.driveState,hud:document.getElementById('driveSpeed').textContent,uiState:document.getElementById('driveState').textContent} }; })()`)));
  await save('v2-driving.png');
  await s.eval('__NEON_HEIST__.holdKeys([])');
  await s.eval('__NEON_HEIST__.restart()'); await sleep(2550);

  // 2) 3★：警车在后方追赶
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 900, 770, 0, 250, 0); H.setStars(3); const pc=H.snapshot.policeCars.find(c=>c.status==='chase'); H.teleportCar(pc.id, 515, 770, 0, 300, 0); H.holdKeys(['KeyW']); H.simulate(0.2); H.holdKeys([]); })()`);
  await sleep(70);
  console.log('3STAR SNAP:', JSON.stringify(await s.eval(`(() => { const a=__NEON_HEIST__.snapshot; return {state:a.state,stars:a.stars,cars:a.policeCars.filter(c=>c.status==='chase').map(c=>({x:+c.x.toFixed(0),d:+Math.hypot(c.x-a.player.x,c.y-a.player.y).toFixed(0)})),player:{x:+a.player.x.toFixed(0)},audio:__NEON_HEIST__.audioState.sirenActive, banner:document.getElementById('banner').textContent}; })()`)));
  await save('v2-police-chase.png');
  await s.eval('__NEON_HEIST__.holdKeys([])');
  await s.eval('__NEON_HEIST__.restart()'); await sleep(2550);

  // 3) 5★：多辆警车从后、侧面包抄（高速追逐）
  await s.eval(`(() => { const H=__NEON_HEIST__; H.placeNearCar(2); H.enterCar(2); H.teleportCar(2, 980, 770, 0, 255, 0); H.setStars(5); const pcs=H.snapshot.policeCars.filter(c=>c.status==='chase'); H.teleportCar(pcs[0].id, 575, 770, 0, 275, 0); H.teleportCar(pcs[1].id, 735, 742, 0, 310, 0); H.teleportCar(pcs[2].id, 760, 798, 0, 300, 0); H.holdKeys(['KeyW']); H.simulate(0.2); H.holdKeys([]); })()`);
  await sleep(70);
  console.log('5STAR SNAP:', JSON.stringify(await s.eval(`(() => { const a=__NEON_HEIST__.snapshot; return {state:a.state,stars:a.stars,police:a.policeCars.filter(c=>c.status==='chase').length,player:{x:+a.player.x.toFixed(0)},copDist:a.policeCars.filter(c=>c.status==='chase').map(c=>+Math.hypot(c.x-a.player.x,c.y-a.player.y).toFixed(0)),driveHud:document.getElementById('driveSpeed').textContent}; })()`)));
  await save('v2-high-wanted.png');
  await s.eval('__NEON_HEIST__.holdKeys([])');
  console.log('ERRORS:', JSON.stringify(s.errors));
} finally { await s.close(); }

import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const s = await launch({ width: 1440, height: 900, port: 9338, name: 'fps' });
try {
  await s.goto(pathToFileURL(outPath).href);
  await s.viewport(1440, 900, 1);
  await sleep(500);
  const menuFps = await s.eval(`new Promise(res => { let n=0; const t0=performance.now(); function f(t){ n++; if(t-t0<1500) requestAnimationFrame(f); else res(+(n/((t-t0)/1000)).toFixed(1)); } requestAnimationFrame(f); })`);
  await s.eval('__NEON_HEIST__.start()');
  await sleep(200);
  const playFps = await s.eval(`new Promise(res => { let n=0; const t0=performance.now(); function f(t){ n++; if(t-t0<1500) requestAnimationFrame(f); else res(+(n/((t-t0)/1000)).toFixed(1)); } requestAnimationFrame(f); })`);
  console.log('FPS menu:', menuFps, ' play:', playFps);
  console.log('errors:', JSON.stringify(s.errors));
} finally { await s.close(); }
